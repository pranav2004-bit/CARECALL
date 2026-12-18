import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
// Keep test uploads out of the development uploads folder.
process.env.UPLOAD_DIR = path.join(os.tmpdir(), 'carecall-test-uploads');
// Make sure no real provider is called from tests.
for (const k of ['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_DEPLOYMENT', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'DATABASE_URL', 'SMTP_HOST', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']) {
  process.env[k] = '';
}

const { default: request } = await import('supertest');
const { createApp } = await import('../src/app.js');
const { initDb, closeDb, db } = await import('../src/db/index.js');
const { seedCatalog } = await import('../src/db/seed.js');
const { settleBackgroundSends } = await import('../src/services/notify.js');

export { db, request };

let app;
let counter = 0;

export async function setup() {
  await initDb({ memory: true });
  await seedCatalog();
  app = createApp();
  return app;
}

export async function teardown() {
  await settleBackgroundSends();
  await closeDb();
}

export const api = () => request(app);

/** Registers a user and returns a supertest agent that carries the session cookie. */
export async function signUp(role, overrides = {}) {
  counter += 1;
  const agent = request.agent(app);
  const body = {
    role,
    name: `${role} user ${counter}`,
    email: `${role}${counter}-${Date.now()}@example.com`,
    phone: `98450${String(10000 + counter).slice(-5)}`,
    password: 'Passw0rd!',
    city: 'Bengaluru',
    acceptTerms: true,
    ...(role === 'patient' ? { address: '12, MG Road, Bengaluru', lat: 12.9716, lng: 77.5946, dateOfBirth: '1950-05-01' } : {}),
    ...overrides,
  };
  const res = await agent.post('/api/auth/register').send(body);
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, user: res.body.user, token: res.body.token, password: body.password };
}

/** Creates a verified professional at a location. */
export async function makeProfessional(kind, { lat = 12.975, lng = 77.6, specialization } = {}) {
  const pro = await signUp('professional', { kind, specialization, lat, lng });
  await db.query('UPDATE professional_profiles SET verified = true WHERE user_id = $1', [pro.user.id]);
  return pro;
}

export async function makeAdmin() {
  const a = await signUp('family');
  await db.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [a.user.id]);
  return a;
}

export const inHours = (h) => new Date(Date.now() + h * 3600_000).toISOString();
