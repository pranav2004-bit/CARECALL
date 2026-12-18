# Running the pilot for ₹0

This is the zero-cost setup for the pilot batch. Everything here uses free plans. Free plans
change, so check each provider's current limits when you sign up.

## What is already built for this

| Need | How CareCall handles it for free |
|---|---|
| Alerts to phones | **Browser push.** Each person opens Profile → *Alerts on this device* → *Turn on alerts*. No account or key needed: the server creates its own push keys. Works on Android, desktop and iPhone (iOS 16.4+, after "Add to Home Screen"). |
| Alerts by email | Urgent alerts (SOS, falls, dangerous vitals) are also emailed when SMTP is set. A Gmail **app password** or a free **Brevo** account is enough. |
| Payments | Collect **cash or UPI** in person. The doctor ticks "payment collected" and picks the method when finishing a visit. The desk can also record it under Bookings or Orders, and pharmacies can record cash on delivery. Each payment is logged with who recorded it and how. |
| Uploaded reports | Kept **in the database** (`FILE_STORAGE=database`), so free hosts that wipe their disk on restart lose nothing. |
| First admin login | Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` on the host. The account is created on the first start, so no shell is needed. |
| Health assistant | Built-in clinical safety rules. Azure OpenAI is optional. |
| Maps and addresses | OpenStreetMap, free. |
| Fall detection | Room monitor on a spare phone. Wearables are optional. |
| Mobile app | Install the web app from the browser ("Add to Home Screen"), or share the Android APK directly. No Play Store fee. |
| Emergency transport | The 108 call button. Ambulance partners can be added later. |
| Consent and privacy | Sign-up requires accepting the terms and privacy notice (`/terms`, `/privacy`), recorded with date and version. Everyone can download their data or delete their account from Profile → Privacy and your data. |
| Feedback | Families are asked to rate every completed visit (stars, "would you recommend" 0–10, comment). Ratings of 2★ or less alert the desk. |
| Pilot results | Admin → Pilot results: visits, punctuality, alerts and response times, medicine adherence, ratings and NPS, payments, engagement. Download the summary and visit list as CSV for your report. |
| Checking professionals | Professionals upload their registration certificate and ID in Profile. The desk opens and approves them under People before pressing Verify. |
| Languages | Home, SOS and medicine screens in Hindi and Kannada (Profile or the Home screen). |
| Android app | An APK you can share directly. On first launch, tap "Server" on the sign-in screen and enter your Render address. |

## Step by step (about 30 minutes)

You need a GitHub account, a Neon account and a Render account. All three are free.

1. **Put the code on GitHub.** Create an empty private repository and push this project to it.
2. **Create the database on Neon** (neon.tech). Make a project in the Singapore region and copy
   the connection string. It looks like `postgresql://…neon.tech/neondb?sslmode=require`.
3. **Deploy on Render** (render.com). Choose New → Blueprint, pick the repository, and Render
   reads `render.yaml`. Fill in:
   - `DATABASE_URL`: the Neon string from step 2
   - `PUBLIC_URL`: the address Render shows, e.g. `https://carecall.onrender.com` (you can
     add it after the first deploy)
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: your desk login (12+ characters)
   - SMTP values: optional, see step 5
4. **Sign in** at the Render address with the admin login. Then delete `ADMIN_PASSWORD` from
   Render's environment settings.
5. **Optional: free email alerts.** In your Google account, turn on 2-step verification and
   create an app password. Then set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`,
   `SMTP_USER=<the Gmail address>`, `SMTP_PASS=<app password>` and `SMTP_FROM=<the Gmail address>`.
   Admin → System shows whether email is on.
6. **Add the people.** Professionals register in the app and the desk verifies them under
   People. Families register and link to their parent with the family code.
7. **Turn on alerts** on every family member's and care manager's phone (Profile → Alerts on
   this device).
8. **Keep it awake.** In GitHub: Settings → Secrets and variables → Actions → Variables → New
   variable `PILOT_URL` = your Render address.
9. **Share the Android app** (optional): send `carecall.apk` (see below). People install it,
   tap **Server** on the sign-in screen and type your Render address once.

## The Android app

Build it on a computer with Flutter and the Android SDK:

```bash
cd mobile
flutter build apk --release
```

The file is `mobile/build/app/outputs/flutter-apk/app-release.apk`. Phones must allow
"Install unknown apps" for WhatsApp or the file manager. It is signed with a development key,
which is fine for a pilot but not for the Play Store. To skip typing the server address, build
with `--dart-define=API_URL=https://<your-render-address>`.

## Limits to know

- **Render free plan:** the server sleeps after about 15 minutes without visitors, so the first
  page after a quiet spell takes 30–60 seconds. While it is asleep, scheduled jobs (medicine
  reminders, missed-dose checks) do not run. The included GitHub workflow
  (`.github/workflows/keep-awake.yml`) pings the server every 10 minutes once you set the
  repository variable `PILOT_URL` to your Render address. Doses that came due while it slept
  still get a (late) reminder within the hour. Render's free plan gives about 750 hours a
  month, enough for one always-on service.
- **Neon free plan:** about 0.5 GB of storage. Uploaded files count towards this, so keep
  scans small (each file is limited to 10 MB).
- **Gmail:** roughly 500 emails a day.
- **Video calls:** they connect directly between the two browsers. Some mobile networks block
  that, and a TURN relay (paid, or a limited free tier) fixes it.
- **No SMS** until Twilio is added. Push and email cover alerts in the meantime.

## Before families join

- Have someone fluent check the Hindi and Kannada wording (`client/src/lib/i18n.js`).
- Have the privacy notice and terms (`client/src/pages/public/Legal.jsx`) read by your guide or
  a lawyer, and set `VITE_SUPPORT_EMAIL` at build time so they show a contact address.
- Messages written by the server (alerts, notifications) are still in English.

## Keep the pilot safe

Run the pilot with **volunteers who have agreed to take part**, such as your own families or
seniors who sign a consent form. Use real medical services only once professionals are
registered and verified, a privacy policy and consent form are in place (DPDP Act 2023), and
there is a clear disclaimer that CareCall does not replace emergency services.
