import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Core stock control: item balances, store visibility, and stock activity.
/// Asset assignments and requisition workflows remain outside this screen.
class InventoryScreen extends StatefulWidget {
  const InventoryScreen({super.key});

  @override
  State<InventoryScreen> createState() => _InventoryScreenState();
}

class _InventoryScreenState extends State<InventoryScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String _search = '';
  String? _storeFilter;
  List<Map<String, dynamic>> _items = [];
  List<Map<String, dynamic>> _stores = [];
  List<Map<String, dynamic>> _movements = [];

  bool get _canManage => context.read<AppState>().session?.role?.isAdmin == true;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 3, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  Map<String, dynamic> _map(dynamic value) =>
      value is Map ? value.cast<String, dynamic>() : <String, dynamic>{};

  List<Map<String, dynamic>> _list(dynamic value) => value is List
      ? value.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList()
      : <Map<String, dynamic>>[];

  List<Map<String, dynamic>> _responseList(dynamic response) =>
      _list(_map(response)['data']);

  Future<void> _load() async {
    if (mounted) setState(() { _loading = true; _error = null; });
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      final result = await Future.wait([
        api.get('/inventory/items'),
        api.get('/inventory/stores'),
        api.get('/inventory/movements'),
      ]);
      if (!mounted) return;
      setState(() {
        _items = _responseList(result[0]);
        _stores = _responseList(result[1]);
        _movements = _responseList(result[2]);
        _loading = false;
      });
    } catch (error) {
      if (mounted) setState(() { _error = error.toString(); _loading = false; });
    }
  }

  List<Map<String, dynamic>> get _visibleItems {
    final query = _search.trim().toLowerCase();
    return _items.where((item) {
      final matchesQuery = query.isEmpty ||
          '${item['name']} ${item['sku'] ?? ''} ${_map(item['category'])['name'] ?? ''}'
              .toLowerCase()
              .contains(query);
      if (!matchesQuery) return false;
      if (_storeFilter == null) return true;
      final byStore = _map(item['stockByStore']);
      return (num.tryParse(byStore[_storeFilter]?.toString() ?? '0') ?? 0) > 0;
    }).toList();
  }

  int get _lowStockCount => _items.where((item) {
    final stock = num.tryParse(item['stockLevel']?.toString() ?? '') ?? 0;
    final reorder = num.tryParse(item['reorderLevel']?.toString() ?? '') ?? 0;
    return reorder > 0 && stock <= reorder;
  }).length;

  String _quantity(dynamic value) {
    final number = value is num ? value : num.tryParse(value?.toString() ?? '') ?? 0;
    return number == number.roundToDouble()
        ? number.toStringAsFixed(0)
        : number.toStringAsFixed(2);
  }

  String _date(dynamic value) {
    final date = DateTime.tryParse(value?.toString() ?? '')?.toLocal();
    if (date == null) return 'Date unavailable';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${date.day} ${months[date.month - 1]} ${date.year} · ${date.hour.toString().padLeft(2, '0')}:${date.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Inventory'),
        actions: [
          IconButton(
            tooltip: 'Refresh stock',
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
          if (_canManage)
            IconButton(
              tooltip: 'Record stock movement',
              onPressed: _loading || _saving ? null : _recordMovement,
              icon: const Icon(Icons.add_box_outlined),
            ),
        ],
        bottom: TabBar(
          controller: _tabs,
          tabs: const [
            Tab(text: 'Overview'),
            Tab(text: 'Items'),
            Tab(text: 'Activity'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? _errorView()
              : TabBarView(
                  controller: _tabs,
                  children: [_overview(), _itemsView(), _activityView()],
                ),
      floatingActionButton: _canManage && !_loading && _error == null
          ? FloatingActionButton.extended(
              onPressed: _saving ? null : _recordMovement,
              icon: const Icon(Icons.swap_vert_rounded),
              label: const Text('Stock movement'),
            )
          : null,
    );
  }

  Widget _errorView() => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.inventory_2_outlined, size: 44, color: AppColors.inkSoft),
          const SizedBox(height: 12),
          const Text('Could not load inventory', style: TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.inkSoft)),
          const SizedBox(height: 14),
          FilledButton.icon(onPressed: _load, icon: const Icon(Icons.refresh), label: const Text('Try again')),
        ],
      ),
    ),
  );

  Widget _overview() {
    final outOfStock = _items.where((item) =>
      (num.tryParse(item['stockLevel']?.toString() ?? '') ?? 0) <= 0).length;
    final recent = _movements.take(5).toList();
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
        children: [
          _metricRow(),
          const SizedBox(height: 18),
          Row(
            children: [
              const Expanded(child: Text('Low stock', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: AppColors.ink))),
              Text('$_lowStockCount items', style: const TextStyle(color: AppColors.inkSoft, fontWeight: FontWeight.w600)),
            ],
          ),
          const SizedBox(height: 8),
          if (_items.isEmpty)
            const _EmptyState(icon: Icons.inventory_2_outlined, title: 'No stock items yet', detail: 'Inventory items will appear here once they are set up for this school.')
          else if (_lowStockCount == 0)
            const SectionCard(child: ListTile(leading: Icon(Icons.check_circle_outline, color: AppColors.success), title: Text('Stock levels look healthy'), subtitle: Text('No items are at or below their reorder level.')))
          else
            ..._items.where((item) {
              final stock = num.tryParse(item['stockLevel']?.toString() ?? '') ?? 0;
              final reorder = num.tryParse(item['reorderLevel']?.toString() ?? '') ?? 0;
              return reorder > 0 && stock <= reorder;
            }).take(6).map(_itemCard),
          if (outOfStock > 0) ...[
            const SizedBox(height: 4),
            Text('$outOfStock item${outOfStock == 1 ? '' : 's'} currently have no recorded stock.', style: const TextStyle(fontSize: 12, color: AppColors.danger)),
          ],
          const SizedBox(height: 18),
          const Text('Recent stock activity', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: AppColors.ink)),
          const SizedBox(height: 8),
          if (recent.isEmpty)
            const _EmptyState(icon: Icons.history_rounded, title: 'No stock activity yet', detail: 'Receipts, issues, and adjustments will show here.')
          else
            ...recent.map(_movementCard),
        ],
      ),
    );
  }

  Widget _metricRow() {
    final totalUnits = _items.fold<num>(0, (sum, item) =>
      sum + (num.tryParse(item['stockLevel']?.toString() ?? '') ?? 0));
    return Row(
      children: [
        Expanded(child: _metric('${_items.length}', 'Items', Icons.inventory_2_rounded, AppColors.primary)),
        const SizedBox(width: 8),
        Expanded(child: _metric(_quantity(totalUnits), 'Units in stock', Icons.stacked_bar_chart_rounded, AppColors.teal)),
        const SizedBox(width: 8),
        Expanded(child: _metric('$_lowStockCount', 'Low stock', Icons.warning_amber_rounded, AppColors.amber)),
      ],
    );
  }

  Widget _metric(String value, String label, IconData icon, Color color) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.cardBorder)),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Icon(icon, color: color, size: 20),
      const SizedBox(height: 11),
      Text(value, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: AppColors.ink)),
      const SizedBox(height: 3),
      Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10, color: AppColors.inkSoft)),
    ]),
  );

  Widget _itemsView() => Column(
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
        child: TextField(
          decoration: InputDecoration(
            hintText: 'Search items or SKU',
            prefixIcon: const Icon(Icons.search_rounded),
            suffixIcon: _search.isEmpty ? null : IconButton(onPressed: () => setState(() => _search = ''), icon: const Icon(Icons.close)),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            isDense: true,
          ),
          onChanged: (value) => setState(() => _search = value),
        ),
      ),
      if (_stores.isNotEmpty)
        SizedBox(
          height: 48,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
            children: [
              Padding(padding: const EdgeInsets.only(right: 8), child: ChoiceChip(label: const Text('All stores'), selected: _storeFilter == null, onSelected: (_) => setState(() => _storeFilter = null))),
              ..._stores.map((store) => Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(store['name']?.toString() ?? 'Store'),
                  selected: _storeFilter == store['id']?.toString(),
                  onSelected: (_) => setState(() => _storeFilter = store['id']?.toString()),
                ),
              )),
            ],
          ),
        ),
      Expanded(
        child: _visibleItems.isEmpty
            ? const _EmptyState(icon: Icons.search_off_rounded, title: 'No matching items', detail: 'Try another search or choose a different store.')
            : RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 96), children: _visibleItems.map(_itemCard).toList())),
      ),
    ],
  );

  Widget _itemCard(Map<String, dynamic> item) {
    final stock = num.tryParse(item['stockLevel']?.toString() ?? '') ?? 0;
    final reorder = num.tryParse(item['reorderLevel']?.toString() ?? '') ?? 0;
    final isLow = reorder > 0 && stock <= reorder;
    final byStore = _map(item['stockByStore']);
    final storeLines = _stores.where((store) => byStore.containsKey(store['id']?.toString())).map((store) {
      final count = byStore[store['id']?.toString()];
      return '${store['name']}: ${_quantity(count)}';
    }).toList();
    return Padding(
      padding: const EdgeInsets.only(bottom: 9),
      child: SectionCard(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(width: 42, height: 42, decoration: BoxDecoration(color: (isLow ? AppColors.amber : AppColors.primary).withValues(alpha: .10), borderRadius: BorderRadius.circular(12)), child: Icon(isLow ? Icons.warning_amber_rounded : Icons.inventory_2_outlined, color: isLow ? AppColors.amber : AppColors.primary)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(item['name']?.toString() ?? 'Unnamed item', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)),
                const SizedBox(height: 3),
                Text([if ((item['sku']?.toString() ?? '').isNotEmpty) 'SKU ${item['sku']}', if (_map(item['category'])['name'] != null) _map(item['category'])['name'].toString()].join(' · ').isEmpty ? (item['type']?.toString() ?? 'Inventory item') : [if ((item['sku']?.toString() ?? '').isNotEmpty) 'SKU ${item['sku']}', if (_map(item['category'])['name'] != null) _map(item['category'])['name'].toString()].join(' · '), style: const TextStyle(fontSize: 11, color: AppColors.inkSoft)),
                if (storeLines.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(storeLines.join('  ·  '), style: const TextStyle(fontSize: 11, color: AppColors.inkSoft)),
                ],
                if (reorder > 0) Text('Reorder at ${_quantity(reorder)} ${item['unitOfMeasure'] ?? ''}', style: TextStyle(fontSize: 10, color: isLow ? AppColors.danger : AppColors.inkSoft)),
              ]),
            ),
            const SizedBox(width: 8),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(_quantity(stock), style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: isLow ? AppColors.danger : AppColors.ink)),
              Text(item['unitOfMeasure']?.toString() ?? 'units', style: const TextStyle(fontSize: 10, color: AppColors.inkSoft)),
              if (isLow) const Text('LOW', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: AppColors.danger)),
            ]),
          ],
        ),
      ),
    );
  }

  Widget _activityView() => RefreshIndicator(
    onRefresh: _load,
    child: _movements.isEmpty
        ? const _EmptyState(icon: Icons.history_rounded, title: 'No stock activity yet', detail: 'Receipts, issues, and adjustments will be listed here.')
        : ListView(padding: const EdgeInsets.all(16), children: _movements.map(_movementCard).toList()),
  );

  Widget _movementCard(Map<String, dynamic> movement) {
    final type = movement['type']?.toString() ?? 'MOVEMENT';
    final positive = type == 'IN' || type == 'ADJUSTMENT';
    final item = _map(movement['item']);
    final from = _map(movement['fromStore'])['name']?.toString();
    final to = _map(movement['toStore'])['name']?.toString();
    final location = type == 'OUT' ? from : to ?? from;
    final labels = {'IN': 'Stock received', 'OUT': 'Stock issued', 'ADJUSTMENT': 'Stock adjustment', 'TRANSFER': 'Store transfer'};
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: SectionCard(
        child: Row(children: [
          CircleAvatar(radius: 18, backgroundColor: (positive ? AppColors.success : AppColors.amber).withValues(alpha: .12), child: Icon(type == 'OUT' ? Icons.south_west_rounded : type == 'TRANSFER' ? Icons.swap_horiz_rounded : Icons.north_east_rounded, size: 18, color: positive ? AppColors.success : AppColors.amber)),
          const SizedBox(width: 11),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(item['name']?.toString() ?? 'Inventory item', style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.ink)),
            Text('${labels[type] ?? type}${location == null ? '' : ' · $location'}', style: const TextStyle(fontSize: 11, color: AppColors.inkSoft)),
            if ((movement['description']?.toString() ?? '').isNotEmpty) Text(movement['description'].toString(), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: AppColors.inkSoft)),
            Text(_date(movement['date'] ?? movement['createdAt']), style: const TextStyle(fontSize: 10, color: AppColors.inkSoft)),
          ])),
          const SizedBox(width: 8),
          Text('${positive ? '+' : '−'}${_quantity(movement['quantity'])}', style: TextStyle(fontWeight: FontWeight.w900, color: positive ? AppColors.success : AppColors.danger)),
        ]),
      ),
    );
  }

  Future<void> _recordMovement() async {
    if (!_canManage || _items.isEmpty || _stores.isEmpty) {
      showAppSnack(context, _items.isEmpty ? 'Add inventory items before recording stock.' : 'Create an active store before recording stock.');
      return;
    }
    String? itemId = _items.first['id']?.toString();
    String? storeId = _stores.first['id']?.toString();
    String type = 'IN';
    final quantity = TextEditingController();
    final notes = TextEditingController();
    final key = GlobalKey<FormState>();
    final values = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, modalSet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 18, 20, MediaQuery.viewInsetsOf(context).bottom + 20),
          child: Form(
            key: key,
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Record stock movement', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w900, color: AppColors.ink)),
                const SizedBox(height: 14),
                DropdownButtonFormField<String>(
                  value: type,
                  decoration: const InputDecoration(labelText: 'Movement'),
                  items: const [DropdownMenuItem(value: 'IN', child: Text('Receive stock')), DropdownMenuItem(value: 'OUT', child: Text('Issue stock')), DropdownMenuItem(value: 'ADJUSTMENT', child: Text('Add stock adjustment'))],
                  onChanged: (value) => modalSet(() => type = value ?? 'IN'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: itemId,
                  decoration: const InputDecoration(labelText: 'Item'),
                  items: _items.map((item) => DropdownMenuItem(value: item['id']?.toString(), child: Text(item['name']?.toString() ?? 'Item', overflow: TextOverflow.ellipsis))).toList(),
                  onChanged: (value) => modalSet(() => itemId = value),
                  validator: (value) => value == null ? 'Choose an item' : null,
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: storeId,
                  decoration: InputDecoration(labelText: type == 'OUT' ? 'Issue from store' : 'Receive into store'),
                  items: _stores.map((store) => DropdownMenuItem(value: store['id']?.toString(), child: Text(store['name']?.toString() ?? 'Store', overflow: TextOverflow.ellipsis))).toList(),
                  onChanged: (value) => modalSet(() => storeId = value),
                  validator: (value) => value == null ? 'Choose a store' : null,
                ),
                const SizedBox(height: 10),
                TextFormField(controller: quantity, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: 'Quantity', suffixText: _items.firstWhere((i) => i['id'] == itemId, orElse: () => {})['unitOfMeasure']?.toString() ?? 'units'), validator: (value) { final parsed = num.tryParse(value ?? ''); return parsed == null || parsed <= 0 ? 'Enter a quantity greater than zero' : null; }),
                const SizedBox(height: 10),
                TextFormField(controller: notes, decoration: const InputDecoration(labelText: 'Note or reference (optional)'), maxLength: 500),
                const SizedBox(height: 6),
                SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: _saving ? null : () { if (key.currentState!.validate()) Navigator.pop(sheetContext, {'itemId': itemId, 'type': type, 'storeId': storeId, 'quantity': num.parse(quantity.text), 'notes': notes.text.trim()}); }, icon: const Icon(Icons.check_rounded), label: const Text('Save movement'))),
              ]),
            ),
          ),
        ),
      ),
    );
    quantity.dispose();
    notes.dispose();
    if (values == null || !mounted) return;
    setState(() => _saving = true);
    try {
      final api = context.read<AppState>().api;
      if (api == null) throw const ApiException(0, 'Connect to a school first.');
      await api.post('/inventory/movements', values);
      if (!mounted) return;
      showAppSnack(context, 'Stock movement recorded');
      await _load();
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({required this.icon, required this.title, required this.detail});
  final IconData icon;
  final String title;
  final String detail;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 36),
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, size: 42, color: AppColors.inkSoft),
      const SizedBox(height: 12),
      Text(title, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)),
      const SizedBox(height: 5),
      Text(detail, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, color: AppColors.inkSoft)),
    ]),
  );
}
