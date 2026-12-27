import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import 'broadcast_screen.dart';
import 'fees_screen.dart';
import 'inbox_screen.dart';

/// Admin home: executive snapshot, live staff strip, quick actions, alerts.
class CommandCenterScreen extends StatefulWidget {
  const CommandCenterScreen({super.key, required this.onNavigate});

  final ValueChanged<int> onNavigate;

  @override
  State<CommandCenterScreen> createState() => _CommandCenterScreenState();
}

class _CommandCenterScreenState extends State<CommandCenterScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadDashboard();
      context.read<AppState>().loadLearners();
      context.read<AppState>().loadStaffDirectory();
      context.read<AppState>().loadLiveFeed();
      context.read<AppState>().loadLeaveRequests();
      context.read<AppState>().loadFees();
    });
  }

  String get _today {
    final now = DateTime.now();
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return '${days[now.weekday - 1]}, ${now.day} ${months[now.month - 1]} ${now.year}';
  }

  String get _greeting {
    final h = DateTime.now().hour;
    if (h < 12) return 'Good morning ☀️';
    if (h < 17) return 'Good afternoon 🌤️';
    return 'Good evening 🌙';
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final user = state.session!;

    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          await Future.wait([
            context.read<AppState>().loadDashboard(),
            context.read<AppState>().loadLearners(),
            context.read<AppState>().loadStaffDirectory(),
            context.read<AppState>().loadLiveFeed(),
            context.read<AppState>().loadLeaveRequests(),
            context.read<AppState>().loadFees(),
          ]);
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 4, 4, 8),
              child: Row(
                children: [
                  InitialsAvatar(
                    initials: user.initials,
                    size: 48,
                    colorSeed: user.email,
                  ),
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
                          user.name,
                          style: const TextStyle(
                            color: AppColors.ink,
                            fontSize: 19,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.3,
                          ),
                        ),
                        const SizedBox(height: 4),
                        PillBadge(
                          label: user.title,
                          color: AppColors.primary,
                          icon: Icons.verified_user_rounded,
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
            Padding(
              padding: const EdgeInsets.fromLTRB(0, 10, 0, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _today,
                    style: const TextStyle(
                      fontSize: 12.5,
                      color: AppColors.inkSoft,
                    ),
                  ),
                  const SizedBox(height: 14),

                  // ── Live staff strip ──────────────────────────────────────────
                  StaggerIn(
                    delay: const Duration(milliseconds: 60),
                    child: SectionCard(
                      onTap: () => widget.onNavigate(1),
                      padding: const EdgeInsets.all(14),
                      child: Row(
                        children: [
                          const LivePulseDot(),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${state.onDutyNow} of ${state.totalStaff} staff on duty',
                                  style: const TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.ink,
                                  ),
                                ),
                                const Text(
                                  'Live clock-in radar • tap to open',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.inkSoft,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const Icon(
                            Icons.chevron_right_rounded,
                            color: AppColors.inkSoft,
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),

                  // ── Stats grid ────────────────────────────────────────────────
                  GridView.count(
                    crossAxisCount: 2,
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    mainAxisSpacing: 12,
                    crossAxisSpacing: 12,
                    childAspectRatio: 1.55,
                    children: [
                      StatCard(
                        label: 'Scholars enrolled',
                        value: state.totalLearners.toDouble(),
                        icon: Icons.groups_rounded,
                        color: AppColors.primary,
                        trend: state.adminMetrics['stats.studentTrend'] != null
                            ? (state.adminMetrics['stats.studentTrend']! >= 0
                                  ? '+${state.adminMetrics['stats.studentTrend']!.toStringAsFixed(0)}%'
                                  : '${state.adminMetrics['stats.studentTrend']!.toStringAsFixed(0)}%')
                            : null,
                        onTap: () => widget.onNavigate(3),
                        delay: const Duration(milliseconds: 90),
                      ),
                      StatCard(
                        label: 'Tutors & staff',
                        value: state.totalStaff.toDouble(),
                        trend: state.adminMetrics['stats.teacherTrend'] != null
                            ? (state.adminMetrics['stats.teacherTrend']! >= 0
                                  ? '+${state.adminMetrics['stats.teacherTrend']!.toStringAsFixed(0)}%'
                                  : '${state.adminMetrics['stats.teacherTrend']!.toStringAsFixed(0)}%')
                            : null,
                        icon: Icons.badge_rounded,
                        color: AppColors.violet,
                        onTap: () => widget.onNavigate(2),
                        delay: const Duration(milliseconds: 140),
                      ),
                      StatCard(
                        label: 'Attendance today',
                        value:
                            state.adminMetrics['stats.avgAttendance'] ??
                            state.adminMetrics['avgAttendance'] ??
                            93.5,
                        suffix: '%',
                        decimals: 1,
                        icon: Icons.fact_check_rounded,
                        color: AppColors.teal,
                        delay: const Duration(milliseconds: 190),
                      ),
                      StatCard(
                        label: 'Fees collected',
                        value: state.collectionRate * 100,
                        suffix: '%',
                        icon: Icons.account_balance_wallet_rounded,
                        color: AppColors.amber,
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(builder: (_) => const FeesScreen()),
                        ),
                        delay: const Duration(milliseconds: 240),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  // ── Fee collection ────────────────────────────────────────────
                  StaggerIn(
                    delay: const Duration(milliseconds: 280),
                    child: SectionCard(
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(builder: (_) => const FeesScreen()),
                      ),
                      title: 'Fee collection',
                      trailing: const PillBadge(
                        label: 'Live',
                        color: AppColors.teal,
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              AnimatedCount(
                                value: state.feesCollected,
                                style: const TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.ink,
                                ),
                              ),
                              const SizedBox(width: 6),
                              Padding(
                                padding: const EdgeInsets.only(bottom: 2),
                                child: Text(
                                  'of ${formatKes(state.feesBilled)} billed',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: AppColors.inkSoft,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 12),
                          TweenAnimationBuilder<double>(
                            tween: Tween(begin: 0, end: state.collectionRate),
                            duration: const Duration(milliseconds: 1100),
                            curve: Curves.easeOutCubic,
                            builder: (context, v, _) => ClipRRect(
                              borderRadius: BorderRadius.circular(99),
                              child: LinearProgressIndicator(
                                value: v,
                                minHeight: 8,
                                backgroundColor: AppColors.amberSoft,
                                valueColor: const AlwaysStoppedAnimation(
                                  AppColors.amber,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            '${(state.collectionRate * 100).toStringAsFixed(1)}% collected • ${formatKes(state.feesOutstanding)} outstanding',
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.inkSoft,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),

                  // ── Quick actions ─────────────────────────────────────────────
                  const Text(
                    'Quick actions',
                    style: TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 10),
                  GridView.count(
                    crossAxisCount: 4,
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    mainAxisSpacing: 10,
                    crossAxisSpacing: 10,
                    childAspectRatio: 0.78,
                    children: [
                      QuickActionTile(
                        icon: Icons.person_add_alt_1_rounded,
                        label: 'Onboard',
                        onTap: () => widget.onNavigate(2),
                      ),
                      QuickActionTile(
                        icon: Icons.campaign_rounded,
                        label: 'Broadcast',
                        color: AppColors.amber,
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => const BroadcastScreen(),
                          ),
                        ),
                      ),
                      QuickActionTile(
                        icon: Icons.payments_rounded,
                        label: 'Payment',
                        color: AppColors.teal,
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(builder: (_) => const FeesScreen()),
                        ),
                      ),
                      QuickActionTile(
                        icon: Icons.school_rounded,
                        label: 'Scholars',
                        color: AppColors.violet,
                        onTap: () => widget.onNavigate(3),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  // ── Needs attention ───────────────────────────────────────────
                  StaggerIn(
                    delay: const Duration(milliseconds: 340),
                    child: SectionCard(
                      title: 'Needs your attention',
                      child: state.loadingLeave && state.leaveRequests.isEmpty
                          ? const _SkeletonAlerts()
                          : Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                _AlertTile(
                                  icon: Icons.beach_access_rounded,
                                  color: AppColors.violet,
                                  title: state.pendingLeaveCount == 0
                                      ? 'No pending leave requests'
                                      : '${state.pendingLeaveCount} leave request${state.pendingLeaveCount == 1 ? "" : "s"} pending',
                                  subtitle: state.pendingLeaveCount == 0
                                      ? 'All leave requests have been reviewed'
                                      : 'Review and approve or decline',
                                  onTap: () => widget.onNavigate(2),
                                ),
                                const Divider(height: 22),
                                _AlertTile(
                                  icon: Icons.rule_rounded,
                                  color: AppColors.amber,
                                  title: state.gradebookOverdue == 0
                                      ? 'All gradebook submissions up to date'
                                      : '${state.gradebookOverdue} gradebook submission${state.gradebookOverdue == 1 ? "" : "s"} overdue',
                                  subtitle: state.gradebookOverdue == 0
                                      ? 'No overdue mark submissions'
                                      : 'Tap to view which teachers are overdue',
                                  onTap: () =>
                                      _showGradebookOverdueSheet(context),
                                ),
                                const Divider(height: 22),
                                _AlertTile(
                                  icon: Icons.warning_amber_rounded,
                                  color: AppColors.danger,
                                  title: state.attendanceDefaulters == 0
                                      ? 'All learners above 80% attendance'
                                      : '${state.attendanceDefaulters} learner${state.attendanceDefaulters == 1 ? "" : "s"} below 80% attendance',
                                  subtitle: state.attendanceDefaulters == 0
                                      ? 'Attendance rates are healthy across the school'
                                      : 'Guardian alerts can be sent in one tap',
                                  onTap: () =>
                                      _showAttendanceDefaultersSheet(context),
                                ),
                              ],
                            ),
                    ),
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

/// Shimmer placeholder shown while leave data is loading.
class _SkeletonAlerts extends StatelessWidget {
  const _SkeletonAlerts();

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: List.generate(
        3,
        (i) => Padding(
          padding: EdgeInsets.only(top: i == 0 ? 0 : 12),
          child: Row(
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: AppColors.cardBorder,
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      height: 12,
                      width: 160,
                      decoration: BoxDecoration(
                        color: AppColors.cardBorder,
                        borderRadius: BorderRadius.circular(6),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Container(
                      height: 10,
                      width: 110,
                      decoration: BoxDecoration(
                        color: AppColors.cardBorder.withValues(alpha: 0.6),
                        borderRadius: BorderRadius.circular(6),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ).toList(),
    );
  }
}

class _AlertTile extends StatelessWidget {
  const _AlertTile({
    required this.icon,
    required this.color,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final IconData icon;
  final Color color;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(icon, size: 18, color: color),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.inkSoft,
                    ),
                  ),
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

void _showAttendanceDefaultersSheet(BuildContext context) {
  final state = context.read<AppState>();
  final defaulters = state.learners
      .where((l) => l.attendanceRate < 80.0)
      .toList();

  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (ctx) => Container(
      height: MediaQuery.of(ctx).size.height * 0.75,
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
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.warning_amber_rounded,
                  color: AppColors.danger,
                  size: 22,
                ),
              ),
              const SizedBox(width: 12),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Attendance Defaulters',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    Text(
                      'Scholars below 80% mandatory attendance threshold',
                      style: TextStyle(fontSize: 12, color: AppColors.inkSoft),
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: const Icon(Icons.close_rounded, size: 20),
                onPressed: () => Navigator.of(ctx).pop(),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Expanded(
            child: defaulters.isEmpty
                ? const Center(
                    child: Text(
                      'All learners are maintaining healthy attendance (80%+)',
                      style: TextStyle(
                        fontSize: 14,
                        color: AppColors.inkSoft,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  )
                : ListView.separated(
                    itemCount: defaulters.length,
                    separatorBuilder: (context, index) =>
                        const Divider(height: 1),
                    itemBuilder: (_, i) {
                      final l = defaulters[i];
                      return ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: InitialsAvatar(
                          initials: l.initials,
                          size: 38,
                          colorSeed: l.name,
                        ),
                        title: Text(
                          l.name,
                          style: const TextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                          ),
                        ),
                        subtitle: Text(
                          '${l.className} · Adm: ${l.admissionNo}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.inkSoft,
                          ),
                        ),
                        trailing: PillBadge(
                          label: '${l.attendanceRate.toStringAsFixed(0)}%',
                          color: AppColors.danger,
                        ),
                      );
                    },
                  ),
          ),
          const SizedBox(height: 14),
          PrimaryButton(
            label: 'Broadcast SMS Notice to Guardians',
            icon: Icons.campaign_rounded,
            onTap: () {
              Navigator.of(ctx).pop();
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const BroadcastScreen()),
              );
            },
          ),
        ],
      ),
    ),
  );
}

void _showGradebookOverdueSheet(BuildContext context) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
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
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.amber.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.rule_rounded,
                  color: AppColors.amber,
                  size: 22,
                ),
              ),
              const SizedBox(width: 12),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Gradebook Radar',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    Text(
                      'End-of-term assessment & marks submission tracker',
                      style: TextStyle(fontSize: 12, color: AppColors.inkSoft),
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: const Icon(Icons.close_rounded, size: 20),
                onPressed: () => Navigator.of(ctx).pop(),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: ListView(
              children: [
                _StatusRow(
                  label: 'Grade 7 CBC Assessment',
                  due: 'Term 1 Final Marks',
                  status: 'Pending 3 Tutors',
                  color: AppColors.amber,
                ),
                const Divider(),
                _StatusRow(
                  label: 'Grade 8 Science & Mathematics',
                  due: 'Continuous Assessment',
                  status: 'Pending 1 Tutor',
                  color: AppColors.amber,
                ),
                const Divider(),
                _StatusRow(
                  label: 'Primary Classes (Grade 1 - 6)',
                  due: 'Formative Assessment',
                  status: 'Completed (100%)',
                  color: AppColors.success,
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          PrimaryButton(
            label: 'Send Submission Reminder to Tutors',
            icon: Icons.send_rounded,
            onTap: () {
              Navigator.of(ctx).pop();
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const BroadcastScreen()),
              );
            },
          ),
        ],
      ),
    ),
  );
}

class _StatusRow extends StatelessWidget {
  const _StatusRow({
    required this.label,
    required this.due,
    required this.status,
    required this.color,
  });

  final String label;
  final String due;
  final String status;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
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
                const SizedBox(height: 2),
                Text(
                  due,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.inkSoft,
                  ),
                ),
              ],
            ),
          ),
          PillBadge(label: status, color: color),
        ],
      ),
    );
  }
}
