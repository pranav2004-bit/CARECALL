import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { db, inHours, makeAdmin, makeProfessional, setup, signUp, teardown } from './helpers.js';

before(setup);
after(teardown);

describe('platform workflow: request → assign → visit → records → family → follow-up', () => {
  test('nearest available professional of the right kind is assigned', async () => {
    const patient = await signUp('patient'); // MG Road 12.9716, 77.5946
    const far = await makeProfessional('doctor', { lat: 13.05, lng: 77.7, specialization: 'General Medicine' }); // ~14 km
    const near = await makeProfessional('doctor', { lat: 12.975, lng: 77.6, specialization: 'General Medicine' }); // ~0.7 km
    await makeProfessional('nurse', { lat: 12.972, lng: 77.595 }); // nearest of all, wrong kind
    const res = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', scheduledAt: inHours(3) });
    assert.equal(res.status, 201);
    assert.equal(res.body.booking.status, 'assigned');
    assert.equal(res.body.booking.professional_id, near.user.id);
    assert.ok(res.body.booking.distance_km < 2);
    assert.notEqual(res.body.booking.professional_id, far.user.id);
    assert.equal(res.body.booking.price, 499);
  });

  test('busy professionals are skipped for overlapping slots', async () => {
    const p1 = await signUp('patient', { lat: 12.9, lng: 77.5 });
    const p2 = await signUp('patient', { lat: 12.9, lng: 77.5 });
    const only = await makeProfessional('physio', { lat: 12.901, lng: 77.501 });
    const at = inHours(5);
    const a = await p1.agent.post('/api/bookings').send({ serviceCode: 'physio-joint', scheduledAt: at });
    const b = await p2.agent.post('/api/bookings').send({ serviceCode: 'physio-joint', scheduledAt: at });
    assert.equal(a.body.booking.professional_id, only.user.id);
    assert.equal(b.body.booking.status, 'requested', 'second booking waits for manual assignment');
  });

  test('full home visit lifecycle updates records, medicines, family and schedules follow-up', async () => {
    const patient = await signUp('patient', { lat: 12.95, lng: 77.62 });
    const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    const doc = await makeProfessional('doctor', { lat: 12.951, lng: 77.621, specialization: 'Geriatric Medicine' });

    const created = await family.agent
      .post('/api/bookings')
      .send({ patientId: patient.user.id, serviceCode: 'doc-geriatric', scheduledAt: inHours(1), symptoms: 'Dizzy in the mornings', urgency: 'urgent' });
    assert.equal(created.status, 201);
    const id = created.body.booking.id;
    assert.equal(created.body.booking.professional_id, doc.user.id);
    assert.equal(created.body.booking.price, 1999, 'priority slot is priced at the top of the range');

    // Professional workflow
    assert.equal((await doc.agent.post(`/api/bookings/${id}/complete`).send({ diagnosis: 'x', treatment: 'y' })).status, 400, 'cannot complete before check-in');
    assert.equal((await doc.agent.post(`/api/bookings/${id}/start-travel`)).body.booking.status, 'en_route');
    const noGps = await doc.agent.post(`/api/bookings/${id}/check-in`).send({});
    assert.equal(noGps.status, 400, 'home visits need GPS to check in');
    const checkIn = await doc.agent.post(`/api/bookings/${id}/check-in`).send({ lat: 12.9501, lng: 77.6201 });
    assert.equal(checkIn.status, 200);
    assert.equal(checkIn.body.booking.status, 'in_progress');
    assert.ok(checkIn.body.distanceMetres < 50);

    const done = await doc.agent.post(`/api/bookings/${id}/complete`).send({
      diagnosis: 'Orthostatic hypotension',
      treatment: 'Hydration advice, BP medicine timing changed',
      prescription: [{ name: 'Fludrocortisone', dosage: '0.1 mg', times: ['08:00'], durationDays: 14 }],
      followUpInDays: 7,
      vitals: { systolic: 118, diastolic: 74, heartRate: 80 },
      paymentCollected: true,
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.booking.status, 'completed');
    assert.equal(done.body.booking.payment_status, 'paid');
    assert.ok(done.body.booking.report.diagnosis.includes('Orthostatic'));
    assert.ok(done.body.booking.attendance.check_out_at);

    // Follow-up booked with the same doctor
    assert.equal(done.body.followUp.professional_id, doc.user.id);
    assert.equal(done.body.followUp.is_follow_up, true);

    // Records & medicines updated
    const records = await patient.agent.get('/api/records');
    assert.equal(records.body.reports.length, 1);
    const meds = await patient.agent.get('/api/medications');
    assert.equal(meds.body.medications[0].name, 'Fludrocortisone');
    const vitals = await family.agent.get(`/api/vitals?patientId=${patient.user.id}`);
    assert.equal(vitals.body.vitals[0].source, 'visit');

    // Family notified at each step
    const notes = await family.agent.get('/api/notifications');
    const titles = notes.body.notifications.map((n) => n.title).join(' | ');
    assert.match(titles, /will attend/);
    assert.match(titles, /on the way/);
    assert.match(titles, /arrived/);
    assert.match(titles, /Visit completed/);

    // Doctor now has access to the patient's chart; earnings reflect the visit
    assert.equal((await doc.agent.get(`/api/pro/patients/${patient.user.id}`)).status, 200);
    const earnings = await doc.agent.get('/api/pro/earnings');
    assert.equal(earnings.body.gross.lifetime, 1999);
    assert.equal(earnings.body.payout.lifetime, Math.round(1999 * 0.8));
  });

  test('declining hands the visit to the next nearest professional', async () => {
    const patient = await signUp('patient', { lat: 13.1, lng: 77.5 });
    const first = await makeProfessional('lab_tech', { lat: 13.101, lng: 77.501 });
    const second = await makeProfessional('lab_tech', { lat: 13.12, lng: 77.52 });
    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'diag-blood', scheduledAt: inHours(2) });
    assert.equal(b.body.booking.professional_id, first.user.id);
    const decline = await first.agent.post(`/api/bookings/${b.body.booking.id}/decline`);
    assert.equal(decline.body.reassigned, true);
    const after = await patient.agent.get(`/api/bookings/${b.body.booking.id}`);
    assert.equal(after.body.booking.professional_id, second.user.id);
    assert.equal((await first.agent.get(`/api/bookings/${b.body.booking.id}`)).status, 403);
  });

  test('admin can manually assign an unassigned request', async () => {
    const admin = await makeAdmin();
    const patient = await signUp('patient', { lat: 20, lng: 80 }); // nobody nearby
    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'nurse-wound', scheduledAt: inHours(4) });
    assert.equal(b.body.booking.status, 'requested');
    const nurse = await makeProfessional('nurse', { lat: 12.9, lng: 77.6 });
    const wrongKind = await makeProfessional('physio');
    assert.equal((await admin.agent.post(`/api/bookings/${b.body.booking.id}/reassign`).send({ professionalId: wrongKind.user.id })).status, 400);
    const res = await admin.agent.post(`/api/bookings/${b.body.booking.id}/reassign`).send({ professionalId: nurse.user.id });
    assert.equal(res.body.booking.status, 'assigned');
    assert.equal(res.body.booking.professional_id, nurse.user.id);
  });

  test('cancelling notifies the professional and blocks further changes', async () => {
    const patient = await signUp('patient', { lat: 12.8, lng: 77.6 });
    const nurse = await makeProfessional('nurse', { lat: 12.801, lng: 77.601 });
    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'nurse-injection', scheduledAt: inHours(6) });
    const cancel = await patient.agent.post(`/api/bookings/${b.body.booking.id}/cancel`).send({ reason: 'Feeling better' });
    assert.equal(cancel.body.booking.status, 'cancelled');
    assert.equal((await patient.agent.post(`/api/bookings/${b.body.booking.id}/cancel`).send({})).status, 400);
    const proNotes = await nurse.agent.get('/api/notifications');
    assert.ok(proNotes.body.notifications.some((n) => n.title === 'Visit cancelled'));
  });

  test('video consultations are only allowed for video-capable services', async () => {
    const patient = await signUp('patient');
    const bad = await patient.agent.post('/api/bookings').send({ serviceCode: 'nurse-wound', mode: 'video', scheduledAt: inHours(2) });
    assert.equal(bad.status, 400);
    const past = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', scheduledAt: new Date(Date.now() - 86_400_000).toISOString() });
    assert.equal(past.status, 400);
  });

  test('plan allowances make included visits free until used up', async () => {
    const patient = await signUp('patient', { lat: 12.7, lng: 77.4 });
    await makeProfessional('doctor', { lat: 12.701, lng: 77.401 });
    const sub = await patient.agent.post('/api/subscriptions').send({ planCode: 'gold' });
    assert.equal(sub.status, 201);
    const prices = [];
    for (const h of [10, 30, 50]) {
      const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', scheduledAt: inHours(h) });
      prices.push([b.body.booking.price, b.body.booking.covered_by_plan]);
    }
    assert.deepEqual(prices, [[0, true], [0, true], [499, false]]);
    const usage = await patient.agent.get('/api/subscriptions');
    assert.equal(usage.body.usage.doctor, 2);
  });

  test('platinum plan assigns the nearest nurse as care manager', async () => {
    const patient = await signUp('patient', { lat: 12.6, lng: 77.3 });
    const nurse = await makeProfessional('nurse', { lat: 12.601, lng: 77.301 });
    const res = await patient.agent.post('/api/subscriptions').send({ planCode: 'platinum' });
    assert.equal(res.body.careManager.id, nurse.user.id);
    const row = await db.one('SELECT care_manager_id FROM patient_profiles WHERE user_id = $1', [patient.user.id]);
    assert.equal(row.care_manager_id, nurse.user.id);
    // Care manager can open the chart without any booking.
    assert.equal((await nurse.agent.get(`/api/pro/patients/${patient.user.id}`)).status, 200);
  });
});
