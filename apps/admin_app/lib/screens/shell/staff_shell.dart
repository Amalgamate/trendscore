import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import '../../widgets/role_bottom_navigation.dart';
import '../../widgets/leave_modal.dart';
import '../admin/staff_notices_screen.dart';
import '../teacher/clock_in_screen.dart';
import '../teacher/profile_screen.dart';
import '../admin/inbox_screen.dart';

/// Tutor & Staff Shell: "My Workday"
/// Centered around hero GPS clock in/out, duty status, shift hours, and leave tracking.
class StaffShell extends StatefulWidget {
  const StaffShell({super.key});

  @override
  State<StaffShell> createState() => _StaffShellState();
}

class _StaffShellState extends State<StaffShell> {
  int _index = 0;

  void goTo(int index) => setState(() => _index = index);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Column(
        children: [
          const ImpersonationBanner(),
          Expanded(
            child: IndexedStack(
              index: _index,
              children: [
                _StaffWorkdayScreen(onNavigate: goTo),
                const ClockInScreen(),
                const StaffNoticesScreen(),
                const ProfileScreen(),
                const InboxScreen(),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: RoleBottomNavigationBar(
        selectedIndex: _index,
        onDestinationSelected: goTo,
        labels: const ['Workday', 'Clock In', 'Notices', 'Profile', 'Inbox'],
        icons: const [
          Icon(Icons.work_outline_rounded),
          Icon(Icons.fmd_good_outlined),
          Icon(Icons.campaign_outlined),
          Icon(Icons.person_outline_rounded),
          InboxMenuIcon(),
        ],
        selectedIcons: const [
          Icon(Icons.work_rounded),
          Icon(Icons.fmd_good_rounded),
          Icon(Icons.campaign_rounded),
          Icon(Icons.person_rounded),
          Icon(Icons.inbox_rounded),
        ],
        colors: const [
          AppColors.teal,
          AppColors.primarySoft,
          AppColors.amber,
          AppColors.violet,
          AppColors.teal,
        ],
      ),
    );
  }
}

class _StaffWorkdayScreen extends StatefulWidget {
  const _StaffWorkdayScreen({required this.onNavigate});

  final ValueChanged<int> onNavigate;

  @override
  State<_StaffWorkdayScreen> createState() => _StaffWorkdayScreenState();
}

class _StaffWorkdayScreenState extends State<_StaffWorkdayScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadTodayClock();
      context.read<AppState>().loadLeaveRequests();
    });
  }

  String _formatDuration(Duration d) {
    final hours = d.inHours;
    final minutes = d.inMinutes.remainder(60);
    if (hours > 0) return '${hours}h ${minutes}m on duty';
    return '${minutes}m on duty';
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final user = state.session;
    final clockedIn = state.isClockedIn;

    return Scaffold(
      appBar: AppBar(
        title: const Text('My Workday'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () {
              state.loadTodayClock();
              state.loadLeaveRequests();
            },
          ),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          await Future.wait([
            state.loadTodayClock(),
            state.loadLeaveRequests(),
          ]);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // ─── Staff Header Profile ───
            StaggerIn(
              child: SectionCard(
                padding: EdgeInsets.zero,
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Row(
                    children: [
                      InitialsAvatar(
                        initials: user?.initials ?? 'S',
                        size: 48,
                        colorSeed: user?.email,
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              user?.name ?? 'Staff Member',
                              style: const TextStyle(
                                color: AppColors.ink,
                                fontSize: 18,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              user?.title ?? 'Support Staff',
                              style: const TextStyle(
                                color: AppColors.inkSoft,
                                fontSize: 13,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: clockedIn
                              ? AppColors.teal
                              : AppColors.cardBorder,
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              clockedIn
                                  ? Icons.check_circle_rounded
                                  : Icons.circle_outlined,
                              size: 12,
                              color: clockedIn
                                  ? Colors.white
                                  : AppColors.inkSoft,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              clockedIn ? 'On Duty' : 'Off Duty',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: clockedIn ? Colors.white : AppColors.ink,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),

            // ─── Hero Clock-In Card ───
            SectionCard(
              title: 'Work Shift & Attendance',
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: clockedIn ? AppColors.successSoft : AppColors.scaffold,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: clockedIn
                        ? AppColors.success.withValues(alpha: 0.3)
                        : AppColors.cardBorder,
                  ),
                ),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: clockedIn
                                ? AppColors.success
                                : AppColors.primary,
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            clockedIn
                                ? Icons.access_time_filled_rounded
                                : Icons.fmd_good_rounded,
                            color: Colors.white,
                            size: 24,
                          ),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                clockedIn
                                    ? 'Currently Clocked In'
                                    : 'You are off duty',
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.ink,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                clockedIn
                                    ? _formatDuration(state.onDutyFor)
                                    : 'Verify GPS geofence to record presence',
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    PrimaryButton(
                      label: clockedIn
                          ? 'Clock Out for Today'
                          : 'Clock In with GPS',
                      color: clockedIn ? AppColors.danger : AppColors.primary,
                      icon: clockedIn
                          ? Icons.logout_rounded
                          : Icons.location_on_rounded,
                      onTap: () => widget.onNavigate(1),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // ─── Quick Duties & Notices ───
            SectionCard(
              title: 'Daily Notices & Operations',
              trailing: TextButton(
                onPressed: () => widget.onNavigate(2),
                child: const Text('All notices'),
              ),
              child: Column(
                children: [
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.violet.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(
                        Icons.campaign_rounded,
                        color: AppColors.violet,
                        size: 20,
                      ),
                    ),
                    title: const Text(
                      'Staff Briefing & Broadcasts',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: const Text(
                      'Check institutional announcements',
                      style: TextStyle(fontSize: 12),
                    ),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () => widget.onNavigate(2),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.amber.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(
                        Icons.pending_actions_rounded,
                        color: AppColors.amber,
                        size: 20,
                      ),
                    ),
                    title: const Text(
                      'Leave & Absences',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: Text(
                      '${state.leaveRequests.length} recorded leave requests',
                      style: const TextStyle(fontSize: 12),
                    ),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () => showApplyLeaveSheet(context),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 80),
          ],
        ),
      ),
    );
  }
}
