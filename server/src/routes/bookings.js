import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, forbidden, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { canAccessPatient, patientWatchers, resolvePatientId } from '../services/access.js';
import { ACTIVE_STATUSES, BOOKING_LIST_SQL, bookingDetail, createBooking, reassignBooking } from '../services/bookings.js';
import { adminIds, notify } from '../services/notify.js';
import { OFFLINE_METHODS, OfflinePaymentSchema, recordOfflinePayment } from '../services/payments.js';
import { emitToBooking, emitToUser } from '../services/realtime.js';
import { haversineKm } from '../services/util.js';
import { recordVitals, VitalsSchema } from '../services/vitals.js';

const router = Router();
router.use(requireAuth);

const ListQuery = z.object({
  patientId: z.uuid().optional(),
  status: z.enum(['active', 'past', 'all', 'requested', 'assigned', 'en_route', 'in_progress', 'completed', 'cancelled']).optional().default('all'),
  date: z.iso.date().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

router.get('/', validate(ListQuery, 'query'), async (req, res) => {
  const q = req.validQuery;
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (req.user.role === 'professional') add('b.professional_id = ?', req.user.id);
  else if (req.user.role === 'admin') {
    if (q.patientId) add('b.patient_id = ?', q.patientId);
  } else {
    add('b.patient_id = ?', await resolvePatientId(req));
  }
  if (q.status === 'active') add('b.status = ANY(?)', ACTIVE_STATUSES);
  else if (q.status === 'past') add('b.status = ANY(?)', ['completed', 'cancelled']);
  else if (q.status !== 'all') add('b.status = ?', q.status);
  if (q.date) add(`(b.scheduled_at AT TIME ZONE 'Asia/Kolkata')::date = ?::date`, q.date);
  const order = q.status === 'active' || q.date ? 'b.scheduled_at ASC' : 'b.scheduled_at DESC';
  params.push(q.limit);
  const rows = await db.many(
    `${BOOKING_LIST_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT $${params.length}`,
    params,
  );
  res.json({ bookings: rows });
});

const CreateSchema = z.object({
  patientId: z.uuid().optional(),
  serviceCode: z.string().min(2),
  mode: z.enum(['home', 'video']).default('home'),
  scheduledAt: z.iso.datetime({ offset: true }),
  address: z.string().trim().min(5).max(240).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  symptoms: z.string().trim().max(1000).optional(),
  specialization: z.string().trim().max(60).optional(),
  urgency: z.enum(['routine', 'soon', 'urgent', 'emergency']).default('routine'),
  triageId: z.uuid().optional(),
});

router.post('/', requireRole('patient', 'family', 'admin'), validate(CreateSchema), async (req, res) => {
  const patientId = await resolvePatientId(req);
  const b = req.body;
  const result = await createBooking({ ...b, patientId, createdBy: req.user.id });
  res.status(201).json({ booking: await bookingDetail(result.booking.id), pricing: result.pricing });
});

async function loadForUser(req) {
  const booking = await bookingDetail(req.params.id);
  if (!booking) throw notFound('Booking not found');
  const isAssignedPro = req.user.role === 'professional' && booking.professional_id === req.user.id;
  if (!isAssignedPro && !(req.user.role !== 'professional' && (await canAccessPatient(req.user, booking.patient_id)))) {
    throw forbidden();
  }
  return booking;
}

function assertAssignedPro(req, booking) {
  if (req.user.role !== 'professional' || booking.professional_id !== req.user.id) throw forbidden('Only the assigned professional can do this');
}

async function broadcast(booking, title, body, { includePatient = true } = {}) {
  const watchers = await patientWatchers(booking.patient_id);
  const ids = [...watchers.map((w) => w.id), ...(includePatient ? [booking.patient_id] : [])];
  await notify(ids, { kind: 'booking', title, body, link: `/bookings/${booking.id}` });
  emitToBooking(booking.id, 'booking:update', { id: booking.id });
  for (const id of ids) emitToUser(id, 'booking:update', { id: booking.id });
}

router.get('/:id', async (req, res) => {
  const booking = await loadForUser(req);
  const feedback = await db.one('SELECT rating, recommend, comment, created_at FROM visit_feedback WHERE booking_id = $1', [booking.id]);
  res.json({ booking: { ...booking, feedback: feedback ?? null } });
});

const FeedbackSchema = z.object({
  rating: z.number().int().min(1, 'Choose 1 to 5 stars').max(5),
  recommend: z.number().int().min(0).max(10).optional(),
  comment: z.string().trim().max(1000).optional(),
});

/** Patient or family rates a completed visit (once). Low ratings alert the operations desk. */
router.post('/:id/feedback', requireRole('patient', 'family'), validate(FeedbackSchema), async (req, res) => {
  const booking = await loadForUser(req);
  if (booking.status !== 'completed') throw badRequest('You can rate the visit once it is completed');
  if (await db.one('SELECT 1 FROM visit_feedback WHERE booking_id = $1', [booking.id])) throw badRequest('This visit has already been rated');
  const b = req.body;
  const row = await db.one(
    `INSERT INTO visit_feedback (booking_id, patient_id, professional_id, author_id, rating, recommend, comment)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING rating, recommend, comment, created_at`,
    [booking.id, booking.patient_id, booking.professional_id, req.user.id, b.rating, b.recommend ?? null, b.comment || null],
  );
  if (b.rating <= 2) {
    await notify(await adminIds(), {
      kind: 'feedback',
      title: `Low rating for ${booking.reference} (${b.rating}★)`,
      body: b.comment ? b.comment.slice(0, 160) : `${booking.service_name} with ${booking.professional_name ?? 'the professional'}. Please follow up.`,
      link: `/bookings/${booking.id}`,
    });
  }
  res.status(201).json({ feedback: row });
});

router.post('/:id/cancel', validate(z.object({ reason: z.string().trim().max(240).optional() })), async (req, res) => {
  const booking = await loadForUser(req);
  if (req.user.role === 'professional') throw forbidden('Use “decline” to hand a visit back');
  if (!['requested', 'assigned', 'en_route'].includes(booking.status)) throw badRequest('This visit can no longer be cancelled');
  await db.query(`UPDATE bookings SET status = 'cancelled', cancel_reason = $1 WHERE id = $2`, [req.body.reason ?? null, booking.id]);
  if (booking.professional_id) {
    await notify([booking.professional_id], {
      kind: 'booking',
      title: 'Visit cancelled',
      body: `${booking.service_name} for ${booking.patient_name} (${booking.reference}) was cancelled.`,
      link: `/pro/visits/${booking.id}`,
    });
  }
  await broadcast(booking, 'Visit cancelled', `${booking.service_name} (${booking.reference}) has been cancelled.`);
  res.json({ booking: await bookingDetail(booking.id) });
});

router.post('/:id/decline', requireRole('professional'), async (req, res) => {
  const booking = await loadForUser(req);
  assertAssignedPro(req, booking);
  if (booking.status !== 'assigned') throw badRequest('Only upcoming visits can be declined');
  const result = await reassignBooking(booking.id, { excludeIds: [req.user.id] });
  res.json({ reassigned: Boolean(result) });
});

router.post('/:id/reassign', requireRole('admin'), validate(z.object({ professionalId: z.uuid().optional() })), async (req, res) => {
  const result = await reassignBooking(req.params.id, { professionalId: req.body.professionalId ?? null });
  res.json({ booking: await bookingDetail(req.params.id), assigned: Boolean(result) });
});

router.post('/:id/start-travel', requireRole('professional'), async (req, res) => {
  const booking = await loadForUser(req);
  assertAssignedPro(req, booking);
  if (booking.mode !== 'home') throw badRequest('Video consultations have no travel step');
  if (booking.status !== 'assigned') throw badRequest('Visit is not in an assignable state');
  await db.query(`UPDATE bookings SET status = 'en_route' WHERE id = $1`, [booking.id]);
  await broadcast(booking, `${booking.professional_name} is on the way`, 'Track their live location in the app.');
  res.json({ booking: await bookingDetail(booking.id) });
});

const CheckInSchema = z.object({
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

router.post('/:id/check-in', requireRole('professional'), validate(CheckInSchema), async (req, res) => {
  const booking = await loadForUser(req);
  assertAssignedPro(req, booking);
  if (!['assigned', 'en_route'].includes(booking.status)) throw badRequest('This visit has already started or ended');
  if (booking.mode === 'home' && (req.body.lat === undefined || req.body.lng === undefined)) {
    throw badRequest('Location is required to check in to a home visit. Please allow location access.');
  }
  const distanceKm = haversineKm(req.body.lat, req.body.lng, booking.lat, booking.lng);
  await db.query(
    `INSERT INTO attendance (booking_id, professional_id, patient_id, check_in_at, check_in_lat, check_in_lng, check_in_distance_m)
     VALUES ($1,$2,$3, now(), $4,$5,$6)`,
    [booking.id, req.user.id, booking.patient_id, req.body.lat ?? null, req.body.lng ?? null, distanceKm === null ? null : Math.round(distanceKm * 1000)],
  );
  await db.query(`UPDATE bookings SET status = 'in_progress', started_at = now() WHERE id = $1`, [booking.id]);
  if (req.body.lat !== undefined) {
    await db.query('UPDATE users SET lat = $1, lng = $2 WHERE id = $3', [req.body.lat, req.body.lng, req.user.id]);
  }
  await broadcast(
    booking,
    booking.mode === 'video' ? 'Video consultation started' : `${booking.professional_name} has arrived`,
    booking.mode === 'video' ? `${booking.service_name} is now in progress.` : `Checked in at ${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}.`,
  );
  res.json({ booking: await bookingDetail(booking.id), distanceMetres: distanceKm === null ? null : Math.round(distanceKm * 1000) });
});

const PrescriptionItem = z.object({
  name: z.string().trim().min(2).max(80),
  dosage: z.string().trim().min(1).max(80),
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')).min(1).max(6),
  durationDays: z.number().int().min(1).max(365).optional(),
  instructions: z.string().trim().max(160).optional(),
});

const CompleteSchema = z.object({
  diagnosis: z.string().trim().min(3, 'Add a short diagnosis or assessment').max(1000),
  treatment: z.string().trim().min(3, 'Describe the treatment given').max(2000),
  advice: z.string().trim().max(2000).optional(),
  prescription: z.array(PrescriptionItem).max(15).default([]),
  addToMedications: z.boolean().default(true),
  followUpInDays: z.number().int().min(1).max(90).optional(),
  vitals: VitalsSchema.optional(),
  paymentCollected: z.boolean().default(false),
  paymentMethod: z.enum(OFFLINE_METHODS).default('cash'),
});

router.post('/:id/complete', requireRole('professional'), validate(CompleteSchema), async (req, res) => {
  const booking = await loadForUser(req);
  assertAssignedPro(req, booking);
  if (booking.status !== 'in_progress') throw badRequest('Check in before completing the visit');
  const b = req.body;
  const followUpAt = b.followUpInDays ? new Date(Date.now() + b.followUpInDays * 86_400_000) : null;
  if (followUpAt) followUpAt.setUTCHours(5, 30, 0, 0); // 11:00 IST

  await db.query(
    `INSERT INTO visit_reports (booking_id, patient_id, professional_id, diagnosis, treatment, prescription, advice, follow_up_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [booking.id, booking.patient_id, req.user.id, b.diagnosis, b.treatment, JSON.stringify(b.prescription), b.advice ?? null, followUpAt?.toISOString() ?? null],
  );
  await db.query(`UPDATE attendance SET check_out_at = now() WHERE booking_id = $1`, [booking.id]);
  if (b.paymentCollected && booking.payment_status === 'due' && !booking.covered_by_plan && booking.price > 0) {
    await recordOfflinePayment({ kind: 'booking', refId: booking.id, method: b.paymentMethod, user: req.user });
  }
  await db.query(
    `UPDATE bookings SET status = 'completed', completed_at = now(),
       payment_status = CASE WHEN $2 OR covered_by_plan OR price = 0 THEN 'paid' ELSE payment_status END
     WHERE id = $1`,
    [booking.id, b.paymentCollected],
  );
  await db.query(`INSERT INTO interactions (patient_id, actor_id, kind, duration_minutes) VALUES ($1,$2,$3,$4)`, [
    booking.patient_id,
    req.user.id,
    booking.mode === 'video' ? 'video_call' : booking.category === 'senior_living' ? 'companion_visit' : 'visit',
    booking.duration_minutes,
  ]);

  if (b.vitals) await recordVitals(booking.patient_id, b.vitals, { source: 'visit', recordedBy: req.user.id });

  if (b.addToMedications && b.prescription.length) {
    for (const item of b.prescription) {
      await db.query(
        `INSERT INTO medications (patient_id, name, dosage, instructions, times, start_date, end_date, created_by)
         VALUES ($1,$2,$3,$4,$5, CURRENT_DATE, CASE WHEN $6::int IS NULL THEN NULL ELSE CURRENT_DATE + $6::int END, $7)`,
        [booking.patient_id, item.name, item.dosage, item.instructions ?? null, item.times, item.durationDays ?? null, req.user.id],
      );
    }
  }

  let followUp = null;
  if (followUpAt) {
    const created = await createBooking({
      patientId: booking.patient_id,
      createdBy: req.user.id,
      serviceCode: booking.service_code,
      mode: booking.mode,
      scheduledAt: followUpAt.toISOString(),
      address: booking.address,
      lat: booking.lat ?? undefined,
      lng: booking.lng ?? undefined,
      symptoms: `Follow-up for ${booking.reference}: ${b.diagnosis}`,
      urgency: 'routine',
      parentBookingId: booking.id,
      isFollowUp: true,
      preferredProfessionalId: req.user.id,
    });
    followUp = created.booking;
  }

  await broadcast(
    booking,
    `Visit completed — ${booking.service_name}`,
    `${booking.professional_name}: ${b.diagnosis.slice(0, 120)}${followUp ? ` · Follow-up booked for ${followUpAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}`,
  );
  const watchers = await patientWatchers(booking.patient_id);
  await notify([booking.patient_id, ...watchers.map((w) => w.id)], {
    kind: 'feedback',
    title: 'How was the visit?',
    body: `Rate ${booking.professional_name}'s visit in a few seconds. It helps us improve care.`,
    link: `/bookings/${booking.id}#feedback`,
  });
  res.json({ booking: await bookingDetail(booking.id), followUp });
});

router.post('/:id/payment', requireRole('admin', 'professional'), validate(OfflinePaymentSchema), async (req, res) => {
  const booking = await loadForUser(req);
  if (req.user.role === 'professional') assertAssignedPro(req, booking);
  if (booking.status === 'cancelled') throw badRequest('Booking was cancelled');
  await recordOfflinePayment({ kind: 'booking', refId: booking.id, method: req.body.method, note: req.body.note, user: req.user });
  res.json({ booking: await bookingDetail(booking.id) });
});

/** Location updates from the mobile caregiver app (the web app sends them over Socket.IO). */
router.post(
  '/:id/location',
  requireRole('professional'),
  validate(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })),
  async (req, res) => {
    const booking = await loadForUser(req);
    assertAssignedPro(req, booking);
    if (!['en_route', 'in_progress'].includes(booking.status)) throw badRequest('Location sharing is only for visits in progress');
    await db.query('UPDATE users SET lat = $1, lng = $2 WHERE id = $3', [req.body.lat, req.body.lng, req.user.id]);
    await db.query('UPDATE professional_profiles SET location_updated_at = now() WHERE user_id = $1', [req.user.id]);
    emitToBooking(booking.id, 'location', { bookingId: booking.id, lat: req.body.lat, lng: req.body.lng, at: new Date().toISOString() });
    res.json({ ok: true });
  },
);

/** Logged when a video consultation connects — feeds loneliness detection and family timelines. */
router.post('/:id/call-connected', async (req, res) => {
  const booking = await loadForUser(req);
  if (booking.mode !== 'video') throw badRequest('Not a video consultation');
  const already = await db.one(
    `SELECT 1 FROM interactions WHERE patient_id = $1 AND kind = 'video_call' AND created_at > now() - interval '30 minutes' AND actor_id = $2`,
    [booking.patient_id, req.user.id],
  );
  if (!already) {
    await db.query(`INSERT INTO interactions (patient_id, actor_id, kind) VALUES ($1,$2,'video_call')`, [booking.patient_id, req.user.id]);
  }
  res.json({ ok: true });
});

export default router;
