/**
 * Seeding.
 *  - Catalogue (services, plans, products) is always ensured — it is reference data.
 *  - A demo dataset (accounts, 30–150 days of history) is loaded into an EMPTY database in
 *    development (or when SEED_DEMO=true); never by default in production. Every demo account uses the @carecall.demo domain so it is easy to
 *    identify and purge. Run `npm run seed -- --reset` to wipe and rebuild the local database.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { closeDb, db, initDb } from './index.js';
import { PLANS, PRODUCTS, SERVICES } from './catalog.js';
import { makeReference, randomCode, zonedDateString, zonedDateTime } from '../services/util.js';

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'CareCall@2026';

export async function seedCatalog() {
  for (const s of SERVICES) {
    await db.query(
      `INSERT INTO services (code, category, name, description, price_min, price_max, price_note, professional_kind, preferred_specialization, duration_minutes, video_available, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (code) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, description = EXCLUDED.description,
         price_min = EXCLUDED.price_min, price_max = EXCLUDED.price_max, price_note = EXCLUDED.price_note,
         professional_kind = EXCLUDED.professional_kind, preferred_specialization = EXCLUDED.preferred_specialization,
         duration_minutes = EXCLUDED.duration_minutes, video_available = EXCLUDED.video_available, sort_order = EXCLUDED.sort_order`,
      [s.code, s.category, s.name, s.description, s.price_min, s.price_max, s.price_note, s.professional_kind, s.preferred_specialization, s.duration_minutes, s.video_available, s.sort_order],
    );
  }
  for (const p of PLANS) {
    await db.query(
      `INSERT INTO plans (code, name, price_monthly, tagline, features, allowances, includes_ambulance, includes_care_manager, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, price_monthly = EXCLUDED.price_monthly, tagline = EXCLUDED.tagline,
         features = EXCLUDED.features, allowances = EXCLUDED.allowances, includes_ambulance = EXCLUDED.includes_ambulance,
         includes_care_manager = EXCLUDED.includes_care_manager, sort_order = EXCLUDED.sort_order`,
      [p.code, p.name, p.price_monthly, p.tagline, p.features, JSON.stringify(p.allowances), p.includes_ambulance, p.includes_care_manager, p.sort_order],
    );
  }
  for (const p of PRODUCTS) {
    await db.query(
      `INSERT INTO products (sku, name, category, description, price, unit, rx_required, rental, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (sku) DO NOTHING`,
      [p.sku, p.name, p.category, p.description, p.price, p.unit, p.rx_required, p.rental, p.stock],
    );
  }
}

// ── Deterministic pseudo-random numbers so the demo looks the same on every machine ──
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLACES = {
  jayanagar: { city: 'Bengaluru', area: 'Jayanagar 4th Block', lat: 12.925, lng: 77.5938 },
  indiranagar: { city: 'Bengaluru', area: 'Indiranagar', lat: 12.9784, lng: 77.6408 },
  koramangala: { city: 'Bengaluru', area: 'Koramangala', lat: 12.9352, lng: 77.6245 },
  malleshwaram: { city: 'Bengaluru', area: 'Malleshwaram', lat: 13.0035, lng: 77.5709 },
  whitefield: { city: 'Bengaluru', area: 'Whitefield', lat: 12.9698, lng: 77.75 },
  hsr: { city: 'Bengaluru', area: 'HSR Layout', lat: 12.9116, lng: 77.6474 },
  basavanagudi: { city: 'Bengaluru', area: 'Basavanagudi', lat: 12.9416, lng: 77.5736 },
  banjara: { city: 'Hyderabad', area: 'Banjara Hills', lat: 17.4156, lng: 78.4347 },
  kukatpally: { city: 'Hyderabad', area: 'Kukatpally', lat: 17.4948, lng: 78.3996 },
  secunderabad: { city: 'Hyderabad', area: 'Secunderabad', lat: 17.4399, lng: 78.4983 },
  gachibowli: { city: 'Hyderabad', area: 'Gachibowli', lat: 17.4401, lng: 78.3489 },
  ameerpet: { city: 'Hyderabad', area: 'Ameerpet', lat: 17.4375, lng: 78.4482 },
};

const PROFESSIONALS = [
  { key: 'ananya', name: 'Dr. Ananya Rao', kind: 'doctor', specialization: 'General Medicine', qualification: 'MBBS, MD (Internal Medicine)', exp: 11, place: 'koramangala', phone: '9845012301' },
  { key: 'suresh', name: 'Dr. Suresh Kumar', kind: 'doctor', specialization: 'Geriatric Medicine', qualification: 'MBBS, MD (Geriatrics)', exp: 18, place: 'basavanagudi', phone: '9845012302' },
  { key: 'kavitha', name: 'Dr. Kavitha Nair', kind: 'doctor', specialization: 'Pediatrics', qualification: 'MBBS, DCH', exp: 9, place: 'indiranagar', phone: '9845012303' },
  { key: 'rahul', name: 'Dr. Rahul Mehta', kind: 'doctor', specialization: 'Cardiology', qualification: 'MBBS, MD, DM (Cardiology)', exp: 14, place: 'whitefield', phone: '9845012304' },
  { key: 'mary', name: 'Mary Joseph', kind: 'nurse', specialization: 'Critical & wound care', qualification: 'B.Sc Nursing, RN', exp: 12, place: 'jayanagar', phone: '9845012305' },
  { key: 'deepa', name: 'Deepa Srinivas', kind: 'nurse', specialization: 'Geriatric nursing', qualification: 'GNM, RN', exp: 7, place: 'indiranagar', phone: '9845012306' },
  { key: 'karthik', name: 'Karthik Reddy', kind: 'physio', specialization: 'Neuro & orthopaedic rehab', qualification: 'BPT, MPT (Neuro)', exp: 8, place: 'hsr', phone: '9845012307' },
  { key: 'lakshmamma', name: 'Lakshmamma Gowda', kind: 'caregiver', specialization: 'Elder companionship', qualification: 'Certified Geriatric Care Assistant', exp: 10, place: 'malleshwaram', phone: '9845012308' },
  { key: 'ravi', name: 'Ravi Shankar', kind: 'caregiver', specialization: 'Bedridden patient care', qualification: 'Certified Patient Care Assistant', exp: 5, place: 'indiranagar', phone: '9845012309' },
  { key: 'naveen', name: 'Naveen Prakash', kind: 'lab_tech', specialization: 'Phlebotomy & ECG', qualification: 'DMLT', exp: 6, place: 'jayanagar', phone: '9845012310', org: 'greenleaf' },
  { key: 'swift', name: 'Swift Ambulance Services', kind: 'ambulance', specialization: 'ALS ambulance', qualification: 'Advanced Life Support', exp: 9, place: 'koramangala', phone: '9845012311', vehicle: 'KA-01-AB-1234' },
  { key: 'farhan', name: 'Dr. Farhan Ali', kind: 'doctor', specialization: 'Geriatric Medicine', qualification: 'MBBS, MD (Geriatrics)', exp: 15, place: 'ameerpet', phone: '9849012312' },
  { key: 'sneha', name: 'Dr. Sneha Reddy', kind: 'doctor', specialization: 'General Medicine', qualification: 'MBBS, MD', exp: 8, place: 'banjara', phone: '9849012313' },
  { key: 'padma', name: 'Padma Latha', kind: 'nurse', specialization: 'Post-operative care', qualification: 'B.Sc Nursing, RN', exp: 10, place: 'kukatpally', phone: '9849012314' },
  { key: 'arvind', name: 'Arvind Varma', kind: 'physio', specialization: 'Joint replacement rehab', qualification: 'BPT, MPT (Ortho)', exp: 9, place: 'kukatpally', phone: '9849012315' },
  { key: 'saritha', name: 'Saritha Kumari', kind: 'caregiver', specialization: 'Dementia care', qualification: 'Certified Geriatric Care Assistant', exp: 6, place: 'secunderabad', phone: '9849012316' },
  { key: 'imran', name: 'Imran Shaikh', kind: 'lab_tech', specialization: 'Phlebotomy', qualification: 'DMLT', exp: 4, place: 'secunderabad', phone: '9849012317' },
  { key: 'lifeline', name: 'LifeLine Ambulance Hyderabad', kind: 'ambulance', specialization: 'BLS & ALS ambulance', qualification: 'Advanced Life Support', exp: 12, place: 'ameerpet', phone: '9849012318', vehicle: 'TS-09-EA-4455' },
  { key: 'nikhil', name: 'Dr. Nikhil Jain', kind: 'doctor', specialization: 'Pulmonology', qualification: 'MBBS, MD (Respiratory Medicine)', exp: 6, place: 'gachibowli', phone: '9849012319', unverified: true },
];

const PARTNERS = [
  { key: 'greenleaf', kind: 'lab', name: 'Greenleaf Diagnostics', login: 'lab', contact: 'Greenleaf lab desk', phone: '8041230101', city: 'Bengaluru', commission: 15 },
  { key: 'tulsi', kind: 'pharmacy', name: 'Tulsi Pharmacy', login: 'pharmacy', contact: 'Tulsi Pharmacy counter', phone: '8041230102', city: 'Bengaluru', commission: 12 },
  { key: 'carewheels', kind: 'supplier', name: 'CareWheels Medical Supplies', login: 'supplier', contact: 'CareWheels dispatch', phone: '8041230103', city: 'Bengaluru', commission: 10 },
  { key: 'northstar', kind: 'corporate', name: 'Northstar Technologies', login: 'corporate', contact: 'Northstar HR wellness desk', phone: '8041230104', city: 'Bengaluru', commission: 0 },
  { key: 'banyan', kind: 'insurer', name: 'Banyan Health Insurance', login: 'insurer', contact: 'Banyan claims desk', phone: '2241230105', city: 'Mumbai', commission: 0 },
];

const PATIENTS = [
  { key: 'kamala', name: 'Kamala Iyer', gender: 'female', dob: '1951-03-14', place: 'jayanagar', house: '14, 9th Main Road', phone: '9886011001', blood: 'B+', conditions: ['Hypertension', 'Type 2 Diabetes'], allergies: 'Sulfa drugs', mobility: 'independent', insurer: 'banyan', policy: 'BHI-SC-2291-4410', plan: 'gold', planMonthsAgo: 4, device: 'CareBand Pro wristband', profile: { sys: 136, sysDrift: 0.55, hr: 76, glu: 175, spo2: 97, sleep: 6.4 }, adherence: 0.83 },
  { key: 'ramesh', name: 'Ramesh Rao', gender: 'male', dob: '1957-08-02', place: 'kukatpally', house: 'Flat 302, Sri Sai Residency, KPHB Colony', phone: '9886011002', blood: 'O+', conditions: ['Post knee replacement', 'Hypertension'], allergies: null, mobility: 'needs_support', plan: 'silver', planMonthsAgo: 2, profile: { sys: 132, sysDrift: -0.1, hr: 74, glu: 110, spo2: 97, sleep: 6.8 }, adherence: 0.93 },
  { key: 'sushila', name: 'Sushila Menon', gender: 'female', dob: '1944-11-20', place: 'indiranagar', house: '7, 12th Cross, HAL 2nd Stage', phone: '9886011003', blood: 'A+', conditions: ['Heart failure', 'Atrial fibrillation', 'Bedridden'], allergies: 'Penicillin', mobility: 'bedridden', plan: 'platinum', planMonthsAgo: 5, device: 'SafeStep fall sensor', careManager: 'deepa', profile: { sys: 128, sysDrift: 0.1, hr: 92, glu: 118, spo2: 93, sleep: 5.8 }, adherence: 0.9 },
  { key: 'abdul', name: 'Abdul Khader', gender: 'male', dob: '1960-01-10', place: 'secunderabad', house: '2-1-45, Marredpally', phone: '9886011004', blood: 'AB+', conditions: ['COPD', 'Hypertension'], allergies: null, mobility: 'independent', profile: { sys: 142, sysDrift: 0.05, hr: 84, glu: 120, spo2: 93, sleep: 6.0 }, adherence: 0.71 },
  { key: 'lakshmi', name: 'Lakshmi Devi', gender: 'female', dob: '1949-06-05', place: 'malleshwaram', house: '33, 15th Cross, Malleshwaram', phone: '9886011005', blood: 'O-', conditions: ['Osteoarthritis', 'Mild memory impairment'], allergies: null, mobility: 'needs_support', plan: 'silver', sponsor: 'northstar', planMonthsAgo: 1, profile: { sys: 130, sysDrift: 0, hr: 72, glu: 105, spo2: 97, sleep: 7.0 }, adherence: 0.78 },
  { key: 'joseph', name: 'Joseph Thomas', gender: 'male', dob: '1953-09-30', place: 'whitefield', house: 'Villa 21, Prestige Ozone', phone: '9886011006', blood: 'B-', conditions: ["Parkinson's disease", 'Type 2 Diabetes'], allergies: null, mobility: 'needs_support', device: 'CareBand Pro wristband', profile: { sys: 126, sysDrift: 0, hr: 78, glu: 190, spo2: 96, sleep: 6.2 }, adherence: 0.88 },
  { key: 'farida', name: 'Farida Begum', gender: 'female', dob: '1955-04-18', place: 'banjara', house: '8-2-293, Road No. 12', phone: '9886011007', blood: 'A-', conditions: ['Hypertension', 'Hypothyroidism'], allergies: null, mobility: 'independent', profile: { sys: 138, sysDrift: 0.2, hr: 75, glu: 112, spo2: 98, sleep: 6.9 }, adherence: 0.95 },
  { key: 'gopal', name: 'Gopal Krishnan', gender: 'male', dob: '1946-12-01', place: 'hsr', house: '540, 17th Cross, Sector 4', phone: '9886011008', blood: 'O+', conditions: ['Previous stroke', 'Hypertension', 'High cholesterol'], allergies: 'Aspirin intolerance', mobility: 'needs_support', insurer: 'banyan', policy: 'BHI-SC-3375-0912', plan: 'gold', planMonthsAgo: 3, device: 'CareBand Pro wristband', profile: { sys: 148, sysDrift: 0.25, hr: 70, glu: 118, spo2: 96, sleep: 6.5 }, adherence: 0.86 },
];

const FAMILY = [
  { key: 'arjun', name: 'Arjun Iyer', patient: 'kamala', relation: 'Son', city: 'Dubai', phone: '+971501234567', email: 'arjun' },
  { key: 'priya', name: 'Priya Rao', patient: 'ramesh', relation: 'Daughter', city: 'Bengaluru', phone: '9886022002', email: 'priya' },
  { key: 'vikram', name: 'Vikram Menon', patient: 'sushila', relation: 'Son', city: 'San Jose', phone: '+14085550123', email: 'vikram' },
  { key: 'meera', name: 'Meera Iyer', patient: 'kamala', relation: 'Daughter', city: 'Pune', phone: '9886022004', email: 'meera' },
];

const MEDICATIONS = {
  kamala: [
    { name: 'Telmisartan', dosage: '40 mg · 1 tablet', times: ['08:00'], instructions: 'After breakfast' },
    { name: 'Metformin', dosage: '500 mg · 1 tablet', times: ['08:30', '20:30'], instructions: 'With meals' },
    { name: 'Atorvastatin', dosage: '10 mg · 1 tablet', times: ['21:30'], instructions: 'At bedtime' },
  ],
  ramesh: [
    { name: 'Amlodipine', dosage: '5 mg · 1 tablet', times: ['09:00'] },
    { name: 'Paracetamol', dosage: '650 mg · 1 tablet', times: ['09:00', '21:00'], instructions: 'For knee pain, after food' },
  ],
  sushila: [
    { name: 'Furosemide', dosage: '40 mg · 1 tablet', times: ['08:00'], instructions: 'Morning only' },
    { name: 'Apixaban', dosage: '2.5 mg · 1 tablet', times: ['08:00', '20:00'] },
    { name: 'Bisoprolol', dosage: '2.5 mg · 1 tablet', times: ['09:00'] },
  ],
  abdul: [
    { name: 'Tiotropium inhaler', dosage: '2 puffs', times: ['08:00'] },
    { name: 'Telmisartan', dosage: '40 mg · 1 tablet', times: ['09:00'] },
  ],
  lakshmi: [
    { name: 'Calcium + D3', dosage: '1 tablet', times: ['13:30'], instructions: 'After lunch' },
    { name: 'Donepezil', dosage: '5 mg · 1 tablet', times: ['21:00'] },
  ],
  joseph: [
    { name: 'Levodopa/Carbidopa', dosage: '100/25 mg · 1 tablet', times: ['07:00', '13:00', '19:00'], instructions: '30 min before meals' },
    { name: 'Metformin', dosage: '1000 mg · 1 tablet', times: ['08:30', '20:30'] },
  ],
  farida: [
    { name: 'Thyroxine', dosage: '75 mcg · 1 tablet', times: ['06:30'], instructions: 'Empty stomach' },
    { name: 'Amlodipine', dosage: '5 mg · 1 tablet', times: ['09:00'] },
  ],
  gopal: [
    { name: 'Clopidogrel', dosage: '75 mg · 1 tablet', times: ['09:00'] },
    { name: 'Rosuvastatin', dosage: '10 mg · 1 tablet', times: ['21:00'] },
    { name: 'Telmisartan', dosage: '40 mg · 1 tablet', times: ['09:00'] },
  ],
};

// Visit history templates: [patientKey, serviceCode, professionalKey, daysAgo, diagnosis, treatment]
const HISTORY = [
  ['kamala', 'doc-geriatric', 'suresh', 52, 'Hypertension with suboptimal control; diabetes stable.', 'Medication review, telmisartan continued, diet counselling.'],
  ['kamala', 'nurse-healthcheck', 'mary', 38, 'Routine check — BP 142/88, FBS 168.', 'Vitals recorded, foot examination normal.'],
  ['kamala', 'diag-diabetes', 'naveen', 31, 'HbA1c 7.6% — above target.', 'Sample collected; report shared with Dr. Suresh.'],
  ['kamala', 'doc-geriatric', 'suresh', 21, 'Diabetes control improving; BP still above target.', 'Metformin timing adjusted; follow-up in 3 weeks.'],
  ['kamala', 'nurse-healthcheck', 'mary', 9, 'Routine check — BP 148/90.', 'Advised salt restriction; evening dose adherence discussed.'],
  ['ramesh', 'physio-post-surgery', 'arvind', 44, 'Post TKR day 21 — flexion 70°.', 'Quadriceps strengthening, gait training with walker.'],
  ['ramesh', 'physio-post-surgery', 'arvind', 37, 'Flexion 85°, pain 4/10.', 'Progressed to stair practice.'],
  ['ramesh', 'physio-post-surgery', 'arvind', 30, 'Flexion 95°, walking with stick.', 'Balance exercises added.'],
  ['ramesh', 'doc-gp', 'sneha', 16, 'Mild knee effusion, no infection.', 'Ice, elevation, paracetamol as needed.'],
  ['ramesh', 'physio-post-surgery', 'arvind', 6, 'Flexion 110°, independent walking indoors.', 'Home exercise programme updated.'],
  ['sushila', 'doc-specialist', 'rahul', 58, 'Chronic heart failure NYHA III, rate-controlled AF.', 'Diuretic dose optimised, fluid restriction 1.5 L/day.'],
  ['sushila', 'nurse-wound', 'deepa', 40, 'Grade 1 pressure area over sacrum.', 'Dressing applied, 2-hourly repositioning chart started.'],
  ['sushila', 'nurse-healthcheck', 'deepa', 26, 'Pressure area healing; mild ankle oedema.', 'Weight monitoring advised.'],
  ['sushila', 'doc-geriatric', 'suresh', 12, 'Fall from bed — no fracture; AF stable.', 'Bed rails installed, physiotherapy for transfers recommended.'],
  ['sushila', 'nurse-healthcheck', 'deepa', 4, 'Stable; appetite reduced, low mood.', 'Encouraged family calls; dietitian referral.'],
  ['abdul', 'doc-gp', 'sneha', 70, 'COPD exacerbation, mild.', 'Nebulisation, short steroid course.'],
  ['abdul', 'doc-gp', 'sneha', 25, 'COPD stable; BP 146/92.', 'Inhaler technique reviewed.'],
  ['lakshmi', 'physio-joint', 'karthik', 33, 'Bilateral knee OA, pain 6/10.', 'TENS, strengthening exercises.'],
  ['lakshmi', 'senior-companion', 'lakshmamma', 18, 'Companion visit — cheerful, ate well.', 'Walk in the park, memory games.'],
  ['lakshmi', 'physio-joint', 'karthik', 11, 'Pain 4/10, walking longer distances.', 'Exercise progression.'],
  ['joseph', 'doc-geriatric', 'suresh', 47, "Parkinson's — wearing-off in evenings.", 'Levodopa schedule split to three doses.'],
  ['joseph', 'diag-blood', 'naveen', 20, 'HbA1c 8.1%, lipids normal.', 'Report shared with physician.'],
  ['farida', 'doc-gp', 'sneha', 35, 'Hypothyroidism controlled; TSH 2.1.', 'Continue thyroxine.'],
  ['gopal', 'physio-stroke', 'karthik', 60, 'Left hemiparesis, power 3/5.', 'Task-oriented training.'],
  ['gopal', 'physio-stroke', 'karthik', 45, 'Power 3+/5, improved grip.', 'Fine-motor exercises added.'],
  ['gopal', 'doc-specialist', 'rahul', 28, 'Secondary stroke prevention review; BP 152/94.', 'Telmisartan added, salt restriction.'],
  ['gopal', 'physio-stroke', 'karthik', 14, 'Walking with quad cane 50 m.', 'Balance and gait training.'],
  ['gopal', 'doc-geriatric', 'suresh', 3, 'BP trending up 150s; adherence ok.', 'Home BP log reviewed; plan dose review at next visit.'],
];

// Additional older completed visits so the revenue chart spans six months.
const OLDER = [
  ['kamala', 'doc-gp', 'ananya', 150], ['kamala', 'diag-fullbody', 'naveen', 140], ['sushila', 'nurse-fullday', 'deepa', 130],
  ['sushila', 'doc-specialist', 'rahul', 120], ['gopal', 'physio-stroke', 'karthik', 110], ['gopal', 'physio-stroke', 'karthik', 100],
  ['joseph', 'doc-geriatric', 'suresh', 95], ['abdul', 'diag-ecg', 'imran', 90], ['lakshmi', 'doc-gp', 'ananya', 85],
  ['farida', 'diag-blood', 'imran', 80], ['ramesh', 'nurse-iv', 'padma', 75], ['sushila', 'nurse-catheter', 'deepa', 72],
  ['gopal', 'physio-stroke', 'karthik', 68], ['kamala', 'nurse-injection', 'mary', 65], ['joseph', 'physio-mobility', 'karthik', 62],
];

const TRIAGE_SAMPLES = [
  ['kamala', 'My mother feels dizzy since morning and her BP was 158/96', 'urgent', ['dizzy', 'high bp']],
  ['ramesh', 'Knee is swollen and painful after physiotherapy', 'soon', ['knee pain']],
  ['sushila', 'Mother has breathlessness while lying down and swollen feet', 'emergency', ['breathless']],
  ['abdul', 'Cough with fever for 2 days and wheezing', 'soon', ['fever', 'cough']],
  ['lakshmi', 'She is more confused than usual and not eating well', 'urgent', ['confused', 'not eating']],
  ['gopal', 'Feeling giddy when standing up quickly', 'urgent', ['giddy']],
  ['joseph', 'Sugar reading was 260 after lunch', 'soon', ['sugar']],
  ['farida', 'Mild fever and body pain', 'soon', ['fever', 'body pain']],
];

async function insertUser({ role, name, email, phone, city, address, lat, lng, createdDaysAgo = 200 }, hash) {
  return db.one(
    `INSERT INTO users (role, name, email, phone, password_hash, city, address, lat, lng, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() - make_interval(days => $10)) RETURNING id`,
    [role, name, email, phone, hash, city, address, lat, lng, createdDaysAgo],
  );
}

const daysAgo = (d, hour = 11, minute = 0) => {
  const date = new Date(Date.now() - d * 86_400_000);
  return zonedDateTime(zonedDateString(date, config.timezone), `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, config.timezone);
};

export async function seedDemo() {
  const rand = prng(20261025);
  const jitter = (spread) => (rand() - 0.5) * 2 * spread;
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const ids = {};

  ids.admin = (await insertUser({ role: 'admin', name: 'Operations Desk', email: 'admin@carecall.demo', phone: '8041230000', city: 'Bengaluru', address: 'CareCall HQ, Koramangala', lat: 12.9352, lng: 77.6245, createdDaysAgo: 400 }, hash)).id;

  // Fictional partner organisations, each with a portal login (password as other demo accounts).
  const orgIds = {};
  for (const o of PARTNERS) {
    const org = await db.one(
      `INSERT INTO organisations (kind, name, contact_email, phone, city, commission_pct, created_at) VALUES ($1,$2,$3,$4,$5,$6, now() - interval '200 days') RETURNING id`,
      [o.kind, o.name, `${o.login}@carecall.demo`, o.phone, o.city, o.commission],
    );
    orgIds[o.key] = org.id;
    await db.query(
      `INSERT INTO users (role, name, email, phone, password_hash, city, org_id, created_at) VALUES ('partner',$1,$2,$3,$4,$5,$6, now() - interval '200 days')`,
      [o.contact, `${o.login}@carecall.demo`, o.phone, hash, o.city, org.id],
    );
  }

  for (const p of PROFESSIONALS) {
    const place = PLACES[p.place];
    const email = `${p.key}@carecall.demo`;
    const { id } = await insertUser({ role: 'professional', name: p.name, email, phone: p.phone, city: place.city, address: place.area, lat: place.lat + jitter(0.01), lng: place.lng + jitter(0.01), createdDaysAgo: p.unverified ? 2 : 300 }, hash);
    ids[p.key] = id;
    await db.query(
      `INSERT INTO professional_profiles (user_id, kind, specialization, qualification, experience_years, languages, available, verified, service_radius_km, vehicle_number, location_updated_at, org_id)
       VALUES ($1,$2,$3,$4,$5,$6,true,$7,$8,$9, now(), $10)`,
      [id, p.kind, p.specialization, p.qualification, p.exp, place.city === 'Hyderabad' ? 'Telugu, Hindi, English, Urdu' : 'Kannada, Tamil, Hindi, English', !p.unverified, p.kind === 'ambulance' ? 30 : 20, p.vehicle ?? null, p.org ? orgIds[p.org] : null],
    );
  }

  const planIds = Object.fromEntries((await db.many('SELECT id, code FROM plans')).map((p) => [p.code, p.id]));
  const services = Object.fromEntries((await db.many('SELECT * FROM services')).map((s) => [s.code, s]));

  for (const p of PATIENTS) {
    const place = PLACES[p.place];
    const { id } = await insertUser({ role: 'patient', name: p.name, email: `${p.key}@carecall.demo`, phone: p.phone, city: place.city, address: `${p.house}, ${place.area}, ${place.city}`, lat: place.lat, lng: place.lng, createdDaysAgo: 180 }, hash);
    ids[p.key] = id;
    await db.query(
      `INSERT INTO patient_profiles (user_id, date_of_birth, gender, blood_group, conditions, allergies, emergency_contact, mobility, reminder_channels, family_code, care_manager_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, p.dob, p.gender, p.blood, p.conditions, p.allergies, null, p.mobility, ['app', 'sms', 'whatsapp'], randomCode(8), p.careManager ? ids[p.careManager] : null],
    );
    if (p.insurer) {
      await db.query('UPDATE patient_profiles SET insurer_org_id = $1, policy_number = $2 WHERE user_id = $3', [orgIds[p.insurer], p.policy, id]);
    }
    if (p.plan) {
      await db.query(
        `INSERT INTO subscriptions (patient_id, plan_id, status, payment_status, started_at, renews_at, sponsor_org_id)
         VALUES ($1,$2,'active','paid', now() - make_interval(days => $3), now() + make_interval(days => $4), $5)`,
        [id, planIds[p.plan], p.planMonthsAgo * 30, ((p.planMonthsAgo * 7) % 28) + 3, p.sponsor ? orgIds[p.sponsor] : null],
      );
    }
  }
  // Former subscription so churn appears in history.
  await db.query(
    `INSERT INTO subscriptions (patient_id, plan_id, status, payment_status, started_at, renews_at, cancelled_at)
     VALUES ($1,$2,'cancelled','paid', now() - interval '150 days', now() - interval '120 days', now() - interval '120 days')`,
    [ids.abdul, planIds.silver],
  );

  for (const f of FAMILY) {
    const { id } = await insertUser({ role: 'family', name: f.name, email: `${f.email}@carecall.demo`, phone: f.phone, city: f.city, address: null, lat: null, lng: null, createdDaysAgo: 170 }, hash);
    ids[f.key] = id;
    await db.query(`INSERT INTO family_links (family_id, patient_id, relation, created_at) VALUES ($1,$2,$3, now() - interval '160 days')`, [id, ids[f.patient], f.relation]);
    await db.query(`UPDATE patient_profiles SET emergency_contact = $1 WHERE user_id = $2 AND emergency_contact IS NULL`, [`${f.name} (${f.relation}) ${f.phone}`, ids[f.patient]]);
  }

  // Devices (keys are random and unknown — the device simulator registers its own key).
  for (const p of PATIENTS.filter((x) => x.device)) {
    await db.query(
      `INSERT INTO devices (patient_id, name, kind, key_prefix, key_hash, last_seen_at, created_at)
       VALUES ($1,$2,$3,$4,$5, now() - interval '2 hours', now() - interval '90 days')`,
      [ids[p.key], p.device, p.device.includes('fall') ? 'fall_sensor' : 'wearable', `ccd_${randomCode(8).toLowerCase()}`, randomCode(32)],
    );
  }

  // ── Vitals: 30 days. Device patients every 6 h, others daily (self / caregiver). ──
  for (const p of PATIENTS) {
    const pr = p.profile;
    const stepHours = p.device ? 6 : 24;
    const deviceId = p.device ? (await db.one('SELECT id FROM devices WHERE patient_id = $1', [ids[p.key]])).id : null;
    for (let h = 30 * 24; h >= 2; h -= stepHours) {
      const dayIndex = (30 * 24 - h) / 24;
      const sys = Math.round(pr.sys + pr.sysDrift * dayIndex + jitter(7));
      const dia = Math.round(sys * 0.62 + jitter(4));
      const morning = new Date(Date.now() - h * 3600_000).getUTCHours() < 6;
      await db.query(
        `INSERT INTO vitals (patient_id, source, device_id, heart_rate, systolic, diastolic, spo2, glucose, sleep_hours, recorded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() - make_interval(hours => $10))`,
        [
          ids[p.key],
          p.device ? 'device' : 'self',
          deviceId,
          Math.round(pr.hr + jitter(8)),
          sys,
          dia,
          Math.min(100, Math.round(pr.spo2 + jitter(1.6))),
          rand() < (p.conditions.some((c) => c.includes('Diabetes')) ? 0.6 : 0.25) ? Math.round(pr.glu + jitter(35)) : null,
          morning ? Math.round((pr.sleep + jitter(0.9)) * 10) / 10 : null,
          h,
        ],
      );
    }
  }
  // Notable events
  await db.query(`INSERT INTO vitals (patient_id, source, heart_rate, spo2, fall_detected, recorded_at) VALUES ($1,'device',104,94,true, now() - interval '12 days 3 hours')`, [ids.sushila]);
  await db.query(`INSERT INTO vitals (patient_id, source, heart_rate, systolic, diastolic, spo2, recorded_at) VALUES ($1,'device',88,166,98,97, now() - interval '95 minutes')`, [ids.kamala]);

  // ── Medications & 14 days of dose history ──
  const now = Date.now();
  for (const p of PATIENTS) {
    for (const m of MEDICATIONS[p.key] ?? []) {
      const med = await db.one(
        `INSERT INTO medications (patient_id, name, dosage, instructions, times, start_date, created_by, created_at)
         VALUES ($1,$2,$3,$4,$5, CURRENT_DATE - 60, $6, now() - interval '60 days') RETURNING id`,
        [ids[p.key], m.name, m.dosage, m.instructions ?? null, m.times, ids.suresh],
      );
      for (let d = 14; d >= 0; d--) {
        const day = zonedDateString(new Date(now - d * 86_400_000), config.timezone);
        for (const t of m.times) {
          const at = zonedDateTime(day, t, config.timezone);
          if (at.getTime() > now) continue;
          // Evening doses are missed more often — a realistic pattern the risk engine should pick up.
          const evening = Number(t.slice(0, 2)) >= 19;
          const pTaken = evening ? p.adherence - 0.08 : p.adherence + 0.04;
          const taken = rand() < pTaken;
          await db.query(
            `INSERT INTO medication_doses (medication_id, patient_id, scheduled_for, status, responded_at) VALUES ($1,$2,$3,$4,$5)`,
            [med.id, ids[p.key], at.toISOString(), taken ? 'taken' : 'missed', taken ? new Date(at.getTime() + Math.round(rand() * 40) * 60000).toISOString() : null],
          );
        }
      }
    }
  }

  // ── Completed visit history with reports + attendance ──
  const svcPrice = (code) => services[code].price_min;
  const visitInsert = async ([patientKey, code, proKey, ago, diagnosis, treatment], { report = true } = {}) => {
    const patient = PATIENTS.find((x) => x.key === patientKey);
    const place = PLACES[patient.place];
    const plan = patient.plan;
    const cat = services[code].category;
    const covered = Boolean(plan && ago < (patient.planMonthsAgo ?? 0) * 30 && ((plan !== 'silver' && cat === 'doctor') || cat === 'nursing'));
    const scheduled = daysAgo(ago, 10 + Math.floor(rand() * 7), rand() < 0.5 ? 0 : 30);
    const lateMinutes = Math.round(rand() * 22) - 6;
    const b = await db.one(
      `INSERT INTO bookings (reference, patient_id, created_by, service_id, professional_id, mode, status, urgency, scheduled_at, address, lat, lng,
         price, covered_by_plan, payment_status, distance_km, created_at, assigned_at, started_at, completed_at)
       VALUES ($1,$2,$2,$3,$4,'home','completed','routine',$5,$6,$7,$8,$9,$10,'paid',$11,
         $5::timestamptz - interval '1 day', $5::timestamptz - interval '1 day' + interval '20 seconds',
         $5::timestamptz + make_interval(mins => $12), $5::timestamptz + make_interval(mins => $12 + $13)) RETURNING id`,
      [makeReference('CC'), ids[patientKey], services[code].id, ids[proKey], scheduled.toISOString(), `${patient.house}, ${place.area}, ${place.city}`, place.lat, place.lng, covered ? 0 : svcPrice(code), covered, Math.round((2 + rand() * 9) * 10) / 10, lateMinutes, services[code].duration_minutes],
    );
    await db.query(
      `INSERT INTO attendance (booking_id, professional_id, patient_id, check_in_at, check_in_lat, check_in_lng, check_in_distance_m, check_out_at)
       VALUES ($1,$2,$3, $4::timestamptz + make_interval(mins => $5), $6, $7, $8, $4::timestamptz + make_interval(mins => $5 + $9))`,
      [b.id, ids[proKey], ids[patientKey], scheduled.toISOString(), lateMinutes, place.lat, place.lng, Math.round(rand() * 60), services[code].duration_minutes],
    );
    if (report) {
      await db.query(
        `INSERT INTO visit_reports (booking_id, patient_id, professional_id, diagnosis, treatment, prescription, advice, created_at)
         VALUES ($1,$2,$3,$4,$5,'[]',$6, $7::timestamptz + interval '1 hour')`,
        [b.id, ids[patientKey], ids[proKey], diagnosis, treatment, 'Continue current medicines. Contact CareCall if symptoms worsen.', scheduled.toISOString()],
      );
    }
    await db.query(`INSERT INTO interactions (patient_id, actor_id, kind, created_at) VALUES ($1,$2,$3,$4)`, [
      ids[patientKey], ids[proKey], cat === 'senior_living' ? 'companion_visit' : 'visit', scheduled.toISOString(),
    ]);
  };
  for (const h of HISTORY) await visitInsert(h);
  for (const [pk, code, proKey, ago] of OLDER) {
    await visitInsert([pk, code, proKey, ago, 'Routine review.', 'Assessment and advice given.']);
  }

  // ── Upcoming & in-flight visits (so every role has live work in the demo) ──
  // Future slot on day +inDays at an IST wall-clock hour; rolls to the next day if already past.
  const futureSlot = (inDays, hour) => {
    let at = daysAgo(-inDays, hour, 0);
    if (at.getTime() < Date.now() + 30 * 60000) at = new Date(at.getTime() + 86_400_000);
    return at;
  };
  const upcoming = [
    ['kamala', 'doc-geriatric', 'suresh', 0, 17, 'routine', 'Review of rising BP readings'],
    ['gopal', 'physio-stroke', 'karthik', 0, 16, 'routine', null],
    ['lakshmi', 'senior-companion', 'lakshmamma', 0, 15, 'routine', null],
    ['sushila', 'nurse-healthcheck', 'deepa', 1, 10, 'routine', null],
    ['ramesh', 'physio-post-surgery', 'arvind', 1, 11, 'routine', null],
    ['joseph', 'diag-diabetes', 'naveen', 2, 8, 'routine', null],
    ['farida', 'doc-gp', 'sneha', 1, 12, 'soon', 'Mild fever and body pain since yesterday'],
  ];
  for (const [pk, code, proKey, inDays, hour, urgency, symptoms] of upcoming) {
    const patient = PATIENTS.find((x) => x.key === pk);
    const place = PLACES[patient.place];
    const at = futureSlot(inDays, hour);
    await db.query(
      `INSERT INTO bookings (reference, patient_id, created_by, service_id, professional_id, mode, status, urgency, scheduled_at, address, lat, lng, price, symptoms, distance_km, assigned_at)
       VALUES ($1,$2,$2,$3,$4,'home','assigned',$5,$6,$7,$8,$9,$10,$11,$12, now())`,
      [makeReference('CC'), ids[pk], services[code].id, ids[proKey], urgency, at.toISOString(), `${patient.house}, ${place.area}, ${place.city}`, place.lat, place.lng, svcPrice(code), symptoms, Math.round((2 + rand() * 8) * 10) / 10],
    );
  }
  // A video consultation tomorrow and one request waiting for manual assignment.
  await db.query(
    `INSERT INTO bookings (reference, patient_id, created_by, service_id, professional_id, mode, status, urgency, scheduled_at, address, lat, lng, price, symptoms, assigned_at)
     VALUES ($1,$2,$3,$4,$5,'video','assigned','routine', $10, $6,$7,$8,$9,'Discuss latest HbA1c report', now())`,
    [makeReference('CC'), ids.joseph, ids.joseph, services['doc-geriatric'].id, ids.suresh, `Villa 21, Prestige Ozone, Whitefield, Bengaluru`, PLACES.whitefield.lat, PLACES.whitefield.lng, services['doc-geriatric'].price_min, futureSlot(1, 18).toISOString()],
  );
  await db.query(
    `INSERT INTO bookings (reference, patient_id, created_by, service_id, mode, status, urgency, scheduled_at, address, lat, lng, price, symptoms)
     VALUES ($1,$2,$2,$3,'home','requested','routine', $8, $4,$5,$6,$7,'Needs nebulisation support at home')`,
    [makeReference('CC'), ids.abdul, services['nurse-fullday'].id, '2-1-45, Marredpally, Secunderabad, Hyderabad', PLACES.secunderabad.lat, PLACES.secunderabad.lng, services['nurse-fullday'].price_min, futureSlot(1, 9).toISOString()],
  );

  // ── Alerts ──
  const alert = async (pk, type, severity, title, message, ago, status, extra = {}) =>
    db.query(
      `INSERT INTO alerts (patient_id, type, severity, status, title, message, lat, lng, acknowledged_by, acknowledged_at, resolved_by, resolved_at, resolution_note, ambulance_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now() - make_interval(mins => $15))`,
      [
        ids[pk], type, severity, status, title, message,
        PLACES[PATIENTS.find((x) => x.key === pk).place].lat, PLACES[PATIENTS.find((x) => x.key === pk).place].lng,
        status !== 'open' ? ids.admin : null, status !== 'open' ? new Date(Date.now() - (ago - 4) * 60000).toISOString() : null,
        status === 'resolved' ? ids.admin : null, status === 'resolved' ? new Date(Date.now() - (ago - 50) * 60000).toISOString() : null,
        extra.note ?? null, extra.ambulance ? ids[extra.ambulance] : null, ago,
      ],
    );
  await alert('kamala', 'high_blood_pressure', 'warning', 'High blood pressure', 'Blood pressure measured 166/98 mmHg.', 95, 'open');
  await alert('sushila', 'fall', 'critical', 'Fall detected', 'The wearable reported a fall. Check on the patient immediately.', 12 * 1440 + 180, 'resolved', { note: 'Caregiver found her on the floor beside the bed; no injury. Bed rails installed.' });
  await alert('gopal', 'sos', 'critical', 'SOS — emergency help requested', 'Panic button pressed. Address: 540, 17th Cross, Sector 4, HSR Layout.', 26 * 1440, 'resolved', { ambulance: 'swift', note: 'Transient giddiness; ambulance crew assessed, no hospitalisation needed.' });
  await alert('abdul', 'low_oxygen', 'warning', 'Low oxygen level', 'SpO₂ dropped to 90%.', 6 * 1440, 'resolved', { note: 'Inhaler taken; SpO₂ recovered to 95%.' });
  await alert('joseph', 'missed_medication', 'warning', 'Missed medicine', 'Levodopa/Carbidopa not marked as taken.', 2 * 1440, 'resolved', { note: 'Wife confirmed dose was taken late.' });
  await alert('kamala', 'high_blood_pressure', 'warning', 'High blood pressure', 'Blood pressure measured 162/96 mmHg.', 9 * 1440, 'resolved', { note: 'Rechecked after rest: 148/88.' });

  // ── Triage history (feeds disease-trend insights) ──
  for (const [i, [pk, text, urgency, matched]] of TRIAGE_SAMPLES.entries()) {
    const askedBy = FAMILY.find((f) => f.patient === pk);
    await db.query(
      `INSERT INTO triage_sessions (patient_id, asked_by, input, engine, urgency, result, created_at)
       VALUES ($1,$2,$3,'rules',$4,$5, now() - make_interval(days => $6))`,
      [ids[pk], askedBy ? ids[askedBy.key] : ids[pk], text, urgency, JSON.stringify({ urgency, matchedSymptoms: matched, reasons: [], careSteps: [] }), 3 + i * 6],
    );
  }

  // ── Interactions: Kamala's family is very present; Sushila's contact has dropped off ──
  for (let d = 1; d <= 13; d += 2) {
    await db.query(`INSERT INTO interactions (patient_id, actor_id, kind, duration_minutes, created_at) VALUES ($1,$2,'video_call',$3, now() - make_interval(days => $4))`, [ids.kamala, ids.arjun, 15 + d, d]);
  }
  await db.query(`INSERT INTO interactions (patient_id, actor_id, kind, created_at) VALUES ($1,$2,'family_checkin', now() - interval '2 days')`, [ids.kamala, ids.meera]);
  await db.query(`INSERT INTO interactions (patient_id, actor_id, kind, created_at) VALUES ($1,$2,'family_checkin', now() - interval '3 days')`, [ids.ramesh, ids.priya]);
  await db.query(`INSERT INTO interactions (patient_id, actor_id, kind, duration_minutes, created_at) VALUES ($1,$2,'video_call',20, now() - interval '19 days')`, [ids.sushila, ids.vikram]);

  // ── Care notes ──
  const notes = [
    ['sushila', 'deepa', 'mood', 'low', 'Quiet today, said she misses her son. Ate half of lunch.', 4],
    ['sushila', 'ravi', 'mobility', null, 'Repositioned every 2 hours; sacral area intact.', 2],
    ['sushila', 'ravi', 'meal', 'withdrawn', 'Refused evening snack, did not want to talk.', 1],
    ['lakshmi', 'lakshmamma', 'mood', 'good', 'Enjoyed the walk and sang old film songs.', 18],
    ['gopal', 'karthik', 'mobility', 'good', 'Walked 50 m with quad cane, minimal assistance.', 14],
    ['kamala', 'mary', 'medication', 'okay', 'Pill organiser refilled; reminded about evening Metformin.', 9],
  ];
  for (const [pk, author, category, mood, note, ago] of notes) {
    await db.query(`INSERT INTO care_notes (patient_id, author_id, category, mood, note, created_at) VALUES ($1,$2,$3,$4,$5, now() - make_interval(days => $6))`, [ids[pk], ids[author], category, mood, note, ago]);
  }

  // ── Store orders ──
  const prod = Object.fromEntries((await db.many('SELECT id, sku, name, price, unit, rental, rx_required FROM products')).map((p) => [p.sku, p]));
  const order = async (pk, placedBy, items, status, ago) => {
    const lines = items.map(([sku, quantity]) => ({ productId: prod[sku].id, sku, name: prod[sku].name, unit: prod[sku].unit, price: prod[sku].price, quantity, rental: prod[sku].rental, rxRequired: prod[sku].rx_required, lineTotal: prod[sku].price * quantity }));
    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
    const fee = subtotal >= 499 ? 0 : 40;
    const patient = PATIENTS.find((x) => x.key === pk);
    await db.query(
      `INSERT INTO orders (reference, patient_id, placed_by, items, subtotal, delivery_fee, total, address, status, created_at, updated_at, partner_org_id, payment_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() - make_interval(days => $10), now() - make_interval(days => $10) + interval '6 hours', $11, $12)`,
      [makeReference('OR'), ids[pk], ids[placedBy], JSON.stringify(lines), subtotal, fee, subtotal + fee, `${patient.house}, ${PLACES[patient.place].area}`, status, ago,
        PLACES[patient.place].city === 'Bengaluru' ? orgIds[items[0][0].startsWith('MED-') ? 'tulsi' : 'carewheels'] : null, status === 'delivered' ? 'paid' : 'due'],
    );
  };
  await order('sushila', 'vikram', [['RENT-BED', 1], ['RENT-WC', 1]], 'delivered', 100);
  await order('kamala', 'arjun', [['EQ-BPM', 1], ['EQ-GLUCO', 1]], 'delivered', 45);
  await order('gopal', 'gopal', [['MED-CALC', 2], ['MED-VITD', 1]], 'delivered', 12);
  await order('ramesh', 'priya', [['EQ-WALKER', 1]], 'out_for_delivery', 1);
  await order('lakshmi', 'lakshmi', [['MED-PCM650', 2], ['MED-ORS', 1]], 'placed', 0);
  await order('sushila', 'vikram', [['RENT-MONITOR', 1]], 'delivered', 3);

  // ── Home ICU: Sushila is on home oxygen with monitoring after a heart-failure admission ──
  await db.query(
    `INSERT INTO icu_episodes (patient_id, status, care_level, equipment, doctor_id, nurse_id, vitals_every_minutes, notes, created_by, created_at, activated_at)
     VALUES ($1,'active','oxygen',$2,$3,$4,360,$5,$6, now() - interval '4 days', now() - interval '3 days')`,
    [ids.sushila, ['oxygen_concentrator', 'multipara_monitor', 'hospital_bed'], ids.rahul, ids.deepa,
      'Post heart-failure admission. Oxygen 2 L/min to keep SpO2 at or above 92%. Daily weight; fluid restriction 1.5 L.', ids.admin],
  );
}

export async function seedIfEmpty() {
  await seedCatalog();
  const users = await db.one('SELECT count(*)::int AS n FROM users');
  // Demo data is on by default in development and OFF in production unless SEED_DEMO=true,
  // so a production deployment never ships accounts with a published password.
  const wantDemo = process.env.SEED_DEMO ? process.env.SEED_DEMO === 'true' : !config.isProduction;
  if (users.n === 0 && wantDemo && !config.isTest) {
    console.log('Empty database — loading demo data (set SEED_DEMO=false to skip)…');
    await seedDemo();
    console.log(`Demo data ready. Sign in with any *@carecall.demo account, password: ${DEMO_PASSWORD}`);
  }
  if (!config.isTest) await ensureBootstrapAdmin();
}

/**
 * First admin from environment variables, for hosts without a shell (Render's free plan).
 * Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters). The account is created once; later
 * restarts never change it, so remove ADMIN_PASSWORD from the host after the first sign-in.
 */
export async function ensureBootstrapAdmin(env = process.env) {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.ADMIN_PASSWORD;
  if (!email || !password) return null;
  if (password.length < 12) {
    console.warn('ADMIN_PASSWORD must be at least 12 characters; first admin not created.');
    return null;
  }
  const existing = await db.one('SELECT id FROM users WHERE email = $1', [email]);
  if (existing) return null;
  const hash = await bcrypt.hash(password, 12);
  const row = await db.one(`INSERT INTO users (role, name, email, password_hash) VALUES ('admin', $1, $2, $3) RETURNING id`, [
    env.ADMIN_NAME?.trim() || 'Operations Desk',
    email,
    hash,
  ]);
  console.log(`Created the first admin account ${email}.`);
  return row.id;
}

// CLI: node src/db/seed.js [--reset]
async function cli() {
  const reset = process.argv.includes('--reset');
  if (reset && config.databaseUrl) {
    console.error('Refusing to reset a remote PostgreSQL database from the CLI. Drop the tables manually if you really mean it.');
    return 1;
  }
  if (reset) {
    // The embedded database is single-process: wiping it under a running server corrupts both.
    // Probe a few times so a dev server that is mid-restart (node --watch) is still detected.
    let running = false;
    for (let i = 0; i < 4 && !running; i++) {
      running = await fetch(`http://localhost:${config.port}/api/health`, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);
      if (!running) await new Promise((r) => setTimeout(r, 750));
    }
    if (running) {
      console.error(`The API is running on port ${config.port}. Stop it before resetting the database.`);
      return 1;
    }
    fs.rmSync(config.dataDir, { recursive: true, force: true });
  }
  await initDb();
  await seedIfEmpty();
  await closeDb();
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await cli();
}
