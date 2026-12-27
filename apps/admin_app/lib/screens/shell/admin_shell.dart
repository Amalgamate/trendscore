import 'package:flutter/material.dart';

import '../../widgets/common.dart';
import '../../widgets/role_bottom_navigation.dart';
import '../../theme/app_theme.dart';
import '../admin/command_center.dart';
import '../admin/learners_screen.dart';
import '../admin/live_feed_screen.dart';
import '../admin/more_screen.dart';
import '../admin/staff_screen.dart';
import '../admin/inbox_screen.dart';

/// Bottom-nav shell for School Administrators.
/// Displays live radar, staff, scholars, operations, and the user impersonation workflow.
class AdminShell extends StatefulWidget {
  const AdminShell({super.key});

  @override
  State<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends State<AdminShell> {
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
                CommandCenterScreen(onNavigate: goTo),
                const LiveFeedScreen(),
                const StaffScreen(),
                const LearnersScreen(),
                MoreScreen(onNavigate: goTo),
                const InboxScreen(),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: RoleBottomNavigationBar(
        selectedIndex: _index,
        onDestinationSelected: goTo,
        labels: const [
          'Overview',
          'Live',
          'Staff',
          'Scholars',
          'More',
          'Inbox',
        ],
        icons: const [
          Icon(Icons.grid_view_outlined),
          Icon(Icons.satellite_alt_outlined),
          Icon(Icons.badge_outlined),
          Icon(Icons.groups_outlined),
          Icon(Icons.menu_open_outlined),
          InboxMenuIcon(),
        ],
        selectedIcons: const [
          Icon(Icons.grid_view_rounded),
          Icon(Icons.satellite_alt_rounded),
          Icon(Icons.badge_rounded),
          Icon(Icons.groups_rounded),
          Icon(Icons.menu_open_rounded),
          Icon(Icons.inbox_rounded),
        ],
        colors: const [
          AppColors.primarySoft,
          AppColors.teal,
          AppColors.violet,
          AppColors.amber,
          AppColors.primarySoft,
          AppColors.teal,
        ],
      ),
    );
  }
}

Future<T?> pushAdminRoute<T>(BuildContext context, Widget screen) {
  return Navigator.of(
    context,
  ).push<T>(MaterialPageRoute(builder: (_) => screen));
}
