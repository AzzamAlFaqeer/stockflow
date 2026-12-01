import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/labels.dart';
import '../../models/models.dart';
import '../../state/providers.dart';

Future<Product?> showStockAdjustSheet(BuildContext context, Product p) {
  return showModalBottomSheet<Product>(
    context: context,
    isScrollControlled: true,
    builder: (_) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: StockAdjustSheet(product: p),
    ),
  );
}

/// Movement entry. The server rules are mirrored here so errors show before a request:
/// receive needs a positive amount, issue a negative one (entered as a positive number
/// and signed here), adjust/count go either way and need a reason.
class StockAdjustSheet extends ConsumerStatefulWidget {
  final Product product;
  const StockAdjustSheet({super.key, required this.product});
  @override
  ConsumerState<StockAdjustSheet> createState() => _StockAdjustSheetState();
}

class _StockAdjustSheetState extends ConsumerState<StockAdjustSheet> {
  final _form = GlobalKey<FormState>();
  final _amount = TextEditingController();
  final _reason = TextEditingController();
  String _type = 'receive';
  bool _increase = true; // direction for adjust/count
  bool _busy = false;
  String? _error;

  bool get _needsReason => _type == 'adjust' || _type == 'count';

  int _signedDelta(int amount) {
    if (_type == 'receive') return amount;
    if (_type == 'issue') return -amount;
    return _increase ? amount : -amount;
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final updated = await ref.read(apiProvider).adjustStock(
            widget.product.id,
            delta: _signedDelta(int.parse(_amount.text.trim())),
            type: _type,
            reason: _reason.text,
          );
      if (mounted) Navigator.of(context).pop(updated);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Form(
          key: _form,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('حركة مخزون: ${widget.product.name}', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: [for (final e in movementLabels.entries) ButtonSegment(value: e.key, label: Text(e.value))],
              selected: {_type},
              onSelectionChanged: (s) => setState(() => _type = s.first),
            ),
            if (_needsReason) ...[
              const SizedBox(height: 12),
              SegmentedButton<bool>(
                segments: const [ButtonSegment(value: true, label: Text('زيادة')), ButtonSegment(value: false, label: Text('نقصان'))],
                selected: {_increase},
                onSelectionChanged: (s) => setState(() => _increase = s.first),
              ),
            ],
            const SizedBox(height: 12),
            TextFormField(
              controller: _amount,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'الكمية', border: OutlineInputBorder()),
              validator: (v) {
                final n = int.tryParse((v ?? '').trim());
                if (n == null || n <= 0) return 'أدخل كمية أكبر من صفر';
                if (_signedDelta(n) < 0 && n > widget.product.quantity) return 'المتاح ${widget.product.quantity} فقط';
                return null;
              },
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _reason,
              decoration: InputDecoration(labelText: _needsReason ? 'السبب (مطلوب)' : 'السبب (اختياري)', border: const OutlineInputBorder()),
              validator: (v) => _needsReason && (v == null || v.trim().isEmpty) ? 'السبب مطلوب لهذا النوع' : null,
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
            const SizedBox(height: 16),
            FilledButton(onPressed: _busy ? null : _submit, child: const Text('تسجيل الحركة')),
          ]),
        ),
      ),
    );
  }
}
