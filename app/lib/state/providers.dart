import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import '../core/api_exception.dart';
import '../core/config.dart';
import '../core/token_store.dart';
import '../data/stockflow_api.dart';
import '../models/models.dart';

final baseUrlProvider = Provider<String>((ref) => apiBaseUrl);
final httpClientProvider = Provider<http.Client>((ref) => http.Client());
final tokenStoreProvider = Provider<TokenStore>((ref) => SecureTokenStore());

/// Auth state. [restoring] is true while a saved token is being checked at launch.
class Session {
  final AppUser? user;
  final String? token;
  final bool restoring;
  final bool expired;
  const Session({this.user, this.token, this.restoring = false, this.expired = false});
  bool get signedIn => user != null;
}

class SessionNotifier extends Notifier<Session> {
  @override
  Session build() {
    Future.microtask(_restore);
    return const Session(restoring: true);
  }

  StockflowApi get _api => ref.read(apiProvider);

  Future<void> _restore() async {
    final saved = await ref.read(tokenStoreProvider).read();
    if (saved == null) {
      state = const Session();
      return;
    }
    state = Session(token: saved, restoring: true);
    try {
      final user = await _api.me();
      state = Session(user: user, token: saved);
    } catch (_) {
      await ref.read(tokenStoreProvider).clear();
      state = const Session();
    }
  }

  Future<void> login(String username, String password) async {
    final r = await _api.login(username.trim(), password);
    await ref.read(tokenStoreProvider).write(r.token);
    state = Session(user: r.user, token: r.token);
  }

  Future<void> logout() async {
    await ref.read(tokenStoreProvider).clear();
    state = const Session();
    ref.invalidate(productsProvider);
    ref.invalidate(lowStockProvider);
    ref.invalidate(valuationProvider);
  }

  /// Called by the API layer on a 401 from a signed-in session.
  void expire() {
    if (!state.signedIn) return;
    ref.read(tokenStoreProvider).clear();
    state = const Session(expired: true);
  }
}

final sessionProvider = NotifierProvider<SessionNotifier, Session>(SessionNotifier.new);

final apiProvider = Provider<StockflowApi>((ref) => StockflowApi(
      ref.watch(baseUrlProvider),
      client: ref.watch(httpClientProvider),
      token: () => ref.read(sessionProvider).token,
      onUnauthorized: () => ref.read(sessionProvider.notifier).expire(),
    ));

// ---- products query + page
class ProductsQuery {
  final String q;
  final int? categoryId;
  final String sort;
  final String dir;
  final int page;
  final bool archivedOnly;
  const ProductsQuery({this.q = '', this.categoryId, this.sort = 'name', this.dir = 'asc', this.page = 1, this.archivedOnly = false});
  ProductsQuery copyWith({String? q, Object? categoryId = _keep, String? sort, String? dir, int? page, bool? archivedOnly}) => ProductsQuery(
        q: q ?? this.q,
        categoryId: identical(categoryId, _keep) ? this.categoryId : categoryId as int?,
        sort: sort ?? this.sort,
        dir: dir ?? this.dir,
        page: page ?? this.page,
        archivedOnly: archivedOnly ?? this.archivedOnly,
      );
}

const _keep = Object();

class ProductsQueryNotifier extends Notifier<ProductsQuery> {
  @override
  ProductsQuery build() => const ProductsQuery();
  void search(String q) => state = state.copyWith(q: q, page: 1);
  void setCategory(int? id) => state = state.copyWith(categoryId: id, page: 1);
  void setSort(String sort, String dir) => state = state.copyWith(sort: sort, dir: dir, page: 1);
  void setArchivedOnly(bool v) => state = state.copyWith(archivedOnly: v, page: 1);
  void setPage(int page) => state = state.copyWith(page: page);
}

final productsQueryProvider = NotifierProvider<ProductsQueryNotifier, ProductsQuery>(ProductsQueryNotifier.new);

final productsProvider = FutureProvider.autoDispose<ProductPage>((ref) {
  final q = ref.watch(productsQueryProvider);
  return ref.watch(apiProvider).products(q: q.q, categoryId: q.categoryId, sort: q.sort, dir: q.dir, page: q.page, archivedOnly: q.archivedOnly);
});

final categoriesProvider = FutureProvider<List<Category>>((ref) => ref.watch(apiProvider).categories());
final lowStockProvider = FutureProvider.autoDispose<List<Product>>((ref) => ref.watch(apiProvider).lowStock());
final valuationProvider = FutureProvider.autoDispose<Valuation>((ref) => ref.watch(apiProvider).valuation());
final usersProvider = FutureProvider.autoDispose<List<AppUser>>((ref) => ref.watch(apiProvider).users());

final historyProvider = FutureProvider.autoDispose.family<List<Movement>, int>((ref, id) => ref.watch(apiProvider).history(id));

// ---- movement report filters
class MovementFilter {
  final String? from;
  final String? to;
  final String? type;
  const MovementFilter({this.from, this.to, this.type});
}

class MovementFilterNotifier extends Notifier<MovementFilter> {
  @override
  MovementFilter build() => const MovementFilter();
  void set({String? from, String? to, String? type}) => state = MovementFilter(from: from, to: to, type: type);
}

final movementFilterProvider = NotifierProvider<MovementFilterNotifier, MovementFilter>(MovementFilterNotifier.new);
final movementReportProvider = FutureProvider.autoDispose<MovementReport>((ref) {
  final f = ref.watch(movementFilterProvider);
  return ref.watch(apiProvider).movementReport(from: f.from, to: f.to, type: f.type);
});

/// Refresh everything that depends on stock levels after a change.
void refreshStock(WidgetRef ref, {int? productId}) {
  ref.invalidate(productsProvider);
  ref.invalidate(lowStockProvider);
  ref.invalidate(valuationProvider);
  ref.invalidate(movementReportProvider);
  if (productId != null) ref.invalidate(historyProvider(productId));
}

String errorText(Object e) => e is ApiException ? e.message : 'حدث خطأ غير متوقع';
