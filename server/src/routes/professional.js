import { Router } from 'express';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { assertPatientAccess } from '../services/access.js';
import { BOOKING_LIST_SQL } from '../services/bookings.js';
import { computeRisks, loadPatientData, lonelinessAssessment } from '../services/risk.js';
import { ageFromDob } from '../services/util.js';
import { z } from 'zod';
import { badRequest, notFound } from '../middleware/errors.js';
import { adminIds, notify } from '../services/notify.js';
import { deleteStoredFile, discardUpload, sendStoredFile, storeUpload, uploader } from '../services/storage.js';

/** Share of the visit fee paid out to the professional; the rest is the platform commission. */
export const PROFESSIONAL_SHARE = 0.8;

const router = Router();
router.use(requireAuth, requireRole('professional'));

router.get('/schedule', async (req, res) => {
  const today = await db.many(
    `${BOOKING_LIST_SQL}
     WHERE b.professional_id = $1 AND b.status IN ('assigned','en_route','in_progress')
     ORDER BY b.scheduled_at ASC LIMIT 50`,
    [req.user.id],
  );
  const completedToday = await db.one(
    `SELECT count(*)::int AS n FROM bookings WHERE professional_id = $1 AND status = 'completed'
       AND (completed_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date`,
    [req.user.id],
  );
  res.json({ upcoming: today, completedToday: completedToday.n });
});

router.get('/earnings', async (req, res) => {
  // Plan-covered visits are free for the patient but paid to the professional at the service's standard rate.
  const totals = await db.one(
    `WITH v AS (
       SELECT b.completed_at, b.covered_by_plan, b.payment_status, b.price,
              CASE WHEN b.covered_by_plan THEN s.price_min ELSE b.price END AS gross
       FROM bookings b JOIN services s ON s.id = b.service_id
       WHERE b.professional_id = $1 AND b.status = 'completed')
     SELECT
       coalesce(sum(gross) FILTER (WHERE (completed_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date), 0)::int AS today,
       coalesce(sum(gross) FILTER (WHERE completed_at > now() - interval '7 days'), 0)::int AS week,
       coalesce(sum(gross) FILTER (WHERE date_trunc('month', completed_at) = date_trunc('month', now())), 0)::int AS month,
       coalesce(sum(gross), 0)::int AS lifetime,
       count(*)::int AS visits,
       count(*) FILTER (WHERE covered_by_plan)::int AS plan_visits,
       coalesce(sum(price) FILTER (WHERE payment_status = 'due'), 0)::int AS uncollected
     FROM v`,
    [req.user.id],
  );
  const daily = await db.many(
    `SELECT to_char(d::date, 'YYYY-MM-DD') AS day,
       coalesce((SELECT sum(CASE WHEN b.covered_by_plan THEN s.price_min ELSE b.price END) FROM bookings b JOIN services s ON s.id = b.service_id
                 WHERE b.professional_id = $1 AND b.status = 'completed' AND (b.completed_at AT TIME ZONE 'Asia/Kolkata')::date = d::date), 0)::int AS gross
     FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 13, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d
     ORDER BY d`,
    [req.user.id],
  );
  const recent = await db.many(
    `${BOOKING_LIST_SQL} WHERE b.professional_id = $1 AND b.status = 'completed' ORDER BY b.completed_at DESC LIMIT 15`,
    [req.user.id],
  );
  const rating = await db.one(
    `SELECT count(*)::int AS n, coalesce(round(100.0 * count(*) FILTER (WHERE a.check_in_at <= b.scheduled_at + interval '15 minutes') / NULLIF(count(*), 0)), 100)::int AS on_time_pct
     FROM attendance a JOIN bookings b ON b.id = a.booking_id WHERE a.professional_id = $1`,
    [req.user.id],
  );
  const stars = await db.one(
    `SELECT count(*)::int AS n, round(avg(rating)::numeric, 1)::float AS avg FROM visit_feedback WHERE professional_id = $1`,
    [req.user.id],
  );
  const share = (n) => Math.round(n * PROFESSIONAL_SHARE);
  res.json({
    share: PROFESSIONAL_SHARE,
    gross: totals,
    payout: {
      today: share(totals.today),
      week: share(totals.week),
      month: share(totals.month),
      lifetime: share(totals.lifetime),
    },
    planVisits: totals.plan_visits,
    uncollectedCash: totals.uncollected,
    visits: totals.visits,
    onTimePct: rating.on_time_pct,
    rating: { average: stars.avg, count: stars.n },
    daily: daily.map((d) => ({ ...d, payout: share(d.gross) })),
    recent,
  });
});

// ── Documents the operations desk checks before verifying the professional ──
const docUpload = uploader(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], 'Upload a PDF, JPG, PNG or WEBP file');

router.get('/documents', async (req, res) => {
  res.json({
    documents: await db.many(
      `SELECT id, kind, number, file_name, mime_type, size_bytes, status, review_note, reviewed_at, created_at
       FROM professional_documents WHERE professional_id = $1 ORDER BY created_at DESC`,
      [req.user.id],
    ),
  });
});

router.post('/documents', docUpload.single('file'), async (req, res) => {
  let stored;
  try {
    if (!req.file) throw badRequest('Choose a file to upload');
    const meta = z
      .object({
        kind: z.enum(['registration', 'id_proof', 'qualification', 'other']),
        number: z.string().trim().max(60).optional(),
      })
      .parse(req.body);
    stored = await storeUpload(req.file);
    const doc = await db.one(
      `INSERT INTO professional_documents (professional_id, kind, number, file_name, stored_name, mime_type, size_bytes, content)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, kind, number, file_name, status, created_at`,
      [req.user.id, meta.kind, meta.number || null, req.file.originalname.slice(0, 200), stored.storedName, req.file.mimetype, req.file.size, stored.content],
    );
    await notify(await adminIds(), {
      kind: 'account',
      title: 'Document to check',
      body: `${req.user.name} uploaded a ${meta.kind.replace('_', ' ')} for verification.`,
      link: '/admin/people',
    });
    res.status(201).json({ document: doc });
  } catch (err) {
    discardUpload(stored);
    throw err;
  }
});

router.get('/documents/:id/file', async (req, res) => {
  const doc = await db.one('SELECT * FROM professional_documents WHERE id = $1 AND professional_id = $2', [req.params.id, req.user.id]);
  if (!doc) throw notFound('Document not found');
  sendStoredFile(res, doc);
});

router.delete('/documents/:id', async (req, res) => {
  const doc = await db.one(
    `DELETE FROM professional_documents WHERE id = $1 AND professional_id = $2 AND status <> 'approved' RETURNING stored_name, content`,
    [req.params.id, req.user.id],
  );
  if (!doc) throw badRequest('Approved documents cannot be removed');
  deleteStoredFile(doc);
  res.json({ ok: true });
});

router.get('/patients', async (req, res) => {
  const rows = await db.many(
    `SELECT u.id, u.name, u.address, u.city, p.date_of_birth, p.conditions, p.mobility,
            max(b.scheduled_at) AS last_visit, count(b.id)::int AS visits,
            bool_or(p.care_manager_id = $1) AS is_care_manager
     FROM bookings b JOIN users u ON u.id = b.patient_id LEFT JOIN patient_profiles p ON p.user_id = u.id
     WHERE b.professional_id = $1 AND b.status <> 'cancelled'
     GROUP BY u.id, p.date_of_birth, p.conditions, p.mobility
     UNION
     SELECT u.id, u.name, u.address, u.city, p.date_of_birth, p.conditions, p.mobility, NULL, 0, true
     FROM patient_profiles p JOIN users u ON u.id = p.user_id
     WHERE p.care_manager_id = $1 AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.patient_id = u.id AND b.professional_id = $1)
     ORDER BY name`,
    [req.user.id],
  );
  res.json({ patients: rows.map((r) => ({ ...r, age: ageFromDob(r.date_of_birth) })) });
});

router.get('/patients/:id', async (req, res) => {
  await assertPatientAccess(req.user, req.params.id);
  const profile = await db.one(
    `SELECT u.id, u.name, u.phone, u.address, u.city, u.lat, u.lng, p.date_of_birth, p.gender, p.blood_group, p.conditions, p.allergies,
            p.emergency_contact, p.mobility
     FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id WHERE u.id = $1`,
    [req.params.id],
  );
  const [medications, vitals, notes, reports] = await Promise.all([
    db.many(`SELECT id, name, dosage, instructions, times FROM medications WHERE patient_id = $1 AND active ORDER BY name`, [req.params.id]),
    db.many(
      `SELECT heart_rate, systolic, diastolic, spo2, glucose, temperature::float AS temperature, recorded_at, source FROM vitals WHERE patient_id = $1 ORDER BY recorded_at DESC LIMIT 10`,
      [req.params.id],
    ),
    db.many(
      `SELECT n.id, n.category, n.mood, n.note, n.created_at, u.name AS author_name FROM care_notes n JOIN users u ON u.id = n.author_id
       WHERE n.patient_id = $1 ORDER BY n.created_at DESC LIMIT 20`,
      [req.params.id],
    ),
    db.many(
      `SELECT r.diagnosis, r.treatment, r.created_at, u.name AS professional_name FROM visit_reports r JOIN users u ON u.id = r.professional_id
       WHERE r.patient_id = $1 ORDER BY r.created_at DESC LIMIT 5`,
      [req.params.id],
    ),
  ]);
  res.json({ patient: { ...profile, age: ageFromDob(profile.date_of_birth) }, medications, vitals, notes, reports });
});

/**
 * AI recommendations for the caregiver: for each patient on today's list, turn their risk
 * indicators, recent vitals and adherence into concrete things to do during the visit.
 */
router.get('/recommendations', async (req, res) => {
  const patients = await db.many(
    `SELECT DISTINCT b.patient_id, u.name FROM bookings b JOIN users u ON u.id = b.patient_id
     WHERE b.professional_id = $1 AND b.status IN ('assigned','en_route','in_progress') AND b.scheduled_at < now() + interval '2 days'`,
    [req.user.id],
  );
  const out = [];
  for (const p of patients) {
    const data = await loadPatientData(p.patient_id);
    const risks = computeRisks(data);
    const loneliness = await lonelinessAssessment(p.patient_id);
    const tips = [];
    const latest = data.vitals.at(-1);
    const byId = Object.fromEntries(risks.map((r) => [r.id, r]));
    if (byId.stroke.level !== 'low') tips.push({ priority: byId.stroke.level, text: 'Recheck blood pressure twice during the visit and screen for BE-FAST stroke signs.' });
    if (byId.cardiac.level === 'high') tips.push({ priority: 'high', text: 'Record heart rate and SpO₂; ask about chest discomfort, breathlessness or swelling in the feet.' });
    if (byId.diabetes.level !== 'low' && byId.diabetes.factors.length) tips.push({ priority: byId.diabetes.level, text: 'Check blood glucose and inspect feet for cuts or sores.' });
    if (byId.adherence.level !== 'low' && byId.adherence.factors.length) tips.push({ priority: byId.adherence.level, text: 'Review the pill organiser together — several doses were missed recently.' });
    if (loneliness.level !== 'low') tips.push({ priority: loneliness.level, text: 'Spend a few extra minutes in conversation; consider suggesting a family video call.' });
    if (!latest || Date.now() - new Date(latest.recorded_at).getTime() > 3 * 86_400_000) tips.push({ priority: 'moderate', text: 'No vitals in the last 3 days — record a full set today.' });
    if (data.conditions.some((c) => c.includes('bedridden') || c.includes('pressure'))) tips.push({ priority: 'moderate', text: 'Check pressure points and reposition every 2 hours.' });
    if (tips.length) out.push({ patientId: p.patient_id, patientName: p.name, tips });
  }
  res.json({ recommendations: out });
});

export default router;
