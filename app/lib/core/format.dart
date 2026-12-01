import 'package:intl/intl.dart';

final _money = NumberFormat('#,##0.00', 'en');
final _int = NumberFormat('#,##0', 'en');
String money(num v) => '${_money.format(v)} ر.س';
String count(num v) => _int.format(v);

/// Local date and time, Latin digits so SKUs and numbers line up.
String dateTime(DateTime d) => DateFormat('yyyy-MM-dd HH:mm', 'en').format(d.toLocal());
String dateOnly(DateTime d) => DateFormat('yyyy-MM-dd', 'en').format(d);
