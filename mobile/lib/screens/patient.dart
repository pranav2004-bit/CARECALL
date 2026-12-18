import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';

import '../api.dart';
import '../session.dart';
import '../theme.dart';
import '../ui.dart';
import 'more.dart';
import 'visits.dart';

class PatientShell extends StatefulWidget {
  const PatientShell({super.key, required this.session});
  final Session session;

  @override
  State<PatientShell> createState() => _PatientShellState();
}

class _PatientShellState extends State<PatientShell> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final pages = [
      PatientHome(session: widget.session),
      VisitsScreen(api: widget.session.api),
      AssistantScreen(api: widget.session.api),
      HealthScreen(api: widget.session.api),
      MoreScreen(session: widget.session),
    ];
    return Scaffold(
      appBar: AppBar(
        title: const Logo(size: 30),
        actions: [
          IconButton(tooltip: 'Sign out', icon: const Icon(Icons.logout), onPressed: widget.session.signOut),
        ],
      ),
      body: SafeArea(child: pages[_tab]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.event_available_outlined), selectedIcon: Icon(Icons.event_available), label: 'Visits'),
          NavigationDestination(icon: Icon(Icons.auto_awesome_outlined), selectedIcon: Icon(Icons.auto_awesome), label: 'Assistant'),
          NavigationDestination(icon: Icon(Icons.monitor_heart_outlined), selectedIcon: Icon(Icons.monitor_heart), label: 'Health'),
          NavigationDestination(icon: Icon(Icons.menu), label: 'More'),
        ],
      ),
    );
  }
}

/// Big, unmistakable SOS. Confirms once, then alerts family, care manager and the desk.
class SosCard extends StatefulWidget {
  const SosCard({super.key, required this.api});
  final ApiClient api;

  @override
  State<SosCard> createState() => _SosCardState();
}

class _SosCardState extends State<SosCard> {
  bool _sending = false;
  bool _sent = false;

  Future<void> _send() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Send SOS?'),
        content: const Text('Your family, care manager and the CareCall emergency desk will be alerted straight away.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: CareColors.danger), onPressed: () => Navigator.pop(c, true), child: const Text('Send SOS')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _sending = true);
    Map<String, dynamic> body = {};
    try {
      final pos = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(timeLimit: Duration(seconds: 6)));
      body = {'lat': pos.latitude, 'lng': pos.longitude};
    } catch (_) {
      // Location unavailable — the home address on file is used.
    }
    try {
      await widget.api.post('/alerts/sos', body);
      if (mounted) setState(() => _sent = true);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) => Material(
        color: _sent ? CareColors.okSoft : CareColors.danger,
        borderRadius: BorderRadius.circular(20),
        child: InkWell(
          borderRadius: BorderRadius.circular(20),
          onTap: _sending || _sent ? null : _send,
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Row(children: [
              Icon(_sent ? Icons.check_circle : Icons.emergency_share, color: _sent ? CareColors.ok : Colors.white, size: 40),
              const SizedBox(width: 16),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(_sent ? 'Help is on the way' : (_sending ? 'Sending SOS…' : 'SOS — get help now'),
                      style: TextStyle(color: _sent ? CareColors.ok : Colors.white, fontSize: 20, fontWeight: FontWeight.w800)),
                  Text(_sent ? 'Your family and the emergency desk have been alerted.' : 'Tap once to alert your family and the emergency desk.',
                      style: TextStyle(color: _sent ? CareColors.ink : Colors.white.withValues(alpha: 0.9))),
                ]),
              ),
            ]),
          ),
        ),
      );
}

class PatientHome extends StatefulWidget {
  const PatientHome({super.key, required this.session});
  final Session session;

  @override
  State<PatientHome> createState() => _PatientHomeState();
}

class _PatientHomeState extends State<PatientHome> {
  late Future<List<Map<String, dynamic>>> _data;

  ApiClient get api => widget.session.api;

  @override
  void initState() {
    super.initState();
    _data = _load();
  }

  Future<List<Map<String, dynamic>>> _load() => Future.wait([api.get('/medications'), api.get('/bookings?status=active&limit=3'), api.get('/family/overview')]);

  void _reload() => setState(() => _data = _load());

  Future<void> _mark(Map<String, dynamic> dose, String status) async {
    try {
      await api.post('/doses/${dose['id']}', {'status': status});
      _reload();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: () async => _reload(),
      child: ListView(padding: const EdgeInsets.all(16), children: [
        Text('Hello, ${widget.session.firstName}', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w700, fontFamily: 'serif')),
        const SizedBox(height: 16),
        SosCard(api: api),
        const SizedBox(height: 16),
        AsyncView<List<Map<String, dynamic>>>(
          future: _data,
          onRetry: _reload,
          builder: (d) {
            final doses = (d[0]['today'] as List).cast<Map<String, dynamic>>();
            final bookings = (d[1]['bookings'] as List).cast<Map<String, dynamic>>();
            final vitals = d[2]['latestVitals'] as Map<String, dynamic>;
            final alerts = (d[2]['alerts'] as List).cast<Map<String, dynamic>>().where((a) => a['status'] != 'resolved').toList();
            return Column(children: [
              for (final a in alerts)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(color: a['severity'] == 'critical' ? CareColors.dangerSoft : CareColors.warnSoft, borderRadius: BorderRadius.circular(14)),
                    child: Row(children: [
                      const Icon(Icons.warning_amber_rounded),
                      const SizedBox(width: 10),
                      Expanded(child: Text('${a['title']} — ${a['message']}')),
                    ]),
                  ),
                ),
              SectionCard(
                title: 'Today’s medicines',
                child: doses.isEmpty
                    ? const Text('No medicines scheduled today.', style: TextStyle(color: CareColors.ink3))
                    : Column(children: [
                        for (final dose in doses)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Row(children: [
                              SizedBox(width: 78, child: Text(timeOfDay(dose['scheduled_for'] as String), style: const TextStyle(fontWeight: FontWeight.w700))),
                              Expanded(
                                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                  Text(dose['name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                                  Text(dose['dosage'] as String, style: const TextStyle(color: CareColors.ink3, fontSize: 14)),
                                ]),
                              ),
                              if (dose['status'] == 'pending' && parseTime(dose['scheduled_for'] as String).isBefore(DateTime.now().add(const Duration(hours: 2))))
                                FilledButton(onPressed: () => _mark(dose, 'taken'), style: FilledButton.styleFrom(minimumSize: const Size(80, 44)), child: const Text('Taken'))
                              else
                                Chip2(
                                  {'taken': 'Taken', 'missed': 'Missed', 'skipped': 'Skipped'}[dose['status']] ?? 'Upcoming',
                                  fg: dose['status'] == 'taken' ? CareColors.ok : dose['status'] == 'missed' ? CareColors.danger : CareColors.ink3,
                                  bg: dose['status'] == 'taken' ? CareColors.okSoft : dose['status'] == 'missed' ? CareColors.dangerSoft : const Color(0xFFF1ECE3),
                                ),
                            ]),
                          ),
                      ]),
              ),
              const SizedBox(height: 16),
              SectionCard(
                title: 'Upcoming visits',
                child: bookings.isEmpty
                    ? const Text('No upcoming visits. Book one from the Visits tab or ask the assistant.', style: TextStyle(color: CareColors.ink3))
                    : Column(children: [
                        for (final b in bookings)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text(b['service_name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text('${dayLabel(b['scheduled_at'] as String)}, ${timeOfDay(b['scheduled_at'] as String)} · ${b['professional_name'] ?? 'Assigning…'}'),
                            trailing: StatusChip(b['status'] as String),
                          ),
                      ]),
              ),
              const SizedBox(height: 16),
              SectionCard(
                title: 'Latest readings',
                child: Wrap(spacing: 10, runSpacing: 10, children: [
                  _VitalTile('Blood pressure', vitals['blood_pressure'] == null ? '—' : '${vitals['blood_pressure']['systolic']}/${vitals['blood_pressure']['diastolic']}'),
                  _VitalTile('Heart rate', vitals['heart_rate'] == null ? '—' : '${vitals['heart_rate']['value']} bpm'),
                  _VitalTile('Oxygen', vitals['spo2'] == null ? '—' : '${vitals['spo2']['value']}%'),
                  _VitalTile('Sugar', vitals['glucose'] == null ? '—' : '${vitals['glucose']['value']}'),
                ]),
              ),
            ]);
          },
        ),
      ]),
    );
  }
}

class _VitalTile extends StatelessWidget {
  const _VitalTile(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Container(
        width: 140,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: CareColors.paper, borderRadius: BorderRadius.circular(12)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(color: CareColors.ink3, fontSize: 13, fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
        ]),
      );
}

class AssistantScreen extends StatefulWidget {
  const AssistantScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<AssistantScreen> createState() => _AssistantScreenState();
}

class _AssistantScreenState extends State<AssistantScreen> {
  final _text = TextEditingController();
  bool _busy = false;
  bool _autoBook = false;
  Map<String, dynamic>? _result;
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _ask() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await widget.api.post('/triage', {'text': _text.text.trim(), 'autoBook': _autoBook});
      setState(() => _result = r);
    } on ApiException catch (e) {
      setState(() => _error = e.fieldErrors['text'] ?? e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = _result?['triage'] as Map<String, dynamic>?;
    const tone = {
      'emergency': (CareColors.danger, CareColors.dangerSoft, 'This may be an emergency'),
      'urgent': (CareColors.warn, CareColors.warnSoft, 'See a doctor within a few hours'),
      'soon': (CareColors.brand, CareColors.brandSoft, 'Book a visit in the next day or two'),
      'routine': (CareColors.ok, CareColors.okSoft, 'Nothing urgent found'),
    };
    return ListView(padding: const EdgeInsets.all(16), children: [
      Text('How are you feeling?', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700, fontFamily: 'serif')),
      const SizedBox(height: 6),
      const Text('Describe it in your own words. The assistant checks your age, conditions and latest readings.', style: TextStyle(color: CareColors.ink3)),
      const SizedBox(height: 16),
      TextField(controller: _text, minLines: 3, maxLines: 6, decoration: InputDecoration(hintText: 'e.g. I feel dizzy and my BP was 160/95', errorText: _error)),
      CheckboxListTile(
        contentPadding: EdgeInsets.zero,
        value: _autoBook,
        onChanged: (v) => setState(() => _autoBook = v ?? false),
        title: const Text('Book a visit or send an SOS for me if needed', style: TextStyle(fontSize: 15)),
        controlAffinity: ListTileControlAffinity.leading,
      ),
      FilledButton.icon(onPressed: _busy ? null : _ask, icon: const Icon(Icons.auto_awesome), label: Text(_busy ? 'Checking…' : 'Check symptoms')),
      if (t != null) ...[
        const SizedBox(height: 20),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: tone[t['urgency']]!.$2, borderRadius: BorderRadius.circular(16)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(tone[t['urgency']]!.$3, style: TextStyle(color: tone[t['urgency']]!.$1, fontWeight: FontWeight.w800, fontSize: 18)),
            const SizedBox(height: 4),
            Text(t['recommendedAction'] as String),
          ]),
        ),
        if (_result?['booking'] != null)
          Padding(padding: const EdgeInsets.only(top: 12), child: Text('Visit booked: ${_result!['booking']['reference']}${_result!['booking']['professionalName'] != null ? ' with ${_result!['booking']['professionalName']}' : ''}.', style: const TextStyle(fontWeight: FontWeight.w700))),
        if (_result?['alert'] != null) const Padding(padding: EdgeInsets.only(top: 12), child: Text('SOS raised — your family and the emergency desk have been alerted.', style: TextStyle(fontWeight: FontWeight.w700, color: CareColors.danger))),
        const SizedBox(height: 12),
        const Text('Why', style: TextStyle(fontWeight: FontWeight.w700)),
        for (final r in (t['reasons'] as List)) Padding(padding: const EdgeInsets.only(top: 4), child: Text('• $r')),
        if ((t['careSteps'] as List).isNotEmpty) ...[
          const SizedBox(height: 12),
          const Text('What you can do now', style: TextStyle(fontWeight: FontWeight.w700)),
          for (final r in (t['careSteps'] as List)) Padding(padding: const EdgeInsets.only(top: 4), child: Text('• $r')),
        ],
        const SizedBox(height: 12),
        Text(t['disclaimer'] as String, style: const TextStyle(color: CareColors.ink3, fontSize: 13)),
      ],
    ]);
  }
}

/// Add a reading + recent history. Also used by caregivers (patientId set).
class ReadingSheet extends StatefulWidget {
  const ReadingSheet({super.key, required this.api, this.patientId});
  final ApiClient api;
  final String? patientId;

  @override
  State<ReadingSheet> createState() => _ReadingSheetState();
}

class _ReadingSheetState extends State<ReadingSheet> {
  final _fields = {
    'systolic': TextEditingController(),
    'diastolic': TextEditingController(),
    'heartRate': TextEditingController(),
    'spo2': TextEditingController(),
    'glucose': TextEditingController(),
  };
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in _fields.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final body = <String, dynamic>{
      for (final e in _fields.entries)
        if (e.value.text.trim().isNotEmpty) e.key: int.tryParse(e.value.text.trim()),
      if (widget.patientId != null) 'patientId': widget.patientId,
    };
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await widget.api.post('/vitals', body);
      if (!mounted) return;
      final alerts = res['alerts'] as List;
      Navigator.pop(context, alerts.isEmpty ? 'Reading saved' : '${alerts.first['title']} — family alerted');
    } on ApiException catch (e) {
      setState(() => _error = e.fieldErrors.values.isNotEmpty ? e.fieldErrors.values.first : e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _num(String key, String label) => Expanded(
        child: TextField(controller: _fields[key], keyboardType: TextInputType.number, decoration: InputDecoration(labelText: label)),
      );

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.fromLTRB(16, 16, 16, 16 + MediaQuery.of(context).viewInsets.bottom),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('Add a reading', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
          const SizedBox(height: 14),
          Row(children: [_num('systolic', 'BP upper'), const SizedBox(width: 10), _num('diastolic', 'BP lower')]),
          const SizedBox(height: 10),
          Row(children: [_num('heartRate', 'Heart rate'), const SizedBox(width: 10), _num('spo2', 'Oxygen %')]),
          const SizedBox(height: 10),
          Row(children: [_num('glucose', 'Sugar mg/dL'), const SizedBox(width: 10), const Spacer()]),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: const TextStyle(color: CareColors.danger, fontWeight: FontWeight.w700))),
          const SizedBox(height: 14),
          FilledButton(onPressed: _busy ? null : _save, child: const Text('Save reading')),
        ]),
      );
}

class HealthScreen extends StatefulWidget {
  const HealthScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<HealthScreen> createState() => _HealthScreenState();
}

class _HealthScreenState extends State<HealthScreen> {
  late Future<Map<String, dynamic>> _data = widget.api.get('/vitals?days=14');

  void _reload() => setState(() => _data = widget.api.get('/vitals?days=14'));

  Future<void> _add() async {
    final msg = await showModalBottomSheet<String>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => ReadingSheet(api: widget.api));
    if (msg != null && mounted) {
      showMessage(context, msg);
      _reload();
    }
  }

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.all(16), children: [
        Row(children: [
          Expanded(child: Text('Your readings', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700, fontFamily: 'serif'))),
          FilledButton.icon(onPressed: _add, icon: const Icon(Icons.add), label: const Text('Add')),
        ]),
        const SizedBox(height: 12),
        AsyncView<Map<String, dynamic>>(
          future: _data,
          onRetry: _reload,
          builder: (d) {
            final rows = (d['vitals'] as List).cast<Map<String, dynamic>>().take(30).toList();
            if (rows.isEmpty) return const Text('No readings in the last 14 days.');
            return Card(
              child: Column(children: [
                for (final r in rows)
                  ListTile(
                    dense: true,
                    title: Text([
                      if (r['systolic'] != null) 'BP ${r['systolic']}/${r['diastolic']}',
                      if (r['heart_rate'] != null) 'HR ${r['heart_rate']}',
                      if (r['spo2'] != null) 'SpO₂ ${r['spo2']}%',
                      if (r['glucose'] != null) 'Sugar ${r['glucose']}',
                      if (r['fall_detected'] == true) 'FALL',
                    ].join(' · ')),
                    subtitle: Text('${timeAgo(r['recorded_at'] as String)} · ${r['device_name'] ?? r['recorded_by_name'] ?? r['source']}'),
                  ),
              ]),
            );
          },
        ),
      ]);
}
