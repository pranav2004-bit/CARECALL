import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { validate } from '../middleware/validate.js';
import { adminIds, notify } from '../services/notify.js';
import { listInsurers } from './partners.js';

const router = Router();

router.get('/services', async (req, res) => {
  res.json({ services: await db.many('SELECT * FROM services ORDER BY sort_order, name') });
});

router.get('/plans', async (req, res) => {
  res.json({ plans: await db.many('SELECT * FROM plans ORDER BY sort_order') });
});

router.get('/insurers', async (req, res) => {
  res.json({ insurers: await listInsurers() });
});

router.get('/products', async (req, res) => {
  res.json({ products: await db.many('SELECT * FROM products ORDER BY category DESC, name') });
});

// ── Address search (OpenStreetMap Nominatim, proxied so we can set a proper User-Agent,
//    cache results and rate-limit, as Nominatim's usage policy requires) ──
const geoLimiter = rateLimit({ windowMs: 60 * 1000, limit: config.isTest ? 1000 : 30, standardHeaders: 'draft-8', legacyHeaders: false });
const geoCache = new Map();
async function nominatim(path) {
  if (geoCache.has(path)) return geoCache.get(path);
  const res = await fetch(`https://nominatim.openstreetmap.org/${path}`, {
    headers: { 'User-Agent': 'CareCall/1.0 (home healthcare pilot)', 'Accept-Language': 'en-IN' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Geocoder responded ${res.status}`);
  const json = await res.json();
  if (geoCache.size > 500) geoCache.delete(geoCache.keys().next().value);
  geoCache.set(path, json);
  return json;
}

router.get('/geocode', geoLimiter, async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 200);
  if (q.length < 3) return res.json({ results: [] });
  try {
    const rows = await nominatim(`search?format=jsonv2&limit=5&countrycodes=in&addressdetails=1&q=${encodeURIComponent(q)}`);
    res.json({
      results: rows.map((r) => ({
        label: r.display_name,
        lat: Number(r.lat),
        lng: Number(r.lon),
        city: r.address?.city || r.address?.town || r.address?.state_district || r.address?.county || null,
      })),
    });
  } catch {
    res.status(503).json({ error: 'Address search is unavailable right now. You can type the address and use “Use my location”.' });
  }
});

router.get('/reverse-geocode', geoLimiter, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ error: 'lat and lng are required' });
  try {
    const r = await nominatim(`reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`);
    res.json({
      label: r.display_name ?? null,
      city: r.address?.city || r.address?.town || r.address?.state_district || null,
    });
  } catch {
    res.json({ label: null, city: null });
  }
});

const enquiryLimiter =rateLimit({ windowMs: 60 * 60 * 1000, limit: config.isTest ? 1000 : 10, standardHeaders: 'draft-8', legacyHeaders: false });

const EnquirySchema = z.object({
  kind: z.enum(['corporate', 'insurance', 'lab_partner', 'pharmacy_partner', 'home_icu', 'general']),
  organisation: z.string().trim().max(120).optional(),
  name: z.string().trim().min(2, 'Enter your name').max(80),
  email: z.email('Enter a valid email').trim().toLowerCase(),
  phone: z.string().trim().max(20).optional(),
  message: z.string().trim().min(10, 'Tell us a little more (10+ characters)').max(2000),
});

const KIND_LABEL = {
  corporate: 'Corporate wellness',
  insurance: 'Insurance collaboration',
  lab_partner: 'Diagnostic partnership',
  pharmacy_partner: 'Pharmacy partnership',
  home_icu: 'Home ICU assessment',
  general: 'General enquiry',
};

router.post('/enquiries', enquiryLimiter, validate(EnquirySchema), async (req, res) => {
  const b = req.body;
  const row = await db.one(
    `INSERT INTO enquiries (kind, organisation, name, email, phone, message) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
    [b.kind, b.organisation ?? null, b.name, b.email, b.phone ?? null, b.message],
  );
  await notify(await adminIds(), {
    kind: 'enquiry',
    title: `New ${KIND_LABEL[b.kind].toLowerCase()} enquiry`,
    body: `${b.name}${b.organisation ? ` (${b.organisation})` : ''}`,
    link: '/admin/enquiries',
  });
  res.status(201).json({ enquiry: row });
});

export default router;
