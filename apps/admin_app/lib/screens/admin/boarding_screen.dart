import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../data/api_client.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Boarding dashboard, dormitories, and exeat queue backed by the boarding API.
class BoardingScreen extends StatefulWidget {
  const BoardingScreen({super.key});
  @override
  State<BoardingScreen> createState() => _BoardingScreenState();
}
class _BoardingScreenState extends State<BoardingScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs; bool _loading = true; String? _error; Map<String, dynamic> _dashboard = {}; List<Map<String, dynamic>> _dorms = []; List<Map<String, dynamic>> _exeats = [];
  Map<String, dynamic> _map(dynamic v) => v is Map ? v.cast<String, dynamic>() : <String, dynamic>{};
  List<Map<String, dynamic>> _list(dynamic v) => v is List ? v.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList() : <Map<String, dynamic>>[];
  bool get _canManage => context.read<AppState>().session?.role?.canManageSchoolOperations == true;
  @override
  void initState() { super.initState(); _tabs = TabController(length: 3, vsync: this); WidgetsBinding.instance.addPostFrameCallback((_) => _load()); }
  @override
  void dispose() { _tabs.dispose(); super.dispose(); }
  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try { final api = context.read<AppState>().api; if (api == null) throw const ApiException(0, 'Connect to a school first.'); final results = await Future.wait([api.get('/v1/boarding'), api.get('/v1/boarding/dormitories'), api.get('/v1/boarding/exeat')]); if (!mounted) return; setState(() { _dashboard = _map(_map(results[0])['data']); _dorms = _list(_map(results[1])['data']); _exeats = _list(_map(results[2])['data']); _loading = false; }); }
    catch (e) { if (mounted) setState(() { _error = e.toString(); _loading = false; }); }
  }
  Future<void> _exeatAction(Map<String, dynamic> exeat, String action) async { try { await context.read<AppState>().api!.post('/v1/boarding/exeat/${exeat['id']}/approve', {'approved': action == 'approve'}); if (mounted) { showAppSnack(context, 'Exeat updated'); await _load(); } } catch (e) { if (mounted) showAppSnack(context, e.toString()); } }
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('Boarding'), actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))], bottom: TabBar(controller: _tabs, isScrollable: true, tabs: const [Tab(text: 'Overview'), Tab(text: 'Dormitories'), Tab(text: 'Exeats')])), body: _loading ? const Center(child: CircularProgressIndicator()) : _error != null ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [Text(_error!), FilledButton(onPressed: _load, child: const Text('Retry'))])) : TabBarView(controller: _tabs, children: [_overview(), _dormitoryList(), _exeatList()]));
  Widget _overview() => RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [SectionCard(title: 'Boarding overview', child: Column(children: [_row('Boarders', _dashboard['totalBoarders']), _row('Dormitories', _dashboard['totalDorms']), _row('Pending exeats', _dashboard['pendingExeats']), _row('Currently away', _dashboard['currentlyOnExeat'])])), const SizedBox(height: 12), SectionCard(title: 'Roll calls today', child: Column(children: [_row('Morning', _map(_dashboard['todayRollCalls'])['morning']), _row('Night', _map(_dashboard['todayRollCalls'])['night']), _row('Completed', _map(_dashboard['todayRollCalls'])['completed'])]))]));
  Widget _dormitoryList() => RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: _dorms.isEmpty ? [const _Empty(text: 'No dormitories found')] : _dorms.map((d) => Padding(padding: const EdgeInsets.only(bottom: 10), child: SectionCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(d['name']?.toString() ?? 'Dormitory', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)), _row('Code', d['code']), _row('Capacity', d['capacity']), _row('Occupied beds', _map(d['_count'])['assignments']), _row('Status', d['active'] == false ? 'Inactive' : 'Active')])))).toList()));
  Widget _exeatList() => RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: _exeats.isEmpty ? [const _Empty(text: 'No exeat requests found')] : _exeats.map((e) => Padding(padding: const EdgeInsets.only(bottom: 10), child: SectionCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Row(children: [Expanded(child: Text(_map(e['learner'])['name']?.toString() ?? 'Learner request', style: const TextStyle(fontWeight: FontWeight.w800))), PillBadge(label: e['status']?.toString() ?? 'PENDING', color: AppColors.amber)]), _row('Reason', e['reason']), _row('Departure', e['departureDate']), _row('Return', e['returnDate']), if (_canManage && e['status']?.toString() == 'PENDING') Row(mainAxisAlignment: MainAxisAlignment.end, children: [TextButton(onPressed: () => _exeatAction(e, 'approve'), child: const Text('Approve')), FilledButton(onPressed: () => _exeatAction(e, 'reject'), child: const Text('Reject'))])])))).toList()));
  Widget _row(String title, dynamic value) => Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Row(children: [Expanded(child: Text(title, style: const TextStyle(color: AppColors.inkSoft, fontSize: 12))), Flexible(child: Text(value?.toString() ?? 'â€”', textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w600)))]));
}
class _Empty extends StatelessWidget { const _Empty({required this.text}); final String text; @override Widget build(BuildContext context) => Padding(padding: const EdgeInsets.all(48), child: Center(child: Text(text, style: const TextStyle(color: AppColors.inkSoft)))); }


