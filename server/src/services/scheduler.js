import { config } from '../config.js';
import { db } from '../db/index.js';
import { patientWatchers } from './access.js';
import { raiseAlert } from './alerts.js';
import { notify } from './notify.js';
import { lonelinessAssessment } from './risk.js';
import { zonedDateString, zonedDateTime } from './util.js';

/**
 * Creates today's dose rows for every active medication (idempotent thanks to the
 * UNIQUE (medication_id, scheduled_for) constraint). Only slots still inside the grace period
 * are created — a medicine added at 3 pm must not produce an already-"missed" 8 am dose — but
 * a server that was asleep (free hosting) still catches up on doses due in the last hour.
 */
export async function materialiseDoses(now = new Date(), { patientId = null } = {}) {
  const today = zonedDateString(now, config.timezone);
  const meds = await db.many(
    `SELECT id, patient_id, times FROM medications
     WHERE active AND start_date <= $1::date AND (end_date IS NULL OR end_date >= $1::date)
       AND ($2::uuid IS NULL OR patient_id = $2)`,
    [today, patientId],
  );
  const earliest = now.getTime() - config.missedDoseGraceMinutes * 60 * 1000;
  for (const med of meds) {
    for (const time of med.times) {
      const at = zonedDateTime(today, time, config.timezone);
      if (at.getTime() < earliest) continue;
      await db.query(
        `INSERT INTO medication_doses (medication_id, patient_id, scheduled_for) VALUES ($1,$2,$3)
         ON CONFLICT (medication_id, scheduled_for) DO NOTHING`,
        [med.id, med.patient_id, at.toISOString()],
      );
    }
  }
}

/**
 * Sends a reminder for each dose that has just come due (once), and marks doses still
 * untaken after the grace period as missed — notifying family and the care manager.
 */
export async function processReminders(now = new Date()) {
  const due = await db.many(
    `SELECT d.id, d.patient_id, d.scheduled_for, m.name, m.dosage, m.instructions,
            coalesce(p.reminder_channels, '{app}') AS channels
     FROM medication_doses d
     JOIN medications m ON m.id = d.medication_id
     LEFT JOIN patient_profiles p ON p.user_id = d.patient_id
     WHERE d.status = 'pending' AND d.scheduled_for <= $1
       AND d.scheduled_for > $1::timestamptz - make_interval(mins => $2)
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.kind = 'medicine_reminder' AND n.link = '/medicines#' || d.id)`,
    [now.toISOString(), config.missedDoseGraceMinutes],
  );
  for (const dose of due) {
    // Late reminders (after downtime) say when the dose was due.
    const late = now.getTime() - new Date(dose.scheduled_for).getTime() > 10 * 60 * 1000;
    const dueAt = new Date(dose.scheduled_for).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: config.timezone });
    await notify(
      [dose.patient_id],
      {
        kind: 'medicine_reminder',
        title: late ? `${dose.name} was due at ${dueAt}` : `Time for ${dose.name}`,
        body: `${dose.dosage}${dose.instructions ? ` · ${dose.instructions}` : ''}. Tap “Taken” once you have had it.`,
        link: `/medicines#${dose.id}`,
      },
      { sms: dose.channels.includes('sms'), whatsapp: dose.channels.includes('whatsapp'), voice: dose.channels.includes('voice') },
    );
  }

  const missed = await db.many(
    `UPDATE medication_doses d SET status = 'missed'
     FROM medications m
     WHERE d.medication_id = m.id AND d.status = 'pending'
       AND d.scheduled_for < $1::timestamptz - make_interval(mins => $2)
     RETURNING d.id, d.patient_id, d.scheduled_for, m.name`,
    [now.toISOString(), config.missedDoseGraceMinutes],
  );
  // One alert per patient per run keeps families from being flooded.
  const byPatient = Map.groupBy(missed, (d) => d.patient_id);
  for (const [patientId, doses] of byPatient) {
    // Only alert for doses missed recently — avoids a burst after server downtime.
    const recent = doses.filter((d) => new Date(d.scheduled_for) > new Date(now.getTime() - 6 * 3600_000));
    if (!recent.length) continue;
    await raiseAlert(patientId, {
      type: 'missed_medication',
      severity: 'warning',
      title: 'Missed medicine',
      message: `${recent.map((d) => d.name).join(', ')} not marked as taken.`,
      data: { doseIds: recent.map((d) => d.id) },
    });
  }
  return { reminded: due.length, missed: missed.length };
}

const VISIT_REMINDER_MINUTES = 120;

/**
 * Reminds patients (on their chosen channels) and family (in-app) about doctor appointments,
 * diagnostic tests and other visits about two hours before they start — once per booking.
 */
export async function processAppointmentReminders(now = new Date()) {
  const due = await db.many(
    `SELECT b.id, b.patient_id, b.scheduled_at, b.mode, s.name AS service_name, s.category, pro.name AS professional_name,
            coalesce(p.reminder_channels, '{app}') AS channels
     FROM bookings b JOIN services s ON s.id = b.service_id
     LEFT JOIN users pro ON pro.id = b.professional_id
     LEFT JOIN patient_profiles p ON p.user_id = b.patient_id
     WHERE b.status = 'assigned' AND b.scheduled_at > $1::timestamptz
       AND b.scheduled_at <= $1::timestamptz + make_interval(mins => $2)
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.kind = 'appointment_reminder' AND n.link = '/bookings/' || b.id)`,
    [now.toISOString(), VISIT_REMINDER_MINUTES],
  );
  for (const b of due) {
    const time = new Date(b.scheduled_at).toLocaleTimeString('en-IN', { timeZone: config.timezone, hour: 'numeric', minute: '2-digit' });
    const what = b.category === 'diagnostics' ? 'Test' : b.mode === 'video' ? 'Video consultation' : 'Visit';
    const prep = b.category === 'diagnostics' ? ' If a fasting test was advised, avoid food until the sample is taken.' : b.mode === 'video' ? ' Keep your phone charged and find a quiet, well-lit spot.' : ' Keep recent reports and your medicine list handy.';
    const payload = {
      kind: 'appointment_reminder',
      title: `${what} at ${time}: ${b.service_name}`,
      body: `${b.professional_name ? `With ${b.professional_name}.` : ''}${prep}`.trim(),
      link: `/bookings/${b.id}`,
    };
    await notify([b.patient_id], payload, { sms: b.channels.includes('sms'), whatsapp: b.channels.includes('whatsapp'), voice: b.channels.includes('voice') });
    const watchers = await patientWatchers(b.patient_id);
    await notify(watchers.map((w) => w.id), payload);
  }
  return due.length;
}

/**
 * Home ICU: an active episode expects a reading every `vitals_every_minutes`. When one is
 * overdue, the ICU nurse, family and the desk are alerted once (until the gap is closed).
 */
export async function icuMonitoringSweep(now = new Date()) {
  const overdue = await db.many(
    `SELECT e.id, e.patient_id, e.vitals_every_minutes, e.nurse_id, u.name,
            (SELECT max(recorded_at) FROM vitals v WHERE v.patient_id = e.patient_id) AS last_at
     FROM icu_episodes e JOIN users u ON u.id = e.patient_id
     WHERE e.status = 'active'
       AND coalesce((SELECT max(recorded_at) FROM vitals v WHERE v.patient_id = e.patient_id), e.activated_at)
           < $1::timestamptz - make_interval(mins => e.vitals_every_minutes)
       AND e.activated_at < $1::timestamptz - make_interval(mins => e.vitals_every_minutes)
       AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.patient_id = e.patient_id AND a.type = 'icu_monitoring_gap' AND a.status <> 'resolved')`,
    [now.toISOString()],
  );
  for (const e of overdue) {
    await raiseAlert(e.patient_id, {
      type: 'icu_monitoring_gap',
      severity: 'warning',
      title: 'ICU vitals overdue',
      message: `No reading for ${e.name} in over ${e.vitals_every_minutes} minutes. Record a full set of vitals now.`,
      data: { episodeId: e.id },
    });
    if (e.nurse_id) {
      await notify([e.nurse_id], { kind: 'icu', title: `Vitals overdue — ${e.name}`, body: 'Record a full set now.', link: `/pro/patients/${e.patient_id}` });
    }
  }
  return overdue.length;
}

/** Once a day: flag patients whose social contact has dropped (AI loneliness detection). */
export async function lonelinessSweep() {
  const patients = await db.many(
    `SELECT u.id, u.name FROM users u WHERE u.role = 'patient'
     AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.patient_id = u.id AND a.type = 'loneliness' AND a.created_at > now() - interval '7 days')`,
  );
  let flagged = 0;
  for (const p of patients) {
    const assessment = await lonelinessAssessment(p.id);
    if (assessment.level !== 'high') continue;
    flagged++;
    await raiseAlert(p.id, {
      type: 'loneliness',
      severity: 'info',
      title: 'Low social contact',
      message: `${p.name} has had little social contact recently. ${assessment.recommendations.map((r) => r.text).join('. ')}.`,
      data: { score: assessment.score },
    });
    const watchers = await patientWatchers(p.id);
    await notify(watchers.map((w) => w.id), {
      kind: 'wellbeing',
      title: `Check in with ${p.name}`,
      body: 'A short video call can make a big difference this week.',
      link: '/family',
    });
  }
  return flagged;
}

let timer = null;
let lastLonelinessDay = null;

export async function tick(now = new Date()) {
  await materialiseDoses(now);
  const result = await processReminders(now);
  result.appointments = await processAppointmentReminders(now);
  result.icuGaps = await icuMonitoringSweep(now);
  const day = zonedDateString(now, config.timezone);
  if (day !== lastLonelinessDay) {
    lastLonelinessDay = day;
    await lonelinessSweep();
  }
  return result;
}

export function startScheduler() {
  if (timer) return;
  const run = () => tick().catch((err) => console.error('[scheduler]', err));
  run();
  timer = setInterval(run, config.schedulerIntervalMs);
  timer.unref?.();
}

export function stopScheduler() {
  clearInterval(timer);
  timer = null;
}
