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
