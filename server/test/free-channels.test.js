import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import webpush from 'web-push';
import assert from 'node:assert/strict';
import { api, db, inHours, makeAdmin, makeProfessional, request, setup, signUp, teardown } from './helpers.js';
import { renderAlertEmail } from '../src/services/email.js';
import { settleBackgroundSends } from '../src/services/notify.js';
import { sendPush } from '../src/services/push.js';

let app;
before(async () => {
  app = await setup();
});
after(teardown);

/** A browser-like push subscription: a real P-256 key pair and auth secret. */
function fakeSubscription(endpoint) {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { endpoint, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
}

describe('free alert channels', () => {
  test('push keys are generated once and kept; devices subscribe and unsubscribe', async () => {
    const patient = await signUp('patient');
    const cfg = await patient.agent.get('/api/push/config');
    assert.equal(cfg.status, 200);
    assert.match(cfg.body.publicKey, /^[A-Za-z0-9_-]{80,}$/);
    assert.equal(cfg.body.devices, 0);
    const stored = await db.one(`SELECT value FROM app_settings WHERE key = 'vapid'`);
    assert.equal(stored.value.publicKey, cfg.body.publicKey);

    const sub = fakeSubscription('https://push.example.com/send/abc123');
    assert.equal((await patient.agent.post('/api/push/subscribe').send(sub)).status, 201);
    assert.equal((await patient.agent.post('/api/push/subscribe').send(sub)).status, 201, 'subscribing twice is fine');
    assert.equal((await patient.agent.get('/api/push/config')).body.devices, 1);
    const insecure = await patient.agent.post('/api/push/subscribe').send({ ...sub, endpoint: 'http://push.example.com/x' });
    assert.equal(insecure.status, 400);
    await patient.agent.post('/api/push/unsubscribe').send({ endpoint: sub.endpoint });
    assert.equal((await patient.agent.get('/api/push/config')).body.devices, 0);
    assert.equal((await api().get('/api/push/config')).status, 401);
  });

  test('a push is encrypted, signed with VAPID and delivered; expired devices are removed', async () => {
    // web-push only speaks HTTPS, so the network call is stubbed: the stub builds the exact
    // request web-push would send (encryption + VAPID headers) and records it.
    const real = webpush.sendNotification;
    const sent = [];
    let reply = 201;
    webpush.sendNotification = async (sub, payload, options) => {
      sent.push(webpush.generateRequestDetails(sub, payload, options));
      if (reply >= 400) throw Object.assign(new Error('gone'), { statusCode: reply });
      return { statusCode: reply };
    };
    try {
      const patient = await signUp('patient');
      const sub = fakeSubscription('https://fcm.googleapis.com/fcm/send/test-device');
      await patient.agent.post('/api/push/subscribe').send(sub);

      assert.equal(await sendPush(patient.user.id, { title: 'Fall detected', body: 'Kamala may have fallen', link: '/alerts/1', urgent: true }), 1);
      const push = sent[0];
      assert.equal(push.endpoint, sub.endpoint);
      assert.match(push.headers.Authorization, /^vapid t=.+, k=.+/);
      assert.equal(push.headers['Content-Encoding'], 'aes128gcm');
      assert.equal(push.headers.Urgency, 'high');
      assert.ok(push.body.length > 50);
      assert.ok(!push.body.toString('latin1').includes('Kamala'), 'payload is encrypted');

      reply = 410;
      assert.equal(await sendPush(patient.user.id, { title: 'x', body: 'y' }), 0);
      assert.equal((await db.one('SELECT count(*)::int AS n FROM push_subscriptions WHERE user_id = $1', [patient.user.id])).n, 0);
    } finally {
      webpush.sendNotification = real;
    }
  });

  test('urgent alerts are also emailed (logged as not configured without SMTP)', async () => {
    const patient = await signUp('patient');
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Daughter' });
    await patient.agent.post('/api/alerts/sos').send({ lat: 12.9716, lng: 77.5946 });
    await settleBackgroundSends();
    const mail = await db.one(`SELECT * FROM outbound_messages WHERE channel = 'email' AND user_id = $1`, [family.user.id]);
    assert.ok(mail, 'family member has an email attempt');
    assert.equal(mail.status, 'not_configured');
    assert.equal(mail.to_number, family.user.email);
  });

  test('alert emails escape their content', () => {
    const { html, text } = renderAlertEmail({ title: '<b>SOS</b>', body: 'Fall & "help"', link: '/alerts/1' });
    assert.ok(html.includes('&lt;b&gt;SOS&lt;/b&gt;'));
    assert.ok(html.includes('Fall &amp; &quot;help&quot;'));
    assert.ok(text.includes('<b>SOS</b>'));
  });
});

describe('files stored in the database', () => {
  test('uploads are kept in PostgreSQL and served back intact', async () => {
    const patient = await signUp('patient');
    const bytes = crypto.randomBytes(4096);
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), bytes]);
    const up = await patient.agent
      .post('/api/documents')
      .field('title', 'Discharge summary')
      .field('kind', 'discharge_summary')
      .attach('file', pdf, { filename: 'discharge.pdf', contentType: 'application/pdf' });
    assert.equal(up.status, 201, JSON.stringify(up.body));
    const row = await db.one('SELECT content, size_bytes FROM documents WHERE id = $1', [up.body.document.id]);
    assert.equal(Buffer.from(row.content).length, pdf.length);

    const file = await patient.agent.get(`/api/documents/${up.body.document.id}/file`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(file.status, 200);
    assert.ok(Buffer.compare(file.body, pdf) === 0, 'same bytes come back');
    assert.match(file.headers['content-disposition'], /discharge\.pdf/);

    const stranger = await signUp('patient');
    assert.equal((await stranger.agent.get(`/api/documents/${up.body.document.id}/file`)).status, 403);
    assert.equal((await patient.agent.delete(`/api/documents/${up.body.document.id}`)).status, 200);
    assert.equal((await patient.agent.get(`/api/documents/${up.body.document.id}/file`)).status, 404);
  });
});

describe('offline payments (cash / UPI)', () => {
  async function partnerAgent(admin, kind) {
    const org = await admin.agent.post('/api/admin/partners').send({ kind, name: `${kind} ${Date.now()}`, city: 'Bengaluru', commissionPct: 10 });
    const email = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
    await admin.agent.post(`/api/admin/partners/${org.body.organisation.id}/users`).send({ name: `${kind} desk`, email, password: 'Partner-pass-1' });
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email, password: 'Partner-pass-1' });
    return agent;
  }

  test('the desk records a UPI payment for a visit: ledger row, paid status, family told', async () => {
    const admin = await makeAdmin();
    const patient = await signUp('patient', { lat: 15.5, lng: 73.8 });
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    await makeProfessional('doctor', { lat: 15.501, lng: 73.801 });
    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', scheduledAt: inHours(3) });
    assert.equal(b.status, 201, JSON.stringify(b.body));
    const id = b.body.booking.id;

    const res = await admin.agent.post(`/api/bookings/${id}/payment`).send({ method: 'upi', note: 'UPI ref 4321' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.booking.payment_status, 'paid');
    const pay = await db.one(`SELECT * FROM payments WHERE kind = 'booking' AND ref_id = $1`, [id]);
    assert.equal(pay.provider, 'offline');
    assert.equal(pay.method, 'upi');
    assert.equal(pay.status, 'paid');
    assert.equal(pay.amount_paise, 49900);
    assert.equal(pay.note, 'UPI ref 4321');
    const notes = (await family.agent.get('/api/notifications')).body.notifications;
    assert.ok(notes.some((n) => n.kind === 'payment' && n.body.includes('UPI')));

    assert.equal((await admin.agent.post(`/api/bookings/${id}/payment`).send({ method: 'cash' })).status, 400, 'cannot be paid twice');
    assert.equal((await admin.agent.post(`/api/bookings/${id}/payment`).send({ method: 'bitcoin' })).status, 400);
    assert.equal((await patient.agent.post(`/api/bookings/${id}/payment`).send({})).status, 403, 'patients cannot mark themselves paid');
  });

  test('store orders: the desk or the delivering pharmacy marks cash on delivery', async () => {
    const admin = await makeAdmin();
    const pharmacy = await partnerAgent(admin, 'pharmacy');
    const patient = await signUp('patient');
    const products = (await api().get('/api/catalog/products')).body.products;
    const med = products.find((p) => p.category === 'medicine' && !p.rx_required);
    const o1 = (await patient.agent.post('/api/orders').send({ items: [{ productId: med.id, quantity: 1 }] })).body.order;
    const o2 = (await patient.agent.post('/api/orders').send({ items: [{ productId: med.id, quantity: 2 }] })).body.order;

    const byDesk = await admin.agent.post(`/api/orders/${o1.id}/mark-paid`).send({ method: 'cash' });
    assert.equal(byDesk.status, 200, JSON.stringify(byDesk.body));
    assert.equal(byDesk.body.order.payment_status, 'paid');

    const byPharmacy = await pharmacy.post(`/api/partner/orders/${o2.id}/mark-paid`).send({ method: 'upi' });
    assert.equal(byPharmacy.status, 200, JSON.stringify(byPharmacy.body));
    assert.equal((await db.one('SELECT payment_status FROM orders WHERE id = $1', [o2.id])).payment_status, 'paid');
    assert.equal((await patient.agent.post(`/api/orders/${o2.id}/mark-paid`).send({})).status, 403);
  });
});

describe('first admin from environment variables', () => {
  test('creates the admin once and never overwrites it', async () => {
    const { ensureBootstrapAdmin } = await import('../src/db/seed.js');
    const email = `ops-${Date.now()}@example.com`;
    assert.equal(await ensureBootstrapAdmin({ ADMIN_EMAIL: email, ADMIN_PASSWORD: 'short' }), null, 'weak password refused');
    const id = await ensureBootstrapAdmin({ ADMIN_EMAIL: email, ADMIN_PASSWORD: 'a-long-pilot-password' });
    assert.ok(id);
    assert.equal(await ensureBootstrapAdmin({ ADMIN_EMAIL: email, ADMIN_PASSWORD: 'another-long-password' }), null, 'existing account left alone');
    const login = await api().post('/api/auth/login').send({ email, password: 'a-long-pilot-password' });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.role, 'admin');
  });
});
