# CareCall — Healthcare comes home

CareCall is a doorstep healthcare and elder-care platform. It brings doctors, nurses, physiotherapists, caregivers, lab technicians, ambulance providers and medical equipment suppliers to patients' homes. It also gives families who live far away a live view of their parents' health.

This repository contains the complete pilot:

| Part | Folder | Built with |
|---|---|---|
| API and real-time server | `server/` | Node.js 22+, Express 5, PostgreSQL, Socket.IO |
| Web portal (patients, families, professionals, partners, operations) | `client/` | React 19, Vite, React Router, Leaflet |
| Mobile app (patient and caregiver) | `mobile/` | Flutter 3 |

## What it does

- **Home service booking.** Patients book doctor visits, nursing, diagnostics, physiotherapy and senior-living services at prices from the brief. Family members can also book for them. The platform automatically assigns the **nearest verified, available professional** of the right kind.
- **AI health assistant.** You describe symptoms ("My father has dizziness and high blood pressure") and get an urgency level, the reasons for it, safe first steps and the right service. With the patient's consent it can book the visit automatically, or raise an SOS when the case looks like an emergency. It also understands spoken input (en-IN) in supporting browsers.
- **Visit workflow.**
  - The professional starts travel, and the family follows them on a live map with an ETA.
  - On arrival they check in by GPS, which creates the attendance record.
  - During the visit they record vitals and write care notes.
  - They complete the visit with a diagnosis, treatment and prescription.
  - The prescription goes into the medicine schedule.
  - The family is notified, and a follow-up is booked with the same professional.
- **Video consultations.** Peer-to-peer WebRTC calls run in the browser.
- **Elder monitoring.** Wearables and IoT bridges post readings with a per-device key. Falls, abnormal heart rate, low oxygen, high blood pressure and high blood sugar raise alerts to the family, the care manager and the operations desk.
- **Emergency SOS.** One tap alerts the family, the care manager, the operations desk and the nearest ambulance provider. The desk can re-dispatch, and the family sees who is coming.
- **Reminders.** Medicine doses, doctor appointments and diagnostic tests are reminded by app, SMS, WhatsApp and/or voice call, as the patient chooses. A dose still unmarked an hour after it was due is flagged to the family as missed.
- **Predictive health and digital health twin.** Stroke, cardiac, diabetes-complication, missed-medicine and loneliness indicators are computed from the patient's own data, with every scoring factor shown. Personal baselines and 30-day trend projections are also computed.
- **Family dashboard.** Shows health status, doctor visits, medication adherence, caregiver attendance and emergency alerts, plus a printable monthly health report.
- **Caregiver app.** Patient schedule, care notes, vitals recording, GPS tracking, attendance check-in, an earnings dashboard and AI recommendations for each upcoming patient.
- **Admin dashboard.** Active patients, professional availability, caregiver attendance, emergency cases and revenue analytics. AI insights cover disease trends, senior-care demand, geographic health mapping and service optimisation.
- **Commerce and online payments.** Medicine and equipment ordering (prescription items require an uploaded prescription), equipment rentals, and Silver/Gold/Platinum care plans with included visits. Visits, plans and orders can be paid online through Razorpay (UPI, cards, net banking) once keys are added; until then they are paid by UPI or cash and marked by hand.
- **Partners.** Each partner type has its own portal login:
  - **Diagnostic labs:** their technicians' visits are attributed to them, and they upload reports straight into the patient's record.
  - **Pharmacies and equipment suppliers:** orders are routed to a partner in the patient's city (a mixed cart is split), and they fulfil them.
  - **Corporates:** cover employees' parents' care plans by family code and get a monthly invoice.
  - **Insurers:** see their policyholders' visit and order statements, with amounts only and no clinical notes.
  - **Operations desk:** onboards partners and sees the commission each lab, pharmacy and supplier owes.
- **CareCall Home ICU.** Each episode moves from assessment to active to closed, with a critical-care doctor, an ICU nurse and a home equipment list. Active episodes judge readings against tighter ICU limits (including low blood pressure) and alert when hourly readings are overdue.
- **Room-camera fall detection.** The Room monitor (Health monitor → Open room monitor) turns a spare phone, tablet or laptop into a fall camera. Pose detection runs in the browser, video never leaves the device, and a detected fall gives the person 10 seconds to tap "I'm OK" before the alert goes out. Third-party vision cameras can also register as devices and post fall events to the same endpoint as wearables.
- **Voice check-ins.** The patient reads a short sentence aloud. The browser measures reading pace, pauses and pitch variation, and no audio is stored. A change against the person's own baseline that repeats across check-ins alerts the family to consider a doctor's review. It is a screening signal, not a diagnosis.
- **Partner enquiries.** Website forms for corporate wellness, insurance, lab and pharmacy partnerships and Home ICU assessments.

`docs/REQUIREMENTS.md` maps every item in the brief to its implementation, including what is **not** done.

## Quick start (development)

Requirements: Node.js 22 or newer. Flutter is only needed for the mobile app. No database server is needed for development: the API uses **PGlite**, which is PostgreSQL compiled to WebAssembly and stored in `server/data/`.

```bash
npm run setup
```

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Open http://localhost:5173. On first start the API loads a **demo dataset**: 8 patients, 19 professionals, 4 family members and 6 months of history. Every demo account uses the password `CareCall@2026`.

| Sign in as | Email | What to try |
|---|---|---|
| Patient (75, Bengaluru) | `kamala@carecall.demo` | Health assistant, booking, SOS, medicines, health twin |
| Son in Dubai | `arjun@carecall.demo` | Family dashboard, monthly report, booking for a parent |
| Geriatric doctor | `suresh@carecall.demo` | Today's visits, visit workflow, earnings |
| Nurse and care manager | `deepa@carecall.demo` | Caregiver app, care notes |
| Ambulance provider | `swift@carecall.demo` | Dispatched emergencies |
| Operations desk | `admin@carecall.demo` | Admin dashboard, AI insights, emergency console, partners, Home ICU |
| Partner lab | `lab@carecall.demo` | Lab visits and report upload |
| Partner pharmacy | `pharmacy@carecall.demo` | Routed orders and fulfilment |
| Equipment supplier | `supplier@carecall.demo` | Rental and equipment orders |
| Corporate wellness | `corporate@carecall.demo` | Covered parents and the monthly invoice |
| Insurer | `insurer@carecall.demo` | Policyholders and statements |

Vikram (`vikram@carecall.demo`) follows his mother Sushila, who has an active Home ICU episode. The partner organisations are fictional.

The demo people, readings and history are generated by `server/src/db/seed.js`. They are not real patients. The login page shows one-click demo buttons in development, or when you build with `VITE_SHOW_DEMO=true`.

To start again from a clean demo database, stop the API first, then run:

```bash
npm run seed:reset
```

## Simulating a wearable

1. Sign in as a patient.
2. Go to **Health monitor → Connected devices → Connect device** and copy the key.
3. Run:

```bash
npm run simulate:device --prefix server -- --key <device key> --scenario fall
```

The scenarios are `normal`, `fall`, `tachycardia`, `hypoxia` and `hypertension`. Alerts appear live on the family dashboard and in the admin emergency console.

## Mobile app

```bash
cd mobile
```

```bash
flutter run --dart-define=API_URL=http://10.0.2.2:4000
```

`10.0.2.2` is how the Android emulator reaches your machine. For a web build or iOS simulator use `http://localhost:4000`, and in production use your API URL. Patients get Home (SOS, medicines, visits, readings), Visits (with booking), the Assistant and Health. Professionals get Schedule (with AI recommendations, GPS check-in, live location, vitals, notes and visit completion) and Earnings. Family members and admins are directed to the web portal. See `mobile/README.md`.

## Tests

```bash
npm test
```

That command runs **90 API tests** against an in-memory PostgreSQL: auth and access control, nearest-professional matching, the full visit lifecycle, triage, wearable and camera ingestion, alerts and SOS dispatch, medicine and appointment reminders, missed doses, orders and partner routing, partner portals and commissions, Razorpay checkout, signature checks and webhook (Razorpay's API stubbed), cash/UPI payment recording, browser push (encryption and VAPID signing checked, network stubbed), email alerts, files stored in the database, consent, data export and account deletion, visit feedback, the pilot results report and CSVs, professional document checks, late medicine reminders after downtime, Home ICU, voice check-ins, plans, dashboards, and real-time sockets including video-call signalling.

```bash
cd mobile && flutter analyze && flutter test
```

That runs the Flutter static analysis and widget tests. To check the mobile API client against a running server with demo data, run `dart run tool/api_smoke.dart`.

## Configuration

Copy `server/.env.example` to `server/.env`. Everything is optional in development. In production, `JWT_SECRET` is required, and `DATABASE_URL` should point at a managed PostgreSQL server.

| Feature | Without configuration | To enable |
|---|---|---|
| AI triage | Built-in clinical safety rules | `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_DEPLOYMENT` |
| SMS / WhatsApp / voice | In-app notifications only. External attempts are logged as `not_configured` (Admin → System). | `TWILIO_*` |
| Database | Embedded PGlite in `server/data/` | `DATABASE_URL=postgres://…` |
| Online payments | Pay by UPI or cash; marked paid by the professional or admin | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| Video calls across strict NATs | STUN only | `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` at client build time |

**To run the pilot for free** (Render + Neon, push and email alerts, cash/UPI payments), follow `docs/FREE_PILOT.md`; `render.yaml` is the one-click config. Deployment to Azure is described in `docs/DEPLOYMENT.md`. `infra/main.bicep` creates the App Service and PostgreSQL, and `.github/workflows/` holds the CI tests and an on-demand deploy. The system design is in `docs/ARCHITECTURE.md`, and **`docs/HANDOVER.md` lists what you need to connect**.

## Project layout

```
server/
  src/
    app.js, index.js        Express app, HTTP + Socket.IO bootstrap
    config.js               Environment configuration
    db/                     Schema, PGlite/pg driver facade, catalogue, seed
    middleware/             Auth (cookie or Bearer JWT), validation, errors
    routes/                 auth, catalog, bookings, triage, health, alerts, records,
                            family, professional, commerce, payments, partners, icu, admin
    services/               Matching, triage, risk and health twin, alerts, notifications,
                            scheduler, real-time, bookings
  scripts/                  Device simulator, create-admin, production check
  test/                     node:test suites
client/src/
  pages/                    public/, patient/, care/, family/, pro/, admin/
  components/               App shell, charts, map, shared UI
  context/                  Auth, socket, toasts, active patient
mobile/lib/                 Flutter app (api, session, theme, screens)
infra/                      Azure Bicep template (App Service + PostgreSQL)
.github/workflows/          CI (tests, builds) and Azure deploy
docs/                       Architecture, deployment, requirements traceability
```
