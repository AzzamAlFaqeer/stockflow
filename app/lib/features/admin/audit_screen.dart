import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../models/models.dart';
import '../../state/providers.dart';

/// Read-only audit log, newest first, paged with the last seen id.
class AuditScreen extends ConsumerStatefulWidget {
  const AuditScreen({super.key});
  @override
  ConsumerState<AuditScreen> createState() => _AuditScreenState();
}

class _AuditScreenState extends ConsumerState<AuditScreen> {
  static const _pageSize = 30;
  final List<AuditEntry> _items = [];
  String? _action;
  bool _loading = true;
  bool _more = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  Future<void> _load({bool reset = false}) async {
    setState(() {
      _loading = true;
      _error = null;
      if (reset) _items.clear();
    });
    try {
      final batch = await ref.read(apiProvider).audit(limit: _pageSize, before: _items.isEmpty ? null : _items.last.id, action: _action);
      _items.addAll(batch);
      _more = batch.length == _pageSize;
    } catch (e) {
      _error = e;
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        child: Align(
          alignment: AlignmentDirectional.centerStart,
          child: DropdownButton<String?>(
            value: _action,
            hint: const Text('كل الإجراءات'),
            underline: const SizedBox(),
            items: [
              const DropdownMenuItem<String?>(value: null, child: Text('كل الإجراءات')),
              for (final e in auditLabels.entries) DropdownMenuItem<String?>(value: e.key, child: Text(e.value)),
            ],
            onChanged: (v) {
              _action = v;
              _load(reset: true);
            },
          ),
        ),
      ),
      Expanded(
        child: _error != null && _items.isEmpty
            ? Center(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(errorText(_error!)),
                  const SizedBox(height: 8),
                  FilledButton.tonal(onPressed: () => _load(reset: true), child: const Text('إعادة المحاولة')),
                ]),
              )
            : _loading && _items.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _items.isEmpty
                    ? const Center(child: Text('لا سجلات مطابقة'))
                    : ListView(padding: const EdgeInsets.all(12), children: [
                        for (final a in _items)
                          Card(
                            child: ListTile(
                              title: Text(auditLabel(a.action)),
                              subtitle: Text([
                                '${a.username ?? 'نظام'} · ${dateTime(a.createdAt)}',
                                if (a.entityType != null) '${a.entityType}${a.entityId != null ? ' #${a.entityId}' : ''}',
                                if (a.detail != null && a.detail!.isNotEmpty) a.detail!,
                              ].join('\n')),
                              isThreeLine: true,
                            ),
                          ),
                        if (_more)
                          Padding(
                            padding: const EdgeInsets.all(8),
                            child: Center(child: OutlinedButton(onPressed: _loading ? null : () => _load(), child: const Text('تحميل المزيد'))),
                          ),
                      ]),
      ),
    ]);
  }
}
