# CareCall mobile (Flutter)

One app for two audiences. The account that signs in decides which experience is shown:

- **Patient app**
  - **Home:** a large SOS button (shares GPS when permitted), today's medicines with a "Taken" button, upcoming visits, latest readings and active alerts.
  - **Visits:** upcoming visits with live status, and booking (service, home or video, standard or priority slot, date and time, notes).
  - **Assistant:** symptom check with urgency, reasons and safe first steps. It can book a visit or raise an SOS automatically if you allow it.
  - **Health:** recent readings and manual entry.
  - **More:** health records (summary, visit reports, documents), pharmacy and equipment (cart, prescription check, orders) and care plans.
  - **Visit detail:** live tracking map with ETA, joining the video call, paying online (both open the web portal in the browser), the visit report and cancelling.
- **Caregiver app** (doctors, nurses, physiotherapists, caregivers, lab technicians)
  - **Schedule:** upcoming visits, plus AI recommendations for each patient.
  - **Visit:** start travel, which streams live location to the family's map. Then check in by GPS, record vitals, write care notes, and complete the visit with an assessment, follow-up and payment collected.
  - **Earnings:** your payouts.

Family members and the operations desk use the web portal. The app tells them so after they sign in.

## Run

```bash
flutter pub get
```

On an Android emulator, with the API running locally:

```bash
flutter run --dart-define=API_URL=http://10.0.2.2:4000
```

On Chrome or the iOS simulator:

```bash
flutter run -d chrome --dart-define=API_URL=http://localhost:4000
```

Set `WEB_URL` too if the web portal is not served from the API's address (for example `--dart-define=WEB_URL=http://localhost:5173` in development). It is used for video calls, online payment and document uploads.

The app authenticates with a Bearer token stored in `shared_preferences`. The token is the same session JWT the web portal keeps in a cookie.

## Verify

```bash
flutter analyze
```

```bash
flutter test
```

To exercise every endpoint the screens use against a running server with the demo data loaded:

```bash
dart run tool/api_smoke.dart http://localhost:4000
```

## Structure

```
lib/
  main.dart        App and role-based routing
  api.dart         JSON client and ApiException (field errors from the API)
  session.dart     Sign-in state and token persistence
  theme.dart       CareCall palette, larger base text for older users
  ui.dart          Formatting (₹ with lakh grouping, IST-friendly times) and shared widgets
  screens/
    login.dart
    patient.dart   Patient shell, home, SOS, assistant, readings
    pro.dart       Caregiver shell, schedule, visit workflow, live location, earnings
```
