import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import 'broadcast_screen.dart';
import 'fees_screen.dart';
import 'notification_settings_screen.dart';
import 'transport_screen.dart';
import 'operations_modules_screen.dart';
import 'approvals_screen.dart';
import 'boarding_screen.dart';
import 'analytics_screen.dart';
import 'module_status_screen.dart';
import 'inventory_screen.dart';

/// Module hub: live operational screens, privileged admin tools and user account.
class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key, required this.onNavigate});

  final ValueChanged<int> onNavigate;

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final user = state.session!;

    return SafeArea(
      bottom: false,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          StaggerIn(
            child: SectionCard(
              child: Row(
                children: [
                  InitialsAvatar(
                    initials: user.initials,
                    size: 50,
                    colorSeed: user.email,
                  ),
                  const SizedBox(width: 13),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          user.name,
                          style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink,
                          ),
                        ),
                        Text(
                          '${user.title} â€¢ ${user.email}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ],
                    ),
                  ),
                  PillBadge(label: user.role.label, color: AppColors.primary),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),

          // â”€â”€â”€ Privileged Administrator Tools â”€â”€â”€
          if (user.role.canImpersonate) ...[
            StaggerIn(
              delay: const Duration(milliseconds: 60),
              child: SectionCard(
                title: 'Privileged Administration',
                child: Column(
                  children: [
                    _PlainTile(
                      icon: Icons.switch_account_rounded,
                      color: AppColors.primary,
                      label: 'Impersonate User',
                      subtitle: 'Access the app as any staff member or teacher',
                      onTap: () => showImpersonationSheet(context),
                    ),
                    if (user.role.canSwitchSchools) ...[
                      const Divider(height: 12),
                      _PlainTile(
                        icon: Icons.domain_rounded,
                        color: AppColors.teal,
                        label: 'Switch School Context',
                        subtitle: 'Change active operating school deployment',
                        onTap: () => onNavigate(1),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],

          StaggerIn(
            delay: const Duration(milliseconds: 90),
            child: SectionCard(
              title: 'Institutional Modules',
              child: GridView.count(
                crossAxisCount: 3,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 12,
                crossAxisSpacing: 12,
                childAspectRatio: 0.92,
                children: [
                  QuickActionTile(
                    icon: Icons.account_balance_wallet_rounded,
                    label: 'Fees & Finance',
                    color: AppColors.amber,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(builder: (_) => const FeesScreen()),
                    ),
                  ),
                  QuickActionTile(
                    icon: Icons.campaign_rounded,
                    label: 'Broadcasts',
                    color: AppColors.teal,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const BroadcastScreen(),
                      ),
                    ),
                  ),
                  QuickActionTile(
                    icon: Icons.approval_rounded,
                    label: 'Leave Approvals',
                    color: AppColors.violet,
                    onTap: () => onNavigate(2),
                  ),
                  if (user.role.canManageSchoolOperations || user.role == UserRole.teacher)
                    QuickActionTile(
                      icon: Icons.bed_rounded,
                      label: 'Boarding',
                      color: AppColors.teal,
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const BoardingScreen(),
                        ),
                      ),
                    ),
                  if (user.role.canManageSchoolOperations || user.role == UserRole.teacher)
                    QuickActionTile(
                      icon: Icons.insights_rounded,
                      label: 'Analytics',
                      color: AppColors.primary,
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const AnalyticsScreen(),
                        ),
                      ),
                    ),
                  QuickActionTile(
                    icon: Icons.bar_chart_rounded,
                    label: 'Reports',
                    onTap: () => showReportsSheet(context),
                  ),
                  if (user.role.canManageSchoolOperations || user.role == UserRole.teacher)
                    QuickActionTile(
                    icon: Icons.directions_bus_rounded,
                    label: 'Transport',
                    color: AppColors.violet,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const TransportScreen(),
                      ),
                    ),
                  ),
                  QuickActionTile(
                    icon: Icons.widgets_rounded,
                    label: 'School Modules',
                    color: AppColors.teal,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const OperationsModulesScreen(),
                      ),
                    ),
                  ),
                  if (user.role.isAdmin ||
                      user.role == UserRole.teacher ||
                      user.role == UserRole.staff)
                    QuickActionTile(
                      icon: Icons.inventory_2_rounded,
                      label: 'Inventory',
                      color: AppColors.amber,
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const InventoryScreen(),
                        ),
                      ),
                    ),
                  if (user.role.isAdmin ||
                      user.role == UserRole.teacher)
                    QuickActionTile(
                      icon: Icons.school_rounded,
                      label: 'Learning Hub',
                      color: AppColors.primary,
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const ModuleStatusScreen(
                            title: 'Learning Hub',
                            detail:
                                'Not implemented in this mobile app. Lesson authoring, course management, assignments, and learning progress remain available in the web module.',
                          ),
                        ),
                      ),
                    ),
                  QuickActionTile(
                    icon: Icons.approval_rounded,
                    label: 'Approvals',
                    color: AppColors.amber,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const ApprovalsScreen(),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          StaggerIn(
            delay: const Duration(milliseconds: 160),
            child: SectionCard(
              title: 'Notifications',
              child: _PlainTile(
                icon: Icons.notifications_active_outlined,
                color: AppColors.primary,
                label: 'Notification preferences',
                subtitle: 'Choose which alerts appear in your mobile inbox',
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const NotificationSettingsScreen(),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 16),
          StaggerIn(
            delay: const Duration(milliseconds: 180),
            child: SectionCard(
              title: 'Account & Security',
              child: _PlainTile(
                icon: Icons.logout_rounded,
                color: AppColors.danger,
                label: 'Sign out',
                subtitle: 'Sign out from this device',
                onTap: () => context.read<AppState>().signOut(),
              ),
            ),
          ),
          const SizedBox(height: 12),
          const Center(
            child: Text(
              'Trends CORE Mobile â€¢ Enterprise Release',
              style: TextStyle(fontSize: 11.5, color: AppColors.inkSoft),
            ),
          ),
          const SizedBox(height: 60),
        ],
      ),
    );
  }
}

class _PlainTile extends StatelessWidget {
  const _PlainTile({
    required this.icon,
    required this.color,
    required this.label,
    this.subtitle,
    required this.onTap,
  });

  final IconData icon;
  final Color color;
  final String label;
  final String? subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Icon(icon, size: 20, color: color),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    style: const TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  if (subtitle != null) ...[
                    const SizedBox(height: 1),
                    Text(
                      subtitle!,
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.inkSoft,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const Icon(
              Icons.chevron_right_rounded,
              size: 20,
              color: AppColors.inkSoft,
            ),
          ],
        ),
      ),
    );
  }
}

/// School report center with server-backed attendance and invoice data.
void showReportsSheet(BuildContext context) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => ChangeNotifierProvider.value(
      value: context.read<AppState>(),
      child: const _ReportsSheet(),
    ),
  );
}

class _ReportsSheet extends StatefulWidget {
  const _ReportsSheet();

  @override
  State<_ReportsSheet> createState() => _ReportsSheetState();
}

class _ReportsSheetState extends State<_ReportsSheet> {
  late DateTimeRange _range;
  bool _loadingAttendance = false;
  bool _exportingFees = false;
  String? _error;
  Map<String, dynamic>? _report;

  @override
  void initState() {
    super.initState();
    final today = DateUtils.dateOnly(DateTime.now());
    _range = DateTimeRange(
      start: today.subtract(const Duration(days: 6)),
      end: today,
    );
  }

  String _date(DateTime value) =>
      '${value.year.toString().padLeft(4, '0')}-${value.month.toString().padLeft(2, '0')}-${value.day.toString().padLeft(2, '0')}';

  Future<void> _chooseRange() async {
    final selected = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2018),
      lastDate: DateTime.now(),
      initialDateRange: _range,
      helpText: 'Attendance report period (up to 366 days)',
    );
    if (selected != null && mounted) setState(() => _range = selected);
  }

  Future<void> _loadAttendance() async {
    final state = context.read<AppState>();
    if (state.api == null) return;
    setState(() {
      _loadingAttendance = true;
      _error = null;
    });
    try {
      final raw = await state.api!.get(
        '/hr/attendance/report?startDate=${_date(_range.start)}&endDate=${_date(_range.end)}',
      );
      final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
      final data = (root['data'] as Map?)?.cast<String, dynamic>() ?? {};
      if (mounted) setState(() => _report = data);
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loadingAttendance = false);
    }
  }

  String _csvCell(Object? value) {
    final text = value?.toString() ?? '';
    return '"${text.replaceAll('"', '""')}"';
  }

  Future<void> _copyAttendanceCsv() async {
    final rows = (_report?['rows'] as List?)?.whereType<Map>().toList() ?? [];
    if (rows.isEmpty) return;
    final lines = <List<Object?>>[
      [
        'Date',
        'Staff',
        'Email',
        'Status',
        'Worked minutes',
        'Late minutes',
        'Overtime minutes',
        'Leave type',
      ],
      ...rows.map((row) {
        final user = (row['user'] as Map?)?.cast<String, dynamic>() ?? {};
        return [
          row['date']?.toString().split('T').first,
          '${user['firstName'] ?? ''} ${user['lastName'] ?? ''}'.trim(),
          user['email'],
          row['status'],
          row['workedMinutes'],
          row['lateMinutes'],
          row['overtimeMinutes'],
          row['leaveType'],
        ];
      }),
    ];
    await Clipboard.setData(
      ClipboardData(
        text: lines.map((line) => line.map(_csvCell).join(',')).join('\r\n'),
      ),
    );
    if (mounted) showAppSnack(context, 'Attendance CSV copied to clipboard');
  }

  Future<void> _copyInvoiceCsv() async {
    setState(() => _exportingFees = true);
    try {
      final csv = await context.read<AppState>().exportInvoicesCsv();
      await Clipboard.setData(ClipboardData(text: csv));
      if (mounted) showAppSnack(context, 'Invoice CSV copied to clipboard');
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString(), error: true);
    } finally {
      if (mounted) setState(() => _exportingFees = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final totals = (_report?['totals'] as Map?)?.cast<String, dynamic>() ?? {};
    final summary =
        (_report?['summary'] as List?)?.whereType<Map>().toList() ?? [];

    return DraggableScrollableSheet(
      initialChildSize: 0.80,
      maxChildSize: 0.95,
      minChildSize: 0.5,
      builder: (_, sc) => Container(
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: Column(
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: 4),
                decoration: BoxDecoration(
                  color: AppColors.cardBorder,
                  borderRadius: BorderRadius.circular(99),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Row(
                children: [
                  const Icon(
                    Icons.bar_chart_rounded,
                    color: AppColors.primary,
                    size: 22,
                  ),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      'Analytics & Reports',
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                  ),
                  Text(
                    state.school?.name ?? 'School',
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.inkSoft,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: ListView(
                controller: sc,
                padding: const EdgeInsets.all(16),
                children: [
                  SectionCard(
                    title: 'Staff attendance',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        OutlinedButton.icon(
                          onPressed: _chooseRange,
                          icon: const Icon(Icons.date_range_rounded),
                          label: Text(
                            '${_date(_range.start)} to ${_date(_range.end)}',
                          ),
                        ),
                        const SizedBox(height: 8),
                        FilledButton.icon(
                          onPressed: _loadingAttendance
                              ? null
                              : _loadAttendance,
                          icon: _loadingAttendance
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(Icons.query_stats_rounded),
                          label: const Text('Run attendance report'),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 8),
                          Text(
                            _error!,
                            style: const TextStyle(color: AppColors.danger),
                          ),
                        ],
                        if (_report != null) ...[
                          const SizedBox(height: 10),
                          _ReportMetric('Staff included', totals['staff']),
                          _ReportMetric(
                            'Attended workdays',
                            totals['attendedDays'],
                          ),
                          _ReportMetric(
                            'Absent workdays',
                            totals['absentDays'],
                          ),
                          _ReportMetric('Late workdays', totals['lateDays']),
                          _ReportMetric('Leave workdays', totals['leaveDays']),
                          _ReportMetric(
                            'Missing clock-outs',
                            totals['missingClockOuts'],
                          ),
                          const SizedBox(height: 8),
                          OutlinedButton.icon(
                            onPressed: _copyAttendanceCsv,
                            icon: const Icon(Icons.copy_all_rounded),
                            label: const Text('Copy detailed CSV'),
                          ),
                          const SizedBox(height: 8),
                          ...summary.take(12).map((entry) {
                            final user =
                                (entry['user'] as Map?)
                                    ?.cast<String, dynamic>() ??
                                {};
                            final name =
                                '${user['firstName'] ?? ''} ${user['lastName'] ?? ''}'
                                    .trim();
                            return ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              title: Text(name.isEmpty ? 'Staff member' : name),
                              subtitle: Text(
                                '${entry['attendedDays'] ?? 0}/${entry['expectedDays'] ?? 0} days Â· ${entry['attendanceRate'] ?? 0}% attendance',
                              ),
                              trailing: Text('Late ${entry['lateDays'] ?? 0}'),
                            );
                          }),
                          if (summary.length > 12)
                            Text(
                              'Showing 12 of ${summary.length} staff. The CSV includes all rows.',
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.inkSoft,
                              ),
                            ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  SectionCard(
                    title: 'Fee invoices',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text(
                          'Export the schoolâ€™s invoice register from the server. Access is checked against your fee management permission.',
                          style: TextStyle(
                            fontSize: 13,
                            color: AppColors.inkSoft,
                          ),
                        ),
                        const SizedBox(height: 10),
                        OutlinedButton.icon(
                          onPressed: _exportingFees ? null : _copyInvoiceCsv,
                          icon: _exportingFees
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(Icons.copy_all_rounded),
                          label: const Text('Copy invoice CSV'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Implemented reports: staff attendance for a selected date range and invoice CSV export, subject to your account permissions. Student, transport, accounting, inventory, library, and learning reports are not implemented in this mobile Reports screen.',
                    style: TextStyle(fontSize: 12, color: AppColors.inkSoft),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ReportMetric extends StatelessWidget {
  const _ReportMetric(this.label, this.value);
  final String label;
  final Object? value;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      children: [
        Expanded(
          child: Text(label, style: const TextStyle(color: AppColors.inkSoft)),
        ),
        Text(
          value?.toString() ?? 'â€”',
          style: const TextStyle(
            fontWeight: FontWeight.w800,
            color: AppColors.ink,
          ),
        ),
      ],
    ),
  );
}
