import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import '../../widgets/role_bottom_navigation.dart';
import '../teacher/attendance_picker_screen.dart';
import '../teacher/operations_screen.dart';
import '../teacher/timetable_screen.dart';
import '../teacher/today_hub_screen.dart';

/// Four focused destinations for a teacher's teaching day.
class TeacherShell extends StatefulWidget {
  const TeacherShell({super.key});

  @override
  State<TeacherShell> createState() => _TeacherShellState();
}

class _TeacherShellState extends State<TeacherShell>
    with SingleTickerProviderStateMixin {
  int _index = 0;
  bool _showTransitionLine = false;
  late final AnimationController _transition =
      AnimationController(
        vsync: this,
        duration: const Duration(milliseconds: 520),
      )..addStatusListener((status) {
        if (status == AnimationStatus.completed && mounted) {
          setState(() => _showTransitionLine = false);
        }
      });

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadTodayClock();
    });
  }

  @override
  void dispose() {
    _transition.dispose();
    super.dispose();
  }

  void goTo(int index) {
    if (index == _index) return;
    setState(() {
      _index = index;
      _showTransitionLine = true;
    });
    _transition.forward(from: 0);
  }

  @override
  Widget build(BuildContext context) {
    final pages = [
      TodayHubScreen(onNavigate: goTo),
      const TimetableScreen(),
      const AttendancePickerScreen(),
      const TeacherOperationsScreen(),
    ];
    final topInset = MediaQuery.paddingOf(context).top;
    final bannerHeight =
        context.select((AppState state) => state.isImpersonating)
        ? topInset + 32
        : 0.0;
    final appBarHeight = _index == 0 ? 0.0 : kToolbarHeight;
    final hasAppBar = _index != 0;

    return Scaffold(
      body: Stack(
        clipBehavior: Clip.none,
        children: [
          Column(
            children: [
              const ImpersonationBanner(),
              Expanded(
                child: AnimatedBuilder(
                  animation: _transition,
                  child: IndexedStack(index: _index, children: pages),
                  builder: (context, child) {
                    final progress = _showTransitionLine
                        ? _transition.value
                        : 1.0;
                    return Opacity(
                      opacity: 0.96 + (0.04 * progress),
                      child: Transform.translate(
                        offset: Offset(10 * (1 - progress), 0),
                        child: child,
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
          if (_showTransitionLine)
            Positioned(
              top: bannerHeight + (hasAppBar ? appBarHeight : topInset),
              left: 0,
              right: 0,
              child: IgnorePointer(
                child: AnimatedBuilder(
                  animation: _transition,
                  builder: (context, _) => SizedBox(
                    height: 2,
                    child: Stack(
                      children: [
                        Positioned.fill(
                          child: Container(color: AppColors.cardBorder),
                        ),
                        FractionallySizedBox(
                          widthFactor: _transition.value,
                          alignment: Alignment.centerLeft,
                          child: const DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                colors: [
                                  AppColors.primarySoft,
                                  Color(0xFF55A7FF),
                                  AppColors.teal,
                                ],
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
      bottomNavigationBar: RoleBottomNavigationBar(
        selectedIndex: _index,
        onDestinationSelected: goTo,
        labels: const ['My Day', 'Timetable', 'Register', 'Operations'],
        icons: const [
          Icon(Icons.wb_sunny_outlined),
          Icon(Icons.calendar_month_outlined),
          Icon(Icons.fact_check_outlined),
          Icon(Icons.tune_rounded),
        ],
        selectedIcons: const [
          Icon(Icons.wb_sunny_rounded),
          Icon(Icons.calendar_month_rounded),
          Icon(Icons.fact_check_rounded),
          Icon(Icons.tune_rounded),
        ],
        colors: const [
          AppColors.teal,
          AppColors.primarySoft,
          AppColors.amber,
          AppColors.violet,
        ],
      ),
    );
  }
}
