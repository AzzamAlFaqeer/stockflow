import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/format.dart';
import '../../models/models.dart';
import '../../state/providers.dart';
import '../../widgets/async_view.dart';
import '../products/product_detail_screen.dart';

class DashboardScreen extends ConsumerWidget {
  final VoidCallback onOpenProducts;
  const DashboardScreen({super.key, required this.onOpenProducts});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final valuation = ref.watch(valuationProvider);
    final low = ref.watch(lowStockProvider);
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(valuationProvider);
        ref.invalidate(lowStockProvider);
        await ref.read(valuationProvider.future);
      },
      child: ListView(padding: const EdgeInsets.all(16), children: [
        AsyncView<Valuation>(
          value: valuation,
          onRetry: () => ref.invalidate(valuationProvider),
          builder: (v) => Wrap(spacing: 12, runSpacing: 12, children: [
            _Stat(icon: Icons.payments_outlined, label: 'قيمة المخزون', value: money(v.totalValue)),
            _Stat(icon: Icons.inventory_2_outlined, label: 'عدد المنتجات', value: count(v.productCount)),
            _Stat(icon: Icons.stacked_bar_chart, label: 'إجمالي الكميات', value: count(v.totalQuantity)),
            low.when(
              data: (l) => _Stat(icon: Icons.warning_amber_rounded, label: 'منتجات منخفضة المخزون', value: count(l.length), warn: l.isNotEmpty),
              loading: () => const _Stat(icon: Icons.warning_amber_rounded, label: 'منتجات منخفضة المخزون', value: '…'),
              error: (_, _) => const _Stat(icon: Icons.warning_amber_rounded, label: 'منتجات منخفضة المخزون', value: '—'),
            ),
          ]),
        ),
        const SizedBox(height: 24),
        Text('تحتاج إعادة طلب', style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        AsyncView<List<Product>>(
          value: low,
          onRetry: () => ref.invalidate(lowStockProvider),
          isEmpty: (l) => l.isEmpty,
          emptyMessage: 'كل المنتجات فوق حد إعادة الطلب',
          emptyIcon: Icons.check_circle_outline,
          builder: (l) => Column(children: [
            for (final p in l)
              Card(
                child: ListTile(
                  title: Text(p.name),
                  subtitle: Text('${p.sku} · حد إعادة الطلب ${count(p.reorderLevel)}'),
                  trailing: Chip(
                    label: Text(count(p.quantity)),
                    backgroundColor: Theme.of(context).colorScheme.errorContainer,
                  ),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProductDetailScreen(productId: p.id, initial: p))),
                ),
              ),
          ]),
        ),
      ]),
    );
  }
}

class _Stat extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;
  final bool warn;
  const _Stat({required this.icon, required this.label, required this.value, this.warn = false});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      width: 220,
      child: Card(
        color: warn ? scheme.errorContainer : null,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icon, color: warn ? scheme.error : scheme.primary),
            const SizedBox(height: 8),
            Text(value, style: Theme.of(context).textTheme.headlineSmall),
            Text(label, style: Theme.of(context).textTheme.bodySmall),
          ]),
        ),
      ),
    );
  }
}
