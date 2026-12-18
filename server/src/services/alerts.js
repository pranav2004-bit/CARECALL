import { db } from '../db/index.js';
import { patientWatchers } from './access.js';
import { findBestProfessional } from './matching.js';
import { adminIds, notify } from './notify.js';
import { emitToAdmins, emitToUser } from './realtime.js';

/**
 * Vital-sign thresholds used to raise alerts from wearable / caregiver readings.
 * These are conservative screening limits for older adults, not diagnostic criteria.
 */
export const THRESHOLDS = {
  heartRate: { criticalLow: 40, low: 50, high: 110, criticalHigh: 130 },
  spo2: { low: 92, critical: 88 },
  systolic: { high: 160, critical: 180 },
  diastolic: { high: 100, critical: 120 },
  glucose: { high: 250, critical: 350, low: 70 },
};

/**
 * Tighter limits for patients on a Home ICU episode: smaller deviations matter, and low
 * blood pressure (shock) is critical.
 */
export const ICU_THRESHOLDS = {
  heartRate: { criticalLow: 45, low: 55, high: 100, criticalHigh: 120 },
  spo2: { low: 94, critical: 90 },
  systolic: { high: 150, critical: 170, low: 95, criticalLow: 85 },
  diastolic: { high: 95, critical: 110 },
  glucose: { high: 220, critical: 300, low: 80 },
};

/**
 * Returns the alerts a single reading should raise (pure — easy to unit test).
 * `icu` applies the Home ICU limits; `fallSource` words the fall message for its device.
 */
export function evaluateReading(v, { icu = false, fallSource = 'wearable' } = {}) {
  const found = [];
  const t = icu ? ICU_THRESHOLDS : THRESHOLDS;
  if (v.fall_detected) {
    const where = fallSource === 'camera' ? 'The room camera detected a fall.' : 'The wearable reported a fall.';
    found.push({ type: 'fall', severity: 'critical', title: 'Fall detected', message: `${where} Check on the patient immediately.` });
  }
  if (v.heart_rate != null) {
    if (v.heart_rate >= t.heartRate.criticalHigh || v.heart_rate <= t.heartRate.criticalLow) {
      found.push({ type: 'abnormal_heart_rate', severity: 'critical', title: 'Abnormal heart rate', message: `Heart rate of ${v.heart_rate} bpm is outside the safe range.` });
    } else if (v.heart_rate >= t.heartRate.high || v.heart_rate <= t.heartRate.low) {
      found.push({ type: 'abnormal_heart_rate', severity: 'warning', title: 'Irregular heart rate', message: `Heart rate of ${v.heart_rate} bpm needs attention.` });
    }
  }
  if (v.spo2 != null && v.spo2 < t.spo2.low) {
    found.push({
      type: 'low_oxygen',
      severity: v.spo2 < t.spo2.critical ? 'critical' : 'warning',
      title: 'Low oxygen level',
      message: `SpO₂ dropped to ${v.spo2}%.`,
    });
  }
  if (t.systolic.low && v.systolic != null && v.systolic <= t.systolic.low) {
    found.push({
      type: 'low_blood_pressure',
      severity: v.systolic <= t.systolic.criticalLow ? 'critical' : 'warning',
      title: 'Low blood pressure',
      message: `Blood pressure fell to ${v.systolic}/${v.diastolic ?? '?'} mmHg.`,
    });
  }
  if ((v.systolic != null && v.systolic >= t.systolic.high) || (v.diastolic != null && v.diastolic >= t.diastolic.high)) {
    const critical = v.systolic >= t.systolic.critical || v.diastolic >= t.diastolic.critical;
    found.push({
      type: 'high_blood_pressure',
      severity: critical ? 'critical' : 'warning',
      title: critical ? 'Hypertensive crisis range' : 'High blood pressure',
      message: `Blood pressure measured ${v.systolic ?? '?'}/${v.diastolic ?? '?'} mmHg.`,
    });
  }
  if (v.glucose != null && (v.glucose >= t.glucose.high || v.glucose < t.glucose.low)) {
    const low = v.glucose < t.glucose.low;
    found.push({
      type: 'high_glucose',
      severity: low || v.glucose >= t.glucose.critical ? 'critical' : 'warning',
      title: low ? 'Low blood sugar' : 'High blood sugar',
      message: `Blood glucose reading of ${v.glucose} mg/dL.`,
    });
  }
  return found;
}

/**
 * Persists an alert and fans it out: family + care manager + admins in-app, and for
 * critical alerts also SMS + WhatsApp (and a voice call for SOS/falls).
 * Repeated non-SOS alerts of the same type within 30 minutes are folded into the open one.
 */
export async function raiseAlert(patientId, { type, severity, title, message, data = {}, lat = null, lng = null }) {
  if (type !== 'sos') {
    const existing = await db.one(
      `SELECT id FROM alerts WHERE patient_id = $1 AND type = $2 AND status IN ('open','acknowledged')
       AND created_at > now() - interval '30 minutes'`,
      [patientId, type],
    );
    if (existing) return { alert: existing, deduplicated: true };
  }
  // Without a live position (e.g. a wearable fall event) the alert is located at the patient's home.
  const patient = await db.one('SELECT name, lat, lng FROM users WHERE id = $1', [patientId]);
  const alert = await db.one(
    `INSERT INTO alerts (patient_id, type, severity, title, message, data, lat, lng)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [patientId, type, severity, title, message, JSON.stringify(data), lat ?? patient.lat, lng ?? patient.lng],
  );
  const watchers = await patientWatchers(patientId);
  const admins = await adminIds();
  const critical = severity === 'critical';
  const channels = critical ? { sms: true, whatsapp: true, voice: type === 'sos' || type === 'fall' } : {};
  const payload = { kind: 'alert', title: `${title} — ${patient.name}`, body: message, link: `/alerts/${alert.id}` };

  await notify(watchers.map((w) => w.id), payload, channels);
  await notify(admins, payload);
  if (type !== 'missed_medication') {
    await notify([patientId], { kind: 'alert', title, body: type === 'sos' ? 'Help is on the way. Your family and care team have been alerted.' : message, link: `/alerts/${alert.id}` });
  }
  let current = alert;
  if ((type === 'sos' || type === 'fall') && Number.isFinite(alert.lat)) {
    current = (await autoDispatchAmbulance(alert, patient.name, watchers)) ?? alert;
  }
  const live = { ...current, patient_name: patient.name };
  emitToAdmins('alert', live);
  for (const w of watchers) emitToUser(w.id, 'alert', live);
  emitToUser(patientId, 'alert', live);
  return { alert: current, deduplicated: false };
}

/**
 * SOS and fall alerts automatically alert the nearest available ambulance provider (brief §3:
 * "Automatically alerts: Family, Care Manager, Ambulance"). The operations desk can still
 * re-dispatch a different crew or stand it down by resolving the alert.
 */
async function autoDispatchAmbulance(alert, patientName, watchers) {
  const amb = await findBestProfessional({ kind: 'ambulance', lat: alert.lat, lng: alert.lng, scheduledAt: new Date().toISOString(), durationMinutes: 1 });
  if (!amb) return null;
  const updated = await db.one(
    `UPDATE alerts SET status = 'dispatched', ambulance_id = $1 WHERE id = $2 AND status = 'open' RETURNING *`,
    [amb.id, alert.id],
  );
  if (!updated) return null;
  const pp = await db.one('SELECT vehicle_number FROM professional_profiles WHERE user_id = $1', [amb.id]);
  const patient = await db.one('SELECT phone, address FROM users WHERE id = $1', [alert.patient_id]);
  await notify(
    [amb.id],
    { kind: 'alert', title: `Emergency pickup: ${patientName}`, body: `${alert.title}. ${patient.address ?? ''} · ${amb.distanceKm} km away. Patient phone ${patient.phone ?? 'n/a'}.`, link: `/alerts/${alert.id}` },
    { sms: true, voice: true },
  );
  await notify([alert.patient_id, ...watchers.map((w) => w.id)], {
    kind: 'alert',
    title: 'Ambulance alerted',
    body: `${amb.name}${pp?.vehicle_number ? ` (${pp.vehicle_number})` : ''}, ${amb.distanceKm} km away, has been alerted.`,
    link: `/alerts/${alert.id}`,
  });
  return updated;
}
