import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

/// One visit: status, the professional, live tracking while they travel, the video call,
/// online payment and the visit report.
class VisitDetailScreen extends StatefulWidget {
  const VisitDetailScreen({super.key, required this.api, required this.bookingId});
  final ApiClient api;
  final String bookingId;

  @override
  State<VisitDetailScreen> createState() => _VisitDetailScreenState();
}

class _VisitDetailScreenState extends State<VisitDetailScreen> {
  Map<String, dynamic>? _b;
  String? _error;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _load();
    // While the professional is on the way, refresh their position every 10 seconds.
    _poll = Timer.periodic(const Duration(seconds: 10), (_) {
      if (_b != null && ['assigned', 'en_route', 'in_progress'].contains(_b!['status'])) _load();
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final r = await widget.api.get('/bookings/${widget.bookingId}');
      if (mounted) setState(() => _b = r['booking'] as Map<String, dynamic>);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _openWeb(String path) async {
    final ok = await launchUrl(Uri.parse('${widget.api.webUrl}$path'), mode: LaunchMode.externalApplication);
    if (!ok && mounted) showMessage(context, 'Could not open the browser', error: true);
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Cancel this visit?'),
        content: const Text('The professional will be told straight away.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Keep visit')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: CareColors.danger), onPressed: () => Navigator.pop(c, true), child: const Text('Cancel visit')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.post('/bookings/${widget.bookingId}/cancel', {});
      await _load();
      if (mounted) showMessage(context, 'Visit cancelled');
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = _b;
    return Scaffold(
      appBar: AppBar(title: Text(b?['service_name'] as String? ?? 'Visit')),
      body: _error != null
          ? Center(child: Text(_error!))
          : b == null
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(padding: const EdgeInsets.all(16), children: [
                    Row(children: [
                      Expanded(child: Text('Ref ${b['reference']}', style: const TextStyle(color: CareColors.ink3, fontWeight: FontWeight.w700))),
                      StatusChip(b['status'] as String),
                    ]),
                    const SizedBox(height: 6),
                    Text('${dayLabel(b['scheduled_at'] as String)}, ${timeOfDay(b['scheduled_at'] as String)}${b['mode'] == 'video' ? ' · Video consultation' : ''}',
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                    if (b['mode'] == 'home') Text(b['address'] as String, style: const TextStyle(color: CareColors.ink3)),
                    const SizedBox(height: 16),
                    SectionCard(
                      title: 'Professional',
                      child: b['professional_name'] == null
                          ? const Text('We are assigning the nearest available professional.')
                          : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(b['professional_name'] as String, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17)),
                              if (b['professional_specialization'] != null) Text(b['professional_specialization'] as String, style: const TextStyle(color: CareColors.ink3)),
                              if (b['professional_phone'] != null && ['assigned', 'en_route', 'in_progress'].contains(b['status']))
                                TextButton.icon(onPressed: () => launchUrl(Uri.parse('tel:${b['professional_phone']}')), icon: const Icon(Icons.phone), label: const Text('Call')),
                            ]),
                    ),
                    if (b['mode'] == 'home' && b['professional_id'] != null && ['assigned', 'en_route', 'in_progress'].contains(b['status'])) ...[
                      const SizedBox(height: 16),
                      _TrackingCard(booking: b),
                    ],
                    if (b['mode'] == 'video' && ['assigned', 'in_progress'].contains(b['status'])) ...[
                      const SizedBox(height: 16),
                      FilledButton.icon(onPressed: () => _openWeb('/visit/${b['id']}/call'), icon: const Icon(Icons.videocam), label: const Text('Join video call')),
                      const Padding(
                        padding: EdgeInsets.only(top: 6),
                        child: Text('The call opens in your browser. Sign in with the same account if asked.', style: TextStyle(color: CareColors.ink3, fontSize: 13)),
                      ),
                    ],
                    if (b['covered_by_plan'] != true && (b['price'] as num) > 0 && b['payment_status'] != 'paid' && b['status'] != 'cancelled') ...[
                      const SizedBox(height: 16),
                      OutlinedButton.icon(onPressed: () => _openWeb('/bookings/${b['id']}'), icon: const Icon(Icons.payment), label: Text('Pay ${inr(b['price'] as num)} online')),
                    ],
                    if (b['report'] != null) ...[
                      const SizedBox(height: 16),
                      SectionCard(
                        title: 'Visit report',
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const Text('Assessment', style: TextStyle(fontWeight: FontWeight.w700)),
                          Text(b['report']['diagnosis'] as String),
                          const SizedBox(height: 8),
                          const Text('Treatment', style: TextStyle(fontWeight: FontWeight.w700)),
                          Text(b['report']['treatment'] as String),
                          for (final p in (b['report']['prescription'] as List? ?? const []))
                            Padding(padding: const EdgeInsets.only(top: 4), child: Text('• ${p['name']} ${p['dosage']} at ${(p['times'] as List).join(', ')}')),
                          if (b['report']['advice'] != null) ...[
                            const SizedBox(height: 8),
                            const Text('Advice', style: TextStyle(fontWeight: FontWeight.w700)),
                            Text(b['report']['advice'] as String),
                          ],
                        ]),
                      ),
                    ],
                    if (['requested', 'assigned', 'en_route'].contains(b['status'])) ...[
                      const SizedBox(height: 16),
                      TextButton(onPressed: _cancel, child: const Text('Cancel visit')),
                    ],
                  ]),
                ),
    );
  }
}

class _TrackingCard extends StatelessWidget {
  const _TrackingCard({required this.booking});
  final Map<String, dynamic> booking;

  double _km(LatLng a, LatLng b) => const Distance().as(LengthUnit.Meter, a, b) / 1000;

  @override
  Widget build(BuildContext context) {
    final home = booking['lat'] != null ? LatLng((booking['lat'] as num).toDouble(), (booking['lng'] as num).toDouble()) : null;
    final pro = booking['professional_lat'] != null ? LatLng((booking['professional_lat'] as num).toDouble(), (booking['professional_lng'] as num).toDouble()) : null;
    final points = [home, pro].whereType<LatLng>().toList();
    if (points.isEmpty) return const SizedBox.shrink();
    final km = home != null && pro != null ? _km(home, pro) : null;
    // City traffic: about 22 km/h door to door.
    final eta = km == null ? null : math.max(2, (km / 22 * 60).round());
    return SectionCard(
      title: booking['status'] == 'en_route' ? 'On the way' : 'Live location',
      trailing: booking['status'] == 'en_route' && km != null ? Text('${km.toStringAsFixed(1)} km · ~$eta min', style: const TextStyle(fontWeight: FontWeight.w700)) : null,
      child: SizedBox(
        height: 220,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: FlutterMap(
            options: MapOptions(
              initialCameraFit: points.length > 1 ? CameraFit.coordinates(coordinates: points, padding: const EdgeInsets.all(40)) : null,
              initialCenter: points.first,
              initialZoom: 14,
            ),
            children: [
              TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'in.carecall.carecall_mobile'),
              MarkerLayer(markers: [
                if (home != null) Marker(point: home, width: 36, height: 36, child: const Icon(Icons.home, color: CareColors.brand, size: 32)),
                if (pro != null) Marker(point: pro, width: 36, height: 36, child: const Icon(Icons.local_hospital, color: CareColors.accent, size: 32)),
              ]),
              const RichAttributionWidget(attributions: [TextSourceAttribution('OpenStreetMap contributors')]),
            ],
          ),
        ),
      ),
    );
  }
}
