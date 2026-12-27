import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/repositories/parent_repository.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Children tab — per-child profiles with attendance and performance.
///
/// Mirrors PWA `ParentPortalAttendance` + `ParentPortalResults`:
/// - Family attendance hero card (gradient, avg rate, total present/absent)
/// - Per-child expandable cards: attendance summary + performance row
/// - Tap to expand: detailed attendance counts, subject scores, trend
class ParentChildrenScreen extends StatefulWidget {
  const ParentChildrenScreen({super.key});

  @override
  State<ParentChildrenScreen> createState() => _ParentChildrenScreenState();
}

class _ParentChildrenScreenState extends State<ParentChildrenScreen> {
  ParentRepository? _repo;
  ParentMetrics? _metrics;
  bool _loading = false;
  String? _error;

  // Per-child expanded detail: learnerId → detail data
  final Map<String, Map<String, dynamic>> _attendanceDetail = {};
  final Set<String> _loadingDetail = {};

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
      if (mounted) {
        setState(() {
          _metrics = metrics;
          _attendanceDetail.clear();
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (e) {
      if (mounted) {
        setState(() => _error = 'Unable to load data. Pull to retry.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadAttendanceDetail(Child child) async {
    if (_repo == null || _attendanceDetail.containsKey(child.id)) return;
    setState(() => _loadingDetail.add(child.id));
    try {
      final detail = await _repo!.getLearnerAttendance(child.id);
      if (mounted) setState(() => _attendanceDetail[child.id] = detail);
    } catch (e) {
      // Silently fail — the card still shows dashboard-level summary
      if (mounted) setState(() => _attendanceDetail[child.id] = {});
    } finally {
      if (mounted) setState(() => _loadingDetail.remove(child.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final metrics = _metrics;
    return Scaffold(
      appBar: AppBar(title: const Text('My Children')),
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: AppColors.violet,
          onRefresh: _loadMetrics,
          child: _loading && metrics == null
              ? const _LoadingState()
              : metrics != null
                  ? ListView(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
                      children: [
                        if (metrics.children.isNotEmpty) ...[
                          _FamilyAttendanceHero(metrics: metrics),
                          const SizedBox(height: 14),
                          ...metrics.children.map(
                            (child) => Padding(
                              padding: const EdgeInsets.only(bottom: 12),
                              child: _ChildDetailCard(
                                child: child,
                                detail: _attendanceDetail[child.id],
                                isLoadingDetail:
                                    _loadingDetail.contains(child.id),
                                onExpand: () => _loadAttendanceDetail(child),
                              ),
                            ),
                          ),
                        ] else
                          const _EmptyChildrenState(),
                      ],
                    )
                  : _error != null
                      ? _ErrorStateList(
                          message: _error!, onRetry: _loadMetrics)
                      : const _LoadingState(),
        ),
      ),
    );
  }
}

// ── Family Attendance Hero ───────────────────────────────────────────────────

class _FamilyAttendanceHero extends StatelessWidget {
  final ParentMetrics metrics;

  const _FamilyAttendanceHero({required this.metrics});

  @override
  Widget build(BuildContext context) {
    final avg = metrics.familyAttendanceRate.round();
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF1D4ED8), Color(0xFF3B82F6), Color(0xFF60A5FA)],
        ),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Stack(
        children: [
          Positioned(
            right: -20,
            top: -20,
            child: Container(
              width: 90,
              height: 90,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: Colors.white.withValues(alpha: 0.1),
              ),
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'FAMILY ATTENDANCE',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.2,
                            color: Colors.blue.withValues(alpha: 0.8),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${metrics.children.length} ${metrics.children.length == 1 ? "child" : "children"} in view',
                          style: TextStyle(
                            fontSize: 12,
                            color: Colors.blue.withValues(alpha: 0.7),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: Colors.white.withValues(alpha: 0.15),
                    ),
                    child: const Icon(
                      Icons.calendar_today_rounded,
                      color: Colors.white,
                      size: 19,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Text(
                avg > 0 ? '$avg%' : '—',
                style: const TextStyle(
                  fontSize: 36,
                  fontWeight: FontWeight.w900,
                  color: Colors.white,
                  letterSpacing: -1,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                avg >= 95
                    ? 'Strong routine across the family.'
                    : avg >= 85
                        ? 'Healthy week with room to improve.'
                        : avg > 0
                            ? 'A few attendance gaps need attention.'
                            : 'No attendance recorded yet.',
                style: TextStyle(
                  fontSize: 12,
                  color: Colors.blue.withValues(alpha: 0.7),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

// ── Child Detail Card (expandable) ───────────────────────────────────────────

class _ChildDetailCard extends StatefulWidget {
  final Child child;
  final Map<String, dynamic>? detail;
  final bool isLoadingDetail;
  final VoidCallback onExpand;

  const _ChildDetailCard({
    required this.child,
    this.detail,
    required this.isLoadingDetail,
    required this.onExpand,
  });

  @override
  State<_ChildDetailCard> createState() => _ChildDetailCardState();
}

class _ChildDetailCardState extends State<_ChildDetailCard> {
  bool _expanded = false;

  void _toggle() {
    setState(() => _expanded = !_expanded);
    if (_expanded && widget.detail == null) {
      widget.onExpand();
    }
  }

  @override
  Widget build(BuildContext context) {
    final child = widget.child;
    final detail = widget.detail;
    final summary = (detail?['summary'] as Map?)?.cast<String, dynamic>();

    final rate = (summary?['attendanceRate'] ?? child.attendanceRate)
        as double;
    final rateInt = rate.round();
    final presentDays = _numOf(summary?['present']);
    final lateDays = _numOf(summary?['late']);
    final absentDays = _numOf(summary?['absent']);
    final totalDays = _numOf(summary?['total']);

    final rateColor = rateInt >= 90
        ? AppColors.success
        : rateInt >= 75
            ? AppColors.amber
            : AppColors.danger;

    final mood = _moodOf(rateInt);

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.cardBorder),
      ),
      child: Column(
        children: [
          // ── Collapsed header ──
          Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: _toggle,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    InitialsAvatar(
                      initials: child.initials,
                      size: 48,
                      colorSeed: child.id,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            child.name,
                            style: const TextStyle(
                              fontSize: 14.5,
                              fontWeight: FontWeight.w800,
                              color: AppColors.ink,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            child.className.isEmpty
                                ? '—'
                                : child.className,
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: AppColors.violet,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                      ),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          rateInt > 0 ? '$rateInt%' : '—',
                          style: TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w800,
                            color: rateColor,
                          ),
                        ),
                        Text(
                          'attendance',
                          style: TextStyle(
                            fontSize: 9,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(width: 6),
                    Icon(
                      _expanded
                          ? Icons.keyboard_arrow_up_rounded
                          : Icons.keyboard_arrow_down_rounded,
                      color: AppColors.violet,
                      size: 22,
                    ),
                  ],
                ),
              ),
            ),
          ),

          // ── Progress bar ──
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
            child: Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: LinearProgressIndicator(
                      value: (rateInt / 100).clamp(0, 1),
                      minHeight: 5,
                      backgroundColor: AppColors.cardBorder,
                      valueColor: AlwaysStoppedAnimation(rateColor),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: mood.color.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: mood.color.withValues(alpha: 0.25),
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(mood.icon, size: 11, color: mood.color),
                      const SizedBox(width: 4),
                      Text(
                        mood.label,
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          color: mood.color,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // ── Expanded section ──
          if (_expanded) ...[
            Container(
              decoration: BoxDecoration(
                border: Border(
                  top: BorderSide(color: AppColors.cardBorder),
                ),
                color: AppColors.scaffold,
              ),
              padding: const EdgeInsets.all(14),
              child: widget.isLoadingDetail
                  ? const Padding(
                      padding: EdgeInsets.symmetric(vertical: 16),
                      child: Center(
                        child: SizedBox(
                          width: 24,
                          height: 24,
                          child: CircularProgressIndicator(strokeWidth: 2.5),
                        ),
                      ),
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // Attendance counts grid
                        Row(
                          children: [
                            _StatChip(
                              label: 'Days',
                              value: totalDays > 0
                                  ? totalDays.toInt().toString()
                                  : '—',
                              icon: Icons.calendar_today_outlined,
                              color: AppColors.primary,
                              bg: Color(0xFFEFF6FF),
                            ),
                            const SizedBox(width: 8),
                            _StatChip(
                              label: 'Present',
                              value: presentDays > 0
                                  ? presentDays.toInt().toString()
                                  : '—',
                              icon: Icons.check_circle_outline_rounded,
                              color: AppColors.success,
                              bg: AppColors.successSoft,
                            ),
                            const SizedBox(width: 8),
                            _StatChip(
                              label: 'Late',
                              value: lateDays > 0
                                  ? lateDays.toInt().toString()
                                  : '—',
                              icon: Icons.access_time_rounded,
                              color: AppColors.amber,
                              bg: AppColors.amberSoft,
                            ),
                            const SizedBox(width: 8),
                            _StatChip(
                              label: 'Absent',
                              value: absentDays > 0
                                  ? absentDays.toInt().toString()
                                  : '—',
                              icon: Icons.cancel_outlined,
                              color: AppColors.danger,
                              bg: AppColors.dangerSoft,
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),

                        // Performance section
                        const Text(
                          'Performance',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                          ),
                        ),
                        const SizedBox(height: 8),
                        _PerformanceSection(child: child),
                      ],
                    ),
            ),
          ],
        ],
      ),
    );
  }

  static double _numOf(dynamic v) {
    if (v is num) return v.toDouble();
    return double.tryParse(v?.toString() ?? '') ?? 0;
  }

  _Mood _moodOf(int rate) {
    if (rate == 0) {
      return _Mood(
        label: 'No data',
        icon: Icons.calendar_today_outlined,
        color: AppColors.inkSoft,
      );
    }
    if (rate >= 95) {
      return _Mood(
        label: 'Excellent',
        icon: Icons.shield_rounded,
        color: AppColors.success,
      );
    }
    if (rate >= 85) {
      return _Mood(
        label: 'Healthy',
        icon: Icons.trending_up_rounded,
        color: AppColors.primary,
      );
    }
    return _Mood(
      label: 'Needs attention',
      icon: Icons.warning_amber_rounded,
      color: AppColors.amber,
    );
  }
}

class _Mood {
  final String label;
  final IconData icon;
  final Color color;

  _Mood({required this.label, required this.icon, required this.color});
}

// ── Stat Chip ────────────────────────────────────────────────────────────────

class _StatChip extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;
  final Color color;
  final Color bg;

  const _StatChip({
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
    required this.bg,
  });

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 8),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: color.withValues(alpha: 0.2)),
        ),
        child: Column(
          children: [
            Icon(icon, size: 14, color: color),
            const SizedBox(height: 4),
            Text(
              value,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w800,
                color: color,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              label,
              style: const TextStyle(
                fontSize: 9,
                fontWeight: FontWeight.w600,
                color: AppColors.inkSoft,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ── Performance Section ──────────────────────────────────────────────────────

class _PerformanceSection extends StatelessWidget {
  final Child child;

  const _PerformanceSection({required this.child});

  @override
  Widget build(BuildContext context) {
    final avg = child.averageScore;
    final avgColor = avg >= 70
        ? AppColors.success
        : avg >= 50
            ? AppColors.amber
            : avg > 0
                ? AppColors.danger
                : AppColors.inkSoft;

    return Row(
      children: [
        // Average score circle
        Container(
          width: 56,
          height: 56,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: avgColor, width: 3),
          ),
          child: Center(
            child: avg > 0
                ? Text(
                    avg.toStringAsFixed(0),
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: avgColor,
                    ),
                  )
                : Icon(Icons.bar_chart_outlined,
                    size: 22, color: avgColor),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Average Score',
                style: TextStyle(
                  fontSize: 12,
                  color: AppColors.inkSoft,
                ),
              ),
              const SizedBox(height: 2),
              avg > 0
                  ? Text(
                      avg >= 70
                          ? 'Performing well — above target.'
                          : avg >= 50
                              ? 'Approaching target — keep pushing.'
                              : 'Below target — needs support.',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: avgColor,
                      ),
                    )
                  : Text(
                      'No results recorded yet',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: AppColors.inkSoft,
                      ),
                    ),
            ],
          ),
        ),
        // Fee mini-summary
        if (child.feeBalance > 0) ...[
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: AppColors.dangerSoft,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Column(
              children: [
                Text(
                  'Fee Balance',
                  style: TextStyle(
                    fontSize: 8.5,
                    color: AppColors.danger.withValues(alpha: 0.8),
                    fontWeight: FontWeight.w600,
                  ),
                ),
                Text(
                  'KES ${child.feeBalance.round()}',
                  style: TextStyle(
                    fontSize: 11,
                    color: AppColors.danger,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

// ── Empty / Loading / Error States ───────────────────────────────────────────

class _EmptyChildrenState extends StatelessWidget {
  const _EmptyChildrenState();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 80),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.groups_outlined,
              size: 56,
              color: AppColors.inkSoft.withValues(alpha: 0.3),
            ),
            const SizedBox(height: 14),
            const Text(
              'No children linked',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: AppColors.inkSoft,
              ),
            ),
            const SizedBox(height: 4),
            const Text(
              'Contact the school to link your children.',
              style: TextStyle(fontSize: 12.5, color: AppColors.inkSoft),
            ),
          ],
        ),
      ),
    );
  }
}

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
              'Loading children…',
              style: TextStyle(color: AppColors.inkSoft, fontSize: 13),
            ),
          ],
        ),
      ),
    );
  }
}

class _ErrorStateList extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ErrorStateList({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.only(top: 60),
      children: [
        Center(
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
      ],
    );
  }
}
