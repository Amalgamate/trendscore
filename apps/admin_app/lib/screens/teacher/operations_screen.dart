import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import '../admin/inbox_screen.dart';
import '../admin/staff_notices_screen.dart';
import '../admin/notification_settings_screen.dart';
import '../teacher/assessment_screen.dart';
import '../teacher/clock_in_screen.dart';
import '../teacher/profile_screen.dart';

/// One place for the teacher's less frequent tools, keeping the main tabs
/// focused on the teaching day, timetable, and class register.
class TeacherOperationsScreen extends StatelessWidget {
  const TeacherOperationsScreen({super.key});

  void _open(BuildContext context, Widget screen) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => screen));
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final clockText = state.isClockedIn ? 'Clock out' : 'Clock in';
    final clockDetail = state.isClockedIn
        ? 'On duty since ${state.clockedInAt == null ? 'today' : formatTimeOfDay(state.clockedInAt!)}'
        : 'Record your arrival';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Operations'),
        actions: const [NotificationBellButton(), SizedBox(width: 8)],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 0, 4, 16),
            child: Text(
              'Your teaching tools, all in one place.',
              style: const TextStyle(color: AppColors.inkSoft, fontSize: 13),
            ),
          ),
          _OperationTile(
            icon: state.isClockedIn
                ? Icons.logout_rounded
                : Icons.login_rounded,
            title: clockText,
            detail: clockDetail,
            color: state.isClockedIn ? AppColors.teal : AppColors.primary,
            onTap: () => _open(context, const ClockInScreen()),
          ),
          const SizedBox(height: 10),
          _OperationTile(
            icon: Icons.assessment_rounded,
            title: 'Assessment & scores',
            detail: 'Enter marks and review your class assessment results',
            color: AppColors.violet,
            onTap: () => _open(context, const AssessmentScreen()),
          ),
          const SizedBox(height: 10),
          _OperationTile(
            icon: Icons.inbox_rounded,
            title: 'Inbox',
            detail: 'Messages and conversations',
            color: AppColors.primarySoft,
            onTap: () => _open(context, const InboxScreen()),
          ),
          const SizedBox(height: 10),
          _OperationTile(
            icon: Icons.campaign_rounded,
            title: 'Notices',
            detail: 'School announcements and updates',
            color: AppColors.amber,
            onTap: () => _open(context, const StaffNoticesScreen()),
          ),
          const SizedBox(height: 10),
          _OperationTile(
            icon: Icons.notifications_active_outlined,
            title: 'Notification settings',
            detail: 'Choose which school alerts reach you',
            color: AppColors.teal,
            onTap: () => _open(context, const NotificationSettingsScreen()),
          ),
          const SizedBox(height: 10),
          _OperationTile(
            icon: Icons.person_outline_rounded,
            title: 'Profile',
            detail: 'Your account and contact details',
            color: AppColors.inkSoft,
            onTap: () => _open(context, const ProfileScreen()),
          ),
        ],
      ),
    );
  }
}

class _OperationTile extends StatelessWidget {
  const _OperationTile({
    required this.icon,
    required this.title,
    required this.detail,
    required this.color,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String detail;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => SectionCard(
    onTap: onTap,
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
    child: Row(
      children: [
        Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(
            color: color.withValues(alpha: 0.1),
            shape: BoxShape.circle,
          ),
          child: Icon(icon, color: color, size: 22),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontWeight: FontWeight.w800,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                detail,
                style: const TextStyle(fontSize: 12, color: AppColors.inkSoft),
              ),
            ],
          ),
        ),
        const Icon(Icons.chevron_right_rounded, color: AppColors.inkSoft),
      ],
    ),
  );
}
