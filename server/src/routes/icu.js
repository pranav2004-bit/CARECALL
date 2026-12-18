import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, forbidden, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { assertPatientAccess, patientWatchers, resolvePatientId } from '../services/access.js';
import { notify } from '../services/notify.js';

/**
 * CareCall Home ICU. An episode starts with a clinical assessment, becomes active once the
 * equipment and team are in place, and is closed when the patient steps down. While active,
 * vitals are judged against ICU limits and a missed reading interval raises an alert.
 */
const router = Router();
router.use(requireAuth);

export const EQUIPMENT = ['oxygen_concentrator', 'oxygen_cylinder', 'bipap_ventilator', 'multipara_monitor', 'hospital_bed', 'suction_machine', 'infusion_pump'];
const CARE_LEVELS = ['oxygen', 'ventilator', 'critical_monitoring'];

const EPISODE_SELECT = `
  SELECT e.*, p.name AS patient_name, p.address AS patient_address, p.city AS patient_city,
         d.name AS doctor_name, n.name AS nurse_name,
         (SELECT max(recorded_at) FROM vitals v WHERE v.patient_id = e.patient_id) AS last_vitals_at
  FROM icu_episodes e JOIN users p ON p.id = e.patient_id
  LEFT JOIN users d ON d.id = e.doctor_id LEFT JOIN users n ON n.id = e.nurse_id`;

router.get('/', async (req, res) => {
  if (req.user.role === 'admin' && !req.query.patientId) {
    return res.json({ episodes: await db.many(`${EPISODE_SELECT} ORDER BY (e.status = 'closed'), e.created_at DESC LIMIT 100`) });
  }
  if (req.user.role === 'professional' && !req.query.patientId) {
    return res.json({ episodes: await db.many(`${EPISODE_SELECT} WHERE (e.doctor_id = $1 OR e.nurse_id = $1) ORDER BY (e.status = 'closed'), e.created_at DESC`, [req.user.id]) });
  }
  const patientId = await resolvePatientId(req);
  res.json({ episodes: await db.many(`${EPISODE_SELECT} WHERE e.patient_id = $1 ORDER BY e.created_at DESC`, [patientId]) });
});

const CreateSchema = z.object({
  patientId: z.uuid(),
  careLevel: z.enum(CARE_LEVELS),
  equipment: z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length).default([]),
  doctorId: z.uuid().optional(),
  nurseId: z.uuid().optional(),
  vitalsEveryMinutes: z.number().int().min(15).max(480).default(60),
  notes: z.string().trim().max(1000).optional(),
});

async function assertTeamMember(id, kind) {
  if (!id) return;
  const ok = await db.one(`SELECT 1 FROM professional_profiles WHERE user_id = $1 AND kind = $2 AND verified`, [id, kind]);
  if (!ok) throw badRequest(`Choose a verified ${kind} for the ICU team`);
}

/** The operations desk, or a doctor caring for the patient, opens an episode at assessment. */
router.post('/', requireRole('admin', 'professional'), validate(CreateSchema), async (req, res) => {
  const b = req.body;
  if (req.user.role === 'professional') {
    const doc = await db.one(`SELECT 1 FROM professional_profiles WHERE user_id = $1 AND kind = 'doctor'`, [req.user.id]);
    if (!doc) throw forbidden('Only doctors can open a Home ICU episode');
  }
  await assertPatientAccess(req.user, b.patientId);
  await assertTeamMember(b.doctorId, 'doctor');
  await assertTeamMember(b.nurseId, 'nurse');
  const open = await db.one(`SELECT id FROM icu_episodes WHERE patient_id = $1 AND status <> 'closed'`, [b.patientId]);
  if (open) throw badRequest('This patient already has an open Home ICU episode');
  const episode = await db.one(
    `INSERT INTO icu_episodes (patient_id, status, care_level, equipment, doctor_id, nurse_id, vitals_every_minutes, notes, created_by)
     VALUES ($1,'assessment',$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [b.patientId, b.careLevel, b.equipment, b.doctorId ?? (req.user.role === 'professional' ? req.user.id : null), b.nurseId ?? null, b.vitalsEveryMinutes, b.notes ?? null, req.user.id],
  );
  const watchers = await patientWatchers(b.patientId);
  await notify([b.patientId, ...watchers.map((w) => w.id)], {
    kind: 'icu',
    title: 'Home ICU assessment started',
    body: 'Our critical-care team is preparing equipment and staff. We will confirm when monitoring begins.',
    link: '/health',
  });
  res.status(201).json({ episode });
});

async function loadEpisode(req) {
  const e = await db.one('SELECT * FROM icu_episodes WHERE id = $1', [req.params.id]);
  if (!e) throw notFound('Episode not found');
  if (req.user.role === 'admin') return e;
  if (req.user.role === 'professional' && (e.doctor_id === req.user.id || e.nurse_id === req.user.id)) return e;
  throw forbidden();
}

router.post('/:id/activate', requireRole('admin', 'professional'), async (req, res) => {
  const e = await loadEpisode(req);
  if (e.status !== 'assessment') throw badRequest('Only an episode under assessment can be activated');
  const updated = await db.one(`UPDATE icu_episodes SET status = 'active', activated_at = now() WHERE id = $1 RETURNING *`, [e.id]);
  const watchers = await patientWatchers(e.patient_id);
  await notify([e.patient_id, ...watchers.map((w) => w.id), e.nurse_id, e.doctor_id].filter(Boolean), {
    kind: 'icu',
    title: 'Home ICU monitoring is active',
    body: `Vitals are expected every ${e.vitals_every_minutes} minutes and are checked against ICU limits.`,
    link: '/health',
  });
  res.json({ episode: updated });
});

router.post('/:id/close', requireRole('admin', 'professional'), validate(z.object({ note: z.string().trim().max(1000).optional() })), async (req, res) => {
  const e = await loadEpisode(req);
  if (e.status === 'closed') throw badRequest('Episode is already closed');
  const updated = await db.one(
    `UPDATE icu_episodes SET status = 'closed', closed_at = now(), closing_note = $2 WHERE id = $1 RETURNING *`,
    [e.id, req.body.note ?? null],
  );
  await db.query(`UPDATE alerts SET status = 'resolved', resolved_at = now(), resolved_by = $2, resolution_note = 'ICU episode closed'
                  WHERE patient_id = $1 AND type = 'icu_monitoring_gap' AND status <> 'resolved'`, [e.patient_id, req.user.id]);
  const watchers = await patientWatchers(e.patient_id);
  await notify([e.patient_id, ...watchers.map((w) => w.id)], {
    kind: 'icu',
    title: 'Home ICU episode closed',
    body: req.body.note ? req.body.note : 'Routine monitoring continues.',
    link: '/health',
  });
  res.json({ episode: updated });
});

export default router;
