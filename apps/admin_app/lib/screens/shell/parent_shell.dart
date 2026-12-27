import 'package:flutter/material.dart';

import '../../widgets/role_bottom_navigation.dart';
import '../../theme/app_theme.dart';
import '../parent/parent_home_screen.dart';
import '../parent/parent_children_screen.dart';
import '../parent/parent_fees_screen.dart';
import '../parent/parent_inbox_screen.dart';
import '../parent/parent_more_screen.dart';

/// Bottom-nav shell for Parents / Guardians.
///
/// Mirrors the PWA parent portal layout — 5 tabs:
///   Home (overview), Children, Fees, Inbox, More
/// Uses the shared `RoleBottomNavigationBar` for a consistent look.
class ParentShell extends StatefulWidget {
  const ParentShell({super.key});

  @override
  State<ParentShell> createState() => _ParentShellState();
}

class _ParentShellState extends State<ParentShell> {
  int _index = 0;

  void goTo(int index) => setState(() => _index = index);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(
        index: _index,
        children: [
          const ParentHomeScreen(),
          const ParentChildrenScreen(),
          const ParentFeesScreen(),
          const ParentInboxScreen(),
          ParentMoreScreen(onNavigate: goTo),
        ],
      ),
      bottomNavigationBar: RoleBottomNavigationBar(
        selectedIndex: _index,
        onDestinationSelected: goTo,
        labels: const ['Home', 'Children', 'Fees', 'Inbox', 'More'],
        icons: const [
          Icon(Icons.home_outlined),
          Icon(Icons.groups_outlined),
          Icon(Icons.payments_outlined),
          Icon(Icons.inbox_outlined),
          Icon(Icons.menu_open_outlined),
        ],
        selectedIcons: const [
          Icon(Icons.home_rounded),
          Icon(Icons.groups_rounded),
          Icon(Icons.payments_rounded),
          Icon(Icons.inbox_rounded),
          Icon(Icons.menu_open_rounded),
        ],
        colors: const [
          AppColors.primarySoft,
          AppColors.violet,
          AppColors.amber,
          AppColors.teal,
          AppColors.primarySoft,
        ],
      ),
    );
  }
}
