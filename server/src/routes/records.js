import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { badRequest, forbidden, notFound } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { assertPatientAccess, patientWatchers, resolvePatientId } from '../services/access.js';
import { notify } from '../services/notify.js';

const router = Router();
router.use(requireAuth);

fs.mkdirSync(config.uploadDir, { recursive: true });

const ALLOWED_TYPES = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    // Stored under a random name — the original filename is kept only in the database.
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}${ALLOWED_TYPES.get(file.mimetype) ?? ''}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_TYPES.has(file.mimetype)) return cb(badRequest('Upload a PDF, JPG, PNG or WEBP file'));
    cb(null, true);
  },
});

/** Unified medical timeline: visit reports, uploaded documents, AI triage sessions and care notes. */
router.get('/records', async (req, res) => {
  const patientId = await resolvePatientId(req);
  const [reports, documents, triage, notes] = await Promise.all([
    db.many(
      `SELECT r.*, b.reference, b.mode, s.name AS service_name, u.name AS professional_name, pp.kind AS professional_kind
       FROM visit_reports r JOIN bookings b ON b.id = r.booking_id JOIN services s ON s.id = b.service_id
       JOIN users u ON u.id = r.professional_id LEFT JOIN professional_profiles pp ON pp.user_id = r.professional_id
       WHERE r.patient_id = $1 ORDER BY r.created_at DESC`,
      [patientId],
    ),
    db.many(
      `SELECT d.id, d.title, d.kind, d.file_name, d.mime_type, d.size_bytes, d.created_at, d.uploaded_by, u.name AS uploaded_by_name
       FROM documents d JOIN users u ON u.id = d.uploaded_by WHERE d.patient_id = $1 ORDER BY d.created_at DESC`,
      [patientId],
    ),
    db.many(
      `SELECT id, input, urgency, engine, result, created_at FROM triage_sessions WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [patientId],
    ),
    db.many(
      `SELECT n.*, u.name AS author_name FROM care_notes n JOIN users u ON u.id = n.author_id WHERE n.patient_id = $1 ORDER BY n.created_at DESC LIMIT 50`,
      [patientId],
    ),
  ]);
  const profile = await db.one(
    `SELECT u.name, u.phone, u.address, p.date_of_birth, p.gender, p.blood_group, p.conditions, p.allergies, p.emergency_contact, p.mobility
     FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id WHERE u.id = $1`,
    [patientId],
  );
  res.json({ profile, reports, documents, triage, notes });
});

router.post('/documents', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) throw badRequest('Choose a file to upload');
    const meta = z
      .object({
        title: z.string().trim().min(2, 'Give the document a title').max(120),
        kind: z.enum(['lab_report', 'prescription', 'scan', 'discharge_summary', 'insurance', 'other']),
      })
      .parse(req.body);
    const patientId = await resolvePatientId(req);
    const doc = await db.one(
      `INSERT INTO documents (patient_id, uploaded_by, title, kind, file_name, stored_name, mime_type, size_bytes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, title, kind, file_name, mime_type, size_bytes, created_at`,
      [patientId, req.user.id, meta.title, meta.kind, req.file.originalname.slice(0, 200), req.file.filename, req.file.mimetype, req.file.size],
    );
    if (req.user.id !== patientId) {
      await notify([patientId], { kind: 'record', title: 'New document added', body: `${req.user.name} added “${meta.title}”.`, link: '/records' });
    }
    res.status(201).json({ document: doc });
  } catch (err) {
    if (req.file) fs.rm(req.file.path, { force: true }, () => {});
    throw err;
  }
});

async function loadDocument(req) {
  const doc = await db.one('SELECT * FROM documents WHERE id = $1', [req.params.id]);
  if (!doc) throw notFound('Document not found');
  await assertPatientAccess(req.user, doc.patient_id);
  return doc;
}

router.get('/documents/:id/file', async (req, res) => {
  const doc = await loadDocument(req);
  const filePath = path.join(config.uploadDir, path.basename(doc.stored_name));
  if (!fs.existsSync(filePath)) throw notFound('File is missing from storage');
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const disposition = req.query.download ? 'attachment' : 'inline';
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(doc.file_name)}`);
  fs.createReadStream(filePath).pipe(res);
});

router.delete('/documents/:id', async (req, res) => {
  const doc = await loadDocument(req);
  if (req.user.id !== doc.uploaded_by && req.user.id !== doc.patient_id && req.user.role !== 'admin') {
    throw forbidden('Only the uploader or the patient can remove this document');
  }
  await db.query('DELETE FROM documents WHERE id = $1', [doc.id]);
  fs.rm(path.join(config.uploadDir, path.basename(doc.stored_name)), { force: true }, () => {});
  res.json({ ok: true });
});

// ── Care notes (caregiver app) ──
router.get('/care-notes', async (req, res) => {
  const patientId = await resolvePatientId(req);
  res.json({
    notes: await db.many(
      `SELECT n.*, u.name AS author_name FROM care_notes n JOIN users u ON u.id = n.author_id WHERE n.patient_id = $1 ORDER BY n.created_at DESC LIMIT 100`,
      [patientId],
    ),
  });
});

const NoteSchema = z.object({
  patientId: z.uuid(),
  bookingId: z.uuid().optional(),
  category: z.enum(['general', 'meal', 'mobility', 'hygiene', 'medication', 'mood', 'sleep', 'incident']).default('general'),
  mood: z.enum(['good', 'okay', 'low', 'anxious', 'withdrawn']).optional(),
  note: z.string().trim().min(3, 'Write a short note').max(2000),
});

router.post('/care-notes', validate(NoteSchema), async (req, res) => {
  if (req.user.role !== 'professional' && req.user.role !== 'family') throw forbidden('Only caregivers and family can add care notes');
  await assertPatientAccess(req.user, req.body.patientId);
  const b = req.body;
  const note = await db.one(
    `INSERT INTO care_notes (patient_id, author_id, booking_id, category, mood, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [b.patientId, req.user.id, b.bookingId ?? null, b.category, b.mood ?? null, b.note],
  );
  if (b.category === 'incident' || b.mood === 'low' || b.mood === 'withdrawn') {
    const watchers = await patientWatchers(b.patientId);
    await notify(
      watchers.map((w) => w.id).filter((id) => id !== req.user.id),
      { kind: 'care_note', title: b.category === 'incident' ? 'Incident noted by caregiver' : 'Caregiver noted low mood', body: b.note.slice(0, 160), link: '/family' },
    );
  }
  res.status(201).json({ note });
});

export default router;
