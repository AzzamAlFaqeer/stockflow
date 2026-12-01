num _n(Object? v) => v is num ? v : num.tryParse('$v') ?? 0;
DateTime _d(Object? v) => DateTime.tryParse('$v') ?? DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);

class AppUser {
  final int id;
  final String username;
  final String role;
  final bool isActive;
  const AppUser({required this.id, required this.username, required this.role, this.isActive = true});
  factory AppUser.fromJson(Map<String, dynamic> j) => AppUser(
        id: j['id'] as int,
        username: j['username'] as String,
        role: j['role'] as String,
        isActive: j['isActive'] as bool? ?? true,
      );
  int get rank => const {'viewer': 0, 'manager': 1, 'admin': 2}[role] ?? 0;
  bool get canEdit => rank >= 1;
  bool get isAdmin => rank >= 2;
}

class Category {
  final int id;
  final String name;
  const Category(this.id, this.name);
  factory Category.fromJson(Map<String, dynamic> j) => Category(j['id'] as int, j['name'] as String);
}

class Product {
  final int id;
  final String sku;
  final String name;
  final double price;
  final int quantity;
  final int reorderLevel;
  final int? categoryId;
  final String? categoryName;
  final bool isArchived;
  const Product({
    required this.id,
    required this.sku,
    required this.name,
    required this.price,
    required this.quantity,
    this.reorderLevel = 5,
    this.categoryId,
    this.categoryName,
    this.isArchived = false,
  });
  factory Product.fromJson(Map<String, dynamic> j) => Product(
        id: j['id'] as int,
        sku: j['sku'] as String,
        name: j['name'] as String,
        price: _n(j['price']).toDouble(),
        quantity: _n(j['quantity']).toInt(),
        reorderLevel: _n(j['reorderLevel'] ?? 5).toInt(),
        categoryId: j['categoryId'] as int?,
        categoryName: j['categoryName'] as String?,
        isArchived: j['isArchived'] == true,
      );
  bool get isLow => !isArchived && quantity <= reorderLevel;
}

class ProductPage {
  final List<Product> items;
  final int total;
  final int page;
  final int pageSize;
  const ProductPage(this.items, this.total, this.page, this.pageSize);
  factory ProductPage.fromJson(Map<String, dynamic> j) => ProductPage(
        (j['items'] as List).map((e) => Product.fromJson(e as Map<String, dynamic>)).toList(),
        _n(j['total']).toInt(),
        _n(j['page']).toInt(),
        _n(j['pageSize']).toInt(),
      );
  int get pages => total == 0 ? 1 : ((total + pageSize - 1) ~/ pageSize);
}

class Movement {
  final int id;
  final int? productId;
  final int delta;
  final String type;
  final String? reason;
  final String? username;
  final String? sku;
  final String? productName;
  final DateTime createdAt;
  const Movement({
    required this.id,
    this.productId,
    required this.delta,
    required this.type,
    this.reason,
    this.username,
    this.sku,
    this.productName,
    required this.createdAt,
  });
  factory Movement.fromJson(Map<String, dynamic> j) => Movement(
        id: j['id'] as int,
        productId: j['productId'] as int?,
        delta: _n(j['delta']).toInt(),
        type: (j['type'] as String?) ?? (_n(j['delta']) >= 0 ? 'receive' : 'issue'),
        reason: j['reason'] as String?,
        username: j['username'] as String?,
        sku: j['sku'] as String?,
        productName: j['productName'] as String?,
        createdAt: _d(j['createdAt']),
      );
}

class CategoryValue {
  final String? name;
  final int productCount;
  final int quantity;
  final double value;
  const CategoryValue(this.name, this.productCount, this.quantity, this.value);
  factory CategoryValue.fromJson(Map<String, dynamic> j) => CategoryValue(
        j['categoryName'] as String?,
        _n(j['productCount']).toInt(),
        _n(j['quantity']).toInt(),
        _n(j['value']).toDouble(),
      );
}

class Valuation {
  final int productCount;
  final int totalQuantity;
  final double totalValue;
  final List<CategoryValue> byCategory;
  const Valuation(this.productCount, this.totalQuantity, this.totalValue, this.byCategory);
  factory Valuation.fromJson(Map<String, dynamic> j) => Valuation(
        _n(j['productCount']).toInt(),
        _n(j['totalQuantity']).toInt(),
        _n(j['totalValue']).toDouble(),
        ((j['byCategory'] as List?) ?? const []).map((e) => CategoryValue.fromJson(e as Map<String, dynamic>)).toList(),
      );
}

class MovementReport {
  final List<Movement> items;
  final int count;
  final int totalIn;
  final int totalOut;
  const MovementReport(this.items, this.count, this.totalIn, this.totalOut);
  factory MovementReport.fromJson(Map<String, dynamic> j) {
    final s = (j['summary'] as Map<String, dynamic>?) ?? const {};
    return MovementReport(
      (j['items'] as List).map((e) => Movement.fromJson(e as Map<String, dynamic>)).toList(),
      _n(s['count']).toInt(),
      _n(s['totalIn']).toInt(),
      _n(s['totalOut']).toInt(),
    );
  }
}

class AuditEntry {
  final int id;
  final String? username;
  final String action;
  final String? entityType;
  final String? entityId;
  final String? detail;
  final DateTime createdAt;
  const AuditEntry({required this.id, this.username, required this.action, this.entityType, this.entityId, this.detail, required this.createdAt});
  factory AuditEntry.fromJson(Map<String, dynamic> j) => AuditEntry(
        id: j['id'] as int,
        username: j['username'] as String?,
        action: j['action'] as String,
        entityType: j['entityType'] as String?,
        entityId: j['entityId']?.toString(),
        detail: j['detail'] is String ? j['detail'] as String : (j['detail'] == null ? null : '${j['detail']}'),
        createdAt: _d(j['createdAt']),
      );
}
