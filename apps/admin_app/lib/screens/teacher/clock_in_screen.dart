import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Staff shift check-in/out. The server verifies the request IP when a school
/// restricts clock-in to its Wi-Fi; GPS stays out of this flow because indoor
/// location accuracy has been unreliable in the web/PWA implementation.
class ClockInScreen extends StatefulWidget {
  const ClockInScreen({super.key});

  @override
  State<ClockInScreen> createState() => _ClockInScreenState();
}

class _ClockInScreenState extends State<ClockInScreen> {
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadTodayClock();
    });
  }

  Future<void> _handleClockAction(bool clockedIn) async {
    setState(() => _submitting = true);
    try {
      final payload = <String, dynamic>{
        'source': 'mobile',
        'metadata': {'widget': 'TEACHER_CLOCK_IN'},
      };
      final state = context.read<AppState>();
      if (clockedIn) {
        await state.clockOut(payload);
      } else {
        await state.clockIn(payload);
      }
      if (mounted) {
        showAppSnack(
          context,
          clockedIn
              ? 'Clocked out successfully.'
              : 'Clocked in successfully. Have a good day!',
        );
      }
    } catch (error) {
      if (mounted) {
        showAppSnack(
          context,
          error.toString().replaceFirst('Exception: ', ''),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final clockedIn = state.isClockedIn;
    final schoolName = state.school?.name ?? 'Your school';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Clock in & out'),
        actions: [
          IconButton(
            tooltip: 'Refresh status',
            onPressed: _submitting ? null : state.loadTodayClock,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: state.loadTodayClock,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            SectionCard(
              child: Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: AppColors.primary.withValues(alpha: 0.08),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      Icons.wifi_rounded,
                      color: AppColors.primary,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          state.loadingClock
                              ? 'Checking today’s status…'
                              : schoolName,
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink,
                          ),
                        ),
                        const SizedBox(height: 3),
                        const Text(
                          'Your school checks the network when Wi-Fi clock-in restrictions are enabled.',
                          style: TextStyle(
                            fontSize: 12,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),
            AnimatedContainer(
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
              height: 188,
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: clockedIn
                      ? [AppColors.danger, const Color(0xFFF87171)]
                      : [AppColors.primary, AppColors.primarySoft],
                ),
                borderRadius: BorderRadius.circular(24),
                boxShadow: [
                  BoxShadow(
                    color: (clockedIn ? AppColors.danger : AppColors.primary)
                        .withValues(alpha: 0.2),
                    blurRadius: 22,
                    offset: const Offset(0, 10),
                  ),
                ],
              ),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  borderRadius: BorderRadius.circular(24),
                  onTap: _submitting || state.loadingClock
                      ? null
                      : () => _handleClockAction(clockedIn),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      AnimatedSwitcher(
                        duration: const Duration(milliseconds: 260),
                        child: _submitting
                            ? const SizedBox(
                                key: ValueKey('working'),
                                width: 42,
                                height: 42,
                                child: CircularProgressIndicator(
                                  color: Colors.white,
                                  strokeWidth: 3,
                                ),
                              )
                            : Icon(
                                clockedIn
                                    ? Icons.logout_rounded
                                    : Icons.login_rounded,
                                key: ValueKey(clockedIn),
                                color: Colors.white,
                                size: 46,
                              ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        _submitting
                            ? 'Saving your time…'
                            : clockedIn
                            ? 'Tap to clock out'
                            : 'Tap to clock in',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      if (clockedIn && state.clockedInAt != null) ...[
                        const SizedBox(height: 5),
                        Text(
                          'On duty since ${formatTimeOfDay(state.clockedInAt!)}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 13,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 18),
            SectionCard(
              title: 'Your shift today',
              child: Row(
                children: [
                  Expanded(
                    child: _ShiftMetric(
                      label: 'Arrival',
                      value: state.clockedInAt == null
                          ? '—'
                          : formatTimeOfDay(state.clockedInAt!),
                      color: AppColors.primary,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _ShiftMetric(
                      label: 'Time on duty',
                      value: clockedIn ? formatDuration(state.onDutyFor) : '—',
                      color: AppColors.teal,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _ShiftMetric(
                      label: 'Status',
                      value: clockedIn ? 'On duty' : 'Off duty',
                      color: clockedIn ? AppColors.success : AppColors.inkSoft,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            const SectionCard(
              title: 'How verification works',
              child: Text(
                'Clock-in and clock-out are recorded by the school server. If the school restricts attendance to its Wi-Fi, connect to that network and try again. GPS is not required.',
                style: TextStyle(
                  fontSize: 13,
                  height: 1.45,
                  color: AppColors.inkSoft,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ShiftMetric extends StatelessWidget {
  const _ShiftMetric({
    required this.label,
    required this.value,
    required this.color,
  });

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        value,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w800,
          color: color,
        ),
      ),
      const SizedBox(height: 4),
      Text(
        label,
        style: const TextStyle(fontSize: 11, color: AppColors.inkSoft),
      ),
    ],
  );
}
