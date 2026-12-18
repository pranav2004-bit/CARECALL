/**
 * Reference catalogue. Prices for doctor visits, nursing and care packages come straight
 * from the CareCall pilot brief; diagnostics, physiotherapy, senior-living and store prices
 * are not in the brief and are set to typical Indian metro rates (see docs/ASSUMPTIONS.md).
 */
export const SERVICES = [
  // Home doctor visits (brief §2)
  { code: 'doc-gp', category: 'doctor', name: 'General Physician Visit', description: 'Home consultation for fever, infections, BP, sugar and everyday health concerns.', price_min: 499, price_max: 999, professional_kind: 'doctor', preferred_specialization: 'General', duration_minutes: 45, video_available: true },
  { code: 'doc-specialist', category: 'doctor', name: 'Specialist Visit', description: 'Cardiologist, neurologist, orthopaedic, pulmonologist or other specialist at home.', price_min: 999, price_max: 2999, professional_kind: 'doctor', preferred_specialization: null, duration_minutes: 60, video_available: true },
  { code: 'doc-pediatric', category: 'doctor', name: 'Pediatric Visit', description: 'Child specialist consultation at home — no waiting rooms for little ones.', price_min: 799, price_max: 1499, professional_kind: 'doctor', preferred_specialization: 'Pediatric', duration_minutes: 45, video_available: true },
  { code: 'doc-geriatric', category: 'doctor', name: 'Geriatric Doctor Visit', description: 'Elder-care specialist reviewing multiple conditions, medicines, memory and mobility.', price_min: 999, price_max: 1999, professional_kind: 'doctor', preferred_specialization: 'Geriatric', duration_minutes: 60, video_available: true },
  // Home nursing (brief §2)
  { code: 'nurse-injection', category: 'nursing', name: 'Injection Administration', description: 'IM / IV / subcutaneous injections including insulin, given by a registered nurse.', price_min: 299, professional_kind: 'nurse', duration_minutes: 30 },
  { code: 'nurse-wound', category: 'nursing', name: 'Wound Dressing', description: 'Surgical wounds, diabetic ulcers and bed sores cleaned and dressed hygienically.', price_min: 499, professional_kind: 'nurse', duration_minutes: 45 },
  { code: 'nurse-catheter', category: 'nursing', name: 'Catheter Care', description: 'Catheter insertion, change and care with infection-prevention checks.', price_min: 799, professional_kind: 'nurse', duration_minutes: 45 },
  { code: 'nurse-iv', category: 'nursing', name: 'IV Fluid Services', description: 'Prescribed IV fluids and infusions administered and monitored at home.', price_min: 999, professional_kind: 'nurse', duration_minutes: 120 },
  { code: 'nurse-fullday', category: 'nursing', name: 'Full Day Nurse', description: '12-hour trained nurse for post-hospital recovery or high-dependency care.', price_min: 2500, professional_kind: 'nurse', duration_minutes: 720 },
  { code: 'nurse-monthly', category: 'nursing', name: 'Monthly Nurse Support', description: 'Dedicated nurse for a month, scheduled around your needs. Final quote after assessment.', price_min: 25000, price_note: '+', professional_kind: 'nurse', duration_minutes: 720 },
  { code: 'nurse-healthcheck', category: 'nursing', name: 'Home Health Check', description: 'Nurse records BP, sugar, SpO₂, weight and reviews medicines — the weekly check in Silver Care.', price_min: 399, professional_kind: 'nurse', duration_minutes: 30 },
  // Home diagnostics (brief §2 — prices assumed)
  { code: 'diag-blood', category: 'diagnostics', name: 'Blood Tests', description: 'Home sample collection for CBC, lipid, thyroid, kidney and liver panels.', price_min: 399, price_note: 'onwards', professional_kind: 'lab_tech', duration_minutes: 20 },
  { code: 'diag-ecg', category: 'diagnostics', name: 'ECG at Home', description: '12-lead ECG recorded at home and reported by a cardiologist.', price_min: 599, professional_kind: 'lab_tech', duration_minutes: 30 },
  { code: 'diag-urine', category: 'diagnostics', name: 'Urine Tests', description: 'Routine and culture urine tests collected from home.', price_min: 199, professional_kind: 'lab_tech', duration_minutes: 15 },
  { code: 'diag-diabetes', category: 'diagnostics', name: 'Diabetes Monitoring', description: 'Fasting / PP sugar and HbA1c with a trend report for your doctor.', price_min: 349, professional_kind: 'lab_tech', duration_minutes: 20 },
  { code: 'diag-bp', category: 'diagnostics', name: 'BP Monitoring', description: 'Validated BP measurement with a 7-day home-monitoring plan.', price_min: 199, professional_kind: 'lab_tech', duration_minutes: 20 },
  { code: 'diag-fullbody', category: 'diagnostics', name: 'Full Body Checkup', description: '70+ parameters including heart, kidney, liver, thyroid, vitamins and diabetes.', price_min: 1999, professional_kind: 'lab_tech', duration_minutes: 30 },
  // Physiotherapy at home / Rehabilitation Center (brief §2, §10 — prices assumed)
  { code: 'physio-stroke', category: 'physio', name: 'Stroke Recovery', description: 'Neuro-rehabilitation to rebuild strength, balance and daily-living skills.', price_min: 899, professional_kind: 'physio', duration_minutes: 60, video_available: false },
  { code: 'physio-joint', category: 'physio', name: 'Joint Pain Therapy', description: 'Knee, back, neck and shoulder pain relief with guided exercise.', price_min: 699, professional_kind: 'physio', duration_minutes: 45 },
  { code: 'physio-post-surgery', category: 'physio', name: 'Post-Surgery Rehabilitation', description: 'Recovery after knee/hip replacement, fractures and spine surgery.', price_min: 899, professional_kind: 'physio', duration_minutes: 60 },
  { code: 'physio-sports', category: 'physio', name: 'Sports Recovery', description: 'Sprains, ligament injuries and return-to-activity programmes.', price_min: 799, professional_kind: 'physio', duration_minutes: 45 },
  { code: 'physio-mobility', category: 'physio', name: 'Senior Mobility Programme', description: 'Balance and strength training that reduces fall risk for seniors.', price_min: 699, professional_kind: 'physio', duration_minutes: 45 },
  // CareCall Senior Living Support (brief §10 — prices assumed)
  { code: 'senior-checkin', category: 'senior_living', name: 'Daily Check-In Visit', description: 'A caregiver drops in to check wellbeing, meals, medicines and the home.', price_min: 299, professional_kind: 'caregiver', duration_minutes: 30 },
  { code: 'senior-companion', category: 'senior_living', name: 'Companion Services', description: 'Four hours of company — conversation, walks, errands and appointments.', price_min: 599, professional_kind: 'caregiver', duration_minutes: 240 },
  { code: 'senior-meal', category: 'senior_living', name: 'Meal Monitoring', description: 'Meal preparation support and diet tracking for diabetic or cardiac diets.', price_min: 399, professional_kind: 'caregiver', duration_minutes: 90 },
  { code: 'senior-wellness', category: 'senior_living', name: 'Emotional Wellness Session', description: 'Gentle conversation, memory games and mood check with a trained caregiver.', price_min: 499, professional_kind: 'caregiver', duration_minutes: 60, video_available: true },
  // CareCall Home ICU (brief §10 — prices assumed; the full set-up is quoted after assessment)
  { code: 'icu-assessment', category: 'icu', name: 'Home ICU Assessment', description: 'A critical-care doctor assesses the patient and home, and plans oxygen, ventilator or monitoring support.', price_min: 2500, professional_kind: 'doctor', preferred_specialization: 'Critical Care', duration_minutes: 90 },
  { code: 'icu-nurse-day', category: 'icu', name: 'ICU Nurse — 24 hours', description: 'An ICU-trained nurse for round-the-clock care: ventilator and oxygen management, hourly vitals, suction and IV lines.', price_min: 6000, price_note: 'per day', professional_kind: 'nurse', preferred_specialization: 'Critical', duration_minutes: 1440 },
].map((s, i) => ({ price_max: null, price_note: null, preferred_specialization: null, video_available: false, ...s, sort_order: i }));

export const PLANS = [
  {
    code: 'silver',
    name: 'Silver Care',
    price_monthly: 2999,
    tagline: 'Gentle everyday oversight',
    features: ['Weekly home health check by a nurse', 'Medicine reminders by call, SMS, WhatsApp & app', 'AI health monitoring with family alerts'],
    allowances: { nursing: 4 },
    includes_ambulance: false,
    includes_care_manager: false,
  },
  {
    code: 'gold',
    name: 'Gold Care',
    price_monthly: 4999,
    tagline: 'Doctor and nurse on call',
    features: ['2 doctor home visits every month', '4 nurse assistance visits every month', 'Priority emergency support', 'Everything in Silver Care'],
    allowances: { doctor: 2, nursing: 4 },
    includes_ambulance: false,
    includes_care_manager: false,
  },
  {
    code: 'platinum',
    name: 'Platinum Care',
    price_monthly: 9999,
    tagline: 'A dedicated team around them',
    features: ['Dedicated care manager', 'Unlimited health monitoring', 'Emergency ambulance access', '4 doctor & 8 nurse visits every month', 'Everything in Gold Care'],
    allowances: { doctor: 4, nursing: 8 },
    includes_ambulance: true,
    includes_care_manager: true,
  },
].map((p, i) => ({ ...p, sort_order: i }));

export const PRODUCTS = [
  { sku: 'MED-AML5', name: 'Amlodipine 5 mg', category: 'medicine', description: 'Blood-pressure tablet. Strip of 15.', price: 38, unit: 'strip', rx_required: true, stock: 200 },
  { sku: 'MED-MET500', name: 'Metformin 500 mg', category: 'medicine', description: 'Diabetes tablet. Strip of 20.', price: 42, unit: 'strip', rx_required: true, stock: 200 },
  { sku: 'MED-ATOR10', name: 'Atorvastatin 10 mg', category: 'medicine', description: 'Cholesterol tablet. Strip of 15.', price: 96, unit: 'strip', rx_required: true, stock: 150 },
  { sku: 'MED-TEL40', name: 'Telmisartan 40 mg', category: 'medicine', description: 'Blood-pressure tablet. Strip of 15.', price: 74, unit: 'strip', rx_required: true, stock: 150 },
  { sku: 'MED-PCM650', name: 'Paracetamol 650 mg', category: 'medicine', description: 'Fever and pain relief. Strip of 15.', price: 32, unit: 'strip', rx_required: false, stock: 300 },
  { sku: 'MED-ORS', name: 'ORS Sachets (pack of 10)', category: 'medicine', description: 'WHO-formula oral rehydration salts.', price: 120, unit: 'pack', rx_required: false, stock: 120 },
  { sku: 'MED-VITD', name: 'Vitamin D3 60K', category: 'medicine', description: 'Weekly vitamin D supplement. 4 capsules.', price: 135, unit: 'pack', rx_required: false, stock: 100 },
  { sku: 'MED-CALC', name: 'Calcium + D3 Tablets', category: 'medicine', description: 'Bone health for seniors. Bottle of 30.', price: 210, unit: 'bottle', rx_required: false, stock: 90 },
  { sku: 'EQ-BPM', name: 'Digital BP Monitor', category: 'equipment', description: 'Upper-arm automatic monitor with large display.', price: 1899, unit: 'unit', rx_required: false, stock: 25 },
  { sku: 'EQ-GLUCO', name: 'Glucometer Kit', category: 'equipment', description: 'Meter with 25 strips and lancets.', price: 999, unit: 'kit', rx_required: false, stock: 30 },
  { sku: 'EQ-OXI', name: 'Pulse Oximeter', category: 'equipment', description: 'Fingertip SpO₂ and pulse monitor.', price: 799, unit: 'unit', rx_required: false, stock: 40 },
  { sku: 'EQ-WALKER', name: 'Folding Walker', category: 'equipment', description: 'Lightweight aluminium walker with height adjustment.', price: 1450, unit: 'unit', rx_required: false, stock: 15 },
  { sku: 'RENT-BED', name: 'Hospital Bed (rental)', category: 'equipment', description: 'Semi-fowler bed with mattress. Delivered and installed. Per month.', price: 3500, unit: 'month', rx_required: false, rental: true, stock: 8 },
  { sku: 'RENT-O2', name: 'Oxygen Concentrator 5L (rental)', category: 'equipment', description: 'Home oxygen concentrator with nasal cannula. Per month.', price: 4500, unit: 'month', rx_required: true, rental: true, stock: 6 },
  { sku: 'RENT-BIPAP', name: 'BiPAP Ventilator (rental)', category: 'equipment', description: 'Non-invasive ventilator with mask and humidifier, set up by our ICU team. Per month.', price: 18000, unit: 'month', rx_required: true, rental: true, stock: 3 },
  { sku: 'RENT-MONITOR', name: 'Multipara Patient Monitor (rental)', category: 'equipment', description: 'ECG, SpO₂, NIBP and temperature monitor for Home ICU. Per month.', price: 6500, unit: 'month', rx_required: false, rental: true, stock: 4 },
  { sku: 'RENT-WC', name: 'Wheelchair (rental)', category: 'equipment', description: 'Foldable wheelchair with brakes. Per month.', price: 900, unit: 'month', rx_required: false, rental: true, stock: 12 },
].map((p) => ({ rental: false, ...p }));
