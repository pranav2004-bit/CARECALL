import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { resolvePatientId } from '../services/access.js';
import { activePlan } from '../services/bookings.js';
import { notify } from '../services/notify.js';
import { computeRisks, healthTwin, loadPatientData } from '../services/risk.js';
import { ageFromDob, randomCode } from '../services/util.js';

const router = Router();
router.use(requireAuth);

// ── Linking ──
router.get('/family/patients', requireRole('family'), async (req, res) => {
  const rows = await db.many(
    `SELECT u.id, u.name, u.city, u.phone, u.address, u.lat, u.lng, f.relation, p.date_of_birth, p.conditions,
       (SELECT count(*)::int FROM alerts a WHERE a.patient_id = u.id AND a.status IN ('open','acknowledged','dispatched')) AS active_alerts,
       (SELECT max(recorded_at) FROM vitals v WHERE v.patient_id = u.id) AS last_vitals_at
     FROM family_links f JOIN users u ON u.id = f.patient_id LEFT JOIN patient_profiles p ON p.user_id = u.id
     WHERE f.family_id = $1 ORDER BY f.created_at`,
    [req.user.id],
  );
  res.json({ patients: rows.map((r) => ({ ...r, age: ageFromDob(r.date_of_birth) })) });
});

router.post(
  '/family/link',
  requireRole('family'),
  validate(z.object({ code: z.string().trim().toUpperCase().min(6, 'Enter the 8-character code'), relation: z.string().trim().min(2).max(40) })),
  async (req, res) => {
    const target = await db.one(
      `SELECT p.user_id, u.name FROM patient_profiles p JOIN users u ON u.id = p.user_id WHERE p.family_code = $1`,
      [req.body.code],
    );
    if (!target) throw badRequest('That family code was not recognised', [{ field: 'code', message: 'Code not found' }]);
    await db.query(
      `INSERT INTO family_links (family_id, patient_id, relation) VALUES ($1,$2,$3) ON CONFLICT (family_id, patient_id) DO UPDATE SET relation = EXCLUDED.relation`,
      [req.user.id, target.user_id, req.body.relation],
    );
    await notify([target.user_id], {
      kind: 'family',
      title: `${req.user.name} joined your care circle`,
      body: `They can now see your health updates and receive alerts as your ${req.body.relation.toLowerCase()}.`,
      link: '/profile',
    });
    res.status(201).json({ patient: { id: target.user_id, name: target.name } });
  },
);

router.delete('/family/link/:patientId', requireRole('family', 'patient'), async (req, res) => {
  if (req.user.role === 'family') {
    await db.query('DELETE FROM family_links WHERE family_id = $1 AND patient_id = $2', [req.user.id, req.params.patientId]);
  } else {
    // A patient removing a family member: :patientId carries the family member's id.
    await db.query('DELETE FROM family_links WHERE family_id = $1 AND patient_id = $2', [req.params.patientId, req.user.id]);
  }
  res.json({ ok: true });
});

router.get('/family/members', requireRole('patient'), async (req, res) => {
  res.json({
    members: await db.many(
      `SELECT u.id, u.name, u.email, u.phone, f.relation, f.created_at FROM family_links f JOIN users u ON u.id = f.family_id WHERE f.patient_id = $1 ORDER BY f.created_at`,
      [req.user.id],
    ),
  });
});

router.post('/family/code', requireRole('patient'), async (req, res) => {
  const code = randomCode(8);
  await db.query('UPDATE patient_profiles SET family_code = $1 WHERE user_id = $2', [code, req.user.id]);
  res.json({ code });
});

router.post(
  '/family/checkin',
  requireRole('family'),
  validate(z.object({ patientId: z.uuid(), kind: z.enum(['family_checkin', 'video_call']), durationMinutes: z.number().int().min(1).max(600).optional(), message: z.string().trim().max(240).optional() })),
  async (req, res) => {
    const patientId = await resolvePatientId(req);
    await db.query(`INSERT INTO interactions (patient_id, actor_id, kind, duration_minutes) VALUES ($1,$2,$3,$4)`, [
      patientId,
      req.user.id,
      req.body.kind,
      req.body.durationMinutes ?? null,
    ]);
    if (req.body.message) {
      await notify([patientId], { kind: 'family', title: `A message from ${req.user.name}`, body: req.body.message, link: '/' });
    }
    res.status(201).json({ ok: true });
  },
);

// ── Family dashboard ──
router.get('/family/overview', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const [profile, latestVitals, visits, attendance, alerts, adherence7, adherence30, plan, twin] = await Promise.all([
    db.one(
      `SELECT u.id, u.name, u.phone, u.address, u.city, p.date_of_birth, p.conditions, p.blood_group, p.mobility, p.allergies,
              p.care_manager_id, cm.name AS care_manager_name, cm.phone AS care_manager_phone
       FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id LEFT JOIN users cm ON cm.id = p.care_manager_id WHERE u.id = $1`,
      [patientId],
    ),
    db.one(
      `SELECT
         (SELECT row_to_json(x) FROM (SELECT heart_rate AS value, recorded_at FROM vitals WHERE patient_id = $1 AND heart_rate IS NOT NULL ORDER BY recorded_at DESC LIMIT 1) x) AS heart_rate,
         (SELECT row_to_json(x) FROM (SELECT systolic, diastolic, recorded_at FROM vitals WHERE patient_id = $1 AND systolic IS NOT NULL ORDER BY recorded_at DESC LIMIT 1) x) AS blood_pressure,
         (SELECT row_to_json(x) FROM (SELECT spo2 AS value, recorded_at FROM vitals WHERE patient_id = $1 AND spo2 IS NOT NULL ORDER BY recorded_at DESC LIMIT 1) x) AS spo2,
         (SELECT row_to_json(x) FROM (SELECT glucose AS value, recorded_at FROM vitals WHERE patient_id = $1 AND glucose IS NOT NULL ORDER BY recorded_at DESC LIMIT 1) x) AS glucose,
         (SELECT row_to_json(x) FROM (SELECT sleep_hours::float AS value, recorded_at FROM vitals WHERE patient_id = $1 AND sleep_hours IS NOT NULL ORDER BY recorded_at DESC LIMIT 1) x) AS sleep`,
      [patientId],
    ),
    db.many(
      `SELECT b.id, b.reference, b.status, b.mode, b.scheduled_at, b.completed_at, s.name AS service_name, u.name AS professional_name,
              r.diagnosis
       FROM bookings b JOIN services s ON s.id = b.service_id LEFT JOIN users u ON u.id = b.professional_id
       LEFT JOIN visit_reports r ON r.booking_id = b.id
       WHERE b.patient_id = $1 AND b.status <> 'cancelled' AND b.scheduled_at > now() - interval '30 days'
       ORDER BY b.scheduled_at DESC LIMIT 12`,
      [patientId],
    ),
    db.many(
      `SELECT a.check_in_at, a.check_out_at, a.check_in_distance_m, b.scheduled_at, b.reference, s.name AS service_name, u.name AS professional_name,
              GREATEST(0, EXTRACT(EPOCH FROM (a.check_in_at - b.scheduled_at)) / 60)::int AS minutes_late
       FROM attendance a JOIN bookings b ON b.id = a.booking_id JOIN services s ON s.id = b.service_id JOIN users u ON u.id = a.professional_id
       WHERE a.patient_id = $1 ORDER BY a.check_in_at DESC LIMIT 10`,
      [patientId],
    ),
    db.many(
      `SELECT id, type, severity, status, title, message, created_at FROM alerts WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 10`,
      [patientId],
    ),
    db.one(
      `SELECT count(*) FILTER (WHERE status = 'taken')::int AS taken, count(*) FILTER (WHERE status IN ('taken','missed','skipped'))::int AS due
       FROM medication_doses WHERE patient_id = $1 AND scheduled_for > now() - interval '7 days' AND scheduled_for <= now()`,
      [patientId],
    ),
    db.one(
      `SELECT count(*) FILTER (WHERE status = 'taken')::int AS taken, count(*) FILTER (WHERE status IN ('taken','missed','skipped'))::int AS due
       FROM medication_doses WHERE patient_id = $1 AND scheduled_for > now() - interval '30 days' AND scheduled_for <= now()`,
      [patientId],
    ),
    activePlan(patientId),
    healthTwin(patientId),
  ]);
  if (!profile) throw notFound('Patient not found');
  const rate = (a) => (a.due ? Math.round((a.taken / a.due) * 100) : null);
  const outOfRange = twin.metrics.filter((m) => m.status === 'out_of_range').map((m) => m.label);
  const unusual = twin.metrics.filter((m) => m.status === 'unusual_for_patient').map((m) => m.label);
  const criticalOpen = alerts.some((a) => a.severity === 'critical' && a.status !== 'resolved');
  const healthStatus = criticalOpen ? 'needs_attention' : outOfRange.length ? 'watch' : 'stable';
  res.json({
    patient: { ...profile, age: ageFromDob(profile.date_of_birth) },
    plan: plan ? { name: plan.name, code: plan.code, renewsAt: plan.renews_at } : null,
    healthStatus,
    statusDetail: { outOfRange, unusual },
    latestVitals,
    visits,
    attendance,
    alerts,
    adherence: { week: rate(adherence7), month: rate(adherence30) },
    risks: twin.risks,
  });
});

// ── Monthly health report ──
router.get('/reports/monthly', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const month = /^\d{4}-\d{2}$/.test(req.query.month ?? '') ? req.query.month : new Date().toISOString().slice(0, 7);
  const start = `${month}-01`;
  const range = [patientId, start];
  const [patient, vitals, visits, adherence, alerts, notes, triage] = await Promise.all([
    db.one(
      `SELECT u.name, u.city, p.date_of_birth, p.conditions, p.blood_group FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id WHERE u.id = $1`,
      [patientId],
    ),
    db.one(
      `SELECT count(*)::int AS readings,
         round(avg(heart_rate))::int AS hr_avg, min(heart_rate) AS hr_min, max(heart_rate) AS hr_max,
         round(avg(systolic))::int AS sys_avg, max(systolic) AS sys_max, round(avg(diastolic))::int AS dia_avg,
         round(avg(spo2))::int AS spo2_avg, min(spo2) AS spo2_min,
         round(avg(glucose))::int AS glucose_avg, max(glucose) AS glucose_max,
         round(avg(sleep_hours), 1)::float AS sleep_avg,
         count(*) FILTER (WHERE fall_detected)::int AS falls
       FROM vitals WHERE patient_id = $1 AND recorded_at >= $2::date AND recorded_at < ($2::date + interval '1 month')`,
      range,
    ),
    db.many(
      `SELECT b.reference, b.scheduled_at, b.status, b.mode, s.name AS service_name, u.name AS professional_name, r.diagnosis, r.treatment, r.advice
       FROM bookings b JOIN services s ON s.id = b.service_id LEFT JOIN users u ON u.id = b.professional_id LEFT JOIN visit_reports r ON r.booking_id = b.id
       WHERE b.patient_id = $1 AND b.status = 'completed' AND b.scheduled_at >= $2::date AND b.scheduled_at < ($2::date + interval '1 month')
       ORDER BY b.scheduled_at`,
      range,
    ),
    db.one(
      `SELECT count(*) FILTER (WHERE status = 'taken')::int AS taken, count(*) FILTER (WHERE status = 'missed')::int AS missed,
              count(*) FILTER (WHERE status IN ('taken','missed','skipped'))::int AS due
       FROM medication_doses WHERE patient_id = $1 AND scheduled_for >= $2::date AND scheduled_for < ($2::date + interval '1 month') AND scheduled_for <= now()`,
      range,
    ),
    db.many(
      `SELECT type, severity, title, created_at, status FROM alerts
       WHERE patient_id = $1 AND created_at >= $2::date AND created_at < ($2::date + interval '1 month') ORDER BY created_at`,
      range,
    ),
    db.many(
      `SELECT n.category, n.mood, n.note, n.created_at, u.name AS author_name FROM care_notes n JOIN users u ON u.id = n.author_id
       WHERE n.patient_id = $1 AND n.created_at >= $2::date AND n.created_at < ($2::date + interval '1 month') ORDER BY n.created_at DESC LIMIT 8`,
      range,
    ),
    db.one(
      `SELECT count(*)::int AS n FROM triage_sessions WHERE patient_id = $1 AND created_at >= $2::date AND created_at < ($2::date + interval '1 month')`,
      range,
    ),
  ]);
  const data = await loadPatientData(patientId);
  res.json({
    month,
    patient: { ...patient, age: ageFromDob(patient.date_of_birth) },
    vitals,
    visits,
    adherence: { ...adherence, rate: adherence.due ? Math.round((adherence.taken / adherence.due) * 100) : null },
    alerts,
    notes,
    triageSessions: triage.n,
    risks: computeRisks(data),
    generatedAt: new Date().toISOString(),
  });
});

export default router;
