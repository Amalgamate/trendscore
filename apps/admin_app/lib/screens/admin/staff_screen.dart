import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:url_launcher/url_launcher.dart';

import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Staff directory + leave approvals (two tabs) â€” live API data.
class StaffScreen extends StatefulWidget {
  const StaffScreen({super.key});

  @override
  State<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends State<StaffScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final state = context.read<AppState>();
      state.loadStaffDirectory();
      state.loadLeaveRequests();
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final pendingCount = state.leaveRequests
        .where((l) => l.status == LeaveStatus.pending)
        .length;

    return DefaultTabController(
      length: 2,
      child: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 18, 16, 4),
              child: Row(
                children: [
                  Expanded(
                    child: Row(
                      children: [
                        const Text(
                          'Staff & Tutors',
                          style: TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink,
                            letterSpacing: -0.4,
                          ),
                        ),
                        const SizedBox(width: 8),
                        PillBadge(
                          label: state.loadingStaff
                              ? 'Syncing...'
                              : '${state.staff.length} staff',
                          color: AppColors.violet,
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: (state.loadingStaff || state.loadingLeave)
                        ? null
                        : () {
                            context.read<AppState>().loadStaffDirectory();
                            context.read<AppState>().loadLeaveRequests();
                          },
                    icon: const Icon(Icons.refresh_rounded, size: 21),
                    tooltip: 'Refresh staff & leave',
                  ),
                  const SizedBox(width: 4),
                  IconButton.filledTonal(
                    onPressed: () => _showAddStaffSheet(context),
                    icon: const Icon(Icons.person_add_alt_1_rounded, size: 21),
                    tooltip: 'Onboard staff',
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              child: Container(
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.cardBorder),
                ),
                child: TabBar(
                  indicator: const BoxDecoration(
                    color: AppColors.primary,
                    borderRadius: BorderRadius.horizontal(
                      left: Radius.circular(11),
                      right: Radius.circular(11),
                    ),
                  ),
                  indicatorSize: TabBarIndicatorSize.tab,
                  labelColor: Colors.white,
                  unselectedLabelColor: AppColors.inkSoft,
                  labelStyle: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                  ),
                  dividerColor: Colors.transparent,
                  tabs: [
                    const Tab(text: 'Directory'),
                    Tab(
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Text('Leave requests'),
                          if (pendingCount > 0) ...[
                            const SizedBox(width: 6),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: AppColors.amber,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Text(
                                '$pendingCount',
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w800,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const Expanded(
              child: TabBarView(children: [_DirectoryTab(), _LeaveTab()]),
            ),
          ],
        ),
      ),
    );
  }
}

class _DirectoryTab extends StatefulWidget {
  const _DirectoryTab();

  @override
  State<_DirectoryTab> createState() => _DirectoryTabState();
}

class _DirectoryTabState extends State<_DirectoryTab> {
  final _search = TextEditingController();
  String _roleFilter = 'All';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final query = _search.text.toLowerCase().trim();

    final filtered = state.staff.where((s) {
      final matchesQuery =
          query.isEmpty ||
          s.name.toLowerCase().contains(query) ||
          s.title.toLowerCase().contains(query) ||
          s.department.toLowerCase().contains(query) ||
          s.phone.toLowerCase().contains(query);
      final matchesRole = switch (_roleFilter) {
        'Teachers' => s.title.toUpperCase().contains('TEACH'),
        'Admin' =>
          s.title.toUpperCase().contains('ADMIN') ||
              s.title.toUpperCase().contains('HEAD'),
        _ => true,
      };
      return matchesQuery && matchesRole;
    }).toList();

    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _showAddStaffSheet(context),
        icon: const Icon(Icons.person_add_alt_1_rounded),
        label: const Text('Add staff'),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
            child: TextField(
              controller: _search,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                hintText: 'Search staff name, role or phone...',
                prefixIcon: const Icon(Icons.search_rounded, size: 21),
                suffixIcon: _search.text.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.clear_rounded, size: 18),
                        onPressed: () {
                          _search.clear();
                          setState(() {});
                        },
                      )
                    : null,
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
            child: Row(
              children: ['All', 'Teachers', 'Admin'].map((r) {
                final selected = _roleFilter == r;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: GestureDetector(
                    onTap: () => setState(() => _roleFilter = r),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 200),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 7,
                      ),
                      decoration: BoxDecoration(
                        color: selected ? AppColors.primary : Colors.white,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(
                          color: selected
                              ? AppColors.primary
                              : AppColors.cardBorder,
                        ),
                      ),
                      child: Text(
                        r,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: selected ? Colors.white : AppColors.inkSoft,
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(child: _buildBody(context, state, filtered)),
        ],
      ),
    );
  }

  Widget _buildBody(
    BuildContext context,
    AppState state,
    List<StaffMember> staffList,
  ) {
    if (state.loadingStaff && state.staff.isEmpty) {
      return const SingleChildScrollView(
        physics: NeverScrollableScrollPhysics(),
        child: SkeletonList(count: 8),
      );
    }

    if (state.staffError != null && state.staff.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.1),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.cloud_off_rounded,
                  color: AppColors.danger,
                  size: 36,
                ),
              ),
              const SizedBox(height: 16),
              const Text(
                'Unable to load staff directory',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                state.staffError!,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
              ),
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: () => context.read<AppState>().loadStaffDirectory(),
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Try again'),
              ),
            ],
          ),
        ),
      );
    }

    if (staffList.isEmpty) {
      return RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () => context.read<AppState>().loadStaffDirectory(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(32),
          children: [
            const SizedBox(height: 40),
            Center(
              child: Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: AppColors.violet.withValues(alpha: 0.08),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.badge_outlined,
                  size: 44,
                  color: AppColors.violet,
                ),
              ),
            ),
            const SizedBox(height: 18),
            Center(
              child: Text(
                _search.text.isNotEmpty
                    ? 'No staff matching "${_search.text}"'
                    : 'No staff members onboarded yet',
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
            ),
            const SizedBox(height: 8),
            Center(
              child: Text(
                _search.text.isNotEmpty
                    ? 'Check spelling or clear the search query.'
                    : 'Onboard teachers and tutors to manage clock-ins, schedules and leave.',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
              ),
            ),
            const SizedBox(height: 20),
            Center(
              child: ElevatedButton.icon(
                onPressed: () => _showAddStaffSheet(context),
                icon: const Icon(Icons.person_add_alt_1_rounded, size: 18),
                label: const Text('Add staff member'),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () => context.read<AppState>().loadStaffDirectory(),
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 96),
        itemCount: staffList.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (context, i) {
          final s = staffList[i];
          final active =
              s.status == ShiftStatus.onDuty ||
              s.status == ShiftStatus.late ||
              s.status == ShiftStatus.onTime;

          return StaggerIn(
            delay: Duration(milliseconds: (25 * i).clamp(0, 300)),
            offset: const Offset(0.04, 0.04),
            child: SectionCard(
              padding: const EdgeInsets.all(14),
              onTap: () => _showStaffDetailSheet(context, s),
              child: Row(
                children: [
                  Hero(
                    tag: 'staff-${s.id}',
                    child: InitialsAvatar(
                      initials: s.initials,
                      colorSeed: s.id,
                      size: 44,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          s.name,
                          style: const TextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                          ),
                        ),
                        Text(
                          '${s.title} â€¢ ${s.department}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.inkSoft,
                          ),
                        ),
                        if (s.phone.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Row(
                            children: [
                              const Icon(
                                Icons.phone_outlined,
                                size: 13,
                                color: AppColors.inkSoft,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                s.phone,
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                  PillBadge(
                    label: active
                        ? 'On duty'
                        : (s.status == ShiftStatus.absent ? 'Absent' : 'Off'),
                    color: active
                        ? AppColors.success
                        : (s.status == ShiftStatus.absent
                              ? AppColors.danger
                              : AppColors.inkSoft),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

void _showStaffDetailSheet(BuildContext context, StaffMember s) {
  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => Padding(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 28),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          InitialsAvatar(initials: s.initials, colorSeed: s.id, size: 64),
          const SizedBox(height: 12),
          Text(
            s.name,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            '${s.title} â€¢ ${s.department}',
            style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
          ),
          const SizedBox(height: 12),
          PillBadge(
            label:
                s.status == ShiftStatus.onDuty || s.status == ShiftStatus.onTime
                ? 'On Duty Today'
                : s.status == ShiftStatus.late
                ? 'Late Arrival'
                : 'Off Duty',
            color:
                s.status == ShiftStatus.onDuty || s.status == ShiftStatus.onTime
                ? AppColors.success
                : s.status == ShiftStatus.late
                ? AppColors.amber
                : AppColors.inkSoft,
          ),
          const SizedBox(height: 20),
          const Divider(),
          const SizedBox(height: 12),
          if (s.phone.isNotEmpty)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(
                Icons.phone_rounded,
                color: AppColors.primary,
              ),
              title: Text(
                s.phone,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              subtitle: const Text('Phone contact'),
              trailing: IconButton.filledTonal(
                onPressed: () async {
                  final phone = s.phone.trim();
                  final uri = Uri(scheme: 'tel', path: phone);
                  if (phone.isNotEmpty && await canLaunchUrl(uri)) {
                    await launchUrl(uri);
                  } else if (ctx.mounted) {
                    showAppSnack(
                      ctx,
                      phone.isEmpty
                          ? 'No phone number is recorded for ${s.name}.'
                          : 'No phone app is available on this device.',
                      error: phone.isNotEmpty,
                    );
                  }
                },
                icon: const Icon(Icons.call_rounded, size: 18),
              ),
            ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.schedule_rounded, color: AppColors.teal),
            title: const Text('Staff Workload & Timetable'),
            subtitle: const Text('View classes assigned'),
            trailing: const Icon(Icons.chevron_right_rounded),
            onTap: () {
              Navigator.pop(ctx);
              _showStaffWorkloadSheet(context, s);
            },
          ),
        ],
      ),
    ),
  );
}

class _LeaveTab extends StatefulWidget {
  const _LeaveTab();

  @override
  State<_LeaveTab> createState() => _LeaveTabState();
}

class _LeaveTabState extends State<_LeaveTab> {
  final Set<String> _decidingIds = {};

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final pending = state.leaveRequests
        .where((l) => l.status == LeaveStatus.pending)
        .toList();
    final decided = state.leaveRequests
        .where((l) => l.status != LeaveStatus.pending)
        .toList();

    if (state.loadingLeave && state.leaveRequests.isEmpty) {
      return const Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(color: AppColors.primary),
            SizedBox(height: 14),
            Text(
              'Fetching leave requests...',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: AppColors.inkSoft,
              ),
            ),
          ],
        ),
      );
    }

    if (state.leaveError != null && state.leaveRequests.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.1),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.cloud_off_rounded,
                  color: AppColors.danger,
                  size: 36,
                ),
              ),
              const SizedBox(height: 16),
              const Text(
                'Unable to load leave requests',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                state.leaveError!,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
              ),
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: () => context.read<AppState>().loadLeaveRequests(),
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Try again'),
              ),
            ],
          ),
        ),
      );
    }

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () => context.read<AppState>().loadLeaveRequests(),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
        children: [
          if (pending.isEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 40, bottom: 20),
              child: Center(
                child: Column(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: AppColors.success.withValues(alpha: 0.08),
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(
                        Icons.beach_access_rounded,
                        size: 40,
                        color: AppColors.success,
                      ),
                    ),
                    const SizedBox(height: 14),
                    const Text(
                      'All caught up!',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      'No pending tutor leave requests at this time.',
                      style: TextStyle(fontSize: 13, color: AppColors.inkSoft),
                    ),
                  ],
                ),
              ),
            ),
          ...pending.asMap().entries.map((e) {
            final l = e.value;
            final isDeciding = _decidingIds.contains(l.id);

            return StaggerIn(
              delay: Duration(milliseconds: 40 * e.key),
              child: SectionCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        InitialsAvatar(
                          initials:
                              l.staffName
                                  .replaceAll('Tr. ', '')
                                  .trim()
                                  .isNotEmpty
                              ? l.staffName
                                    .replaceAll('Tr. ', '')
                                    .trim()
                                    .substring(0, 1)
                              : 'T',
                          size: 38,
                          colorSeed: l.id,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                l.staffName,
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.ink,
                                ),
                              ),
                              Text(
                                '${l.type} â€¢ ${l.dates}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                            ],
                          ),
                        ),
                        PillBadge(label: l.department, color: AppColors.violet),
                      ],
                    ),
                    if (l.reason.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text(
                        l.reason,
                        style: const TextStyle(
                          fontSize: 12.5,
                          color: AppColors.ink,
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed: isDeciding
                                ? null
                                : () => _decide(l.id, approve: false),
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size.fromHeight(40),
                              side: const BorderSide(color: AppColors.danger),
                              foregroundColor: AppColors.danger,
                            ),
                            child: const Text('Decline'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: FilledButton(
                            onPressed: isDeciding
                                ? null
                                : () => _decide(l.id, approve: true),
                            style: FilledButton.styleFrom(
                              minimumSize: const Size.fromHeight(40),
                              backgroundColor: AppColors.success,
                            ),
                            child: isDeciding
                                ? const SizedBox(
                                    height: 18,
                                    width: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : const Text('Approve'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          }),
          if (decided.isNotEmpty) ...[
            const SizedBox(height: 18),
            const Text(
              'Recently decided',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: AppColors.inkSoft,
              ),
            ),
            const SizedBox(height: 8),
            ...decided.map(
              (l) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: SectionCard(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${l.staffName} â€¢ ${l.type}',
                          style: const TextStyle(
                            fontSize: 13,
                            color: AppColors.ink,
                          ),
                        ),
                      ),
                      PillBadge(
                        label: l.status == LeaveStatus.approved
                            ? 'Approved'
                            : 'Declined',
                        color: l.status == LeaveStatus.approved
                            ? AppColors.success
                            : AppColors.danger,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Future<void> _decide(String leaveId, {required bool approve}) async {
    setState(() => _decidingIds.add(leaveId));
    try {
      await context.read<AppState>().decideLeave(leaveId, approve: approve);
      if (mounted) {
        showAppSnack(
          context,
          approve ? 'Leave request approved' : 'Leave request declined',
        );
      }
    } catch (e) {
      if (mounted) {
        showAppSnack(
          context,
          e.toString().replaceFirst('Exception: ', ''),
          error: true,
        );
      }
    } finally {
      if (mounted) {
        setState(() => _decidingIds.remove(leaveId));
      }
    }
  }
}

Future<void> _showAddStaffSheet(BuildContext context) {
  final firstName = TextEditingController();
  final lastName = TextEditingController();
  final email = TextEditingController();
  final phone = TextEditingController();
  var role = 'TEACHER';
  var saving = false;

  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        20,
        20,
        20 + MediaQuery.of(ctx).viewInsets.bottom,
      ),
      child: StatefulBuilder(
        builder: (ctx, setSheet) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Onboard staff member',
              style: TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w800,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 16),
            AppTextField(
              controller: firstName,
              label: 'First name',
              hint: 'Jane',
            ),
            const SizedBox(height: 14),
            AppTextField(controller: lastName, label: 'Last name', hint: 'Doe'),
            const SizedBox(height: 14),
            AppTextField(
              controller: email,
              label: 'Staff email',
              hint: 'jane@school.ac.ke',
              keyboard: TextInputType.emailAddress,
            ),
            const SizedBox(height: 14),
            AppTextField(
              controller: phone,
              label: 'Phone (optional)',
              hint: '+254 7..',
              keyboard: TextInputType.phone,
            ),
            const SizedBox(height: 14),
            const Text(
              'Role',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: ['TEACHER', 'HEAD_TEACHER', 'ADMIN', 'ACCOUNTANT']
                  .map(
                    (r) => ChoiceChip(
                      label: Text(r),
                      selected: role == r,
                      onSelected: saving
                          ? null
                          : (_) => setSheet(() => role = r),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 20),
            PrimaryButton(
              label: 'Add staff member',
              icon: Icons.check_rounded,
              busy: saving,
              onTap: saving
                  ? null
                  : () async {
                      if (firstName.text.trim().isEmpty ||
                          lastName.text.trim().isEmpty ||
                          email.text.trim().isEmpty) {
                        showAppSnack(
                          ctx,
                          'Enter first name, last name and email',
                          error: true,
                        );
                        return;
                      }
                      setSheet(() => saving = true);
                      try {
                        await context.read<AppState>().addStaff(
                          firstName: firstName.text.trim(),
                          lastName: lastName.text.trim(),
                          email: email.text.trim(),
                          role: role,
                          phone: phone.text.trim(),
                        );
                        if (ctx.mounted) Navigator.pop(ctx);
                        if (context.mounted) {
                          showAppSnack(context, 'Staff member onboarded');
                          context.read<AppState>().loadDashboard();
                        }
                      } catch (e) {
                        if (ctx.mounted) {
                          setSheet(() => saving = false);
                          showAppSnack(
                            ctx,
                            e.toString().replaceFirst('Exception: ', ''),
                            error: true,
                          );
                        }
                      }
                    },
            ),
          ],
        ),
      ),
    ),
  );
}

Future<void> _showStaffWorkloadSheet(BuildContext context, StaffMember member) {
  return showModalBottomSheet<void>(
    context: context,
    backgroundColor: Colors.transparent,
    isScrollControlled: true,
    builder: (ctx) => Container(
      height: MediaQuery.of(ctx).size.height * 0.65,
      padding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 4,
              margin: const EdgeInsets.only(bottom: 14),
              decoration: BoxDecoration(
                color: AppColors.cardBorder,
                borderRadius: BorderRadius.circular(99),
              ),
            ),
          ),
          Row(
            children: [
              InitialsAvatar(
                initials: member.initials,
                size: 44,
                colorSeed: member.name,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      member.name,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    Text(
                      '${member.title} · ${member.department}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.inkSoft,
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: const Icon(Icons.close_rounded, size: 20),
                onPressed: () => Navigator.pop(ctx),
              ),
            ],
          ),
          const SizedBox(height: 16),
          const Text(
            'TEACHING & SHIFT ALLOCATION',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: AppColors.inkSoft,
              letterSpacing: 0.8,
            ),
          ),
          const SizedBox(height: 10),
          Expanded(
            child: FutureBuilder<List<TimetableSlot>>(
              future: context.read<AppState>().loadStaffSchedule(member.id),
              builder: (context, snapshot) {
                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (snapshot.hasError) {
                  return Center(
                    child: Text('Could not load schedule: ${snapshot.error}'),
                  );
                }
                final slots = snapshot.data ?? const <TimetableSlot>[];
                if (slots.isEmpty) {
                  return const Center(
                    child: Text(
                      'No teaching periods are scheduled for this staff member.',
                    ),
                  );
                }
                return ListView.separated(
                  itemCount: slots.length,
                  separatorBuilder: (_, _) => const Divider(),
                  itemBuilder: (context, index) {
                    final slot = slots[index];
                    final place = [
                      slot.className,
                      slot.room,
                    ].where((part) => part.isNotEmpty).join(' · ');
                    return _buildWorkloadItem(
                      '${slot.day} · ${slot.start} - ${slot.end}',
                      slot.subject.isEmpty ? 'Subject not set' : slot.subject,
                      place.isEmpty ? 'Room not set' : place,
                      AppColors.primary,
                    );
                  },
                );
              },
            ),
          ),
        ],
      ),
    ),
  );
}

Widget _buildWorkloadItem(
  String time,
  String subject,
  String room,
  Color color,
) {
  return Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(
      children: [
        Container(
          width: 4,
          height: 38,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(4),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                subject,
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                room,
                style: const TextStyle(fontSize: 12, color: AppColors.inkSoft),
              ),
            ],
          ),
        ),
        PillBadge(label: time, color: color),
      ],
    ),
  );
}
