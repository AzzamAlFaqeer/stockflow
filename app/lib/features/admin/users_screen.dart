import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/labels.dart';
import '../../models/models.dart';
import '../../state/providers.dart';
import '../../widgets/async_view.dart';

class UsersScreen extends ConsumerWidget {
  const UsersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final users = ref.watch(usersProvider);
    final me = ref.watch(sessionProvider).user;
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.person_add_alt),
        label: const Text('مستخدم جديد'),
        onPressed: () async {
          final ok = await showDialog<bool>(context: context, builder: (_) => const _NewUserDialog());
          if (ok == true) ref.invalidate(usersProvider);
        },
      ),
      body: AsyncView<List<AppUser>>(
        value: users,
        onRetry: () => ref.invalidate(usersProvider),
        isEmpty: (l) => l.isEmpty,
        emptyMessage: 'لا مستخدمون',
        builder: (l) => ListView(padding: const EdgeInsets.fromLTRB(12, 12, 12, 88), children: [
          for (final u in l)
            Card(
              child: ListTile(
                leading: CircleAvatar(child: Text(u.username.characters.first.toUpperCase())),
                title: Text(u.username + (u.id == me?.id ? ' (أنت)' : '')),
                subtitle: Text(u.isActive ? roleLabel(u.role) : '${roleLabel(u.role)} · معطّل'),
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  DropdownButton<String>(
                    value: u.role,
                    underline: const SizedBox(),
                    items: [for (final e in roleLabels.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
                    onChanged: (r) => _update(context, ref, u.id, role: r),
                  ),
                  Tooltip(
                    message: u.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب',
                    child: Semantics(
                      label: 'الحساب نشط: ${u.username}',
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        Text(u.isActive ? 'نشط' : 'معطّل', style: Theme.of(context).textTheme.bodySmall),
                        Switch(value: u.isActive, onChanged: (v) => _update(context, ref, u.id, isActive: v)),
                      ]),
                    ),
                  ),
                ]),
              ),
            ),
        ]),
      ),
    );
  }

  Future<void> _update(BuildContext context, WidgetRef ref, int id, {String? role, bool? isActive}) async {
    try {
      await ref.read(apiProvider).updateUser(id, role: role, isActive: isActive);
    } catch (e) {
      if (context.mounted) showMessage(context, errorText(e));
    }
    ref.invalidate(usersProvider);
  }
}

class _NewUserDialog extends ConsumerStatefulWidget {
  const _NewUserDialog();
  @override
  ConsumerState<_NewUserDialog> createState() => _NewUserDialogState();
}

class _NewUserDialogState extends ConsumerState<_NewUserDialog> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _pass = TextEditingController();
  String _role = 'viewer';
  bool _busy = false;
  String? _error;

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(apiProvider).createUser(username: _name.text.trim(), password: _pass.text, role: _role);
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('مستخدم جديد'),
      content: SizedBox(
        width: 380,
        child: Form(
          key: _form,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextFormField(controller: _name, decoration: const InputDecoration(labelText: 'اسم المستخدم'), validator: (v) => (v == null || v.trim().length < 3) ? '3 أحرف على الأقل' : null),
            TextFormField(controller: _pass, obscureText: true, decoration: const InputDecoration(labelText: 'كلمة المرور (10 أحرف فأكثر)'), validator: (v) => (v == null || v.length < 10) ? '10 أحرف على الأقل' : null),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: _role,
              decoration: const InputDecoration(labelText: 'الدور'),
              items: [for (final e in roleLabels.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
              onChanged: (v) => setState(() => _role = v!),
            ),
            if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context, false), child: const Text('إلغاء')),
        FilledButton(onPressed: _busy ? null : _save, child: const Text('إنشاء')),
      ],
    );
  }
}
