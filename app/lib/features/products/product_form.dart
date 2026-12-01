import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../models/models.dart';
import '../../state/providers.dart';
import '../../widgets/async_view.dart';

/// Create (product == null) or edit a product. Returns true when saved.
Future<bool?> showProductForm(BuildContext context, {Product? product}) {
  return showDialog<bool>(context: context, builder: (_) => ProductFormDialog(product: product));
}

class ProductFormDialog extends ConsumerStatefulWidget {
  final Product? product;
  const ProductFormDialog({super.key, this.product});
  @override
  ConsumerState<ProductFormDialog> createState() => _ProductFormDialogState();
}

class _ProductFormDialogState extends ConsumerState<ProductFormDialog> {
  final _form = GlobalKey<FormState>();
  late final _sku = TextEditingController(text: widget.product?.sku ?? '');
  late final _name = TextEditingController(text: widget.product?.name ?? '');
  late final _price = TextEditingController(text: widget.product == null ? '' : '${widget.product!.price}');
  late final _qty = TextEditingController(text: '0');
  late final _reorder = TextEditingController(text: '${widget.product?.reorderLevel ?? 5}');
  late int? _categoryId = widget.product?.categoryId;
  bool _busy = false;
  String? _error;

  bool get _editing => widget.product != null;

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final api = ref.read(apiProvider);
    final price = double.parse(_price.text.trim());
    final reorder = int.parse(_reorder.text.trim());
    try {
      if (_editing) {
        await api.updateProduct(widget.product!.id, name: _name.text.trim(), price: price, reorderLevel: reorder, categoryId: _categoryId);
      } else {
        await api.createProduct(sku: _sku.text.trim(), name: _name.text.trim(), price: price, quantity: int.parse(_qty.text.trim()), reorderLevel: reorder, categoryId: _categoryId);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _newCategory() async {
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تصنيف جديد'),
        content: TextField(controller: ctrl, autofocus: true, decoration: const InputDecoration(labelText: 'اسم التصنيف')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text.trim()), child: const Text('إضافة')),
        ],
      ),
    );
    if (name == null || name.isEmpty) return;
    try {
      final c = await ref.read(apiProvider).createCategory(name);
      ref.invalidate(categoriesProvider);
      if (mounted) setState(() => _categoryId = c.id);
    } catch (e) {
      if (mounted) showMessage(context, errorText(e));
    }
  }

  String? _intRule(String? v, {int min = 0}) {
    final n = int.tryParse((v ?? '').trim());
    if (n == null) return 'أدخل رقماً صحيحاً';
    if (n < min) return 'لا يقل عن $min';
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final cats = ref.watch(categoriesProvider).asData?.value ?? const <Category>[];
    return AlertDialog(
      title: Text(_editing ? 'تعديل المنتج' : 'منتج جديد'),
      content: SizedBox(
        width: 420,
        child: Form(
          key: _form,
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextFormField(
                controller: _sku,
                enabled: !_editing,
                decoration: const InputDecoration(labelText: 'الرمز (SKU)'),
                validator: (v) => (v == null || v.trim().isEmpty) ? 'الرمز مطلوب' : null,
              ),
              TextFormField(
                controller: _name,
                decoration: const InputDecoration(labelText: 'الاسم'),
                validator: (v) => (v == null || v.trim().isEmpty) ? 'الاسم مطلوب' : null,
              ),
              TextFormField(
                controller: _price,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(labelText: 'السعر'),
                validator: (v) {
                  final n = double.tryParse((v ?? '').trim());
                  if (n == null || n < 0) return 'أدخل سعراً صحيحاً';
                  return null;
                },
              ),
              if (!_editing)
                TextFormField(
                  controller: _qty,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'الكمية الافتتاحية'),
                  validator: _intRule,
                ),
              TextFormField(
                controller: _reorder,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'حد إعادة الطلب'),
                validator: _intRule,
              ),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: DropdownButtonFormField<int?>(
                    initialValue: cats.any((c) => c.id == _categoryId) ? _categoryId : null,
                    decoration: const InputDecoration(labelText: 'التصنيف'),
                    items: [
                      const DropdownMenuItem<int?>(value: null, child: Text('بدون تصنيف')),
                      for (final c in cats) DropdownMenuItem<int?>(value: c.id, child: Text(c.name)),
                    ],
                    onChanged: (v) => setState(() => _categoryId = v),
                  ),
                ),
                IconButton(tooltip: 'تصنيف جديد', onPressed: _newCategory, icon: const Icon(Icons.add_circle_outline)),
              ]),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ),
            ]),
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context, false), child: const Text('إلغاء')),
        FilledButton(onPressed: _busy ? null : _save, child: Text(_editing ? 'حفظ' : 'إضافة')),
      ],
    );
  }
}
