import crypto from 'node:crypto';
import { z } from 'zod';
import { config, razorpayConfigured } from '../config.js';
import { db } from '../db/index.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { patientWatchers } from './access.js';
import { notify } from './notify.js';

/**
 * Online payments through Razorpay (orders API + Checkout). Without keys the feature is
 * reported as unavailable and people keep paying by UPI or cash, marked paid by the
 * professional or the operations desk.
 */

/** What is owed for a booking, subscription or store order, and who it belongs to. */
export async function amountDue(kind, refId) {
  if (kind === 'booking') {
    const b = await db.one(
      `SELECT b.id, b.patient_id, b.price, b.payment_status, b.status, b.covered_by_plan, b.reference, s.name AS label
       FROM bookings b JOIN services s ON s.id = b.service_id WHERE b.id = $1`,
      [refId],
    );
    if (!b) throw notFound('Booking not found');
    if (b.status === 'cancelled') throw badRequest('This visit was cancelled');
    if (b.payment_status === 'paid' || b.covered_by_plan || b.price <= 0) throw badRequest('Nothing to pay for this visit');
    return { patientId: b.patient_id, rupees: b.price, description: `${b.label} (${b.reference})` };
  }
  if (kind === 'subscription') {
    const s = await db.one(
      `SELECT s.id, s.patient_id, s.status, s.payment_status, s.sponsor_org_id, p.name, p.price_monthly
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.id = $1`,
      [refId],
    );
    if (!s) throw notFound('Subscription not found');
    if (s.status !== 'active') throw badRequest('This plan is not active');
    if (s.payment_status === 'paid' || s.sponsor_org_id) throw badRequest('Nothing to pay for this plan');
    return { patientId: s.patient_id, rupees: s.price_monthly, description: `${s.name} — monthly plan` };
  }
  if (kind === 'order') {
    const o = await db.one(`SELECT id, patient_id, total, status, payment_status, reference FROM orders WHERE id = $1`, [refId]);
    if (!o) throw notFound('Order not found');
    if (o.status === 'cancelled') throw badRequest('This order was cancelled');
    if (o.payment_status === 'paid') throw badRequest('This order is already paid');
    return { patientId: o.patient_id, rupees: o.total, description: `Order ${o.reference}` };
  }
  throw badRequest('Unknown payment type');
}

function authHeader() {
  return `Basic ${Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64')}`;
}

/** Creates a Razorpay order and a local payment row. */
export async function createCheckout({ kind, refId, user }) {
  const due = await amountDue(kind, refId);
  const amountPaise = Math.round(due.rupees * 100);
  const receipt = `${kind.slice(0, 3)}_${refId.slice(0, 8)}_${Date.now().toString(36)}`;
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes: { kind, ref_id: refId } }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.id) {
    throw badRequest(json?.error?.description ? `Payment provider: ${json.error.description}` : 'Could not start the payment. Please try again.');
  }
  await db.query(
    `INSERT INTO payments (kind, ref_id, patient_id, created_by, amount_paise, provider_order_id) VALUES ($1,$2,$3,$4,$5,$6)`,
    [kind, refId, due.patientId, user.id, amountPaise, json.id],
  );
  const payer = await db.one('SELECT name, email, phone FROM users WHERE id = $1', [user.id]);
  return {
    keyId: config.razorpay.keyId,
    orderId: json.id,
    amount: amountPaise,
    currency: 'INR',
    description: due.description,
    prefill: { name: payer.name, email: payer.email, contact: payer.phone ?? '' },
  };
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Checkout success signature: HMAC-SHA256(order_id|payment_id, key secret). */
export function checkoutSignatureValid(orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', config.razorpay.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqual(expected, signature);
}

/** Webhook signature: HMAC-SHA256(raw body, webhook secret). */
export function webhookSignatureValid(rawBody, signature) {
  if (!config.razorpay.webhookSecret || !signature) return false;
  const expected = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
}

/** Marks a payment and the thing it paid for as paid (idempotent). */
export async function markPaid(providerOrderId, providerPaymentId) {
  const payment = await db.one(
    `UPDATE payments SET status = 'paid', provider_payment_id = $2, paid_at = coalesce(paid_at, now())
     WHERE provider_order_id = $1 RETURNING *`,
    [providerOrderId, providerPaymentId],
  );
  if (!payment) throw notFound('Payment not found');
  const table = { booking: 'bookings', subscription: 'subscriptions', order: 'orders' }[payment.kind];
  const updated = await db.one(`UPDATE ${table} SET payment_status = 'paid' WHERE id = $1 AND payment_status <> 'paid' RETURNING id`, [payment.ref_id]);
  if (updated) {
    const watchers = await patientWatchers(payment.patient_id);
    const offline = payment.provider === 'offline';
    await notify([payment.patient_id, ...watchers.map((w) => w.id)], {
      kind: 'payment',
      title: `Payment received — ₹${(payment.amount_paise / 100).toLocaleString('en-IN')}`,
      body: offline ? `Thank you. Paid by ${METHOD_LABEL[payment.method] ?? payment.method}, ${providerPaymentId}.` : `Thank you. Reference ${providerPaymentId}.`,
      link: payment.kind === 'booking' ? `/bookings/${payment.ref_id}` : payment.kind === 'order' ? '/store?tab=orders' : '/plans',
    });
  }
  return payment;
}

export const OFFLINE_METHODS = ['cash', 'upi', 'card', 'bank_transfer'];
const METHOD_LABEL = { cash: 'cash', upi: 'UPI', card: 'card', bank_transfer: 'bank transfer' };

/**
 * Records money collected in person (cash, UPI to the clinic's QR, card machine) so the
 * pilot can run without an online payment gateway. Creates a ledger row and marks the
 * booking, plan or order paid, exactly like an online payment.
 */
export async function recordOfflinePayment({ kind, refId, method = 'cash', note, user }) {
  if (!OFFLINE_METHODS.includes(method)) throw badRequest('Unknown payment method');
  const due = await amountDue(kind, refId);
  const ref = `offline_${crypto.randomUUID()}`;
  await db.query(
    `INSERT INTO payments (kind, ref_id, patient_id, created_by, amount_paise, provider, provider_order_id, method, note)
     VALUES ($1,$2,$3,$4,$5,'offline',$6,$7,$8)`,
    [kind, refId, due.patientId, user.id, Math.round(due.rupees * 100), ref, method, note?.trim() || null],
  );
  return markPaid(ref, `recorded by ${user.name}`);
}

export const OfflinePaymentSchema = z.object({
  method: z.enum(OFFLINE_METHODS).default('cash'),
  note: z.string().trim().max(200).optional(),
});

export { razorpayConfigured };
