import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';

import '../api.dart';
import '../session.dart';
import '../theme.dart';
import '../ui.dart';
import 'patient.dart' show ReadingSheet;

class ProShell extends StatefulWidget {
  const ProShell({super.key, required this.session});
  final Session session;

  @override
  State<ProShell> createState() => _ProShellState();
}

class _ProShellState extends State<ProShell> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final pages = [ScheduleScreen(session: widget.session), EarningsScreen(api: widget.session.api)];
    return Scaffold(
      appBar: AppBar(
        title: const Logo(size: 30),
        actions: [IconButton(tooltip: 'Sign out', icon: const Icon(Icons.logout), onPressed: widget.session.signOut)],
      ),
      body: SafeArea(child: pages[_tab]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.event_note_outlined), selectedIcon: Icon(Icons.event_note), label: 'Schedule'),
          NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), selectedIcon: Icon(Icons.account_balance_wallet), label: 'Earnings'),
        ],
      ),
    );
  }
}

class ScheduleScreen extends StatefulWidget {
  const ScheduleScreen({super.key, required this.session});
  final Session session;

  @override
  State<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends State<ScheduleScreen> {
  late Future<Map<String, dynamic>> _data = widget.session.api.get('/pro/schedule');
  late Future<Map<String, dynamic>> _recs = widget.session.api.get('/pro/recommendations');

  void _reload() => setState(() {
        _data = widget.session.api.get('/pro/schedule');
        _recs = widget.session.api.get('/pro/recommendations');
      });

  @override
  Widget build(BuildContext context) => RefreshIndicator(
        onRefresh: () async => _reload(),
        child: ListView(padding: const EdgeInsets.all(16), children: [
          Text('Hello, ${widget.session.firstName}', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w700, fontFamily: 'serif')),
          const SizedBox(height: 16),
          AsyncView<Map<String, dynamic>>(
            future: _data,
            onRetry: _reload,
            builder: (d) {
              final list = (d['upcoming'] as List).cast<Map<String, dynamic>>();
              if (list.isEmpty) {
                return const Card(child: Padding(padding: EdgeInsets.all(24), child: Text('No visits scheduled. New requests near you are assigned automatically while you are available.')));
              }
              return Column(children: [
                for (final b in list)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: InkWell(
                        borderRadius: BorderRadius.circular(18),
                        onTap: () async {
                          await Navigator.push(context, MaterialPageRoute(builder: (_) => VisitScreen(api: widget.session.api, bookingId: b['id'] as String)));
                          _reload();
                        },
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Row(children: [
                            SizedBox(
                              width: 74,
                              child: Column(children: [
                                Text(dayLabel(b['scheduled_at'] as String), style: const TextStyle(color: CareColors.ink3, fontSize: 13, fontWeight: FontWeight.w700)),
                                Text(timeOfDay(b['scheduled_at'] as String), style: const TextStyle(fontWeight: FontWeight.w700)),
                              ]),
                            ),
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text(b['service_name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                                Text(b['patient_name'] as String),
                                if (b['mode'] == 'home') Text(b['address'] as String, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: CareColors.ink3, fontSize: 13)),
                                if (b['mode'] == 'video') const Text('Video consultation', style: TextStyle(color: CareColors.ink3, fontSize: 13)),
                              ]),
                            ),
                            StatusChip(b['status'] as String),
                          ]),
                        ),
                      ),
                    ),
                  ),
              ]);
            },
          ),
          const SizedBox(height: 8),
          AsyncView<Map<String, dynamic>>(
            future: _recs,
            onRetry: _reload,
            builder: (d) {
              final recs = (d['recommendations'] as List).cast<Map<String, dynamic>>();
              if (recs.isEmpty) return const SizedBox.shrink();
              return SectionCard(
                title: 'AI recommendations',
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  for (final r in recs) ...[
                    Padding(padding: const EdgeInsets.only(top: 6, bottom: 4), child: Text(r['patientName'] as String, style: const TextStyle(fontWeight: FontWeight.w700))),
                    for (final t in (r['tips'] as List).cast<Map<String, dynamic>>())
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Chip2(t['priority'] as String,
                              fg: t['priority'] == 'high' ? CareColors.danger : CareColors.warn, bg: t['priority'] == 'high' ? CareColors.dangerSoft : CareColors.warnSoft),
                          const SizedBox(width: 8),
                          Expanded(child: Text(t['text'] as String)),
                        ]),
                      ),
                  ],
                ]),
              );
            },
          ),
        ]),
      );
}

class VisitScreen extends StatefulWidget {
  const VisitScreen({super.key, required this.api, required this.bookingId});
  final ApiClient api;
  final String bookingId;

  @override
  State<VisitScreen> createState() => _VisitScreenState();
}

class _VisitScreenState extends State<VisitScreen> {
  Map<String, dynamic>? _b;
  String? _error;
  bool _busy = false;
  final _diagnosis = TextEditingController();
  final _treatment = TextEditingController();
  final _note = TextEditingController();
  bool _paid = false;
  int? _followUp;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _diagnosis.dispose();
    _treatment.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final r = await widget.api.get('/bookings/${widget.bookingId}');
      setState(() => _b = r['booking'] as Map<String, dynamic>);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    }
  }

  Future<Position> _position() async {
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      throw ApiException(0, 'Location permission is needed to check in at the patient’s home.');
    }
    return Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 15)));
  }

  Future<void> _act(Future<void> Function() fn, String done) async {
    setState(() => _busy = true);
    try {
      await fn();
      await _load();
      if (mounted) showMessage(context, done);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.fieldErrors.values.isNotEmpty ? e.fieldErrors.values.first : e.message, error: true);
    } catch (e) {
      if (mounted) showMessage(context, 'Could not get your location. Try again outdoors.', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _checkIn() => _act(() async {
        final b = _b!;
        if (b['mode'] == 'video') {
          await widget.api.post('/bookings/${b['id']}/check-in', {});
        } else {
          final p = await _position();
          await widget.api.post('/bookings/${b['id']}/check-in', {'lat': p.latitude, 'lng': p.longitude});
        }
      }, 'Checked in');

  Future<void> _complete() => _act(() async {
        await widget.api.post('/bookings/${_b!['id']}/complete', {
          'diagnosis': _diagnosis.text.trim(),
          'treatment': _treatment.text.trim(),
          'paymentCollected': _paid,
          if (_followUp != null) 'followUpInDays': _followUp,
        });
      }, 'Visit completed — report shared with the family');

  Future<void> _saveNote() => _act(() async {
        await widget.api.post('/care-notes', {'patientId': _b!['patient_id'], 'bookingId': _b!['id'], 'note': _note.text.trim()});
        _note.clear();
      }, 'Care note saved');

  @override
  Widget build(BuildContext context) {
    final b = _b;
    return Scaffold(
      appBar: AppBar(title: Text(b?['patient_name'] as String? ?? 'Visit')),
      body: _error != null
          ? Center(child: Text(_error!))
          : b == null
              ? const Center(child: CircularProgressIndicator())
              : ListView(padding: const EdgeInsets.all(16), children: [
                  Row(children: [
                    Expanded(child: Text(b['service_name'] as String, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700))),
                    StatusChip(b['status'] as String),
                  ]),
                  const SizedBox(height: 4),
                  Text('${dayLabel(b['scheduled_at'] as String)}, ${timeOfDay(b['scheduled_at'] as String)} · ${b['covered_by_plan'] == true ? 'Plan visit' : inr(b['price'] as num)}'),
                  if (b['mode'] == 'home') Padding(padding: const EdgeInsets.only(top: 4), child: Text(b['address'] as String, style: const TextStyle(color: CareColors.ink3))),
                  if (b['symptoms'] != null)
                    Container(
                      margin: const EdgeInsets.only(top: 12),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: CareColors.brandSoft, borderRadius: BorderRadius.circular(12)),
                      child: Text('Reason: ${b['symptoms']}'),
                    ),
                  const SizedBox(height: 20),
                  if (b['status'] == 'assigned' && b['mode'] == 'home') ...[
                    FilledButton.icon(
                      onPressed: _busy ? null : () => _act(() => widget.api.post('/bookings/${b['id']}/start-travel').then((_) {}), 'Travel started'),
                      icon: const Icon(Icons.directions_car),
                      label: const Text('Start travel'),
                    ),
                    const SizedBox(height: 10),
                  ],
                  if (b['status'] == 'en_route') _LocationSharer(api: widget.api, bookingId: b['id'] as String),
                  if (b['status'] == 'assigned' || b['status'] == 'en_route')
                    OutlinedButton.icon(
                      onPressed: _busy ? null : _checkIn,
                      icon: Icon(b['mode'] == 'video' ? Icons.videocam : Icons.my_location),
                      label: Text(b['mode'] == 'video' ? 'Start consultation' : 'Check in — I’ve arrived'),
                    ),
                  if (b['status'] == 'in_progress') ...[
                    OutlinedButton.icon(
                      onPressed: () async {
                        final msg = await showModalBottomSheet<String>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => ReadingSheet(api: widget.api, patientId: b['patient_id'] as String));
                        if (msg != null && context.mounted) showMessage(context, msg);
                      },
                      icon: const Icon(Icons.monitor_heart),
                      label: const Text('Record vitals'),
                    ),
                    const SizedBox(height: 16),
                    SectionCard(
                      title: 'Care note',
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        TextField(controller: _note, minLines: 2, maxLines: 4, decoration: const InputDecoration(hintText: 'Meals, mood, mobility, anything the family should know')),
                        const SizedBox(height: 8),
                        OutlinedButton(onPressed: _busy ? null : _saveNote, child: const Text('Save note')),
                      ]),
                    ),
                    const SizedBox(height: 16),
                    SectionCard(
                      title: 'Complete the visit',
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        TextField(controller: _diagnosis, minLines: 2, maxLines: 4, decoration: const InputDecoration(labelText: 'Assessment / diagnosis')),
                        const SizedBox(height: 10),
                        TextField(controller: _treatment, minLines: 2, maxLines: 4, decoration: const InputDecoration(labelText: 'Treatment given')),
                        const SizedBox(height: 10),
                        DropdownButtonFormField<int?>(
                          initialValue: _followUp,
                          decoration: const InputDecoration(labelText: 'Follow-up'),
                          items: const [
                            DropdownMenuItem(value: null, child: Text('No follow-up')),
                            DropdownMenuItem(value: 3, child: Text('In 3 days')),
                            DropdownMenuItem(value: 7, child: Text('In 7 days')),
                            DropdownMenuItem(value: 14, child: Text('In 14 days')),
                          ],
                          onChanged: (v) => setState(() => _followUp = v),
                        ),
                        if (b['covered_by_plan'] != true && b['payment_status'] != 'paid')
                          CheckboxListTile(
                            contentPadding: EdgeInsets.zero,
                            value: _paid,
                            onChanged: (v) => setState(() => _paid = v ?? false),
                            title: Text('Payment of ${inr(b['price'] as num)} collected'),
                            controlAffinity: ListTileControlAffinity.leading,
                          ),
                        const SizedBox(height: 8),
                        FilledButton(onPressed: _busy ? null : _complete, child: const Text('Complete & share report')),
                      ]),
                    ),
                  ],
                  if (b['status'] == 'completed' && b['report'] != null)
                    SectionCard(
                      title: 'Visit completed',
                      child: Text('${b['report']['diagnosis']}\n\n${b['report']['treatment']}'),
                    ),
                ]),
    );
  }
}

/// Streams GPS to the server while travelling so the family can follow on the map.
class _LocationSharer extends StatefulWidget {
  const _LocationSharer({required this.api, required this.bookingId});
  final ApiClient api;
  final String bookingId;

  @override
  State<_LocationSharer> createState() => _LocationSharerState();
}

class _LocationSharerState extends State<_LocationSharer> {
  StreamSubscription<Position>? _sub;
  String _status = 'Starting location sharing…';

  @override
  void initState() {
    super.initState();
    _start();
  }

  Future<void> _start() async {
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      setState(() => _status = 'Location permission denied — the family cannot see you approaching.');
      return;
    }
    _sub = Geolocator.getPositionStream(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 25)).listen((p) async {
      // The mobile app uses REST for location; the server relays it to the family's live map.
      try {
        await widget.api.post('/bookings/${widget.bookingId}/location', {'lat': p.latitude, 'lng': p.longitude});
        if (mounted) setState(() => _status = 'Sharing your live location');
      } on ApiException {
        if (mounted) setState(() => _status = 'Location update failed — retrying');
      }
    });
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Row(children: [
          const Icon(Icons.sensors, color: CareColors.accent),
          const SizedBox(width: 8),
          Expanded(child: Text(_status)),
        ]),
      );
}

class EarningsScreen extends StatefulWidget {
  const EarningsScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<EarningsScreen> createState() => _EarningsScreenState();
}

class _EarningsScreenState extends State<EarningsScreen> {
  late Future<Map<String, dynamic>> _data = widget.api.get('/pro/earnings');

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.all(16), children: [
        Text('Earnings', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w700, fontFamily: 'serif')),
        const SizedBox(height: 16),
        AsyncView<Map<String, dynamic>>(
          future: _data,
          onRetry: () => setState(() => _data = widget.api.get('/pro/earnings')),
          builder: (e) {
            final p = e['payout'] as Map<String, dynamic>;
            Widget tile(String label, num v) => Expanded(
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(label, style: const TextStyle(color: CareColors.ink3, fontWeight: FontWeight.w700, fontSize: 13)),
                        const SizedBox(height: 4),
                        Text(inr(v), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
                      ]),
                    ),
                  ),
                );
            return Column(children: [
              Row(children: [tile('Today', p['today'] as num), const SizedBox(width: 10), tile('7 days', p['week'] as num)]),
              const SizedBox(height: 10),
              Row(children: [tile('This month', p['month'] as num), const SizedBox(width: 10), tile('All time', p['lifetime'] as num)]),
              const SizedBox(height: 14),
              Text('${e['visits']} visits · ${e['onTimePct']}% on-time arrivals · you keep ${((e['share'] as num) * 100).round()}% of each fee', style: const TextStyle(color: CareColors.ink3)),
            ]);
          },
        ),
      ]);
}
