# Requirements traceability: CareCall AI pilot brief

Each item in the brief is listed with where it lives and its status.
**Done** means implemented and exercised by automated tests and/or in the browser. **Partial** means the core works but something in the brief is not fully covered (the note says what). **Not built** means it is absent.

## 1. Executive summary: who the platform connects

| Brief | Status | Implementation |
|---|---|---|
| Doctors, nurses, physiotherapists, caregivers, lab technicians | Done | Professional accounts (`professional_profiles.kind`), verification by admin, nearest-match assignment, caregiver app |
| Ambulance providers | Done | `ambulance` professionals. SOS and fall alerts automatically alert the nearest one, and the desk can re-dispatch (`services/alerts.js`, `/admin/alerts`). |
| Medical equipment suppliers | Done | Supplier organisations with a portal login. Equipment orders are routed to a supplier in the patient's city and fulfilled there (confirm → out for delivery → delivered), with commission tracked (`routes/partners.js`). |
| Focus groups (60+, chronic, post-surgery, bedridden, disabled, home recovery) | Done | Profile fields for conditions and mobility (including bedridden), geriatric matching preference, post-surgery and stroke rehab services |

## 2. Services offered

| Brief | Status | Notes |
|---|---|---|
| Home doctor visits: GP ₹499–999, specialist ₹999–2999, pediatric ₹799–1499, geriatric ₹999–1999 | Done | Prices exactly as briefed. The lower end is a standard slot and the upper end a priority visit (within about 3 hours). Video consultation is available for doctor services. |
| Home nursing: injection ₹299, wound ₹499, catheter ₹799, IV ₹999, full day ₹2,500, monthly ₹25,000+ | Done | Exactly as briefed. A "Home Health Check" (₹399, assumed) was added to deliver Silver Care's "weekly health check". |
| Elderly care packages: Silver ₹2,999, Gold ₹4,999, Platinum ₹9,999 | Done | Monthly plans with included-visit allowances. Platinum auto-assigns a dedicated care manager. See the assumptions below. |
| Home diagnostics: blood, ECG, urine, diabetes, BP, full body | Done | Prices are **assumed** (not in the brief) |
| Physiotherapy: stroke, joint pain, post-surgery, sports, senior mobility | Done | Prices are **assumed** |

## 3. AI ecosystem

| Brief | Status | Notes |
|---|---|---|
| AI health assistant: assesses urgency, recommends action, books doctor if required | Done | `services/triage.js`. Safety rules always run, and Azure OpenAI is merged in when configured (it can never lower the urgency). With consent it books the visit automatically, or raises an SOS for emergencies. Voice input in supporting browsers. **The Azure OpenAI call is implemented but was not run: no credentials were available.** |
| AI elder monitoring: heart rate, BP, oxygen, sleep, fall detection, via wearables; family receives instant alerts | Done | Device-key ingestion (`POST /api/ingest/vitals`), thresholds (tighter for Home ICU patients), alerts over the app, socket, SMS, WhatsApp and voice. A simulator is included. No specific wearable vendor's cloud is integrated: devices or bridges post to the endpoint. |
| Predictive health AI: stroke risk, diabetes complications, cardiac issues, medication non-compliance | Partial | Transparent rule-based screening scores with every factor explained (`services/risk.js`). These are not trained ML models, and nothing uses Azure Machine Learning. The UI labels them as screening indicators, not diagnoses. |
| AI medicine reminder: calls, SMS, WhatsApp, app, for medicines, doctor appointments and diagnostic tests | Done | Per-patient channel choice; medicine, appointment and test reminders. **SMS, WhatsApp and voice go through Twilio once keys are added; untested without them.** |
| AI emergency alert: detects falls, abnormal heart rate, panic button; alerts family, care manager, ambulance | Done | `raiseAlert` notifies family, care manager and admins. SOS and falls automatically alert the nearest ambulance. |

## 4. Mobile app features

The brief specifies Flutter mobile apps. A Flutter app (`mobile/`) covers the core patient and caregiver flows. **Every** feature is also available in the responsive, installable web portal, which works on phones.

| Patient app feature | Web portal | Flutter app |
|---|---|---|
| Home service booking | Done | Done |
| Video consultation | Done (WebRTC) | Done: the visit screen opens the call in the browser |
| Digital health records | Done (timeline and uploads) | Done: summary, visit reports, documents (uploads in web) |
| Medicine delivery | Done | Done: catalogue, cart, prescription choice, orders |
| AI health assistant | Done | Done |
| Live doctor tracking | Done (map and ETA) | Done: map and ETA, refreshed every 10 seconds |
| Emergency SOS | Done | Done (with GPS) |
| Subscription plans | Done | Done (online payment opens the web portal) |
| Family monitoring dashboard | Done | Directs family to web (the web portal works on phones) |

| Caregiver app feature | Web portal | Flutter app |
|---|---|---|
| Patient schedule | Done | Done |
| Care notes | Done | Done |
| Vital recording | Done | Done |
| GPS tracking | Done (live location to family) | Done (REST location stream) |
| Attendance check-in | Done (GPS, distance from address) | Done |
| Earnings dashboard | Done | Done |
| AI recommendations | Done | Done |

## 5. Family dashboard: Done

Health status (stable / keep an eye / needs attention, with reasons), doctor visits (upcoming and recent, with assessments), medication adherence (7 and 30 days), caregiver attendance (GPS check-in, on time or late), emergency alerts, a monthly health report (printable or saved as PDF), and a "stay connected" call and check-in log. Families abroad see booking times converted to IST.

## 6. Admin dashboard

| Brief | Status |
|---|---|
| Active patients, doctor availability, caregiver attendance, emergency cases, revenue analytics | Done |
| AI insights: disease trends, senior care demand, geographic health mapping, service optimisation | Done, computed from platform data (conditions, symptoms reported to the assistant, weekly demand by service line, map of patients and professionals, supply versus demand with plain-language recommendations). These are analytics, not ML forecasts. |

## 7. Technology stack: see `ARCHITECTURE.md`

React, Flutter, Node.js/Express and PostgreSQL are as specified. **MongoDB is not used** (rationale in ARCHITECTURE.md). Azure: deployment is documented for App Service and Azure Database for PostgreSQL, Azure OpenAI is integrated (unverified without keys), and IoT Hub is supported through the ingestion endpoint. **Azure Health Bot, Azure AI Vision and Azure Machine Learning are not used.** An Azure Bicep template (`infra/main.bicep`) and GitHub Actions workflows (CI and deploy) are included but have not been run.

## 8. Platform workflow: Done

All nine steps run end to end, covered by `test/workflow.test.js` and verified in the browser: request → AI review → nearest professional → home visit (travel, live tracking, GPS check-in) → diagnosis and treatment → records updated (report, prescription into the schedule, vitals) → family notified → monitoring → follow-up booked with the same professional.

## 9. Additional revenue streams

| Brief | Status |
|---|---|
| Subscription plans | Done: plans, allowances, care manager, plan history, and **online payment through Razorpay** (checkout, signature verification, webhook). Untested against live Razorpay without keys; tested with Razorpay's API stubbed. |
| Corporate wellness, insurance collaborations | Done: corporate portal (cover employees' parents by family code, end coverage, monthly invoice); insurer portal (policyholders who added the insurer, monthly statements with amounts only); patients add insurer and policy in their profile. Collecting corporate payments is manual (invoice). |
| Diagnostic partnerships, pharmacy partnerships (commissions) | Done: lab portal (visits by the lab's technicians, report upload into the patient record), pharmacy portal (routed orders), commission rates per partner and a monthly commission report for the operations desk. |

## 10. Specialised divisions

| Brief | Status |
|---|---|
| Senior Living Support: daily check-in, companion services, meal monitoring, emotional wellness | Done (bookable caregiver services) |
| Home ICU: oxygen, ventilator, critical-care monitoring | Done: assessment → active → closed episodes with a critical-care doctor, ICU nurse and equipment list; ICU vital-sign limits (including low blood pressure); overdue-vitals alerts; ICU services and ventilator and monitor rentals; ICU status on patient, family and care-team screens. |
| Rehabilitation Center: stroke, orthopaedic, elderly mobility | Done (physiotherapy programmes) |

## 11. AI innovations

| Brief | Status |
|---|---|
| AI fall detection using cameras and wearables, with immediate alerts | Done, with a caveat: wearable and room-camera fall events trigger immediate critical alerts and automatic ambulance alerting. The **Room monitor** (`/monitor`) turns a spare phone, tablet or laptop into a fall camera: MoveNet pose detection (TensorFlow.js) runs in the browser, no video leaves the device, and a fast drop that ends horizontal and stays down for 3 s starts a 10-second "I'm OK" countdown before `POST /api/monitor/fall` raises the alert. The rules are checked against synthetic poses and the model was confirmed to load and run in a browser; **accuracy with a real camera and real falls has not been measured**. Third-party vision cameras can still post to the ingestion endpoint. |
| AI loneliness detection: interaction patterns → video calls, companion visits, family alerts | Done: 14-day contact patterns (visits, calls, family check-ins) and caregiver mood notes. A daily sweep alerts family and recommends calls or companion visits. |
| AI voice health analysis: cognitive decline, Parkinson's, emotional distress | Partial: voice check-ins measure reading pace, speaking ratio, pauses and pitch variation in the browser (no audio stored), compare with the person's own baseline, and alert family when a change persists. **Not** a validated detector of specific conditions. |
| Digital health twin: a virtual model of each patient that predicts future risks | Done as a statistical model: personal baselines, "unusual for this person" detection, 30-day trend projection and risk indicators. It is not a physiological simulation. |

## Assumptions made where the brief is silent

- **Prices** for diagnostics, physiotherapy, senior-living services, the Home Health Check and store products are typical Indian metro rates, set in `server/src/db/catalog.js`.
- **Plan allowances:**
  - Silver includes 4 nursing visits a month (the weekly health check).
  - Gold includes 2 doctor and 4 nursing visits a month.
  - Platinum includes 4 doctor and 8 nursing visits, a dedicated care manager and emergency ambulance access.
- **Pricing rule:** standard slot = lower end of the range; priority home visit = upper end; video consultation = lower end.
- **Revenue split:** professionals receive 80% of visit fees, and plan-covered visits are paid to them at the standard rate.
- **Vital-sign alert thresholds** are conservative screening limits for older adults (see `THRESHOLDS` in `services/alerts.js`). A clinician should review them before go-live.
- **Delivery:** free above ₹499, otherwise ₹40.
- **Emergency numbers** shown are India's 112 and 108.

## Not verified on the build machine

- Real deliveries through Azure OpenAI, Twilio and Razorpay (no credentials). Razorpay checkout, signature and webhook handling are tested against a stubbed Razorpay API.
- The Azure Bicep template and GitHub Actions workflows (no Azure CLI, subscription or GitHub repository on the build machine).
- Voice check-ins with a real microphone. The measurements were checked on synthetic speech signals, and the baseline and alert logic by automated tests.
- The Docker image build (Docker not installed).
- Native Android and iOS builds. The Flutter app was verified with `flutter analyze`, widget tests, a web build and the live-API smoke test.
- Two-person video calls between real devices. Signalling is covered by tests, but media relay depends on the network (configure TURN for production).
