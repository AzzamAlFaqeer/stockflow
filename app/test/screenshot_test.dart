// Renders the real screen with real fonts and writes docs/screenshots/products.png.
// Run: flutter test test/screenshot_test.dart   (uses a mocked API, not a live server)
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;
import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:stockflow_app/main.dart';
import 'package:stockflow_app/services/api_client.dart';

Future<void> _font(String family, String path) async {
  final bytes = await File(path).readAsBytes();
  final l = FontLoader(family)..addFont(Future.value(ByteData.view(Uint8List.fromList(bytes).buffer)));
  await l.load();
}

void main() {
  // Opt-in: needs SDK fonts and writes a file. Run with: SCREENSHOT=1 flutter test test/screenshot_test.dart
  testWidgets('screenshot of product list', skip: Platform.environment['SCREENSHOT'] != '1', (tester) async {
    final cache = Platform.environment['FLUTTER_CACHE'] ?? '${Platform.environment['HOME']}/flutter/bin/cache/artifacts/material_fonts';
    await tester.pump();
    await tester.runAsync(() async {
      await _font('Roboto', '$cache/Roboto-Regular.ttf');
      await _font('MaterialIcons', '$cache/MaterialIcons-Regular.otf');
    });
    final items = [
      {'id': 1, 'sku': 'USB-C-1M', 'name': 'USB-C cable 1m', 'price': 19, 'quantity': 120},
      {'id': 2, 'sku': 'PWR-20K', 'name': 'Power bank 20000mAh', 'price': 129, 'quantity': 8},
      {'id': 3, 'sku': 'MSE-WL', 'name': 'Wireless mouse', 'price': 45.5, 'quantity': 3},
    ];
    final api = ApiClient('http://x', client: MockClient((_) async => http.Response(jsonEncode(items), 200)));
    tester.view.physicalSize = const Size(780, 1400);
    tester.view.devicePixelRatio = 2;
    // flutter_test disables blurred shadows by default, which draws the FAB's elevation shadow as a hard black outline.
    debugDisableShadows = false;
    addTearDown(() => debugDisableShadows = true);
    final key = GlobalKey();
    await tester.pumpWidget(RepaintBoundary(key: key, child: StockFlowApp(api: api)));
    await tester.pumpAndSettle();
    await tester.runAsync(() async {
      final b = key.currentContext!.findRenderObject() as RenderRepaintBoundary;
      final img = await b.toImage(pixelRatio: 1);
      final data = await img.toByteData(format: ui.ImageByteFormat.png);
      await File('../docs/screenshots/products.png').writeAsBytes(data!.buffer.asUint8List());
    });
  });

  testWidgets('screenshot of stock history sheet', skip: Platform.environment['SCREENSHOT'] != '1', (tester) async {
    final cache = Platform.environment['FLUTTER_CACHE'] ?? '${Platform.environment['HOME']}/flutter/bin/cache/artifacts/material_fonts';
    await tester.pump();
    await tester.runAsync(() async {
      await _font('Roboto', '$cache/Roboto-Regular.ttf');
      await _font('MaterialIcons', '$cache/MaterialIcons-Regular.otf');
    });
    final items = [
      {'id': 1, 'sku': 'USB-C-1M', 'name': 'USB-C cable 1m', 'price': 19, 'quantity': 120},
      {'id': 2, 'sku': 'PWR-20K', 'name': 'Power bank 20000mAh', 'price': 129, 'quantity': 8},
      {'id': 3, 'sku': 'MSE-WL', 'name': 'Wireless mouse', 'price': 45.5, 'quantity': 3},
    ];
    final api = ApiClient('http://x', client: MockClient((req) async => http.Response(jsonEncode(req.url.path.endsWith('/history') ? [
      {'id': 2, 'productId': 2, 'delta': -3, 'reason': 'sold', 'createdAt': '2026-12-01T10:14:00.000Z'},
      {'id': 1, 'productId': 2, 'delta': 11, 'reason': 'supplier delivery', 'createdAt': '2026-11-30T08:00:00.000Z'},
      {'id': 3, 'productId': 2, 'delta': -1, 'reason': null, 'createdAt': '2026-11-29T12:30:00.000Z'},
    ] : items), 200)));
    tester.view.physicalSize = const Size(780, 1400);
    tester.view.devicePixelRatio = 2;
    // flutter_test disables blurred shadows by default, which draws the FAB's elevation shadow as a hard black outline.
    debugDisableShadows = false;
    addTearDown(() => debugDisableShadows = true);
    final key = GlobalKey();
    await tester.pumpWidget(RepaintBoundary(key: key, child: StockFlowApp(api: api)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Power bank 20000mAh'));
    await tester.pumpAndSettle();
    await tester.pump();
    await tester.runAsync(() async {
      final b = key.currentContext!.findRenderObject() as RenderRepaintBoundary;
      final img = await b.toImage(pixelRatio: 1);
      final data = await img.toByteData(format: ui.ImageByteFormat.png);
      await File('../docs/screenshots/history.png').writeAsBytes(data!.buffer.asUint8List());
    });
  });
}
