import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { api, db, makeProfessional, setup, signUp, teardown } from './helpers.js';

before(setup);
after(teardown);

describe('authentication', () => {
  test('patient registers, gets a session cookie and a family code', async () => {
    const { agent, user, token } = await signUp('patient');
    assert.equal(user.role, 'patient');
    assert.ok(token);
    assert.match(user.profile.family_code, /^[A-Z2-9]{8}$/);
    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.id, user.id);
  });

  test('session probe returns null for anonymous visitors and the user when signed in', async () => {
    const anon = await api().get('/api/auth/session');
    assert.equal(anon.status, 200);
    assert.equal(anon.body.user, null);
    const { agent, user } = await signUp('family');
    const me = await agent.get('/api/auth/session');
    assert.equal(me.body.user.id, user.id);
  });

  test('bearer token works for the mobile app', async () => {
    const { token, user } = await signUp('patient');
    const me = await api().get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(me.body.user.id, user.id);
  });

  test('validation errors are reported per field', async () => {
    const res = await api().post('/api/auth/register').send({ role: 'patient', name: 'A', email: 'nope', phone: '1', password: 'short', city: 'X' });
    assert.equal(res.status, 400);
    const fields = res.body.details.map((d) => d.field);
    for (const f of ['name', 'email', 'phone', 'password', 'city', 'address', 'acceptTerms']) assert.ok(fields.includes(f), `missing ${f}`);
  });

  test('duplicate email is rejected with 409', async () => {
    const first = await signUp('family');
    const res = await api().post('/api/auth/register').send({
      role: 'family', name: 'Copy Cat', email: first.user.email, phone: '9845000000', password: 'Passw0rd!', city: 'Pune', acceptTerms: true,
    });
    assert.equal(res.status, 409);
  });

  test('wrong password is rejected; correct one signs in', async () => {
    const { user, password } = await signUp('family');
    const bad = await api().post('/api/auth/login').send({ email: user.email, password: 'Wrong1234' });
    assert.equal(bad.status, 401);
    const ok = await api().post('/api/auth/login').send({ email: user.email, password });
    assert.equal(ok.status, 200);
    assert.ok(ok.headers['set-cookie'][0].includes('HttpOnly'));
  });

  test('family member links with a patient code and gains access', async () => {
    const patient = await signUp('patient');
    const family = await signUp('family');
    const before = await family.agent.get(`/api/vitals?patientId=${patient.user.id}`);
    assert.equal(before.status, 403);
    const link = await family.agent.post('/api/family/link').send({ code: patient.user.profile.family_code, relation: 'Daughter' });
    assert.equal(link.status, 201);
    const after = await family.agent.get(`/api/vitals?patientId=${patient.user.id}`);
    assert.equal(after.status, 200);
    const members = await patient.agent.get('/api/family/members');
    assert.equal(members.body.members[0].relation, 'Daughter');
  });

  test('a family member can register with the code directly', async () => {
    const patient = await signUp('patient');
    const fam = await signUp('family', { familyCode: patient.user.profile.family_code, relation: 'Son' });
    const list = await fam.agent.get('/api/family/patients');
    assert.equal(list.body.patients[0].id, patient.user.id);
  });

  test('professionals cannot read unrelated patients', async () => {
    const patient = await signUp('patient');
    const nurse = await makeProfessional('nurse');
    const res = await nurse.agent.get(`/api/pro/patients/${patient.user.id}`);
    assert.equal(res.status, 403);
  });

  test('profile updates persist (patient conditions & reminder channels)', async () => {
    const { agent } = await signUp('patient');
    const res = await agent.patch('/api/auth/me').send({ conditions: ['Hypertension'], reminderChannels: ['app', 'voice'], bloodGroup: 'O+' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.user.profile.conditions, ['Hypertension']);
    assert.deepEqual(res.body.user.profile.reminder_channels, ['app', 'voice']);
  });

  test('admin routes are forbidden to other roles', async () => {
    const { agent } = await signUp('patient');
    assert.equal((await agent.get('/api/admin/overview')).status, 403);
    assert.equal((await api().get('/api/admin/overview')).status, 401);
  });

  test('unknown API routes return JSON 404', async () => {
    const { agent } = await signUp('family');
    const res = await agent.get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.ok(res.body.error);
    // A malformed id is a clean 404, not a server error.
    assert.equal((await agent.get('/api/bookings/not-a-real-id')).status, 404);
    // Anonymous callers learn nothing about which routes exist.
    assert.equal((await api().get('/api/does-not-exist')).status, 401);
    const count = await db.one('SELECT count(*)::int AS n FROM users');
    assert.ok(count.n > 0);
  });
});
