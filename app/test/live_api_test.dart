// Widget harness against a REAL running API (and its SQL Server). Opt-in:
//   LIVE_API=http://localhost:3000 flutter test test/live_api_test.dart
// This drives the real screen code in flutter_test's headless engine with real HTTP.
// It is NOT a run on a device, emulator or browser.
import 'dart:io';
import 'package:flutter/material.dart' show ListTile;
import 'package:flutter_test/flutter_test.dart';
import 'package:stockflow_app/main.dart';
import 'package:stockflow_app/services/api_client.dart';

void main() {
  final base = Platform.environment['LIVE_API'];
  testWidgets('real API: create, list, add stock, history', skip: base == null, (tester) async {
    HttpOverrides.global = null; // flutter_test blocks real HTTP by default
    final api = ApiClient(base!);
    final sku = 'LIVE-${DateTime.now().millisecondsSinceEpoch}';
    final name = 'Live item $sku';
    late int id;
    await tester.runAsync(() async {
      final p = await api.create(sku: sku, name: name, price: 12.5, quantity: 4);
      id = p.id;
    });

    Future<void> settle() async {
      for (var i = 0; i < 8; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 250)));
        await tester.pump(const Duration(milliseconds: 100));
      }
    }

    await tester.pumpWidget(StockFlowApp(api: api));
    await settle();
    expect(find.text(name), findsOneWidget);

    final row = find.ancestor(of: find.text(name), matching: find.byType(ListTile));
    await tester.tap(find.descendant(of: row, matching: find.byTooltip('Add 1')));
    await settle();

    late int qty;
    late int movements;
    await tester.runAsync(() async {
      qty = (await api.list(query: sku)).single.quantity;
      movements = (await api.history(id)).length;
    });
    expect(qty, 5);
    expect(movements, 1);

    await tester.tap(find.text(name));
    await settle();
    expect(find.text('$name: stock history'), findsOneWidget);
    expect(find.text('+1'), findsOneWidget);
    expect(find.text('manual'), findsOneWidget);
    // Let dart:io's keep-alive timers (created inside the fake clock) expire before the test ends.
    await tester.pump(const Duration(seconds: 20));
  });
}
