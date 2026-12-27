import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Weekly timetable: day selector with live "Now" highlighting (from API).
class TimetableScreen extends StatefulWidget {
  const TimetableScreen({super.key});

  @override
  State<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends State<TimetableScreen> {
  String _day = 'Mon';

  final List<String> _days = const [
    'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
  ];

  @override
  void initState() {
    super.initState();
    final today = _days[DateTime.now().weekday - 1];
    if (_days.contains(today)) _day = today;
    context.read<AppState>().loadMyClasses();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final slots = state.schedules.where((s) => s.day == _day).toList();
    final nowMin = DateTime.now().hour * 60 + DateTime.now().minute;
    final isToday = _day == _days[DateTime.now().weekday - 1];

    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () => context.read<AppState>().loadMyClasses(),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 18, 16, 12),
              child: Row(
                children: [
                  const Expanded(
                    child: Text(
                      'My Timetable',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                        letterSpacing: -0.4,
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.refresh_rounded, color: AppColors.inkSoft),
                    tooltip: 'Refresh timetable',
                    onPressed: () => context.read<AppState>().loadMyClasses(),
                  ),
                ],
              ),
            ),
            SizedBox(
              height: 42,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                itemCount: _days.length,
                separatorBuilder: (context, index) => const SizedBox(width: 8),
                itemBuilder: (context, i) {
                  final d = _days[i];
                  final selected = d == _day;
                  return GestureDetector(
                    onTap: () => setState(() => _day = d),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 220),
                      width: 58,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: selected ? AppColors.primary : Colors.white,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: selected
                              ? AppColors.primary
                              : AppColors.cardBorder,
                        ),
                      ),
                      child: Text(
                        d,
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 13.5,
                          color: selected ? Colors.white : AppColors.inkSoft,
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 14),
            Expanded(
              child: state.loadingClasses && state.schedules.isEmpty
                  ? const Padding(
                      padding: EdgeInsets.symmetric(horizontal: 16),
                      child: SkeletonList(count: 5),
                    )
                  : slots.isEmpty
                      ? ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          children: const [
                            SizedBox(height: 100),
                            Center(
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.calendar_today_rounded,
                                      size: 44, color: AppColors.inkSoft),
                                  SizedBox(height: 12),
                                  Text(
                                    'No lessons scheduled for this day.',
                                    style: TextStyle(color: AppColors.inkSoft),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        )
                      : ListView.separated(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                          itemCount: slots.length,
                          separatorBuilder: (context, index) => const SizedBox(height: 10),
                          itemBuilder: (context, i) {
                            final s = slots[i];
                            final sp = s.start.split(':');
                            final ep = s.end.split(':');
                            final startMin = int.parse(sp[0]) * 60 +
                                int.parse(sp[1]);
                            final endMin = int.parse(ep[0]) * 60 + int.parse(ep[1]);
                            final live = isToday &&
                                startMin <= nowMin &&
                                endMin >= nowMin;
                            return StaggerIn(
                              delay: Duration(milliseconds: 45 * i),
                              offset: const Offset(0.05, 0.02),
                              child: Container(
                                padding: const EdgeInsets.all(14),
                                decoration: BoxDecoration(
                                  color: live
                                      ? AppColors.successSoft
                                      : Colors.white,
                                  borderRadius: BorderRadius.circular(18),
                                  border: Border.all(
                                    color: live
                                        ? AppColors.success.withValues(alpha: 0.4)
                                        : AppColors.cardBorder,
                                  ),
                                ),
                                child: Row(
                                  children: [
                                    Column(
                                      children: [
                                        Text(
                                          s.start,
                                          style: const TextStyle(
                                            fontSize: 13.5,
                                            fontWeight: FontWeight.w800,
                                            color: AppColors.ink,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          s.end,
                                          style: const TextStyle(
                                              fontSize: 11.5,
                                              color: AppColors.inkSoft),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(width: 14),
                                    Container(
                                      width: 1.5,
                                      height: 42,
                                      color: live
                                          ? AppColors.success
                                          : AppColors.cardBorder,
                                    ),
                                    const SizedBox(width: 14),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            children: [
                                              Expanded(
                                                child: Text(
                                                  s.subject,
                                                  style: const TextStyle(
                                                    fontSize: 14.5,
                                                    fontWeight: FontWeight.w700,
                                                    color: AppColors.ink,
                                                  ),
                                                ),
                                              ),
                                              if (live)
                                                const PillBadge(
                                                    label: 'Now',
                                                    color: AppColors.success),
                                            ],
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            ' • ',
                                            style: const TextStyle(
                                                fontSize: 12,
                                                color: AppColors.inkSoft),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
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