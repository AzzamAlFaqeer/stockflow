import 'package:flutter/material.dart';
import '../models/product.dart';
import '../services/api_client.dart';

class ProductsScreen extends StatefulWidget {
  final ApiClient api;
  const ProductsScreen({super.key, required this.api});
  @override
  State<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends State<ProductsScreen> {
  late Future<List<Product>> _future;
  String _query = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _load() {
    _future = widget.api.list(query: _query);
  }

  void _reload() {
    setState(_load);
  }

  Future<void> _run(Future<void> Function() action) async {
    try {
      await action();
      _reload();
    } on ApiException catch (e) {
      _toast(e.message);
    } catch (_) {
      // Network failure, timeout or unreadable response: tell the user instead of failing silently.
      _toast('Could not reach the server. Check your connection and try again.');
    }
  }

  void _toast(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _addDialog() async {
    final sku = TextEditingController(), name = TextEditingController(), price = TextEditingController(), qty = TextEditingController(text: '0');
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('New product'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: sku, decoration: const InputDecoration(labelText: 'SKU')),
          TextField(controller: name, decoration: const InputDecoration(labelText: 'Name')),
          TextField(controller: price, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Price')),
          TextField(controller: qty, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Quantity')),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Save')),
        ],
      ),
    );
    if (ok != true) return;
    // Reject unreadable numbers here instead of silently turning them into 0 or -1.
    final parsedPrice = double.tryParse(price.text.trim());
    final parsedQty = int.tryParse(qty.text.trim().isEmpty ? '0' : qty.text.trim());
    if (parsedPrice == null) return _toast('Price must be a number');
    if (parsedQty == null) return _toast('Quantity must be a whole number');
    await _run(() async {
      await widget.api.create(sku: sku.text.trim(), name: name.text.trim(), price: parsedPrice, quantity: parsedQty);
    });
  }

  void _showHistory(Product p) {
    showModalBottomSheet<void>(
      context: context,
      builder: (_) => FutureBuilder<List<StockMovement>>(
        future: widget.api.history(p.id),
        builder: (_, snap) {
          if (snap.connectionState != ConnectionState.done) return const SizedBox(height: 160, child: Center(child: CircularProgressIndicator()));
          if (snap.hasError) return SizedBox(height: 160, child: Center(child: Text('${snap.error}')));
          final rows = snap.data!;
          return ListView(shrinkWrap: true, children: [
            ListTile(title: Text('${p.name}: stock history', style: Theme.of(context).textTheme.titleMedium)),
            if (rows.isEmpty) const ListTile(title: Text('No stock changes yet')),
            for (final m in rows)
              ListTile(
                dense: true,
                leading: Text(m.delta > 0 ? '+${m.delta}' : '${m.delta}',
                    style: TextStyle(fontWeight: FontWeight.bold, color: m.delta > 0 ? Colors.green.shade800 : Colors.red.shade800)),
                title: Text(m.reason ?? 'no reason given'),
                subtitle: Text(m.createdAt.toLocal().toString().substring(0, 16)),
              ),
          ]);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('StockFlow')),
      floatingActionButton: FloatingActionButton(onPressed: _addDialog, tooltip: 'Add product', child: const Icon(Icons.add)),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: TextField(
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search name or SKU', border: OutlineInputBorder()),
            onSubmitted: (v) {
              _query = v.trim();
              _reload();
            },
          ),
        ),
        Expanded(
          child: FutureBuilder<List<Product>>(
            future: _future,
            builder: (context, snap) {
              if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
              if (snap.hasError) {
                return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text('${snap.error}'),
                  TextButton(onPressed: _reload, child: const Text('Retry')),
                ]));
              }
              final items = snap.data!;
              if (items.isEmpty) return const Center(child: Text('No products'));
              return ListView.separated(
                itemCount: items.length,
                separatorBuilder: (_, __) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  final p = items[i];
                  return ListTile(
                    onTap: () => _showHistory(p),
                    title: Text(p.name),
                    subtitle: Text('${p.sku}  |  SAR ${p.price.toStringAsFixed(2)}'),
                    leading: Chip(
                      label: Text('${p.quantity}'),
                      backgroundColor: p.isLow() ? Colors.red.shade100 : Colors.green.shade100,
                    ),
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      IconButton(
                          tooltip: 'Remove 1', icon: const Icon(Icons.remove_circle_outline),
                          onPressed: () => _run(() async { await widget.api.adjustStock(p.id, -1, reason: 'manual'); })),
                      IconButton(
                          tooltip: 'Add 1', icon: const Icon(Icons.add_circle_outline),
                          onPressed: () => _run(() async { await widget.api.adjustStock(p.id, 1, reason: 'manual'); })),
                    ]),
                  );
                },
              );
            },
          ),
        ),
      ]),
    );
  }
}
