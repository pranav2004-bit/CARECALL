import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { resolvePatientId } from '../services/access.js';
import { raiseAlert } from '../services/alerts.js';
import { createBooking } from '../services/bookings.js';
import { triage } from '../services/triage.js';
import { ageFromDob } from '../services/util.js';

const router = Router();
router.use(requireAuth);

const triageLimiter = rateLimit({ windowMs: 60 * 1000, limit: config.isTest ? 1000 : 12, standardHeaders: 'draft-8', legacyHeaders: false });

const TriageSchema = z.object({
  text: z.string().trim().min(8, 'Describe the symptoms in a few words').max(2000),
  patientId: z.uuid().optional(),
  autoBook: z.boolean().optional().default(false),
});

router.post('/', triageLimiter, requireRole('patient', 'family'), validate(TriageSchema), async (req, res) => {
  const patientId = await resolvePatientId(req);
  const profile = await db.one(
    `SELECT u.name, u.lat, u.lng, p.date_of_birth, p.conditions FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id WHERE u.id = $1`,
    [patientId],
  );
  const latestVitals = await db.one(
    `SELECT heart_rate, systolic, diastolic, spo2, glucose, fall_detected FROM vitals
     WHERE patient_id = $1 AND recorded_at > now() - interval '24 hours' ORDER BY recorded_at DESC LIMIT 1`,
    [patientId],
  );
  const serviceCodes = (await db.many('SELECT code FROM services')).map((s) => s.code);
  const context = { age: ageFromDob(profile.date_of_birth), conditions: profile.conditions ?? [], latestVitals };
  const result = await triage(req.body.text, context, serviceCodes);
  const service = await db.one('SELECT code, name, category, price_min, price_max, video_available FROM services WHERE code = $1', [
    result.recommendedService,
  ]);
  if (service && !service.video_available) result.recommendedMode = 'home';

  const session = await db.one(
    `INSERT INTO triage_sessions (patient_id, asked_by, input, engine, urgency, result) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
    [patientId, req.user.id, req.body.text, result.engine, result.urgency, JSON.stringify({ ...result, service })],
  );

  // "Books doctor if required": with the user's consent (autoBook), urgent cases are booked
  // straight away with the nearest professional; emergencies raise an SOS to the care team.
  let booking = null;
  let alert = null;
  if (req.body.autoBook && result.urgency === 'emergency') {
    ({ alert } = await raiseAlert(patientId, {
      type: 'sos',
      severity: 'critical',
      title: 'Emergency symptoms reported',
      message: `AI assistant flagged: "${req.body.text.slice(0, 140)}"`,
      data: { triageId: session.id },
      lat: profile.lat,
      lng: profile.lng,
    }));
  } else if (req.body.autoBook && (result.urgency === 'urgent' || result.urgency === 'soon') && service) {
    const created = await createBooking({
      patientId,
      createdBy: req.user.id,
      serviceCode: service.code,
      mode: result.recommendedMode,
      scheduledAt: new Date(Date.now() + (result.urgency === 'urgent' ? 45 : 180) * 60 * 1000).toISOString(),
      symptoms: req.body.text,
      urgency: result.urgency,
      triageId: session.id,
    });
    booking = { id: created.booking.id, reference: created.booking.reference, status: created.booking.status, professionalName: created.professional?.name ?? null };
  }

  res.json({ triage: { id: session.id, createdAt: session.created_at, ...result, service }, booking, alert });
});

router.get('/history', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const rows = await db.many(
    `SELECT t.id, t.input, t.urgency, t.engine, t.result, t.created_at, u.name AS asked_by_name
     FROM triage_sessions t JOIN users u ON u.id = t.asked_by WHERE t.patient_id = $1 ORDER BY t.created_at DESC LIMIT 30`,
    [patientId],
  );
  res.json({ sessions: rows });
});

export default router;
