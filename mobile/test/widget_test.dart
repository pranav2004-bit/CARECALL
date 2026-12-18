import 'dart:convert';

import 'package:carecall_mobile/api.dart';
import 'package:carecall_mobile/main.dart';
import 'package:carecall_mobile/session.dart';
import 'package:carecall_mobile/ui.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Fake CareCall API — just enough of the real responses to drive the UI.
MockClient fakeApi() => MockClient((req) async {
      final path = req.url.path;
      Map<String, dynamic> body = {};
      if (path.endsWith('/auth/login')) {
        final creds = jsonDecode(req.body) as Map<String, dynamic>;
        if (creds['password'] != 'right-password') {
          return http.Response(jsonEncode({'error': 'Email or password is incorrect'}), 401, headers: {'content-type': 'application/json'});
        }
        body = {
          'token': 't0k3n',
          'user': {'id': 'p1', 'role': 'patient', 'name': 'Kamala Iyer'},
        };
      } else if (path.endsWith('/medications')) {
        body = {
          'medications': [],
          'today': [
            {'id': 'd1', 'name': 'Metformin', 'dosage': '500 mg', 'scheduled_for': DateTime.now().toUtc().toIso8601String(), 'status': 'pending'},
          ],
        };
      } else if (path.endsWith('/bookings')) {
        body = {'bookings': []};
      } else if (path.endsWith('/family/overview')) {
        body = {
          'latestVitals': {
            'blood_pressure': {'systolic': 128, 'diastolic': 82},
            'heart_rate': null,
            'spo2': null,
            'glucose': null,
          },
          'alerts': [],
        };
      }
      return http.Response(jsonEncode(body), 200, headers: {'content-type': 'application/json'});
    });

void main() {
  test('server addresses typed by people are cleaned up', () {
    expect(ApiClient.normaliseServer('carecall.onrender.com'), 'https://carecall.onrender.com');
    expect(ApiClient.normaliseServer(' https://carecall.onrender.com/api/ '), 'https://carecall.onrender.com');
    expect(ApiClient.normaliseServer('http://192.168.1.5:4000/'), 'http://192.168.1.5:4000');
    expect(ApiClient.normaliseServer(''), isNull);
  });

  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('Indian rupee formatting groups lakhs', () {
    expect(inr(499), '₹499');
    expect(inr(25000), '₹25,000');
    expect(inr(125000), '₹1,25,000');
  });

  testWidgets('wrong password shows the server error', (tester) async {
    final session = Session(ApiClient(client: fakeApi(), baseUrl: 'http://test'));
    await session.restore();
    await tester.pumpWidget(CareCallApp(session: session));
    await tester.enterText(find.byType(TextField).at(0), 'kamala@example.com');
    await tester.enterText(find.byType(TextField).at(1), 'nope');
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Email or password is incorrect'), findsOneWidget);
  });

  testWidgets('patient signs in and sees SOS and today’s medicines', (tester) async {
    final session = Session(ApiClient(client: fakeApi(), baseUrl: 'http://test'));
    await session.restore();
    await tester.pumpWidget(CareCallApp(session: session));
    await tester.enterText(find.byType(TextField).at(0), 'kamala@example.com');
    await tester.enterText(find.byType(TextField).at(1), 'right-password');
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Hello, Kamala'), findsOneWidget);
    expect(find.text('SOS — get help now'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Metformin'), 200);
    expect(find.text('Metformin'), findsOneWidget);
    expect(find.widgetWithText(FilledButton, 'Taken'), findsOneWidget);
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('Visits'), findsOneWidget);
    await tester.tap(find.text('More'));
    await tester.pumpAndSettle();
    expect(find.text('Health records'), findsOneWidget);
    expect(find.text('Pharmacy & equipment'), findsOneWidget);
    expect(find.text('Care plans'), findsOneWidget);
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('carecall.token'), 't0k3n');
  });
}
