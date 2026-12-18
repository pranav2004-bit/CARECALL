import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, conflict, forbidden, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { patientWatchers } from '../services/access.js';
import { notify } from '../services/notify.js';
import { OfflinePaymentSchema, recordOfflinePayment } from '../services/payments.js';
import { discardUpload, sendStoredFile, storeUpload, uploader } from '../services/storage.js';
import { assignCareManager, setOrderStatus } from './commerce.js';

/**
 * Partners: labs, pharmacies, equipment suppliers, corporate wellness clients and insurers.
 *  - /api/partner/*        the partner portal (role "partner", scoped to the user's organisation)
 *  - /api/admin/partners/* how the operations desk onboards partners and reads commissions
 */
export const partnerRouter = Router();
export const adminPartnerRouter = Router();

const monthRange = (month) => {
  const m = /^\d{4}-\d{2}$/.test(month ?? '') ? month : new Date().toISOString().slice(0, 7);
  return { month: m, start: `${m}-01` };
};

// ── Partner portal ──────────────────────────────────────────────────────────
partnerRouter.use(requireAuth, requireRole('partner'));
partnerRouter.use(async (req, res, next) => {
  const org = await db.one(
    `SELECT o.* FROM users u JOIN organisations o ON o.id = u.org_id WHERE u.id = $1`,
    [req.user.id],
  );
  if (!org) return next(forbidden('Your account is not linked to a partner organisation'));
  if (!org.active) return next(forbidden(`${org.name} is not active on CareCall. Contact the operations desk.`));
  req.org = org;
  next();
});
const requireOrgKind = (...kinds) => (req, res, next) => (kinds.includes(req.org.kind) ? next() : next(forbidden()));

partnerRouter.get('/me', (req, res) => res.json({ organisation: req.org }));

partnerRouter.get('/summary', async (req, res) => {
  const { start } = monthRange(req.query.month);
  const o = req.org;
  let figures = {};
  if (o.kind === 'lab') {
    figures = await db.one(
      `SELECT count(*) FILTER (WHERE status IN ('requested','assigned','en_route','in_progress'))::int AS open_visits,
              count(*) FILTER (WHERE status = 'completed' AND date_trunc('month', completed_at) = $2::date)::int AS completed_month,
              coalesce(sum(CASE WHEN b.covered_by_plan THEN s.price_min ELSE b.price END) FILTER (WHERE status = 'completed' AND date_trunc('month', completed_at) = $2::date), 0)::int AS revenue_month,
              count(*) FILTER (WHERE status = 'completed' AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.booking_id = b.id))::int AS reports_pending
       FROM bookings b JOIN services s ON s.id = b.service_id WHERE b.partner_org_id = $1`,
      [o.id, start],
    );
  } else if (o.kind === 'pharmacy' || o.kind === 'supplier') {
    figures = await db.one(
      `SELECT count(*) FILTER (WHERE status IN ('placed','confirmed','out_for_delivery'))::int AS open_orders,
              count(*) FILTER (WHERE status = 'delivered' AND date_trunc('month', updated_at) = $2::date)::int AS delivered_month,
              coalesce(sum(subtotal) FILTER (WHERE status = 'delivered' AND date_trunc('month', updated_at) = $2::date), 0)::int AS revenue_month
       FROM orders WHERE partner_org_id = $1`,
      [o.id, start],
    );
  } else if (o.kind === 'corporate') {
    figures = await db.one(
      `SELECT count(*)::int AS members, coalesce(sum(p.price_monthly), 0)::int AS monthly_cost
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.sponsor_org_id = $1 AND s.status = 'active'`,
      [o.id],
    );
  } else if (o.kind === 'insurer') {
    figures = await db.one(
      `SELECT count(*)::int AS policyholders,
              coalesce((SELECT sum(b.price) FROM bookings b JOIN patient_profiles pp ON pp.user_id = b.patient_id
                         WHERE pp.insurer_org_id = $1 AND b.status = 'completed' AND date_trunc('month', b.completed_at) = $2::date), 0)::int AS visit_spend_month
       FROM patient_profiles WHERE insurer_org_id = $1`,
      [o.id, start],
    );
  }
  const commission = 'revenue_month' in figures ? Math.round((figures.revenue_month * Number(o.commission_pct)) / 100) : null;
  res.json({ organisation: o, figures, commissionThisMonth: commission });
});

// Labs: diagnostics visits done by the lab's technicians, and their reports.
partnerRouter.get('/lab/bookings', requireOrgKind('lab'), async (req, res) => {
  const rows = await db.many(
    `SELECT b.id, b.reference, b.status, b.scheduled_at, b.completed_at, b.address, s.name AS service_name,
            p.name AS patient_name, pro.name AS technician_name,
            (SELECT json_agg(json_build_object('id', d.id, 'title', d.title, 'created_at', d.created_at)) FROM documents d WHERE d.booking_id = b.id) AS reports
     FROM bookings b JOIN services s ON s.id = b.service_id JOIN users p ON p.id = b.patient_id
     LEFT JOIN users pro ON pro.id = b.professional_id
     WHERE b.partner_org_id = $1 AND b.status <> 'cancelled'
     ORDER BY (b.status = 'completed'), b.scheduled_at DESC LIMIT 200`,
    [req.org.id],
  );
  res.json({ bookings: rows });
});

const upload = uploader(['application/pdf', 'image/jpeg', 'image/png'], 'Upload a PDF, JPG or PNG report');

partnerRouter.post('/lab/bookings/:id/report', requireOrgKind('lab'), upload.single('file'), async (req, res) => {
  let stored;
  try {
    if (!req.file) throw badRequest('Choose the report file');
    const booking = await db.one(
      `SELECT b.id, b.patient_id, b.reference, b.status, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id
       WHERE b.id = $1 AND b.partner_org_id = $2`,
      [req.params.id, req.org.id],
    );
    if (!booking) throw notFound('Visit not found for your lab');
    if (booking.status !== 'completed') throw badRequest('Upload the report after the sample collection visit is completed');
    const title = String(req.body.title || `${booking.service_name} report`).trim().slice(0, 120);
    stored = await storeUpload(req.file);
    const doc = await db.one(
      `INSERT INTO documents (patient_id, uploaded_by, title, kind, file_name, stored_name, mime_type, size_bytes, booking_id, content)
       VALUES ($1,$2,$3,'lab_report',$4,$5,$6,$7,$8,$9) RETURNING id, title, created_at`,
      [booking.patient_id, req.user.id, title, req.file.originalname.slice(0, 200), stored.storedName, req.file.mimetype, req.file.size, booking.id, stored.content],
    );
    const watchers = await patientWatchers(booking.patient_id);
    await notify([booking.patient_id, ...watchers.map((w) => w.id)], {
      kind: 'record',
      title: 'Lab report ready',
      body: `${title} from ${req.org.name} is in your health records.`,
      link: '/records',
    });
    res.status(201).json({ document: doc });
  } catch (err) {
    discardUpload(stored);
    throw err;
  }
});

// Pharmacies and suppliers: orders routed to them.
partnerRouter.get('/orders', requireOrgKind('pharmacy', 'supplier'), async (req, res) => {
  const rows = await db.many(
    `SELECT o.id, o.reference, o.items, o.subtotal, o.total, o.address, o.status, o.payment_status, o.created_at, o.updated_at,
            o.prescription_document_id, u.name AS patient_name, u.phone AS patient_phone
     FROM orders o JOIN users u ON u.id = o.patient_id WHERE o.partner_org_id = $1
     ORDER BY (o.status IN ('delivered','cancelled')), o.created_at DESC LIMIT 200`,
    [req.org.id],
  );
  res.json({ orders: rows });
});

partnerRouter.get('/orders/:id/prescription', requireOrgKind('pharmacy', 'supplier'), async (req, res) => {
  const doc = await db.one(
    `SELECT d.* FROM orders o JOIN documents d ON d.id = o.prescription_document_id WHERE o.id = $1 AND o.partner_org_id = $2`,
    [req.params.id, req.org.id],
  );
  if (!doc) throw notFound('No prescription attached');
  sendStoredFile(res, doc);
});

// Cash / UPI collected on delivery by the pharmacy or supplier.
partnerRouter.post('/orders/:id/mark-paid', requireOrgKind('pharmacy', 'supplier'), validate(OfflinePaymentSchema), async (req, res) => {
  const order = await db.one('SELECT id FROM orders WHERE id = $1 AND partner_org_id = $2', [req.params.id, req.org.id]);
  if (!order) throw notFound('Order not found');
  await recordOfflinePayment({ kind: 'order', refId: order.id, method: req.body.method, note: req.body.note, user: req.user });
  res.json({ ok: true });
});

partnerRouter.post(
  '/orders/:id/status',
  requireOrgKind('pharmacy', 'supplier'),
  validate(z.object({ status: z.enum(['confirmed', 'out_for_delivery', 'delivered', 'cancelled']) })),
  async (req, res) => {
    const order = await db.one('SELECT * FROM orders WHERE id = $1 AND partner_org_id = $2', [req.params.id, req.org.id]);
    if (!order) throw notFound('Order not found for your organisation');
    res.json({ order: await setOrderStatus(order, req.body.status) });
  },
);

// Corporate wellness: care plans the employer pays for, for employees' parents.
partnerRouter.get('/members', requireOrgKind('corporate'), async (req, res) => {
  const rows = await db.many(
    `SELECT s.id AS subscription_id, s.started_at, s.renews_at, p.name AS plan_name, p.code AS plan_code, p.price_monthly,
            u.id AS patient_id, u.name AS patient_name, u.city
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN users u ON u.id = s.patient_id
     WHERE s.sponsor_org_id = $1 AND s.status = 'active' ORDER BY s.started_at DESC`,
    [req.org.id],
  );
  res.json({ members: rows });
});

partnerRouter.post(
  '/members',
  requireOrgKind('corporate'),
  validate(z.object({ familyCode: z.string().trim().toUpperCase().min(6, 'Enter the 8-character family code'), planCode: z.enum(['silver', 'gold', 'platinum']) })),
  async (req, res) => {
    const patient = await db.one(
      `SELECT pp.user_id, u.name FROM patient_profiles pp JOIN users u ON u.id = pp.user_id WHERE pp.family_code = $1`,
      [req.body.familyCode],
    );
    if (!patient) throw badRequest('That family code was not recognised', [{ field: 'familyCode', message: 'Code not found' }]);
    const plan = await db.one('SELECT * FROM plans WHERE code = $1', [req.body.planCode]);
    const already = await db.one(`SELECT 1 FROM subscriptions WHERE patient_id = $1 AND sponsor_org_id = $2 AND status = 'active'`, [patient.user_id, req.org.id]);
    if (already) throw conflict(`${patient.name} is already covered by ${req.org.name}`);
    const sub = await db.transaction(async (tx) => {
      await tx.query(`UPDATE subscriptions SET status = 'cancelled', cancelled_at = now() WHERE patient_id = $1 AND status = 'active'`, [patient.user_id]);
      const { rows } = await tx.query(
        `INSERT INTO subscriptions (patient_id, plan_id, status, payment_status, renews_at, sponsor_org_id)
         VALUES ($1,$2,'active','paid', now() + interval '1 month', $3) RETURNING *`,
        [patient.user_id, plan.id, req.org.id],
      );
      return rows[0];
    });
    if (plan.includes_care_manager) await assignCareManager(patient.user_id);
    const watchers = await patientWatchers(patient.user_id);
    await notify([patient.user_id, ...watchers.map((w) => w.id)], {
      kind: 'subscription',
      title: `${plan.name} activated by ${req.org.name}`,
      body: 'Your care plan is paid for by the employer wellness programme.',
      link: '/plans',
    });
    res.status(201).json({ subscription: sub, patient: { id: patient.user_id, name: patient.name }, plan: { code: plan.code, name: plan.name } });
  },
);

partnerRouter.delete('/members/:subscriptionId', requireOrgKind('corporate'), async (req, res) => {
  const sub = await db.one(
    `UPDATE subscriptions SET status = 'cancelled', cancelled_at = now() WHERE id = $1 AND sponsor_org_id = $2 AND status = 'active' RETURNING patient_id`,
    [req.params.subscriptionId, req.org.id],
  );
  if (!sub) throw notFound('Membership not found');
  await notify([sub.patient_id], { kind: 'subscription', title: 'Employer-sponsored plan ended', body: `${req.org.name} no longer covers your care plan. You can choose a plan yourself any time.`, link: '/plans' });
  res.json({ ok: true });
});

partnerRouter.get('/invoice', requireOrgKind('corporate'), async (req, res) => {
  const { month, start } = monthRange(req.query.month);
  const lines = await db.many(
    `SELECT u.name AS patient_name, p.name AS plan_name, p.price_monthly AS amount, s.started_at, s.cancelled_at
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN users u ON u.id = s.patient_id
     WHERE s.sponsor_org_id = $1 AND s.started_at < ($2::date + interval '1 month')
       AND (s.cancelled_at IS NULL OR s.cancelled_at >= $2::date)
     ORDER BY u.name`,
    [req.org.id, start],
  );
  res.json({ month, lines, total: lines.reduce((s, l) => s + l.amount, 0) });
});

// Insurers: policyholders who added this insurer, with spend statements.
partnerRouter.get('/policyholders', requireOrgKind('insurer'), async (req, res) => {
  const rows = await db.many(
    `SELECT u.id, u.name, u.city, pp.policy_number, pp.date_of_birth,
            (SELECT p.name FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.patient_id = u.id AND s.status = 'active' LIMIT 1) AS plan_name,
            (SELECT count(*)::int FROM bookings b WHERE b.patient_id = u.id AND b.status = 'completed' AND b.completed_at > now() - interval '90 days') AS visits_90d,
            (SELECT coalesce(sum(b.price), 0)::int FROM bookings b WHERE b.patient_id = u.id AND b.status = 'completed' AND b.completed_at > now() - interval '90 days') AS spend_90d
     FROM patient_profiles pp JOIN users u ON u.id = pp.user_id WHERE pp.insurer_org_id = $1 ORDER BY u.name`,
    [req.org.id],
  );
  res.json({ policyholders: rows });
});

partnerRouter.get('/policyholders/:id/statement', requireOrgKind('insurer'), async (req, res) => {
  const { month, start } = monthRange(req.query.month);
  const holder = await db.one(
    `SELECT u.id, u.name, pp.policy_number FROM patient_profiles pp JOIN users u ON u.id = pp.user_id WHERE pp.user_id = $1 AND pp.insurer_org_id = $2`,
    [req.params.id, req.org.id],
  );
  if (!holder) throw notFound('Policyholder not found');
  // Services and amounts only — clinical notes stay with the patient and their care team.
  const visits = await db.many(
    `SELECT b.reference, b.completed_at AS date, s.name AS service, s.category, b.price AS amount, b.covered_by_plan
     FROM bookings b JOIN services s ON s.id = b.service_id
     WHERE b.patient_id = $1 AND b.status = 'completed' AND b.completed_at >= $2::date AND b.completed_at < ($2::date + interval '1 month')
     ORDER BY b.completed_at`,
    [holder.id, start],
  );
  const orders = await db.many(
    `SELECT reference, updated_at AS date, total AS amount FROM orders
     WHERE patient_id = $1 AND status = 'delivered' AND updated_at >= $2::date AND updated_at < ($2::date + interval '1 month') ORDER BY updated_at`,
    [holder.id, start],
  );
  res.json({ month, policyholder: holder, visits, orders, total: [...visits, ...orders].reduce((s, l) => s + l.amount, 0) });
});

// ── Operations desk: onboarding and commissions ─────────────────────────────
adminPartnerRouter.use(requireAuth, requireRole('admin'));

const OrgSchema = z.object({
  kind: z.enum(['corporate', 'insurer', 'lab', 'pharmacy', 'supplier']),
  name: z.string().trim().min(2, 'Enter the organisation name').max(120),
  contactEmail: z.email('Enter a valid email').trim().toLowerCase().optional(),
  phone: z.string().trim().max(20).optional(),
  city: z.string().trim().max(60).optional(),
  commissionPct: z.number().min(0).max(50).default(0),
});

adminPartnerRouter.get('/', async (req, res) => {
  const rows = await db.many(
    `SELECT o.*,
            (SELECT count(*)::int FROM users u WHERE u.org_id = o.id AND u.role = 'partner') AS users,
            (SELECT count(*)::int FROM professional_profiles pp WHERE pp.org_id = o.id) AS professionals
     FROM organisations o ORDER BY o.kind, o.name`,
  );
  res.json({ organisations: rows });
});

adminPartnerRouter.post('/', validate(OrgSchema), async (req, res) => {
  const b = req.body;
  const org = await db.one(
    `INSERT INTO organisations (kind, name, contact_email, phone, city, commission_pct) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [b.kind, b.name, b.contactEmail ?? null, b.phone ?? null, b.city ?? null, b.commissionPct],
  );
  res.status(201).json({ organisation: org });
});

adminPartnerRouter.patch(
  '/:id',
  validate(z.object({ active: z.boolean().optional(), commissionPct: z.number().min(0).max(50).optional(), name: z.string().trim().min(2).max(120).optional() })),
  async (req, res) => {
    const b = req.body;
    const org = await db.one(
      `UPDATE organisations SET active = coalesce($1, active), commission_pct = coalesce($2, commission_pct), name = coalesce($3, name) WHERE id = $4 RETURNING *`,
      [b.active ?? null, b.commissionPct ?? null, b.name ?? null, req.params.id],
    );
    if (!org) throw notFound('Organisation not found');
    res.json({ organisation: org });
  },
);

/** Creates a portal login for a partner organisation. */
adminPartnerRouter.post(
  '/:id/users',
  validate(
    z.object({
      name: z.string().trim().min(2).max(80),
      email: z.email('Enter a valid email').trim().toLowerCase(),
      phone: z.string().trim().max(20).optional(),
      password: z.string().min(10, 'Use at least 10 characters').max(100),
    }),
  ),
  async (req, res) => {
    const org = await db.one('SELECT id, name, city FROM organisations WHERE id = $1', [req.params.id]);
    if (!org) throw notFound('Organisation not found');
    if (await db.one('SELECT 1 FROM users WHERE email = $1', [req.body.email])) throw conflict('An account with this email already exists');
    const user = await db.one(
      `INSERT INTO users (role, name, email, phone, password_hash, city, org_id) VALUES ('partner',$1,$2,$3,$4,$5,$6) RETURNING id, name, email`,
      [req.body.name, req.body.email, req.body.phone ?? null, await bcrypt.hash(req.body.password, 10), org.city, org.id],
    );
    res.status(201).json({ user });
  },
);

/** Links a professional (e.g. a lab technician) to a partner organisation. */
adminPartnerRouter.post('/:id/professionals', validate(z.object({ professionalId: z.uuid() })), async (req, res) => {
  const org = await db.one('SELECT id FROM organisations WHERE id = $1', [req.params.id]);
  if (!org) throw notFound('Organisation not found');
  const pro = await db.one('UPDATE professional_profiles SET org_id = $1 WHERE user_id = $2 RETURNING user_id', [org.id, req.body.professionalId]);
  if (!pro) throw notFound('Professional not found');
  res.json({ ok: true });
});

/** Commission owed by each lab, pharmacy and supplier, and what each corporate is billed. */
adminPartnerRouter.get('/commissions', async (req, res) => {
  const { month, start } = monthRange(req.query.month);
  const rows = await db.many(
    `SELECT o.id, o.kind, o.name, o.commission_pct::float AS commission_pct,
       CASE o.kind
         WHEN 'lab' THEN (SELECT coalesce(sum(CASE WHEN b.covered_by_plan THEN s.price_min ELSE b.price END), 0) FROM bookings b JOIN services s ON s.id = b.service_id
                          WHERE b.partner_org_id = o.id AND b.status = 'completed' AND date_trunc('month', b.completed_at) = $1::date)
         WHEN 'corporate' THEN (SELECT coalesce(sum(p.price_monthly), 0) FROM subscriptions s JOIN plans p ON p.id = s.plan_id
                          WHERE s.sponsor_org_id = o.id AND s.started_at < ($1::date + interval '1 month') AND (s.cancelled_at IS NULL OR s.cancelled_at >= $1::date))
         WHEN 'insurer' THEN 0
         ELSE (SELECT coalesce(sum(subtotal), 0) FROM orders WHERE partner_org_id = o.id AND status = 'delivered' AND date_trunc('month', updated_at) = $1::date)
       END::int AS gross
     FROM organisations o ORDER BY o.kind, o.name`,
    [start],
  );
  const lines = rows.map((r) => ({
    ...r,
    commission: ['lab', 'pharmacy', 'supplier'].includes(r.kind) ? Math.round((r.gross * r.commission_pct) / 100) : 0,
    billed: r.kind === 'corporate' ? r.gross : 0,
  }));
  res.json({
    month,
    lines,
    totals: { commission: lines.reduce((s, l) => s + l.commission, 0), corporateBilling: lines.reduce((s, l) => s + l.billed, 0) },
  });
});

/** Public list of insurers so patients can add their policy. */
export async function listInsurers() {
  return db.many(`SELECT id, name FROM organisations WHERE kind = 'insurer' AND active ORDER BY name`);
}
