const roleLabels = {'viewer': 'مشاهد', 'manager': 'مدير مخزون', 'admin': 'مدير النظام'};
const movementLabels = {'receive': 'استلام', 'issue': 'صرف', 'adjust': 'تعديل', 'count': 'جرد'};
const roleRank = {'viewer': 0, 'manager': 1, 'admin': 2};

String roleLabel(String r) => roleLabels[r] ?? r;
String movementLabel(String t) => movementLabels[t] ?? t;

const auditLabels = {
  'product.create': 'إنشاء منتج',
  'product.update': 'تعديل منتج',
  'stock.receive': 'استلام مخزون',
  'stock.issue': 'صرف مخزون',
  'stock.adjust': 'تعديل مخزون',
  'stock.count': 'جرد مخزون',
  'category.create': 'إنشاء تصنيف',
  'user.create': 'إنشاء مستخدم',
  'user.update': 'تعديل مستخدم',
};
String auditLabel(String a) => auditLabels[a] ?? a;
