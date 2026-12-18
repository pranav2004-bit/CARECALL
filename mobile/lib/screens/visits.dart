import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';
import 'visit_detail.dart';

const _categories = {
  'doctor': 'Doctor visits',
  'nursing': 'Home nursing',
  'diagnostics': 'Diagnostics at home',
  'physio': 'Physiotherapy & rehab',
  'senior_living': 'Senior living support',
  'icu': 'Home ICU',
};

/// Patient's visits with live status, plus booking.
class VisitsScreen extends StatefulWidget {
  const VisitsScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<VisitsScreen> createState() => _VisitsScreenState();
}

class _VisitsScreenState extends State<VisitsScreen> {
  late Future<Map<String, dynamic>> _data = widget.api.get('/bookings?status=active');

  void _reload() => setState(() => _data = widget.api.get('/bookings?status=active'));

  Future<void> _book() async {
    final booked = await Navigator.push<Map<String, dynamic>>(context, MaterialPageRoute(builder: (_) => BookScreen(api: widget.api)));
    if (booked != null && mounted) {
      showMessage(context, booked['professional_name'] != null ? 'Booked — ${booked['professional_name']} will attend' : 'Request received — we are assigning the nearest professional');
      _reload();
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
        onRefresh: () async => _reload(),
        child: ListView(padding: const EdgeInsets.all(16), children: [
          Row(children: [
            Expanded(child: Text('Your visits', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700, fontFamily: 'serif'))),
            FilledButton.icon(onPressed: _book, icon: const Icon(Icons.add), label: const Text('Book')),
          ]),
          const SizedBox(height: 12),
          AsyncView<Map<String, dynamic>>(
            future: _data,
            onRetry: _reload,
            builder: (d) {
              final list = (d['bookings'] as List).cast<Map<String, dynamic>>();
              if (list.isEmpty) {
                return const Card(child: Padding(padding: EdgeInsets.all(24), child: Text('No upcoming visits. Tap “Book” to have a doctor, nurse or therapist come home.')));
              }
              return Column(children: [
                for (final b in list)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: ListTile(
                        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                        title: Text(b['service_name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text(
                          '${dayLabel(b['scheduled_at'] as String)}, ${timeOfDay(b['scheduled_at'] as String)}'
                          '${b['mode'] == 'video' ? ' · Video' : ''}\n${b['professional_name'] ?? 'Assigning the nearest professional…'}',
                        ),
                        isThreeLine: true,
                        trailing: StatusChip(b['status'] as String),
                        onTap: () async {
                          await Navigator.push(context, MaterialPageRoute(builder: (_) => VisitDetailScreen(api: widget.api, bookingId: b['id'] as String)));
                          _reload();
                        },
                      ),
                    ),
                  ),
                const Text('Tap a visit for live tracking, the video call, payment and the visit report.', style: TextStyle(color: CareColors.ink3, fontSize: 13)),
              ]);
            },
          ),
        ]),
      );
}

class BookScreen extends StatefulWidget {
  const BookScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<BookScreen> createState() => _BookScreenState();
}

class _BookScreenState extends State<BookScreen> {
  late final Future<Map<String, dynamic>> _catalog = widget.api.get('/catalog/services');
  Map<String, dynamic>? _service;
  String _mode = 'home';
  bool _priority = false;
  DateTime _when = _nextSlot(3);
  final _notes = TextEditingController();
  bool _busy = false;
  String? _error;

  static DateTime _nextSlot(int hours) {
    final d = DateTime.now().add(Duration(hours: hours));
    return DateTime(d.year, d.month, d.day, d.hour + (d.minute > 30 ? 1 : 0), d.minute > 30 || d.minute == 0 ? 0 : 30);
  }

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  Future<void> _pickTime() async {
    final date = await showDatePicker(context: context, initialDate: _when, firstDate: DateTime.now(), lastDate: DateTime.now().add(const Duration(days: 60)));
    if (date == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(_when));
    if (time == null) return;
    setState(() => _when = DateTime(date.year, date.month, date.day, time.hour, time.minute));
  }

  Future<void> _submit() async {
    final s = _service;
    if (s == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await widget.api.post('/bookings', {
        'serviceCode': s['code'],
        'mode': _mode,
        'scheduledAt': _when.toUtc().toIso8601String(),
        'urgency': _priority ? 'urgent' : 'routine',
        if (_notes.text.trim().isNotEmpty) 'symptoms': _notes.text.trim(),
      });
      if (mounted) Navigator.pop(context, r['booking'] as Map<String, dynamic>);
    } on ApiException catch (e) {
      setState(() => _error = e.fieldErrors.values.isNotEmpty ? e.fieldErrors.values.first : e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _price(Map<String, dynamic> s) => s['price_max'] != null ? '${inr(s['price_min'] as num)} – ${inr(s['price_max'] as num)}' : '${inr(s['price_min'] as num)}${s['price_note'] != null ? ' ${s['price_note']}' : ''}';

  @override
  Widget build(BuildContext context) {
    final s = _service;
    final priced = s == null ? null : (_mode == 'home' && _priority && s['price_max'] != null ? s['price_max'] : s['price_min']) as num?;
    return Scaffold(
      appBar: AppBar(title: Text(s == null ? 'Choose a service' : 'Visit details')),
      body: s == null
          ? AsyncView<Map<String, dynamic>>(
              future: _catalog,
              onRetry: () => setState(() {}),
              builder: (d) {
                final services = (d['services'] as List).cast<Map<String, dynamic>>();
                return ListView(padding: const EdgeInsets.all(16), children: [
                  for (final cat in _categories.entries) ...[
                    Padding(padding: const EdgeInsets.fromLTRB(4, 12, 4, 8), child: Text(cat.value, style: const TextStyle(color: CareColors.ink3, fontWeight: FontWeight.w700))),
                    for (final svc in services.where((x) => x['category'] == cat.key))
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Card(
                          child: ListTile(
                            title: Text(svc['name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text(svc['description'] as String, maxLines: 2, overflow: TextOverflow.ellipsis),
                            trailing: Text(_price(svc), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                            onTap: () => setState(() {
                              _service = svc;
                              _mode = 'home';
                              _priority = false;
                            }),
                          ),
                        ),
                      ),
                  ],
                ]);
              },
            )
          : ListView(padding: const EdgeInsets.all(16), children: [
              Card(
                child: ListTile(
                  title: Text(s['name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text(_price(s)),
                  trailing: TextButton(onPressed: () => setState(() => _service = null), child: const Text('Change')),
                ),
              ),
              const SizedBox(height: 16),
              if (s['video_available'] == true)
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'home', icon: Icon(Icons.home_outlined), label: Text('Home visit')),
                    ButtonSegment(value: 'video', icon: Icon(Icons.videocam_outlined), label: Text('Video')),
                  ],
                  selected: {_mode},
                  onSelectionChanged: (v) => setState(() => _mode = v.first),
                ),
              if (_mode == 'home' && s['price_max'] != null)
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _priority,
                  onChanged: (v) => setState(() {
                    _priority = v;
                    if (v) _when = _nextSlot(1);
                  }),
                  title: const Text('Priority visit (within about 3 hours)'),
                  subtitle: Text('${inr(s['price_max'] as num)} instead of ${inr(s['price_min'] as num)}'),
                ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.schedule),
                title: const Text('When'),
                subtitle: Text('${dayLabel(_when.toUtc().toIso8601String())}, ${timeOfDay(_when.toUtc().toIso8601String())}'),
                trailing: TextButton(onPressed: _pickTime, child: const Text('Change')),
              ),
              TextField(controller: _notes, minLines: 2, maxLines: 4, decoration: const InputDecoration(labelText: 'Symptoms or notes (optional)')),
              const SizedBox(height: 16),
              Row(children: [
                const Expanded(child: Text('To pay after the visit', style: TextStyle(fontWeight: FontWeight.w700))),
                Text(inr(priced), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
              ]),
              const Text('Visits included in your care plan are free — the final amount is confirmed on booking.', style: TextStyle(color: CareColors.ink3, fontSize: 13)),
              if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: const TextStyle(color: CareColors.danger, fontWeight: FontWeight.w700))),
              const SizedBox(height: 16),
              FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'Booking…' : 'Confirm booking')),
            ]),
    );
  }
}
