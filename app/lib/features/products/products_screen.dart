import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/format.dart';
import '../../models/models.dart';
import '../../state/providers.dart';
import '../../widgets/async_view.dart';
import 'product_detail_screen.dart';
import 'product_form.dart';

const sortLabels = {'name': 'الاسم', 'sku': 'الرمز', 'quantity': 'الكمية', 'price': 'السعر'};

class ProductsScreen extends ConsumerStatefulWidget {
  const ProductsScreen({super.key});
  @override
  ConsumerState<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends ConsumerState<ProductsScreen> {
  final _search = TextEditingController();
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _onSearch(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () => ref.read(productsQueryProvider.notifier).search(v.trim()));
  }

  @override
  Widget build(BuildContext context) {
    final query = ref.watch(productsQueryProvider);
    final page = ref.watch(productsProvider);
    final cats = ref.watch(categoriesProvider).asData?.value ?? const <Category>[];
    final canEdit = ref.watch(sessionProvider).user?.canEdit ?? false;
    final notifier = ref.read(productsQueryProvider.notifier);

    return Scaffold(
      floatingActionButton: canEdit
          ? FloatingActionButton.extended(
              onPressed: () async {
                final created = await showProductForm(context);
                if (created == true) refreshStock(ref);
              },
              icon: const Icon(Icons.add),
              label: const Text('منتج جديد'),
            )
          : null,
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
          child: TextField(
            controller: _search,
            onChanged: _onSearch,
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              hintText: 'ابحث بالاسم أو الرمز',
              prefixIcon: const Icon(Icons.search),
              border: const OutlineInputBorder(),
              isDense: true,
              suffixIcon: _search.text.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'مسح',
                      icon: const Icon(Icons.clear),
                      onPressed: () {
                        _search.clear();
                        notifier.search('');
                        setState(() {});
                      },
                    ),
            ),
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(children: [
            DropdownButton<int?>(
              value: query.categoryId,
              hint: const Text('كل التصنيفات'),
              underline: const SizedBox(),
              items: [
                const DropdownMenuItem<int?>(value: null, child: Text('كل التصنيفات')),
                for (final c in cats) DropdownMenuItem<int?>(value: c.id, child: Text(c.name)),
              ],
              onChanged: notifier.setCategory,
            ),
            const SizedBox(width: 8),
            FilterChip(
              label: const Text('المؤرشفة'),
              selected: query.archivedOnly,
              onSelected: notifier.setArchivedOnly,
            ),
            const SizedBox(width: 16),
            const Text('ترتيب: '),
            DropdownButton<String>(
              value: query.sort,
              underline: const SizedBox(),
              items: [for (final e in sortLabels.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
              onChanged: (v) => notifier.setSort(v!, query.dir),
            ),
            IconButton(
              tooltip: query.dir == 'asc' ? 'تصاعدي' : 'تنازلي',
              icon: Icon(query.dir == 'asc' ? Icons.arrow_upward : Icons.arrow_downward),
              onPressed: () => notifier.setSort(query.sort, query.dir == 'asc' ? 'desc' : 'asc'),
            ),
          ]),
        ),
        Expanded(
          child: AsyncView<ProductPage>(
            value: page,
            onRetry: () => ref.invalidate(productsProvider),
            isEmpty: (p) => p.items.isEmpty,
            emptyMessage: query.archivedOnly ? 'لا توجد منتجات مؤرشفة' : query.q.isNotEmpty || query.categoryId != null ? 'لا نتائج مطابقة للبحث' : 'لا توجد منتجات بعد',
            emptyIcon: Icons.search_off,
            builder: (p) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(productsProvider);
                await ref.read(productsProvider.future);
              },
              child: ListView.builder(
                padding: const EdgeInsets.only(bottom: 8),
                itemCount: p.items.length,
                itemBuilder: (context, i) => _ProductTile(product: p.items[i]),
              ),
            ),
          ),
        ),
      ]),
      // As bottomNavigationBar so the floating button sits above it instead of covering the paging arrows.
      bottomNavigationBar: _PagerBar(page: page.asData?.value, onPage: notifier.setPage),
    );
  }
}

class _ProductTile extends StatelessWidget {
  final Product product;
  const _ProductTile({required this.product});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final p = product;
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      child: ListTile(
        onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProductDetailScreen(productId: p.id, initial: p))),
        title: Text(p.name),
        subtitle: Text('${p.sku} · ${p.categoryName ?? 'بدون تصنيف'} · ${money(p.price)}'),
        trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text(count(p.quantity), style: Theme.of(context).textTheme.titleMedium?.copyWith(color: p.isLow ? scheme.error : null)),
          if (p.isLow) Text('منخفض', style: TextStyle(color: scheme.error, fontSize: 12)),
        ]),
      ),
    );
  }
}

class _PagerBar extends StatelessWidget {
  final ProductPage? page;
  final void Function(int) onPage;
  const _PagerBar({required this.page, required this.onPage});

  @override
  Widget build(BuildContext context) {
    final p = page;
    if (p == null || p.total == 0) return const SizedBox.shrink();
    return Material(
      elevation: 2,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8),
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          IconButton(tooltip: 'السابق', onPressed: p.page > 1 ? () => onPage(p.page - 1) : null, icon: const Icon(Icons.chevron_right)),
          Text('صفحة ${p.page} من ${p.pages} · ${count(p.total)} منتج'),
          IconButton(tooltip: 'التالي', onPressed: p.page < p.pages ? () => onPage(p.page + 1) : null, icon: const Icon(Icons.chevron_left)),
        ]),
      ),
    );
  }
}
