import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:stockflow_app/models/product.dart';
import 'package:stockflow_app/services/api_client.dart';

void main() {
  test('Product.fromJson parses numbers and low stock rule', () {
    final p = Product.fromJson({'id': 1, 'sku': 'A', 'name': 'Alpha', 'price': 10, 'quantity': 3});
    expect(p.price, 10.0);
    expect(p.isLow(), isTrue);
    expect(p.isLow(2), isFalse);
  });

  test('list sends the search query and parses the response', () async {
    late Uri seen;
    final api = ApiClient('http://x', client: MockClient((req) async {
      seen = req.url;
      return http.Response(jsonEncode([{'id': 1, 'sku': 'A', 'name': 'Alpha', 'price': 1.5, 'quantity': 9}]), 200);
    }));
    final items = await api.list(query: 'alp');
    expect(seen.queryParameters['q'], 'alp');
    expect(items.single.name, 'Alpha');
  });

  test('server error message becomes ApiException', () async {
    final api = ApiClient('http://x', client: MockClient((_) async => http.Response(jsonEncode({'error': 'not enough stock'}), 409)));
    expect(api.adjustStock(1, -99), throwsA(isA<ApiException>().having((e) => e.message, 'message', 'not enough stock')));
  });
}
