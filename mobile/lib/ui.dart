import 'package:flutter/material.dart';

import 'api.dart';
import 'theme.dart';

String inr(num? n) {
  if (n == null) return '—';
  final s = n.round().toString();
  if (s.length <= 3) return '₹$s';
  final last3 = s.substring(s.length - 3);
  var rest = s.substring(0, s.length - 3);
  final groups = <String>[];
  while (rest.length > 2) {
    groups.insert(0, rest.substring(rest.length - 2));
    rest = rest.substring(0, rest.length - 2);
  }
  if (rest.isNotEmpty) groups.insert(0, rest);
  return '₹${groups.join(',')},$last3';
}

DateTime parseTime(String iso) => DateTime.parse(iso).toLocal();

String timeOfDay(String iso) {
  final d = parseTime(iso);
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  return '$h:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'am' : 'pm'}';
}

String dayLabel(String iso) {
  final d = parseTime(iso);
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final that = DateTime(d.year, d.month, d.day);
  final diff = that.difference(today).inDays;
  if (diff == 0) return 'Today';
  if (diff == 1) return 'Tomorrow';
  if (diff == -1) return 'Yesterday';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${d.day} ${months[d.month - 1]}';
}

String timeAgo(String iso) {
  final s = DateTime.now().difference(parseTime(iso)).inSeconds;
  if (s < 60) return 'just now';
  if (s < 3600) return '${s ~/ 60} min ago';
  if (s < 86400) return '${s ~/ 3600} h ago';
  return '${s ~/ 86400} d ago';
}

const bookingStatus = {
  'requested': ('Finding professional', CareColors.warn, CareColors.warnSoft),
  'assigned': ('Confirmed', CareColors.brand, CareColors.brandSoft),
  'en_route': ('On the way', Color(0xFF285A87), Color(0xFFE2ECF6)),
  'in_progress': ('In progress', Color(0xFF285A87), Color(0xFFE2ECF6)),
  'completed': ('Completed', CareColors.ok, CareColors.okSoft),
  'cancelled': ('Cancelled', CareColors.ink3, Color(0xFFF1ECE3)),
};

class Chip2 extends StatelessWidget {
  const Chip2(this.label, {super.key, this.fg = CareColors.ink3, this.bg = const Color(0xFFF1ECE3)});
  final String label;
  final Color fg;
  final Color bg;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
        child: Text(label, style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 12.5)),
      );
}

class StatusChip extends StatelessWidget {
  const StatusChip(this.status, {super.key});
  final String status;

  @override
  Widget build(BuildContext context) {
    final s = bookingStatus[status] ?? (status, CareColors.ink3, const Color(0xFFF1ECE3));
    return Chip2(s.$1, fg: s.$2, bg: s.$3);
  }
}

class SectionCard extends StatelessWidget {
  const SectionCard({super.key, required this.title, required this.child, this.trailing});
  final String title;
  final Widget child;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [
                Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17))),
                ?trailing,
              ]),
              const SizedBox(height: 12),
              child,
            ],
          ),
        ),
      );
}

/// FutureBuilder with consistent loading / error / retry states.
class AsyncView<T> extends StatelessWidget {
  const AsyncView({super.key, required this.future, required this.builder, required this.onRetry});
  final Future<T> future;
  final Widget Function(T data) builder;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => FutureBuilder<T>(
        future: future,
        builder: (context, snap) {
          if (snap.hasError) {
            return Padding(
              padding: const EdgeInsets.all(24),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(snap.error is ApiException ? (snap.error as ApiException).message : 'Something went wrong', textAlign: TextAlign.center),
                const SizedBox(height: 12),
                OutlinedButton(onPressed: onRetry, child: const Text('Try again')),
              ]),
            );
          }
          if (!snap.hasData) return const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()));
          return builder(snap.data as T);
        },
      );
}

void showMessage(BuildContext context, String text, {bool error = false}) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text), backgroundColor: error ? CareColors.danger : CareColors.ink, behavior: SnackBarBehavior.floating));
}

class Logo extends StatelessWidget {
  const Logo({super.key, this.size = 36});
  final double size;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(
          width: size,
          height: size,
          decoration: BoxDecoration(color: CareColors.brand, borderRadius: BorderRadius.circular(size * 0.28)),
          child: Icon(Icons.home_outlined, color: const Color(0xFFF3E2D6), size: size * 0.62),
        ),
        const SizedBox(width: 10),
        Text('CareCall', style: TextStyle(fontSize: size * 0.6, fontWeight: FontWeight.w700, color: CareColors.ink, fontFamily: 'serif')),
      ]);
}
