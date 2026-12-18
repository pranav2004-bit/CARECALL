import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../session.dart';
import '../theme.dart';
import '../ui.dart';

/// The patient app's "More" tab: health records, pharmacy and equipment, care plans.
class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key, required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) {
    void open(Widget page) => Navigator.push(context, MaterialPageRoute(builder: (_) => page));
    final api = session.api;
    return ListView(padding: const EdgeInsets.all(16), children: [
      Text('More', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700, fontFamily: 'serif')),
      const SizedBox(height: 12),
      Card(
        child: Column(children: [
          ListTile(leading: const Icon(Icons.folder_shared_outlined), title: const Text('Health records'), subtitle: const Text('Visit reports, lab reports and documents'), trailing: const Icon(Icons.chevron_right), onTap: () => open(RecordsScreen(api: api))),
          const Divider(height: 1),
          ListTile(leading: const Icon(Icons.local_pharmacy_outlined), title: const Text('Pharmacy & equipment'), subtitle: const Text('Order medicines, rent equipment'), trailing: const Icon(Icons.chevron_right), onTap: () => open(StoreScreen(api: api))),
          const Divider(height: 1),
          ListTile(leading: const Icon(Icons.workspace_premium_outlined), title: const Text('Care plans'), subtitle: const Text('Silver, Gold and Platinum Care'), trailing: const Icon(Icons.chevron_right), onTap: () => open(PlansScreen(api: api))),
          const Divider(height: 1),
          ListTile(
            leading: const Icon(Icons.open_in_browser),
            title: const Text('Open the web portal'),
            subtitle: const Text('Profile, family circle, devices and monthly report'),
            onTap: () => launchUrl(Uri.parse(api.webUrl), mode: LaunchMode.externalApplication),
          ),
        ]),
      ),
      const SizedBox(height: 16),
      OutlinedButton.icon(onPressed: session.signOut, icon: const Icon(Icons.logout), label: const Text('Sign out')),
    ]);
  }
}

class RecordsScreen extends StatefulWidget {
  const RecordsScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<RecordsScreen> createState() => _RecordsScreenState();
}

class _RecordsScreenState extends State<RecordsScreen> {
  late Future<Map<String, dynamic>> _data = widget.api.get('/records');

  static const _kinds = {
    'lab_report': 'Lab report',
    'prescription': 'Prescription',
    'scan': 'Scan / X-ray',
    'discharge_summary': 'Discharge summary',
    'insurance': 'Insurance',
    'other': 'Other',
  };

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Health records')),
        body: AsyncView<Map<String, dynamic>>(
          future: _data,
          onRetry: () => setState(() => _data = widget.api.get('/records')),
          builder: (d) {
            final p = d['profile'] as Map<String, dynamic>;
            final reports = (d['reports'] as List).cast<Map<String, dynamic>>();
            final docs = (d['documents'] as List).cast<Map<String, dynamic>>();
            return ListView(padding: const EdgeInsets.all(16), children: [
              SectionCard(
                title: 'Medical summary',
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Blood group: ${p['blood_group'] ?? '—'}'),
                  Text('Allergies: ${p['allergies'] ?? 'None recorded'}'),
                  Text('Conditions: ${((p['conditions'] as List?) ?? const []).join(', ').ifEmpty('None recorded')}'),
                  Text('Emergency contact: ${p['emergency_contact'] ?? '—'}'),
                ]),
              ),
              const SizedBox(height: 16),
              SectionCard(
                title: 'Visit reports',
                child: reports.isEmpty
                    ? const Text('Reports appear here after each visit.', style: TextStyle(color: CareColors.ink3))
                    : Column(children: [
                        for (final r in reports)
                          ExpansionTile(
                            tilePadding: EdgeInsets.zero,
                            title: Text(r['service_name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text('${dayLabel(r['created_at'] as String)} · ${r['professional_name']}'),
                            childrenPadding: const EdgeInsets.only(bottom: 12),
                            expandedCrossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Assessment: ${r['diagnosis']}'),
                              const SizedBox(height: 4),
                              Text('Treatment: ${r['treatment']}', style: const TextStyle(color: CareColors.ink3)),
                            ],
                          ),
                      ]),
              ),
              const SizedBox(height: 16),
              SectionCard(
                title: 'Documents',
                child: docs.isEmpty
                    ? const Text('Lab reports and uploaded documents appear here.', style: TextStyle(color: CareColors.ink3))
                    : Column(children: [
                        for (final doc in docs)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.description_outlined),
                            title: Text(doc['title'] as String),
                            subtitle: Text('${_kinds[doc['kind']] ?? doc['kind']} · ${dayLabel(doc['created_at'] as String)} · ${doc['uploaded_by_name']}'),
                          ),
                        const Padding(
                          padding: EdgeInsets.only(top: 8),
                          child: Text('Open or upload documents in the web portal under Health records.', style: TextStyle(color: CareColors.ink3, fontSize: 13)),
                        ),
                      ]),
              ),
            ]);
          },
        ),
      );
}

extension on String {
  String ifEmpty(String fallback) => isEmpty ? fallback : this;
}

class StoreScreen extends StatefulWidget {
  const StoreScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<StoreScreen> createState() => _StoreScreenState();
}

class _StoreScreenState extends State<StoreScreen> {
  late Future<List<Map<String, dynamic>>> _data = _load();
  final Map<String, int> _cart = {};
  String? _rxId;
  bool _busy = false;

  Future<List<Map<String, dynamic>>> _load() => Future.wait([widget.api.get('/catalog/products'), widget.api.get('/records'), widget.api.get('/orders')]);

  void _reload() => setState(() => _data = _load());

  Future<void> _place(List<Map<String, dynamic>> products) async {
    setState(() => _busy = true);
    try {
      final r = await widget.api.post('/orders', {
        'items': [for (final e in _cart.entries.where((e) => e.value > 0)) {'productId': e.key, 'quantity': e.value}],
        if (_rxId != null) 'prescriptionDocumentId': _rxId,
      });
      final n = (r['orders'] as List).length;
      _cart.clear();
      _rxId = null;
      if (mounted) showMessage(context, n > 1 ? '$n orders placed — medicines and equipment come from different partners' : 'Order ${r['order']['reference']} placed');
      _reload();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 3,
        child: Scaffold(
          appBar: AppBar(
            title: const Text('Pharmacy & equipment'),
            bottom: const TabBar(tabs: [Tab(text: 'Medicines'), Tab(text: 'Equipment'), Tab(text: 'My orders')]),
          ),
          body: AsyncView<List<Map<String, dynamic>>>(
            future: _data,
            onRetry: _reload,
            builder: (d) {
              final products = (d[0]['products'] as List).cast<Map<String, dynamic>>();
              final byId = {for (final p in products) p['id'] as String: p};
              final prescriptions = (d[1]['documents'] as List).cast<Map<String, dynamic>>().where((x) => x['kind'] == 'prescription').toList();
              final orders = (d[2]['orders'] as List).cast<Map<String, dynamic>>();
              final lines = _cart.entries.where((e) => e.value > 0 && byId.containsKey(e.key)).toList();
              final subtotal = lines.fold<num>(0, (s, e) => s + (byId[e.key]!['price'] as num) * e.value);
              final needsRx = lines.any((e) => byId[e.key]!['rx_required'] == true);

              Widget catalog(String category) => ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 120), children: [
                    for (final p in products.where((x) => x['category'] == category))
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Card(
                          child: ListTile(
                            title: Text(p['name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text('${inr(p['price'] as num)} / ${p['unit']}${p['rx_required'] == true ? ' · Rx required' : ''}${p['rental'] == true ? ' · rental' : ''}'),
                            trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                              IconButton(
                                tooltip: 'One less',
                                onPressed: (_cart[p['id']] ?? 0) > 0 ? () => setState(() => _cart[p['id'] as String] = (_cart[p['id']] ?? 0) - 1) : null,
                                icon: const Icon(Icons.remove_circle_outline),
                              ),
                              Text('${_cart[p['id']] ?? 0}', style: const TextStyle(fontWeight: FontWeight.w700)),
                              IconButton(
                                tooltip: 'One more',
                                onPressed: (p['stock'] as num) > (_cart[p['id']] ?? 0) ? () => setState(() => _cart[p['id'] as String] = (_cart[p['id']] ?? 0) + 1) : null,
                                icon: const Icon(Icons.add_circle_outline),
                              ),
                            ]),
                          ),
                        ),
                      ),
                  ]);

              return Stack(children: [
                TabBarView(children: [
                  catalog('medicine'),
                  catalog('equipment'),
                  ListView(padding: const EdgeInsets.all(16), children: [
                    if (orders.isEmpty) const Text('No orders yet.'),
                    for (final o in orders)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Card(
                          child: ListTile(
                            title: Text('Order ${o['reference']} · ${inr(o['total'] as num)}', style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text('${dayLabel(o['created_at'] as String)}${o['partner_name'] != null ? ' · ${o['partner_name']}' : ''}\n'
                                '${(o['items'] as List).map((i) => '${i['quantity']} × ${i['name']}').join(', ')}'),
                            isThreeLine: true,
                            trailing: Chip2((o['status'] as String).replaceAll('_', ' ')),
                          ),
                        ),
                      ),
                  ]),
                ]),
                if (lines.isNotEmpty)
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 12,
                    child: Material(
                      elevation: 6,
                      borderRadius: BorderRadius.circular(16),
                      color: Colors.white,
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          if (needsRx)
                            DropdownButtonFormField<String>(
                              initialValue: _rxId,
                              decoration: const InputDecoration(labelText: 'Prescription (required)'),
                              items: [for (final r in prescriptions) DropdownMenuItem(value: r['id'] as String, child: Text(r['title'] as String))],
                              onChanged: (v) => setState(() => _rxId = v),
                              hint: Text(prescriptions.isEmpty ? 'Upload one in the web portal first' : 'Choose an uploaded prescription'),
                            ),
                          const SizedBox(height: 8),
                          Row(children: [
                            Expanded(child: Text('${lines.length} item(s) · ${inr(subtotal)}${subtotal >= 499 ? ' · free delivery' : ' + ₹40 delivery'}', style: const TextStyle(fontWeight: FontWeight.w700))),
                            FilledButton(onPressed: _busy || (needsRx && _rxId == null) ? null : () => _place(products), child: Text(_busy ? 'Placing…' : 'Place order')),
                          ]),
                        ]),
                      ),
                    ),
                  ),
              ]);
            },
          ),
        ),
      );
}

class PlansScreen extends StatefulWidget {
  const PlansScreen({super.key, required this.api});
  final ApiClient api;

  @override
  State<PlansScreen> createState() => _PlansScreenState();
}

class _PlansScreenState extends State<PlansScreen> {
  late Future<List<Map<String, dynamic>>> _data = _load();
  Future<List<Map<String, dynamic>>> _load() => Future.wait([widget.api.get('/catalog/plans'), widget.api.get('/subscriptions')]);

  Future<void> _choose(Map<String, dynamic> plan) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Start ${plan['name']}?'),
        content: Text('${inr(plan['price_monthly'] as num)} per month, starting today. Pay online or by UPI before renewal.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Not now')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Activate')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.post('/subscriptions', {'planCode': plan['code']});
      if (mounted) showMessage(context, '${plan['name']} is active');
      setState(() => _data = _load());
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Care plans')),
        body: AsyncView<List<Map<String, dynamic>>>(
          future: _data,
          onRetry: () => setState(() => _data = _load()),
          builder: (d) {
            final plans = (d[0]['plans'] as List).cast<Map<String, dynamic>>();
            final current = d[1]['current'] as Map<String, dynamic>?;
            return ListView(padding: const EdgeInsets.all(16), children: [
              if (current != null)
                Container(
                  padding: const EdgeInsets.all(14),
                  margin: const EdgeInsets.only(bottom: 16),
                  decoration: BoxDecoration(color: CareColors.brandSoft, borderRadius: BorderRadius.circular(14)),
                  child: Text(
                    'Current plan: ${current['name']}'
                    '${current['sponsor_name'] != null ? ' · paid by ${current['sponsor_name']}' : current['payment_status'] == 'paid' ? ' · paid' : ' · payment due'}',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              for (final p in plans)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(p['name'] as String, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                        Text('${inr(p['price_monthly'] as num)} / month', style: const TextStyle(fontWeight: FontWeight.w700, color: CareColors.brand)),
                        const SizedBox(height: 8),
                        for (final f in (p['features'] as List)) Padding(padding: const EdgeInsets.only(bottom: 4), child: Text('✓ $f')),
                        const SizedBox(height: 8),
                        current?['code'] == p['code']
                            ? const Chip2('Your plan', fg: CareColors.brand, bg: CareColors.brandSoft)
                            : FilledButton(onPressed: () => _choose(p), child: Text(current == null ? 'Choose ${p['name']}' : 'Switch to ${p['name']}')),
                      ]),
                    ),
                  ),
                ),
            ]);
          },
        ),
      );
}
