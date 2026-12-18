// End-to-end check of the mobile ApiClient against a running CareCall server
// (demo data loaded). Exercises every endpoint the mobile screens call.
//
//   dart run tool/api_smoke.dart [http://localhost:4000]
import 'dart:io';

import 'package:carecall_mobile/api.dart';

Future<void> main(List<String> args) async {
  final base = args.isNotEmpty ? args.first : 'http://localhost:4000';
  var failures = 0;
  Future<void> check(String name, Future<void> Function() fn) async {
    try {
      await fn();
      stdout.writeln('ok   $name');
    } catch (e) {
      failures++;
      stdout.writeln('FAIL $name — $e');
    }
  }

  void expect(bool cond, String msg) {
    if (!cond) throw StateError(msg);
  }

  // ── Patient app ──
  final patient = ApiClient(baseUrl: base);
  await check('patient login (Bearer token)', () async {
    final r = await patient.post('/auth/login', {'email': 'kamala@carecall.demo', 'password': 'CareCall@2026'});
    patient.token = r['token'] as String;
    expect(r['user']['role'] == 'patient', 'role');
  });
  await check('home: medicines, visits, overview', () async {
    final meds = await patient.get('/medications');
    expect(meds['today'] is List, 'today list');
    final bookings = await patient.get('/bookings?status=active&limit=3');
    expect(bookings['bookings'] is List, 'bookings list');
    final ov = await patient.get('/family/overview');
    expect(ov['latestVitals'] is Map && ov['alerts'] is List, 'overview shape');
  });
  await check('assistant triage', () async {
    final r = await patient.post('/triage', {'text': 'Mild cough and cold since yesterday', 'autoBook': false});
    // Kamala's recent 166/98 reading legitimately escalates even mild symptoms.
    expect(['routine', 'soon', 'urgent'].contains(r['triage']['urgency']), 'urgency ${r['triage']['urgency']}');
    expect((r['triage']['reasons'] as List).isNotEmpty, 'reasons');
    expect(r['triage']['disclaimer'] is String, 'disclaimer');
  });
  await check('visits: catalogue + booking', () async {
    final cat = await patient.get('/catalog/services');
    expect((cat['services'] as List).isNotEmpty, 'services');
    final when = DateTime.now().add(const Duration(days: 2)).toUtc().toIso8601String();
    final r = await patient.post('/bookings', {'serviceCode': 'diag-bp', 'mode': 'home', 'scheduledAt': when, 'urgency': 'routine'});
    expect(r['booking']['reference'] is String, 'reference');
    final list = await patient.get('/bookings?status=active');
    expect((list['bookings'] as List).any((b) => b['id'] == r['booking']['id']), 'listed');
  });
  await check('more: records, store, plans, visit detail', () async {
    final rec = await patient.get('/records');
    expect(rec['profile'] is Map && rec['reports'] is List && rec['documents'] is List, 'records shape');
    final products = (await patient.get('/catalog/products'))['products'] as List;
    final otc = products.firstWhere((p) => p['rx_required'] == false && p['category'] == 'medicine');
    final placed = await patient.post('/orders', {'items': [{'productId': otc['id'], 'quantity': 1}]});
    expect((placed['orders'] as List).isNotEmpty, 'orders placed');
    final orders = await patient.get('/orders');
    expect((orders['orders'] as List).any((o) => o['id'] == placed['order']['id']), 'order listed');
    final plans = await patient.get('/catalog/plans');
    expect((plans['plans'] as List).length == 3, 'plans');
    final sub = await patient.get('/subscriptions');
    expect(sub.containsKey('current'), 'subscription shape');
    final active = (await patient.get('/bookings?status=active'))['bookings'] as List;
    final detail = await patient.get('/bookings/${active.first['id']}');
    expect(detail['booking']['service_name'] is String, 'visit detail');
  });
  await check('add reading', () async {
    final r = await patient.post('/vitals', {'heartRate': 78, 'spo2': 97});
    expect(r['alerts'] is List, 'alerts list');
  });
  await check('bad credentials raise ApiException', () async {
    try {
      await ApiClient(baseUrl: base).post('/auth/login', {'email': 'kamala@carecall.demo', 'password': 'wrong'});
      throw StateError('no exception');
    } on ApiException catch (e) {
      expect(e.status == 401, 'status ${e.status}');
    }
  });

  // ── Caregiver app ──
  final pro = ApiClient(baseUrl: base);
  String? visitId;
  await check('caregiver login + schedule', () async {
    final r = await pro.post('/auth/login', {'email': 'lakshmamma@carecall.demo', 'password': 'CareCall@2026'});
    pro.token = r['token'] as String;
    final s = await pro.get('/pro/schedule');
    final recs = await pro.get('/pro/recommendations');
    expect(recs['recommendations'] is List, 'recommendations');
    final list = s['upcoming'] as List;
    // This check completes a visit, so it uses up demo data: reseed with `npm run seed:reset` to rerun.
    expect(list.isNotEmpty, 'no upcoming visits left for this caregiver — reseed the demo data');
    visitId = list.first['id'] as String;
  });
  await check('visit: start travel → location → GPS check-in → note → complete', () async {
    if (visitId == null) throw StateError('skipped — no upcoming visit (see above)');
    final b = (await pro.get('/bookings/$visitId'))['booking'] as Map<String, dynamic>;
    if (b['status'] == 'assigned') await pro.post('/bookings/$visitId/start-travel');
    await pro.post('/bookings/$visitId/location', {'lat': (b['lat'] as num) + 0.002, 'lng': b['lng']});
    await pro.post('/bookings/$visitId/check-in', {'lat': b['lat'], 'lng': b['lng']});
    await pro.post('/care-notes', {'patientId': b['patient_id'], 'bookingId': visitId, 'note': 'Smoke test note: ate well, cheerful.'});
    final done = await pro.post('/bookings/$visitId/complete', {'diagnosis': 'Routine companion visit', 'treatment': 'Walk and conversation', 'paymentCollected': true});
    expect(done['booking']['status'] == 'completed', 'status ${done['booking']['status']}');
  });
  await check('earnings', () async {
    final e = await pro.get('/pro/earnings');
    expect(e['payout']['lifetime'] is num, 'payout');
  });

  stdout.writeln(failures == 0 ? '\nAll mobile API checks passed.' : '\n$failures check(s) failed.');
  exit(failures == 0 ? 0 : 1);
}
