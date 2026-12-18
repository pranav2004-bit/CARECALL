import { z } from 'zod';
import { db } from '../db/index.js';
import { evaluateReading, raiseAlert } from './alerts.js';
import { emitToUser } from './realtime.js';
import { patientWatchers } from './access.js';

/** Physiologically plausible bounds — rejects typos like a heart rate of 720. */
export const VitalsSchema = z
  .object({
    heartRate: z.number().int().min(20).max(250).optional(),
    systolic: z.number().int().min(50).max(260).optional(),
    diastolic: z.number().int().min(30).max(160).optional(),
    spo2: z.number().int().min(50).max(100).optional(),
    glucose: z.number().int().min(20).max(700).optional(),
    temperature: z.number().min(30).max(45).optional(),
    sleepHours: z.number().min(0).max(24).optional(),
    fallDetected: z.boolean().optional(),
    recordedAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'recordedAt' && v[k] !== undefined), {
    message: 'Enter at least one reading',
  })
  .refine((v) => (v.systolic === undefined) === (v.diastolic === undefined), {
    message: 'Blood pressure needs both systolic and diastolic values',
    path: ['diastolic'],
  });

export async function recordVitals(patientId, v, { source, recordedBy = null, deviceId = null, lat = null, lng = null }) {
  const row = await db.one(
    `INSERT INTO vitals (patient_id, source, recorded_by, device_id, heart_rate, systolic, diastolic, spo2, glucose,
       temperature, sleep_hours, fall_detected, recorded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, coalesce($13::timestamptz, now())) RETURNING *`,
    [
      patientId,
      source,
      recordedBy,
      deviceId,
      v.heartRate ?? null,
      v.systolic ?? null,
      v.diastolic ?? null,
      v.spo2 ?? null,
      v.glucose ?? null,
      v.temperature ?? null,
      v.sleepHours ?? null,
      v.fallDetected ?? false,
      v.recordedAt ?? null,
    ],
  );
  const alerts = [];
  const icu = await db.one(`SELECT 1 FROM icu_episodes WHERE patient_id = $1 AND status = 'active'`, [patientId]);
  const device = deviceId ? await db.one('SELECT kind FROM devices WHERE id = $1', [deviceId]) : null;
  for (const finding of evaluateReading(row, { icu: Boolean(icu), fallSource: device?.kind === 'camera' ? 'camera' : 'wearable' })) {
    const { alert, deduplicated } = await raiseAlert(patientId, {
      ...finding,
      data: { vitalId: row.id, source },
      lat,
      lng,
    });
    if (!deduplicated) alerts.push(alert);
  }
  // A fresh reading closes any "ICU vitals overdue" gap.
  await db.query(
    `UPDATE alerts SET status = 'resolved', resolved_at = now(), resolved_by = $2, resolution_note = 'Vitals recorded'
     WHERE patient_id = $1 AND type = 'icu_monitoring_gap' AND status <> 'resolved'`,
    [patientId, recordedBy],
  );
  emitToUser(patientId, 'vitals', row);
  for (const w of await patientWatchers(patientId)) emitToUser(w.id, 'vitals', row);
  return { vital: row, alerts };
}
