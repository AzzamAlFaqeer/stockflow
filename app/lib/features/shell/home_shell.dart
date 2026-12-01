import 'change_password_dialog.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/labels.dart';
import '../../state/providers.dart';
import '../admin/audit_screen.dart';
import '../admin/users_screen.dart';
import '../dashboard/dashboard_screen.dart';
import '../products/products_screen.dart';
import '../reports/reports_screen.dart';

class _Dest {
  final String label;
  final IconData icon;
  final Widget page;
  const _Dest(this.label, this.icon, this.page);
}

/// Navigation that follows the role: everyone gets dashboard/products/reports,
/// admins also get users and the audit log.
class HomeShell extends ConsumerStatefulWidget {
  const HomeShell({super.key});
  @override
  ConsumerState<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends ConsumerState<HomeShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(sessionProvider).user!;
    final dests = <_Dest>[
      _Dest('الرئيسية', Icons.dashboard_outlined, DashboardScreen(onOpenProducts: () => setState(() => _index = 1))),
      const _Dest('المنتجات', Icons.inventory_2_outlined, ProductsScreen()),
      const _Dest('التقارير', Icons.bar_chart_outlined, ReportsScreen()),
      if (user.isAdmin) const _Dest('المستخدمون', Icons.group_outlined, UsersScreen()),
      if (user.isAdmin) const _Dest('السجل', Icons.history_outlined, AuditScreen()),
    ];
    if (_index >= dests.length) _index = 0;
    final wide = MediaQuery.sizeOf(context).width >= 800;
    final body = IndexedStack(index: _index, children: [for (final d in dests) d.page]);

    return Scaffold(
      appBar: AppBar(
        title: Text(dests[_index].label),
        actions: [
          Center(
            child: Padding(
              padding: const EdgeInsetsDirectional.only(end: 4),
              child: Text('${user.username} · ${roleLabel(user.role)}', style: Theme.of(context).textTheme.bodySmall),
            ),
          ),
          IconButton(
            tooltip: 'تغيير كلمة المرور',
            icon: const Icon(Icons.lock_outline),
            onPressed: () => showChangePasswordDialog(context),
          ),
          IconButton(
            tooltip: 'تسجيل الخروج',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(sessionProvider.notifier).logout(),
          ),
        ],
      ),
      body: wide
          ? Row(children: [
              NavigationRail(
                selectedIndex: _index,
                labelType: NavigationRailLabelType.all,
                onDestinationSelected: (i) => setState(() => _index = i),
                destinations: [for (final d in dests) NavigationRailDestination(icon: Icon(d.icon), label: Text(d.label))],
              ),
              const VerticalDivider(width: 1),
              Expanded(child: body),
            ])
          : body,
      bottomNavigationBar: wide
          ? null
          : NavigationBar(
              selectedIndex: _index,
              onDestinationSelected: (i) => setState(() => _index = i),
              destinations: [for (final d in dests) NavigationDestination(icon: Icon(d.icon), label: d.label)],
            ),
    );
  }
}
