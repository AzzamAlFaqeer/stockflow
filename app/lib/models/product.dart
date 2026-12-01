/// A product as returned by the StockFlow API.
class Product {
  final int id;
  final String sku;
  final String name;
  final double price;
  final int quantity;

  const Product({
    required this.id,
    required this.sku,
    required this.name,
    required this.price,
    required this.quantity,
  });

  factory Product.fromJson(Map<String, dynamic> json) => Product(
        id: json['id'] as int,
        sku: json['sku'] as String,
        name: json['name'] as String,
        price: (json['price'] as num).toDouble(),
        quantity: json['quantity'] as int,
      );

  /// Low stock rule used for the red badge in the UI.
  bool isLow([int threshold = 5]) => quantity <= threshold;
}

/// One row of a product's stock history (a +/- change with an optional reason).
class StockMovement {
  final int delta;
  final String? reason;
  final DateTime createdAt;
  const StockMovement({required this.delta, this.reason, required this.createdAt});

  factory StockMovement.fromJson(Map<String, dynamic> json) => StockMovement(
        delta: json['delta'] as int,
        reason: json['reason'] as String?,
        createdAt: DateTime.parse(json['createdAt'] as String),
      );
}
