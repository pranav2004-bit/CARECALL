import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireAuth, SESSION_COOKIE, sessionCookieOptions, signToken, tokenFromRequest, userFromToken } from '../middleware/auth.js';
import { badRequest, conflict, unauthorized } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { LEGAL_VERSION } from '../services/legal.js';
import { randomCode } from '../services/util.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

const phone = z
  .string()
  .trim()
  .regex(/^(\+?\d[\d\s-]{8,15})$/, 'Enter a valid phone number');
const password = z.string().min(8, 'Use at least 8 characters').max(100).regex(/\d/, 'Include at least one number');
const lat = z.number().min(-90).max(90).nullable().optional();
const lng = z.number().min(-180).max(180).nullable().optional();

const RegisterSchema = z
  .object({
    role: z.enum(['patient', 'family', 'professional']),
    name: z.string().trim().min(2, 'Enter your full name').max(80),
    email: z.email('Enter a valid email').trim().toLowerCase(),
    phone,
    password,
    city: z.string().trim().min(2, 'Enter your city').max(60),
    address: z.string().trim().max(240).optional(),
    lat,
    lng,
    dateOfBirth: z.iso.date().optional(),
    gender: z.enum(['female', 'male', 'other']).optional(),
    familyCode: z.string().trim().toUpperCase().optional(),
    relation: z.string().trim().max(40).optional(),
    kind: z.enum(['doctor', 'nurse', 'physio', 'caregiver', 'lab_tech', 'ambulance']).optional(),
    specialization: z.string().trim().max(80).optional(),
    qualification: z.string().trim().max(120).optional(),
    experienceYears: z.number().int().min(0).max(60).optional(),
    // Terms, privacy notice and consent to process health data — required to register.
    acceptTerms: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.role === 'patient' && !v.address) ctx.addIssue({ code: 'custom', path: ['address'], message: 'Home address is needed for visits' });
    if (v.acceptTerms !== true) ctx.addIssue({ code: 'custom', path: ['acceptTerms'], message: 'Please read and accept the terms and privacy notice' });
    if (v.role === 'professional' && !v.kind) ctx.addIssue({ code: 'custom', path: ['kind'], message: 'Choose your profession' });
  });

async function profileFor(user) {
  if (user.role === 'patient') {
    return db.one(
      `SELECT date_of_birth, gender, blood_group, conditions, allergies, emergency_contact, mobility, reminder_channels, family_code,
              care_manager_id, (SELECT name FROM users WHERE id = care_manager_id) AS care_manager_name,
              insurer_org_id, policy_number, (SELECT name FROM organisations WHERE id = insurer_org_id) AS insurer_name
       FROM patient_profiles WHERE user_id = $1`,
      [user.id],
    );
  }
  if (user.role === 'professional') {
    return db.one(
      `SELECT kind, specialization, qualification, experience_years, languages, available, verified, service_radius_km, vehicle_number
       FROM professional_profiles WHERE user_id = $1`,
      [user.id],
    );
  }
  if (user.role === 'partner') {
    return db.one(`SELECT o.id AS org_id, o.kind AS org_kind, o.name AS org_name FROM users u JOIN organisations o ON o.id = u.org_id WHERE u.id = $1`, [user.id]);
  }
  return null;
}

async function publicUser(id) {
  const user = await db.one('SELECT id, role, name, email, phone, city, address, lat, lng, created_at FROM users WHERE id = $1', [id]);
  return { ...user, profile: await profileFor(user) };
}

function startSession(res, user) {
  const token = signToken(user);
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
  return token;
}

router.post('/register', authLimiter, validate(RegisterSchema), async (req, res) => {
  const b = req.body;
  if (await db.one('SELECT 1 FROM users WHERE email = $1', [b.email])) {
    throw conflict('An account with this email already exists. Try signing in.');
  }
  let familyTarget = null;
  if (b.role === 'family' && b.familyCode) {
    familyTarget = await db.one('SELECT user_id FROM patient_profiles WHERE family_code = $1', [b.familyCode]);
    if (!familyTarget) throw badRequest('That family code was not recognised', [{ field: 'familyCode', message: 'Code not found' }]);
  }
  const hash = await bcrypt.hash(b.password, 10);
  const user = await db.transaction(async (tx) => {
    const { rows } = await tx.query(
      `INSERT INTO users (role, name, email, phone, password_hash, city, address, lat, lng)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, role`,
      [b.role, b.name, b.email, b.phone, hash, b.city, b.address ?? null, b.lat ?? null, b.lng ?? null],
    );
    const u = rows[0];
    if (b.role === 'patient') {
      await tx.query(
        `INSERT INTO patient_profiles (user_id, date_of_birth, gender, family_code) VALUES ($1,$2,$3,$4)`,
        [u.id, b.dateOfBirth ?? null, b.gender ?? null, randomCode(8)],
      );
    }
    if (b.role === 'professional') {
      await tx.query(
        `INSERT INTO professional_profiles (user_id, kind, specialization, qualification, experience_years)
         VALUES ($1,$2,$3,$4,$5)`,
        [u.id, b.kind, b.specialization ?? null, b.qualification ?? null, b.experienceYears ?? 0],
      );
    }
    for (const kind of ['terms', 'privacy', 'health_data']) {
      await tx.query(`INSERT INTO consents (user_id, kind, version, ip) VALUES ($1,$2,$3,$4)`, [u.id, kind, LEGAL_VERSION, req.ip ?? null]);
    }
    if (familyTarget) {
      await tx.query(`INSERT INTO family_links (family_id, patient_id, relation) VALUES ($1,$2,$3)`, [
        u.id,
        familyTarget.user_id,
        b.relation || 'Family',
      ]);
    }
    return u;
  });
  const token = startSession(res, user);
  res.status(201).json({ user: await publicUser(user.id), token });
});

const LoginSchema = z.object({
  email: z.email('Enter a valid email').trim().toLowerCase(),
  password: z.string().min(1, 'Enter your password'),
});

router.post('/login', authLimiter, validate(LoginSchema), async (req, res) => {
  const row = await db.one('SELECT id, role, password_hash FROM users WHERE email = $1', [req.body.email]);
  const ok = row && (await bcrypt.compare(req.body.password, row.password_hash));
  if (!ok) throw unauthorized('Email or password is incorrect');
  await db.query('UPDATE users SET last_active_at = now() WHERE id = $1', [row.id]);
  const token = startSession(res, row);
  res.json({ user: await publicUser(row.id), token });
});

router.post('/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(), maxAge: undefined });
  res.json({ ok: true });
});

/** Session probe for app start-up: anonymous visitors get { user: null } rather than a 401. */
router.get('/session', async (req, res) => {
  const user = await userFromToken(tokenFromRequest(req));
  if (!user) return res.json({ user: null });
  await db.query('UPDATE users SET last_active_at = now() WHERE id = $1', [user.id]);
  res.json({ user: await publicUser(user.id) });
});

router.get('/me', requireAuth, async (req, res) => {
  await db.query('UPDATE users SET last_active_at = now() WHERE id = $1', [req.user.id]);
  res.json({ user: await publicUser(req.user.id) });
});

const UpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: phone.optional(),
  city: z.string().trim().min(2).max(60).optional(),
  address: z.string().trim().max(240).optional(),
  lat,
  lng,
  // patient
  dateOfBirth: z.iso.date().nullable().optional(),
  gender: z.enum(['female', 'male', 'other']).nullable().optional(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullable().optional(),
  conditions: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  allergies: z.string().trim().max(240).nullable().optional(),
  emergencyContact: z.string().trim().max(120).nullable().optional(),
  mobility: z.enum(['independent', 'needs_support', 'wheelchair', 'bedridden']).nullable().optional(),
  reminderChannels: z.array(z.enum(['app', 'sms', 'whatsapp', 'voice'])).min(1).optional(),
  insurerOrgId: z.uuid().nullable().optional(),
  policyNumber: z.string().trim().max(40).nullable().optional(),
  // professional
  available: z.boolean().optional(),
  specialization: z.string().trim().max(80).nullable().optional(),
  qualification: z.string().trim().max(120).nullable().optional(),
  languages: z.string().trim().max(120).nullable().optional(),
  serviceRadiusKm: z.number().int().min(1).max(60).optional(),
});

function setClause(map, startIndex = 1) {
  const entries = Object.entries(map).filter(([, v]) => v !== undefined);
  return {
    sql: entries.map(([col], i) => `${col} = $${i + startIndex}`).join(', '),
    values: entries.map(([, v]) => v),
  };
}

router.patch('/me', requireAuth, validate(UpdateSchema), async (req, res) => {
  const b = req.body;
  const userSet = setClause({ name: b.name, phone: b.phone, city: b.city, address: b.address, lat: b.lat, lng: b.lng });
  if (userSet.values.length) {
    await db.query(`UPDATE users SET ${userSet.sql} WHERE id = $${userSet.values.length + 1}`, [...userSet.values, req.user.id]);
  }
  if (req.user.role === 'patient') {
    if (b.insurerOrgId && !(await db.one(`SELECT 1 FROM organisations WHERE id = $1 AND kind = 'insurer' AND active`, [b.insurerOrgId]))) {
      throw badRequest('Choose an insurer from the list', [{ field: 'insurerOrgId', message: 'Unknown insurer' }]);
    }
    const s = setClause({
      date_of_birth: b.dateOfBirth,
      gender: b.gender,
      blood_group: b.bloodGroup,
      conditions: b.conditions,
      allergies: b.allergies,
      emergency_contact: b.emergencyContact,
      mobility: b.mobility,
      reminder_channels: b.reminderChannels,
      insurer_org_id: b.insurerOrgId,
      policy_number: b.policyNumber,
    });
    if (s.values.length) await db.query(`UPDATE patient_profiles SET ${s.sql} WHERE user_id = $${s.values.length + 1}`, [...s.values, req.user.id]);
  }
  if (req.user.role === 'professional') {
    const s = setClause({
      available: b.available,
      specialization: b.specialization,
      qualification: b.qualification,
      languages: b.languages,
      service_radius_km: b.serviceRadiusKm,
    });
    if (s.values.length) await db.query(`UPDATE professional_profiles SET ${s.sql} WHERE user_id = $${s.values.length + 1}`, [...s.values, req.user.id]);
  }
  res.json({ user: await publicUser(req.user.id) });
});

router.post(
  '/change-password',
  requireAuth,
  authLimiter,
  validate(z.object({ currentPassword: z.string().min(1), newPassword: password })),
  async (req, res) => {
    const row = await db.one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!(await bcrypt.compare(req.body.currentPassword, row.password_hash))) {
      throw badRequest('Current password is incorrect', [{ field: 'currentPassword', message: 'Incorrect password' }]);
    }
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(req.body.newPassword, 10), req.user.id]);
    res.json({ ok: true });
  },
);

export default router;
