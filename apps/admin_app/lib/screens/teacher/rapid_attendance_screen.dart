import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/repositories/attendance_repository.dart';
import '../../data/repositories/api_mappers.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// One-tap classroom register with existing records, five circular statuses,
/// reason notes for exceptions, and a fixed save bar.
class RapidAttendanceScreen extends StatefulWidget {
  const RapidAttendanceScreen({super.key, required this.schoolClass});

  final SchoolClass schoolClass;

  @override
  State<RapidAttendanceScreen> createState() => _RapidAttendanceScreenState();
}

class _RapidAttendanceScreenState extends State<RapidAttendanceScreen> {
  List<Learner> _roster = [];
  bool _loading = true;
  String? _error;
  bool _saving = false;
  final Map<String, TextEditingController> _remarks = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final state = context.read<AppState>();
      final date = DateTime.now().toIso8601String().split('T').first;
      final report = await state.loadDailyClassAttendance(
        classId: widget.schoolClass.id,
        date: date,
      );
      final rawLearners = (report['learners'] as List?) ?? const [];
      final roster = ApiMappers.learnerList(rawLearners);
      final staged = <String, AttendanceStatus>{};
      for (final raw in rawLearners.whereType<Map>()) {
        final row = raw.cast<String, dynamic>();
        final attendance = row['attendance'];
        if (attendance is! Map) continue;
        final learnerId = (row['id'] ?? '').toString();
        final status = (attendance['status'] ?? '').toString().toUpperCase();
        final parsedStatus = switch (status) {
          'PRESENT' => AttendanceStatus.present,
          'ABSENT' => AttendanceStatus.absent,
          'LATE' => AttendanceStatus.late,
          'SICK' => AttendanceStatus.sick,
          'EXCUSED' => AttendanceStatus.excused,
          _ => null,
        };
        if (learnerId.isEmpty || parsedStatus == null) continue;
        staged[learnerId] = parsedStatus;
        final note = (attendance['remarks'] ?? '').toString();
        if (note.isNotEmpty) {
          _remarks[learnerId]?.dispose();
          _remarks[learnerId] = TextEditingController(text: note);
        }
      }
      state.replaceRegister(widget.schoolClass.id, staged);
      if (mounted) {
        setState(() {
          _roster = roster;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = e.toString().replaceFirst('Exception: ', '');
        });
      }
    }
  }

  @override
  void dispose() {
    for (final controller in _remarks.values) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final state = context.read<AppState>();
    final register = state.registerFor(widget.schoolClass.id);
    if (register.length < _roster.length) {
      showAppSnack(
        context,
        '${_roster.length - register.length} learners still unmarked',
        error: true,
      );
      return;
    }
    for (final learner in _roster) {
      final status = register[learner.id];
      if ((status == AttendanceStatus.late ||
              status == AttendanceStatus.excused) &&
          (_remarks[learner.id]?.text.trim().isEmpty ?? true)) {
        showAppSnack(
          context,
          'Add a reason for ${learner.name} before saving.',
          error: true,
        );
        return;
      }
    }
    setState(() => _saving = true);
    try {
      final entries = _roster
          .map(
            (l) => RegisterEntry(
              learnerId: l.id,
              status: switch (register[l.id]!) {
                AttendanceStatus.present => AttendanceMark.present,
                AttendanceStatus.absent => AttendanceMark.absent,
                AttendanceStatus.late => AttendanceMark.late,
                AttendanceStatus.sick => AttendanceMark.sick,
                AttendanceStatus.excused => AttendanceMark.excused,
              },
              remarks: _remarks[l.id]?.text.trim(),
            ),
          )
          .toList();
      await state.submitRegister(
        classId: widget.schoolClass.id,
        date: DateTime.now().toIso8601String().split('T').first,
        entries: entries,
      );
      final p = state.countStatus(
        widget.schoolClass.id,
        AttendanceStatus.present,
      );
      final a = state.countStatus(
        widget.schoolClass.id,
        AttendanceStatus.absent,
      );
      final l = state.countStatus(widget.schoolClass.id, AttendanceStatus.late);
      final s = state.countStatus(widget.schoolClass.id, AttendanceStatus.sick);
      final e = state.countStatus(
        widget.schoolClass.id,
        AttendanceStatus.excused,
      );
      if (!mounted) return;
      await SuccessPulse.show(
        context,
        title: 'Register saved',
        message:
            '${widget.schoolClass.name} • $p present, $a absent, $l late, $s sick, $e excused',
      );
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        showAppSnack(
          context,
          e.toString().replaceFirst('Exception: ', ''),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final register = state.registerFor(widget.schoolClass.id);
    final p = state.countStatus(
      widget.schoolClass.id,
      AttendanceStatus.present,
    );
    final a = state.countStatus(widget.schoolClass.id, AttendanceStatus.absent);
    final l = state.countStatus(widget.schoolClass.id, AttendanceStatus.late);
    final s = state.countStatus(widget.schoolClass.id, AttendanceStatus.sick);
    final e = state.countStatus(
      widget.schoolClass.id,
      AttendanceStatus.excused,
    );
    final now = DateTime.now();
    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.schoolClass.name),
            Text(
              '${weekdays[now.weekday - 1]} ${now.day} ${months[now.month - 1]}',
              style: const TextStyle(fontSize: 11, color: AppColors.inkSoft),
            ),
          ],
        ),
        actions: [
          if (!_loading)
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: CircleAvatar(
                radius: 18,
                backgroundColor: AppColors.primary.withValues(alpha: 0.08),
                child: Text(
                  '${_roster.length}',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: AppColors.primary,
                  ),
                ),
              ),
            ),
          if (_roster.isNotEmpty)
            TextButton(
              onPressed: _saving
                  ? null
                  : () {
                      state.markAllPresent(widget.schoolClass.id, _roster);
                      showAppSnack(context, 'All marked present');
                    },
              child: const Text('Mark all'),
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.cloud_off_rounded,
                      size: 40,
                      color: AppColors.inkSoft,
                    ),
                    const SizedBox(height: 10),
                    Text(
                      _error!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: AppColors.inkSoft),
                    ),
                    const SizedBox(height: 14),
                    OutlinedButton(
                      onPressed: () {
                        setState(() {
                          _loading = true;
                          _error = null;
                        });
                        _load();
                      },
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            )
          : Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      _CountPill(
                        label: 'Present',
                        count: p,
                        color: AppColors.success,
                      ),
                      _CountPill(
                        label: 'Absent',
                        count: a,
                        color: AppColors.danger,
                      ),
                      _CountPill(
                        label: 'Late',
                        count: l,
                        color: AppColors.amber,
                      ),
                      _CountPill(
                        label: 'Sick',
                        count: s,
                        color: AppColors.violet,
                      ),
                      _CountPill(
                        label: 'Excused',
                        count: e,
                        color: AppColors.primarySoft,
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                    itemCount: _roster.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (context, i) {
                      final lr = _roster[i];
                      final status = register[lr.id];
                      return StaggerIn(
                        delay: Duration(milliseconds: 18 * i),
                        offset: const Offset(0, 0.03),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 9,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: AppColors.cardBorder),
                          ),
                          child: Column(
                            children: [
                              Row(
                                children: [
                                  InitialsAvatar(
                                    initials: lr.initials,
                                    size: 34,
                                    colorSeed: lr.id,
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          lr.name,
                                          style: const TextStyle(
                                            fontSize: 13.5,
                                            fontWeight: FontWeight.w700,
                                            color: AppColors.ink,
                                          ),
                                        ),
                                        Text(
                                          lr.admissionNo,
                                          style: const TextStyle(
                                            fontSize: 11,
                                            color: AppColors.inkSoft,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  _StatusToggle(
                                    status: status,
                                    onChanged: (s) => state.setAttendance(
                                      widget.schoolClass.id,
                                      lr.id,
                                      s,
                                    ),
                                  ),
                                ],
                              ),
                              if (status == AttendanceStatus.late ||
                                  status == AttendanceStatus.excused) ...[
                                const SizedBox(height: 8),
                                TextField(
                                  controller: _remarks.putIfAbsent(
                                    lr.id,
                                    TextEditingController.new,
                                  ),
                                  textCapitalization:
                                      TextCapitalization.sentences,
                                  decoration: InputDecoration(
                                    hintText: status == AttendanceStatus.late
                                        ? 'Note lateness reason…'
                                        : 'Add an excused absence note…',
                                    isDense: true,
                                    prefixIcon: const Icon(
                                      Icons.edit_note_rounded,
                                      size: 19,
                                    ),
                                    contentPadding: const EdgeInsets.symmetric(
                                      horizontal: 12,
                                      vertical: 11,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ),
                SafeArea(
                  top: false,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Row(
                          children: [
                            _CountPill(
                              label: 'Present',
                              count: p,
                              color: AppColors.success,
                            ),
                            const SizedBox(width: 8),
                            _CountPill(
                              label: 'Late',
                              count: l,
                              color: AppColors.amber,
                            ),
                            const Spacer(),
                            Text(
                              '${register.length}/${_roster.length} marked',
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.inkSoft,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 9),
                        PrimaryButton(
                          label: 'Save attendance',
                          busy: _saving,
                          icon: Icons.save_rounded,
                          onTap: _saving ? null : _save,
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}

class _CountPill extends StatelessWidget {
  const _CountPill({
    required this.label,
    required this.count,
    required this.color,
  });

  final String label;
  final int count;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        children: [
          Text(
            '$count',
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
          const SizedBox(width: 5),
          Text(
            label,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}

class _StatusToggle extends StatelessWidget {
  const _StatusToggle({required this.status, required this.onChanged});

  final AttendanceStatus? status;
  final ValueChanged<AttendanceStatus> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: AttendanceStatus.values.map((s) {
        final selected = status == s;
        final color = switch (s) {
          AttendanceStatus.present => AppColors.success,
          AttendanceStatus.absent => AppColors.danger,
          AttendanceStatus.late => AppColors.amber,
          AttendanceStatus.sick => AppColors.violet,
          AttendanceStatus.excused => AppColors.primarySoft,
        };
        return Tooltip(
          message: s.label,
          child: Semantics(
            button: true,
            selected: selected,
            label: s.label,
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => onChanged(s),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOutCubic,
                margin: const EdgeInsets.only(left: 4),
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: selected ? color : Colors.white,
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: selected ? color : color.withValues(alpha: 0.35),
                    width: selected ? 1.7 : 1.2,
                  ),
                  boxShadow: selected
                      ? [
                          BoxShadow(
                            color: color.withValues(alpha: 0.28),
                            blurRadius: 8,
                            offset: const Offset(0, 3),
                          ),
                        ]
                      : null,
                ),
                child: Center(
                  child: Text(
                    s.shortLabel,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: selected ? Colors.white : color,
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      }).toList(),
    );
  }
}
