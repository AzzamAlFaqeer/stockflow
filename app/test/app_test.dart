import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'fake_backend.dart';

void main() {
  testWidgets('wrong password shows the error and stays on login', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await tester.enterText(find.widgetWithText(TextFormField, 'اسم المستخدم'), 'demo-admin');
    await tester.enterText(find.widgetWithText(TextFormField, 'كلمة المرور'), 'wrong');
    await tester.tap(find.text('تسجيل الدخول'));
    await tester.pumpAndSettle();
    expect(find.text('invalid credentials'), findsOneWidget);
    expect(find.byIcon(Icons.logout), findsNothing);
  });

  testWidgets('empty form is rejected before any request', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await tester.tap(find.text('تسجيل الدخول'));
    await tester.pumpAndSettle();
    expect(find.text('أدخل اسم المستخدم'), findsOneWidget);
    expect(b.requests.where((r) => r.url.path == '/auth/login'), isEmpty);
  });

  testWidgets('viewer sees dashboard stats, no admin tabs, no edit buttons', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-viewer');
    expect(find.text('قيمة المخزون'), findsOneWidget);
    expect(find.text('منتجات منخفضة المخزون'), findsOneWidget);
    expect(find.text('ماوس بلوتوث'), findsOneWidget); // low-stock list
    expect(find.text('المستخدمون'), findsNothing);
    expect(find.text('السجل'), findsNothing);
    await tester.tap(find.text('المنتجات'));
    await tester.pumpAndSettle();
    expect(find.text('منتج جديد'), findsNothing);
  });

  testWidgets('every request after login carries the bearer token', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-manager');
    final authed = b.requests.where((r) => r.url.path != '/auth/login');
    expect(authed, isNotEmpty);
    expect(authed.every((r) => r.headers['authorization'] == 'Bearer tok-demo-manager'), isTrue);
  });

  testWidgets('admin gets users and audit tabs and they load', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-admin');
    await tester.tap(find.text('المستخدمون'));
    await tester.pumpAndSettle();
    expect(find.textContaining('demo-manager'), findsOneWidget);
    expect(find.text('نشط'), findsWidgets);
    await tester.tap(find.text('السجل'));
    await tester.pumpAndSettle();
    expect(find.text('صرف مخزون'), findsWidgets);
  });

  testWidgets('saved token restores the session without a login screen', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b, savedToken: 'tok-demo-manager');
    expect(find.text('قيمة المخزون'), findsOneWidget);
    expect(find.text('تسجيل الدخول'), findsNothing);
  });

  testWidgets('an expired token sends the user back to login with a notice', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-manager');
    b.rejectToken = true;
    await tester.tap(find.text('المنتجات'));
    await tester.pumpAndSettle();
    // trigger a fresh request
    await tester.enterText(find.byType(TextField).first, 'كابل');
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    expect(find.text('انتهت الجلسة، سجّل الدخول من جديد'), findsOneWidget);
  });

  testWidgets('products: search sends q, paging sends page=2, errors can retry', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-manager');
    await tester.tap(find.text('المنتجات'));
    await tester.pumpAndSettle();
    expect(find.textContaining('صفحة 1 من 2'), findsOneWidget);
    await tester.tap(find.byTooltip('التالي'));
    await tester.pumpAndSettle();
    expect(b.requests.any((r) => r.url.path == '/products' && r.url.queryParameters['page'] == '2'), isTrue);
    await tester.enterText(find.byType(TextField).first, 'ماوس');
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    expect(b.requests.any((r) => r.url.queryParameters['q'] == 'ماوس'), isTrue);
    expect(find.text('ماوس بلوتوث'), findsWidgets);
    await tester.enterText(find.byType(TextField).first, 'لا-يوجد');
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    expect(find.text('لا نتائج مطابقة للبحث'), findsOneWidget);
    b.failProducts = true;
    await tester.enterText(find.byType(TextField).first, 'x');
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    expect(find.text('boom'), findsOneWidget);
    b.failProducts = false;
    await tester.tap(find.text('إعادة المحاولة'));
    await tester.pumpAndSettle();
    expect(find.text('boom'), findsNothing);
  });

  testWidgets('stock: adjust needs a reason, issue cannot exceed stock, receive updates quantity', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-manager');
    await tester.tap(find.text('المنتجات'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('ماوس بلوتوث'));
    await tester.pumpAndSettle();
    expect(find.text('كابل HDMI'), findsNothing);
    await tester.tap(find.text('حركة مخزون'));
    await tester.pumpAndSettle();

    // adjust without reason
    await tester.tap(find.text('تعديل').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextFormField, 'الكمية'), '1');
    await tester.tap(find.text('تسجيل الحركة'));
    await tester.pumpAndSettle();
    expect(find.text('السبب مطلوب لهذا النوع'), findsOneWidget);

    // issue more than available (2)
    await tester.tap(find.text('صرف'));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextFormField, 'الكمية'), '5');
    await tester.tap(find.text('تسجيل الحركة'));
    await tester.pumpAndSettle();
    expect(find.text('المتاح 2 فقط'), findsOneWidget);
    expect(b.requests.where((r) => r.method == 'PATCH'), isEmpty);

    // receive 10 -> quantity 12
    await tester.tap(find.text('استلام'));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextFormField, 'الكمية'), '10');
    await tester.tap(find.text('تسجيل الحركة'));
    await tester.pumpAndSettle();
    final patch = b.requests.firstWhere((r) => r.method == 'PATCH');
    expect(patch.body, contains('"delta":10'));
    expect(patch.body, contains('"type":"receive"'));
    expect(find.text('12'), findsWidgets);
  });

  testWidgets('reports: valuation, movements tab and CSV request with token', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-viewer');
    await tester.tap(find.text('التقارير'));
    await tester.pumpAndSettle();
    expect(find.text('بدون تصنيف'), findsOneWidget);
    await tester.tap(find.text('تنزيل CSV'));
    await tester.pumpAndSettle();
    final csv = b.requests.firstWhere((r) => r.url.path == '/reports/stock-valuation.csv');
    expect(csv.headers['authorization'], 'Bearer tok-demo-viewer');
    await tester.tap(find.text('حركات المخزون'));
    await tester.pumpAndSettle();
    expect(find.textContaining('طلب عميل'), findsOneWidget);
  });

  testWidgets('logout returns to the login screen', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-viewer');
    await tester.tap(find.byIcon(Icons.logout));
    await tester.pumpAndSettle();
    expect(find.text('تسجيل الدخول'), findsOneWidget);
  });

  testWidgets('products: empty catalogue shows the empty state', (tester) async {
    final b = FakeBackend()..emptyProducts = true;
    await pumpApp(tester, b);
    await login(tester, 'demo-viewer');
    await tester.tap(find.text('المنتجات'));
    await tester.pumpAndSettle();
    expect(find.text('لا توجد منتجات بعد'), findsOneWidget);
    expect(find.text('منتج جديد'), findsNothing);
  });

  testWidgets('product form: validates, creates with token, shows duplicate SKU error', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-manager');
    await tester.tap(find.text('المنتجات'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('منتج جديد'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(b.requests.any((r) => r.method == 'POST' && r.url.path == '/products'), isFalse);
    await tester.enterText(find.widgetWithText(TextFormField, 'الرمز (SKU)'), 'CAB-1');
    await tester.enterText(find.widgetWithText(TextFormField, 'الاسم'), 'كابل جديد');
    await tester.enterText(find.widgetWithText(TextFormField, 'السعر'), '12.5');
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(find.textContaining('sku already exists'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextFormField, 'الرمز (SKU)'), 'NEW-1');
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    final post = b.requests.lastWhere((r) => r.method == 'POST' && r.url.path == '/products');
    expect(post.headers['authorization'], 'Bearer tok-demo-manager');
    expect(post.body, contains('NEW-1'));
    expect(find.text('كابل جديد'), findsWidgets);
  });

  testWidgets('users: role change and active toggle send PATCH', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-admin');
    await tester.tap(find.text('المستخدمون'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byType(Switch).at(1));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(Switch).at(1), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(b.userPatches.length, 1);
    expect(b.userPatches.values.first, {'isActive': false});
    expect(find.text('معطّل'), findsWidgets);
    await tester.ensureVisible(find.byType(DropdownButton<String>).at(0));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(DropdownButton<String>).at(0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('مدير مخزون').last);
    await tester.pumpAndSettle();
    expect(b.userPatches.values.any((v) => v['role'] == 'manager'), isTrue);
  });

  testWidgets('change password: validates, shows the server error, then succeeds', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-viewer');
    await tester.tap(find.byTooltip('تغيير كلمة المرور'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('حفظ'));
    await tester.pumpAndSettle();
    expect(find.text('مطلوبة'), findsOneWidget);
    expect(b.requests.any((r) => r.url.path == '/auth/change-password'), isFalse);

    await tester.enterText(find.widgetWithText(TextFormField, 'كلمة المرور الحالية'), 'not-the-password');
    await tester.enterText(find.widgetWithText(TextFormField, 'كلمة المرور الجديدة'), 'brand-new-password');
    await tester.enterText(find.widgetWithText(TextFormField, 'تأكيد كلمة المرور الجديدة'), 'brand-new-password');
    await tester.tap(find.text('حفظ'));
    await tester.pumpAndSettle();
    expect(find.text('كلمة المرور الحالية غير صحيحة'), findsOneWidget);
    expect(find.text('تغيير كلمة المرور'), findsWidgets, reason: 'dialog stays open and the session is not expired');

    await tester.enterText(find.widgetWithText(TextFormField, 'كلمة المرور الحالية'), 'demo-password-123');
    await tester.tap(find.text('حفظ'));
    await tester.pumpAndSettle();
    expect(b.passwords['demo-viewer'], 'brand-new-password');
    expect(find.textContaining('تم تغيير كلمة المرور'), findsOneWidget);
    final post = b.requests.lastWhere((r) => r.url.path == '/auth/change-password');
    expect(post.headers['authorization'], 'Bearer tok-demo-viewer');
  });

  Future<void> openProduct(WidgetTester tester, String query, String name) async {
    await tester.tap(find.text('المنتجات'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, query);
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    await tester.tap(find.text(name));
    await tester.pumpAndSettle();
  }

  testWidgets('archive: stock above zero is refused with an explanation and no request', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-manager');
    await openProduct(tester, 'ماوس', 'ماوس بلوتوث');
    await tester.tap(find.byTooltip('أرشفة المنتج'));
    await tester.pumpAndSettle();
    expect(find.text('لا يمكن الأرشفة بعد'), findsOneWidget);
    expect(b.requests.any((r) => r.url.path.endsWith('/archive')), isFalse);
  });

  testWidgets('archive: zero-stock product is archived after confirming, listed under archived, and restored', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-manager');
    await openProduct(tester, 'قديم', 'كابل قديم');

    await tester.tap(find.byTooltip('أرشفة المنتج'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('إلغاء'));
    await tester.pumpAndSettle();
    expect(b.requests.any((r) => r.url.path.endsWith('/archive')), isFalse, reason: 'cancel sends nothing');

    await tester.tap(find.byTooltip('أرشفة المنتج'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('أرشفة').last);
    await tester.pumpAndSettle();
    final post = b.requests.lastWhere((r) => r.url.path == '/products/3/archive');
    expect(post.headers['authorization'], 'Bearer tok-demo-manager');
    expect(find.textContaining('هذا المنتج مؤرشف'), findsOneWidget);
    expect(find.text('حركة مخزون'), findsNothing, reason: 'no stock movements on an archived product');
    expect(find.byTooltip('تعديل'), findsNothing);

    // back to the list: gone from the default view, present under the archived chip
    tester.state<NavigatorState>(find.byType(Navigator).first).pop();
    await tester.pumpAndSettle();
    expect(find.text('كابل قديم'), findsNothing);
    await tester.tap(find.text('المؤرشفة'));
    await tester.pumpAndSettle();
    expect(b.requests.any((r) => r.url.path == '/products' && r.url.queryParameters['archived'] == 'only'), isTrue);
    expect(find.text('كابل قديم'), findsOneWidget);

    await tester.tap(find.text('كابل قديم'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('استعادة المنتج'));
    await tester.pumpAndSettle();
    expect(b.requests.any((r) => r.url.path == '/products/3/restore'), isTrue);
    expect(find.textContaining('هذا المنتج مؤرشف'), findsNothing);
    expect(find.text('حركة مخزون'), findsOneWidget);
  });

  testWidgets('archive: viewers get no archive button', (tester) async {
    final b = FakeBackend();
    await pumpApp(tester, b);
    await login(tester, 'demo-viewer');
    await openProduct(tester, 'ماوس', 'ماوس بلوتوث');
    expect(find.byTooltip('أرشفة المنتج'), findsNothing);
  });
}
