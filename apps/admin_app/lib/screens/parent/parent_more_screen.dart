import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// More tab — profile, settings, language, logout.
/// Functional now with basic account info and logout.
class ParentMoreScreen extends StatelessWidget {
  final ValueChanged<int> onNavigate;

  const ParentMoreScreen({super.key, required this.onNavigate});

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AppState>().session;
    return Scaffold(
      appBar: AppBar(title: const Text('More')),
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
              title: Text(user?.name ?? 'Parent'),
              subtitle: Text(user?.email ?? ''),
            ),
          ),
          const SizedBox(height: 12),
          SectionCard(
            title: 'Preferences',
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.language_outlined),
                  title: const Text('Language'),
                  trailing: const Text(
                    'English',
                    style: TextStyle(color: AppColors.inkSoft),
                  ),
                  onTap: () {},
                ),
                ListTile(
                  leading: const Icon(Icons.notifications_outlined),
                  title: const Text('Notifications'),
                  trailing: const Icon(Icons.chevron_right_rounded,
                      color: AppColors.inkSoft),
                  onTap: () {},
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          SectionCard(
            title: 'Support',
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.help_outline_rounded),
                  title: const Text('Help & FAQ'),
                  trailing: const Icon(Icons.chevron_right_rounded,
                      color: AppColors.inkSoft),
                  onTap: () {},
                ),
                ListTile(
                  leading: const Icon(Icons.feedback_outlined),
                  title: const Text('Send Feedback'),
                  trailing: const Icon(Icons.chevron_right_rounded,
                      color: AppColors.inkSoft),
                  onTap: () {},
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          OutlinedButton.icon(
            onPressed: () => context.read<AppState>().signOut(),
            icon: const Icon(Icons.logout_rounded, color: AppColors.danger),
            label: const Text(
              'Sign Out',
              style: TextStyle(color: AppColors.danger),
            ),
            style: OutlinedButton.styleFrom(
              side: const BorderSide(color: AppColors.dangerSoft),
            ),
          ),
        ],
      ),
    );
  }
}
