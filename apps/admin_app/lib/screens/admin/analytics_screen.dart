import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../data/api_client.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Read-only school analytics from the attendance and presence reporting APIs.
class AnalyticsScreen extends StatefulWidget { const AnalyticsScreen({super.key}); @override State<AnalyticsScreen> createState() => _AnalyticsScreenState(); }
class _AnalyticsScreenState extends State<AnalyticsScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs; bool _loading = true; String? _error; final Map<String, dynamic> _data = {};
  static const _paths = {'Overview': '/v1/analytics/school/overview', 'Daily attendance': '/v1/analytics/attendance/daily', 'Weekly trend': '/v1/analytics/attendance/weekly', 'By grade': '/v1/analytics/attendance/by-grade', 'At risk': '/v1/analytics/at-risk', 'Late patterns': '/v1/analytics/late-patterns'};
  bool get _canViewAnalytics { final role = context.read<AppState>().session?.role; return role == UserRole.admin || role == UserRole.superAdmin || role == UserRole.headTeacher; }
  Map<String, dynamic> _map(dynamic v) => v is Map ? v.cast<String, dynamic>() : <String, dynamic>{};
  List<Map<String, dynamic>> _list(dynamic v) => v is List ? v.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList() : <Map<String, dynamic>>[];
  @override void initState() { super.initState(); _tabs = TabController(length: 6, vsync: this); WidgetsBinding.instance.addPostFrameCallback((_) { if (_canViewAnalytics) _load(); else setState(() { _error = 'Analytics access is not available for this role.'; _loading = false; }); }); }
  @override void dispose() { _tabs.dispose(); super.dispose(); }
  Future<void> _load() async { setState(() { _loading = true; _error = null; _data.clear(); }); try { final api = context.read<AppState>().api; if (api == null) throw const ApiException(0, 'Connect to a school first.'); await Future.wait(_paths.entries.map((e) async { _data[e.key] = _map(await api.get(e.value))['data']; })); if (mounted) setState(() => _loading = false); } catch (e) { if (mounted) setState(() { _error = e.toString(); _loading = false; }); } }
  @override Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('School Analytics'), actions: [IconButton(onPressed: _loading || !_canViewAnalytics ? null : _load, icon: const Icon(Icons.refresh_rounded))], bottom: TabBar(controller: _tabs, isScrollable: true, tabs: _paths.keys.map((e) => Tab(text: e)).toList())), body: _loading ? const Center(child: CircularProgressIndicator()) : _error != null ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [Text(_error!), if (_canViewAnalytics) FilledButton(onPressed: _load, child: const Text('Retry'))])) : TabBarView(controller: _tabs, children: _paths.keys.map((k) => _view(k, _data[k])).toList()));
  Widget _view(String title, dynamic value) { final rows = _list(value); final map = _map(value); if (rows.isEmpty && map.isEmpty) return const Center(child: Text('No report data available')); return RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [if (map.isNotEmpty) ...map.entries.where((e) => e.value is Map).map((e) => SectionCard(title: e.key, child: Column(children: _map(e.value).entries.map((x) => _row(x.key, x.value)).toList()))), if (map.isNotEmpty && map.entries.every((e) => e.value is! Map && e.value is! List)) SectionCard(title: title, child: Column(children: map.entries.map((e) => _row(e.key, e.value)).toList())), ...rows.map((r) => Padding(padding: const EdgeInsets.only(top: 10), child: SectionCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: r.entries.map((e) => _row(e.key, e.value)).toList()))))])); }
  Widget _row(String key, dynamic value) => Padding(padding: const EdgeInsets.symmetric(vertical: 5), child: Row(children: [Expanded(child: Text(key.replaceAllMapped(RegExp(r'([A-Z])'), (m) => ' ${m[1]}').replaceAll('_', ' '), style: const TextStyle(color: AppColors.inkSoft))), Flexible(child: Text(value?.toString() ?? 'â€”', textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w700)))]));
}
