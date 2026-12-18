# Architecture

## Overview

```
 ┌──────────────┐   HTTPS + cookie   ┌──────────────────────────────────────────┐
 │ Web portal   │ ─────────────────▶ │  CareCall API (Node.js / Express 5)      │
 │ React (SPA)  │ ◀──── Socket.IO ── │  ├─ REST /api/*                          │
 └──────────────┘                    │  ├─ Socket.IO: notifications, alerts,    │
 ┌──────────────┐   HTTPS + Bearer   │  │   live location, WebRTC signalling     │
 │ Flutter app  │ ─────────────────▶ │  ├─ Scheduler (reminders, missed doses,  │
 └──────────────┘                    │  │   daily loneliness sweep)              │
 ┌──────────────┐  X-Device-Key      │  └─ serves the built portal in production│
 │ Wearables /  │ ─────────────────▶ │                                          │
 │ IoT bridge   │ /api/ingest/vitals └───────┬──────────────┬───────────────────┘
 └──────────────┘                            │              │ optional
                                   PostgreSQL│              ├─ Azure OpenAI (triage)
                           (PGlite embedded  │              ├─ Twilio (SMS, WhatsApp, voice)
                            or a PG server)  │              └─ OpenStreetMap Nominatim (geocoding)
```

The API is one deployable unit. In production it also serves the React build, so cookies stay same-origin and one container covers the whole web product.

## Technology choices and why

| Brief | Implemented | Reason |
|---|---|---|
| React.js web portal | React 19 + Vite | As specified. Pages are code-split per route. |
| Flutter mobile apps | Flutter 3 app for patients and caregivers | As specified. One install serves both roles, chosen at sign-in. |
| Node.js + Express | Node 22+, Express 5 | As specified. Express 5 propagates async errors natively. |
| PostgreSQL + MongoDB | PostgreSQL only | Every entity is relational (bookings ↔ professionals ↔ patients ↔ reports). Time-series vitals and JSON payloads (triage results, prescriptions, order lines) fit PostgreSQL tables and `jsonb`. A second database would add operational cost with no functional gain at pilot scale. |
| Azure cloud | Azure-ready (App Service + Azure Database for PostgreSQL) | See `DEPLOYMENT.md`. |
| Azure OpenAI | Integrated, optional | Without credentials, triage uses deterministic clinical rules. |
| Azure IoT Hub | Compatible HTTP ingestion endpoint | IoT Hub message routing (or an Azure Function) forwards telemetry to `/api/ingest/vitals`. |
| Azure Health Bot, AI Vision, Machine Learning | Not used | Camera fall detection uses MoveNet (TensorFlow.js) in the browser instead of a cloud vision service, so no video is uploaded. See `REQUIREMENTS.md` for voice analysis. |

**PGlite** is PostgreSQL compiled to WebAssembly. It means development and tests need no database server, while production uses a real PostgreSQL through `DATABASE_URL` with the same SQL. `server/src/db/index.js` hides the driver behind `query(sql, params) → { rows }`. Both paths were exercised: tests and development run on PGlite, and the full mobile smoke test plus transactional flows were run over the PostgreSQL wire protocol via `pg`.

## Data model (main tables)

- `users` (role: patient, family, professional, admin), plus `patient_profiles` and `professional_profiles`
- `family_links`: a family member joins a patient by entering the patient's family code
- `services`, `plans`, `subscriptions`: the catalogue and care plans with monthly visit allowances
- `bookings` → `visit_reports`, `attendance` (GPS check-in/out), `care_notes`
- `vitals` (from device, self, caregiver or visit), `devices` (hashed per-device keys)
- `medications` → `medication_doses` (one row per scheduled dose: pending, taken, missed or skipped)
- `alerts`: SOS, fall, vitals, missed medication, loneliness. Lifecycle: open → acknowledged → dispatched → resolved.
- `notifications` (in-app) and `outbound_messages` (every SMS, WhatsApp or voice attempt and its outcome)
- `triage_sessions`, `documents` (uploaded files), `products`, `orders`, `interactions` (calls, visits, check-ins), `enquiries`

The full schema is in `server/src/db/schema.sql`. It is idempotent and applied on every boot.

## Key flows

**Booking and matching** (`services/bookings.js`, `services/matching.js`)
1. Price the booking. A standard slot costs the lower end of the published range; a priority home visit costs the upper end. If the patient's plan still has allowance this month for that category, the visit is free.
2. Find candidates: the right professional kind, verified, available, with the patient inside their service radius, and with no overlapping active visit.
3. Rank by distance, giving a matching specialist a 5 km head start. Assign the best match and notify the professional, patient and family. If nobody qualifies, flag the booking for manual assignment.
4. Declining a visit hands it to the next-best professional. Completing one can book a follow-up with the same professional.

**Triage** (`services/triage.js`)
- Rules always run. They cover emergency red flags (chest pain, stroke BE-FAST signs, breathing difficulty and more), urgent and soon patterns, and a blood-pressure reading typed in the text. Urgency is raised for age and condition combinations and for abnormal vitals in the last 24 hours.
- When Azure OpenAI is configured, the model's JSON answer is validated with zod and merged. **The final urgency is the higher of the model's and the rules'**, so the model can never downgrade a red flag. If the model fails, the rules are used and the response says so.

**Monitoring and alerts** (`services/vitals.js`, `services/alerts.js`)
- Every reading is checked against conservative thresholds for older adults.
- Repeated non-SOS alerts of the same type are folded together within 30 minutes.
- Critical alerts are sent by SMS and WhatsApp, plus a voice call for SOS and falls, to family and the care manager, alongside in-app notifications and live socket events.
- SOS and fall alerts automatically alert the nearest verified, available ambulance provider (status becomes `dispatched`). The desk can re-dispatch or resolve. Alerts without a live position use the patient's home location.

**Reminders** (`services/scheduler.js`, every minute)
- Today's dose rows are created, but only for slots that can still be reminded, so a medicine added at 3 pm never produces an already-missed 8 am dose.
- Reminders go out on each patient's chosen channels.
- Doses still pending after the grace period are marked missed and alerted to family.
- Confirmed visits get one reminder about 2 hours ahead (patient on their channels, family in-app). Diagnostic tests include fasting advice.
- Once a day the scheduler runs the loneliness sweep.

**Predictive indicators and digital twin** (`services/risk.js`)
- These are transparent, additive, rule-based screening scores (0–100) that list every factor. They are deliberately *not* presented as validated clinical predictions.
- The twin computes each person's personal baseline (median and 10th–90th percentile range over 30 days), flags readings that are unusual *for that person*, and projects a linear 30-day trend.

## Partners, payments, Home ICU and voice

- **Partners** (`routes/partners.js`): organisations of kind lab, pharmacy, supplier, corporate or insurer, with `partner` logins scoped to their organisation.
  - A database trigger attributes each booking to the partner organisation of the assigned professional (labs own their technicians' visits).
  - Store orders are split by category and routed to an active pharmacy or supplier, preferring the patient's city.
  - Commission is the partner's rate applied to completed lab visits and delivered orders. Corporate billing is the sum of plans they sponsor.
- **Payments** (`services/payments.js`, `routes/payments.js`): Razorpay Orders API, then Checkout in the browser, then `POST /api/payments/verify`, which checks HMAC-SHA256 over `order_id|payment_id` with the key secret. A webhook checks HMAC-SHA256 over the raw body with the webhook secret. Both paths mark the payment idempotently.
- **Home ICU** (`routes/icu.js`): episodes move assessment → active → closed. While active, `evaluateReading` uses `ICU_THRESHOLDS`, and the scheduler raises one `icu_monitoring_gap` alert when a reading is overdue; the next reading resolves it. The episode's doctor and nurse can open the patient's chart.
- **Voice check-ins** (`services/voice.js`, `client/src/lib/voiceAnalysis.js`):
  - The browser computes reading pace, speaking ratio, pauses and pitch variation (autocorrelation); only those numbers are stored.
  - Each check-in is compared with the median of the person's previous 3–10.
  - An alert needs the change to repeat in consecutive check-ins.

## Security

- Passwords are hashed with bcrypt. Sessions are JWTs carried in an httpOnly, SameSite=Lax cookie (Secure in production) for the web, or as a Bearer token for mobile.
- Every patient-scoped endpoint goes through `canAccessPatient`. Access is allowed for the patient, linked family, professionals with a non-cancelled booking for that patient, the patient's care manager, and admins.
- zod validation runs on every input. Bounds are physiologically plausible (a heart rate of 720 is rejected).
- Helmet sets a strict Content Security Policy (OpenStreetMap tiles and fonts allow-listed), and CORS is an allow-list. Rate limits apply to auth, triage, enquiries, geocoding and device ingestion.
- Device keys are random 192-bit values stored as SHA-256 hashes. They are compared in constant time and can be revoked.
- Uploads are limited to PDF, JPEG, PNG and WEBP up to 10 MB, stored under random names and served with `nosniff`. Prescription-only orders require a prescription the patient has uploaded.
- Socket rooms are authorised server-side. Users outside a visit can neither join its room nor inject call signalling (covered by tests).
- Partner logins see only their organisation's work. Insurers get service names and amounts, never diagnoses or notes.
- Demo data is never loaded in production unless `SEED_DEMO=true`. The first admin is created with `npm run create-admin`.

## Front end

- Design tokens are defined in `client/src/styles/tokens.css`, with automatic dark mode. Atkinson Hyperlegible (designed for low-vision readers) is used for reading text and Fraunces for headings. Base text is 17 px and touch targets are at least 44 px.
- The layout is responsive: a sidebar at 1100 px and above, an icon rail on tablets, and bottom tabs plus a "More" sheet on phones. No page scrolls horizontally at 375 px.
- Charts are hand-written SVG with hover read-outs (`components/charts.jsx`). Maps use Leaflet with OpenStreetMap tiles and inline SVG markers.
- The portal is installable as a PWA: a manifest plus a service worker that caches the app shell and hashed assets. API calls always go to the network.
