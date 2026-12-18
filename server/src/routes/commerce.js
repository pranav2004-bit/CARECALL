import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { assertPatientAccess, patientWatchers, resolvePatientId } from '../services/access.js';
import { activePlan } from '../services/bookings.js';
import { findBestProfessional } from '../services/matching.js';
import { adminIds, notify } from '../services/notify.js';
import { OfflinePaymentSchema, recordOfflinePayment } from '../services/payments.js';
import { makeReference } from '../services/util.js';

const router = Router();
router.use(requireAuth);

export const FREE_DELIVERY_ABOVE = 499;
export const DELIVERY_FEE = 40;

// ── Medicine & equipment orders ──
const OrderSchema = z.object({
  patientId: z.uuid().optional(),
  items: z.array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(20) })).min(1, 'Your cart is empty').max(30),
  address: z.string().trim().min(5).max(240).optional(),
  prescriptionDocumentId: z.uuid().optional(),
});

router.post('/orders', requireRole('patient', 'family'), validate(OrderSchema), async (req, res) => {
  const patientId = await resolvePatientId(req);
  const b = req.body;
  const ids = b.items.map((i) => i.productId);
  const products = await db.many('SELECT * FROM products WHERE id = ANY($1::uuid[])', [ids]);
  if (products.length !== new Set(ids).size) throw badRequest('Some items are no longer available');
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines = b.items.map((i) => {
    const p = byId.get(i.productId);
    if (p.stock < i.quantity) throw badRequest(`Only ${p.stock} × ${p.name} in stock`);
    return { productId: p.id, sku: p.sku, name: p.name, unit: p.unit, price: p.price, quantity: i.quantity, rental: p.rental, rxRequired: p.rx_required, lineTotal: p.price * i.quantity };
  });
  if (lines.some((l) => l.rxRequired)) {
    if (!b.prescriptionDocumentId) throw badRequest('A prescription is required for some items. Upload it in Health Records and attach it.');
    const doc = await db.one(`SELECT id FROM documents WHERE id = $1 AND patient_id = $2`, [b.prescriptionDocumentId, patientId]);
    if (!doc) throw badRequest('Attached prescription not found for this patient');
  }
  const patient = await db.one('SELECT address, city FROM users WHERE id = $1', [patientId]);
  const address = b.address || patient.address;
  if (!address) throw badRequest('Add a delivery address');
  const cartTotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const deliveryFee = cartTotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_FEE;

  // Medicines go to a partner pharmacy and equipment to a partner supplier (one in the
  // patient's city when there is one), so a mixed cart becomes one order per partner.
  // The delivery fee is charged once, on the first order.
  const groups = [
    { kind: 'pharmacy', lines: lines.filter((l) => byId.get(l.productId).category === 'medicine') },
    { kind: 'supplier', lines: lines.filter((l) => byId.get(l.productId).category === 'equipment') },
  ].filter((g) => g.lines.length);
  for (const g of groups) g.partner = await routeToPartner(g.kind, patient.city);

  const orders = await db.transaction(async (tx) => {
    for (const l of lines) {
      const { rows } = await tx.query('UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING id', [l.quantity, l.productId]);
      if (!rows.length) throw badRequest(`${l.name} just went out of stock`);
    }
    const created = [];
    for (const [i, g] of groups.entries()) {
      const subtotal = g.lines.reduce((s, l) => s + l.lineTotal, 0);
      const fee = i === 0 ? deliveryFee : 0;
      const rx = g.lines.some((l) => l.rxRequired) ? b.prescriptionDocumentId ?? null : null;
      const { rows } = await tx.query(
        `INSERT INTO orders (reference, patient_id, placed_by, items, subtotal, delivery_fee, total, address, prescription_document_id, status, partner_org_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'placed',$10) RETURNING *`,
        [makeReference('OR'), patientId, req.user.id, JSON.stringify(g.lines), subtotal, fee, subtotal + fee, address, rx, g.partner?.id ?? null],
      );
      created.push(rows[0]);
    }
    return created;
  });
  for (const [i, order] of orders.entries()) {
    const partner = groups[i].partner;
    const payload = { kind: 'order', title: `New order ${order.reference}`, body: `${order.items.length} item(s) · ₹${order.total}`, link: partner ? '/partner/orders' : '/admin/orders' };
    await notify(partner ? await partnerUserIds(partner.id) : await adminIds(), payload);
  }
  res.status(201).json({ order: orders[0], orders });
});

/** Active partner of a kind, preferring one in the patient's city. */
async function routeToPartner(kind, city) {
  return db.one(
    `SELECT id, name FROM organisations WHERE kind = $1 AND active
     ORDER BY (lower(coalesce(city, '')) = lower(coalesce($2, ''))) DESC, created_at LIMIT 1`,
    [kind, city ?? ''],
  );
}

/** Platinum plans: the nearest available nurse becomes the patient's dedicated care manager. */
export async function assignCareManager(patientId) {
  const existing = await db.one('SELECT care_manager_id FROM patient_profiles WHERE user_id = $1', [patientId]);
  if (existing?.care_manager_id) return null;
  const patient = await db.one('SELECT lat, lng FROM users WHERE id = $1', [patientId]);
  const nurse = await findBestProfessional({ kind: 'nurse', lat: patient.lat, lng: patient.lng, scheduledAt: new Date().toISOString(), durationMinutes: 1 });
  if (!nurse) return null;
  await db.query('UPDATE patient_profiles SET care_manager_id = $1 WHERE user_id = $2', [nurse.id, patientId]);
  await notify([nurse.id], { kind: 'care_manager', title: 'You are now a care manager', body: 'A Platinum Care member has been assigned to you.', link: '/pro/patients' });
  return { id: nurse.id, name: nurse.name };
}

export async function partnerUserIds(orgId) {
  return (await db.many(`SELECT id FROM users WHERE role = 'partner' AND org_id = $1`, [orgId])).map((r) => r.id);
}

router.get('/orders', async (req, res) => {
  if (req.user.role === 'admin') {
    const status = req.query.status;
    const rows = await db.many(
      `SELECT o.*, u.name AS patient_name, u.phone AS patient_phone, org.name AS partner_name
       FROM orders o JOIN users u ON u.id = o.patient_id LEFT JOIN organisations org ON org.id = o.partner_org_id
       ${status ? 'WHERE o.status = $1' : ''} ORDER BY o.created_at DESC LIMIT 100`,
      status ? [status] : [],
    );
    return res.json({ orders: rows });
  }
  const patientId = await resolvePatientId(req);
  res.json({
    orders: await db.many(
      `SELECT o.*, org.name AS partner_name FROM orders o LEFT JOIN organisations org ON org.id = o.partner_org_id
       WHERE o.patient_id = $1 ORDER BY o.created_at DESC LIMIT 50`,
      [patientId],
    ),
  });
});

const NEXT_STATUS = { placed: ['confirmed', 'cancelled'], confirmed: ['out_for_delivery', 'cancelled'], out_for_delivery: ['delivered'], delivered: [], cancelled: [] };
const STATUS_TEXT = { confirmed: 'confirmed and being packed', out_for_delivery: 'out for delivery', delivered: 'delivered', cancelled: 'cancelled' };

export async function setOrderStatus(order, status) {
  if (!NEXT_STATUS[order.status].includes(status)) throw badRequest(`Cannot move an order from ${order.status.replaceAll('_', ' ')} to ${status.replaceAll('_', ' ')}`);
  const updated = await db.one(`UPDATE orders SET status = $1, updated_at = now() WHERE id = $2 RETURNING *`, [status, order.id]);
  if (status === 'cancelled') {
    for (const l of order.items) await db.query('UPDATE products SET stock = stock + $1 WHERE id = $2', [l.quantity, l.productId]);
  }
  const watchers = await patientWatchers(order.patient_id);
  await notify([order.patient_id, ...watchers.map((w) => w.id)], {
    kind: 'order',
    title: `Order ${order.reference} ${STATUS_TEXT[status]}`,
    body: `${order.items.length} item(s) · ₹${order.total}`,
    link: '/store?tab=orders',
  });
  return updated;
}

router.post('/orders/:id/cancel', async (req, res) => {
  const order = await db.one('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  if (!order) throw notFound('Order not found');
  await assertPatientAccess(req.user, order.patient_id);
  if (order.status !== 'placed' && req.user.role !== 'admin') throw badRequest('This order is already being processed and can no longer be cancelled');
  res.json({ order: await setOrderStatus(order, 'cancelled') });
});

router.post('/orders/:id/status', requireRole('admin'), validate(z.object({ status: z.enum(['confirmed', 'out_for_delivery', 'delivered', 'cancelled']) })), async (req, res) => {
  const order = await db.one('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  if (!order) throw notFound('Order not found');
  res.json({ order: await setOrderStatus(order, req.body.status) });
});

// ── Subscriptions ──
router.get('/subscriptions', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const plan = await activePlan(patientId);
  let usage = {};
  if (plan) {
    const rows = await db.many(
      `SELECT s.category, count(*)::int AS used FROM bookings b JOIN services s ON s.id = b.service_id
       WHERE b.patient_id = $1 AND b.covered_by_plan AND b.status <> 'cancelled' AND date_trunc('month', b.scheduled_at) = date_trunc('month', now())
       GROUP BY s.category`,
      [patientId],
    );
    usage = Object.fromEntries(rows.map((r) => [r.category, r.used]));
  }
  const history = await db.many(
    `SELECT s.id, s.status, s.payment_status, s.started_at, s.renews_at, s.cancelled_at, p.name, p.price_monthly
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.patient_id = $1 ORDER BY s.started_at DESC LIMIT 10`,
    [patientId],
  );
  res.json({ current: plan, usage, history });
});

router.post(
  '/subscriptions',
  requireRole('patient', 'family'),
  validate(z.object({ patientId: z.uuid().optional(), planCode: z.string() })),
  async (req, res) => {
    const patientId = await resolvePatientId(req);
    const plan = await db.one('SELECT * FROM plans WHERE code = $1', [req.body.planCode]);
    if (!plan) throw notFound('Plan not found');
    const current = await activePlan(patientId);
    if (current?.code === plan.code) throw badRequest(`Already subscribed to ${plan.name}`);
    const sub = await db.transaction(async (tx) => {
      await tx.query(`UPDATE subscriptions SET status = 'cancelled', cancelled_at = now() WHERE patient_id = $1 AND status = 'active'`, [patientId]);
      const { rows } = await tx.query(
        `INSERT INTO subscriptions (patient_id, plan_id, status, renews_at) VALUES ($1,$2,'active', now() + interval '1 month') RETURNING *`,
        [patientId, plan.id],
      );
      return rows[0];
    });

    const careManager = plan.includes_care_manager ? await assignCareManager(patientId) : null;
    const watchers = await patientWatchers(patientId);
    await notify([patientId, ...watchers.map((w) => w.id)], {
      kind: 'subscription',
      title: `${plan.name} activated`,
      body: `₹${plan.price_monthly.toLocaleString('en-IN')}/month · payment due before renewal.${careManager ? ` Your care manager is ${careManager.name}.` : ''}`,
      link: '/plans',
    });
    res.status(201).json({ subscription: sub, plan, careManager });
  },
);

router.post('/subscriptions/:id/cancel', async (req, res) => {
  const sub = await db.one('SELECT * FROM subscriptions WHERE id = $1', [req.params.id]);
  if (!sub) throw notFound('Subscription not found');
  await assertPatientAccess(req.user, sub.patient_id);
  if (req.user.role === 'professional') throw badRequest('Not allowed');
  if (sub.status !== 'active') throw badRequest('Subscription is not active');
  await db.query(`UPDATE subscriptions SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [sub.id]);
  res.json({ ok: true });
});

router.post('/subscriptions/:id/mark-paid', requireRole('admin'), validate(OfflinePaymentSchema), async (req, res) => {
  await recordOfflinePayment({ kind: 'subscription', refId: req.params.id, method: req.body.method, note: req.body.note, user: req.user });
  res.json({ subscription: await db.one('SELECT * FROM subscriptions WHERE id = $1', [req.params.id]) });
});

router.post('/orders/:id/mark-paid', requireRole('admin'), validate(OfflinePaymentSchema), async (req, res) => {
  await recordOfflinePayment({ kind: 'order', refId: req.params.id, method: req.body.method, note: req.body.note, user: req.user });
  res.json({ order: await db.one('SELECT id, reference, payment_status FROM orders WHERE id = $1', [req.params.id]) });
});

// ── Notifications ──
router.get('/notifications', async (req, res) => {
  const rows = await db.many(`SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 60`, [req.user.id]);
  const unread = await db.one(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [req.user.id]);
  res.json({ notifications: rows, unread: unread.n });
});

router.post('/notifications/read', validate(z.object({ ids: z.array(z.uuid()).max(200).optional() })), async (req, res) => {
  if (req.body.ids?.length) {
    await db.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL`, [req.user.id, req.body.ids]);
  } else {
    await db.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [req.user.id]);
  }
  res.json({ ok: true });
});

export default router;
