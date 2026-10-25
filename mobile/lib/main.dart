import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/login.dart';
import 'screens/patient.dart';
import 'screens/pro.dart';
import 'session.dart';
import 'theme.dart';
import 'ui.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final session = Session(ApiClient())..restore();
  runApp(CareCallApp(session: session));
}

/// CareCall mobile: the Patient app and the Caregiver app in one install.
/// The signed-in role decides which experience is shown.
class CareCallApp extends StatelessWidget {
  const CareCallApp({super.key, required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'CareCall',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          if (!session.ready) return const Scaffold(body: Center(child: CircularProgressIndicator()));
          if (session.user == null) return LoginScreen(session: session);
          switch (session.role) {
            case 'patient':
              return PatientShell(session: session);
            case 'professional':
              return ProShell(session: session);
            default:
              return _UseWebPortal(session: session);
          }
        },
      ),
    );
  }
}

class _UseWebPortal extends StatelessWidget {
  const _UseWebPortal({required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Logo(),
              const Spacer(),
              Text('Hi ${session.firstName}', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              Text(
                session.role == 'family'
                    ? 'The family dashboard lives in the CareCall web portal, which works on any phone browser. Open it to follow your parent’s health, visits and alerts.'
                    : 'The operations dashboard is available in the CareCall web portal.',
                style: const TextStyle(fontSize: 17),
              ),
              const Spacer(),
              OutlinedButton(onPressed: session.signOut, child: const Text('Sign out')),
            ]),
          ),
        ),
      );
}
