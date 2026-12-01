import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_exception.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../models/models.dart';
import '../../state/providers.dart';
import '../../widgets/async_view.dart';
import 'product_form.dart';
import 'stock_adjust_sheet.dart';

class ProductDetailScreen extends ConsumerStatefulWidget {
  final int productId;
  final Product initial;
  const ProductDetailScreen({super.key, required this.productId, required this.initial});
  @override
  ConsumerState<ProductDetailScreen> createState() => _ProductDetailScreenState();
}

class _ProductDetailScreenState extends ConsumerState<ProductDetailScreen> {
  late Product _p = widget.initial;

  Future<void> _toggleArchive() async {
    final archive = !_p.isArchived;
    if (archive && _p.quantity != 0) {
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('لا يمكن الأرشفة بعد'),
          content: Text('كمية هذا المنتج ${count(_p.quantity)}. سجّل حركة صرف أو جرد حتى تصبح الكمية صفرًا ثم أرشفه.'),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('حسنًا'))],
        ),
      );
      return;
    }
    if (archive) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text('أرشفة ${_p.name}؟'),
          content: const Text('يختفي من القوائم والتقارير، ويبقى سجل حركاته، ويمكنك استعادته لاحقًا.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('أرشفة')),
          ],
        ),
      );
      if (ok != true) return;
    }
    try {
      final updated = await ref.read(apiProvider).setProductArchived(_p.id, archive);
      if (!mounted) return;
      setState(() => _p = updated);
      refreshStock(ref, productId: _p.id);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(archive ? 'تمت الأرشفة' : 'تمت الاستعادة')));
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final canEdit = ref.watch(sessionProvider).user?.canEdit ?? false;
    final history = ref.watch(historyProvider(_p.id));
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(_p.name),
        actions: [
          if (canEdit)
            IconButton(
              tooltip: _p.isArchived ? 'استعادة المنتج' : 'أرشفة المنتج',
              icon: Icon(_p.isArchived ? Icons.unarchive_outlined : Icons.archive_outlined),
              onPressed: _toggleArchive,
            ),
          if (canEdit && !_p.isArchived)
            IconButton(
              tooltip: 'تعديل',
              icon: const Icon(Icons.edit_outlined),
              onPressed: () async {
                final saved = await showProductForm(context, product: _p);
                if (saved == true) {
                  refreshStock(ref, productId: _p.id);
                  final fresh = (await ref.read(apiProvider).products(q: _p.sku, pageSize: 5)).items.where((x) => x.id == _p.id);
                  if (fresh.isNotEmpty && mounted) setState(() => _p = fresh.first);
                }
              },
            ),
        ],
      ),
      floatingActionButton: canEdit && !_p.isArchived
          ? FloatingActionButton.extended(
              icon: const Icon(Icons.swap_vert),
              label: const Text('حركة مخزون'),
              onPressed: () async {
                final updated = await showStockAdjustSheet(context, _p);
                if (updated != null) {
                  setState(() => _p = updated);
                  refreshStock(ref, productId: _p.id);
                }
              },
            )
          : null,
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (_p.isArchived)
          Card(
            color: scheme.secondaryContainer,
            child: const Padding(
              padding: EdgeInsets.all(12),
              child: Text('هذا المنتج مؤرشف: مخفي من القوائم والتقارير الحالية، وسجل حركاته محفوظ. استعده لتعديله أو تحريك مخزونه.'),
            ),
          ),
        Card(
          color: _p.isLow ? scheme.errorContainer : null,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('الكمية الحالية', style: Theme.of(context).textTheme.bodySmall),
              Text(count(_p.quantity), style: Theme.of(context).textTheme.displaySmall),
              if (_p.isLow) Text('عند أو تحت حد إعادة الطلب (${count(_p.reorderLevel)})', style: TextStyle(color: scheme.error)),
            ]),
          ),
        ),
        const SizedBox(height: 8),
        _Row('الرمز', _p.sku),
        _Row('التصنيف', _p.categoryName ?? 'بدون تصنيف'),
        _Row('السعر', money(_p.price)),
        _Row('حد إعادة الطلب', count(_p.reorderLevel)),
        _Row('قيمة المخزون', money(_p.price * _p.quantity)),
        const SizedBox(height: 16),
        Text('سجل الحركات', style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        AsyncView<List<Movement>>(
          value: history,
          onRetry: () => ref.invalidate(historyProvider(_p.id)),
          isEmpty: (l) => l.isEmpty,
          emptyMessage: 'لا توجد حركات لهذا المنتج',
          builder: (l) => Column(children: [for (final m in l) MovementTile(m)]),
        ),
        const SizedBox(height: 80),
      ]),
    );
  }
}

class _Row extends StatelessWidget {
  final String k;
  final String v;
  const _Row(this.k, this.v);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          SizedBox(width: 130, child: Text(k, style: Theme.of(context).textTheme.bodySmall)),
          Expanded(child: Text(v)),
        ]),
      );
}

class MovementTile extends StatelessWidget {
  final Movement m;
  const MovementTile(this.m, {super.key});
  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final up = m.delta > 0;
    final who = [if (m.productName != null) m.productName!, if (m.username != null) m.username!].join(' · ');
    return Card(
      child: ListTile(
        leading: Icon(up ? Icons.south_west : Icons.north_east, color: up ? Colors.green : scheme.error),
        title: Text('${movementLabel(m.type)}  ${up ? '+' : ''}${m.delta}'),
        subtitle: Text([if (who.isNotEmpty) who, if (m.reason != null && m.reason!.isNotEmpty) m.reason!, dateTime(m.createdAt)].join('\n')),
        isThreeLine: who.isNotEmpty || (m.reason != null && m.reason!.isNotEmpty),
      ),
    );
  }
}
