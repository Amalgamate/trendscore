import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Mobile request submission, approval queue, request tracking, and audit history.
class ApprovalsScreen extends StatefulWidget {
  const ApprovalsScreen({super.key});

  @override
  State<ApprovalsScreen> createState() => _ApprovalsScreenState();
}

class _ApprovalsScreenState extends State<ApprovalsScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _requests = [];
  List<Map<String, dynamic>> _mine = [];
  List<Map<String, dynamic>> _history = [];
  Map<String, dynamic> _stats = {};

  bool get _admin {
    final role = context.read<AppState>().session?.role;
    return role == UserRole.admin ||
        role == UserRole.superAdmin ||
        role == UserRole.headTeacher;
  }

  bool get _superAdmin =>
      context.read<AppState>().session?.role == UserRole.superAdmin;

  Map<String, dynamic> _map(dynamic value) =>
      value is Map ? value.cast<String, dynamic>() : <String, dynamic>{};

  List<Map<String, dynamic>> _list(dynamic value) => value is List
      ? value.whereType<Map>().map((row) => row.cast<String, dynamic>()).toList()
      : <Map<String, dynamic>>[];

  List<Map<String, dynamic>> _responseList(dynamic value) =>
      _list(_map(value)['data']);

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: _admin ? 5 : 1, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (mounted) setState(() { _loading = true; _error = null; });
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      final results = await Future.wait([
        if (_admin) api.get('/approvals'),
        api.get('/approvals/my-requests'),
        if (_admin) api.get('/approvals/history'),
        if (_admin) api.get('/approvals/dashboard'),
      ]);
      if (!mounted) return;
      var i = 0;
      setState(() {
        if (_admin) _requests = _responseList(results[i++]);
        _mine = _responseList(results[i++]);
        if (_admin) {
          _history = _responseList(results[i++]);
          _stats = _map(results[i])['data'] is Map
              ? _map(_map(results[i])['data'])
              : <String, dynamic>{};
        }
        _loading = false;
      });
    } catch (error) {
      if (mounted) setState(() { _error = error.toString(); _loading = false; });
    }
  }

  bool _canAct(Map<String, dynamic> request) {
    if (!_admin || request['status'] != 'PENDING') return false;
    if (_superAdmin) return true;
    final userId = context.read<AppState>().session?.userId;
    final approvers = _list(request['resolvedApproverIds'])
        .map((entry) => entry.toString())
        .toList();
    final raw = request['resolvedApproverIds'];
    return userId != null && raw is List && raw.map((e) => e.toString()).contains(userId);
  }

  Future<void> _submitRequest() async {
    var module = 'GENERAL';
    var requestType = 'LEAVE_APPROVAL';
    final title = TextEditingController();
    final details = TextEditingController();
    final formKey = GlobalKey<FormState>();
    final payload = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, setSheetState) => Padding(
          padding: EdgeInsets.fromLTRB(
            20, 20, 20, MediaQuery.viewInsetsOf(context).bottom + 20,
          ),
          child: Form(
            key: formKey,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('New approval request', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w900, color: AppColors.ink)),
                  const SizedBox(height: 14),
                  DropdownButtonFormField<String>(
                    value: module,
                    decoration: const InputDecoration(labelText: 'Module'),
                    items: const [
                      DropdownMenuItem(value: 'GENERAL', child: Text('General')),
                      DropdownMenuItem(value: 'HR', child: Text('Human resources')),
                      DropdownMenuItem(value: 'ATTENDANCE', child: Text('Attendance')),
                      DropdownMenuItem(value: 'ACADEMICS', child: Text('Academics')),
                      DropdownMenuItem(value: 'FEES', child: Text('Fees')),
                      DropdownMenuItem(value: 'INVENTORY', child: Text('Inventory')),
                      DropdownMenuItem(value: 'ACCOUNTING', child: Text('Accounting')),
                      DropdownMenuItem(value: 'USERS', child: Text('Users')),
                    ],
                    onChanged: (value) => setSheetState(() => module = value ?? 'GENERAL'),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    value: requestType,
                    decoration: const InputDecoration(labelText: 'Request type'),
                    items: const [
                      DropdownMenuItem(value: 'LEAVE_APPROVAL', child: Text('Leave approval')),
                      DropdownMenuItem(value: 'SCORE_UNLOCK', child: Text('Unlock assessment scores')),
                      DropdownMenuItem(value: 'ATTENDANCE_UNLOCK', child: Text('Unlock attendance')),
                      DropdownMenuItem(value: 'FEE_ADJUSTMENT', child: Text('Fee adjustment')),
                      DropdownMenuItem(value: 'FEE_WAIVER', child: Text('Fee waiver')),
                      DropdownMenuItem(value: 'EXPENSE_APPROVAL', child: Text('Expense approval')),
                      DropdownMenuItem(value: 'BUDGET_APPROVAL', child: Text('Budget approval')),
                      DropdownMenuItem(value: 'PAYMENT_REVERSAL', child: Text('Payment reversal')),
                      DropdownMenuItem(value: 'ROLE_CHANGE', child: Text('Role change')),
                      DropdownMenuItem(value: 'REPORT_PUBLISHING', child: Text('Report publishing')),
                      DropdownMenuItem(value: 'STOCK_ADJUSTMENT', child: Text('Stock adjustment')),
                    ],
                    onChanged: (value) => setSheetState(() => requestType = value ?? 'LEAVE_APPROVAL'),
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: title,
                    decoration: const InputDecoration(labelText: 'Short title'),
                    validator: (value) => value == null || value.trim().isEmpty ? 'Enter a short title' : null,
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: details,
                    minLines: 3,
                    maxLines: 5,
                    decoration: const InputDecoration(labelText: 'Details / reason'),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      onPressed: () {
                        if (!formKey.currentState!.validate()) return;
                        Navigator.pop(sheetContext, {
                          'module': module,
                          'requestType': requestType,
                          'metadata': {'title': title.text.trim(), 'description': details.text.trim()},
                          'comments': details.text.trim(),
                        });
                      },
                      icon: const Icon(Icons.send_rounded),
                      label: const Text('Submit request'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    title.dispose();
    details.dispose();
    if (payload == null || !mounted) return;
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      await api.post('/approvals', payload);
      if (!mounted) return;
      showAppSnack(context, 'Request submitted');
      await _load();
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString(), error: true);
    }
  }

  Future<String?> _askComment(String action) async {
    final controller = TextEditingController();
    final result = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text('${action == 'approve' ? (_superAdmin ? 'Override approval' : 'Approve request') : (_superAdmin ? 'Override rejection' : 'Reject request')}?'),
        content: TextField(
          controller: controller,
          maxLines: 3,
          decoration: InputDecoration(labelText: action == 'reject' ? 'Reason (recommended)' : 'Comment (optional)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(dialogContext, controller.text.trim()), child: Text(action == 'approve' ? 'Approve' : 'Reject')),
        ],
      ),
    );
    controller.dispose();
    return result;
  }

  Future<void> _act(Map<String, dynamic> request, String action) async {
    final comment = await _askComment(action);
    if (comment == null || !mounted) return;
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      if (_superAdmin) {
        await api.post('/approvals/${request['id']}/override', {
          'action': action == 'approve' ? 'APPROVE' : 'REJECT',
          'comment': comment,
        });
      } else {
        await api.post('/approvals/${request['id']}/$action', {'comment': comment});
      }
      if (!mounted) return;
      showAppSnack(context, 'Approval action recorded');
      await _load();
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString(), error: true);
    }
  }

  Future<void> _cancel(Map<String, dynamic> request) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Cancel this request?'),
        content: const Text('This will withdraw the pending request from the approval queue.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Keep request')),
          FilledButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Cancel request')),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      await api.post('/approvals/${request['id']}/cancel', {});
      if (!mounted) return;
      showAppSnack(context, 'Request cancelled');
      await _load();
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString(), error: true);
    }
  }

  Future<void> _showDetails(Map<String, dynamic> request) async {
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      final response = await api.get('/approvals/${request['id']}');
      if (!mounted) return;
      final detail = _map(_map(response)['data']);
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (sheetContext) => _RequestDetails(
          request: detail.isEmpty ? request : detail,
          admin: _admin,
          canAct: _canAct(request),
          canCancel: request['requestedById'] == context.read<AppState>().session?.userId && request['status'] == 'PENDING',
          onAction: (action) async {
            Navigator.pop(sheetContext);
            await _act(request, action);
          },
          onCancel: () async {
            Navigator.pop(sheetContext);
            await _cancel(request);
          },
        ),
      );
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString(), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tabs = _admin
        ? const [
            Tab(text: 'Action queue'),
            Tab(text: 'All requests'),
            Tab(text: 'My requests'),
            Tab(text: 'History'),
            Tab(text: 'Summary'),
          ]
        : const [Tab(text: 'My requests')];
    return Scaffold(
      appBar: AppBar(
        title: const Text('Approvals'),
        actions: [
          IconButton(
            tooltip: 'New request',
            onPressed: _submitRequest,
            icon: const Icon(Icons.add_circle_outline_rounded),
          ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
        bottom: _admin ? TabBar(controller: _tabs, isScrollable: true, tabs: tabs) : null,
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? _errorView()
              : _admin
                  ? TabBarView(
                      controller: _tabs,
                      children: [
                        _requestList(_requests.where((r) => _canAct(r)).toList(), actionable: true),
                        _requestList(_requests),
                        _requestList(_mine, mine: true),
                        _requestList(_history, history: true),
                        _summaryView(),
                      ],
                    )
                  : _requestList(_mine, mine: true),
    );
  }

  Widget _errorView() => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.cloud_off_rounded, size: 40, color: AppColors.danger),
          const SizedBox(height: 12),
          const Text('Could not load approvals', style: TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.inkSoft)),
          const SizedBox(height: 14),
          FilledButton.icon(onPressed: _load, icon: const Icon(Icons.refresh), label: const Text('Retry')),
        ],
      ),
    ),
  );

  Widget _requestList(
    List<Map<String, dynamic>> requests, {
    bool mine = false,
    bool history = false,
    bool actionable = false,
  }) {
    final rows = requests;
    if (rows.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: [
            const SizedBox(height: 150),
            Icon(history ? Icons.history_rounded : Icons.task_alt_rounded, size: 42, color: AppColors.inkSoft),
            const SizedBox(height: 12),
            Center(child: Text(history ? 'No completed requests yet' : actionable ? 'Nothing is waiting for your approval' : 'No requests found', style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.inkSoft))),
          ],
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
        itemCount: rows.length,
        separatorBuilder: (_, __) => const SizedBox(height: 9),
        itemBuilder: (context, index) => _requestCard(
          rows[index],
          mine: mine,
          actionable: actionable,
        ),
      ),
    );
  }

  Widget _requestCard(
    Map<String, dynamic> request, {
    required bool mine,
    required bool actionable,
  }) {
    final status = request['status']?.toString() ?? 'PENDING';
    final person = _map(request['requestedBy']);
    final requester = '${person['firstName'] ?? ''} ${person['lastName'] ?? ''}'.trim();
    final metadata = _map(request['metadata']);
    final title = metadata['title']?.toString();
    final statusColor = switch (status) {
      'APPROVED' || 'COMPLETED' => AppColors.success,
      'REJECTED' || 'EXPIRED' => AppColors.danger,
      'CANCELLED' => AppColors.inkSoft,
      _ => AppColors.amber,
    };
    return SectionCard(
      padding: const EdgeInsets.all(14),
      child: InkWell(
        onTap: () => _showDetails(request),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(title?.isNotEmpty == true ? title! : _humanize(request['requestType']), style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink))),
                PillBadge(label: _humanize(status), color: statusColor),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              [
                _humanize(request['module']),
                if (mine && requester.isNotEmpty) 'By $requester',
                if (!mine && requester.isNotEmpty) requester,
                if (request['createdAt'] != null) _date(request['createdAt']),
              ].join('  ·  '),
              style: const TextStyle(fontSize: 11, color: AppColors.inkSoft),
            ),
            if ((metadata['description']?.toString() ?? '').isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(metadata['description'].toString(), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: AppColors.inkSoft)),
            ],
            if (actionable && _canAct(request)) ...[
              const Divider(height: 22),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  TextButton(onPressed: () => _act(request, 'reject'), child: const Text('Reject')),
                  const SizedBox(width: 8),
                  FilledButton(onPressed: () => _act(request, 'approve'), child: Text(_superAdmin ? 'Override approve' : 'Approve')),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _summaryView() => ListView(
    padding: const EdgeInsets.all(16),
    children: [
      SectionCard(
        title: 'Request queue',
        child: Column(children: [
          _stat('Pending requests', _stats['pending']),
          _stat('Awaiting my action', _stats['awaitingMyAction']),
          _stat('Submitted by me', _stats['mySubmitted']),
          _stat('Approved today', _stats['approvedToday']),
          _stat('Rejected today', _stats['rejectedToday']),
        ]),
      ),
      const SizedBox(height: 12),
      SectionCard(
        title: 'How approvals work',
        child: const Text('Requests follow the school’s configured approval workflow. Approving may complete the request or move it to another approver. Every decision and comment is recorded in the request history.', style: TextStyle(fontSize: 12, color: AppColors.inkSoft)),
      ),
    ],
  );

  Widget _stat(String title, dynamic value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(children: [Expanded(child: Text(title, style: const TextStyle(color: AppColors.inkSoft))), Text('${value ?? 0}', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink))]),
  );

  String _humanize(dynamic value) => (value?.toString() ?? 'General')
      .toLowerCase()
      .split('_')
      .map((part) => part.isEmpty ? part : '${part[0].toUpperCase()}${part.substring(1)}')
      .join(' ');

  String _date(dynamic value) {
    final date = DateTime.tryParse(value?.toString() ?? '')?.toLocal();
    if (date == null) return 'Date unavailable';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${date.day} ${months[date.month - 1]} ${date.year}';
  }
}

class _RequestDetails extends StatelessWidget {
  const _RequestDetails({
    required this.request,
    required this.admin,
    required this.canAct,
    required this.canCancel,
    required this.onAction,
    required this.onCancel,
  });

  final Map<String, dynamic> request;
  final bool admin;
  final bool canAct;
  final bool canCancel;
  final ValueChanged<String> onAction;
  final VoidCallback onCancel;

  Map<String, dynamic> _map(dynamic value) =>
      value is Map ? value.cast<String, dynamic>() : <String, dynamic>{};

  String _humanize(dynamic value) => (value?.toString() ?? 'General')
      .toLowerCase()
      .split('_')
      .map((part) => part.isEmpty ? part : '${part[0].toUpperCase()}${part.substring(1)}')
      .join(' ');

  @override
  Widget build(BuildContext context) {
    final metadata = _map(request['metadata']);
    final actions = request['actions'] is List ? request['actions'] as List : const [];
    final workflow = _map(request['workflow']);
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(18, 18, 18, MediaQuery.viewInsetsOf(context).bottom + 20),
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(metadata['title']?.toString() ?? _humanize(request['requestType']), style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w900, color: AppColors.ink)),
              const SizedBox(height: 9),
              Wrap(spacing: 7, runSpacing: 7, children: [PillBadge(label: _humanize(request['status'])), PillBadge(label: _humanize(request['module']), color: AppColors.primary), if (workflow['name'] != null) PillBadge(label: workflow['name'].toString(), color: AppColors.teal)]),
              if ((metadata['description']?.toString() ?? '').isNotEmpty) ...[
                const SizedBox(height: 16),
                const Text('Request details', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)),
                const SizedBox(height: 5),
                Text(metadata['description'].toString(), style: const TextStyle(color: AppColors.inkSoft)),
              ],
              if ((request['comments']?.toString() ?? '').isNotEmpty) ...[
                const SizedBox(height: 12),
                Text('Requester comment: ${request['comments']}', style: const TextStyle(color: AppColors.inkSoft)),
              ],
              const SizedBox(height: 16),
              const Text('Decision history', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)),
              const SizedBox(height: 7),
              if (actions.isEmpty)
                const Text('No decisions recorded yet.', style: TextStyle(color: AppColors.inkSoft))
              else
                ...actions.map((entry) {
                  final action = _map(entry);
                  final approver = _map(action['approver']);
                  final name = '${approver['firstName'] ?? ''} ${approver['lastName'] ?? ''}'.trim();
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(action['action'] == 'REJECT' ? Icons.cancel_outlined : Icons.check_circle_outline, color: action['action'] == 'REJECT' ? AppColors.danger : AppColors.success),
                    title: Text('${_humanize(action['action'])}${name.isEmpty ? '' : ' · $name'}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text([if ((action['comment']?.toString() ?? '').isNotEmpty) action['comment'], if (action['actedAt'] != null) action['actedAt'].toString()].join('\n')),
                  );
                }),
              if (canAct && request['status'] == 'PENDING') ...[
                const SizedBox(height: 12),
                Row(children: [
                  Expanded(child: OutlinedButton(onPressed: () => onAction('reject'), child: const Text('Reject'))),
                  const SizedBox(width: 10),
                  Expanded(child: FilledButton(onPressed: () => onAction('approve'), child: Text(admin ? 'Approve' : 'Continue'))),
                ]),
              ],
              if (canCancel) ...[
                const SizedBox(height: 8),
                SizedBox(width: double.infinity, child: TextButton.icon(onPressed: onCancel, icon: const Icon(Icons.close_rounded), label: const Text('Cancel my request'))),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
