import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/file_saver.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../models/models.dart';
import '../../state/providers.dart';
import '../../widgets/async_view.dart';
import '../products/product_detail_screen.dart';

class ReportsScreen extends ConsumerWidget {
  const ReportsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return DefaultTabController(
      length: 2,
      child: Column(children: const [
        TabBar(tabs: [Tab(text: 'تقييم المخزون'), Tab(text: 'حركات المخزون')]),
        Expanded(child: TabBarView(children: [_ValuationTab(), _MovementsTab()])),
      ]),
    );
  }
}

Future<void> _download(BuildContext context, Future<dynamic> Function() fetch, String filename) async {
  try {
    final bytes = await fetch();
    final msg = await saveCsv(filename, bytes);
    if (context.mounted) showMessage(context, msg);
  } catch (e) {
    if (context.mounted) showMessage(context, errorText(e));
  }
}

class _ValuationTab extends ConsumerWidget {
  const _ValuationTab();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(valuationProvider);
    return AsyncView<Valuation>(
      value: v,
      onRetry: () => ref.invalidate(valuationProvider),
      isEmpty: (d) => d.productCount == 0,
      emptyMessage: 'لا منتجات لتقييمها',
      builder: (d) => ListView(padding: const EdgeInsets.all(16), children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('إجمالي قيمة المخزون', style: Theme.of(context).textTheme.bodySmall),
              Text(money(d.totalValue), style: Theme.of(context).textTheme.headlineMedium),
              const SizedBox(height: 4),
              Text('${count(d.productCount)} منتج · ${count(d.totalQuantity)} وحدة'),
            ]),
          ),
        ),
        const SizedBox(height: 8),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: OutlinedButton.icon(
            onPressed: () => _download(context, ref.read(apiProvider).valuationCsv, 'stock-valuation.csv'),
            icon: const Icon(Icons.download),
            label: const Text('تنزيل CSV'),
          ),
        ),
        const SizedBox(height: 12),
        Text('حسب التصنيف', style: Theme.of(context).textTheme.titleMedium),
        for (final c in d.byCategory)
          Card(
            child: ListTile(
              title: Text(c.name ?? 'بدون تصنيف'),
              subtitle: Text('${count(c.productCount)} منتج · ${count(c.quantity)} وحدة'),
              trailing: Text(money(c.value)),
            ),
          ),
      ]),
    );
  }
}

class _MovementsTab extends ConsumerWidget {
  const _MovementsTab();

  Future<void> _pick(BuildContext context, WidgetRef ref, bool isFrom) async {
    final f = ref.read(movementFilterProvider);
    final current = DateTime.tryParse((isFrom ? f.from : f.to) ?? '') ?? DateTime.now();
    final d = await showDatePicker(context: context, initialDate: current, firstDate: DateTime(2020), lastDate: DateTime.now().add(const Duration(days: 1)));
    if (d == null) return;
    final s = dateOnly(d);
    ref.read(movementFilterProvider.notifier).set(from: isFrom ? s : f.from, to: isFrom ? f.to : s, type: f.type);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final f = ref.watch(movementFilterProvider);
    final r = ref.watch(movementReportProvider);
    final n = ref.read(movementFilterProvider.notifier);
    return Column(children: [
      Padding(
        padding: const EdgeInsets.all(12),
        child: Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          ActionChip(avatar: const Icon(Icons.event, size: 18), label: Text('من: ${f.from ?? 'البداية'}'), onPressed: () => _pick(context, ref, true)),
          ActionChip(avatar: const Icon(Icons.event, size: 18), label: Text('إلى: ${f.to ?? 'اليوم'}'), onPressed: () => _pick(context, ref, false)),
          DropdownButton<String?>(
            value: f.type,
            hint: const Text('كل الأنواع'),
            underline: const SizedBox(),
            items: [
              const DropdownMenuItem<String?>(value: null, child: Text('كل الأنواع')),
              for (final e in movementLabels.entries) DropdownMenuItem<String?>(value: e.key, child: Text(e.value)),
            ],
            onChanged: (v) => n.set(from: f.from, to: f.to, type: v),
          ),
          if (f.from != null || f.to != null || f.type != null) TextButton(onPressed: () => n.set(), child: const Text('مسح التصفية')),
          OutlinedButton.icon(
            onPressed: () => _download(context, () => ref.read(apiProvider).movementsCsv(from: f.from, to: f.to, type: f.type), 'movements.csv'),
            icon: const Icon(Icons.download),
            label: const Text('تنزيل CSV'),
          ),
        ]),
      ),
      Expanded(
        child: AsyncView<MovementReport>(
          value: r,
          onRetry: () => ref.invalidate(movementReportProvider),
          isEmpty: (d) => d.items.isEmpty,
          emptyMessage: 'لا حركات ضمن هذه التصفية',
          builder: (d) => ListView(padding: const EdgeInsets.fromLTRB(12, 0, 12, 12), children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Row(mainAxisAlignment: MainAxisAlignment.spaceAround, children: [
                  _Sum('الحركات', count(d.count)),
                  _Sum('الوارد', '+${count(d.totalIn)}'),
                  _Sum('الصادر', count(d.totalOut)),
                ]),
              ),
            ),
            for (final m in d.items.reversed) MovementTile(m),
          ]),
        ),
      ),
    ]);
  }
}

class _Sum extends StatelessWidget {
  final String k;
  final String v;
  const _Sum(this.k, this.v);
  @override
  Widget build(BuildContext context) => Column(children: [Text(v, style: Theme.of(context).textTheme.titleLarge), Text(k, style: Theme.of(context).textTheme.bodySmall)]);
}
