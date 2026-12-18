# Deployment

The production unit is **one Node.js service**. It serves the API, Socket.IO and the built React portal, and talks to a **PostgreSQL** database. The steps below target Microsoft Azure, as the brief specifies, but any host that runs Node 22+ or a container works.

> **What has and hasn't been verified locally**
> - Verified: the production configuration (`NODE_ENV=production`, the built portal served by the API, strict CSP, secure cookies, service worker), checked with `node server/scripts/prod-check.js`.
> - Verified: the PostgreSQL driver path, tested over the real PostgreSQL wire protocol.
> - Not verified: the `Dockerfile` (Docker was not available on the build machine), and actual Azure, Azure OpenAI and Twilio calls (no credentials were available).

## 0. One-command infrastructure (Bicep)

`infra/main.bicep` creates the PostgreSQL Flexible Server, the `carecall` database, a firewall rule for Azure services, a Linux App Service plan and the web app. Web sockets, the health check and all application settings are configured, and optional integration keys are empty until you fill them in.

```bash
az group create -n carecall-rg -l centralindia
```

```bash
az deployment group create -g carecall-rg -f infra/main.bicep -p appName=<unique-name> postgresAdminPassword='<strong password>' jwtSecret='<64 hex chars>'
```

The template was written against the documented resource schemas but **could not be validated here** (no Azure CLI). Run `az bicep build -f infra/main.bicep` first. If you use it, steps 1–2 below are done for you, apart from building and uploading the code.

**Deploying code with GitHub Actions:** push the repository to GitHub, add the repository variable `AZURE_WEBAPP_NAME` and the secret `AZURE_WEBAPP_PUBLISH_PROFILE` (from App Service → Download publish profile), then run **Actions → Deploy to Azure App Service**. `ci.yml` runs the API tests, the web build and the Flutter checks on every push.

## 1. Database: Azure Database for PostgreSQL (Flexible Server)

1. Create a Flexible Server running PostgreSQL 16 or 17, in Central India for data residency.
2. Create a database called `carecall` and allow access from your App Service (VNet integration, or the "Allow Azure services" firewall rule).
3. Build the connection string: `postgres://USER:PASSWORD@HOST.postgres.database.azure.com:5432/carecall?sslmode=require`
4. The schema is created automatically on first start. `gen_random_uuid()` is part of core PostgreSQL 13+, so no extensions are needed.

## 2. Application: Azure App Service (Linux, Node 22 LTS or later)

```bash
npm run setup
```

```bash
npm run build
```

Deploy the repository, with `client/dist` and `server/node_modules` included, or use the Dockerfile (option B). Set the startup command to `node server/src/index.js`.

**Application settings** (environment variables):

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `JWT_SECRET` | A long random string, e.g. from `openssl rand -hex 32` (required) |
| `DATABASE_URL` | The connection string from step 1 |
| `CORS_ORIGINS` | `https://<your-app>.azurewebsites.net` (plus any custom domain) |
| `UPLOAD_DIR` | `/home/carecall/uploads` (persistent storage on App Service) |
| `APP_TIMEZONE` | `Asia/Kolkata` |

Also turn on **Web sockets** (Configuration → General settings), because Socket.IO needs it. With more than one instance, enable **ARR affinity** or add a Socket.IO Redis adapter.

Then create the first operations admin. Run this from the App Service SSH console, or locally with `DATABASE_URL` set:

```bash
ADMIN_PASSWORD='a-strong-password' npm run create-admin --prefix server -- --email ops@yourdomain.in --name "Operations Desk"
```

### Option B: container (Azure Container Apps or App Service for Containers)

```bash
docker build -t carecall .
```

```bash
docker run -p 4000:4000 -e JWT_SECRET=... -e DATABASE_URL=... -e CORS_ORIGINS=https://... carecall
```

To publish a demo deployment with the demo dataset and one-click demo logins:

```bash
docker build --build-arg VITE_SHOW_DEMO=true -t carecall-demo .
```

Run that image with `-e SEED_DEMO=true`. Never do this for a real deployment.

## 3. Optional integrations

**Azure OpenAI (health assistant)**
1. Deploy a chat model (for example `gpt-4o-mini`) in Azure OpenAI.
2. Set `AZURE_OPENAI_ENDPOINT` (`https://<resource>.openai.azure.com`), `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_DEPLOYMENT` (your deployment name). Optionally set `AZURE_OPENAI_API_VERSION` (default `2024-10-21`).
3. Check Admin → System. Triage responses will then report `engine: azure-openai`.

**Razorpay (online payments)**
1. In the Razorpay dashboard, create API keys. Start in test mode.
2. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. Add a webhook to `https://<site>/api/payments/webhook` for `payment.captured` and `order.paid`, with a secret, and set that secret as `RAZORPAY_WEBHOOK_SECRET`.
4. "Pay online" then appears on unpaid visits, plans and orders. Payments are confirmed by a signature check in the browser flow and again by the webhook if the browser closes. Admin → System shows the status.

**Twilio (SMS, WhatsApp, voice reminders and alerts)**
- Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_SMS_FROM` (an SMS- and voice-capable number). For WhatsApp, also set `TWILIO_WHATSAPP_FROM` (an approved sender).
- Indian numbers are normalised to E.164 (+91…).
- For commercial SMS in India, register your sender ID and templates on the DLT platform first.
- Every attempt, and whether it was sent, failed or not configured, is visible in Admin → System.

**Wearables through Azure IoT Hub**
1. Register each patient's device in the app (Health monitor → Connect device) to get its key.
2. In IoT Hub, add a message route to an Azure Function (or Event Grid → webhook). It should POST each telemetry message to `https://<app>/api/ingest/vitals` with the header `X-Device-Key: <key>` and a body such as `{"heartRate":78,"spo2":97,"systolic":128,"diastolic":82,"fallDetected":false}`. Batches are accepted as `{"readings":[...]}`.

**Video calls**
- WebRTC uses Google's public STUN server. Families on mobile networks behind symmetric NAT need a TURN relay, such as Azure Communication Services TURN or coturn.
- Pass it to the client build with `VITE_TURN_URL`, `VITE_TURN_USERNAME` and `VITE_TURN_CREDENTIAL`.

**Geocoding**
- Address search is proxied to OpenStreetMap Nominatim, with caching and rate limiting.
- For production volume, switch to a commercial geocoder (Azure Maps Search) in `server/src/routes/catalog.js`, because Nominatim's public service allows about 1 request per second.

## 4. Mobile app (Flutter)

Build against your production API.

Android:

```bash
flutter build appbundle --dart-define=API_URL=https://<your-app>.azurewebsites.net
```

iOS (requires macOS with Xcode):

```bash
flutter build ipa --dart-define=API_URL=https://<your-app>.azurewebsites.net
```

Location permissions are already declared (`ACCESS_FINE_LOCATION` in the Android manifest, `NSLocationWhenInUseUsageDescription` in iOS `Info.plist`). Before store submission, set your own application id / bundle id (currently `in.carecall.carecall_mobile`), signing configuration and app icons. No Android or iOS device build was produced on the development machine; the app was verified with `flutter analyze`, widget tests, a web build and the API smoke test.

The mobile app uses Bearer tokens, so it needs no CORS entry. A Flutter **web** build served from another origin must be added to `CORS_ORIGINS`.

## 5. Operations checklist

- [ ] `JWT_SECRET` set, and `SEED_DEMO` unset or `false`
- [ ] Database backups enabled (Flexible Server has automatic backups; set a retention period)
- [ ] `UPLOAD_DIR` on persistent storage, or moved to Azure Blob Storage for multi-instance setups
- [ ] Web sockets enabled
- [ ] First admin created, and professionals verified in Admin → People before they receive visits
- [ ] DLT registration done before enabling SMS in India
- [ ] Health check pointed at `GET /api/health`
