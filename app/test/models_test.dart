import 'package:flutter_test/flutter_test.dart';
import 'package:stockflow_app/models/models.dart';

void main() {
  test('ProductPage parses the paged shape and computes pages', () {
    final p = ProductPage.fromJson({
      'items': [{'id': 1, 'sku': 'A', 'name': 'x', 'price': 2, 'quantity': 3, 'reorderLevel': 5, 'categoryId': null, 'categoryName': null}],
      'total': 41, 'page': 1, 'pageSize': 20,
    });
    expect(p.items.single.isLow, isTrue);
    expect(p.pages, 3);
  });

  test('roles: viewer < manager < admin', () {
    AppUser u(String r) => AppUser(id: 1, username: 'u', role: r);
    expect(u('viewer').canEdit, isFalse);
    expect(u('manager').canEdit, isTrue);
    expect(u('manager').isAdmin, isFalse);
    expect(u('admin').isAdmin, isTrue);
  });

  test('Movement falls back to a type from the delta sign', () {
    final m = Movement.fromJson({'id': 1, 'delta': -2, 'createdAt': '2026-12-01T10:00:00.000Z'});
    expect(m.type, 'issue');
  });
}
