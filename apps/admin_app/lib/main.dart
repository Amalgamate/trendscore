import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'models/models.dart';
import 'screens/auth/connect_school_screen.dart';
import 'screens/auth/login_screen.dart';
import 'screens/admin/inbox_screen.dart';
import 'screens/admin/staff_notices_screen.dart';
import 'screens/shell/admin_shell.dart';
import 'screens/shell/parent_shell.dart';
import 'screens/shell/staff_shell.dart';
import 'screens/shell/super_admin_shell.dart';
import 'screens/shell/teacher_shell.dart';
import 'state/app_state.dart';
import 'theme/app_theme.dart';
import 'widgets/common.dart';
import 'widgets/role_bottom_navigation.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const TrendScoreApp());
}

class TrendScoreApp extends StatelessWidget {
  const TrendScoreApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (_) => AppState(),
      child: MaterialApp(
        title: 'TrendSCORE',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light,
        home: const RootSwitcher(),
      ),
    );
  }
}

/// Swaps between Connect school -> Login -> Role-specific shell with smooth transition.
class RootSwitcher extends StatefulWidget {
  const RootSwitcher({super.key});

  @override
  State<RootSwitcher> createState() => _RootSwitcherState();
}

class _RootSwitcherState extends State<RootSwitcher> {
  Future<void>? _restore;

  @override
  void initState() {
    super.initState();
    _restore = context.read<AppState>().restoreState();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();

    return FutureBuilder<void>(
      future: _restore,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Scaffold(
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 14),
                  Text(
                    'TrendSCORE',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
          );
        }

        final Widget child;
        if (!state.hasSchool) {
          child = const ConnectSchoolScreen(key: ValueKey('connect'));
        } else if (state.session == null) {
          child = const LoginScreen(key: ValueKey('login'));
        } else {
          child = state.isImpersonating && state.session!.role.isStaff
              ? const _ImpersonatedStaffShell(
                  key: ValueKey('impersonated_staff'),
                )
              : switch (state.session!.role) {
                  UserRole.superAdmin => const SuperAdminShell(
                    key: ValueKey('super_admin'),
                  ),
                  UserRole.admin => const AdminShell(key: ValueKey('admin')),
                  UserRole.headTeacher => const AdminShell(
                    key: ValueKey('head_teacher'),
                  ),
                  UserRole.teacher => const TeacherShell(
                    key: ValueKey('teacher'),
                  ),
                  UserRole.staff => const StaffShell(key: ValueKey('staff')),
                  UserRole.parent => const ParentShell(
                    key: ValueKey('parent'),
                  ),
                };
        }

        return AnimatedSwitcher(
          duration: const Duration(milliseconds: 420),
          switchInCurve: Curves.easeOutCubic,
          switchOutCurve: Curves.easeInCubic,
          transitionBuilder: (context, animation) => FadeTransition(
            opacity: animation,
            child: ScaleTransition(
              scale: Tween(begin: 0.985, end: 1.0).animate(animation),
              child: child,
            ),
          ),
          child: child,
        );
      },
    );
  }
}

/// A reduced staff shell used when the platform admin impersonates a staff
/// account. The persistent impersonation banner keeps the exit action visible.
class _ImpersonatedStaffShell extends StatefulWidget {
  const _ImpersonatedStaffShell({super.key});

  @override
  State<_ImpersonatedStaffShell> createState() =>
      _ImpersonatedStaffShellState();
}

class _ImpersonatedStaffShellState extends State<_ImpersonatedStaffShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
    body: Column(
      children: [
        const ImpersonationBanner(),
        Expanded(
          child: IndexedStack(
            index: _index,
            children: [
              const _ImpersonatedStaffHome(),
              const StaffNoticesScreen(),
              const InboxScreen(),
            ],
          ),
        ),
      ],
    ),
    bottomNavigationBar: RoleBottomNavigationBar(
      selectedIndex: _index,
      onDestinationSelected: (value) => setState(() => _index = value),
      labels: const ['Workday', 'Notices', 'Inbox'],
      icons: const [
        Icon(Icons.work_outline_rounded),
        Icon(Icons.campaign_outlined),
        InboxMenuIcon(),
      ],
      selectedIcons: const [
        Icon(Icons.work_rounded),
        Icon(Icons.campaign_rounded),
        Icon(Icons.inbox_rounded),
      ],
      colors: const [AppColors.teal, AppColors.amber, AppColors.primarySoft],
    ),
  );
}

class _ImpersonatedStaffHome extends StatelessWidget {
  const _ImpersonatedStaffHome();

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AppState>().session;
    return Scaffold(
      appBar: AppBar(title: const Text('My Workday')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SectionCard(
            title: 'Account',
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: InitialsAvatar(
                initials: user?.initials ?? '?',
                size: 48,
              ),
              title: Text(user?.name ?? 'Staff member'),
              subtitle: Text(user?.title ?? 'Support staff'),
            ),
          ),
          const SizedBox(height: 12),
          const SectionCard(
            child: Text(
              'You are viewing the staff account. Use the red banner to end this impersonation session.',
            ),
          ),
        ],
      ),
    );
  }
}
