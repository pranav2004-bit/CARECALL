import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { api, db, inHours, makeAdmin, makeProfessional, request, setup, signUp, teardown } from './helpers.js';
import { materialiseDoses, processReminders } from '../src/services/scheduler.js';

let app;
before(async () => {
  app = await setup();
});
after(teardown);

/** Books, travels, checks in and completes a home visit; returns the booking id. */
async function completedVisit({ lat = 14.2, lng = 75.9 } = {}) {
  const patient = await signUp('patient', { lat, lng });
  const family = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Daughter' });
  const doc = await makeProfessional('doctor', { lat: lat + 0.001, lng: lng + 0.001 });
  const b = await family.agent.post('/api/bookings').send({ patientId: patient.user.id, serviceCode: 'doc-gp', scheduledAt: inHours(1) });
  assert.equal(b.status, 201, JSON.stringify(b.body));
  const id = b.body.booking.id;
  await doc.agent.post(`/api/bookings/${id}/start-travel`);
  await doc.agent.post(`/api/bookings/${id}/check-in`).send({ lat, lng });
  const done = await doc.agent.post(`/api/bookings/${id}/complete`).send({ diagnosis: 'Seasonal cold', treatment: 'Rest and fluids', paymentCollected: true, paymentMethod: 'upi' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return { id, patient, family, doc };
}

describe('consent', () => {
  test('signing up requires accepting the terms, and the acceptance is recorded', async () => {
    const base = { role: 'family', name: 'New Person', email: `c-${Date.now()}@example.com`, phone: '9845011111', password: 'Passw0rd!', city: 'Mysuru' };
    const refused = await api().post('/api/auth/register').send(base);
    assert.equal(refused.status, 400);
    assert.ok(refused.body.details.some((d) => d.field === 'acceptTerms'));

    const agent = request.agent(app);
    const ok = await agent.post('/api/auth/register').send({ ...base, acceptTerms: true });
    assert.equal(ok.status, 201);
    const c = await agent.get('/api/account/consents');
    assert.equal(c.body.upToDate, true);
    assert.deepEqual(c.body.consents.map((x) => x.kind).sort(), ['health_data', 'privacy', 'terms']);
  });

  test('people without a current consent can accept it from their profile', async () => {
    const user = await signUp('patient');
    await db.query('DELETE FROM consents WHERE user_id = $1', [user.user.id]);
    assert.equal((await user.agent.get('/api/account/consents')).body.upToDate, false);
    assert.equal((await user.agent.post('/api/account/consents')).status, 201);
    assert.equal((await user.agent.get('/api/account/consents')).body.upToDate, true);
  });
});

describe('download and delete my data', () => {
  test('the export holds the person’s own records and nobody else’s', async () => {
    const { patient } = await completedVisit({ lat: 14.3, lng: 75.8 });
    const other = await signUp('patient');
    await other.agent.post('/api/medications').send({ name: 'Secret-Med', dosage: '1', times: ['09:00'] });
    await patient.agent.post('/api/medications').send({ name: 'Amlodipine', dosage: '5 mg', times: ['09:00'] });

    const res = await patient.agent.get('/api/account/export');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-disposition'], /attachment; filename="carecall-my-data-/);
    assert.equal(res.body.account.email, patient.user.email);
    assert.equal(res.body.bookings.length, 1);
    assert.equal(res.body.visit_reports.length, 1);
    assert.ok(res.body.medications.some((m) => m.name === 'Amlodipine'));
    assert.ok(!JSON.stringify(res.body).includes('Secret-Med'));
    assert.ok(!JSON.stringify(res.body).includes('password_hash'));
    assert.equal(res.body.family.length, 1);
  });

  test('a patient deletes their account: health data goes, login stops working', async () => {
    const patient = await signUp('patient');
    await patient.agent.post('/api/medications').send({ name: 'Vitamin B12', dosage: '1', times: ['09:00'] });
    await patient.agent.post('/api/vitals').send({ heartRate: 76 });
    const wrong = await patient.agent.post('/api/account/delete').send({ password: 'nope', confirm: 'DELETE' });
    assert.equal(wrong.status, 400);
    const noConfirm = await patient.agent.post('/api/account/delete').send({ password: patient.password, confirm: 'yes' });
    assert.equal(noConfirm.status, 400);

    const del = await patient.agent.post('/api/account/delete').send({ password: patient.password, confirm: 'DELETE' });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    assert.equal(del.body.method, 'deleted');
    assert.equal((await db.one('SELECT count(*)::int AS n FROM medications WHERE patient_id = $1', [patient.user.id])).n, 0);
    assert.equal((await db.one('SELECT count(*)::int AS n FROM users WHERE id = $1', [patient.user.id])).n, 0);
    assert.equal((await api().post('/api/auth/login').send({ email: patient.user.email, password: patient.password })).status, 401);
    assert.equal((await api().get('/api/auth/me').set('Authorization', `Bearer ${patient.token}`)).status, 401);
  });

  test('a family member whose bookings others still need is anonymised instead', async () => {
    const { family, patient } = await completedVisit({ lat: 14.4, lng: 75.7 });
    const del = await family.agent.post('/api/account/delete').send({ password: family.password, confirm: 'DELETE' });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    assert.equal(del.body.method, 'anonymised');
    const row = await db.one('SELECT name, email, phone, deleted_at FROM users WHERE id = $1', [family.user.id]);
    assert.equal(row.name, 'Deleted account');
    assert.equal(row.phone, null);
    assert.ok(row.email.endsWith('@deleted.invalid'));
    assert.ok(row.deleted_at);
    assert.equal((await api().get('/api/auth/me').set('Authorization', `Bearer ${family.token}`)).status, 401, 'old tokens stop working');
    // The patient keeps their visit and no longer has the deleted person in their circle.
    const visits = await patient.agent.get('/api/bookings');
    assert.equal(visits.body.bookings.length, 1);
    assert.equal((await db.one('SELECT count(*)::int AS n FROM family_links WHERE family_id = $1', [family.user.id])).n, 0);
    assert.equal((await db.one('SELECT count(*)::int AS n FROM account_deletions')).n >= 1, true);
  });

  test('admins cannot delete themselves from the app', async () => {
    const admin = await makeAdmin();
    assert.equal((await admin.agent.post('/api/account/delete').send({ password: admin.password, confirm: 'DELETE' })).status, 403);
  });
});

describe('visit feedback', () => {
  test('family rates a completed visit once; the doctor sees the average; low ratings alert the desk', async () => {
    const admin = await makeAdmin();
    const { id, family, doc, patient } = await completedVisit({ lat: 14.5, lng: 75.6 });
    const ask = (await family.agent.get('/api/notifications')).body.notifications;
    assert.ok(ask.some((n) => n.kind === 'feedback' && n.link === `/bookings/${id}#feedback`), 'family is asked for feedback');

    assert.equal((await family.agent.post(`/api/bookings/${id}/feedback`).send({ rating: 6 })).status, 400);
    const ok = await family.agent.post(`/api/bookings/${id}/feedback`).send({ rating: 2, recommend: 5, comment: 'Came 40 minutes late' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal((await patient.agent.post(`/api/bookings/${id}/feedback`).send({ rating: 5 })).status, 400, 'only once per visit');
    assert.equal((await doc.agent.post(`/api/bookings/${id}/feedback`).send({ rating: 5 })).status, 403, 'professionals cannot rate themselves');

    const detail = await family.agent.get(`/api/bookings/${id}`);
    assert.equal(detail.body.booking.feedback.rating, 2);
    const earnings = await doc.agent.get('/api/pro/earnings');
    assert.equal(earnings.body.rating.average, 2);
    assert.equal(earnings.body.rating.count, 1);
    const desk = (await admin.agent.get('/api/notifications')).body.notifications;
    assert.ok(desk.some((n) => n.kind === 'feedback' && n.title.includes('Low rating')));
  });

  test('visits that are not completed cannot be rated', async () => {
    const patient = await signUp('patient', { lat: 14.6, lng: 75.5 });
    await makeProfessional('doctor', { lat: 14.601, lng: 75.501 });
    const b = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', scheduledAt: inHours(4) });
    assert.equal((await patient.agent.post(`/api/bookings/${b.body.booking.id}/feedback`).send({ rating: 5 })).status, 400);
  });
});

describe('pilot results report', () => {
  test('summarises visits, payments and feedback, with CSV downloads for admins only', async () => {
    const admin = await makeAdmin();
    const { id, family } = await completedVisit({ lat: 14.7, lng: 75.4 });
    await family.agent.post(`/api/bookings/${id}/feedback`).send({ rating: 5, recommend: 10, comment: '=HYPERLINK("x") lovely doctor' });

    const r = await admin.agent.get('/api/admin/pilot-report');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rep = r.body.report;
    assert.ok(rep.visits.completed >= 1);
    assert.ok(rep.feedback.responses >= 1);
    assert.ok(rep.money.offline >= 499);
    assert.ok(rep.services.some((s) => s.name));
    assert.ok(rep.comments.some((c) => c.comment.includes('lovely doctor')));

    const summary = await admin.agent.get('/api/admin/pilot-report/summary.csv');
    assert.equal(summary.status, 200);
    assert.match(summary.headers['content-type'], /text\/csv/);
    assert.ok(summary.text.startsWith('﻿metric,value'));
    assert.ok(summary.text.includes('Visits completed,'));

    const visits = await admin.agent.get('/api/admin/pilot-report/visits.csv');
    assert.ok(visits.text.includes('reference,created_at'));
    assert.ok(!visits.text.includes(family.user.email), 'no contact details in the visit list');

    const bad = await admin.agent.get('/api/admin/pilot-report?from=2026-12-01&to=2026-11-01');
    assert.equal(bad.status, 400);
    assert.equal((await family.agent.get('/api/admin/pilot-report')).status, 403);
  });
});

describe('professional documents', () => {
  test('a professional uploads documents; the desk reviews them; others cannot see them', async () => {
    const admin = await makeAdmin();
    const pro = await signUp('professional', { kind: 'nurse', lat: 14.8, lng: 75.3 });
    const up = await pro.agent
      .post('/api/pro/documents')
      .field('kind', 'registration')
      .field('number', 'KNC-12345')
      .attach('file', Buffer.from('%PDF-1.4 registration'), { filename: 'knc.pdf', contentType: 'application/pdf' });
    assert.equal(up.status, 201, JSON.stringify(up.body));
    const docId = up.body.document.id;
    assert.equal((await pro.agent.post('/api/pro/documents').field('kind', 'registration').attach('file', Buffer.from('<html>'), { filename: 'x.html', contentType: 'text/html' })).status, 400);

    const list = await admin.agent.get('/api/admin/professionals');
    const row = list.body.professionals.find((p) => p.user_id === pro.user.id);
    assert.equal(row.documents_pending, 1);
    const file = await admin.agent.get(`/api/admin/pro-documents/${docId}/file`);
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'application/pdf');

    const other = await makeProfessional('nurse');
    assert.equal((await other.agent.get(`/api/pro/documents/${docId}/file`)).status, 404);
    const patient = await signUp('patient');
    assert.equal((await patient.agent.get(`/api/admin/pro-documents/${docId}/file`)).status, 403);

    const rejected = await admin.agent.post(`/api/admin/pro-documents/${docId}/review`).send({ status: 'rejected', note: 'Photo is blurred' });
    assert.equal(rejected.body.document.status, 'rejected');
    const notes = (await pro.agent.get('/api/notifications')).body.notifications;
    assert.ok(notes.some((n) => n.body === 'Photo is blurred'));
    await admin.agent.post(`/api/admin/pro-documents/${docId}/review`).send({ status: 'approved' });
    assert.equal((await pro.agent.delete(`/api/pro/documents/${docId}`)).status, 400, 'approved documents stay');
    const mine = await pro.agent.get('/api/pro/documents');
    assert.equal(mine.body.documents[0].status, 'approved');
  });
});

describe('reminders after downtime', () => {
  test('a dose that came due while the server slept still gets a late reminder', async () => {
    const patient = await signUp('patient');
    await patient.agent.post('/api/medications').send({ name: 'Thyronorm', dosage: '50 mcg', times: ['07:00'] });
    // 07:00 IST = 01:30 UTC. The server wakes at 07:35 IST, inside the 60-minute grace period.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const wake = new Date(`${today}T02:05:00Z`);
    await materialiseDoses(wake);
    await processReminders(wake);
    const notes = (await patient.agent.get('/api/notifications')).body.notifications;
    assert.ok(notes.some((n) => n.title === 'Thyronorm was due at 7:00 am'), JSON.stringify(notes.map((n) => n.title)));
  });
});
