import { Router } from 'express';
import { z } from 'zod';
import { azureOpenAIConfigured, config, razorpayConfigured, smtpConfigured, twilioConfigured } from '../config.js';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { notify } from '../services/notify.js';
import { pilotReport, summaryRows, toCsv, visitRows } from '../services/pilotReport.js';
import { sendStoredFile } from '../services/storage.js';
import { PROFESSIONAL_SHARE } from './professional.js';

const router = Router();
router.use(requireAuth, requireRole('admin'));

const IST = `'Asia/Kolkata'`;

router.get('/overview', async (req, res) => {
  const [activePatients, totals, availability, attendance, emergencies, revenue] = await Promise.all([
    db.one(
      `SELECT count(DISTINCT u.id)::int AS active, (SELECT count(*)::int FROM users WHERE role = 'patient') AS total,
              (SELECT count(*)::int FROM users WHERE role = 'patient' AND created_at > now() - interval '30 days') AS new_30d
       FROM users u WHERE u.role = 'patient' AND (
         EXISTS (SELECT 1 FROM bookings b WHERE b.patient_id = u.id AND b.created_at > now() - interval '30 days')
         OR EXISTS (SELECT 1 FROM vitals v WHERE v.patient_id = u.id AND v.recorded_at > now() - interval '30 days')
         OR EXISTS (SELECT 1 FROM subscriptions s WHERE s.patient_id = u.id AND s.status = 'active'))`,
    ),
    db.one(
      `SELECT (SELECT count(*)::int FROM users WHERE role = 'family') AS family,
              (SELECT count(*)::int FROM subscriptions WHERE status = 'active') AS subscriptions,
              (SELECT count(*)::int FROM bookings WHERE status IN ('requested','assigned','en_route','in_progress')) AS active_bookings,
              (SELECT count(*)::int FROM bookings WHERE status = 'requested') AS unassigned,
              (SELECT count(*)::int FROM professional_profiles WHERE NOT verified) AS pending_verification`,
    ),
    db.many(
      `SELECT pp.kind,
              count(*)::int AS total,
              count(*) FILTER (WHERE pp.verified AND pp.available)::int AS available,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM bookings b WHERE b.professional_id = pp.user_id AND b.status IN ('en_route','in_progress')))::int AS busy
       FROM professional_profiles pp GROUP BY pp.kind ORDER BY pp.kind`,
    ),
    db.one(
      `SELECT count(*)::int AS scheduled,
              count(a.id)::int AS checked_in,
              count(a.id) FILTER (WHERE a.check_in_at <= b.scheduled_at + interval '15 minutes')::int AS on_time,
              count(a.id) FILTER (WHERE a.check_in_at > b.scheduled_at + interval '15 minutes')::int AS late,
              count(*) FILTER (WHERE a.id IS NULL AND b.scheduled_at < now() - interval '30 minutes' AND b.status <> 'completed')::int AS overdue
       FROM bookings b LEFT JOIN attendance a ON a.booking_id = b.id
       WHERE b.mode = 'home' AND b.status <> 'cancelled' AND b.professional_id IS NOT NULL
         AND (b.scheduled_at AT TIME ZONE ${IST})::date = (now() AT TIME ZONE ${IST})::date`,
    ),
    db.one(
      `SELECT count(*) FILTER (WHERE status IN ('open','acknowledged','dispatched'))::int AS active,
              count(*) FILTER (WHERE status = 'open' AND severity = 'critical')::int AS critical_open,
              count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS last_30d,
              coalesce(round(avg(EXTRACT(EPOCH FROM (acknowledged_at - created_at)) / 60) FILTER (WHERE acknowledged_at IS NOT NULL AND created_at > now() - interval '30 days')), 0)::int AS avg_ack_minutes
       FROM alerts WHERE type <> 'loneliness'`,
    ),
    db.many(
      `WITH months AS (
         SELECT generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') AS m)
       SELECT to_char(m, 'YYYY-MM') AS month,
         (SELECT coalesce(sum(CASE WHEN b.covered_by_plan THEN 0 ELSE b.price END), 0)::int FROM bookings b
            WHERE b.status = 'completed' AND date_trunc('month', b.completed_at) = m) AS visits,
         (SELECT coalesce(sum(p.price_monthly), 0)::int FROM subscriptions s JOIN plans p ON p.id = s.plan_id
            WHERE s.started_at < m + interval '1 month' AND (s.cancelled_at IS NULL OR s.cancelled_at >= m)) AS subscriptions,
         (SELECT coalesce(sum(o.total), 0)::int FROM orders o WHERE o.status = 'delivered' AND date_trunc('month', o.updated_at) = m) AS store
       FROM months ORDER BY m`,
    ),
  ]);
  const thisMonth = revenue.at(-1);
  const lastMonth = revenue.at(-2);
  const sum = (r) => r.visits + r.subscriptions + r.store;
  res.json({
    patients: activePatients,
    totals,
    availability,
    attendance,
    emergencies,
    revenue: {
      months: revenue,
      thisMonth: sum(thisMonth),
      lastMonth: sum(lastMonth),
      // Platform keeps the non-payout share of visit fees plus subscriptions and store sales.
      platformShareThisMonth: Math.round(thisMonth.visits * (1 - PROFESSIONAL_SHARE)) + thisMonth.subscriptions + thisMonth.store,
    },
  });
});

router.get('/insights', async (req, res) => {
  const [conditions, symptomWeeks, demand, ageShare, topServices, cities, patientPoints, proPoints, assignStats, supply] = await Promise.all([
    db.many(
      `SELECT min(c) AS condition, count(*)::int AS patients
       FROM patient_profiles, unnest(conditions) AS c GROUP BY lower(c) ORDER BY 2 DESC, 1 LIMIT 10`,
    ),
    db.many(
      `SELECT to_char(date_trunc('week', created_at), 'YYYY-MM-DD') AS week, s AS symptom, count(*)::int AS n
       FROM triage_sessions, jsonb_array_elements_text(result -> 'matchedSymptoms') AS s
       WHERE created_at > now() - interval '8 weeks' GROUP BY 1, 2 ORDER BY 1, 3 DESC`,
    ),
    db.many(
      `SELECT to_char(date_trunc('week', b.created_at), 'YYYY-MM-DD') AS week, s.category, count(*)::int AS n
       FROM bookings b JOIN services s ON s.id = b.service_id
       WHERE b.created_at > now() - interval '8 weeks' AND b.status <> 'cancelled' GROUP BY 1, 2 ORDER BY 1`,
    ),
    db.one(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE p.date_of_birth <= CURRENT_DATE - interval '60 years')::int AS seniors,
              count(*) FILTER (WHERE p.date_of_birth <= CURRENT_DATE - interval '75 years')::int AS over_75
       FROM bookings b JOIN patient_profiles p ON p.user_id = b.patient_id
       WHERE b.created_at > now() - interval '30 days' AND b.status <> 'cancelled'`,
    ),
    db.many(
      `SELECT s.name, s.category, count(*)::int AS n FROM bookings b JOIN services s ON s.id = b.service_id
       WHERE b.created_at > now() - interval '30 days' AND b.status <> 'cancelled' GROUP BY s.name, s.category ORDER BY n DESC LIMIT 8`,
    ),
    db.many(
      `SELECT coalesce(u.city, 'Unknown') AS city,
              count(DISTINCT u.id) FILTER (WHERE u.role = 'patient')::int AS patients,
              count(DISTINCT u.id) FILTER (WHERE u.role = 'professional')::int AS professionals,
              (SELECT count(*)::int FROM bookings b JOIN users p ON p.id = b.patient_id WHERE p.city = u.city AND b.created_at > now() - interval '30 days') AS bookings_30d,
              (SELECT count(*)::int FROM alerts a JOIN users p ON p.id = a.patient_id WHERE p.city = u.city AND a.created_at > now() - interval '30 days' AND a.type <> 'loneliness') AS alerts_30d
       FROM users u WHERE u.role IN ('patient','professional') GROUP BY u.city ORDER BY patients DESC`,
    ),
    db.many(
      `SELECT u.id, u.lat, u.lng, u.city,
              (SELECT count(*)::int FROM bookings b WHERE b.patient_id = u.id AND b.created_at > now() - interval '30 days') AS bookings,
              (SELECT count(*)::int FROM alerts a WHERE a.patient_id = u.id AND a.status <> 'resolved') AS open_alerts,
              (SELECT array_agg(c) FROM patient_profiles p, unnest(p.conditions) c WHERE p.user_id = u.id) AS conditions
       FROM users u WHERE u.role = 'patient' AND u.lat IS NOT NULL`,
    ),
    db.many(
      `SELECT u.id, u.name, u.lat, u.lng, pp.kind, pp.available FROM users u JOIN professional_profiles pp ON pp.user_id = u.id
       WHERE u.lat IS NOT NULL AND pp.verified`,
    ),
    db.one(
      `SELECT coalesce(round(avg(EXTRACT(EPOCH FROM (assigned_at - created_at)) / 60) FILTER (WHERE assigned_at IS NOT NULL)), 0)::int AS avg_assign_minutes,
              count(*)::int AS total,
              count(*) FILTER (WHERE assigned_at IS NOT NULL AND assigned_at - created_at < interval '1 minute')::int AS instant
       FROM bookings WHERE created_at > now() - interval '30 days' AND NOT is_follow_up`,
    ),
    db.many(
      `WITH demand AS (
         SELECT coalesce(p.city, 'Unknown') AS city, s.professional_kind AS kind, count(*)::int AS requests,
                count(*) FILTER (WHERE b.status = 'requested')::int AS unassigned
         FROM bookings b JOIN services s ON s.id = b.service_id JOIN users p ON p.id = b.patient_id
         WHERE b.created_at > now() - interval '30 days' AND b.status <> 'cancelled' GROUP BY 1, 2),
       supply AS (
         SELECT coalesce(u.city, 'Unknown') AS city, pp.kind, count(*) FILTER (WHERE pp.verified AND pp.available)::int AS available
         FROM users u JOIN professional_profiles pp ON pp.user_id = u.id GROUP BY 1, 2)
       SELECT d.city, d.kind, d.requests, d.unassigned, coalesce(s.available, 0) AS available
       FROM demand d LEFT JOIN supply s ON s.city = d.city AND s.kind = d.kind ORDER BY d.requests DESC`,
    ),
  ]);

  // Service optimisation: turn the supply/demand table into plain-language actions.
  const KIND = { doctor: 'doctors', nurse: 'nurses', physio: 'physiotherapists', caregiver: 'caregivers', lab_tech: 'lab technicians', ambulance: 'ambulances' };
  const recommendations = [];
  for (const row of supply) {
    const perPro = row.available ? row.requests / row.available : Infinity;
    if (row.unassigned > 0) {
      recommendations.push({ priority: 'high', text: `${row.unassigned} ${KIND[row.kind] ?? row.kind} request(s) in ${row.city} are unassigned — onboard or reassign ${KIND[row.kind]}.` });
    } else if (perPro >= 12) {
      recommendations.push({ priority: 'moderate', text: `${row.city}: ${row.requests} ${row.kind.replace('_', ' ')} requests in 30 days for ${row.available || 'no'} available ${KIND[row.kind]} — add capacity before demand outgrows supply.` });
    }
  }
  if (assignStats.avg_assign_minutes > 10) {
    recommendations.push({ priority: 'moderate', text: `Average time to assign a professional is ${assignStats.avg_assign_minutes} min — widen service radii or add evening shifts.` });
  }
  const seniorsPct = ageShare.total ? Math.round((ageShare.seniors / ageShare.total) * 100) : null;
  if (seniorsPct !== null && seniorsPct >= 60) {
    recommendations.push({ priority: 'info', text: `${seniorsPct}% of bookings are for patients 60+ — prioritise geriatric training and Senior Care packages.` });
  }
  const topCondition = conditions[0];
  if (topCondition) {
    recommendations.push({ priority: 'info', text: `${topCondition.condition} is the most common condition (${topCondition.patients} patients) — a targeted monitoring programme could reduce emergencies.` });
  }

  res.json({
    diseaseTrends: { conditions, symptomWeeks },
    demand: { weekly: demand, ageShare: { ...ageShare, seniorsPct }, topServices },
    geo: { cities, patients: patientPoints, professionals: proPoints },
    optimisation: { ...assignStats, supply, recommendations },
  });
});

// ── People management ──
router.get('/professionals', async (req, res) => {
  res.json({
    professionals: await db.many(
      `SELECT u.id, u.name, u.email, u.phone, u.city, u.created_at, pp.*,
              (SELECT count(*)::int FROM bookings b WHERE b.professional_id = u.id AND b.status = 'completed') AS completed_visits,
              (SELECT count(*)::int FROM bookings b WHERE b.professional_id = u.id AND b.status IN ('assigned','en_route','in_progress')) AS active_visits,
              (SELECT coalesce(round(100.0 * count(*) FILTER (WHERE a.check_in_at <= b.scheduled_at + interval '15 minutes') / NULLIF(count(*), 0)), NULL)::int
                 FROM attendance a JOIN bookings b ON b.id = a.booking_id WHERE a.professional_id = u.id) AS on_time_pct,
              (SELECT round(avg(rating)::numeric, 1)::float FROM visit_feedback f WHERE f.professional_id = u.id) AS avg_rating,
              (SELECT count(*)::int FROM visit_feedback f WHERE f.professional_id = u.id) AS ratings,
              (SELECT count(*)::int FROM professional_documents d WHERE d.professional_id = u.id) AS documents,
              (SELECT count(*)::int FROM professional_documents d WHERE d.professional_id = u.id AND d.status = 'pending') AS documents_pending,
              (SELECT count(*)::int FROM professional_documents d WHERE d.professional_id = u.id AND d.status = 'approved') AS documents_approved
       FROM users u JOIN professional_profiles pp ON pp.user_id = u.id WHERE u.deleted_at IS NULL ORDER BY pp.verified, pp.kind, u.name`,
    ),
  });
});

router.patch(
  '/professionals/:id',
  validate(z.object({ verified: z.boolean().optional(), available: z.boolean().optional() })),
  async (req, res) => {
    const pro = await db.one(
      `UPDATE professional_profiles SET verified = coalesce($1, verified), available = coalesce($2, available) WHERE user_id = $3 RETURNING *`,
      [req.body.verified ?? null, req.body.available ?? null, req.params.id],
    );
    if (!pro) throw notFound('Professional not found');
    if (req.body.verified) {
      await notify([req.params.id], { kind: 'account', title: 'Profile verified', body: 'You can now receive visit requests on CareCall.', link: '/pro' });
    }
    res.json({ professional: pro });
  },
);

// ── Professional documents (registration certificate, ID, qualification) ──
router.get('/professionals/:id/documents', async (req, res) => {
  res.json({
    documents: await db.many(
      `SELECT d.id, d.kind, d.number, d.file_name, d.mime_type, d.size_bytes, d.status, d.review_note, d.reviewed_at, d.created_at, r.name AS reviewed_by_name
       FROM professional_documents d LEFT JOIN users r ON r.id = d.reviewed_by WHERE d.professional_id = $1 ORDER BY d.created_at DESC`,
      [req.params.id],
    ),
  });
});

router.get('/pro-documents/:id/file', async (req, res) => {
  const doc = await db.one('SELECT * FROM professional_documents WHERE id = $1', [req.params.id]);
  if (!doc) throw notFound('Document not found');
  sendStoredFile(res, doc);
});

const DOC_LABEL = { registration: 'registration certificate', id_proof: 'ID proof', qualification: 'qualification certificate', other: 'document' };

router.post(
  '/pro-documents/:id/review',
  validate(z.object({ status: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).optional() })),
  async (req, res) => {
    const doc = await db.one(
      `UPDATE professional_documents SET status = $1, review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $4 RETURNING *`,
      [req.body.status, req.body.note || null, req.user.id, req.params.id],
    );
    if (!doc) throw notFound('Document not found');
    const approved = req.body.status === 'approved';
    await notify([doc.professional_id], {
      kind: 'account',
      title: approved ? `Your ${DOC_LABEL[doc.kind]} was approved` : `Your ${DOC_LABEL[doc.kind]} needs another look`,
      body: approved ? 'Thank you.' : req.body.note || 'Please upload a clearer copy from your profile.',
      link: '/profile',
    });
    res.json({ document: { id: doc.id, status: doc.status, review_note: doc.review_note } });
  },
);

// ── Pilot results ──
const ReportQuery = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });
function reportRange(q) {
  // Dates are India days: "to" includes the whole day.
  const to = q.to ? new Date(Date.parse(`${q.to}T00:00:00+05:30`) + 86_400_000) : new Date();
  const from = q.from ? new Date(`${q.from}T00:00:00+05:30`) : new Date(to.getTime() - 30 * 86_400_000);
  if (from >= to) throw badRequest('The start date must be before the end date');
  return { from: from.toISOString(), to: to.toISOString() };
}

router.get('/pilot-report', validate(ReportQuery, 'query'), async (req, res) => {
  res.json({ report: await pilotReport(reportRange(req.validQuery)) });
});

router.get('/pilot-report/:file', validate(ReportQuery, 'query'), async (req, res) => {
  const range = reportRange(req.validQuery);
  let rows;
  if (req.params.file === 'summary.csv') rows = [['metric', 'value'], ...summaryRows(await pilotReport(range))];
  else if (req.params.file === 'visits.csv') rows = await visitRows(range);
  else throw notFound('Unknown report');
  const name = `carecall-pilot-${req.params.file.replace('.csv', '')}-${range.from.slice(0, 10)}-to-${range.to.slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(toCsv(rows));
});

router.get('/patients', async (req, res) => {
  const rows = await db.many(
    `SELECT u.id, u.name, u.email, u.phone, u.city, u.created_at, p.date_of_birth, p.conditions,
            (SELECT pl.name FROM subscriptions s JOIN plans pl ON pl.id = s.plan_id WHERE s.patient_id = u.id AND s.status = 'active' LIMIT 1) AS plan,
            (SELECT count(*)::int FROM family_links f WHERE f.patient_id = u.id) AS family_members,
            (SELECT count(*)::int FROM alerts a WHERE a.patient_id = u.id AND a.status <> 'resolved') AS open_alerts,
            (SELECT max(recorded_at) FROM vitals v WHERE v.patient_id = u.id) AS last_vitals_at
     FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id WHERE u.role = 'patient' ORDER BY u.name`,
  );
  res.json({ patients: rows });
});

router.get('/subscriptions', async (req, res) => {
  res.json({
    subscriptions: await db.many(
      `SELECT s.*, p.name AS plan_name, p.price_monthly, u.name AS patient_name FROM subscriptions s
       JOIN plans p ON p.id = s.plan_id JOIN users u ON u.id = s.patient_id ORDER BY s.status, s.started_at DESC LIMIT 200`,
    ),
  });
});

router.get('/enquiries', async (req, res) => {
  res.json({ enquiries: await db.many('SELECT * FROM enquiries ORDER BY created_at DESC LIMIT 200') });
});

router.patch('/enquiries/:id', validate(z.object({ status: z.enum(['new', 'contacted', 'closed']) })), async (req, res) => {
  const row = await db.one('UPDATE enquiries SET status = $1 WHERE id = $2 RETURNING *', [req.body.status, req.params.id]);
  if (!row) throw notFound('Enquiry not found');
  res.json({ enquiry: row });
});

router.get('/messages', async (req, res) => {
  res.json({
    messages: await db.many(
      `SELECT m.*, u.name AS user_name FROM outbound_messages m LEFT JOIN users u ON u.id = m.user_id ORDER BY m.created_at DESC LIMIT 100`,
    ),
  });
});

router.get('/integrations', async (req, res) => {
  res.json({
    database: db.kind,
    azureOpenAI: azureOpenAIConfigured(),
    twilio: twilioConfigured(),
    twilioSms: twilioConfigured() && Boolean(config.twilio.smsFrom),
    twilioWhatsApp: twilioConfigured() && Boolean(config.twilio.whatsappFrom),
    razorpay: razorpayConfigured(),
    razorpayWebhook: razorpayConfigured() && Boolean(config.razorpay.webhookSecret),
    email: smtpConfigured(),
    pushDevices: (await db.one('SELECT count(*)::int AS n FROM push_subscriptions')).n,
    fileStorage: config.fileStorage,
  });
});

export default router;
