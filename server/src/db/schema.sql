-- CareCall AI — PostgreSQL schema.
-- Idempotent: safe to run on every boot.

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role          text NOT NULL CHECK (role IN ('patient','family','professional','admin')),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,
  phone         text,
  password_hash text NOT NULL,
  city          text,
  address       text,
  lat           double precision,
  lng           double precision,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz
);

CREATE TABLE IF NOT EXISTS patient_profiles (
  user_id            uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  date_of_birth      date,
  gender             text,
  blood_group        text,
  conditions         text[] NOT NULL DEFAULT '{}',
  allergies          text,
  emergency_contact  text,
  mobility           text,
  reminder_channels  text[] NOT NULL DEFAULT '{app,sms}',
  family_code        text UNIQUE,
  care_manager_id    uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS family_links (
  family_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relation    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, patient_id)
);

CREATE TABLE IF NOT EXISTS professional_profiles (
  user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('doctor','nurse','physio','caregiver','lab_tech','ambulance')),
  specialization   text,
  qualification    text,
  experience_years int NOT NULL DEFAULT 0,
  languages        text,
  available        boolean NOT NULL DEFAULT true,
  verified         boolean NOT NULL DEFAULT false,
  service_radius_km int NOT NULL DEFAULT 15,
  vehicle_number   text,
  location_updated_at timestamptz
);

CREATE TABLE IF NOT EXISTS services (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code              text NOT NULL UNIQUE,
  category          text NOT NULL,
  name              text NOT NULL,
  description       text NOT NULL,
  price_min         int NOT NULL,
  price_max         int,
  price_note        text,
  professional_kind text NOT NULL,
  preferred_specialization text,
  duration_minutes  int NOT NULL DEFAULT 60,
  video_available   boolean NOT NULL DEFAULT false,
  sort_order        int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS plans (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE,
  name          text NOT NULL,
  price_monthly int NOT NULL,
  tagline       text NOT NULL,
  features      text[] NOT NULL,
  -- Visits included per calendar month, keyed by service category, e.g. {"doctor":2,"nursing":4}.
  allowances    jsonb NOT NULL DEFAULT '{}',
  includes_ambulance boolean NOT NULL DEFAULT false,
  includes_care_manager boolean NOT NULL DEFAULT false,
  sort_order    int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id     uuid NOT NULL REFERENCES plans(id),
  status      text NOT NULL CHECK (status IN ('active','cancelled')),
  payment_status text NOT NULL DEFAULT 'due' CHECK (payment_status IN ('due','paid')),
  started_at  timestamptz NOT NULL DEFAULT now(),
  renews_at   timestamptz NOT NULL,
  cancelled_at timestamptz
);
CREATE INDEX IF NOT EXISTS subscriptions_patient_idx ON subscriptions(patient_id);

CREATE TABLE IF NOT EXISTS bookings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference        text NOT NULL UNIQUE,
  patient_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by       uuid NOT NULL REFERENCES users(id),
  service_id       uuid NOT NULL REFERENCES services(id),
  professional_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  mode             text NOT NULL DEFAULT 'home' CHECK (mode IN ('home','video')),
  status           text NOT NULL CHECK (status IN ('requested','assigned','en_route','in_progress','completed','cancelled')),
  urgency          text NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine','soon','urgent','emergency')),
  scheduled_at     timestamptz NOT NULL,
  address          text NOT NULL,
  lat              double precision,
  lng              double precision,
  symptoms         text,
  specialization   text,
  triage_id        uuid,
  price            int NOT NULL,
  covered_by_plan  boolean NOT NULL DEFAULT false,
  payment_status   text NOT NULL DEFAULT 'due' CHECK (payment_status IN ('due','paid')),
  distance_km      double precision,
  is_follow_up     boolean NOT NULL DEFAULT false,
  parent_booking_id uuid REFERENCES bookings(id) ON DELETE SET NULL,
  cancel_reason    text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  assigned_at      timestamptz,
  started_at       timestamptz,
  completed_at     timestamptz
);
CREATE INDEX IF NOT EXISTS bookings_patient_idx ON bookings(patient_id);
CREATE INDEX IF NOT EXISTS bookings_professional_idx ON bookings(professional_id);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings(status);

CREATE TABLE IF NOT EXISTS visit_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id     uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  patient_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES users(id),
  diagnosis      text NOT NULL,
  treatment      text NOT NULL,
  prescription   jsonb NOT NULL DEFAULT '[]',
  advice         text,
  follow_up_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS care_notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id   uuid NOT NULL REFERENCES users(id),
  booking_id  uuid REFERENCES bookings(id) ON DELETE SET NULL,
  category    text NOT NULL DEFAULT 'general',
  mood        text,
  note        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS care_notes_patient_idx ON care_notes(patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS attendance (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES users(id),
  patient_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  check_in_at     timestamptz NOT NULL,
  check_in_lat    double precision,
  check_in_lng    double precision,
  check_in_distance_m int,
  check_out_at    timestamptz
);

CREATE TABLE IF NOT EXISTS documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  uploaded_by  uuid NOT NULL REFERENCES users(id),
  title        text NOT NULL,
  kind         text NOT NULL,
  file_name    text NOT NULL,
  stored_name  text NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   int NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  kind         text NOT NULL DEFAULT 'wearable',
  key_prefix   text NOT NULL,
  key_hash     text NOT NULL,
  last_seen_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);

CREATE TABLE IF NOT EXISTS vitals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source       text NOT NULL CHECK (source IN ('device','caregiver','self','visit')),
  recorded_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  device_id    uuid REFERENCES devices(id) ON DELETE SET NULL,
  heart_rate   int,
  systolic     int,
  diastolic    int,
  spo2         int,
  glucose      int,
  temperature  numeric(4,1),
  sleep_hours  numeric(3,1),
  fall_detected boolean NOT NULL DEFAULT false,
  recorded_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vitals_patient_idx ON vitals(patient_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS medications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  dosage      text NOT NULL,
  instructions text,
  times       text[] NOT NULL,
  start_date  date NOT NULL DEFAULT CURRENT_DATE,
  end_date    date,
  active      boolean NOT NULL DEFAULT true,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS medication_doses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medication_id uuid NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  patient_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduled_for timestamptz NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','taken','missed','skipped')),
  responded_at  timestamptz,
  UNIQUE (medication_id, scheduled_for)
);
CREATE INDEX IF NOT EXISTS doses_patient_idx ON medication_doses(patient_id, scheduled_for DESC);

CREATE TABLE IF NOT EXISTS alerts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          text NOT NULL CHECK (type IN ('sos','fall','abnormal_heart_rate','low_oxygen','high_blood_pressure','high_glucose','missed_medication','loneliness')),
  severity      text NOT NULL CHECK (severity IN ('info','warning','critical')),
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','dispatched','resolved')),
  title         text NOT NULL,
  message       text NOT NULL,
  data          jsonb NOT NULL DEFAULT '{}',
  lat           double precision,
  lng           double precision,
  ambulance_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  acknowledged_by uuid REFERENCES users(id) ON DELETE SET NULL,
  acknowledged_at timestamptz,
  resolved_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at   timestamptz,
  resolution_note text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS alerts_patient_idx ON alerts(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS alerts_status_idx ON alerts(status);

CREATE TABLE IF NOT EXISTS notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  title       text NOT NULL,
  body        text NOT NULL,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS outbound_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  channel     text NOT NULL CHECK (channel IN ('sms','whatsapp','voice')),
  to_number   text NOT NULL,
  body        text NOT NULL,
  status      text NOT NULL CHECK (status IN ('sent','failed','not_configured')),
  provider_ref text,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS triage_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  asked_by    uuid NOT NULL REFERENCES users(id),
  input       text NOT NULL,
  engine      text NOT NULL,
  urgency     text NOT NULL,
  result      jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku           text NOT NULL UNIQUE,
  name          text NOT NULL,
  category      text NOT NULL CHECK (category IN ('medicine','equipment')),
  description   text NOT NULL,
  price         int NOT NULL,
  unit          text NOT NULL,
  rx_required   boolean NOT NULL DEFAULT false,
  rental        boolean NOT NULL DEFAULT false,
  stock         int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS orders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference   text NOT NULL UNIQUE,
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  placed_by   uuid NOT NULL REFERENCES users(id),
  items       jsonb NOT NULL,
  subtotal    int NOT NULL,
  delivery_fee int NOT NULL,
  total       int NOT NULL,
  address     text NOT NULL,
  prescription_document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  status      text NOT NULL CHECK (status IN ('placed','confirmed','out_for_delivery','delivered','cancelled')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS interactions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  kind        text NOT NULL CHECK (kind IN ('video_call','family_checkin','visit','companion_visit','app_open')),
  duration_minutes int,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS interactions_patient_idx ON interactions(patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS enquiries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('corporate','insurance','lab_partner','pharmacy_partner','home_icu','general')),
  organisation text,
  name        text NOT NULL,
  email       text NOT NULL,
  phone       text,
  message     text NOT NULL,
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ── Partners (labs, pharmacies, equipment suppliers, corporates, insurers) ─────
CREATE TABLE IF NOT EXISTS organisations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL CHECK (kind IN ('corporate','insurer','lab','pharmacy','supplier')),
  name           text NOT NULL,
  contact_email  text,
  phone          text,
  city           text,
  -- Platform commission on partner revenue (labs, pharmacies, suppliers).
  commission_pct numeric(5,2) NOT NULL DEFAULT 0,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ── Online payments ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                text NOT NULL CHECK (kind IN ('booking','subscription','order')),
  ref_id              uuid NOT NULL,
  patient_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by          uuid NOT NULL REFERENCES users(id),
  amount_paise        int NOT NULL,
  currency            text NOT NULL DEFAULT 'INR',
  provider            text NOT NULL DEFAULT 'razorpay',
  provider_order_id   text NOT NULL UNIQUE,
  provider_payment_id text,
  status              text NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','failed')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  paid_at             timestamptz
);
CREATE INDEX IF NOT EXISTS payments_ref_idx ON payments(kind, ref_id);

-- ── Home ICU ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS icu_episodes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status         text NOT NULL CHECK (status IN ('assessment','active','closed')),
  care_level     text NOT NULL CHECK (care_level IN ('oxygen','ventilator','critical_monitoring')),
  equipment      text[] NOT NULL DEFAULT '{}',
  doctor_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  nurse_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  -- A reading is expected at least this often while the episode is active.
  vitals_every_minutes int NOT NULL DEFAULT 120,
  notes          text,
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  activated_at   timestamptz,
  closed_at      timestamptz,
  closing_note   text
);
CREATE INDEX IF NOT EXISTS icu_patient_idx ON icu_episodes(patient_id, status);

-- ── Migrations for databases created by earlier versions (idempotent) ──────
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('patient','family','professional','admin','partner'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES organisations(id) ON DELETE SET NULL;

ALTER TABLE professional_profiles ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES organisations(id) ON DELETE SET NULL;

ALTER TABLE patient_profiles ADD COLUMN IF NOT EXISTS insurer_org_id uuid REFERENCES organisations(id) ON DELETE SET NULL;
ALTER TABLE patient_profiles ADD COLUMN IF NOT EXISTS policy_number text;

ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS sponsor_org_id uuid REFERENCES organisations(id) ON DELETE SET NULL;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS partner_org_id uuid REFERENCES organisations(id) ON DELETE SET NULL;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS partner_org_id uuid REFERENCES organisations(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'due';
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('due','paid'));

ALTER TABLE alerts DROP CONSTRAINT IF EXISTS alerts_type_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_type_check CHECK (type IN ('sos','fall','abnormal_heart_rate','low_oxygen','high_blood_pressure','high_glucose','missed_medication','loneliness','icu_monitoring_gap','low_blood_pressure','voice_change'));

ALTER TABLE documents ADD COLUMN IF NOT EXISTS booking_id uuid REFERENCES bookings(id) ON DELETE SET NULL;

-- A booking served by a professional who works for a partner lab (or other partner)
-- is attributed to that partner, whichever path assigned the professional.
CREATE OR REPLACE FUNCTION bookings_set_partner_org() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.partner_org_id := (SELECT org_id FROM professional_profiles WHERE user_id = NEW.professional_id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_partner_org ON bookings;
CREATE TRIGGER bookings_partner_org BEFORE INSERT OR UPDATE OF professional_id ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_set_partner_org();

-- ── Voice check-ins: speech measurements only (no audio is stored) ──────────
CREATE TABLE IF NOT EXISTS voice_checkins (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recorded_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  prompt_id         text NOT NULL,
  duration_s        numeric(5,2) NOT NULL,
  words_per_minute  numeric(5,1) NOT NULL,
  speech_ratio      numeric(4,3) NOT NULL,
  pause_count       int NOT NULL,
  mean_pause_s      numeric(4,2) NOT NULL,
  pitch_variability numeric(5,1),
  flags             text[] NOT NULL DEFAULT '{}',
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS voice_patient_idx ON voice_checkins(patient_id, created_at DESC);

-- ── Free alert channels: email and browser push ─────────────────────────────
ALTER TABLE outbound_messages DROP CONSTRAINT IF EXISTS outbound_messages_channel_check;
ALTER TABLE outbound_messages ADD CONSTRAINT outbound_messages_channel_check CHECK (channel IN ('sms','whatsapp','voice','email','push'));

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    text NOT NULL UNIQUE,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS push_user_idx ON push_subscriptions(user_id);

-- Small key/value store for settings the server generates itself (e.g. push keys).
CREATE TABLE IF NOT EXISTS app_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── Uploaded files kept in the database (FILE_STORAGE=database) ─────────────
ALTER TABLE documents ADD COLUMN IF NOT EXISTS content bytea;

-- ── Offline payments (cash / UPI collected in person) ───────────────────────
ALTER TABLE payments ADD COLUMN IF NOT EXISTS method text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS note text;

-- ── Pilot essentials ────────────────────────────────────────────────────────
-- Consent to the terms, privacy notice and health-data processing (DPDP Act 2023).
CREATE TABLE IF NOT EXISTS consents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('terms','privacy','health_data')),
  version     text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  ip          text,
  withdrawn_at timestamptz
);
CREATE INDEX IF NOT EXISTS consents_user_idx ON consents(user_id);

ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- Deleted accounts: no personal data, only that a deletion happened and how.
CREATE TABLE IF NOT EXISTS account_deletions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role        text NOT NULL,
  method      text NOT NULL CHECK (method IN ('deleted','anonymised')),
  deleted_at  timestamptz NOT NULL DEFAULT now()
);

-- Feedback after a visit: star rating, comment and "would you recommend" (0–10).
CREATE TABLE IF NOT EXISTS visit_feedback (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id  uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  patient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  professional_id uuid REFERENCES users(id) ON DELETE SET NULL,
  author_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  rating      int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  recommend   int CHECK (recommend BETWEEN 0 AND 10),
  comment     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_pro_idx ON visit_feedback(professional_id);

-- Registration certificate, ID and qualification uploads that the desk checks.
CREATE TABLE IF NOT EXISTS professional_documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('registration','id_proof','qualification','other')),
  number          text,
  file_name       text NOT NULL,
  stored_name     text NOT NULL,
  mime_type       text NOT NULL,
  size_bytes      int NOT NULL,
  content         bytea,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  review_note     text,
  reviewed_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pro_docs_idx ON professional_documents(professional_id);
