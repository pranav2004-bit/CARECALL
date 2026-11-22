import { db } from '../db/index.js';

/**
 * Pilot results: the numbers to show at the end of the pilot batch, for any date range.
 * Every figure is computed from what actually happened on the platform.
 */
export async function pilotReport({ from, to }) {
  const p = [from, to];
  const one = (sql) => db.one(sql, p);

  const people = await one(`
    SELECT
      (SELECT count(*) FROM users WHERE role = 'patient' AND deleted_at IS NULL)::int AS patients,
      (SELECT count(*) FROM users WHERE role = 'family' AND deleted_at IS NULL)::int AS families,
      (SELECT count(*) FROM users u JOIN professional_profiles pp ON pp.user_id = u.id WHERE pp.verified AND u.deleted_at IS NULL)::int AS verified_professionals,
      (SELECT count(*) FROM users WHERE role IN ('patient','family') AND created_at >= $1 AND created_at < $2)::int AS new_signups,
      (SELECT count(*) FROM users WHERE role IN ('patient','family') AND last_active_at >= $1 AND last_active_at < $2)::int AS active_users`);

  const visits = await one(`
    SELECT count(*)::int AS requested,
      count(*) FILTER (WHERE status = 'completed')::int AS completed,
      count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
      count(*) FILTER (WHERE mode = 'video')::int AS video,
      count(*) FILTER (WHERE urgency IN ('urgent','emergency'))::int AS urgent,
      round(avg(extract(epoch FROM assigned_at - created_at) / 60) FILTER (WHERE assigned_at IS NOT NULL))::int AS avg_minutes_to_assign
    FROM bookings WHERE created_at >= $1 AND created_at < $2`);

  const punctuality = await one(`
    SELECT count(*)::int AS visits,
      round(100.0 * count(*) FILTER (WHERE a.check_in_at <= b.scheduled_at + interval '15 minutes') / NULLIF(count(*), 0))::int AS on_time_pct
    FROM attendance a JOIN bookings b ON b.id = a.booking_id WHERE a.check_in_at >= $1 AND a.check_in_at < $2`);

  const alerts = await one(`
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE type = 'sos')::int AS sos,
      count(*) FILTER (WHERE type = 'fall')::int AS falls,
      count(*) FILTER (WHERE severity = 'critical')::int AS critical,
      count(*) FILTER (WHERE status = 'resolved')::int AS resolved,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM acknowledged_at - created_at) / 60) FILTER (WHERE acknowledged_at IS NOT NULL)::numeric, 1)::float AS median_minutes_to_acknowledge,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM resolved_at - created_at) / 60) FILTER (WHERE resolved_at IS NOT NULL)::numeric, 1)::float AS median_minutes_to_resolve
    FROM alerts WHERE created_at >= $1 AND created_at < $2`);

  const medicines = await one(`
    SELECT count(*) FILTER (WHERE status = 'taken')::int AS taken,
      count(*) FILTER (WHERE status = 'missed')::int AS missed,
      count(*) FILTER (WHERE status = 'skipped')::int AS skipped,
      round(100.0 * count(*) FILTER (WHERE status = 'taken') / NULLIF(count(*) FILTER (WHERE status IN ('taken','missed','skipped')), 0))::int AS adherence_pct
    FROM medication_doses WHERE scheduled_for >= $1 AND scheduled_for < $2`);

  const feedback = await one(`
    SELECT count(*)::int AS responses,
      round(avg(rating)::numeric, 2)::float AS average_rating,
      count(recommend)::int AS recommend_responses,
      round(100.0 * (count(*) FILTER (WHERE recommend >= 9) - count(*) FILTER (WHERE recommend <= 6)) / NULLIF(count(recommend), 0))::int AS nps
    FROM visit_feedback WHERE created_at >= $1 AND created_at < $2`);
  const completedForRate = visits.completed || 0;
  feedback.response_rate_pct = completedForRate ? Math.round((100 * feedback.responses) / completedForRate) : null;

  const money = await one(`
    SELECT coalesce(sum(amount_paise) FILTER (WHERE status = 'paid'), 0)::bigint AS collected_paise,
      coalesce(sum(amount_paise) FILTER (WHERE status = 'paid' AND provider = 'offline'), 0)::bigint AS offline_paise,
      coalesce(sum(amount_paise) FILTER (WHERE status = 'paid' AND provider = 'razorpay'), 0)::bigint AS online_paise,
      count(*) FILTER (WHERE status = 'paid')::int AS payments
    FROM payments WHERE coalesce(paid_at, created_at) >= $1 AND coalesce(paid_at, created_at) < $2`);

  const engagement = await one(`
    SELECT (SELECT count(*) FROM voice_checkins WHERE created_at >= $1 AND created_at < $2)::int AS voice_checkins,
      (SELECT count(*) FROM triage_sessions WHERE created_at >= $1 AND created_at < $2)::int AS assistant_conversations,
      (SELECT count(*) FROM vitals WHERE recorded_at >= $1 AND recorded_at < $2)::int AS vital_readings,
      (SELECT count(*) FROM orders WHERE created_at >= $1 AND created_at < $2)::int AS store_orders,
      (SELECT count(DISTINCT user_id) FROM push_subscriptions)::int AS people_with_phone_alerts`);

  const services = await db.many(
    `SELECT s.name, s.category, count(*)::int AS visits, count(*) FILTER (WHERE b.status = 'completed')::int AS completed
     FROM bookings b JOIN services s ON s.id = b.service_id WHERE b.created_at >= $1 AND b.created_at < $2
     GROUP BY s.name, s.category ORDER BY visits DESC LIMIT 12`,
    p,
  );

  const comments = await db.many(
    `SELECT f.rating, f.recommend, f.comment, f.created_at, s.name AS service_name
     FROM visit_feedback f JOIN bookings b ON b.id = f.booking_id JOIN services s ON s.id = b.service_id
     WHERE f.comment IS NOT NULL AND f.created_at >= $1 AND f.created_at < $2 ORDER BY f.created_at DESC LIMIT 20`,
    p,
  );

  return {
    range: { from, to },
    people,
    visits: { ...visits, completion_pct: visits.requested ? Math.round((100 * visits.completed) / visits.requested) : null, on_time_pct: punctuality.on_time_pct },
    alerts,
    medicines,
    feedback,
    money: { ...money, collected: Number(money.collected_paise) / 100, offline: Number(money.offline_paise) / 100, online: Number(money.online_paise) / 100 },
    engagement,
    services,
    comments,
  };
}

/** Flat metric / value rows for the summary CSV. */
export function summaryRows(r) {
  const v = (x) => (x === null || x === undefined ? '' : x);
  return [
    ['Period from', r.range.from],
    ['Period to', r.range.to],
    ['Patients (total)', r.people.patients],
    ['Family members (total)', r.people.families],
    ['Verified professionals', r.people.verified_professionals],
    ['New sign-ups in period', r.people.new_signups],
    ['Active users in period', r.people.active_users],
    ['Visits requested', r.visits.requested],
    ['Visits completed', r.visits.completed],
    ['Visits cancelled', r.visits.cancelled],
    ['Completion rate %', v(r.visits.completion_pct)],
    ['Video consultations', r.visits.video],
    ['Urgent / emergency visits', r.visits.urgent],
    ['Average minutes to assign a professional', v(r.visits.avg_minutes_to_assign)],
    ['On-time arrival % (within 15 min)', v(r.visits.on_time_pct)],
    ['Alerts raised', r.alerts.total],
    ['SOS alerts', r.alerts.sos],
    ['Fall alerts', r.alerts.falls],
    ['Critical alerts', r.alerts.critical],
    ['Alerts resolved', r.alerts.resolved],
    ['Median minutes to acknowledge an alert', v(r.alerts.median_minutes_to_acknowledge)],
    ['Median minutes to resolve an alert', v(r.alerts.median_minutes_to_resolve)],
    ['Medicine doses taken', r.medicines.taken],
    ['Medicine doses missed', r.medicines.missed],
    ['Medicine adherence %', v(r.medicines.adherence_pct)],
    ['Feedback responses', r.feedback.responses],
    ['Feedback response rate %', v(r.feedback.response_rate_pct)],
    ['Average rating (1-5)', v(r.feedback.average_rating)],
    ['Net Promoter Score (-100 to 100)', v(r.feedback.nps)],
    ['Payments collected (INR)', r.money.collected],
    ['Collected in person (INR)', r.money.offline],
    ['Collected online (INR)', r.money.online],
    ['Voice check-ins', r.engagement.voice_checkins],
    ['Health assistant conversations', r.engagement.assistant_conversations],
    ['Vital-sign readings', r.engagement.vital_readings],
    ['Store orders', r.engagement.store_orders],
    ['People with phone alerts on', r.engagement.people_with_phone_alerts],
  ];
}

export async function visitRows({ from, to }) {
  const rows = await db.many(
    `SELECT b.reference, b.created_at, b.scheduled_at, b.assigned_at, a.check_in_at, b.completed_at, b.status, b.mode, b.urgency,
            s.name AS service, s.category, u.city, pp.kind AS professional_kind, b.price, b.covered_by_plan, b.payment_status,
            f.rating, f.recommend
     FROM bookings b JOIN services s ON s.id = b.service_id JOIN users u ON u.id = b.patient_id
     LEFT JOIN attendance a ON a.booking_id = b.id LEFT JOIN professional_profiles pp ON pp.user_id = b.professional_id
     LEFT JOIN visit_feedback f ON f.booking_id = b.id
     WHERE b.created_at >= $1 AND b.created_at < $2 ORDER BY b.created_at`,
    [from, to],
  );
  // No names or contact details: the visit list is safe to share outside the team.
  const header = ['reference', 'created_at', 'scheduled_at', 'assigned_at', 'check_in_at', 'completed_at', 'status', 'mode', 'urgency', 'service', 'category', 'city', 'professional_kind', 'price', 'covered_by_plan', 'payment_status', 'rating', 'recommend'];
  return [header, ...rows.map((r) => header.map((h) => (r[h] instanceof Date ? r[h].toISOString() : r[h])))];
}

const cell = (x) => {
  if (x === null || x === undefined) return '';
  const s = x instanceof Date ? x.toISOString() : String(x);
  // Quote when needed, and neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const toCsv = (rows) => `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
