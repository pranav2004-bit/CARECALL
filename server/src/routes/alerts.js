import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { assertPatientAccess, patientWatchers, resolvePatientId } from '../services/access.js';
import { raiseAlert } from '../services/alerts.js';
import { activePlan } from '../services/bookings.js';
import { notify } from '../services/notify.js';
import { emitToAdmins, emitToUser } from '../services/realtime.js';
import { haversineKm, round } from '../services/util.js';

const router = Router();
router.use(requireAuth);

const ALERT_SELECT = `
  SELECT a.*, p.name AS patient_name, p.phone AS patient_phone, p.address AS patient_address, p.city AS patient_city,
         amb.name AS ambulance_name, amb.phone AS ambulance_phone, pp.vehicle_number AS ambulance_vehicle,
         ack.name AS acknowledged_by_name, res.name AS resolved_by_name
  FROM alerts a
  JOIN users p ON p.id = a.patient_id
  LEFT JOIN users amb ON amb.id = a.ambulance_id
  LEFT JOIN professional_profiles pp ON pp.user_id = a.ambulance_id
  LEFT JOIN users ack ON ack.id = a.acknowledged_by
  LEFT JOIN users res ON res.id = a.resolved_by`;

router.post(
  '/sos',
  requireRole('patient', 'family'),
  validate(z.object({ patientId: z.uuid().optional(), lat: z.number().optional(), lng: z.number().optional(), note: z.string().trim().max(240).optional() })),
  async (req, res) => {
    const patientId = await resolvePatientId(req);
    const patient = await db.one('SELECT name, lat, lng, address FROM users WHERE id = $1', [patientId]);
    const raisedBy = req.user.role === 'family' ? ` by ${req.user.name}` : '';
    const { alert } = await raiseAlert(patientId, {
      type: 'sos',
      severity: 'critical',
      title: 'SOS — emergency help requested',
      message: `Panic button pressed${raisedBy}${req.body.note ? `: “${req.body.note}”` : ''}. Address: ${patient.address ?? 'unknown'}.`,
      data: { raisedBy: req.user.id },
      lat: req.body.lat ?? patient.lat,
      lng: req.body.lng ?? patient.lng,
    });
    res.status(201).json({ alert });
  },
);

const ListQuery = z.object({
  patientId: z.uuid().optional(),
  status: z.enum(['open', 'active', 'resolved', 'all']).default('all'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  // Emergency views hide wellbeing nudges (loneliness), which are not emergencies.
  emergencyOnly: z.enum(['true', 'false']).optional(),
});

router.get('/', validate(ListQuery, 'query'), async (req, res) => {
  const q = req.validQuery;
  const where = [];
  const params = [];
  if (req.user.role === 'admin') {
    if (q.patientId) {
      params.push(q.patientId);
      where.push(`a.patient_id = $${params.length}`);
    }
  } else if (req.user.role === 'professional') {
    // Ambulance crews see alerts dispatched to them; other professionals see their patients' alerts.
    params.push(req.user.id);
    where.push(`(a.ambulance_id = $1 OR a.patient_id IN (SELECT patient_id FROM bookings WHERE professional_id = $1 AND status <> 'cancelled') OR a.patient_id IN (SELECT user_id FROM patient_profiles WHERE care_manager_id = $1))`);
  } else {
    params.push(await resolvePatientId(req));
    where.push(`a.patient_id = $${params.length}`);
  }
  if (q.emergencyOnly === 'true') where.push(`a.type <> 'loneliness'`);
  if (q.status === 'open') where.push(`a.status = 'open'`);
  if (q.status === 'active') where.push(`a.status IN ('open','acknowledged','dispatched')`);
  if (q.status === 'resolved') where.push(`a.status = 'resolved'`);
  params.push(q.limit);
  const rows = await db.many(
    `${ALERT_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY (a.status = 'resolved'), CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, a.created_at DESC
     LIMIT $${params.length}`,
    params,
  );
  res.json({ alerts: rows });
});

async function loadAlert(req) {
  const alert = await db.one(`${ALERT_SELECT} WHERE a.id = $1`, [req.params.id]);
  if (!alert) throw notFound('Alert not found');
  if (!(req.user.role === 'professional' && alert.ambulance_id === req.user.id)) {
    await assertPatientAccess(req.user, alert.patient_id);
  }
  return alert;
}

async function broadcastAlert(alertId) {
  const alert = await db.one(`${ALERT_SELECT} WHERE a.id = $1`, [alertId]);
  emitToAdmins('alert', alert);
  emitToUser(alert.patient_id, 'alert', alert);
  for (const w of await patientWatchers(alert.patient_id)) emitToUser(w.id, 'alert', alert);
  if (alert.ambulance_id) emitToUser(alert.ambulance_id, 'alert', alert);
  return alert;
}

router.get('/:id', async (req, res) => {
  const alert = await loadAlert(req);
  let ambulances = [];
  if (req.user.role === 'admin' && alert.status !== 'resolved') {
    const list = await db.many(
      `SELECT u.id, u.name, u.phone, u.lat, u.lng, pp.vehicle_number, pp.available
       FROM users u JOIN professional_profiles pp ON pp.user_id = u.id WHERE pp.kind = 'ambulance' AND pp.verified`,
    );
    ambulances = list
      .map((a) => ({ ...a, distanceKm: round(haversineKm(alert.lat, alert.lng, a.lat, a.lng), 1) }))
      .sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));
  }
  const plan = await activePlan(alert.patient_id);
  res.json({ alert, ambulances, planIncludesAmbulance: Boolean(plan?.includes_ambulance) });
});

router.post('/:id/acknowledge', async (req, res) => {
  const alert = await loadAlert(req);
  if (alert.status !== 'open') throw badRequest('Alert is already being handled');
  await db.query(`UPDATE alerts SET status = 'acknowledged', acknowledged_by = $1, acknowledged_at = now() WHERE id = $2`, [req.user.id, alert.id]);
  await notify([alert.patient_id, ...(await patientWatchers(alert.patient_id)).map((w) => w.id)].filter((id) => id !== req.user.id), {
    kind: 'alert',
    title: `${req.user.name} is responding`,
    body: `${alert.title} for ${alert.patient_name} has been acknowledged.`,
    link: `/alerts/${alert.id}`,
  });
  res.json({ alert: await broadcastAlert(alert.id) });
});

router.post('/:id/dispatch', requireRole('admin'), validate(z.object({ ambulanceId: z.uuid() })), async (req, res) => {
  const alert = await loadAlert(req);
  if (alert.status === 'resolved') throw badRequest('Alert is already resolved');
  const amb = await db.one(
    `SELECT u.id, u.name, u.phone, pp.vehicle_number FROM users u JOIN professional_profiles pp ON pp.user_id = u.id WHERE u.id = $1 AND pp.kind = 'ambulance'`,
    [req.body.ambulanceId],
  );
  if (!amb) throw badRequest('Choose an ambulance provider');
  await db.query(
    `UPDATE alerts SET status = 'dispatched', ambulance_id = $1, acknowledged_by = coalesce(acknowledged_by, $2), acknowledged_at = coalesce(acknowledged_at, now()) WHERE id = $3`,
    [amb.id, req.user.id, alert.id],
  );
  await notify(
    [amb.id],
    { kind: 'alert', title: `Emergency pickup: ${alert.patient_name}`, body: `${alert.patient_address ?? ''} · ${alert.title}. Patient phone ${alert.patient_phone ?? 'n/a'}.`, link: `/alerts/${alert.id}` },
    { sms: true },
  );
  const watchers = await patientWatchers(alert.patient_id);
  await notify([alert.patient_id, ...watchers.map((w) => w.id)], {
    kind: 'alert',
    title: 'Ambulance dispatched',
    body: `${amb.name}${amb.vehicle_number ? ` (${amb.vehicle_number})` : ''} is on the way. Contact: ${amb.phone ?? 'via CareCall'}.`,
    link: `/alerts/${alert.id}`,
  }, { sms: true });
  res.json({ alert: await broadcastAlert(alert.id) });
});

router.post('/:id/resolve', validate(z.object({ note: z.string().trim().max(500).optional() })), async (req, res) => {
  const alert = await loadAlert(req);
  if (alert.status === 'resolved') throw badRequest('Alert is already resolved');
  if (req.user.role === 'patient' && alert.severity === 'critical' && alert.type !== 'sos') {
    throw badRequest('Your care team will close this alert after checking on you');
  }
  await db.query(
    `UPDATE alerts SET status = 'resolved', resolved_by = $1, resolved_at = now(), resolution_note = $2 WHERE id = $3`,
    [req.user.id, req.body.note ?? null, alert.id],
  );
  const watchers = await patientWatchers(alert.patient_id);
  await notify([alert.patient_id, ...watchers.map((w) => w.id)].filter((id) => id !== req.user.id), {
    kind: 'alert',
    title: 'Alert resolved',
    body: `${alert.title} — closed by ${req.user.name}${req.body.note ? `: ${req.body.note}` : ''}.`,
    link: `/alerts/${alert.id}`,
  });
  res.json({ alert: await broadcastAlert(alert.id) });
});

export default router;
