import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../data/api_client.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// School transport operations backed by the connected school's API.
class TransportScreen extends StatefulWidget {
  const TransportScreen({super.key});
  @override
  State<TransportScreen> createState() => _TransportScreenState();
}

class _TransportScreenState extends State<TransportScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs;
  bool _loading = true;
  String? _error;
  Map<String, dynamic> _summary = {};
  Map<String, dynamic> _report = {};
  Map<String, dynamic> _rosterResponse = {};
  List<Map<String, dynamic>> _routes = [];
  List<Map<String, dynamic>> _vehicles = [];
  bool get _canManage => context.read<AppState>().session?.role?.canManageSchoolOperations == true;
  bool get _canViewRoster { final role = context.read<AppState>().session?.role; return role == UserRole.admin || role == UserRole.superAdmin || role == UserRole.headTeacher || role == UserRole.teacher; }
  @override
  void initState() { super.initState(); _tabs = TabController(length: 5, vsync: this); WidgetsBinding.instance.addPostFrameCallback((_) => _load()); }
  @override
  void dispose() { _tabs.dispose(); super.dispose(); }
  Map<String, dynamic> _map(dynamic value) => value is Map ? value.cast<String, dynamic>() : <String, dynamic>{};
  List<Map<String, dynamic>> _list(dynamic value) => value is List ? value.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList() : <Map<String, dynamic>>[];
  Map<String, dynamic> _data(dynamic value) => _map(_map(value)['data']);

  Future<void> _load({bool quiet = false}) async {
    if (!quiet && mounted) setState(() { _loading = true; _error = null; });
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      final data = await Future.wait([if (_canManage) api.get('/transport/summary'), if (_canManage) api.get('/transport/reports'), if (_canViewRoster) api.get('/transport/fee-roster'), api.get('/transport/routes'), api.get('/transport/vehicles')]);
      if (!mounted) return;
      setState(() { var index = 0; _summary = _canManage ? _data(data[index++]) : {}; _report = _canManage ? _data(data[index++]) : {}; if (_canViewRoster) { _rosterResponse = _data(data[index++]); } else { _rosterResponse = {}; } _routes = _list(_map(data[index++])['data']); _vehicles = _list(_map(data[index])['data']); _loading = false; _error = null; });
    } catch (error) { if (mounted) setState(() { _loading = false; _error = error.toString(); }); }
  }
  Future<void> _mutate(Future<dynamic> Function(ApiClient api) action) async {
    try { final api = context.read<AppState>().api; if (api == null) throw const ApiException(0, 'Connect to a school first.'); await action(api); if (!mounted) return; showAppSnack(context, 'Transport records updated'); await _load(quiet: true); }
    catch (error) { if (mounted) showAppSnack(context, error.toString()); }
  }
  @override
  Widget build(BuildContext context) {
    final role = context.watch<AppState>().session?.role;
    final canView = role == UserRole.admin || role == UserRole.superAdmin || role == UserRole.headTeacher || role == UserRole.teacher;
    if (!canView) return Scaffold(appBar: AppBar(title: const Text('Transport')), body: const Center(child: Text('Transport management is not available for this role.')));
    return Scaffold(appBar: AppBar(title: const Text('Transport Operations'), actions: [IconButton(tooltip: 'Refresh transport data', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))], bottom: TabBar(controller: _tabs, isScrollable: true, tabs: const [Tab(text: 'Overview'), Tab(text: 'Students'), Tab(text: 'Routes'), Tab(text: 'Vehicles'), Tab(text: 'Reports')])), body: _loading ? const Center(child: CircularProgressIndicator()) : _error != null ? _ErrorPanel(message: _error!, onRetry: _load) : TabBarView(controller: _tabs, children: [_overview(), _students(), _routesView(), _vehiclesView(), _reports()]));
  }
  List<Map<String, dynamic>> get _roster => _list(_rosterResponse['roster']);
  Widget _overview() {
    final over = _canManage
        ? _list(_summary['overCapacityRoutes'])
        : <Map<String, dynamic>>[];
    final billing = _canManage
        ? _map(_report['billingTotals'])
        : <String, dynamic>{};

    return RefreshIndicator(
      onRefresh: () => _load(),
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _metricGrid([
            (
              '${_canViewRoster ? _summary['transportStudentCount'] ?? 0 : '—'}',
              'Transport students',
              Icons.groups_rounded,
              AppColors.primary,
            ),
            ('${_summary['routeCount'] ?? 0}', 'Routes', Icons.alt_route_rounded, AppColors.teal),
            ('${_summary['vehicleCount'] ?? 0}', 'Vehicles', Icons.directions_bus_rounded, AppColors.violet),
            ('${_summary['assignmentCount'] ?? 0}', 'Assignments', Icons.assignment_ind_rounded, AppColors.amber),
          ]),
          const SizedBox(height: 16),
          SectionCard(
            title: 'Transport at a glance',
            child: Column(
              children: [
                _infoRow(
                  'Students without a route',
                  _canViewRoster
                      ? '${_roster.where((r) => r['route'] == null).length}'
                      : '—',
                ),
                if (_canManage)
                  _infoRow('Outstanding transport fees', _money(billing['totalOutstanding'])),
                if (_canManage)
                  _infoRow('Collection rate', '${billing['collectionRate'] ?? 0}%'),
              ],
            ),
          ),
          if (over.isNotEmpty) ...[
            const SizedBox(height: 16),
            SectionCard(
              title: 'Capacity alerts',
              child: Column(
                children: over
                    .map(
                      (r) => ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: const Icon(
                          Icons.warning_amber_rounded,
                          color: AppColors.danger,
                        ),
                        title: Text(r['name']?.toString() ?? 'Route'),
                        subtitle: Text(
                          '${r['assigned']} assigned • capacity ${r['capacity']}',
                        ),
                      ),
                    )
                    .toList(),
              ),
            ),
          ],
        ],
      ),
    );
  }
  Widget _students() {
    final summary = _map(_rosterResponse['summary']);
    if (!_canViewRoster) return const Center(child: Text('Student roster is not available for this role.'));
    return RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [_metricGrid([('${summary['totalStudents'] ?? _roster.length}', 'Students', Icons.groups_rounded, AppColors.primary), ('${_canManage ? summary['billedStudents'] ?? 0 : 'â€”'}', 'Billed', Icons.receipt_long_rounded, AppColors.teal), ('${_canManage ? summary['unbilledStudents'] ?? 0 : 'â€”'}', 'Unbilled', Icons.receipt_outlined, AppColors.amber), (_canManage ? _money(summary['totalOutstanding']) : 'â€”', 'Outstanding', Icons.account_balance_wallet_rounded, AppColors.violet)]), const SizedBox(height: 12), if (_roster.isEmpty) const _EmptyPanel(icon: Icons.groups_outlined, title: 'No transport students', detail: 'Students marked for transport will appear here.') else ..._roster.map(_studentCard)]));
  }
  Widget _studentCard(Map<String, dynamic> item) {
    final learner = _map(item['learner']); final route = _map(item['route']); final status = item['status']?.toString() ?? 'UNBILLED'; final name = '${learner['firstName'] ?? ''} ${learner['lastName'] ?? ''}'.trim();
    return Padding(padding: const EdgeInsets.only(bottom: 10), child: SectionCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Row(children: [Expanded(child: Text(name.isEmpty ? 'Student' : name, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink))), PillBadge(label: status, color: status == 'PAID' ? AppColors.success : status == 'OVERDUE' ? AppColors.danger : AppColors.amber)]), const SizedBox(height: 5), Text('${learner['admissionNumber'] ?? 'No admission number'} â€¢ ${learner['grade'] ?? ''} ${learner['stream'] ?? ''}', style: const TextStyle(color: AppColors.inkSoft, fontSize: 12)), const Divider(height: 18), _infoRow('Route', route['name']?.toString() ?? 'Not assigned'), _infoRow('Vehicle', _map(route['vehicle'])['registrationNumber']?.toString() ?? 'â€”'), _infoRow('Pickup / drop-off', '${item['pickupPoint'] ?? 'â€”'} / ${item['dropoffPoint'] ?? 'â€”'}'), if (_canManage) _infoRow('Fee balance', _money(item['balance']))])));
  }
  Widget _routesView() => RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [
    if (_canManage) Align(alignment: Alignment.centerRight, child: FilledButton.icon(onPressed: () => _editRoute(), icon: const Icon(Icons.add), label: const Text('Add route'))),
    if (_routes.isEmpty) const _EmptyPanel(icon: Icons.alt_route_rounded, title: 'No routes configured', detail: 'Add routes and attach a vehicle to begin assigning students.') else ..._routes.map((route) {
      final vehicle = _map(route['vehicle']); final assigned = _map(route['_count'])['assignments'] ?? 0;
      return Padding(padding: const EdgeInsets.only(top: 10), child: SectionCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Row(children: [Expanded(child: Text(route['name']?.toString() ?? 'Route', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink))), PillBadge(label: route['status']?.toString() ?? 'ACTIVE', color: AppColors.teal), if (_canManage) PopupMenuButton<String>(onSelected: (value) { if (value == 'edit') _editRoute(route: route); if (value == 'archive') _confirmArchive('route', route['name']?.toString() ?? 'route', () => _mutate((api) => api.delete('/transport/routes/${route['id']}'))); if (value == 'assign') _assignStudent(route); }, itemBuilder: (_) => const [PopupMenuItem(value: 'assign', child: Text('Assign student')), PopupMenuItem(value: 'edit', child: Text('Edit route')), PopupMenuItem(value: 'archive', child: Text('Archive route'))])]), if ((route['description']?.toString() ?? '').isNotEmpty) Text(route['description'].toString(), style: const TextStyle(color: AppColors.inkSoft)), const Divider(height: 18), _infoRow('Vehicle', vehicle['registrationNumber']?.toString() ?? 'Not assigned'), _infoRow('Driver', vehicle['driverName']?.toString() ?? 'â€”'), _infoRow('Students / capacity', '$assigned / ${vehicle['capacity'] ?? 'â€”'}'), _infoRow('Fee per term', _money(route['amount']))])));
    }),
  ]));
  Widget _vehiclesView() => RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [
    if (_canManage) Align(alignment: Alignment.centerRight, child: FilledButton.icon(onPressed: () => _editVehicle(), icon: const Icon(Icons.add), label: const Text('Add vehicle'))),
    if (_vehicles.isEmpty) const _EmptyPanel(icon: Icons.directions_bus_outlined, title: 'No vehicles configured', detail: 'Add fleet vehicles and assign them to routes.') else ..._vehicles.map((vehicle) => Padding(padding: const EdgeInsets.only(top: 10), child: SectionCard(child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Icon(Icons.directions_bus_rounded, color: AppColors.primary, size: 28), const SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(vehicle['registrationNumber']?.toString() ?? 'Vehicle', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)), Text('${vehicle['driverName'] ?? 'Driver not set'} â€¢ ${vehicle['driverPhone'] ?? 'No phone'}', style: const TextStyle(color: AppColors.inkSoft, fontSize: 12)), const SizedBox(height: 6), _infoRow('Capacity', '${vehicle['capacity'] ?? 'â€”'} seats'), _infoRow('Routes', '${_map(vehicle['_count'])['routes'] ?? 0}'), _infoRow('Status', vehicle['status']?.toString() ?? 'ACTIVE')])), if (_canManage) PopupMenuButton<String>(onSelected: (value) { if (value == 'edit') _editVehicle(vehicle: vehicle); if (value == 'archive') _confirmArchive('vehicle', vehicle['registrationNumber']?.toString() ?? 'vehicle', () => _mutate((api) => api.delete('/transport/vehicles/${vehicle['id']}'))); }, itemBuilder: (_) => const [PopupMenuItem(value: 'edit', child: Text('Edit vehicle')), PopupMenuItem(value: 'archive', child: Text('Archive vehicle'))])]))))
  ]));
  Widget _reports() {
    final fleet = _canManage ? _map(_report['fleetSummary']) : <String, dynamic>{}; final billing = _canManage ? _map(_report['billingTotals']) : <String, dynamic>{}; final utilisation = _canManage ? _list(_report['routeUtilisation']) : <Map<String, dynamic>>[]; final grades = _canManage ? _list(_report['gradeDistribution']) : <Map<String, dynamic>>[];
    final visibleBilling = _canManage ? billing : <String, dynamic>{};
    return RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [SectionCard(title: 'Fleet report', child: Column(children: [_infoRow('Vehicles', '${fleet['totalVehicles'] ?? 0}'), _infoRow('Routes', '${fleet['totalRoutes'] ?? 0}'), _infoRow('Seat capacity', '${fleet['totalCapacity'] ?? 0}'), _infoRow('Assigned passengers', '${fleet['totalAssigned'] ?? 0}'), _infoRow('Transport students', '${fleet['totalStudents'] ?? 0}'), _infoRow('Full / over capacity routes', '${fleet['overCapacity'] ?? 0}')])), const SizedBox(height: 12), if (_canManage) SectionCard(title: 'Transport billing', child: Column(children: [if (_canManage) _infoRow('Billed', _money(visibleBilling['totalBilled'])), if (_canManage) _infoRow('Collected', _money(visibleBilling['totalCollected'])), if (_canManage) _infoRow('Outstanding', _money(visibleBilling['totalOutstanding'])), if (_canManage) _infoRow('Collection rate', '${visibleBilling['collectionRate'] ?? 0}%')])), const SizedBox(height: 12), SectionCard(title: 'Route utilization', child: utilisation.isEmpty ? const Text('No route report data.') : Column(children: utilisation.map((r) => ListTile(contentPadding: EdgeInsets.zero, title: Text(r['name']?.toString() ?? 'Route', style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text('${r['assigned'] ?? 0} passengers â€¢ ${r['fillPct'] == null ? 'capacity not set' : '${r['fillPct']}% full'} '))).toList())), const SizedBox(height: 12), SectionCard(title: 'Students by grade', child: grades.isEmpty ? const Text('No grade data.') : Column(children: grades.map((g) => _infoRow(g['grade']?.toString() ?? 'Grade', '${g['count'] ?? 0}')).toList()))]));
  }
  Widget _metricGrid(List<(String, String, IconData, Color)> metrics) => GridView.count(crossAxisCount: 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 1.48, children: metrics.map((item) => Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: Colors.white, border: Border.all(color: AppColors.cardBorder), borderRadius: BorderRadius.circular(16)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Icon(item.$3, color: item.$4), Text(item.$1, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: AppColors.ink)), Text(item.$2, style: const TextStyle(fontSize: 12, color: AppColors.inkSoft))]))).toList());
  Widget _infoRow(String label, String value) => Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Text(label, style: const TextStyle(color: AppColors.inkSoft, fontSize: 12))), const SizedBox(width: 10), Flexible(child: Text(value, textAlign: TextAlign.right, style: const TextStyle(color: AppColors.ink, fontSize: 12, fontWeight: FontWeight.w600)))]));
  String _money(dynamic value) { final amount = value is num ? value : num.tryParse(value?.toString() ?? '') ?? 0; return 'KES ${amount.toStringAsFixed(0)}'; }
  Future<void> _editVehicle({Map<String, dynamic>? vehicle}) async {
    final reg = TextEditingController(text: vehicle?['registrationNumber']?.toString() ?? ''); final driver = TextEditingController(text: vehicle?['driverName']?.toString() ?? ''); final phone = TextEditingController(text: vehicle?['driverPhone']?.toString() ?? ''); final capacity = TextEditingController(text: vehicle?['capacity']?.toString() ?? ''); final key = GlobalKey<FormState>();
    final values = await showDialog<Map<String, String>>(context: context, builder: (context) => AlertDialog(title: Text(vehicle == null ? 'Add vehicle' : 'Edit vehicle'), content: Form(key: key, child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [_field(reg, 'Registration number', required: true), _field(driver, 'Driver name', required: true), _field(phone, 'Driver phone'), _field(capacity, 'Seat capacity', required: true, number: true)]))), actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')), FilledButton(onPressed: () { if (!key.currentState!.validate()) return; Navigator.pop(context, {'registrationNumber': reg.text.trim(), 'driverName': driver.text.trim(), 'driverPhone': phone.text.trim(), 'capacity': capacity.text.trim()}); }, child: const Text('Save'))]));
    reg.dispose(); driver.dispose(); phone.dispose(); capacity.dispose(); if (values == null || !mounted) return;
    await _mutate((api) => vehicle == null ? api.post('/transport/vehicles', values) : api.patch('/transport/vehicles/${vehicle['id']}', {...values, 'status': vehicle['status'] ?? 'ACTIVE'}));
  }
  Future<void> _editRoute({Map<String, dynamic>? route}) async {
    final name = TextEditingController(text: route?['name']?.toString() ?? ''); final description = TextEditingController(text: route?['description']?.toString() ?? ''); final amount = TextEditingController(text: route?['amount']?.toString() ?? '0'); String? vehicleId = route?['vehicleId']?.toString(); final key = GlobalKey<FormState>();
    final values = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, modalSet) => AlertDialog(
          title: Text(route == null ? 'Add route' : 'Edit route'),
          content: Form(
            key: key,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _field(name, 'Route name', required: true),
                  _field(description, 'Description'),
                  _field(amount, 'Fee per term (KES)', number: true),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String?>(
                    value: vehicleId,
                    decoration: const InputDecoration(labelText: 'Vehicle'),
                    items: [
                      const DropdownMenuItem<String?>(
                        value: null,
                        child: Text('No vehicle'),
                      ),
                      ..._vehicles.map(
                        (v) => DropdownMenuItem<String?>(
                          value: v['id']?.toString(),
                          child: Text(
                            v['registrationNumber']?.toString() ?? 'Vehicle',
                          ),
                        ),
                      ),
                    ],
                    onChanged: (value) => modalSet(() => vehicleId = value),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (!key.currentState!.validate()) return;
                Navigator.pop(context, {
                  'name': name.text.trim(),
                  'description': description.text.trim(),
                  'amount': double.tryParse(amount.text) ?? 0,
                  'vehicleId': vehicleId ?? '',
                });
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
    name.dispose(); description.dispose(); amount.dispose(); if (values == null || !mounted) return;
    await _mutate((api) => route == null ? api.post('/transport/routes', values) : api.patch('/transport/routes/${route['id']}', {...values, 'status': route['status'] ?? 'ACTIVE'}));
  }
  Future<void> _assignStudent(Map<String, dynamic> route) async {
    final learnerId = TextEditingController(); final pickup = TextEditingController(); final dropoff = TextEditingController(); final key = GlobalKey<FormState>(); context.read<AppState>().loadLearners();
    final values = await showDialog<Map<String, String>>(context: context, builder: (context) => AlertDialog(title: Text('Assign student â€¢ ${route['name']}'), content: Form(key: key, child: Column(mainAxisSize: MainAxisSize.min, children: [_learnerPicker(learnerId), _field(pickup, 'Pickup point'), _field(dropoff, 'Drop-off point')])), actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')), FilledButton(onPressed: () { if (!key.currentState!.validate()) return; Navigator.pop(context, {'passengerId': learnerId.text.trim(), 'pickupPoint': pickup.text.trim(), 'dropoffPoint': dropoff.text.trim()}); }, child: const Text('Assign'))]));
    learnerId.dispose(); pickup.dispose(); dropoff.dispose(); if (values == null || !mounted) return;
    await _mutate((api) => api.post('/transport/assignments', {'routeId': route['id'], ...values}));
  }
  Widget _learnerPicker(TextEditingController controller) => Consumer<AppState>(builder: (context, state, _) => Padding(padding: const EdgeInsets.only(bottom: 10), child: DropdownButtonFormField<String>(decoration: const InputDecoration(labelText: 'Student'), value: controller.text.isEmpty ? null : controller.text, items: state.learners.map((l) => DropdownMenuItem(value: l.id, child: Text('${l.name} Â· ${l.admissionNo}', overflow: TextOverflow.ellipsis))).toList(), onChanged: (value) => controller.text = value ?? '', validator: (value) => value == null || value.isEmpty ? 'Select a student' : null)));
  Widget _field(TextEditingController c, String label, {bool required = false, bool number = false}) => Padding(padding: const EdgeInsets.only(bottom: 10), child: TextFormField(controller: c, keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text, decoration: InputDecoration(labelText: label), validator: required ? (value) => value == null || value.trim().isEmpty ? 'Required' : null : null));
  Future<void> _confirmArchive(String kind, String name, Future<void> Function() action) async {
    final yes = await showDialog<bool>(context: context, builder: (context) => AlertDialog(title: Text('Archive $kind?'), content: Text('Archive $name? Existing records remain in historical reports.'), actions: [TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Archive'))])); if (yes == true) await action();
  }
}
class _ErrorPanel extends StatelessWidget {
  const _ErrorPanel({required this.message, required this.onRetry}); final String message; final VoidCallback onRetry;
  @override
  Widget build(BuildContext context) => Center(child: Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [const Icon(Icons.cloud_off_rounded, size: 40, color: AppColors.danger), const SizedBox(height: 12), const Text('Could not load transport data', style: TextStyle(fontWeight: FontWeight.w800)), const SizedBox(height: 6), Text(message, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.inkSoft)), const SizedBox(height: 14), FilledButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh), label: const Text('Retry'))])));
}
class _EmptyPanel extends StatelessWidget {
  const _EmptyPanel({required this.icon, required this.title, required this.detail}); final IconData icon; final String title; final String detail;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.symmetric(vertical: 44, horizontal: 24), child: Column(children: [Icon(icon, size: 44, color: AppColors.inkSoft), const SizedBox(height: 12), Text(title, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)), const SizedBox(height: 5), Text(detail, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.inkSoft))]));
}

