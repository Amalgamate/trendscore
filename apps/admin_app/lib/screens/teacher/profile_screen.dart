import 'package:local_auth/local_auth.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Tutor profile: personal info, assignments, preferences, sign out.
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  bool _biometrics = false;

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final user = state.session!;

    return SafeArea(
      bottom: false,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          StaggerIn(
            child: SectionCard(
              child: Column(
                children: [
                  InitialsAvatar(
                    initials: user.initials,
                    size: 76,
                    colorSeed: user.email,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    user.name,
                    style: const TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink),
                  ),
                  Text(
                    user.email,
                    style:
                        const TextStyle(fontSize: 13, color: AppColors.inkSoft),
                  ),
                  const SizedBox(height: 8),
                  PillBadge(
                    label: user.title,
                    color: AppColors.teal,
                    icon: Icons.menu_book_rounded,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          StaggerIn(
            delay: const Duration(milliseconds: 90),
            child: SectionCard(
              title: 'Staff details',
              child: Column(
                children: const [
                  _InfoRow(label: 'Staff number', value: 'TS/TCH/0417'),
                  _InfoRow(label: 'TSC number', value: '884217'),
                  _InfoRow(label: 'Subjects', value: 'Mathematics'),
                  _InfoRow(
                      label: 'Classes',
                      value: 'G7 Blue • G7 East • G8 Blue'),
                  _InfoRow(label: 'Punctuality', value: '96% • Excellent'),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          StaggerIn(
            delay: const Duration(milliseconds: 160),
            child: SectionCard(
              title: 'Preferences',
              child: Column(
                children: [
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Biometric quick unlock',
                        style: TextStyle(
                            fontSize: 14, fontWeight: FontWeight.w600)),
                    subtitle: const Text('Fingerprint / Face ID instant unlock',
                        style: TextStyle(
                            fontSize: 11.5, color: AppColors.inkSoft)),
                    value: _biometrics,
                    onChanged: (v) async {
                      if (v) {
                        final auth = LocalAuthentication();
                        final canCheck = await auth.canCheckBiometrics;
                        final isDeviceSupported = await auth.isDeviceSupported();
                        if (!canCheck && !isDeviceSupported) {
                          if (context.mounted) {
                            showAppSnack(context, 'Biometrics not supported on this device', error: true);
                          }
                          return;
                        }
                        try {
                          final didAuth = await auth.authenticate(
                            localizedReason: 'Scan your fingerprint or face to enable quick unlock',
                            biometricOnly: true,
                          );
                          if (didAuth) {
                            final prefs = await SharedPreferences.getInstance();
                            await prefs.setBool('ts_biometrics_enabled', true);
                            setState(() => _biometrics = true);
                            if (context.mounted) {
                              showAppSnack(context, 'Biometric unlock enabled successfully');
                            }
                          }
                        } catch (e) {
                          if (context.mounted) {
                            showAppSnack(context, 'Biometric authentication error: $e', error: true);
                          }
                        }
                      } else {
                        final prefs = await SharedPreferences.getInstance();
                        await prefs.setBool('ts_biometrics_enabled', false);
                        setState(() => _biometrics = false);
                        if (context.mounted) {
                          showAppSnack(context, 'Biometric unlock disabled');
                        }
                      }
                    },
                  ),
                  const Divider(),
                  _ActionTile(
                    icon: Icons.menu_book_rounded,
                    label: 'My schemes of work',
                    onTap: () =>
                        showSchemesSheet(context),
                  ),
                  const Divider(),
                  _ActionTile(
                    icon: Icons.logout_rounded,
                    color: AppColors.danger,
                    label: 'Sign out',
                    onTap: () => context.read<AppState>().signOut(),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          const Center(
            child: Text(
              'TrendSCORE Mobile • Release v0.1',
              style: TextStyle(fontSize: 11.5, color: AppColors.inkSoft),
            ),
          ),
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 130,
            child: Text(label,
                style:
                    const TextStyle(fontSize: 12.5, color: AppColors.inkSoft)),
          ),
          Expanded(
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink),
            ),
          ),
        ],
      ),
    );
  }
}

class _ActionTile extends StatelessWidget {
  const _ActionTile(
      {required this.icon,
      required this.label,
      required this.onTap,
      this.color});

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? AppColors.ink;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            Icon(icon, size: 19, color: c),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                label,
                style:
                    TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: c),
              ),
            ),
            const Icon(Icons.chevron_right_rounded,
                size: 19, color: AppColors.inkSoft),
          ],
        ),
      ),
    );
  }
}


/// Schemes of Work bottom sheet for the teacher profile.
void showSchemesSheet(BuildContext context) {
  final state = context.read<AppState>();
  state.loadSchemes();
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => ChangeNotifierProvider.value(
      value: state,
      child: const _SchemesSheet(),
    ),
  );
}

class _SchemesSheet extends StatelessWidget {
  const _SchemesSheet();

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final schemes = state.schemes;
    final loading = state.loadingSchemes;
    final error = state.schemesError;

    return DraggableScrollableSheet(
      initialChildSize: 0.75,
      maxChildSize: 0.95,
      minChildSize: 0.4,
      builder: (_, sc) => Container(
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: Column(
          children: [
          Center(
            child: Container(
              width: 40, height: 4,
              margin: const EdgeInsets.only(bottom: 4),
              decoration: BoxDecoration(
                color: AppColors.cardBorder,
                borderRadius: BorderRadius.circular(99),
              ),
            ),
          ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Row(
                children: [
                  const Icon(Icons.menu_book_rounded,
                      color: AppColors.primary, size: 22),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text('Schemes of Work',
                        style: TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink)),
                  ),
                  if (loading)
                    const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2)),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: loading && schemes.isEmpty
                  ? const Center(child: CircularProgressIndicator())
                  : error != null && schemes.isEmpty
                      ? Center(
                          child: Text(error,
                              style: const TextStyle(color: AppColors.danger)))
                      : schemes.isEmpty
                          ? const Center(
                              child: Text('No schemes of work found',
                                  style:
                                      TextStyle(color: AppColors.inkSoft)))
                          : ListView.separated(
                              controller: sc,
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 16, vertical: 12),
                              itemCount: schemes.length,
                              separatorBuilder: (_, index) =>
                                  const SizedBox(height: 10),
                              itemBuilder: (_, i) {
                                final s = schemes[i];
                                final pct = s.progress;
                                return Container(
                                  padding: const EdgeInsets.all(14),
                                  decoration: BoxDecoration(
                                    color: AppColors.scaffold,
                                    borderRadius: BorderRadius.circular(12),
                                    border: Border.all(
                                        color: AppColors.cardBorder, width: 0.8),
                                  ),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(s.title,
                                          style: const TextStyle(
                                              fontSize: 14,
                                              fontWeight: FontWeight.w700,
                                              color: AppColors.ink)),
                                      const SizedBox(height: 4),
                                      Text(
                                          '${s.subject}  ·  ${s.grade}  ·  Term ${s.term}, ${s.year}',
                                          style: const TextStyle(
                                              fontSize: 12,
                                              color: AppColors.inkSoft)),
                                      const SizedBox(height: 10),
                                      ClipRRect(
                                        borderRadius:
                                            BorderRadius.circular(4),
                                        child: LinearProgressIndicator(
                                          value: pct,
                                          backgroundColor: AppColors.cardBorder,
                                          color: pct >= 1.0
                                              ? AppColors.teal
                                              : AppColors.primary,
                                          minHeight: 5,
                                        ),
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                          '${s.completedTopics}/${s.totalTopics} topics complete  (${(pct * 100).round()}%)',
                                          style: const TextStyle(
                                              fontSize: 11,
                                              color: AppColors.inkSoft)),
                                    ],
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

