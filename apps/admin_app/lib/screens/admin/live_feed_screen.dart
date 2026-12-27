import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Real-time staff clock-in feed â€” mirrors the web `AdminClockInLiveFeed`.
/// Data comes from `GET /hr/attendance/live` on the connected school's API.
class LiveFeedScreen extends StatefulWidget {
  const LiveFeedScreen({super.key});

  @override
  State<LiveFeedScreen> createState() => _LiveFeedScreenState();
}

class _LiveFeedScreenState extends State<LiveFeedScreen> {
  String _filter = 'All';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadLiveFeed();
    });
  }

  bool _matches(StaffMember s) => switch (_filter) {
        'On duty' => s.status == ShiftStatus.onDuty || s.status == ShiftStatus.onTime,
        'Late' => s.status == ShiftStatus.late,
        'Absent' => s.status == ShiftStatus.absent,
        _ => true,
      };

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final feedSource = state.liveFeed.isNotEmpty ? state.liveFeed : state.staff;
    final visible = feedSource.where(_matches).toList();

    return SafeArea(
      bottom: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 18, 16, 4),
            child: Row(
              children: [
                const LivePulseDot(),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    'Live Clock-In Radar',
                    style: TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                      color: AppColors.ink,
                      letterSpacing: -0.4,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: state.loadingLiveFeed
                      ? null
                      : () => context.read<AppState>().loadLiveFeed(),
                  icon: const Icon(Icons.refresh_rounded, size: 21),
                  tooltip: 'Refresh radar',
                ),
                const SizedBox(width: 4),
                PillBadge(
                  label: '${state.onDutyNow} on duty',
                  color: AppColors.teal,
                  icon: Icons.verified_rounded,
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: Wrap(
              spacing: 8,
              children: ['All', 'On duty', 'Late', 'Absent'].map((f) {
                final selected = _filter == f;
                return GestureDetector(
                  onTap: () => setState(() => _filter = f),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 220),
                    curve: Curves.easeOut,
                    padding: const EdgeInsets.symmetric(
                        horizontal: 14, vertical: 8),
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
                      f,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: selected ? Colors.white : AppColors.inkSoft,
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _buildFeedBody(context, state, visible),
          ),
        ],
      ),
    );
  }

  Widget _buildFeedBody(
      BuildContext context, AppState state, List<StaffMember> visible) {
    if (state.loadingLiveFeed && state.liveFeed.isEmpty && state.staff.isEmpty) {
      return const Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(color: AppColors.primary),
            SizedBox(height: 14),
            Text(
              'Scanning live clock-in radar...',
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

    if (state.liveFeedError != null && state.liveFeed.isEmpty && state.staff.isEmpty) {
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
                child: const Icon(Icons.cloud_off_rounded,
                    color: AppColors.danger, size: 36),
              ),
              const SizedBox(height: 16),
              const Text(
                'Unable to reach live clock-in radar',
                style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink),
              ),
              const SizedBox(height: 6),
              Text(
                state.liveFeedError!,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
              ),
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: () => context.read<AppState>().loadLiveFeed(),
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Try again'),
              ),
            ],
          ),
        ),
      );
    }

    if (visible.isEmpty) {
      return RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () => context.read<AppState>().loadLiveFeed(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(32),
          children: [
            const SizedBox(height: 40),
            Center(
              child: Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: AppColors.teal.withValues(alpha: 0.08),
                  shape: BoxShape.circle,
                ),
                child: const Icon(Icons.satellite_alt_rounded,
                    size: 44, color: AppColors.teal),
              ),
            ),
            const SizedBox(height: 18),
            Center(
              child: Text(
                _filter != 'All'
                    ? 'No staff found matching "$_filter"'
                    : 'No clock-in activity recorded yet today',
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
            ),
            const SizedBox(height: 8),
            const Center(
              child: Text(
                'As teachers and staff clock in using the mobile app or terminal, their presence will appear here live.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13, color: AppColors.inkSoft),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () => context.read<AppState>().loadLiveFeed(),
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        itemCount: visible.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (context, i) =>
            _StaffFeedCard(member: visible[i], index: i),
      ),
    );
  }
}

class _StaffFeedCard extends StatelessWidget {
  const _StaffFeedCard({required this.member, required this.index});

  final StaffMember member;
  final int index;

  String _formatTime(DateTime? dt) {
    if (dt == null) return 'Not clocked in';
    final h = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
    final m = dt.minute.toString().padLeft(2, '0');
    final ampm = dt.hour >= 12 ? 'PM' : 'AM';
    return '$h:$m $ampm';
  }

  @override
  Widget build(BuildContext context) {
    final (statusLabel, statusColor) = switch (member.status) {
      ShiftStatus.onDuty => ('On time', AppColors.success),
      ShiftStatus.onTime => ('On time', AppColors.success),
      ShiftStatus.late => ('Late arrival', AppColors.amber),
      ShiftStatus.absent => ('Not reported', AppColors.danger),
      ShiftStatus.off => ('Off duty', AppColors.inkSoft),
    };

    return StaggerIn(
      delay: Duration(milliseconds: (25 * index).clamp(0, 300)),
      offset: const Offset(0.04, 0.04),
      child: SectionCard(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            InitialsAvatar(initials: member.initials, colorSeed: member.id),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    member.name,
                    style: const TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  Text(
                    '${member.title} â€¢ ${member.department}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.inkSoft,
                    ),
                  ),
                  if (member.clockInAt != null) ...[
                    const SizedBox(height: 3),
                    Row(
                      children: [
                        const Icon(Icons.access_time_rounded,
                            size: 13, color: AppColors.inkSoft),
                        const SizedBox(width: 4),
                        Text(
                          'Clocked in at ${_formatTime(member.clockInAt)}',
                          style: const TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
            PillBadge(label: statusLabel, color: statusColor),
          ],
        ),
      ),
    );
  }
}