import { db } from '../db/index.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { patientWatchers } from './access.js';
import { findBestProfessional } from './matching.js';
import { adminIds, notify } from './notify.js';
import { emitToBooking, emitToUser } from './realtime.js';
import { makeReference } from './util.js';

export const ACTIVE_STATUSES = ['requested', 'assigned', 'en_route', 'in_progress'];

const fmtWhen = (d) =>
  new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Active subscription for a patient, with its plan. */
export async function activePlan(patientId) {
  return db.one(
    `SELECT s.id AS subscription_id, s.renews_at, s.payment_status, s.sponsor_org_id,
            (SELECT name FROM organisations WHERE id = s.sponsor_org_id) AS sponsor_name, p.*
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.patient_id = $1 AND s.status = 'active' ORDER BY s.started_at DESC LIMIT 1`,
    [patientId],
  );
}

/**
 * Pricing rule: standard slot = lower end of the published range, priority (urgent /
 * emergency, within ~3 hours) = upper end. Visits included in the patient's plan are free
 * until the month's allowance for that category is used up.
 */
export async function priceBooking({ service, patientId, urgency, mode = 'home' }) {
  const priority = mode === 'home' && (urgency === 'urgent' || urgency === 'emergency');
  const listPrice = priority && service.price_max ? service.price_max : service.price_min;
  const plan = await activePlan(patientId);
  const allowance = plan?.allowances?.[service.category] ?? 0;
  if (allowance > 0) {
    const used = await db.one(
      `SELECT count(*)::int AS n FROM bookings b JOIN services s ON s.id = b.service_id
       WHERE b.patient_id = $1 AND s.category = $2 AND b.covered_by_plan AND b.status <> 'cancelled'
         AND date_trunc('month', b.scheduled_at) = date_trunc('month', now())`,
      [patientId, service.category],
    );
    if (used.n < allowance) return { price: 0, coveredByPlan: true, planName: plan.name, listPrice };
  }
  return { price: listPrice, coveredByPlan: false, listPrice };
}

async function assign(booking, service, excludeIds = []) {
  const pro = await findBestProfessional({
    kind: service.professional_kind,
    specialization: booking.specialization || service.preferred_specialization,
    lat: booking.lat,
    lng: booking.lng,
    scheduledAt: booking.scheduled_at,
    durationMinutes: service.duration_minutes,
    excludeIds,
  });
  if (!pro) return null;
  const updated = await db.one(
    `UPDATE bookings SET professional_id = $1, status = 'assigned', assigned_at = now(), distance_km = $2
     WHERE id = $3 AND status IN ('requested','assigned') RETURNING *`,
    [pro.id, pro.distanceKm, booking.id],
  );
  return updated ? { booking: updated, professional: pro } : null;
}

async function announceAssignment(booking, service, professional, patientName) {
  const when = fmtWhen(booking.scheduled_at);
  await notify([professional.id], {
    kind: 'booking',
    title: `New ${booking.urgency === 'routine' || booking.urgency === 'soon' ? '' : `${booking.urgency} `}visit: ${service.name}`,
    body: `${patientName} · ${when}${booking.mode === 'video' ? ' · Video consultation' : professional.distanceKm != null ? ` · ${professional.distanceKm} km away` : booking.is_follow_up ? ' · Follow-up' : ''}`,
    link: `/pro/visits/${booking.id}`,
  });
  const watchers = await patientWatchers(booking.patient_id);
  await notify([booking.patient_id, ...watchers.map((w) => w.id)], {
    kind: 'booking',
    title: `${professional.name} will attend`,
    body: `${service.name} on ${when}${booking.mode === 'video' ? ' (video)' : ''}. Ref ${booking.reference}.`,
    link: `/bookings/${booking.id}`,
  });
}

/** Creates a booking, prices it, and immediately tries to assign the nearest professional. */
export async function createBooking({
  patientId,
  createdBy,
  serviceCode,
  mode = 'home',
  scheduledAt,
  address,
  lat,
  lng,
  symptoms,
  specialization,
  urgency = 'routine',
  triageId = null,
  parentBookingId = null,
  isFollowUp = false,
  preferredProfessionalId = null,
}) {
  const service = await db.one('SELECT * FROM services WHERE code = $1', [serviceCode]);
  if (!service) throw notFound('Unknown service');
  if (mode === 'video' && !service.video_available) throw badRequest(`${service.name} is not available as a video consultation`);
  const patient = await db.one('SELECT id, name, address, lat, lng FROM users WHERE id = $1', [patientId]);
  const when = scheduledAt ? new Date(scheduledAt) : new Date(Date.now() + 60 * 60 * 1000);
  if (Number.isNaN(when.getTime())) throw badRequest('Invalid date');
  if (when.getTime() < Date.now() - 5 * 60 * 1000) throw badRequest('Please choose a time in the future');

  const finalAddress = address || patient.address;
  if (!finalAddress) throw badRequest('Please add the visit address');
  const finalLat = lat ?? patient.lat;
  const finalLng = lng ?? patient.lng;
  const pricing = await priceBooking({ service, patientId, urgency, mode });

  let booking = await db.one(
    `INSERT INTO bookings (reference, patient_id, created_by, service_id, mode, status, urgency, scheduled_at,
       address, lat, lng, symptoms, specialization, triage_id, price, covered_by_plan, is_follow_up, parent_booking_id)
     VALUES ($1,$2,$3,$4,$5,'requested',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
    [
      makeReference('CC'),
      patientId,
      createdBy,
      service.id,
      mode,
      urgency,
      when.toISOString(),
      finalAddress,
      finalLat,
      finalLng,
      symptoms || null,
      specialization || null,
      triageId,
      pricing.price,
      pricing.coveredByPlan,
      isFollowUp,
      parentBookingId,
    ],
  );

  let assignedPro = null;
  if (preferredProfessionalId) {
    // Follow-ups go back to the same professional when they are still free.
    const pro = await db.one(
      `SELECT u.id, u.name, pp.available FROM users u JOIN professional_profiles pp ON pp.user_id = u.id WHERE u.id = $1`,
      [preferredProfessionalId],
    );
    if (pro?.available) {
      booking = await db.one(
        `UPDATE bookings SET professional_id = $1, status = 'assigned', assigned_at = now() WHERE id = $2 RETURNING *`,
        [pro.id, booking.id],
      );
      assignedPro = { ...pro, distanceKm: null };
    }
  }
  if (!assignedPro) {
    const result = await assign(booking, service);
    if (result) {
      booking = result.booking;
      assignedPro = result.professional;
    }
  }

  if (assignedPro) {
    await announceAssignment(booking, service, assignedPro, patient.name);
  } else {
    await notify(await adminIds(), {
      kind: 'booking',
      title: 'Booking needs manual assignment',
      body: `No ${service.professional_kind.replace('_', ' ')} available near ${patient.name} for ${service.name}.`,
      link: `/admin/bookings?focus=${booking.id}`,
    });
    const watchers = await patientWatchers(patientId);
    await notify([patientId, ...watchers.map((w) => w.id)], {
      kind: 'booking',
      title: 'Request received',
      body: `We are finding the right ${service.professional_kind.replace('_', ' ')} for ${service.name}. You will be notified once assigned.`,
      link: `/bookings/${booking.id}`,
    });
  }
  return { booking, service, pricing, professional: assignedPro };
}

/** Professional declined or admin asked for a re-match: try the next nearest. */
export async function reassignBooking(bookingId, { excludeIds = [], professionalId = null } = {}) {
  const booking = await db.one('SELECT * FROM bookings WHERE id = $1', [bookingId]);
  if (!booking) throw notFound('Booking not found');
  if (!['requested', 'assigned'].includes(booking.status)) throw badRequest('Only pending bookings can be reassigned');
  const service = await db.one('SELECT * FROM services WHERE id = $1', [booking.service_id]);
  const patient = await db.one('SELECT name FROM users WHERE id = $1', [booking.patient_id]);
  const previous = booking.professional_id;

  let result = null;
  if (professionalId) {
    const pro = await db.one(
      `SELECT u.id, u.name, u.lat, u.lng FROM users u JOIN professional_profiles pp ON pp.user_id = u.id
       WHERE u.id = $1 AND pp.kind = $2`,
      [professionalId, service.professional_kind],
    );
    if (!pro) throw badRequest(`Choose a ${service.professional_kind.replace('_', ' ')} for this service`);
    const updated = await db.one(
      `UPDATE bookings SET professional_id = $1, status = 'assigned', assigned_at = now(), distance_km = NULL WHERE id = $2 RETURNING *`,
      [pro.id, booking.id],
    );
    result = { booking: updated, professional: { ...pro, distanceKm: null } };
  } else {
    result = await assign(booking, service, [...excludeIds, previous].filter(Boolean));
  }

  if (previous && previous !== result?.professional.id) {
    emitToUser(previous, 'booking:update', { id: booking.id });
  }
  if (!result) {
    await db.query(`UPDATE bookings SET professional_id = NULL, status = 'requested', assigned_at = NULL WHERE id = $1`, [booking.id]);
    await notify(await adminIds(), {
      kind: 'booking',
      title: 'Booking needs manual assignment',
      body: `${service.name} for ${patient.name} (${booking.reference}) has no available professional.`,
      link: `/admin/bookings?focus=${booking.id}`,
    });
    return null;
  }
  await announceAssignment(result.booking, service, result.professional, patient.name);
  emitToBooking(booking.id, 'booking:update', { id: booking.id });
  return result;
}

export async function bookingDetail(id) {
  const booking = await db.one(
    `SELECT b.*, s.code AS service_code, s.name AS service_name, s.category, s.professional_kind, s.duration_minutes,
            p.name AS patient_name, p.phone AS patient_phone,
            pro.name AS professional_name, pro.phone AS professional_phone, pro.lat AS professional_lat, pro.lng AS professional_lng,
            pp.kind AS professional_kind_actual, pp.specialization AS professional_specialization, pp.qualification AS professional_qualification,
            pp.experience_years AS professional_experience, pp.location_updated_at AS professional_location_at
     FROM bookings b
     JOIN services s ON s.id = b.service_id
     JOIN users p ON p.id = b.patient_id
     LEFT JOIN users pro ON pro.id = b.professional_id
     LEFT JOIN professional_profiles pp ON pp.user_id = b.professional_id
     WHERE b.id = $1`,
    [id],
  );
  if (!booking) return null;
  const report = await db.one('SELECT * FROM visit_reports WHERE booking_id = $1', [id]);
  const attendance = await db.one('SELECT * FROM attendance WHERE booking_id = $1', [id]);
  const followUp = await db.one(
    `SELECT id, reference, scheduled_at, status FROM bookings WHERE parent_booking_id = $1 ORDER BY created_at LIMIT 1`,
    [id],
  );
  const triage = booking.triage_id ? await db.one('SELECT id, urgency, result, engine FROM triage_sessions WHERE id = $1', [booking.triage_id]) : null;
  return { ...booking, report, attendance, followUp, triage };
}

/** Booking list rows share one SELECT so every role sees consistent fields. */
export const BOOKING_LIST_SQL = `
  SELECT b.id, b.reference, b.status, b.mode, b.urgency, b.scheduled_at, b.created_at, b.address, b.lat, b.lng,
         b.price, b.covered_by_plan, b.payment_status, b.distance_km, b.is_follow_up, b.symptoms,
         s.code AS service_code, s.name AS service_name, s.category, s.professional_kind AS service_kind,
         b.patient_id, p.name AS patient_name, p.city AS patient_city,
         b.professional_id, pro.name AS professional_name, pp.kind AS professional_kind
  FROM bookings b
  JOIN services s ON s.id = b.service_id
  JOIN users p ON p.id = b.patient_id
  LEFT JOIN users pro ON pro.id = b.professional_id
  LEFT JOIN professional_profiles pp ON pp.user_id = b.professional_id`;
