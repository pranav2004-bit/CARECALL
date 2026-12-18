import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, forbidden, notFound, unauthorized } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { assertPatientAccess, resolvePatientId } from '../services/access.js';
import { healthTwin } from '../services/risk.js';
import { materialiseDoses } from '../services/scheduler.js';
import { PROMPTS, recordVoiceCheckin } from '../services/voice.js';
import { emitToUser } from '../services/realtime.js';
import { recordVitals, VitalsSchema } from '../services/vitals.js';

const router = Router();

// ── Device ingestion (wearables / IoT bridge) — authenticated by device key, not session ──
const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

const ingestLimiter = rateLimit({ windowMs: 60 * 1000, limit: config.isTest ? 5000 : 120, standardHeaders: 'draft-8', legacyHeaders: false });

const IngestSchema = z.union([
  VitalsSchema,
  z.object({ readings: z.array(VitalsSchema).min(1).max(100) }),
]);

router.post('/ingest/vitals', ingestLimiter, async (req, res) => {
  const key = req.get('x-device-key');
  if (!key || key.length < 20) throw unauthorized('Missing device key');
  const device = await db.one(`SELECT id, patient_id, key_hash FROM devices WHERE key_prefix = $1 AND revoked_at IS NULL`, [key.slice(0, 12)]);
  const valid =
    device && crypto.timingSafeEqual(Buffer.from(device.key_hash, 'hex'), Buffer.from(hashKey(key), 'hex'));
  if (!valid) throw unauthorized('Unknown or revoked device');
  const parsed = IngestSchema.parse(req.body);
  const readings = parsed.readings ?? [parsed];
  const lat = typeof req.body.lat === 'number' ? req.body.lat : null;
  const lng = typeof req.body.lng === 'number' ? req.body.lng : null;
  const results = [];
  for (const r of readings) {
    results.push(await recordVitals(device.patient_id, r, { source: 'device', deviceId: device.id, lat, lng }));
  }
  await db.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [device.id]);
  res.status(201).json({
    accepted: results.length,
    alerts: results.flatMap((r) => r.alerts.map((a) => ({ id: a.id, type: a.type, severity: a.severity }))),
  });
});

router.use(requireAuth);

// ── Vitals ──
router.get('/vitals', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 180);
  const rows = await db.many(
    `SELECT v.id, v.source, v.heart_rate, v.systolic, v.diastolic, v.spo2, v.glucose, v.temperature::float AS temperature,
            v.sleep_hours::float AS sleep_hours, v.fall_detected, v.recorded_at, u.name AS recorded_by_name, d.name AS device_name
     FROM vitals v LEFT JOIN users u ON u.id = v.recorded_by LEFT JOIN devices d ON d.id = v.device_id
     WHERE v.patient_id = $1 AND v.recorded_at > now() - make_interval(days => $2)
     ORDER BY v.recorded_at DESC LIMIT 500`,
    [patientId, days],
  );
  res.json({ vitals: rows });
});

router.post('/vitals', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const { patientId: _ignored, ...rest } = req.body ?? {};
  const v = VitalsSchema.parse(rest);
  const source = req.user.role === 'professional' ? 'caregiver' : 'self';
  const result = await recordVitals(patientId, v, { source, recordedBy: req.user.id });
  res.status(201).json(result);
});

// ── Devices ──
router.get('/devices', async (req, res) => {
  const patientId = await resolvePatientId(req);
  res.json({
    devices: await db.many(
      `SELECT id, name, kind, key_prefix, last_seen_at, created_at FROM devices WHERE patient_id = $1 AND revoked_at IS NULL ORDER BY created_at`,
      [patientId],
    ),
  });
});

router.post(
  '/devices',
  requireRole('patient', 'family', 'admin'),
  validate(z.object({ patientId: z.uuid().optional(), name: z.string().trim().min(2).max(60), kind: z.enum(['wearable', 'bp_monitor', 'glucometer', 'pulse_oximeter', 'fall_sensor', 'camera']).default('wearable') })),
  async (req, res) => {
    const patientId = await resolvePatientId(req);
    const key = `ccd_${crypto.randomBytes(24).toString('hex')}`;
    const device = await db.one(
      `INSERT INTO devices (patient_id, name, kind, key_prefix, key_hash) VALUES ($1,$2,$3,$4,$5)
       RETURNING id, name, kind, key_prefix, created_at`,
      [patientId, req.body.name, req.body.kind, key.slice(0, 12), hashKey(key)],
    );
    // The full key is shown exactly once.
    res.status(201).json({ device, apiKey: key });
  },
);

/**
 * Room monitor: a phone or laptop in the patient's room runs pose detection in the browser
 * (no video leaves the device) and reports a confirmed fall here. It is recorded against a
 * "Room monitor" camera device so the alert says the camera saw the fall.
 */
router.post(
  '/monitor/fall',
  requireRole('patient', 'family'),
  validate(z.object({ patientId: z.uuid().optional(), confidence: z.number().min(0).max(1).optional() })),
  async (req, res) => {
    const patientId = await resolvePatientId(req);
    let device = await db.one(`SELECT id FROM devices WHERE patient_id = $1 AND kind = 'camera' AND name = 'Room monitor' AND revoked_at IS NULL`, [patientId]);
    if (!device) {
      // No key is ever issued for this device: it reports only through a signed-in session.
      const placeholder = crypto.randomBytes(24).toString('hex');
      device = await db.one(
        `INSERT INTO devices (patient_id, name, kind, key_prefix, key_hash) VALUES ($1,'Room monitor','camera','browser-cam',$2) RETURNING id`,
        [patientId, hashKey(placeholder)],
      );
    }
    await db.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [device.id]);
    const result = await recordVitals(patientId, { fallDetected: true }, { source: 'device', recordedBy: req.user.id, deviceId: device.id });
    res.status(201).json({ alerts: result.alerts.map((a) => ({ id: a.id, type: a.type, status: a.status })) });
  },
);

router.delete('/devices/:id', async (req, res) => {
  const device = await db.one('SELECT id, patient_id FROM devices WHERE id = $1 AND revoked_at IS NULL', [req.params.id]);
  if (!device) throw notFound('Device not found');
  if (req.user.role === 'professional') throw forbidden();
  await assertPatientAccess(req.user, device.patient_id);
  await db.query('UPDATE devices SET revoked_at = now() WHERE id = $1', [device.id]);
  res.json({ ok: true });
});

// ── Medications ──
const MedicationSchema = z.object({
  patientId: z.uuid().optional(),
  name: z.string().trim().min(2, 'Enter the medicine name').max(80),
  dosage: z.string().trim().min(1, 'Enter the dose').max(80),
  instructions: z.string().trim().max(160).optional(),
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')).min(1, 'Add at least one time').max(6),
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().nullable().optional(),
});

router.get('/medications', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const medications = await db.many(
    `SELECT m.*, u.name AS created_by_name FROM medications m LEFT JOIN users u ON u.id = m.created_by
     WHERE m.patient_id = $1 AND m.active ORDER BY m.created_at`,
    [patientId],
  );
  const doses = await db.many(
    `SELECT d.id, d.medication_id, d.scheduled_for, d.status, d.responded_at, m.name, m.dosage, m.instructions
     FROM medication_doses d JOIN medications m ON m.id = d.medication_id
     WHERE d.patient_id = $1 AND d.scheduled_for >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
       AND d.scheduled_for < (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 day') AT TIME ZONE 'Asia/Kolkata'
     ORDER BY d.scheduled_for`,
    [patientId],
  );
  res.json({ medications, today: doses });
});

router.post('/medications', validate(MedicationSchema), async (req, res) => {
  const patientId = await resolvePatientId(req);
  const b = req.body;
  if (b.endDate && b.startDate && b.endDate < b.startDate) throw badRequest('End date must be after start date');
  const med = await db.one(
    `INSERT INTO medications (patient_id, name, dosage, instructions, times, start_date, end_date, created_by)
     VALUES ($1,$2,$3,$4,$5, coalesce($6::date, CURRENT_DATE), $7, $8) RETURNING *`,
    [patientId, b.name, b.dosage, b.instructions ?? null, [...new Set(b.times)].sort(), b.startDate ?? null, b.endDate ?? null, req.user.id],
  );
  await materialiseDoses(new Date(), { patientId });
  res.status(201).json({ medication: med });
});

router.patch('/medications/:id', validate(MedicationSchema.partial()), async (req, res) => {
  const med = await db.one('SELECT * FROM medications WHERE id = $1 AND active', [req.params.id]);
  if (!med) throw notFound('Medicine not found');
  await assertPatientAccess(req.user, med.patient_id);
  const b = req.body;
  const updated = await db.one(
    `UPDATE medications SET name = coalesce($1, name), dosage = coalesce($2, dosage), instructions = coalesce($3, instructions),
       times = coalesce($4, times), end_date = CASE WHEN $5::boolean THEN $6::date ELSE end_date END
     WHERE id = $7 RETURNING *`,
    [b.name ?? null, b.dosage ?? null, b.instructions ?? null, b.times ? [...new Set(b.times)].sort() : null, b.endDate !== undefined, b.endDate ?? null, med.id],
  );
  // Future pending doses no longer match the new times.
  if (b.times) {
    await db.query(`DELETE FROM medication_doses WHERE medication_id = $1 AND status = 'pending' AND scheduled_for > now()`, [med.id]);
    await materialiseDoses(new Date(), { patientId: med.patient_id });
  }
  res.json({ medication: updated });
});

router.delete('/medications/:id', async (req, res) => {
  const med = await db.one('SELECT * FROM medications WHERE id = $1 AND active', [req.params.id]);
  if (!med) throw notFound('Medicine not found');
  await assertPatientAccess(req.user, med.patient_id);
  await db.query('UPDATE medications SET active = false WHERE id = $1', [med.id]);
  await db.query(`DELETE FROM medication_doses WHERE medication_id = $1 AND status = 'pending' AND scheduled_for > now()`, [med.id]);
  res.json({ ok: true });
});

router.post('/doses/:id', validate(z.object({ status: z.enum(['taken', 'skipped']) })), async (req, res) => {
  const dose = await db.one('SELECT * FROM medication_doses WHERE id = $1', [req.params.id]);
  if (!dose) throw notFound('Dose not found');
  await assertPatientAccess(req.user, dose.patient_id);
  if (new Date(dose.scheduled_for).getTime() > Date.now() + 2 * 3600_000) throw badRequest('This dose is not due yet');
  const updated = await db.one(
    `UPDATE medication_doses SET status = $1, responded_at = now() WHERE id = $2 RETURNING *`,
    [req.body.status, dose.id],
  );
  emitToUser(dose.patient_id, 'dose', updated);
  res.json({ dose: updated });
});

router.get('/adherence', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const days = Math.min(Math.max(Number(req.query.days) || 30, 7), 90);
  const rows = await db.many(
    `SELECT to_char((scheduled_for AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            count(*) FILTER (WHERE status = 'taken')::int AS taken,
            count(*) FILTER (WHERE status IN ('taken','missed','skipped'))::int AS due
     FROM medication_doses WHERE patient_id = $1 AND scheduled_for > now() - make_interval(days => $2) AND scheduled_for <= now()
     GROUP BY 1 ORDER BY 1`,
    [patientId, days],
  );
  const taken = rows.reduce((s, r) => s + r.taken, 0);
  const due = rows.reduce((s, r) => s + r.due, 0);
  res.json({ days: rows, rate: due ? Math.round((taken / due) * 100) : null });
});

// ── Voice check-ins (speech measurements only; audio never leaves the device) ──
const VoiceSchema = z.object({
  patientId: z.uuid().optional(),
  promptId: z.enum(Object.keys(PROMPTS)),
  durationS: z.number().min(2).max(120),
  wordsPerMinute: z.number().min(20).max(300),
  speechRatio: z.number().min(0.05).max(1),
  pauseCount: z.number().int().min(0).max(200),
  meanPause: z.number().min(0).max(10),
  pitchVariability: z.number().min(0).max(200).nullable().optional(),
});

router.get('/voice', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const checkins = await db.many(
    `SELECT id, prompt_id, duration_s::float, words_per_minute::float, speech_ratio::float, pause_count, mean_pause_s::float,
            pitch_variability::float, flags, created_at
     FROM voice_checkins WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [patientId],
  );
  res.json({ prompts: PROMPTS, checkins });
});

router.post('/voice', requireRole('patient', 'family', 'professional'), validate(VoiceSchema), async (req, res) => {
  const patientId = await resolvePatientId(req);
  const result = await recordVoiceCheckin(patientId, req.body, req.user.id);
  res.status(201).json(result);
});

// ── Digital health twin & predictive indicators ──
router.get('/twin', async (req, res) => {
  const patientId = await resolvePatientId(req);
  res.json(await healthTwin(patientId));
});

export default router;
