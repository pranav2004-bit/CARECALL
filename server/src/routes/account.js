import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireAuth, SESSION_COOKIE, sessionCookieOptions } from '../middleware/auth.js';
import { badRequest, forbidden } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { LEGAL_VERSION } from '../services/legal.js';

/**
 * The person's rights over their own data (India's DPDP Act 2023): see what they agreed to,
 * download everything CareCall holds about them, and delete their account.
 */
const router = Router();
router.use(requireAuth);

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isTest ? 1000 : 10, standardHeaders: 'draft-8', legacyHeaders: false });

router.get('/consents', async (req, res) => {
  const rows = await db.many('SELECT kind, version, accepted_at, withdrawn_at FROM consents WHERE user_id = $1 ORDER BY accepted_at DESC', [req.user.id]);
  res.json({ consents: rows, currentVersion: LEGAL_VERSION, upToDate: ['terms', 'privacy', 'health_data'].every((k) => rows.some((r) => r.kind === k && r.version === LEGAL_VERSION && !r.withdrawn_at)) });
});

/** Accept the current version (people who registered before consent was asked, or after a wording change). */
router.post('/consents', async (req, res) => {
  for (const kind of ['terms', 'privacy', 'health_data']) {
    await db.query('INSERT INTO consents (user_id, kind, version, ip) VALUES ($1,$2,$3,$4)', [req.user.id, kind, LEGAL_VERSION, req.ip ?? null]);
  }
  res.status(201).json({ ok: true, version: LEGAL_VERSION });
});

// Patient-keyed tables included in a patient's export. Binary file contents are left out
// (each document can be downloaded from Health records); everything else is included.
const PATIENT_TABLES = {
  bookings: 'SELECT b.*, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id WHERE b.patient_id = $1 ORDER BY b.created_at',
  visit_reports: 'SELECT * FROM visit_reports WHERE patient_id = $1 ORDER BY created_at',
  visit_feedback: 'SELECT * FROM visit_feedback WHERE patient_id = $1 ORDER BY created_at',
  documents: 'SELECT id, title, kind, file_name, mime_type, size_bytes, created_at FROM documents WHERE patient_id = $1 ORDER BY created_at',
  vitals: 'SELECT * FROM vitals WHERE patient_id = $1 ORDER BY recorded_at',
  medications: 'SELECT * FROM medications WHERE patient_id = $1 ORDER BY created_at',
  medication_doses: 'SELECT * FROM medication_doses WHERE patient_id = $1 ORDER BY scheduled_for',
  alerts: 'SELECT * FROM alerts WHERE patient_id = $1 ORDER BY created_at',
  triage_sessions: 'SELECT * FROM triage_sessions WHERE patient_id = $1 ORDER BY created_at',
  care_notes: 'SELECT * FROM care_notes WHERE patient_id = $1 ORDER BY created_at',
  voice_checkins: 'SELECT * FROM voice_checkins WHERE patient_id = $1 ORDER BY created_at',
  devices: 'SELECT id, name, kind, key_prefix, created_at, last_seen_at, revoked_at FROM devices WHERE patient_id = $1',
  icu_episodes: 'SELECT * FROM icu_episodes WHERE patient_id = $1',
  subscriptions: 'SELECT s.*, p.name AS plan_name FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.patient_id = $1',
  orders: 'SELECT * FROM orders WHERE patient_id = $1 ORDER BY created_at',
  payments: 'SELECT kind, ref_id, amount_paise, currency, provider, method, status, created_at, paid_at FROM payments WHERE patient_id = $1 ORDER BY created_at',
  family: `SELECT u.name, u.email, u.phone, l.relation, l.created_at FROM family_links l JOIN users u ON u.id = l.family_id WHERE l.patient_id = $1`,
};

async function safeMany(sql, params) {
  try {
    return await db.many(sql, params);
  } catch {
    return [];
  }
}

router.get('/export', limiter, async (req, res) => {
  const id = req.user.id;
  const account = await db.one('SELECT id, role, name, email, phone, city, address, lat, lng, created_at, last_active_at FROM users WHERE id = $1', [id]);
  const data = {
    exportedAt: new Date().toISOString(),
    note: 'Everything CareCall holds about you. Uploaded files are listed here and can be downloaded one by one from Health records.',
    account,
    consents: await db.many('SELECT kind, version, accepted_at, withdrawn_at FROM consents WHERE user_id = $1', [id]),
    notifications: await db.many('SELECT kind, title, body, created_at, read_at FROM notifications WHERE user_id = $1 ORDER BY created_at', [id]),
    messagesSent: await db.many('SELECT channel, to_number AS "to", body, status, created_at FROM outbound_messages WHERE user_id = $1 ORDER BY created_at', [id]),
  };
  if (req.user.role === 'patient') {
    data.profile = await db.one('SELECT * FROM patient_profiles WHERE user_id = $1', [id]);
    for (const [key, sql] of Object.entries(PATIENT_TABLES)) data[key] = await safeMany(sql, [id]);
  }
  if (req.user.role === 'family') {
    data.caringFor = await db.many(`SELECT u.name, l.relation, l.created_at FROM family_links l JOIN users u ON u.id = l.patient_id WHERE l.family_id = $1`, [id]);
    data.bookingsMade = await safeMany('SELECT reference, status, scheduled_at, price, created_at FROM bookings WHERE created_by = $1 ORDER BY created_at', [id]);
    data.feedbackGiven = await safeMany('SELECT booking_id, rating, recommend, comment, created_at FROM visit_feedback WHERE author_id = $1', [id]);
  }
  if (req.user.role === 'professional') {
    data.profile = await db.one('SELECT * FROM professional_profiles WHERE user_id = $1', [id]);
    data.visits = await safeMany('SELECT reference, status, scheduled_at, completed_at, price FROM bookings WHERE professional_id = $1 ORDER BY scheduled_at', [id]);
    data.documents = await safeMany('SELECT kind, number, file_name, status, created_at FROM professional_documents WHERE professional_id = $1', [id]);
  }
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="carecall-my-data-${stamp}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  res.json(data);
});

const DeleteSchema = z.object({
  password: z.string().min(1, 'Enter your password'),
  confirm: z.literal('DELETE', { error: 'Type DELETE to confirm' }),
});

/**
 * Deletes the account. A patient's health data goes with it. When other people's records
 * still point at this account (a visit report a doctor wrote, a booking a son made for his
 * mother), the account is anonymised instead: name, contact details, login and personal
 * settings are erased and only the bare record of the shared activity remains.
 */
router.post('/delete', limiter, validate(DeleteSchema), async (req, res) => {
  if (!['patient', 'family', 'professional'].includes(req.user.role)) throw forbidden('This account is closed by the CareCall team');
  const row = await db.one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(req.body.password, row.password_hash))) {
    throw badRequest('Password is incorrect', [{ field: 'password', message: 'Incorrect password' }]);
  }
  const id = req.user.id;
  let method = 'deleted';
  try {
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM users WHERE id = $1', [id]);
    });
  } catch (err) {
    if (err.code !== '23503') throw err;
    method = 'anonymised';
    await db.transaction(async (tx) => {
      const scrambled = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
      await tx.query(
        `UPDATE users SET name = 'Deleted account', email = $2, phone = NULL, city = NULL, address = NULL, lat = NULL, lng = NULL,
           password_hash = $3, last_active_at = NULL, deleted_at = now() WHERE id = $1`,
        [id, `deleted-${id}@deleted.invalid`, scrambled],
      );
      for (const sql of [
        'DELETE FROM push_subscriptions WHERE user_id = $1',
        'DELETE FROM notifications WHERE user_id = $1',
        'DELETE FROM family_links WHERE family_id = $1 OR patient_id = $1',
        'DELETE FROM consents WHERE user_id = $1',
        'UPDATE outbound_messages SET to_number = $2, body = $2 WHERE user_id = $1',
      ]) {
        await tx.query(sql, sql.includes('$2') ? [id, '[deleted]'] : [id]);
      }
      if (req.user.role === 'professional') {
        await tx.query(`UPDATE professional_profiles SET available = false, verified = false, vehicle_number = NULL WHERE user_id = $1`, [id]);
        await tx.query('DELETE FROM professional_documents WHERE professional_id = $1', [id]);
      }
    });
  }
  await db.query('INSERT INTO account_deletions (role, method) VALUES ($1,$2)', [req.user.role, method]);
  res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(), maxAge: undefined });
  res.json({ ok: true, method });
});

export default router;
