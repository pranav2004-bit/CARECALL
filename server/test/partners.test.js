import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { api, db, inHours, makeAdmin, makeProfessional, request, setup, signUp, teardown } from './helpers.js';
import { config } from '../src/config.js';
import { icuMonitoringSweep } from '../src/services/scheduler.js';

let app;
before(async () => {
  app = await setup();
});
after(teardown);

/** Creates a partner organisation with a portal login and returns an agent signed in as it. */
async function makePartner(admin, kind, { city = 'Bengaluru', commissionPct = 10 } = {}) {
  const org = await admin.agent.post('/api/admin/partners').send({ kind, name: `${kind} partner ${Date.now()}`, city, commissionPct });
  assert.equal(org.status, 201, JSON.stringify(org.body));
  const email = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
  const user = await admin.agent.post(`/api/admin/partners/${org.body.organisation.id}/users`).send({ name: `${kind} desk`, email, password: 'Partner-pass-1' });
  assert.equal(user.status, 201, JSON.stringify(user.body));
  const agent = request.agent(app);
  const login = await agent.post('/api/auth/login').send({ email, password: 'Partner-pass-1' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.profile.org_kind, kind);
  return { org: org.body.organisation, agent };
}

describe('partners', () => {
  test('orders are split and routed to the partner pharmacy and supplier in the patient’s city', async () => {
    const admin = await makeAdmin();
    const pharmacy = await makePartner(admin, 'pharmacy');
    const supplier = await makePartner(admin, 'supplier');
    await makePartner(admin, 'pharmacy', { city: 'Chennai' });
    const patient = await signUp('patient'); // city Bengaluru
    const products = (await api().get('/api/catalog/products')).body.products;
    const med = products.find((p) => p.category === 'medicine' && !p.rx_required);
    const eq = products.find((p) => p.category === 'equipment' && !p.rx_required);
    const res = await patient.agent.post('/api/orders').send({ items: [{ productId: med.id, quantity: 1 }, { productId: eq.id, quantity: 1 }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.orders.length, 2);
    const [medOrder, eqOrder] = res.body.orders;
    assert.equal(medOrder.partner_org_id, pharmacy.org.id);
    assert.equal(eqOrder.partner_org_id, supplier.org.id);
    assert.equal(medOrder.delivery_fee + eqOrder.delivery_fee, med.price + eq.price >= 499 ? 0 : 40, 'delivery charged once');

    // The pharmacy sees and fulfils only its own order.
    const list = await pharmacy.agent.get('/api/partner/orders');
    assert.deepEqual(list.body.orders.map((o) => o.id), [medOrder.id]);
    assert.equal((await pharmacy.agent.post(`/api/partner/orders/${eqOrder.id}/status`).send({ status: 'confirmed' })).status, 404);
    for (const status of ['confirmed', 'out_for_delivery', 'delivered']) {
      const r = await pharmacy.agent.post(`/api/partner/orders/${medOrder.id}/status`).send({ status });
      assert.equal(r.body.order.status, status);
    }
    const notes = await patient.agent.get('/api/notifications');
    assert.ok(notes.body.notifications.some((n) => n.title.endsWith('delivered')));

    // Commission for the month.
    const comm = await admin.agent.get('/api/admin/partners/commissions');
    const line = comm.body.lines.find((l) => l.id === pharmacy.org.id);
    assert.equal(line.gross, med.price);
    assert.equal(line.commission, Math.round((med.price * 10) / 100));
  });

  test('diagnostics visits by a lab’s technician belong to the lab, which uploads the report', async () => {
    const admin = await makeAdmin();
    const lab = await makePartner(admin, 'lab', { commissionPct: 15 });
    const patient = await signUp('patient', { lat: 15.3, lng: 75.1 });
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    const tech = await makeProfessional('lab_tech', { lat: 15.301, lng: 75.101 });
    assert.equal((await admin.agent.post(`/api/admin/partners/${lab.org.id}/professionals`).send({ professionalId: tech.user.id })).status, 200);

    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'diag-blood', scheduledAt: inHours(2) });
    const id = b.body.booking.id;
    assert.equal(b.body.booking.partner_org_id, lab.org.id);
    const early = await lab.agent.post(`/api/partner/lab/bookings/${id}/report`).attach('file', Buffer.from('%PDF-1.4'), { filename: 'cbc.pdf', contentType: 'application/pdf' });
    assert.equal(early.status, 400, 'no report before the sample is collected');

    await tech.agent.post(`/api/bookings/${id}/check-in`).send({ lat: 15.3, lng: 75.1 });
    await tech.agent.post(`/api/bookings/${id}/complete`).send({ diagnosis: 'Sample collected', treatment: 'Venepuncture, 2 tubes' });
    const up = await lab.agent
      .post(`/api/partner/lab/bookings/${id}/report`)
      .field('title', 'Complete blood count')
      .attach('file', Buffer.from('%PDF-1.4 cbc'), { filename: 'cbc.pdf', contentType: 'application/pdf' });
    assert.equal(up.status, 201, JSON.stringify(up.body));
    const records = await family.agent.get(`/api/records?patientId=${patient.user.id}`);
    assert.ok(records.body.documents.some((d) => d.title === 'Complete blood count'));
    const fam = await family.agent.get('/api/notifications');
    assert.ok(fam.body.notifications.some((n) => n.title === 'Lab report ready'));
    const summary = await lab.agent.get('/api/partner/summary');
    assert.equal(summary.body.figures.completed_month, 1);
    assert.equal(summary.body.commissionThisMonth, Math.round((399 * 15) / 100));
  });

  test('a corporate sponsors a parent’s plan by family code and is invoiced for it', async () => {
    const admin = await makeAdmin();
    const corp = await makePartner(admin, 'corporate');
    const patient = await signUp('patient');
    const bad = await corp.agent.post('/api/partner/members').send({ familyCode: 'ZZZZZZZZ', planCode: 'gold' });
    assert.equal(bad.status, 400);
    const ok = await corp.agent.post('/api/partner/members').send({ familyCode: patient.user.profile.family_code, planCode: 'gold' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const sub = await patient.agent.get('/api/subscriptions');
    assert.equal(sub.body.current.sponsor_name, corp.org.name);
    const invoice = await corp.agent.get('/api/partner/invoice');
    assert.equal(invoice.body.total, 4999);
    // Sponsored plans are never charged to the family.
    const pay = await patient.agent.post('/api/payments/checkout').send({ kind: 'subscription', id: ok.body.subscription.id });
    assert.ok([400, 503].includes(pay.status));
    assert.equal((await corp.agent.delete(`/api/partner/members/${ok.body.subscription.id}`)).status, 200);
    assert.equal((await patient.agent.get('/api/subscriptions')).body.current, null);
  });

  test('an insurer sees only its policyholders, with amounts but no clinical notes', async () => {
    const admin = await makeAdmin();
    const insurer = await makePartner(admin, 'insurer');
    const insurers = await api().get('/api/catalog/insurers');
    assert.ok(insurers.body.insurers.some((i) => i.id === insurer.org.id));
    const patient = await signUp('patient');
    const other = await signUp('patient');
    const saved = await patient.agent.patch('/api/auth/me').send({ insurerOrgId: insurer.org.id, policyNumber: 'POL-123' });
    assert.equal(saved.body.user.profile.insurer_name, insurer.org.name);
    const list = await insurer.agent.get('/api/partner/policyholders');
    assert.deepEqual(list.body.policyholders.map((p) => p.id), [patient.user.id]);
    assert.equal((await insurer.agent.get(`/api/partner/policyholders/${other.user.id}/statement`)).status, 404);
    const st = await insurer.agent.get(`/api/partner/policyholders/${patient.user.id}/statement`);
    assert.equal(st.status, 200);
    assert.ok(!JSON.stringify(st.body).includes('diagnosis'));
    // Partners cannot reach patient data or other partner areas.
    assert.equal((await insurer.agent.get(`/api/records?patientId=${patient.user.id}`)).status, 403);
    assert.equal((await insurer.agent.get('/api/partner/orders')).status, 403);
  });

  test('a deactivated partner is locked out of the portal', async () => {
    const admin = await makeAdmin();
    const lab = await makePartner(admin, 'lab');
    await admin.agent.patch(`/api/admin/partners/${lab.org.id}`).send({ active: false });
    assert.equal((await lab.agent.get('/api/partner/summary')).status, 403);
  });
});

describe('online payments (Razorpay)', () => {
  const realFetch = globalThis.fetch;
  before(() => {
    Object.assign(config.razorpay, { keyId: 'rzp_test_key', keySecret: 'test_secret', webhookSecret: 'whsec_test' });
    let n = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith('https://api.razorpay.com/v1/orders')) {
        const body = JSON.parse(init.body);
        return new Response(JSON.stringify({ id: `order_test${++n}`, amount: body.amount, currency: 'INR' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return realFetch(url, init);
    };
  });
  after(() => {
    globalThis.fetch = realFetch;
    Object.assign(config.razorpay, { keyId: '', keySecret: '', webhookSecret: '' });
  });

  test('checkout → verified signature marks the visit paid; a forged signature does not', async () => {
    const patient = await signUp('patient', { lat: 16.5, lng: 74.5 });
    await makeProfessional('doctor', { lat: 16.501, lng: 74.501 });
    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', scheduledAt: inHours(3) });
    const checkout = await patient.agent.post('/api/payments/checkout').send({ kind: 'booking', id: b.body.booking.id });
    assert.equal(checkout.status, 201, JSON.stringify(checkout.body));
    assert.equal(checkout.body.amount, 49900);
    const orderId = checkout.body.orderId;

    const forged = await patient.agent.post('/api/payments/verify').send({ razorpay_order_id: orderId, razorpay_payment_id: 'pay_x1', razorpay_signature: 'f'.repeat(64) });
    assert.equal(forged.status, 400);

    const sig = crypto.createHmac('sha256', 'test_secret').update(`${orderId}|pay_real1`).digest('hex');
    const ok = await patient.agent.post('/api/payments/verify').send({ razorpay_order_id: orderId, razorpay_payment_id: 'pay_real1', razorpay_signature: sig });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const after = await patient.agent.get(`/api/bookings/${b.body.booking.id}`);
    assert.equal(after.body.booking.payment_status, 'paid');
    assert.equal((await patient.agent.post('/api/payments/checkout').send({ kind: 'booking', id: b.body.booking.id })).status, 400, 'nothing left to pay');
  });

  test('the webhook marks a store order paid only with a valid signature', async () => {
    const patient = await signUp('patient');
    const products = (await api().get('/api/catalog/products')).body.products;
    const med = products.find((p) => p.category === 'medicine' && !p.rx_required);
    const order = (await patient.agent.post('/api/orders').send({ items: [{ productId: med.id, quantity: 1 }] })).body.order;
    const checkout = await patient.agent.post('/api/payments/checkout').send({ kind: 'order', id: order.id });
    const event = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_wh1', order_id: checkout.body.orderId } } } });
    const bad = await api().post('/api/payments/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Signature', 'nope').send(event);
    assert.equal(bad.status, 400);
    const sig = crypto.createHmac('sha256', 'whsec_test').update(event).digest('hex');
    const good = await api().post('/api/payments/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Signature', sig).send(event);
    assert.equal(good.status, 200);
    const row = await db.one('SELECT payment_status FROM orders WHERE id = $1', [order.id]);
    assert.equal(row.payment_status, 'paid');
  });

  test('without keys, checkout says online payment is not set up', async () => {
    const saved = { ...config.razorpay };
    Object.assign(config.razorpay, { keyId: '', keySecret: '' });
    const patient = await signUp('patient');
    const res = await patient.agent.post('/api/payments/checkout').send({ kind: 'order', id: crypto.randomUUID() });
    assert.equal(res.status, 503);
    assert.equal((await api().get('/api/payments/config')).body.enabled, false);
    Object.assign(config.razorpay, saved);
  });
});

describe('Home ICU', () => {
  test('assessment → active episode with ICU limits, overdue-vitals alert, then close', async () => {
    const admin = await makeAdmin();
    const patient = await signUp('patient', { lat: 17.9, lng: 79.5 });
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Daughter' });
    const doc = await makeProfessional('doctor', { lat: 17.901, lng: 79.501 });
    const nurse = await makeProfessional('nurse', { lat: 17.902, lng: 79.502 });

    const created = await admin.agent.post('/api/icu').send({
      patientId: patient.user.id, careLevel: 'oxygen', equipment: ['oxygen_concentrator', 'multipara_monitor'],
      doctorId: doc.user.id, nurseId: nurse.user.id, vitalsEveryMinutes: 60,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.episode.id;
    assert.equal((await admin.agent.post('/api/icu').send({ patientId: patient.user.id, careLevel: 'oxygen' })).status, 400, 'one open episode at a time');

    // The ICU nurse can open the chart without a booking.
    assert.equal((await nurse.agent.get(`/api/pro/patients/${patient.user.id}`)).status, 200);

    // Before activation, SpO2 93 is fine; after activation it is an ICU warning.
    assert.equal((await patient.agent.post('/api/vitals').send({ spo2: 93 })).body.alerts.length, 0);
    assert.equal((await nurse.agent.post(`/api/icu/${id}/activate`)).status, 200);
    const icuReading = await nurse.agent.post('/api/vitals').send({ patientId: patient.user.id, spo2: 93, systolic: 88, diastolic: 55 });
    const types = icuReading.body.alerts.map((a) => a.type).sort();
    assert.deepEqual(types, ['low_blood_pressure', 'low_oxygen']);

    // No reading for longer than the interval → one overdue alert, cleared by the next reading.
    await db.query(`UPDATE vitals SET recorded_at = now() - interval '3 hours' WHERE patient_id = $1`, [patient.user.id]);
    await db.query(`UPDATE icu_episodes SET activated_at = now() - interval '4 hours' WHERE id = $1`, [id]);
    assert.equal(await icuMonitoringSweep(new Date()), 1);
    assert.equal(await icuMonitoringSweep(new Date()), 0, 'not repeated while open');
    const fam = await family.agent.get('/api/notifications');
    assert.ok(fam.body.notifications.some((n) => n.title.startsWith('ICU vitals overdue')));
    await nurse.agent.post('/api/vitals').send({ patientId: patient.user.id, heartRate: 80, spo2: 96 });
    const open = await db.one(`SELECT count(*)::int AS n FROM alerts WHERE patient_id = $1 AND type = 'icu_monitoring_gap' AND status <> 'resolved'`, [patient.user.id]);
    assert.equal(open.n, 0);

    const closed = await admin.agent.post(`/api/icu/${id}/close`).send({ note: 'Stepped down to routine monitoring' });
    assert.equal(closed.body.episode.status, 'closed');
    const list = await family.agent.get(`/api/icu?patientId=${patient.user.id}`);
    assert.equal(list.body.episodes[0].status, 'closed');
  });

  test('the browser room monitor reports a fall as a camera fall, for patient or family only', async () => {
    const patient = await signUp('patient');
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    const outsider = await signUp('family');
    const res = await family.agent.post('/api/monitor/fall').send({ patientId: patient.user.id, confidence: 0.9 });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.alerts[0].type, 'fall');
    const alert = await db.one(`SELECT message FROM alerts WHERE patient_id = $1 AND type = 'fall'`, [patient.user.id]);
    assert.match(alert.message, /room camera/);
    const devices = await patient.agent.get('/api/devices');
    assert.ok(devices.body.devices.some((d) => d.name === 'Room monitor' && d.kind === 'camera'));
    assert.equal((await outsider.agent.post('/api/monitor/fall').send({ patientId: patient.user.id })).status, 403);
  });

  test('a camera fall event is worded for the camera and alerts like a wearable fall', async () => {
    const patient = await signUp('patient');
    const device = await patient.agent.post('/api/devices').send({ name: 'Bedroom camera', kind: 'camera' });
    assert.equal(device.status, 201);
    const res = await api().post('/api/ingest/vitals').set('X-Device-Key', device.body.apiKey).send({ fallDetected: true });
    assert.equal(res.body.alerts[0].type, 'fall');
    const alert = await db.one(`SELECT message FROM alerts WHERE patient_id = $1 AND type = 'fall'`, [patient.user.id]);
    assert.match(alert.message, /room camera/);
  });
});
