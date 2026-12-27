import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/repositories/platform_console_repository.dart';
import '../../models/platform_school.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import '../../widgets/role_bottom_navigation.dart';
import '../admin/more_screen.dart';
import '../admin/staff_screen.dart';
import '../admin/inbox_screen.dart';

/// Super Admin Shell: Multi-School Platform Command Centre.
/// Supports platform visibility, live school-switching, and user impersonation.
class SuperAdminShell extends StatefulWidget {
  const SuperAdminShell({super.key});

  @override
  State<SuperAdminShell> createState() => _SuperAdminShellState();
}

class _SuperAdminShellState extends State<SuperAdminShell> {
  int _index = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadLearnerCount();
    });
  }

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
                _SuperAdminDashboard(onNavigate: goTo),
                const _SuperAdminSchoolsView(),
                const StaffScreen(),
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
        labels: const ['Platform', 'Schools', 'Staff', 'Operations', 'Inbox'],
        icons: const [
          Icon(Icons.dashboard_outlined),
          Icon(Icons.domain_outlined),
          Icon(Icons.people_alt_outlined),
          Icon(Icons.tune_outlined),
          InboxMenuIcon(),
        ],
        selectedIcons: const [
          Icon(Icons.dashboard_rounded),
          Icon(Icons.domain_rounded),
          Icon(Icons.people_alt_rounded),
          Icon(Icons.tune_rounded),
          Icon(Icons.inbox_rounded),
        ],
        colors: const [
          AppColors.primarySoft,
          AppColors.teal,
          AppColors.violet,
          AppColors.amber,
          AppColors.teal,
        ],
      ),
    );
  }
}

class _SuperAdminDashboard extends StatelessWidget {
  const _SuperAdminDashboard({required this.onNavigate});

  final ValueChanged<int> onNavigate;

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final user = state.session!;
    final school = state.school;
    final hour = DateTime.now().hour;

    return Scaffold(
      appBar: AppBar(
        title: school == null
            ? Image.asset(
                'assets/auth/trendscore-logo.png',
                height: 34,
                fit: BoxFit.contain,
                semanticLabel: 'TrendSCORE',
              )
            : Text(school.name, maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          const NotificationBellButton(),
          Padding(
            padding: const EdgeInsets.only(right: 16, left: 8),
            child: InitialsAvatar(
              initials: user.initials,
              size: 17,
              colorSeed: user.email,
            ),
          ),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          await Future.wait([
            state.loadDashboard(),
            state.loadLearnerCount(),
            state.loadStaffDirectory(),
            state.loadLiveFeed(),
          ]);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 12, 4, 22),
              child: Text(
                '${hour < 12
                    ? 'Good morning'
                    : hour < 17
                    ? 'Good afternoon'
                    : 'Good evening'}, ${user.name.trim().split(RegExp(r'\s+')).first} ${hour < 12
                    ? '🌅'
                    : hour < 17
                    ? '☀️'
                    : '🌙'}',
                style: const TextStyle(
                  fontSize: 23,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.4,
                  color: AppColors.ink,
                ),
              ),
            ),
            const SizedBox(height: 16),

            // ─── Super Admin Actions ───
            SectionCard(
              title: 'Privileged Controls',
              child: Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        side: const BorderSide(color: AppColors.cardBorder),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      onPressed: () => onNavigate(1),
                      icon: const Icon(
                        Icons.domain_rounded,
                        size: 18,
                        color: AppColors.primary,
                      ),
                      label: const Text(
                        'Switch School',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        side: const BorderSide(color: AppColors.cardBorder),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      onPressed: () => showImpersonationSheet(context),
                      icon: const Icon(
                        Icons.switch_account_rounded,
                        size: 18,
                        color: AppColors.teal,
                      ),
                      label: const Text(
                        'Impersonate',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // ─── Platform Health & Context Metrics ───
            SectionCard(
              title: 'Operating Context Metrics',
              trailing: PillBadge(
                label: school?.subdomain ?? 'Live',
                color: AppColors.teal,
              ),
              child: Column(
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: MetricTile(
                          label: 'Total Scholars',
                          value:
                              state.loadingLearnerCount &&
                                  state.learnerCount == null
                              ? '…'
                              : state.learnerCountError != null &&
                                    state.learnerCount == null
                              ? '—'
                              : '${state.totalLearners}',
                          icon: Icons.groups_rounded,
                          color: AppColors.primary,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: MetricTile(
                          label: 'Staff Members',
                          value: '${state.totalStaff}',
                          icon: Icons.badge_rounded,
                          color: AppColors.violet,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: MetricTile(
                          label: 'On-Duty Now',
                          value: '${state.onDutyNow}',
                          icon: Icons.schedule_rounded,
                          color: AppColors.teal,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: MetricTile(
                          label: 'Pending Leaves',
                          value: '${state.pendingLeaveCount}',
                          icon: Icons.pending_actions_rounded,
                          color: AppColors.amber,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            if (state.learnerCountError != null &&
                state.learnerCount == null) ...[
              const SizedBox(height: 8),
              Text(
                'Scholar count unavailable: ${state.learnerCountError}',
                style: const TextStyle(color: AppColors.danger, fontSize: 12),
              ),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: state.loadingLearnerCount
                      ? null
                      : state.loadLearnerCount,
                  icon: const Icon(Icons.refresh_rounded, size: 16),
                  label: const Text('Retry scholar count'),
                ),
              ),
            ],
            const SizedBox(height: 80),
          ],
        ),
      ),
    );
  }
}

class _SuperAdminSchoolsView extends StatefulWidget {
  const _SuperAdminSchoolsView();

  @override
  State<_SuperAdminSchoolsView> createState() => _SuperAdminSchoolsViewState();
}

class _SuperAdminSchoolsViewState extends State<_SuperAdminSchoolsView> {
  final _searchCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _console = PlatformConsoleRepository();
  List<PlatformSchool> _schools = [];
  bool _loading = false;
  bool _signedIn = false;
  String? _loadError;
  String? _actingSchoolId;

  @override
  void initState() {
    super.initState();
    _checkSession();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _checkSession() async {
    final signedIn = await _console.hasSession;
    if (!mounted) return;
    setState(() => _signedIn = signedIn);
    if (signedIn) await _load();
  }

  Future<void> _signIn() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      await _console.login(_emailCtrl.text.trim(), _passwordCtrl.text);
      if (mounted) setState(() => _signedIn = true);
      await _load();
      _passwordCtrl.clear();
    } catch (error) {
      if (mounted) setState(() => _loadError = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _load() async {
    if (mounted) {
      setState(() {
        _loading = true;
        _loadError = null;
      });
    }
    try {
      final list = await _console.listSchools();
      if (mounted) setState(() => _schools = list);
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadError = e.toString();
          _signedIn = false;
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _action(PlatformSchool school, String action) async {
    setState(() => _actingSchoolId = school.id);
    try {
      await _console.lifecycleAction(school.composeProject, action);
      await _load();
      if (mounted) {
        showAppSnack(
          context,
          action == 'pause'
              ? '${school.name} paused'
              : action == 'resume'
              ? '${school.name} resumed'
              : '${school.name} restarted',
        );
      }
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString());
    } finally {
      if (mounted) setState(() => _actingSchoolId = null);
    }
  }

  Future<void> _decommission(PlatformSchool school) async {
    final confirmCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Decommission school?'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('This stops and removes the containers for ${school.name}.'),
            const SizedBox(height: 8),
            const Text(
              'Its database and uploaded files remain in Docker volumes for recovery. This removes the running deployment, not its retained data.',
              style: TextStyle(color: AppColors.inkSoft),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: confirmCtrl,
              decoration: InputDecoration(
                labelText: 'Type ${school.name} to confirm',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(
              dialogContext,
              confirmCtrl.text.trim() == school.name,
            ),
            child: const Text('Decommission'),
          ),
        ],
      ),
    );
    final confirmName = confirmCtrl.text.trim();
    confirmCtrl.dispose();
    if (confirmed != true) {
      if (mounted && confirmName.isNotEmpty && confirmName != school.name) {
        showAppSnack(context, 'School name did not match. No changes made.');
      }
      return;
    }

    setState(() => _actingSchoolId = school.id);
    try {
      await _console.decommission(school.id, school.name);
      await _load();
      if (mounted) {
        showAppSnack(
          context,
          '${school.name} decommissioned; data volumes retained',
        );
      }
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString());
    } finally {
      if (mounted) setState(() => _actingSchoolId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final currentDomain = state.school?.host.toLowerCase() ?? '';

    final filtered = _schools.where((s) {
      final q = _searchCtrl.text.trim().toLowerCase();
      if (q.isEmpty) return true;
      return s.name.toLowerCase().contains(q) ||
          s.domain.toLowerCase().contains(q) ||
          s.status.toLowerCase().contains(q);
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('School Deployments'),
        actions: [
          if (_signedIn)
            IconButton(
              icon: const Icon(Icons.refresh_rounded),
              tooltip: 'Refresh directory',
              onPressed: _load,
            ),
          if (_signedIn)
            IconButton(
              icon: const Icon(Icons.logout_rounded),
              tooltip: 'Sign out of Platform Console',
              onPressed: () async {
                await _console.logout();
                if (mounted) {
                  setState(() {
                    _signedIn = false;
                    _schools = [];
                  });
                }
              },
            ),
        ],
      ),
      body: !_signedIn
          ? _buildConsoleSignIn()
          : Column(
              children: [
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: TextField(
                    controller: _searchCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      hintText:
                          'Search all schools by name, domain, or status...',
                      prefixIcon: Icon(Icons.search_rounded),
                    ),
                  ),
                ),
                if (_schools.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                    child: Row(
                      children: [
                        _countChip('Total', _schools.length, AppColors.primary),
                        const SizedBox(width: 8),
                        _countChip(
                          'Paused',
                          _schools.where((s) => s.paused).length,
                          Colors.orange,
                        ),
                        const SizedBox(width: 8),
                        _countChip(
                          'Archived',
                          _schools.where((s) => s.archived).length,
                          AppColors.inkSoft,
                        ),
                      ],
                    ),
                  ),
                Expanded(
                  child: _loading
                      ? const Padding(
                          padding: EdgeInsets.symmetric(horizontal: 16),
                          child: SkeletonList(count: 6),
                        )
                      : _loadError != null
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.cloud_off_rounded,
                                  size: 44,
                                  color: AppColors.inkSoft,
                                ),
                                const SizedBox(height: 12),
                                const Text(
                                  'Could not load the school directory',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.ink,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  _loadError!,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                    color: AppColors.inkSoft,
                                  ),
                                ),
                                const SizedBox(height: 12),
                                TextButton.icon(
                                  onPressed: _load,
                                  icon: const Icon(Icons.refresh_rounded),
                                  label: const Text('Try again'),
                                ),
                              ],
                            ),
                          ),
                        )
                      : filtered.isEmpty
                      ? Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(
                                Icons.domain_disabled_rounded,
                                size: 48,
                                color: AppColors.inkSoft,
                              ),
                              const SizedBox(height: 12),
                              const Text(
                                'No school deployments found',
                                style: TextStyle(
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.ink,
                                ),
                              ),
                              const SizedBox(height: 4),
                              TextButton.icon(
                                onPressed: _load,
                                icon: const Icon(Icons.refresh_rounded),
                                label: const Text('Refresh directory'),
                              ),
                            ],
                          ),
                        )
                      : ListView.separated(
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                          itemCount: filtered.length,
                          separatorBuilder: (context, index) =>
                              const SizedBox(height: 10),
                          itemBuilder: (context, i) {
                            final s = filtered[i];
                            final isCurrent =
                                s.domain.toLowerCase() == currentDomain;
                            final busy = _actingSchoolId == s.id;

                            return Container(
                              decoration: BoxDecoration(
                                color: isCurrent
                                    ? AppColors.primary.withValues(alpha: 0.04)
                                    : Colors.white,
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(
                                  color: isCurrent
                                      ? AppColors.primary
                                      : AppColors.cardBorder,
                                  width: isCurrent ? 1.5 : 1,
                                ),
                              ),
                              child: ExpansionTile(
                                leading: InitialsAvatar(
                                  initials: s.name.isNotEmpty
                                      ? s.name.substring(0, 1).toUpperCase()
                                      : 'S',
                                  size: 42,
                                  colorSeed: s.id,
                                ),
                                title: Text(
                                  s.name,
                                  style: const TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.ink,
                                  ),
                                ),
                                subtitle: Text('${s.domain} · ${s.status}'),
                                trailing: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    if (busy)
                                      const SizedBox(
                                        width: 20,
                                        height: 20,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                        ),
                                      )
                                    else
                                      PopupMenuButton<String>(
                                        tooltip: 'School controls',
                                        onSelected: s.archived
                                            ? null
                                            : (action) {
                                                if (action == 'decommission') {
                                                  _decommission(s);
                                                } else {
                                                  _action(s, action);
                                                }
                                              },
                                        itemBuilder: (_) => [
                                          if (!s.archived)
                                            PopupMenuItem(
                                              value: s.paused
                                                  ? 'resume'
                                                  : 'pause',
                                              child: Text(
                                                s.paused
                                                    ? 'Resume school'
                                                    : 'Pause school',
                                              ),
                                            ),
                                          if (!s.archived)
                                            const PopupMenuItem(
                                              value: 'restart',
                                              child: Text('Restart services'),
                                            ),
                                          if (!s.archived)
                                            const PopupMenuItem(
                                              value: 'decommission',
                                              child: Text('Decommission…'),
                                            ),
                                        ],
                                      ),
                                  ],
                                ),
                                childrenPadding: const EdgeInsets.fromLTRB(
                                  16,
                                  0,
                                  16,
                                  16,
                                ),
                                children: [
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      _detailChip('Tier', s.tier),
                                      _detailChip('Deployment', s.kind),
                                      _detailChip(
                                        'Containers',
                                        '${s.runningContainers}/${s.containers} running',
                                      ),
                                      _detailChip(
                                        'Storage',
                                        '${s.storageGb.toStringAsFixed(1)} GB',
                                      ),
                                      if (s.version != null)
                                        _detailChip('Version', s.version!),
                                      if (s.created != null)
                                        _detailChip('Created', s.created!),
                                      _detailChip(
                                        'Source',
                                        s.discovered
                                            ? 'Runtime discovery'
                                            : 'Deployment manifest',
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 12),
                                  Row(
                                    children: [
                                      Expanded(
                                        child: OutlinedButton.icon(
                                          onPressed:
                                              isCurrent || s.domain.isEmpty
                                              ? null
                                              : () async {
                                                  final host = s.domain
                                                      .replaceFirst(
                                                        RegExp(r'^https?://'),
                                                        '',
                                                      )
                                                      .replaceAll(
                                                        RegExp(r'/+$'),
                                                        '',
                                                      );
                                                  await state
                                                      .switchSchoolContext(
                                                        'https://$host/api',
                                                      );
                                                  if (context.mounted) {
                                                    showAppSnack(
                                                      context,
                                                      'Switched to ${s.name}',
                                                    );
                                                  }
                                                },
                                          icon: const Icon(
                                            Icons.switch_account_rounded,
                                          ),
                                          label: Text(
                                            isCurrent
                                                ? 'Current school'
                                                : 'Switch into school',
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
    );
  }

  Widget _buildConsoleSignIn() => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Icon(
                  Icons.admin_panel_settings_rounded,
                  size: 42,
                  color: AppColors.primary,
                ),
                const SizedBox(height: 12),
                const Text(
                  'Platform Console sign in',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 6),
                const Text(
                  'Use your Platform Console account to view and manage production school deployments.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: AppColors.inkSoft),
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: _emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.username],
                  decoration: const InputDecoration(labelText: 'Console email'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _passwordCtrl,
                  obscureText: true,
                  autofillHints: const [AutofillHints.password],
                  onSubmitted: (_) => _signIn(),
                  decoration: const InputDecoration(
                    labelText: 'Console password',
                  ),
                ),
                if (_loadError != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    _loadError!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                ],
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: _loading ? null : _signIn,
                  child: _loading
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Sign in securely'),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );

  Widget _countChip(String label, int value, Color color) => Expanded(
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        '$label  $value',
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w700,
          color: color,
        ),
        textAlign: TextAlign.center,
      ),
    ),
  );

  Widget _detailChip(String label, String value) => Chip(
    visualDensity: VisualDensity.compact,
    label: Text('$label: $value', style: const TextStyle(fontSize: 11.5)),
  );
}

class MetricTile extends StatelessWidget {
  const MetricTile({
    super.key,
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
  });

  final String label;
  final String value;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.05),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: color.withValues(alpha: 0.15)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(6),
                decoration: BoxDecoration(
                  color: color.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Icon(icon, color: color, size: 18),
              ),
              const Spacer(),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            value,
            style: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: AppColors.inkSoft,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}
