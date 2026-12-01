import 'dart:convert';
import 'package:http/http.dart' as http;
import '../models/product.dart';

class ApiException implements Exception {
  final String message;
  ApiException(this.message);
  @override
  String toString() => message;
}

/// Talks to the StockFlow REST API. The http client is injected so tests can fake it.
class ApiClient {
  final String baseUrl;
  final http.Client _http;
  ApiClient(this.baseUrl, {http.Client? client}) : _http = client ?? http.Client();

  Map<String, String> get _json => {'content-type': 'application/json'};

  Future<List<Product>> list({String query = ''}) async {
    final res = await _http.get(Uri.parse('$baseUrl/products').replace(queryParameters: {if (query.isNotEmpty) 'q': query}));
    _check(res);
    return (jsonDecode(res.body) as List).map((e) => Product.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<Product> create({required String sku, required String name, required double price, int quantity = 0}) async {
    final res = await _http.post(Uri.parse('$baseUrl/products'),
        headers: _json, body: jsonEncode({'sku': sku, 'name': name, 'price': price, 'quantity': quantity}));
    _check(res);
    return Product.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<Product> adjustStock(int id, int delta, {String? reason}) async {
    final res = await _http.patch(Uri.parse('$baseUrl/products/$id/stock'),
        headers: _json, body: jsonEncode({'delta': delta, if (reason != null) 'reason': reason}));
    _check(res);
    return Product.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<List<StockMovement>> history(int id, {int limit = 50}) async {
    final res = await _http.get(Uri.parse('$baseUrl/products/$id/history').replace(queryParameters: {'limit': '$limit'}));
    _check(res);
    return (jsonDecode(res.body) as List).map((e) => StockMovement.fromJson(e as Map<String, dynamic>)).toList();
  }

  void _check(http.Response res) {
    if (res.statusCode >= 200 && res.statusCode < 300) return;
    String msg = 'Request failed (${res.statusCode})';
    try {
      msg = (jsonDecode(res.body) as Map<String, dynamic>)['error'] as String? ?? msg;
    } catch (_) {}
    throw ApiException(msg);
  }
}
