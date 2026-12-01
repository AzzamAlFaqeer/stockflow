import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:stockflow_app/main.dart';
import 'package:stockflow_app/services/api_client.dart';

void main() {
  testWidgets('shows products and adjusts stock', (tester) async {
    var qty = 3;
    final api = ApiClient('http://x', client: MockClient((req) async {
      if (req.method == 'PATCH') {
        qty += (jsonDecode(req.body)['delta'] as int);
        return http.Response(jsonEncode({'id': 1, 'sku': 'A-1', 'name': 'Alpha', 'price': 10, 'quantity': qty}), 200);
      }
      return http.Response(jsonEncode([{'id': 1, 'sku': 'A-1', 'name': 'Alpha', 'price': 10, 'quantity': qty}]), 200);
    }));
    await tester.pumpWidget(StockFlowApp(api: api));
    await tester.pumpAndSettle();
    expect(find.text('Alpha'), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
    await tester.tap(find.byTooltip('Add 1'));
    await tester.pumpAndSettle();
    expect(find.text('4'), findsOneWidget);
  });

  testWidgets('shows error with retry when the API fails', (tester) async {
    final api = ApiClient('http://x', client: MockClient((_) async => http.Response(jsonEncode({'error': 'boom'}), 500)));
    await tester.pumpWidget(StockFlowApp(api: api));
    await tester.pumpAndSettle();
    expect(find.text('boom'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);
  });

  testWidgets('tapping a product shows its stock history', (tester) async {
    final api = ApiClient('http://x', client: MockClient((req) async {
      if (req.url.path.endsWith('/history')) {
        return http.Response(jsonEncode([
          {'id': 2, 'productId': 1, 'delta': -2, 'reason': null, 'createdAt': '2026-12-01T10:00:00.000Z'},
          {'id': 1, 'productId': 1, 'delta': 5, 'reason': 'delivery', 'createdAt': '2026-12-01T09:00:00.000Z'},
        ]), 200);
      }
      return http.Response(jsonEncode([{'id': 1, 'sku': 'A-1', 'name': 'Alpha', 'price': 10, 'quantity': 3}]), 200);
    }));
    await tester.pumpWidget(StockFlowApp(api: api));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alpha'));
    await tester.pumpAndSettle();
    expect(find.text('Alpha: stock history'), findsOneWidget);
    expect(find.text('+5'), findsOneWidget);
    expect(find.text('delivery'), findsOneWidget);
    expect(find.text('no reason given'), findsOneWidget);
  });
}
