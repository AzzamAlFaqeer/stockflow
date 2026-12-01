import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:stockflow_app/core/token_store.dart';
import 'package:stockflow_app/main.dart';
import 'package:stockflow_app/state/providers.dart';

/// In-memory stand-in for the StockFlow API with the same shapes as docs/API.md.
/// Synthetic data only.
class FakeBackend {
  final Map<String, String> roles = {'demo-admin': 'admin', 'demo-manager': 'manager', 'demo-viewer': 'viewer'};
  final List<http.Request> requests = [];
  bool failProducts = false;
  bool rejectToken = false;
  bool emptyProducts = false;
  final Map<String, String> passwords = {};
  final Map<int, Map<String, dynamic>> userPatches = {};
  final List<Map<String, dynamic>> products = [
    {'id': 1, 'sku': 'CAB-1', 'name': 'كابل HDMI', 'price': 25, 'quantity': 60, 'reorderLevel': 15, 'categoryId': 1, 'categoryName': 'كابلات'},
    {'id': 2, 'sku': 'MSE-1', 'name': 'ماوس بلوتوث', 'price': 55, 'quantity': 2, 'reorderLevel': 6, 'categoryId': null, 'categoryName': null},
    {'id': 3, 'sku': 'OLD-1', 'name': 'كابل قديم', 'price': 5, 'quantity': 0, 'reorderLevel': 0, 'categoryId': null, 'categoryName': null},
    ...List.generate(25, (i) => {'id': 10 + i, 'sku': 'BULK-$i', 'name': 'منتج $i', 'price': 10, 'quantity': 50, 'reorderLevel': 5, 'categoryId': 1, 'categoryName': 'كابلات'}),
  ];

  Map<String, String> _userFor(String token) => {'username': token.replaceFirst('tok-', ''), 'role': roles[token.replaceFirst('tok-', '')] ?? 'viewer'};

  Future<http.Response> handle(http.Request req) async {
    requests.add(req);
    final path = req.url.path;
    http.Response json(Object body, [int status = 200]) =>
        http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json; charset=utf-8'});

    if (path == '/auth/login') {
      final b = jsonDecode(req.body) as Map<String, dynamic>;
      if (roles.containsKey(b['username']) && b['password'] == 'demo-password-123') {
        return json({'token': 'tok-${b['username']}', 'expiresIn': 28800, 'user': {'id': 1, 'username': b['username'], 'role': roles[b['username']]}});
      }
      return json({'error': 'invalid credentials'}, 401);
    }
    final auth = req.headers['authorization'];
    if (auth == null || rejectToken) return json({'error': 'unauthorized'}, 401);
    final me = _userFor(auth.replaceFirst('Bearer ', ''));
    final rank = {'viewer': 0, 'manager': 1, 'admin': 2}[me['role']]!;

    if (path == '/auth/change-password' && req.method == 'POST') {
      final b = jsonDecode(req.body) as Map<String, dynamic>;
      final name = me['username']!;
      if (b['currentPassword'] != (passwords[name] ?? 'demo-password-123')) return json({'error': 'current password is wrong'}, 403);
      passwords[name] = b['newPassword'] as String;
      return json({'ok': true});
    }
    if (path == '/auth/me') return json({'id': 1, ...me});
    if (path == '/products' && req.method == 'GET') {
      if (failProducts) return json({'error': 'boom'}, 500);
      if (emptyProducts) return json({'items': [], 'total': 0, 'page': 1, 'pageSize': 20});
      final q = req.url.queryParameters['q'] ?? '';
      final page = int.parse(req.url.queryParameters['page'] ?? '1');
      final size = int.parse(req.url.queryParameters['pageSize'] ?? '20');
      final arch = req.url.queryParameters['archived'];
      final hit = products.where((p) => (arch == 'only') == (p['isArchived'] == true)).where((p) => q.isEmpty || (p['name'] as String).contains(q) || (p['sku'] as String).contains(q)).toList();
      final items = hit.skip((page - 1) * size).take(size).toList();
      return json({'items': items, 'total': hit.length, 'page': page, 'pageSize': size});
    }
    if (path == '/products' && req.method == 'POST') {
      if (rank < 1) return json({'error': 'forbidden'}, 403);
      final b = jsonDecode(req.body) as Map<String, dynamic>;
      if (products.any((p) => p['sku'] == b['sku'])) return json({'error': 'sku already exists'}, 409);
      final p = {'id': 100 + products.length, ...b, 'categoryName': null};
      products.insert(0, p);
      return json(p, 201);
    }
    if (path == '/products/low-stock') return json(products.where((p) => p['isArchived'] != true && p['quantity'] <= p['reorderLevel']).toList());
    final arc = RegExp(r'^/products/(\d+)/(archive|restore)$').firstMatch(path);
    if (arc != null && req.method == 'POST') {
      if (rank < 1) return json({'error': 'forbidden'}, 403);
      final p = products.firstWhere((e) => e['id'] == int.parse(arc.group(1)!));
      if (arc.group(2) == 'archive' && p['quantity'] != 0) return json({'error': 'only products with zero stock can be archived'}, 409);
      p['isArchived'] = arc.group(2) == 'archive';
      return json(p);
    }
    if (path == '/categories') return json([{'id': 1, 'name': 'كابلات'}]);
    final stock = RegExp(r'^/products/(\d+)/stock$').firstMatch(path);
    if (stock != null && req.method == 'PATCH') {
      if (rank < 1) return json({'error': 'forbidden'}, 403);
      final p = products.firstWhere((e) => e['id'] == int.parse(stock.group(1)!));
      final b = jsonDecode(req.body) as Map<String, dynamic>;
      final next = (p['quantity'] as int) + (b['delta'] as int);
      if (next < 0) return json({'error': 'not enough stock'}, 409);
      p['quantity'] = next;
      return json(p);
    }
    if (RegExp(r'^/products/\d+/history$').hasMatch(path)) {
      return json([
        {'id': 3, 'productId': 1, 'delta': -5, 'type': 'issue', 'reason': 'طلب عميل', 'userId': 1, 'username': 'demo-manager', 'createdAt': '2026-12-01T10:00:00.000Z'},
      ]);
    }
    if (path == '/reports/stock-valuation') {
      return json({'productCount': 27, 'totalQuantity': 1312, 'totalValue': 3900, 'byCategory': [
        {'categoryId': 1, 'categoryName': 'كابلات', 'productCount': 26, 'quantity': 1310, 'value': 3790},
        {'categoryId': null, 'categoryName': null, 'productCount': 1, 'quantity': 2, 'value': 110},
      ]});
    }
    if (path == '/reports/stock-valuation.csv') return http.Response('\uFEFFsku,value\nTOTAL,3900\n', 200, headers: {'content-type': 'text/csv'});
    if (path == '/reports/movements') {
      return json({'from': 'x', 'to': 'y', 'items': [
        {'id': 3, 'productId': 1, 'delta': -5, 'type': 'issue', 'reason': 'طلب عميل', 'username': 'demo-manager', 'sku': 'CAB-1', 'productName': 'كابل HDMI', 'createdAt': '2026-12-01T10:00:00.000Z'},
      ], 'summary': {'count': 1, 'totalIn': 0, 'totalOut': -5, 'byType': {}}});
    }
    final um = RegExp(r'^/users/(\d+)$').firstMatch(path);
    if (um != null && req.method == 'PATCH') {
      if (rank < 2) return json({'error': 'forbidden'}, 403);
      userPatches[int.parse(um.group(1)!)] = {...?userPatches[int.parse(um.group(1)!)], ...jsonDecode(req.body) as Map<String, dynamic>};
      return json({'id': int.parse(um.group(1)!), ...userPatches[int.parse(um.group(1)!)]!});
    }
    if (path == '/users') {
      if (rank < 2) return json({'error': 'forbidden'}, 403);
      return json([for (final e in roles.entries.toList().asMap().entries) {'id': e.key + 1, 'username': e.value.key, 'role': e.value.value, 'isActive': userPatches[e.key + 1]?['isActive'] ?? true}]);
    }
    if (path == '/audit') {
      if (rank < 2) return json({'error': 'forbidden'}, 403);
      return json([{'id': 9, 'userId': 1, 'username': 'demo-manager', 'action': 'stock.issue', 'entityType': 'product', 'entityId': 1, 'detail': 'delta -5', 'createdAt': '2026-12-01T10:00:00.000Z'}]);
    }
    return json({'error': 'not found'}, 404);
  }

  MockClient get client => MockClient(handle);
}

Future<void> pumpApp(WidgetTester tester, FakeBackend backend, {String? savedToken}) async {
  tester.view.physicalSize = const Size(420, 900);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [
      httpClientProvider.overrideWithValue(backend.client),
      tokenStoreProvider.overrideWithValue(MemoryTokenStore(savedToken)),
      baseUrlProvider.overrideWithValue('http://api.test'),
    ],
    child: const StockFlowApp(),
  ));
  await tester.pumpAndSettle();
}

Future<void> login(WidgetTester tester, String user) async {
  await tester.enterText(find.widgetWithText(TextFormField, 'اسم المستخدم'), user);
  await tester.enterText(find.widgetWithText(TextFormField, 'كلمة المرور'), 'demo-password-123');
  await tester.tap(find.text('تسجيل الدخول'));
  await tester.pumpAndSettle();
}
