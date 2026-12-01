import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import '../core/api_exception.dart';
import '../models/models.dart';

/// Typed wrapper over the StockFlow REST API (docs/API.md).
/// The http client is injected so tests can fake it; [token] supplies the bearer token.
class StockflowApi {
  final String baseUrl;
  final http.Client _http;
  final String? Function() token;
  final void Function()? onUnauthorized;
  StockflowApi(this.baseUrl, {http.Client? client, required this.token, this.onUnauthorized}) : _http = client ?? http.Client();

  Uri _uri(String path, [Map<String, String?>? q]) {
    final params = <String, String>{};
    q?.forEach((k, v) {
      if (v != null && v.isNotEmpty) params[k] = v;
    });
    return Uri.parse('$baseUrl$path').replace(queryParameters: params.isEmpty ? null : params);
  }

  Map<String, String> _headers({bool json = false}) => {
        if (json) 'content-type': 'application/json',
        if (token() != null) 'authorization': 'Bearer ${token()}',
      };

  Future<http.Response> _send(Future<http.Response> Function() call, {bool auth = true}) async {
    http.Response res;
    try {
      res = await call().timeout(const Duration(seconds: 20));
    } on ApiException {
      rethrow;
    } catch (_) {
      throw const ApiException('تعذر الاتصال بالخادم، تحقق من الشبكة وحاول مجدداً');
    }
    if (res.statusCode >= 200 && res.statusCode < 300) return res;
    String msg = 'فشل الطلب (${res.statusCode})';
    try {
      final e = (jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>)['error'];
      if (e is String && e.isNotEmpty) msg = e;
    } catch (_) {}
    if (res.statusCode == 401 && auth) onUnauthorized?.call();
    throw ApiException(msg, status: res.statusCode);
  }

  dynamic _json(http.Response r) => jsonDecode(utf8.decode(r.bodyBytes));

  // ---- auth
  Future<({String token, AppUser user})> login(String username, String password) async {
    final r = await _send(() => _http.post(_uri('/auth/login'), headers: _headers(json: true), body: jsonEncode({'username': username, 'password': password})), auth: false);
    final j = _json(r) as Map<String, dynamic>;
    return (token: j['token'] as String, user: AppUser.fromJson(j['user'] as Map<String, dynamic>));
  }

  Future<AppUser> me() async {
    final r = await _send(() => _http.get(_uri('/auth/me'), headers: _headers()));
    return AppUser.fromJson(_json(r) as Map<String, dynamic>);
  }

  Future<void> changePassword({required String current, required String next}) async {
    await _send(() => _http.post(_uri('/auth/change-password'), headers: _headers(json: true), body: jsonEncode({'currentPassword': current, 'newPassword': next})));
  }

  // ---- products
  Future<ProductPage> products({String q = '', int? categoryId, String sort = 'name', String dir = 'asc', int page = 1, int pageSize = 20, bool archivedOnly = false}) async {
    final r = await _send(() => _http.get(_uri('/products', {'q': q, 'categoryId': categoryId?.toString(), 'sort': sort, 'dir': dir, 'page': '$page', 'pageSize': '$pageSize', 'archived': archivedOnly ? 'only' : null}), headers: _headers()));
    return ProductPage.fromJson(_json(r) as Map<String, dynamic>);
  }

  Future<Product> setProductArchived(int id, bool archived) async {
    final r = await _send(() => _http.post(_uri('/products/$id/${archived ? 'archive' : 'restore'}'), headers: _headers()));
    return Product.fromJson(_json(r) as Map<String, dynamic>);
  }

  Future<List<Product>> lowStock() async {
    final r = await _send(() => _http.get(_uri('/products/low-stock'), headers: _headers()));
    return (_json(r) as List).map((e) => Product.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<Product> createProduct({required String sku, required String name, required double price, int quantity = 0, int reorderLevel = 5, int? categoryId}) async {
    final body = {'sku': sku, 'name': name, 'price': price, 'quantity': quantity, 'reorderLevel': reorderLevel, 'categoryId': ?categoryId};
    final r = await _send(() => _http.post(_uri('/products'), headers: _headers(json: true), body: jsonEncode(body)));
    return Product.fromJson(_json(r) as Map<String, dynamic>);
  }

  Future<Product> updateProduct(int id, {required String name, required double price, required int reorderLevel, int? categoryId}) async {
    final body = {'name': name, 'price': price, 'reorderLevel': reorderLevel, 'categoryId': categoryId};
    final r = await _send(() => _http.patch(_uri('/products/$id'), headers: _headers(json: true), body: jsonEncode(body)));
    return Product.fromJson(_json(r) as Map<String, dynamic>);
  }

  Future<Product> adjustStock(int id, {required int delta, required String type, String? reason}) async {
    final body = {'delta': delta, 'type': type, if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim()};
    final r = await _send(() => _http.patch(_uri('/products/$id/stock'), headers: _headers(json: true), body: jsonEncode(body)));
    return Product.fromJson(_json(r) as Map<String, dynamic>);
  }

  Future<List<Movement>> history(int id, {int limit = 50}) async {
    final r = await _send(() => _http.get(_uri('/products/$id/history', {'limit': '$limit'}), headers: _headers()));
    return (_json(r) as List).map((e) => Movement.fromJson(e as Map<String, dynamic>)).toList();
  }

  // ---- categories
  Future<List<Category>> categories() async {
    final r = await _send(() => _http.get(_uri('/categories'), headers: _headers()));
    return (_json(r) as List).map((e) => Category.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<Category> createCategory(String name) async {
    final r = await _send(() => _http.post(_uri('/categories'), headers: _headers(json: true), body: jsonEncode({'name': name})));
    return Category.fromJson(_json(r) as Map<String, dynamic>);
  }

  // ---- reports
  Future<Valuation> valuation() async {
    final r = await _send(() => _http.get(_uri('/reports/stock-valuation'), headers: _headers()));
    return Valuation.fromJson(_json(r) as Map<String, dynamic>);
  }

  Map<String, String?> _movementFilters(String? from, String? to, String? type) => {'from': from, 'to': to, 'type': type};

  Future<MovementReport> movementReport({String? from, String? to, String? type}) async {
    final r = await _send(() => _http.get(_uri('/reports/movements', _movementFilters(from, to, type)), headers: _headers()));
    return MovementReport.fromJson(_json(r) as Map<String, dynamic>);
  }

  /// Raw CSV bytes (UTF-8 with BOM) fetched with the bearer token.
  Future<Uint8List> valuationCsv() async {
    final r = await _send(() => _http.get(_uri('/reports/stock-valuation.csv'), headers: _headers()));
    return r.bodyBytes;
  }

  Future<Uint8List> movementsCsv({String? from, String? to, String? type}) async {
    final r = await _send(() => _http.get(_uri('/reports/movements.csv', _movementFilters(from, to, type)), headers: _headers()));
    return r.bodyBytes;
  }

  // ---- admin
  Future<List<AppUser>> users() async {
    final r = await _send(() => _http.get(_uri('/users'), headers: _headers()));
    return (_json(r) as List).map((e) => AppUser.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<void> createUser({required String username, required String password, required String role}) async {
    await _send(() => _http.post(_uri('/users'), headers: _headers(json: true), body: jsonEncode({'username': username, 'password': password, 'role': role})));
  }

  Future<void> updateUser(int id, {String? role, bool? isActive}) async {
    await _send(() => _http.patch(_uri('/users/$id'), headers: _headers(json: true), body: jsonEncode({'role': ?role, 'isActive': ?isActive})));
  }

  Future<List<AuditEntry>> audit({int limit = 30, int? before, String? action}) async {
    final r = await _send(() => _http.get(_uri('/audit', {'limit': '$limit', 'before': before?.toString(), 'action': action}), headers: _headers()));
    return (_json(r) as List).map((e) => AuditEntry.fromJson(e as Map<String, dynamic>)).toList();
  }
}
