import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { api, db, makeAdmin, makeProfessional, setup, signUp, teardown } from './helpers.js';
import { materialiseDoses, processAppointmentReminders, processReminders } from '../src/services/scheduler.js';

before(setup);
after(teardown);

describe('AI health assistant (triage)', () => {
  test('dizziness with high BP is urgent and recommends a geriatric visit', async () => {
    const { agent } = await signUp('patient', { dateOfBirth: '1950-01-01' });
    await agent.patch('/api/auth/me').send({ conditions: ['Hypertension'] });
    const res = await agent.post('/api/triage').send({ text: 'My father has dizziness and high blood pressure.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.triage.urgency, 'urgent');
    assert.equal(res.body.triage.recommendedService, 'doc-geriatric');
    assert.equal(res.body.triage.engine, 'rules');
    assert.ok(res.body.triage.careSteps.length > 0);
  });

  test('autoBook books the recommended visit with the nearest doctor', async () => {
    const patient = await signUp('patient', { lat: 11.0, lng: 76.9 });
    const doc = await makeProfessional('doctor', { lat: 11.001, lng: 76.901, specialization: 'Geriatric Medicine' });
    const res = await patient.agent.post('/api/triage').send({ text: 'Feeling giddy and lightheaded when I stand up', autoBook: true });
    assert.equal(res.body.triage.urgency, 'urgent');
    assert.ok(res.body.booking, 'a booking was created');
    assert.equal(res.body.booking.professionalName, doc.user.name);
    const booking = await patient.agent.get(`/api/bookings/${res.body.booking.id}`);
    assert.equal(booking.body.booking.triage.id, res.body.triage.id);
  });

  test('emergency symptoms with autoBook raise an SOS instead of booking', async () => {
    const patient = await signUp('patient');
    const res = await patient.agent.post('/api/triage').send({ text: 'Severe chest pain spreading to the left arm and sweating', autoBook: true });
    assert.equal(res.body.triage.urgency, 'emergency');
    assert.equal(res.body.booking, null);
    assert.equal(res.body.alert.type, 'sos');
  });

  test('history lists previous sessions', async () => {
    const { agent } = await signUp('patient');
    await agent.post('/api/triage').send({ text: 'Mild cough and cold since yesterday' });
    const h = await agent.get('/api/triage/history');
    assert.equal(h.body.sessions.length, 1);
  });
});

describe('elder monitoring: wearables, alerts, SOS', () => {
  test('device key ingests vitals; a fall raises a critical alert to family and admins', async () => {
    const admin = await makeAdmin();
    const patient = await signUp('patient');
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Daughter' });
    const created = await family.agent.post('/api/devices').send({ patientId: patient.user.id, name: 'Wristband', kind: 'wearable' });
    assert.equal(created.status, 201);
    const key = created.body.apiKey;
    assert.match(key, /^ccd_[0-9a-f]{48}$/);

    assert.equal((await api().post('/api/ingest/vitals').send({ heartRate: 80 })).status, 401);
    assert.equal((await api().post('/api/ingest/vitals').set('X-Device-Key', `${key.slice(0, -1)}0`).send({ heartRate: 80 })).status, 401);

    const normal = await api().post('/api/ingest/vitals').set('X-Device-Key', key).send({ heartRate: 78, spo2: 97 });
    assert.equal(normal.status, 201);
    assert.equal(normal.body.alerts.length, 0);

    const fall = await api().post('/api/ingest/vitals').set('X-Device-Key', key).send({ heartRate: 135, fallDetected: true });
    const types = fall.body.alerts.map((a) => a.type).sort();
    assert.deepEqual(types, ['abnormal_heart_rate', 'fall']);

    const famNotes = await family.agent.get('/api/notifications');
    assert.ok(famNotes.body.notifications.some((n) => n.title.startsWith('Fall detected')));
    const adminAlerts = await admin.agent.get('/api/alerts?status=active');
    assert.ok(adminAlerts.body.alerts.some((a) => a.type === 'fall' && a.patient_id === patient.user.id));

    // Without Twilio credentials, outbound SMS/WhatsApp/voice are logged honestly as not_configured.
    const msgs = await db.many(`SELECT channel, status FROM outbound_messages WHERE user_id = $1`, [family.user.id]);
    assert.ok(msgs.length >= 3);
    assert.ok(msgs.every((m) => m.status === 'not_configured'));

    // Revoked keys stop working.
    await family.agent.delete(`/api/devices/${created.body.device.id}`);
    assert.equal((await api().post('/api/ingest/vitals').set('X-Device-Key', key).send({ heartRate: 80 })).status, 401);
  });

  test('duplicate non-SOS alerts within 30 minutes are folded together', async () => {
    const patient = await signUp('patient');
    await patient.agent.post('/api/vitals').send({ spo2: 89 });
    await patient.agent.post('/api/vitals').send({ spo2: 88 });
    const alerts = await patient.agent.get('/api/alerts');
    assert.equal(alerts.body.alerts.filter((a) => a.type === 'low_oxygen').length, 1);
  });

  test('implausible readings are rejected', async () => {
    const patient = await signUp('patient');
    const res = await patient.agent.post('/api/vitals').send({ heartRate: 720 });
    assert.equal(res.status, 400);
    const bp = await patient.agent.post('/api/vitals').send({ systolic: 120 });
    assert.equal(bp.status, 400);
  });

  test('SOS → admin dispatches nearest ambulance → resolved', async () => {
    const admin = await makeAdmin();
    const patient = await signUp('patient');
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    const amb = await makeProfessional('ambulance', { lat: 12.97, lng: 77.59 });
    const sos = await patient.agent.post('/api/alerts/sos').send({ lat: 12.9716, lng: 77.5946 });
    assert.equal(sos.status, 201);
    const id = sos.body.alert.id;
    // The nearest ambulance is alerted automatically; the desk can still re-dispatch.
    assert.equal(sos.body.alert.status, 'dispatched');
    assert.equal(sos.body.alert.ambulance_id, amb.user.id);
    const crewNotes = await amb.agent.get('/api/notifications');
    assert.ok(crewNotes.body.notifications.some((n) => n.title.startsWith('Emergency pickup')));

    const detail = await admin.agent.get(`/api/alerts/${id}`);
    assert.equal(detail.body.ambulances[0].id, amb.user.id);
    const dispatched = await admin.agent.post(`/api/alerts/${id}/dispatch`).send({ ambulanceId: amb.user.id });
    assert.equal(dispatched.body.alert.status, 'dispatched');

    // Ambulance crew sees the job; family is told who is coming.
    const crew = await amb.agent.get(`/api/alerts/${id}`);
    assert.equal(crew.status, 200);
    const famNotes = await family.agent.get('/api/notifications');
    assert.ok(famNotes.body.notifications.some((n) => n.title === 'Ambulance dispatched'));

    const resolved = await admin.agent.post(`/api/alerts/${id}/resolve`).send({ note: 'Stable, no transfer needed' });
    assert.equal(resolved.body.alert.status, 'resolved');
  });
});

describe('AI medicine reminders', () => {
  test('due doses trigger reminders; untaken doses become missed and alert family', async () => {
    const patient = await signUp('patient');
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    const med = await family.agent.post('/api/medications').send({ patientId: patient.user.id, name: 'Metformin', dosage: '500 mg', times: ['08:00', '20:00'] });
    assert.equal(med.status, 201);

    // 08:00 IST today = 02:30 UTC. Simulate the scheduler at 08:02 IST.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const at0802 = new Date(`${today}T02:32:00Z`);
    await materialiseDoses(at0802);
    const r1 = await processReminders(at0802);
    assert.ok(r1.reminded >= 1);
    const pNotes = await patient.agent.get('/api/notifications');
    assert.ok(pNotes.body.notifications.some((n) => n.title === 'Time for Metformin'));
    // Reminder is not sent twice.
    const r2 = await processReminders(new Date(at0802.getTime() + 60_000));
    assert.equal(r2.reminded, 0);

    // 70 minutes later the dose is still untaken → missed + family alert.
    const later = new Date(at0802.getTime() + 70 * 60_000);
    const r3 = await processReminders(later);
    assert.equal(r3.missed, 1);
    const fam = await family.agent.get('/api/notifications');
    assert.ok(fam.body.notifications.some((n) => n.title.startsWith('Missed medicine')));
  });

  test('a medicine added late in the day does not create already-missed doses', async () => {
    const patient = await signUp('patient');
    const res = await patient.agent.post('/api/medications').send({ name: 'Vitamin D', dosage: '1 cap', times: ['00:01'] });
    assert.equal(res.status, 201);
    const meds = await patient.agent.get('/api/medications');
    assert.equal(meds.body.today.length, 0);
  });

  test('patient marks a dose as taken; adherence is computed', async () => {
    const patient = await signUp('patient');
    const nowIst = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    await patient.agent.post('/api/medications').send({ name: 'Amlodipine', dosage: '5 mg', times: [nowIst] });
    const meds = await patient.agent.get('/api/medications');
    const dose = meds.body.today[0];
    const taken = await patient.agent.post(`/api/doses/${dose.id}`).send({ status: 'taken' });
    assert.equal(taken.body.dose.status, 'taken');
    const adh = await patient.agent.get('/api/adherence');
    assert.equal(adh.body.rate, 100);
  });
});

describe('appointment reminders', () => {
  test('patient and family are reminded about a visit two hours ahead, once', async () => {
    const patient = await signUp('patient', { lat: 21.1, lng: 79.0 });
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    await makeProfessional('lab_tech', { lat: 21.101, lng: 79.001 });
    const at = new Date(Date.now() + 90 * 60_000).toISOString();
    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'diag-blood', scheduledAt: at });
    assert.equal(b.body.booking.status, 'assigned');
    assert.ok((await processAppointmentReminders(new Date())) >= 1);
    assert.equal(await processAppointmentReminders(new Date()), 0, 'not sent twice');
    const p = await patient.agent.get('/api/notifications');
    const reminder = p.body.notifications.find((n) => n.kind === 'appointment_reminder');
    assert.match(reminder.title, /^Test at /);
    assert.match(reminder.body, /fasting/);
    const f = await family.agent.get('/api/notifications');
    assert.ok(f.body.notifications.some((n) => n.kind === 'appointment_reminder'));
  });
});

describe('medicine delivery & records', () => {
  test('prescription-only items need an uploaded prescription; stock is reserved and restored on cancel', async () => {
    const patient = await signUp('patient');
    const products = (await api().get('/api/catalog/products')).body.products;
    const rx = products.find((p) => p.rx_required && p.category === 'medicine');
    const otc = products.find((p) => !p.rx_required && p.category === 'medicine');

    const blocked = await patient.agent.post('/api/orders').send({ items: [{ productId: rx.id, quantity: 1 }] });
    assert.equal(blocked.status, 400);

    const upload = await patient.agent
      .post('/api/documents')
      .field('title', 'Dr. Rao prescription')
      .field('kind', 'prescription')
      .attach('file', Buffer.from('%PDF-1.4 test'), { filename: 'rx.pdf', contentType: 'application/pdf' });
    assert.equal(upload.status, 201);

    const ok = await patient.agent.post('/api/orders').send({ items: [{ productId: rx.id, quantity: 2 }, { productId: otc.id, quantity: 1 }], prescriptionDocumentId: upload.body.document.id });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.order.subtotal, rx.price * 2 + otc.price);
    const stockAfter = await db.one('SELECT stock FROM products WHERE id = $1', [rx.id]);
    assert.equal(stockAfter.stock, rx.stock - 2);

    const cancel = await patient.agent.post(`/api/orders/${ok.body.order.id}/cancel`);
    assert.equal(cancel.body.order.status, 'cancelled');
    const restored = await db.one('SELECT stock FROM products WHERE id = $1', [rx.id]);
    assert.equal(restored.stock, rx.stock);

    const file = await patient.agent.get(`/api/documents/${upload.body.document.id}/file`);
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'application/pdf');
  });

  test('disallowed upload types are rejected', async () => {
    const patient = await signUp('patient');
    const res = await patient.agent
      .post('/api/documents')
      .field('title', 'Script')
      .field('kind', 'other')
      .attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'x.html', contentType: 'text/html' });
    assert.equal(res.status, 400);
  });
});

describe('dashboards', () => {
  test('family overview, health twin, monthly report and admin insights respond with data', async () => {
    const admin = await makeAdmin();
    const patient = await signUp('patient', { dateOfBirth: '1948-02-02' });
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Daughter' });
    for (const s of [150, 155, 160, 158, 162, 165]) {
      await patient.agent.post('/api/vitals').send({ systolic: s, diastolic: 92, heartRate: 80 });
    }
    const overview = await family.agent.get(`/api/family/overview?patientId=${patient.user.id}`);
    assert.equal(overview.status, 200);
    assert.equal(overview.body.healthStatus, 'watch', 'out-of-range BP without a critical alert');
    const twin = await family.agent.get(`/api/twin?patientId=${patient.user.id}`);
    const sys = twin.body.metrics.find((m) => m.key === 'systolic');
    assert.equal(sys.readings, 6);
    assert.ok(twin.body.risks.find((r) => r.id === 'stroke').score >= 30);
    const report = await family.agent.get(`/api/reports/monthly?patientId=${patient.user.id}`);
    assert.equal(report.body.vitals.readings, 6);

    const overviewAdmin = await admin.agent.get('/api/admin/overview');
    assert.equal(overviewAdmin.status, 200);
    assert.equal(overviewAdmin.body.revenue.months.length, 6);
    const insights = await admin.agent.get('/api/admin/insights');
    assert.equal(insights.status, 200);
    assert.ok(Array.isArray(insights.body.optimisation.recommendations));
  });
});

describe('voice check-ins', () => {
  test('one unusual check-in is not alerted; a persistent change alerts the family', async () => {
    const patient = await signUp('patient');
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    const normal = { promptId: 'morning', durationS: 9, wordsPerMinute: 128, speechRatio: 0.8, pauseCount: 3, meanPause: 0.4 };
    for (let i = 0; i < 3; i++) assert.equal((await patient.agent.post('/api/voice').send(normal)).status, 201);
    const slow = { ...normal, wordsPerMinute: 92, speechRatio: 0.55, meanPause: 0.95 };
    const first = await patient.agent.post('/api/voice').send(slow);
    assert.ok(first.body.flags.includes('slower_speech'));
    assert.equal(first.body.alert, null, 'a single check-in never alerts');
    const second = await patient.agent.post('/api/voice').send(slow);
    assert.equal(second.body.alert.type, 'voice_change');
    const notes = await family.agent.get('/api/notifications');
    assert.ok(notes.body.notifications.some((n) => n.title.startsWith('Speech pattern change')));
    const list = await family.agent.get(`/api/voice?patientId=${patient.user.id}`);
    assert.equal(list.body.checkins.length, 5);
    assert.equal((await patient.agent.post('/api/voice').send({ ...normal, wordsPerMinute: 900 })).status, 400);
  });
});

