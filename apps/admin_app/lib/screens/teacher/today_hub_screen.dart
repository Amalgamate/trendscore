import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import '../../widgets/leave_modal.dart';
import 'attendance_picker_screen.dart';
// I will come back to that later.
// import 'assessment_screen.dart';
import '../admin/inbox_screen.dart';
import 'clock_in_screen.dart';

/// Tutor home: next class, today's schedule and live class statistics.
class TodayHubScreen extends StatefulWidget {
  const TodayHubScreen({super.key, this.onNavigate});

  final ValueChanged<int>? onNavigate;

  @override
  State<TodayHubScreen> createState() => _TodayHubScreenState();
}

class _TodayHubScreenState extends State<TodayHubScreen> {
  @override
  void initState() {
    super.initState();
    context.read<AppState>().loadMyClasses();
  }

  String get _greeting {
    final hour = DateTime.now().hour;
    if (hour < 12) return 'Good morning ☀️';
    if (hour < 17) return 'Good afternoon 🌤️';
    return 'Good evening 🌙';
  }

  int _minutes(String time) {
    final parts = time.split(':');
    return int.parse(parts[0]) * 60 + int.parse(parts[1]);
  }

  TimetableSlot? _nextSlot(List<TimetableSlot> slots) {
    final now = DateTime.now();
    final nowMinutes = now.hour * 60 + now.minute;
    for (final slot in slots) {
      if (_minutes(slot.end) >= nowMinutes) return slot;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final user = state.session;
    final todayName = const [
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ][DateTime.now().weekday - 1];
    final today =
        state.schedules.where((slot) => slot.day == todayName).toList()
          ..sort((a, b) => a.start.compareTo(b.start));
    final next = _nextSlot(today);
    final classes = state.classes;
    final learners = classes.fold<int>(
      0,
      (sum, item) => sum + item.learnerCount,
    );

    return SafeArea(
      bottom: false,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, 4, 16),
            child: Row(
              children: [
                InitialsAvatar(initials: user?.initials ?? '?', size: 48),
                const SizedBox(width: 13),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _greeting,
                        style: TextStyle(
                          color: AppColors.inkSoft,
                          fontSize: 13,
                        ),
                      ),
                      Text(
                        user?.name ?? 'Teacher',
                        style: const TextStyle(
                          color: AppColors.ink,
                          fontSize: 19,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.3,
                        ),
                      ),
                      const SizedBox(height: 4),
                      PillBadge(
                        label: user?.title ?? 'Tutor',
                        color: AppColors.primary,
                        icon: Icons.menu_book_rounded,
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const InboxScreen()),
                  ),
                  icon: const Icon(
                    Icons.notifications_none_rounded,
                    color: AppColors.primary,
                    size: 26,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          if (next != null)
            StaggerIn(
              delay: const Duration(milliseconds: 80),
              child: SectionCard(
                title: 'Up next',
                trailing: PillBadge(
                  label: '${next.start} – ${next.end}',
                  color: AppColors.primary,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${next.className} • ${next.subject}',
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${next.room} • ${today.length} periods today',
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: AppColors.inkSoft,
                      ),
                    ),
                    const SizedBox(height: 12),
                    PrimaryButton(
                      label: 'Start session — take register',
                      icon: Icons.fact_check_rounded,
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const AttendancePickerScreen(),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            )
          else
            StaggerIn(
              child: SectionCard(
                child: Row(
                  children: [
                    const Icon(
                      Icons.free_breakfast_rounded,
                      color: AppColors.teal,
                    ),
                    const SizedBox(width: 10),
                    const Expanded(
                      child: Text(
                        'No more periods today — enjoy your evening!',
                        style: TextStyle(fontSize: 13.5, color: AppColors.ink),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 16),
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 1.6,
            children: [
              StatCard(
                label: 'My classes',
                value: classes.length.toDouble(),
                icon: Icons.class_rounded,
                color: AppColors.primary,
                delay: const Duration(milliseconds: 100),
              ),
              StatCard(
                label: 'My learners',
                value: learners.toDouble(),
                icon: Icons.groups_rounded,
                color: AppColors.violet,
                delay: const Duration(milliseconds: 150),
              ),
              StatCard(
                label: 'On duty today',
                value: state.onDutyNow.toDouble(),
                icon: Icons.fact_check_rounded,
                color: AppColors.teal,
                delay: const Duration(milliseconds: 200),
              ),
              StatCard(
                label: 'Pending',
                value: state.pendingLeaveCount.toDouble(),
                icon: Icons.rule_rounded,
                color: AppColors.amber,
                delay: const Duration(milliseconds: 250),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              QuickActionTile(
                icon: state.isClockedIn
                    ? Icons.logout_rounded
                    : Icons.login_rounded,
                label: state.isClockedIn ? 'Clock out' : 'Clock in',
                color: state.isClockedIn ? AppColors.teal : AppColors.primary,
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const ClockInScreen()),
                ),
              ),
              // I will come back to that later.
              // QuickActionTile(
              //   icon: Icons.assessment_rounded,
              //   label: 'Assessments & scores',
              //   color: AppColors.violet,
              //   onTap: () => Navigator.of(context).push(
              //     MaterialPageRoute(builder: (_) => const AssessmentScreen()),
              //   ),
              // ),
              QuickActionTile(
                icon: Icons.tune_rounded,
                label: 'Operations',
                color: AppColors.amber,
                onTap: () => widget.onNavigate?.call(3),
              ),
            ],
          ),
          const SizedBox(height: 16),
          SectionCard(
            title: 'Today’s schedule',
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (today.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 8),
                    child: Text(
                      'No lessons scheduled for today.',
                      style: TextStyle(color: AppColors.inkSoft),
                    ),
                  )
                else
                  ...today.asMap().entries.map((entry) {
                    final slot = entry.value;
                    final now = DateTime.now();
                    final nowMinutes = now.hour * 60 + now.minute;
                    final started = _minutes(slot.start) <= nowMinutes;
                    final ended = _minutes(slot.end) < nowMinutes;
                    final status = ended
                        ? 'Completed'
                        : started
                        ? 'In progress'
                        : 'Upcoming';
                    final color = ended
                        ? AppColors.inkSoft
                        : started
                        ? AppColors.success
                        : AppColors.primary;
                    return StaggerIn(
                      delay: Duration(milliseconds: 50 * entry.key),
                      offset: const Offset(0.03, 0.03),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (entry.key > 0) const Divider(height: 14),
                          Row(
                            children: [
                              Container(
                                width: 52,
                                padding: const EdgeInsets.symmetric(
                                  vertical: 6,
                                ),
                                decoration: BoxDecoration(
                                  color: color.withValues(alpha: 0.1),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Text(
                                  slot.start,
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w800,
                                    color: color,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 11),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      slot.subject,
                                      style: const TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.ink,
                                      ),
                                    ),
                                    Text(
                                      '${slot.className} • ${slot.room}',
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        color: AppColors.inkSoft,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              PillBadge(label: status, color: color),
                            ],
                          ),
                        ],
                      ),
                    );
                  }),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: QuickActionTile(
                  icon: Icons.fact_check_rounded,
                  label: 'Register',
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const AttendancePickerScreen(),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: QuickActionTile(
                  icon: Icons.calendar_month_rounded,
                  label: 'Timetable',
                  color: AppColors.violet,
                  onTap: () => widget.onNavigate?.call(1),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: QuickActionTile(
                  icon: Icons.assignment_rounded,
                  label: 'Assignments',
                  color: AppColors.amber,
                  onTap: () => showAssignmentsSheet(context),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: QuickActionTile(
                  icon: Icons.beach_access_rounded,
                  label: 'Leave',
                  color: AppColors.teal,
                  onTap: () => showApplyLeaveSheet(context),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
        ],
      ),
    );
  }
}

/// Live assignments list sheet for the Teacher Hub.
void showAssignmentsSheet(BuildContext context) {
  final state = context.read<AppState>();
  state.loadAssignments();
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => ChangeNotifierProvider.value(
      value: state,
      child: const _AssignmentsSheet(),
    ),
  );
}

class _AssignmentsSheet extends StatelessWidget {
  const _AssignmentsSheet();

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final assignments = state.assignments;
    final loading = state.loadingAssignments;
    final error = state.assignmentsError;

    return DraggableScrollableSheet(
      initialChildSize: 0.75,
      maxChildSize: 0.95,
      minChildSize: 0.4,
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
                    Icons.assignment_rounded,
                    color: AppColors.amber,
                    size: 22,
                  ),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      'My Assignments',
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                  ),
                  if (loading)
                    const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: loading && assignments.isEmpty
                  ? const Center(child: CircularProgressIndicator())
                  : error != null && assignments.isEmpty
                  ? Center(
                      child: Text(
                        error,
                        style: const TextStyle(color: AppColors.danger),
                      ),
                    )
                  : assignments.isEmpty
                  ? const Center(
                      child: Text(
                        'No assignments found',
                        style: TextStyle(color: AppColors.inkSoft),
                      ),
                    )
                  : ListView.separated(
                      controller: sc,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 12,
                      ),
                      itemCount: assignments.length,
                      separatorBuilder: (_, index) =>
                          const SizedBox(height: 10),
                      itemBuilder: (_, i) {
                        final a = assignments[i];
                        final statusColor = a.status == 'GRADED'
                            ? AppColors.teal
                            : a.isOverdue
                            ? AppColors.danger
                            : AppColors.amber;
                        final pct = a.totalLearners > 0
                            ? a.submittedCount / a.totalLearners
                            : 0.0;
                        return Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: AppColors.scaffold,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: AppColors.cardBorder,
                              width: 0.8,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      a.title,
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.ink,
                                      ),
                                    ),
                                  ),
                                  PillBadge(
                                    label: a.isOverdue ? 'OVERDUE' : a.status,
                                    color: statusColor,
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${a.className}  ·  ${a.subject}  ·  Due ${a.dueDate.isNotEmpty ? a.dueDate.substring(0, 10) : '—'}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                              const SizedBox(height: 8),
                              ClipRRect(
                                borderRadius: BorderRadius.circular(4),
                                child: LinearProgressIndicator(
                                  value: pct.toDouble(),
                                  backgroundColor: AppColors.cardBorder,
                                  color: statusColor,
                                  minHeight: 5,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${a.submittedCount}/${a.totalLearners} submitted',
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
