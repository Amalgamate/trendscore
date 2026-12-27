import 'package:url_launcher/url_launcher.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Admin scholar directory: search, filter, add, and profile detail.
class LearnersScreen extends StatefulWidget {
  const LearnersScreen({super.key});

  @override
  State<LearnersScreen> createState() => _LearnersScreenState();
}

class _LearnersScreenState extends State<LearnersScreen> {
  final _search = TextEditingController();
  String _gender = 'All';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadLearners();
    });
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final query = _search.text.toLowerCase().trim();
    final allLearners = state.learners;
    final learners = allLearners.where((l) {
      final matchesQuery =
          query.isEmpty ||
          l.name.toLowerCase().contains(query) ||
          l.admissionNo.toLowerCase().contains(query);
      final matchesGender = _gender == 'All' || l.gender == _gender;
      return matchesQuery && matchesGender;
    }).toList();

    return SafeArea(
      bottom: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 18, 16, 12),
            child: Row(
              children: [
                Expanded(
                  child: Row(
                    children: [
                      const Text(
                        'Scholars',
                        style: TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink,
                          letterSpacing: -0.4,
                        ),
                      ),
                      const SizedBox(width: 8),
                      PillBadge(
                        label: state.loadingLearners
                            ? 'Syncing...'
                            : '${state.learners.length} enrolled',
                        color: AppColors.primary,
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: state.loadingLearners
                      ? null
                      : () => context.read<AppState>().loadLearners(),
                  icon: const Icon(Icons.refresh_rounded, size: 21),
                  tooltip: 'Refresh list',
                ),
                const SizedBox(width: 4),
                IconButton.filledTonal(
                  onPressed: () => _showAddLearnerSheet(context),
                  icon: const Icon(Icons.person_add_alt_1_rounded, size: 21),
                  tooltip: 'Enroll scholar',
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: TextField(
              controller: _search,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                hintText: 'Search name or admission number...',
                prefixIcon: const Icon(Icons.search_rounded, size: 21),
                suffixIcon: _search.text.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.clear_rounded, size: 18),
                        onPressed: () {
                          _search.clear();
                          setState(() {});
                        },
                      )
                    : null,
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            child: Row(
              children: ['All', 'M', 'F'].map((g) {
                final selected = _gender == g;
                final label = g == 'M' ? 'Boys' : (g == 'F' ? 'Girls' : 'All');
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: GestureDetector(
                    onTap: () => setState(() => _gender = g),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 200),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 7,
                      ),
                      decoration: BoxDecoration(
                        color: selected ? AppColors.primary : Colors.white,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(
                          color: selected
                              ? AppColors.primary
                              : AppColors.cardBorder,
                        ),
                      ),
                      child: Text(
                        label,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: selected ? Colors.white : AppColors.inkSoft,
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(child: _buildListContent(context, state, learners)),
        ],
      ),
    );
  }

  Widget _buildListContent(
    BuildContext context,
    AppState state,
    List<Learner> learners,
  ) {
    if (state.loadingLearners && state.learners.isEmpty) {
      return const SingleChildScrollView(
        physics: NeverScrollableScrollPhysics(),
        child: SkeletonList(count: 8),
      );
    }

    if (state.learnersError != null && state.learners.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.1),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.cloud_off_rounded,
                  color: AppColors.danger,
                  size: 36,
                ),
              ),
              const SizedBox(height: 16),
              const Text(
                'Unable to load scholars',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                state.learnersError!,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
              ),
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: () => context.read<AppState>().loadLearners(),
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Try again'),
              ),
            ],
          ),
        ),
      );
    }

    if (learners.isEmpty) {
      return RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () => context.read<AppState>().loadLearners(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(32),
          children: [
            const SizedBox(height: 40),
            Center(
              child: Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.08),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.groups_outlined,
                  size: 44,
                  color: AppColors.primary,
                ),
              ),
            ),
            const SizedBox(height: 18),
            Center(
              child: Text(
                _search.text.isNotEmpty
                    ? 'No scholars matching "${_search.text}"'
                    : 'No scholars registered yet',
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
            ),
            const SizedBox(height: 8),
            Center(
              child: Text(
                _search.text.isNotEmpty
                    ? 'Check spelling or clear the filter.'
                    : 'Enroll scholars to start tracking attendance, academics and fee balances.',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
              ),
            ),
            const SizedBox(height: 20),
            Center(
              child: ElevatedButton.icon(
                onPressed: () => _showAddLearnerSheet(context),
                icon: const Icon(Icons.person_add_alt_1_rounded, size: 18),
                label: const Text('Enroll scholar'),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () => context.read<AppState>().loadLearners(),
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        itemCount: learners.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (context, i) {
          final l = learners[i];
          return StaggerIn(
            delay: Duration(milliseconds: (20 * i).clamp(0, 300)),
            offset: const Offset(0.04, 0.04),
            child: SectionCard(
              padding: const EdgeInsets.all(13),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => LearnerDetailScreen(learner: l),
                ),
              ),
              child: Row(
                children: [
                  Hero(
                    tag: 'learner-${l.id}',
                    child: InitialsAvatar(
                      initials: l.initials,
                      colorSeed: l.id,
                      size: 42,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l.name,
                          style: const TextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                          ),
                        ),
                        Text(
                          '${l.admissionNo} • ${l.className.isEmpty ? "Unassigned" : l.className}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ],
                    ),
                  ),
                  PillBadge(
                    label: '${l.attendanceRate.toStringAsFixed(0)}% att.',
                    color: l.attendanceRate >= 90
                        ? AppColors.success
                        : l.attendanceRate >= 80
                        ? AppColors.amber
                        : AppColors.danger,
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Learner profile detail with quick actions.
class LearnerDetailScreen extends StatelessWidget {
  const LearnerDetailScreen({super.key, required this.learner});

  final Learner learner;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(learner.name)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          StaggerIn(
            child: SectionCard(
              child: Column(
                children: [
                  Hero(
                    tag: 'learner-${learner.id}',
                    child: InitialsAvatar(
                      initials: learner.initials,
                      colorSeed: learner.id,
                      size: 72,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    learner.name,
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${learner.admissionNo} • ${learner.className.isEmpty ? "Unassigned" : learner.className}',
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.inkSoft,
                    ),
                  ),
                  const SizedBox(height: 12),
                  PillBadge(
                    label: learner.gender == 'M' ? 'Boy' : 'Girl',
                    color: AppColors.teal,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          StaggerIn(
            delay: const Duration(milliseconds: 80),
            child: Row(
              children: [
                Expanded(
                  child: _MetricBox(
                    label: 'Attendance',
                    value: '${learner.attendanceRate.toStringAsFixed(0)}%',
                    color: learner.attendanceRate >= 90
                        ? AppColors.success
                        : AppColors.amber,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _MetricBox(
                    label: 'Average score',
                    value: '${learner.averageScore.toStringAsFixed(0)}%',
                    color: AppColors.primary,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _MetricBox(
                    label: 'Fee balance',
                    value: formatKes(learner.feeBalance),
                    color: learner.feeBalance == 0
                        ? AppColors.success
                        : AppColors.danger,
                  ),
                ),
              ],
            ),
          ),
          StaggerIn(
            delay: const Duration(milliseconds: 150),
            child: SectionCard(
              title: 'Quick actions',
              child: Column(
                children: [
                  _ActionRow(
                    icon: Icons.phone_rounded,
                    color: AppColors.violet,
                    label: learner.guardianPhone.isNotEmpty
                        ? 'Call guardian (${learner.guardianPhone})'
                        : 'Call guardian',
                    onTap: () async {
                      final p = learner.guardianPhone.trim();
                      if (p.isNotEmpty) {
                        final uri = Uri.parse('tel:$p');
                        if (await canLaunchUrl(uri)) {
                          await launchUrl(uri);
                        } else {
                          if (context.mounted) {
                            showAppSnack(
                              context,
                              'No phone app is available on this device.',
                              error: true,
                            );
                          }
                        }
                      } else {
                        showAppSnack(
                          context,
                          'No registered guardian phone for ${learner.name}',
                        );
                      }
                    },
                  ),
                  const Divider(height: 20),
                  _ActionRow(
                    icon: Icons.message_rounded,
                    color: AppColors.teal,
                    label: 'SMS guardian',
                    onTap: () async {
                      final p = learner.guardianPhone.trim();
                      if (p.isNotEmpty) {
                        final uri = Uri.parse('sms:$p');
                        if (await canLaunchUrl(uri)) {
                          await launchUrl(uri);
                        } else {
                          if (context.mounted) {
                            showAppSnack(
                              context,
                              'No SMS app is available on this device.',
                              error: true,
                            );
                          }
                        }
                      } else {
                        showAppSnack(
                          context,
                          'No registered guardian phone for ${learner.name}',
                        );
                      }
                    },
                  ),
                  const Divider(height: 20),
                  _ActionRow(
                    icon: Icons.badge_rounded,
                    color: AppColors.amber,
                    label: 'View Student Digital ID',
                    onTap: () => _showStudentIdCard(context, learner),
                  ),
                  const Divider(height: 20),
                  _ActionRow(
                    icon: Icons.assessment_rounded,
                    color: AppColors.primary,
                    label: 'CBC Academic Assessment Summary',
                    onTap: () => _showAcademicSummary(context, learner),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }
}

class _MetricBox extends StatelessWidget {
  const _MetricBox({
    required this.label,
    required this.value,
    required this.color,
  });

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 8),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        children: [
          Text(
            value,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
          const SizedBox(height: 3),
          Text(
            label,
            style: const TextStyle(fontSize: 10.5, color: AppColors.inkSoft),
          ),
        ],
      ),
    );
  }
}

class _ActionRow extends StatelessWidget {
  const _ActionRow({
    required this.icon,
    required this.color,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final Color color;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(
          children: [
            Icon(icon, size: 19, color: color),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                label,
                style: const TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                ),
              ),
            ),
            const Icon(
              Icons.chevron_right_rounded,
              size: 19,
              color: AppColors.inkSoft,
            ),
          ],
        ),
      ),
    );
  }
}

Future<void> _showAddLearnerSheet(BuildContext context) {
  final name = TextEditingController();
  final admission = TextEditingController();
  var className = 'Grade 7 - Blue';
  var gender = 'M';
  var isSaving = false;

  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        20,
        20,
        20 + MediaQuery.of(ctx).viewInsets.bottom,
      ),
      child: StatefulBuilder(
        builder: (ctx, setSheet) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Enroll scholar',
              style: TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w800,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 16),
            AppTextField(
              controller: name,
              label: 'Full name',
              hint: 'Amina Yusuf',
            ),
            const SizedBox(height: 14),
            AppTextField(
              controller: admission,
              label: 'Admission no.',
              hint: 'TS-24-1099',
            ),
            const SizedBox(height: 14),
            const Text(
              'Class',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: ['Grade 7 - Blue', 'Grade 7 - East', 'Grade 8 - Blue']
                  .map(
                    (c) => ChoiceChip(
                      label: Text(c),
                      selected: className == c,
                      onSelected: isSaving
                          ? null
                          : (_) => setSheet(() => className = c),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                ChoiceChip(
                  label: const Text('Boy'),
                  selected: gender == 'M',
                  onSelected: isSaving
                      ? null
                      : (_) => setSheet(() => gender = 'M'),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: const Text('Girl'),
                  selected: gender == 'F',
                  onSelected: isSaving
                      ? null
                      : (_) => setSheet(() => gender = 'F'),
                ),
              ],
            ),
            const SizedBox(height: 20),
            PrimaryButton(
              label: 'Enroll scholar',
              icon: Icons.check_rounded,
              busy: isSaving,
              onTap: isSaving
                  ? null
                  : () async {
                      if (name.text.trim().isEmpty) {
                        showAppSnack(
                          ctx,
                          'Enter the scholar\'s name',
                          error: true,
                        );
                        return;
                      }
                      setSheet(() => isSaving = true);
                      try {
                        final parts = name.text.trim().split(RegExp(r'\s+'));
                        await context.read<AppState>().addLearner(
                          firstName: parts.first,
                          lastName: parts.length > 1
                              ? parts.skip(1).join(' ')
                              : '',
                          admissionNo: admission.text.trim().isEmpty
                              ? 'TS-24-${1100 + DateTime.now().millisecond}'
                              : admission.text.trim(),
                          grade: className,
                          gender: gender,
                        );
                        if (ctx.mounted) Navigator.pop(ctx);
                        if (context.mounted) {
                          showAppSnack(
                            context,
                            'Scholar enrolled successfully',
                          );
                          context.read<AppState>().loadDashboard();
                        }
                      } catch (e) {
                        if (ctx.mounted) {
                          setSheet(() => isSaving = false);
                          showAppSnack(
                            ctx,
                            e.toString().replaceFirst('Exception: ', ''),
                            error: true,
                          );
                        }
                      }
                    },
            ),
          ],
        ),
      ),
    ),
  );
}

void _showStudentIdCard(BuildContext context, Learner l) {
  showDialog(
    context: context,
    builder: (ctx) => Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      child: Padding(
        padding: const EdgeInsets.all(22),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(
                color: AppColors.primary,
                borderRadius: BorderRadius.circular(10),
              ),
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.school_rounded, color: Colors.white, size: 18),
                  SizedBox(width: 8),
                  Text(
                    'STUDENT IDENTIFICATION',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.8,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),
            InitialsAvatar(initials: l.initials, size: 70, colorSeed: l.name),
            const SizedBox(height: 14),
            Text(
              l.name,
              style: const TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w800,
                color: AppColors.ink,
              ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 4),
            Text(
              'Admission: ${l.admissionNo} · ${l.className}',
              style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.scaffold,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.cardBorder),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceAround,
                children: [
                  Column(
                    children: [
                      const Text(
                        'STATUS',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: AppColors.inkSoft,
                        ),
                      ),
                      const SizedBox(height: 4),
                      PillBadge(label: 'Active', color: AppColors.success),
                    ],
                  ),
                  Column(
                    children: [
                      const Text(
                        'ATTENDANCE',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: AppColors.inkSoft,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${l.attendanceRate.toStringAsFixed(0)}%',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 14,
                        ),
                      ),
                    ],
                  ),
                  Column(
                    children: [
                      const Text(
                        'GENDER',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: AppColors.inkSoft,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        l.gender,
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 14,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                minimumSize: const Size.fromHeight(46),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Close ID Card'),
            ),
          ],
        ),
      ),
    ),
  );
}

void _showAcademicSummary(BuildContext context, Learner l) {
  showModalBottomSheet(
    context: context,
    backgroundColor: Colors.transparent,
    builder: (ctx) => Container(
      padding: const EdgeInsets.fromLTRB(22, 14, 22, 24),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 4,
              margin: const EdgeInsets.only(bottom: 14),
              decoration: BoxDecoration(
                color: AppColors.cardBorder,
                borderRadius: BorderRadius.circular(99),
              ),
            ),
          ),
          Row(
            children: [
              InitialsAvatar(initials: l.initials, size: 44, colorSeed: l.name),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l.name,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    Text(
                      '${l.className} · Adm: ${l.admissionNo}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.inkSoft,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          const Text(
            'CBC FORMATIVE PROGRESSION',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: AppColors.inkSoft,
              letterSpacing: 0.8,
            ),
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.scaffold,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.cardBorder),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Overall Score',
                        style: TextStyle(
                          fontSize: 12,
                          color: AppColors.inkSoft,
                        ),
                      ),
                      Text(
                        '${l.averageScore.toStringAsFixed(1)}%',
                        style: const TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                          color: AppColors.primary,
                        ),
                      ),
                    ],
                  ),
                ),
                PillBadge(
                  label: l.averageScore >= 75
                      ? 'Exceeding Expectations (EE)'
                      : l.averageScore >= 50
                      ? 'Meeting Expectations (ME)'
                      : 'Approaching Expectations (AE)',
                  color: l.averageScore >= 50
                      ? AppColors.teal
                      : AppColors.amber,
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
              minimumSize: const Size.fromHeight(46),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Done'),
          ),
        ],
      ),
    ),
  );
}
