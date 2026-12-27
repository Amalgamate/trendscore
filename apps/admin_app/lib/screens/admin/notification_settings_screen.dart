import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

class NotificationSettingsScreen extends StatefulWidget {
  const NotificationSettingsScreen({super.key});

  @override
  State<NotificationSettingsScreen> createState() =>
      _NotificationSettingsScreenState();
}

class _NotificationSettingsScreenState
    extends State<NotificationSettingsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadNotificationPreferences();
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    return Scaffold(
      appBar: AppBar(title: const Text('Notification settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SectionCard(
            title: 'In-app delivery',
            child: Column(
              children: [
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('In-app alerts'),
                  subtitle: const Text(
                    'Show notifications in the inbox and unread bell count. Chat messages are controlled separately.',
                  ),
                  value: state.notificationPreferences['inAppEnabled'] ?? true,
                  onChanged: (value) => context
                      .read<AppState>()
                      .setNotificationPreference('inAppEnabled', value),
                ),
                const Divider(height: 8),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    'Categories',
                    style: Theme.of(context).textTheme.titleSmall,
                  ),
                ),
                const SizedBox(height: 4),
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('General updates'),
                  subtitle: const Text(
                    'Information, success, warning and error notices',
                  ),
                  value: state.notificationPreferences['general'] ?? true,
                  onChanged: (value) => context
                      .read<AppState>()
                      .setNotificationPreference('general', value),
                ),
                const Divider(height: 8),
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Approvals'),
                  subtitle: const Text(
                    'Requests that need review and their outcomes',
                  ),
                  value: state.notificationPreferences['approvals'] ?? true,
                  onChanged: (value) => context
                      .read<AppState>()
                      .setNotificationPreference('approvals', value),
                ),
                const Divider(height: 8),
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('System updates'),
                  subtitle: const Text('Deployment and platform announcements'),
                  value: state.notificationPreferences['systemUpdates'] ?? true,
                  onChanged: (value) => context
                      .read<AppState>()
                      .setNotificationPreference('systemUpdates', value),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          const SectionCard(
            title: 'Refresh and device alerts',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(Icons.sync_rounded),
                  title: Text('Automatic inbox refresh'),
                  subtitle: Text(
                    'Notifications and chats refresh every minute while the app is open.',
                  ),
                  trailing: Icon(
                    Icons.check_circle_outline_rounded,
                    color: AppColors.teal,
                  ),
                ),
                Divider(height: 8),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(Icons.phone_android_rounded),
                  title: Text('Push alerts'),
                  subtitle: Text(
                    'Not enabled for this Android app build. Alerts appear in the app inbox while you are signed in.',
                  ),
                ),
                Text(
                  'Background push delivery needs this app registered with the school’s notification provider. This setting will not claim push is active.',
                  style: TextStyle(fontSize: 12, color: AppColors.inkSoft),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
