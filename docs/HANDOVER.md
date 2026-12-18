# Handover: what you need to connect

Everything that can be built without your accounts, keys or devices is built and tested. **For a zero-cost pilot, follow `FREE_PILOT.md` instead**: it needs only free GitHub, Neon and Render accounts (plus Gmail for optional email alerts). Each item below is ready and only needs your access. They are listed in a sensible order. Nothing breaks if you skip one: each feature falls back as described.

## 1. Accounts and keys

| # | What | Where it goes | What it switches on | Until then |
|---|---|---|---|---|
| 1 | **Azure subscription** | Run `infra/main.bicep` (see DEPLOYMENT.md §2) | Hosting: App Service + Azure Database for PostgreSQL | Runs locally on embedded PostgreSQL |
| 2 | **Strong `JWT_SECRET` and database password** | Bicep parameters (`jwtSecret`, `postgresAdminPassword`) | Secure sessions in production | Required: the server refuses to start in production without `JWT_SECRET` |
| 3 | **First admin login** | `ADMIN_PASSWORD=… npm run create-admin --prefix server -- --email you@domain`, or set `ADMIN_EMAIL` and `ADMIN_PASSWORD` on the host (created on first start) | Operations desk access | Demo data is off in production by default |
| 4 | **Azure OpenAI** (endpoint, key, deployment) | App settings `AZURE_OPENAI_*` | Model-assisted triage (the safety rules stay as a floor) | Clinical safety rules only |
| 5 | **Twilio** (SID, token, SMS/voice number, WhatsApp sender) and **DLT registration** in India | App settings `TWILIO_*` | SMS, WhatsApp and voice-call reminders and alerts | In-app notifications; attempts logged as "not configured" in Admin → System |
| 5b | **SMTP** (free: Gmail app password or Brevo) | App settings `SMTP_*`, plus `PUBLIC_URL` for links | Urgent alerts by email | Browser push and in-app alerts only |
| 6 | **Razorpay** (key id, key secret, webhook secret) | App settings `RAZORPAY_*`; webhook URL `https://<site>/api/payments/webhook` for `payment.captured` and `order.paid` | "Pay online" on visits, plans and orders | Pay by UPI or cash, marked paid by hand |
| 7 | **TURN relay** (e.g. Azure Communication Services or coturn) | Client build vars `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` | Video calls on strict mobile networks | Video works on most networks via STUN |
| 8 | **GitHub repository** | Push this repo; add variable `AZURE_WEBAPP_NAME` and secret `AZURE_WEBAPP_PUBLISH_PROFILE` | CI on every push; one-click deploy (Actions → Deploy) | Build and deploy by hand |

## 2. Devices and app stores

| # | What | Notes |
|---|---|---|
| 9 | **Android signing key and Play Console** | `flutter build appbundle --dart-define=API_URL=https://<site>`. Set your own application id (currently `in.carecall.carecall_mobile`) and icons. |
| 10 | **Apple developer account and a Mac with Xcode** | `flutter build ipa --dart-define=API_URL=https://<site>`. Set the bundle id and signing team. |
| 11 | **Wearables / fall cameras** | Create a device key per patient in Health monitor → Connected devices, and point the device, its vendor cloud or an IoT Hub route at `POST /api/ingest/vitals` with header `X-Device-Key`. The format is in DEPLOYMENT.md §3. |

## 2b. Before real families join

| # | What | Notes |
|---|---|---|
| 11b | **Review the privacy notice and terms** | `client/src/pages/public/Legal.jsx`. Written for the DPDP Act 2023 but not reviewed by a lawyer. Set `VITE_SUPPORT_EMAIL`. If the wording changes, bump `LEGAL_VERSION` in `server/src/services/legal.js` and the page so people accept again. |
| 11c | **Check the Hindi and Kannada wording** | `client/src/lib/i18n.js`, written without a native-speaker review. |
| 11d | **Accept the Android SDK licences** | `flutter doctor --android-licenses` on the build machine, if the APK build asks for it. |

## 3. Business decisions to confirm

| # | Decision | Where it lives today |
|---|---|---|
| 12 | Prices not in the brief: diagnostics, physiotherapy, senior living, Home Health Check, Home ICU assessment (₹2,500) and ICU nurse (₹6,000/day), store items | `server/src/db/catalog.js` (applied on every start) |
| 13 | Plan allowances (Silver: 4 nursing visits; Gold: 2 doctor + 4 nursing; Platinum: 4 doctor + 8 nursing) | `PLANS` in `catalog.js` |
| 14 | Professional payout share (80%) and partner commission rates | `PROFESSIONAL_SHARE` in `routes/professional.js`; per partner in Admin → Partners |
| 15 | Vital-sign alert limits, including the ICU limits, to be reviewed by a clinician | `THRESHOLDS` and `ICU_THRESHOLDS` in `server/src/services/alerts.js` |
| 16 | Real partner organisations (the demo ones are fictional) | Admin → Partners → Add partner, then create their login |

## 4. What remains out of scope even with access

- **Trained predictive models.** Stroke, cardiac, diabetes and adherence indicators are transparent screening scores. Training real models (for example with Azure Machine Learning) needs labelled patient-outcome data and clinical validation.
- **Camera fall detection accuracy.** The Room monitor runs MoveNet in the browser. It needs a real trial (a person safely simulating falls on a mattress, plus everyday movements) to tune the thresholds in `client/src/lib/fallDetector.js`. The model downloads from TensorFlow Hub on first use; to self-host it, set `VITE_MOVENET_URL` to your copy of `model.json` and add that host to the CSP `connectSrc` in `server/src/app.js`.
- **Clinical-grade voice analysis.** Voice check-ins track pace, pauses and pitch against each person's own baseline as a screening signal. Detecting specific conditions needs validated speech models.
- **MongoDB and Azure Health Bot** are not used: PostgreSQL covers the data, and the health assistant is built in.

## 5. Checks you can run after connecting

- Admin → System shows each integration as connected or not.
- Health assistant: the response footer says "Assessed by Azure OpenAI with CareCall safety rules".
- Twilio: add your own number to a test patient and send an SOS. The message appears under Admin → System → Outbound messages with status `sent`.
- Razorpay (test mode first): pay for a visit with a test UPI ID or card. The visit shows "Paid", and the webhook delivery succeeds in the Razorpay dashboard.
- Mobile: run `dart run tool/api_smoke.dart https://<site>` against the deployed API with demo data, or adapt it to your own test accounts.
