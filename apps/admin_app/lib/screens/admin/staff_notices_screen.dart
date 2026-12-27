import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import 'notification_settings_screen.dart';

/// Read-only staff feed backed by the authenticated in-app notification API.
class StaffNoticesScreen extends StatefulWidget {
  const StaffNoticesScreen({super.key});

  @override
  State<StaffNoticesScreen> createState() => _StaffNoticesScreenState();
}

class _StaffNoticesScreenState extends State<StaffNoticesScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadNotifications();
    });
  }

  String _label(AppNotification item) => switch (item.type) {
    'APPROVAL' => 'Approval update',
    'GIT_UPDATE' => 'System notice',
    'WARNING' => 'Important notice',
    'ERROR' => 'Action required',
    _ => 'School update',
  };

  Future<void> _open(AppNotification item) async {
    if (!item.isRead) {
      try {
        await context.read<AppState>().markNotificationRead(item.id);
      } catch (error) {
        if (mounted) showAppSnack(context, error.toString(), error: true);
      }
    }
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(item.title),
        content: SingleChildScrollView(child: Text(item.message)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final items = state.visibleNotifications;
    return Scaffold(
      appBar: AppBar(
        title: const Text('School notices'),
        actions: [
          IconButton(
            tooltip: 'Notification settings',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const NotificationSettingsScreen(),
              ),
            ),
            icon: const Icon(Icons.settings_outlined),
          ),
          IconButton(
            tooltip: 'Refresh notices',
            onPressed: state.loadingNotifications
                ? null
                : () => state.loadNotifications(),
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => context.read<AppState>().loadNotifications(),
        child: state.loadingNotifications && items.isEmpty
            ? const Center(child: CircularProgressIndicator())
            : state.notificationsError != null && state.notifications.isEmpty
            ? ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: [
                  const SizedBox(height: 100),
                  const Icon(
                    Icons.cloud_off_rounded,
                    size: 48,
                    color: AppColors.inkSoft,
                  ),
                  const SizedBox(height: 12),
                  Center(
                    child: Text(
                      state.notificationsError!,
                      textAlign: TextAlign.center,
                    ),
                  ),
                  Center(
                    child: TextButton.icon(
                      onPressed: () => state.loadNotifications(),
                      icon: const Icon(Icons.refresh_rounded),
                      label: const Text('Try again'),
                    ),
                  ),
                ],
              )
            : items.isEmpty
            ? ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: [
                  const SizedBox(height: 110),
                  const Icon(
                    Icons.campaign_outlined,
                    size: 48,
                    color: AppColors.inkSoft,
                  ),
                  const SizedBox(height: 12),
                  Center(
                    child: Text(
                      state.notificationPreferences['inAppEnabled'] == false
                          ? 'In-app alerts are turned off'
                          : 'No notices yet',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Center(
                    child: Text(
                      state.notificationPreferences['inAppEnabled'] == false
                          ? 'Turn alerts back on in notification settings.'
                          : 'Pull down to refresh.',
                      style: const TextStyle(color: AppColors.inkSoft),
                    ),
                  ),
                ],
              )
            : ListView.separated(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(16),
                itemCount: items.length,
                separatorBuilder: (_, _) => const SizedBox(height: 8),
                itemBuilder: (context, index) {
                  final item = items[index];
                  return SectionCard(
                    onTap: () => _open(item),
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          item.isRead
                              ? Icons.campaign_outlined
                              : Icons.campaign_rounded,
                          color: item.isRead
                              ? AppColors.inkSoft
                              : AppColors.primary,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                item.title,
                                style: TextStyle(
                                  fontWeight: item.isRead
                                      ? FontWeight.w600
                                      : FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                item.message,
                                maxLines: 4,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                '${_label(item)} · ${item.createdAt.toLocal()}',
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (!item.isRead)
                          const Icon(
                            Icons.circle,
                            size: 8,
                            color: AppColors.primary,
                          ),
                      ],
                    ),
                  );
                },
              ),
      ),
    );
  }
}
