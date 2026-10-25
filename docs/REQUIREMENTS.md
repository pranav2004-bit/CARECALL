# Requirements traceability: CareCall AI pilot brief

Each item in the brief is listed with where it lives and its status.
**Done** means implemented and exercised by automated tests and/or in the browser. **Partial** means the core works but something in the brief is not fully covered (the note says what). **Not built** means it is absent.

## 1. Executive summary: who the platform connects

| Brief | Status | Implementation |
|---|---|---|
| Doctors, nurses, physiotherapists, caregivers, lab technicians | Done | Professional accounts (`professional_profiles.kind`), verification by admin, nearest-match assignment, caregiver app |
| Ambulance providers | Done | `ambulance` professionals. SOS and fall alerts automatically alert the nearest one, and the desk can re-dispatch (`services/alerts.js`, `/admin/alerts`). |
| Medical equipment suppliers | Partial | Equipment and rentals can be ordered (`products`, `/store`), and the operations desk fulfils them. There are no separate supplier accounts or supplier-side portal. |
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
| AI elder monitoring: heart rate, BP, oxygen, sleep, fall detection, via wearables; family receives instant alerts | Done | Device-key ingestion (`POST /api/ingest/vitals`), thresholds, alerts over the app, socket, SMS, WhatsApp and voice. A simulator is included. There is no integration with a specific wearable vendor's cloud, because devices or bridges post to the endpoint. |
| Predictive health AI: stroke risk, diabetes complications, cardiac issues, medication non-compliance | Partial | Transparent rule-based screening scores with every factor explained (`services/risk.js`). These are not trained ML models, and nothing uses Azure Machine Learning. The UI labels them as screening indicators, not diagnoses. |
| AI medicine reminder: calls, SMS, WhatsApp, app, for medicines, doctor appointments and diagnostic tests | Done | Per-patient channel choice. Medicine doses are reminded at their time, and missed doses alert family. Appointment and test reminders go out about 2 hours before, with fasting and preparation advice for tests. **SMS, WhatsApp and voice are delivered through Twilio when configured. Without credentials, each attempt is logged as `not_configured` and was not sent.** |
| AI emergency alert: detects falls, abnormal heart rate, panic button; alerts family, care manager, ambulance | Done | `raiseAlert` notifies family, care manager and admins. SOS and falls automatically alert the nearest ambulance. |

## 4. Mobile app features

The brief specifies Flutter mobile apps. A Flutter app (`mobile/`) covers the core patient and caregiver flows. **Every** feature is also available in the responsive, installable web portal, which works on phones.

| Patient app feature | Web portal | Flutter app |
|---|---|---|
| Home service booking | Done | Done |
| Video consultation | Done (WebRTC) | Not built (use web) |
| Digital health records | Done (timeline and uploads) | Not built (use web) |
| Medicine delivery | Done | Not built (use web) |
| AI health assistant | Done | Done |
| Live doctor tracking | Done (map and ETA) | Status only. The map is in web. |
| Emergency SOS | Done | Done (with GPS) |
| Subscription plans | Done | Not built (use web) |
| Family monitoring dashboard | Done | Directs family to web |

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

React, Flutter, Node.js/Express and PostgreSQL are as specified. **MongoDB is not used** (rationale in ARCHITECTURE.md). Azure: deployment is documented for App Service and Azure Database for PostgreSQL, Azure OpenAI is integrated (unverified without keys), and IoT Hub is supported through the ingestion endpoint. **Azure Health Bot, Azure AI Vision and Azure Machine Learning are not used.**

## 8. Platform workflow: Done

All nine steps run end to end, covered by `test/workflow.test.js` and verified in the browser: request → AI review → nearest professional → home visit (travel, live tracking, GPS check-in) → diagnosis and treatment → records updated (report, prescription into the schedule, vitals) → family notified → monitoring → follow-up booked with the same professional.

## 9. Additional revenue streams

| Brief | Status |
|---|---|
| Subscription plans | Done: plans, allowances, care manager, plan history. Payment status is tracked; **no payment gateway is integrated** (payment is collected by UPI or cash and marked as paid by the professional or admin). |
| Corporate wellness, insurance collaborations | Partial: enquiry capture and admin follow-up only. No corporate or insurer accounts or billing. |
| Diagnostic partnerships, pharmacy partnerships (commissions) | Partial: partner enquiries and medicine ordering exist. No partner-lab or partner-pharmacy routing or commission accounting. The visit revenue split (80% professional, 20% platform) is computed. |

## 10. Specialised divisions

| Brief | Status |
|---|---|
| Senior Living Support: daily check-in, companion services, meal monitoring, emotional wellness | Done (bookable caregiver services) |
| Home ICU: oxygen, ventilator, critical-care monitoring | Partial: assessment requests (enquiries) only, plus oxygen-concentrator and hospital-bed rentals. ICU set-up is an offline clinical process. |
| Rehabilitation Center: stroke, orthopaedic, elderly mobility | Done (physiotherapy programmes) |

## 11. AI innovations

| Brief | Status |
|---|---|
| AI fall detection using cameras and wearables, with immediate alerts | Partial: wearable fall events trigger immediate critical alerts and automatic ambulance alerting. **Camera-based detection (computer vision) is not built.** |
| AI loneliness detection: interaction patterns → video calls, companion visits, family alerts | Done: 14-day contact patterns (visits, calls, family check-ins) and caregiver mood notes. A daily sweep alerts family and recommends calls or companion visits. |
| AI voice health analysis: cognitive decline, Parkinson's, emotional distress | **Not built.** It needs validated speech-analysis models and clinical data; it is out of scope for this pilot. |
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

- Real deliveries through Azure OpenAI and Twilio (no credentials).
- The Docker image build (Docker not installed).
- Native Android and iOS builds. The Flutter app was verified with `flutter analyze`, widget tests, a web build and the live-API smoke test.
- Two-person video calls between real devices. Signalling is covered by tests, but media relay depends on the network (configure TURN for production).
