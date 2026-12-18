import express, { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { badRequest, forbidden, HttpError } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { canAccessPatient } from '../services/access.js';
import { amountDue, checkoutSignatureValid, createCheckout, markPaid, razorpayConfigured, webhookSignatureValid } from '../services/payments.js';

const router = Router();

/**
 * Razorpay webhook. Mounted with a raw body parser (the signature covers the exact bytes),
 * before the JSON parser in app.js. Configure in the Razorpay dashboard for payment.captured
 * and order.paid.
 */
export const webhookRouter = Router();
webhookRouter.post('/', express.raw({ type: '*/*', limit: '200kb' }), async (req, res) => {
  if (!webhookSignatureValid(req.body, req.get('x-razorpay-signature'))) return res.status(400).json({ error: 'Invalid signature' });
  let event;
  try {
    event = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Malformed body' });
  }
  const entity = event?.payload?.payment?.entity;
  if (['payment.captured', 'order.paid'].includes(event?.event) && entity?.order_id) {
    await markPaid(entity.order_id, entity.id).catch(() => {});
  }
  res.json({ ok: true });
});

router.get('/config', (req, res) => {
  res.json({ enabled: razorpayConfigured(), provider: 'razorpay' });
});

router.use(requireAuth);

const CheckoutSchema = z.object({ kind: z.enum(['booking', 'subscription', 'order']), id: z.uuid() });

router.post('/checkout', validate(CheckoutSchema), async (req, res) => {
  if (!razorpayConfigured()) throw new HttpError(503, 'Online payment is not set up yet. Please pay by UPI or cash.');
  const due = await amountDue(req.body.kind, req.body.id);
  if (req.user.role === 'professional' || !(await canAccessPatient(req.user, due.patientId))) throw forbidden();
  res.status(201).json(await createCheckout({ kind: req.body.kind, refId: req.body.id, user: req.user }));
});

const VerifySchema = z.object({
  razorpay_order_id: z.string().min(5).max(64),
  razorpay_payment_id: z.string().min(5).max(64),
  razorpay_signature: z.string().min(10).max(256),
});

router.post('/verify', validate(VerifySchema), async (req, res) => {
  if (!razorpayConfigured()) throw new HttpError(503, 'Online payment is not set up');
  const b = req.body;
  const payment = await db.one('SELECT patient_id FROM payments WHERE provider_order_id = $1', [b.razorpay_order_id]);
  if (!payment || !(await canAccessPatient(req.user, payment.patient_id))) throw forbidden();
  if (!checkoutSignatureValid(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature)) {
    await db.query(`UPDATE payments SET status = 'failed' WHERE provider_order_id = $1 AND status = 'created'`, [b.razorpay_order_id]);
    throw badRequest('Payment could not be verified. If money was deducted it will be refunded automatically.');
  }
  const paid = await markPaid(b.razorpay_order_id, b.razorpay_payment_id);
  res.json({ payment: { id: paid.id, kind: paid.kind, refId: paid.ref_id, status: paid.status } });
});

export default router;
