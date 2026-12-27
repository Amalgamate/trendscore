import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/repositories/parent_repository.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Parent home screen — the overview tab.
///
/// Mirrors the PWA `ParentPortalHome.jsx`:
/// - Greeting banner with parent name
/// - FamilyOverviewCard: aggregated fee balance, attendance, performance
/// - ChildrenSummaryStrip: horizontal scrollable list of children
/// - QuickActions: grid of shortcut tiles
class ParentHomeScreen extends StatefulWidget {
  const ParentHomeScreen({super.key});

  @override
  State<ParentHomeScreen> createState() => _ParentHomeScreenState();
}

class _ParentHomeScreenState extends State<ParentHomeScreen> {
  ParentRepository? _repo;
  ParentMetrics? _metrics;
  bool _loading = false;
  String? _error;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final api = context.read<AppState>().api;
    if (api != null && _repo == null) {
      _repo = ParentRepository(api);
      _loadMetrics();
    }
  }

  Future<void> _loadMetrics() async {
    if (_repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final metrics = await _repo!.getParentMetrics();
      if (mounted) setState(() => _metrics = metrics);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (e) {
      if (mounted) setState(() => _error = 'Unable to load data. Pull to retry.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String get _greeting {
    final h = DateTime.now().hour;
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  String get _todayLabel {
    final now = DateTime.now();
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    return '${days[now.weekday - 1]}, ${now.day} ${months[now.month - 1]}';
  }

  String _formatKes(double v) {
    if (v <= 0) return 'KES 0';
    return 'KES ${v.round().toString().replaceAll(RegExp(r'(\d)(?=(\d{3})+$)'), r'$1,')}';
  }

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AppState>().session;
    final metrics = _metrics;

    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: _loadMetrics,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
          children: [
            // ── Greeting header ─────────────────────────────────────────────
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 4, 4, 8),
                child: Row(
                  children: [
                    InitialsAvatar(
                      initials: user?.initials ?? '?',
                      size: 48,
                      colorSeed: user?.email,
                    ),
                    const SizedBox(width: 13),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _greeting,
                            style: const TextStyle(
                              color: AppColors.inkSoft,
                              fontSize: 13,
                            ),
                          ),
                          Text(
                            user?.name ?? 'Parent',
                            style: const TextStyle(
                              color: AppColors.ink,
                              fontSize: 19,
                              fontWeight: FontWeight.w800,
                              letterSpacing: -0.3,
                            ),
                          ),
                          const SizedBox(height: 4),
                          PillBadge(
                            label: 'Parent / Guardian',
                            color: AppColors.violet,
                            icon: Icons.family_restroom_rounded,
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      onPressed: () {},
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
              padding: const EdgeInsets.fromLTRB(4, 0, 4, 14),
              child: Text(
                _todayLabel,
                style: const TextStyle(
                  fontSize: 12.5,
                  color: AppColors.inkSoft,
                ),
              ),
            ),

            if (_loading && metrics == null)
              const _LoadingState()
            else if (metrics != null) ...[
              // ── Family overview card ──────────────────────────────────────
              StaggerIn(
                delay: const Duration(milliseconds: 60),
                child: _FamilyOverviewCard(
                  metrics: metrics,
                  formatKes: _formatKes,
                ),
              ),
              const SizedBox(height: 16),

              // ── Children summary strip ────────────────────────────────────
              StaggerIn(
                delay: const Duration(milliseconds: 120),
                child: _ChildrenSummaryStrip(
                  children: metrics.children,
                  formatKes: _formatKes,
                ),
              ),
              const SizedBox(height: 16),

              // ── Quick actions ─────────────────────────────────────────────
              StaggerIn(
                delay: const Duration(milliseconds: 180),
                child: _QuickActionsGrid(),
              ),
              const SizedBox(height: 16),

              // ── Unread messages teaser ────────────────────────────────────
              if (metrics.unreadMessages > 0)
                StaggerIn(
                  delay: const Duration(milliseconds: 240),
                  child: _UnreadMessagesCard(
                    count: metrics.unreadMessages,
                  ),
                ),
            ] else if (_error != null)
              _ErrorState(message: _error!, onRetry: _loadMetrics),
          ],
        ),
      ),
    );
  }
}

// ── Family Overview Card ─────────────────────────────────────────────────────

class _FamilyOverviewCard extends StatelessWidget {
  final ParentMetrics metrics;
  final String Function(double) formatKes;

  const _FamilyOverviewCard({
    required this.metrics,
    required this.formatKes,
  });

  String _formatCurrency(double v) {
    if (v <= 0) return 'KES 0';
    final rounded = v.round().toString();
    final withCommas = rounded.replaceAllMapped(
      RegExp(r'(\d)(?=(\d{3})+$)'),
      (m) => '${m[1]},',
    );
    return 'KES $withCommas';
  }

  @override
  Widget build(BuildContext context) {
    return SectionCard(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.violetSoft,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.family_restroom_rounded,
                  color: AppColors.violet,
                  size: 20,
                ),
              ),
              const SizedBox(width: 10),
              const Text(
                'Family Overview',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),

          // Fee balance — the most important number for parents
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Total Fee Balance',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: AppColors.inkSoft,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      _formatCurrency(metrics.totalFeeBalance),
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w800,
                        color: metrics.totalFeeBalance > 0
                            ? AppColors.danger
                            : AppColors.success,
                        letterSpacing: -0.5,
                      ),
                    ),
                  ],
                ),
              ),
              if (metrics.totalFeeTotal > 0)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 6,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.successSoft,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    '${(metrics.totalFeePaid / metrics.totalFeeTotal * 100).round()}% paid',
                    style: const TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.success,
                    ),
                  ),
                ),
            ],
          ),

          // Progress bar for fee payment
          if (metrics.totalFeeTotal > 0) ...[
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: (metrics.totalFeePaid / metrics.totalFeeTotal).clamp(0, 1),
                minHeight: 6,
                backgroundColor: AppColors.cardBorder,
                valueColor: AlwaysStoppedAnimation(
                  metrics.totalFeeBalance > 0
                      ? AppColors.amber
                      : AppColors.success,
                ),
              ),
            ),
          ],

          const SizedBox(height: 16),
          const Divider(height: 1),

          // Attendance + performance row
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: _MetricChip(
                  icon: Icons.check_circle_outline_rounded,
                  iconColor: AppColors.teal,
                  label: 'Avg Attendance',
                  value: '${metrics.familyAttendanceRate.round()}%',
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _MetricChip(
                  icon: Icons.assessment_outlined,
                  iconColor: AppColors.primary,
                  label: 'Avg Performance',
                  value: metrics.familyAverageScore > 0
                      ? metrics.familyAverageScore.toStringAsFixed(1)
                      : '—',
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MetricChip extends StatelessWidget {
  final IconData icon;
  final Color iconColor;
  final String label;
  final String value;

  const _MetricChip({
    required this.icon,
    required this.iconColor,
    required this.label,
    required this.value,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon, color: iconColor, size: 18),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: const TextStyle(
                  fontSize: 11,
                  color: AppColors.inkSoft,
                ),
              ),
              Text(
                value,
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

// ── Children Summary Strip ───────────────────────────────────────────────────

class _ChildrenSummaryStrip extends StatelessWidget {
  final List<Child> children;
  final String Function(double) formatKes;

  const _ChildrenSummaryStrip({
    required this.children,
    required this.formatKes,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 0, 4, 10),
          child: Row(
            children: [
              const Text(
                'My Children',
                style: TextStyle(
                  fontSize: 15.5,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
              const Spacer(),
              Text(
                '${children.length} ${children.length == 1 ? "child" : "children"}',
                style: const TextStyle(
                  fontSize: 12.5,
                  color: AppColors.inkSoft,
                ),
              ),
            ],
          ),
        ),
        SizedBox(
          height: 130,
          child: children.isEmpty
              ? _emptyChildren()
              : ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  itemCount: children.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 10),
                  itemBuilder: (context, index) {
                    final child = children[index];
                    return _ChildCard(child: child, formatKes: formatKes);
                  },
                ),
        ),
      ],
    );
  }

  Widget _emptyChildren() {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.cardBorder),
      ),
      alignment: Alignment.center,
      child: const Text(
        'No children linked yet',
        style: TextStyle(color: AppColors.inkSoft, fontSize: 13),
      ),
    );
  }
}

class _ChildCard extends StatelessWidget {
  final Child child;
  final String Function(double) formatKes;

  const _ChildCard({required this.child, required this.formatKes});

  @override
  Widget build(BuildContext context) {
    final balanceColor =
        child.feeBalance > 0 ? AppColors.danger : AppColors.success;
    return Container(
      width: 150,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              InitialsAvatar(
                initials: child.initials,
                size: 36,
                colorSeed: child.id,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  child.name,
                  style: const TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            child.className.isEmpty ? '—' : child.className,
            style: const TextStyle(
              fontSize: 11.5,
              color: AppColors.inkSoft,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Icon(
                Icons.check_circle_outline_rounded,
                size: 14,
                color: AppColors.teal.withValues(alpha: 0.7),
              ),
              const SizedBox(width: 4),
              Text(
                '${child.attendanceRate.round()}%',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppColors.teal,
                ),
              ),
              const Spacer(),
              Icon(
                Icons.assessment_outlined,
                size: 14,
                color: AppColors.primary.withValues(alpha: 0.7),
              ),
              const SizedBox(width: 3),
              Text(
                child.averageScore > 0
                    ? child.averageScore.toStringAsFixed(0)
                    : '—',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppColors.primary,
                ),
              ),
            ],
          ),
          const Spacer(),
          Row(
            children: [
              Icon(
                Icons.payments_outlined,
                size: 14,
                color: balanceColor.withValues(alpha: 0.7),
              ),
              const SizedBox(width: 4),
              Expanded(
                child: Text(
                  formatKes(child.feeBalance),
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: balanceColor,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

// ── Quick Actions Grid ───────────────────────────────────────────────────────

class _QuickActionsGrid extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final actions = ParentQuickAction.values;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(4, 0, 4, 10),
          child: Text(
            'Quick Actions',
            style: TextStyle(
              fontSize: 15.5,
              fontWeight: FontWeight.w700,
              color: AppColors.ink,
            ),
          ),
        ),
        GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 4,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 0.92,
          ),
          itemCount: actions.length,
          itemBuilder: (context, index) {
            final action = actions[index];
            return _QuickActionTile(action: action);
          },
        ),
      ],
    );
  }
}

class _QuickActionTile extends StatelessWidget {
  final ParentQuickAction action;

  const _QuickActionTile({required this.action});

  @override
  Widget build(BuildContext context) {
    final color = _colorFor(action);
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: () => _handleTap(context),
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppColors.cardBorder),
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: color.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(action.icon, color: color, size: 22),
              ),
              const SizedBox(height: 6),
              Text(
                action.label,
                style: const TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                ),
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Color _colorFor(ParentQuickAction a) => switch (a) {
    ParentQuickAction.payFees => AppColors.amber,
    ParentQuickAction.viewResults => AppColors.primary,
    ParentQuickAction.checkAttendance => AppColors.teal,
    ParentQuickAction.messageSchool => AppColors.violet,
    ParentQuickAction.homework => AppColors.primarySoft,
    ParentQuickAction.transport => AppColors.teal,
    ParentQuickAction.documents => AppColors.inkSoft,
    ParentQuickAction.support => AppColors.danger,
  };

  void _handleTap(BuildContext context) {
    // Navigate to the appropriate tab or show a placeholder.
    // For now, these show a snackbar — will be wired to real screens
    // in future sessions.
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('${action.label} — coming soon'),
        duration: const Duration(seconds: 1),
      ),
    );
  }
}

// ── Unread Messages Card ─────────────────────────────────────────────────────

class _UnreadMessagesCard extends StatelessWidget {
  final int count;

  const _UnreadMessagesCard({required this.count});

  @override
  Widget build(BuildContext context) {
    return SectionCard(
      onTap: () {},
      padding: const EdgeInsets.all(14),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: AppColors.tealSoft,
              borderRadius: BorderRadius.circular(12),
            ),
            child: const Icon(
              Icons.chat_outlined,
              color: AppColors.teal,
              size: 22,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Unread Messages',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  'You have $count unread ${count == 1 ? "message" : "messages"} from the school',
                  style: const TextStyle(
                    fontSize: 12.5,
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
    );
  }
}

// ── Loading / Error states ───────────────────────────────────────────────────

class _LoadingState extends StatelessWidget {
  const _LoadingState();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.only(top: 80),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(),
            SizedBox(height: 14),
            Text(
              'Loading family overview…',
              style: TextStyle(color: AppColors.inkSoft, fontSize: 13),
            ),
          ],
        ),
      ),
    );
  }
}

class _ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 60),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.cloud_off_outlined,
              size: 48,
              color: AppColors.inkSoft.withValues(alpha: 0.4),
            ),
            const SizedBox(height: 12),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: AppColors.inkSoft,
                fontSize: 13.5,
              ),
            ),
            const SizedBox(height: 14),
            OutlinedButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh_rounded),
              label: const Text('Retry'),
            ),
          ],
        ),
      ),
    );
  }
}
