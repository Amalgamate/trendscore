import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Teacher's assigned-class score entry and assessment report workspace.
class AssessmentScreen extends StatefulWidget {
  const AssessmentScreen({super.key});

  @override
  State<AssessmentScreen> createState() => _AssessmentScreenState();
}

class _AssessmentScreenState extends State<AssessmentScreen> {
  SchoolClass? _class;
  String? _subject;
  String? _subjectId;
  String _term = 'TERM_1';
  late int _year;
  bool _loading = false;
  String? _error;
  List<Map<String, dynamic>> _assessments = [];
  List<Map<String, dynamic>> _subjectAssignments = [];

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _year = now.year;
    _term = now.month <= 4
        ? 'TERM_1'
        : now.month <= 8
        ? 'TERM_2'
        : 'TERM_3';
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await context.read<AppState>().loadMyClasses();
      if (!mounted) return;
      try {
        final userId = context.read<AppState>().session?.userId;
        final response = await context.read<AppState>().api!.get(
          '/subject-assignments?teacherId=${Uri.encodeQueryComponent(userId ?? '')}',
        );
        _subjectAssignments = _list(_map(response)['data']);
      } catch (_) {
        /* Timetable subjects remain available as a fallback. */
      }
      if (!mounted) return;
      final classes = context.read<AppState>().classes;
      if (classes.isNotEmpty) setState(() => _class = classes.first);
    });
  }

  Map<String, dynamic> _map(dynamic value) =>
      value is Map ? value.cast<String, dynamic>() : <String, dynamic>{};
  List<Map<String, dynamic>> _list(dynamic value) => value is List
      ? value.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList()
      : <Map<String, dynamic>>[];

  List<TimetableSlot> get _subjects {
    final state = context.read<AppState>();
    if (_class == null) return [];
    final seen = <String>{};
    final scheduled = state.schedules.where((slot) {
      final classMatches =
          slot.classId == _class!.id ||
          (slot.classId.isEmpty && slot.className == _class!.name);
      if (!classMatches || slot.subject.trim().isEmpty) return false;
      return seen.add('${slot.subject.toLowerCase()}|${slot.learningAreaId}');
    }).toList();
    for (final assignment in _subjectAssignments) {
      final assignedClass = _map(assignment['class']);
      final classMatches =
          assignment['classId'] == _class!.id ||
          assignment['classId'] == null &&
              (assignment['grade']?.toString() == _class!.grade);
      if (!classMatches) continue;
      final area = _map(assignment['learningArea']);
      final name = (area['name'] ?? area['shortName'] ?? '').toString();
      if (name.isEmpty ||
          scheduled.any((s) => s.subject.toLowerCase() == name.toLowerCase()))
        continue;
      scheduled.add(
        TimetableSlot(
          day: '',
          start: '',
          end: '',
          subject: name,
          className: _class!.name,
          room: '',
          classId: (assignment['classId'] ?? assignedClass['id'] ?? '')
              .toString(),
          learningAreaId: (assignment['learningAreaId'] ?? area['id'] ?? '')
              .toString(),
        ),
      );
    }
    return scheduled;
  }

  Future<void> _loadAssessments() async {
    if (_class == null || _subject == null) return;
    setState(() {
      _loading = true;
      _error = null;
      _assessments = [];
    });
    try {
      final api = context.read<AppState>().api;
      if (api == null)
        throw const ApiException(0, 'Connect to a school first.');
      final query = Uri(
        queryParameters: {
          'grade': _class!.grade,
          if (_class!.stream.isNotEmpty) 'stream': _class!.stream,
          'term': _term,
          'academicYear': '$_year',
          'learningArea': _subject!,
        },
      ).query;
      final response = await api.get('/assessments/tests?$query');
      if (!mounted) return;
      setState(() {
        _assessments = _list(_map(response)['data']);
        _loading = false;
      });
    } catch (error) {
      if (mounted)
        setState(() {
          _error = error.toString();
          _loading = false;
        });
    }
  }

  Future<void> _createAssessment() async {
    if (_class == null || _subject == null) return;
    final title = TextEditingController();
    final total = TextEditingController(text: '100');
    String type = 'ASSESSMENT';
    final submitted = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, update) => AlertDialog(
          title: const Text('New assessment'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: title,
                decoration: const InputDecoration(
                  labelText: 'Assessment name',
                  hintText: 'e.g. Fractions quiz',
                ),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                value: type,
                decoration: const InputDecoration(labelText: 'Type'),
                items: const [
                  DropdownMenuItem(
                    value: 'ASSESSMENT',
                    child: Text('Assessment'),
                  ),
                  DropdownMenuItem(value: 'CAT', child: Text('CAT')),
                  DropdownMenuItem(value: 'WEEKLY', child: Text('Weekly test')),
                  DropdownMenuItem(value: 'OPENER', child: Text('Opener exam')),
                  DropdownMenuItem(
                    value: 'MID_TERM',
                    child: Text('Mid-term assessment'),
                  ),
                  DropdownMenuItem(
                    value: 'END_TERM',
                    child: Text('End-term exam'),
                  ),
                  DropdownMenuItem(value: 'MOCK', child: Text('Mock exam')),
                ],
                onChanged: (value) =>
                    update(() => type = value ?? 'ASSESSMENT'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: total,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Total marks'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );
    if (submitted != true || !mounted) {
      title.dispose();
      total.dispose();
      return;
    }
    try {
      final api = context.read<AppState>().api!;
      final marks = int.tryParse(total.text.trim()) ?? 0;
      if (title.text.trim().isEmpty || marks < 1)
        throw const ApiException(
          400,
          'Enter an assessment name and a valid total mark.',
        );
      final response = await api.post('/assessments/tests', {
        'title': title.text.trim(),
        'name': title.text.trim(),
        'type': type,
        'testType': type,
        'grade': _class!.grade,
        'stream': _class!.stream,
        'learningArea': _subject,
        if (_subjectId?.isNotEmpty == true) 'learningAreaId': _subjectId,
        'term': _term,
        'academicYear': _year,
        'testDate': DateTime.now().toIso8601String(),
        'totalMarks': marks,
        'maxScore': marks,
        'passMarks': 0,
      });
      if (!mounted) return;
      showAppSnack(context, 'Assessment created');
      final test = _map(_map(response)['data']);
      await _loadAssessments();
      if (!mounted) return;
      if (test['id'] != null) await _openScores(test);
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString());
    } finally {
      title.dispose();
      total.dispose();
    }
  }

  Future<void> _openScores(Map<String, dynamic> test) async {
    if (_class == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) =>
            _AssessmentResultsScreen(schoolClass: _class!, test: test),
      ),
    );
    if (mounted) _loadAssessments();
  }

  @override
  Widget build(BuildContext context) {
    final classes = context.watch<AppState>().classes;
    final subjects = _subjects;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Assessments'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _loadAssessments,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadAssessments,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const Text(
              'Choose an assigned class and subject to enter scores and review class performance.',
              style: TextStyle(color: AppColors.inkSoft),
            ),
            const SizedBox(height: 16),
            DropdownButtonFormField<SchoolClass>(
              value: classes.contains(_class) ? _class : null,
              decoration: const InputDecoration(labelText: 'My class'),
              items: classes
                  .map(
                    (c) => DropdownMenuItem(
                      value: c,
                      child: Text(
                        '${c.name}${c.stream.isNotEmpty ? ' • ${c.stream}' : ''}',
                      ),
                    ),
                  )
                  .toList(),
              onChanged: (value) {
                setState(() {
                  _class = value;
                  _subject = null;
                  _subjectId = null;
                  _assessments = [];
                });
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: subjects.any((s) => s.subject == _subject)
                  ? _subject
                  : null,
              decoration: const InputDecoration(labelText: 'Assigned subject'),
              items: subjects
                  .map(
                    (s) => DropdownMenuItem(
                      value: s.subject,
                      child: Text(s.subject),
                    ),
                  )
                  .toList(),
              onChanged: (value) {
                final matching = subjects.where((s) => s.subject == value);
                final slot = matching.isEmpty ? null : matching.first;
                setState(() {
                  _subject = value;
                  _subjectId = slot?.learningAreaId;
                });
                _loadAssessments();
              },
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _term,
                    decoration: const InputDecoration(labelText: 'Term'),
                    items: const [
                      DropdownMenuItem(value: 'TERM_1', child: Text('Term 1')),
                      DropdownMenuItem(value: 'TERM_2', child: Text('Term 2')),
                      DropdownMenuItem(value: 'TERM_3', child: Text('Term 3')),
                    ],
                    onChanged: (value) {
                      setState(() => _term = value ?? _term);
                      _loadAssessments();
                    },
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: DropdownButtonFormField<int>(
                    value: _year,
                    decoration: const InputDecoration(labelText: 'Year'),
                    items: List.generate(5, (i) => _year - 2 + i)
                        .map(
                          (y) => DropdownMenuItem(value: y, child: Text('$y')),
                        )
                        .toList(),
                    onChanged: (value) {
                      setState(() => _year = value ?? _year);
                      _loadAssessments();
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            if (_subject != null)
              SectionCard(
                title: 'Assessments • $_subject',
                trailing: IconButton(
                  onPressed: _createAssessment,
                  icon: const Icon(
                    Icons.add_circle_outline_rounded,
                    color: AppColors.primary,
                  ),
                ),
                child: _loading
                    ? const Center(
                        child: Padding(
                          padding: EdgeInsets.all(20),
                          child: CircularProgressIndicator(),
                        ),
                      )
                    : _error != null
                    ? Column(
                        children: [
                          Text(
                            _error!,
                            style: const TextStyle(color: AppColors.danger),
                          ),
                          TextButton(
                            onPressed: _loadAssessments,
                            child: const Text('Retry'),
                          ),
                        ],
                      )
                    : _assessments.isEmpty
                    ? const Text(
                        'No assessments for this subject and term yet.',
                      )
                    : Column(
                        children: _assessments
                            .map(
                              (test) => ListTile(
                                contentPadding: EdgeInsets.zero,
                                title: Text(
                                  (test['title'] ??
                                          test['name'] ??
                                          'Assessment')
                                      .toString(),
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                subtitle: Text(
                                  '${test['testType'] ?? 'Assessment'} • ${test['_count'] is Map ? (_map(test['_count'])['results'] ?? 0) : 0} scores • out of ${test['totalMarks'] ?? '—'}',
                                ),
                                trailing: const Icon(
                                  Icons.chevron_right_rounded,
                                ),
                                onTap: () => _openScores(test),
                              ),
                            )
                            .toList(),
                      ),
              ),
          ],
        ),
      ),
    );
  }
}

class _AssessmentResultsScreen extends StatefulWidget {
  const _AssessmentResultsScreen({
    required this.schoolClass,
    required this.test,
  });
  final SchoolClass schoolClass;
  final Map<String, dynamic> test;
  @override
  State<_AssessmentResultsScreen> createState() =>
      _AssessmentResultsScreenState();
}

class _AssessmentResultsScreenState extends State<_AssessmentResultsScreen> {
  bool _loading = true;
  bool _saving = false;
  String? _error;
  List<Learner> _learners = [];
  final Map<String, TextEditingController> _scores = {};
  Map<String, dynamic> _map(dynamic value) =>
      value is Map ? value.cast<String, dynamic>() : <String, dynamic>{};
  List<Map<String, dynamic>> _list(dynamic value) => value is List
      ? value.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList()
      : <Map<String, dynamic>>[];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    for (final c in _scores.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final state = context.read<AppState>();
      final api = state.api;
      if (api == null)
        throw const ApiException(0, 'Connect to a school first.');
      final loaded = await state.loadRoster(widget.schoolClass.id);
      final response = await api.get(
        '/assessments/summative/results/test/${widget.test['id']}',
      );
      final results = _list(_map(response)['data']);
      final byLearner = {
        for (final result in results) result['learnerId'].toString(): result,
      };
      for (final controller in _scores.values) {
        controller.dispose();
      }
      _scores.clear();
      for (final learner in loaded) {
        final result = byLearner[learner.id];
        final score = result?['marksObtained']?.toString();
        _scores[learner.id] = TextEditingController(
          text: score == 'null' ? '' : score ?? '',
        );
      }
      if (mounted)
        setState(() {
          _learners = loaded;
          _loading = false;
        });
    } catch (error) {
      if (mounted)
        setState(() {
          _error = error.toString();
          _loading = false;
        });
    }
  }

  double? _number(String? value) => double.tryParse(value?.trim() ?? '');
  int get _scored =>
      _learners.where((l) => _number(_scores[l.id]?.text) != null).length;
  double get _average {
    final values = _learners
        .map((l) => _number(_scores[l.id]?.text))
        .whereType<double>()
        .toList();
    return values.isEmpty ? 0 : values.reduce((a, b) => a + b) / values.length;
  }

  Future<void> _save() async {
    final maximum = (widget.test['totalMarks'] as num?)?.toDouble() ?? 100;
    final entries = <Map<String, dynamic>>[];
    for (final learner in _learners) {
      final text = _scores[learner.id]?.text.trim() ?? '';
      if (text.isEmpty) continue;
      final score = _number(text);
      if (score == null || score < 0 || score > maximum) {
        showAppSnack(
          context,
          'Scores must be between 0 and ${maximum.toStringAsFixed(0)}.',
        );
        return;
      }
      entries.add({'learnerId': learner.id, 'marksObtained': score});
    }
    if (entries.isEmpty) {
      showAppSnack(context, 'Enter at least one score before saving.');
      return;
    }
    setState(() => _saving = true);
    try {
      final response = await context.read<AppState>().api!.post(
        '/assessments/summative/results/bulk',
        {'testId': widget.test['id'], 'results': entries},
      );
      if (!mounted) return;
      final message = _map(response)['message']?.toString() ?? 'Scores saved';
      showAppSnack(context, message);
      await _load();
    } catch (error) {
      if (mounted) showAppSnack(context, error.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final maximum = widget.test['totalMarks'] ?? '—';
    final values =
        _learners
            .map((l) => _number(_scores[l.id]?.text))
            .whereType<double>()
            .toList()
          ..sort();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Enter scores'),
        actions: [
          IconButton(
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(_error!),
                  FilledButton(onPressed: _load, child: const Text('Retry')),
                ],
              ),
            )
          : Column(
              children: [
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      SectionCard(
                        title: (widget.test['title'] ?? 'Assessment')
                            .toString(),
                        child: Column(
                          children: [
                            _metric('Class', widget.schoolClass.name),
                            _metric(
                              'Assessed',
                              '$_scored / ${_learners.length}',
                            ),
                            _metric(
                              'Class average',
                              '${_average.toStringAsFixed(1)} / $maximum',
                            ),
                            _metric(
                              'Score range',
                              values.isEmpty
                                  ? '—'
                                  : '${values.first.toStringAsFixed(1)}–${values.last.toStringAsFixed(1)} / $maximum',
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                      const Text(
                        'Enter a score for each learner. Leave blank if not assessed.',
                        style: TextStyle(color: AppColors.inkSoft),
                      ),
                      const SizedBox(height: 8),
                      ..._learners.map(
                        (learner) => Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: SectionCard(
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        learner.name,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      Text(
                                        learner.admissionNo,
                                        style: const TextStyle(
                                          fontSize: 12,
                                          color: AppColors.inkSoft,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                SizedBox(
                                  width: 92,
                                  child: TextField(
                                    controller: _scores[learner.id],
                                    keyboardType:
                                        const TextInputType.numberWithOptions(
                                          decimal: true,
                                        ),
                                    textAlign: TextAlign.center,
                                    decoration: InputDecoration(
                                      labelText: '/ $maximum',
                                      isDense: true,
                                    ),
                                    onChanged: (_) => setState(() {}),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      if (_scored < _learners.length)
                        Text(
                          '${_learners.length - _scored} learner${_learners.length - _scored == 1 ? '' : 's'} without a score',
                          style: const TextStyle(color: AppColors.amber),
                        ),
                    ],
                  ),
                ),
                SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                    child: SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: _saving ? null : _save,
                        icon: _saving
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            : const Icon(Icons.save_rounded),
                        label: Text(_saving ? 'Saving scores…' : 'Save scores'),
                      ),
                    ),
                  ),
                ),
              ],
            ),
    );
  }

  Widget _metric(String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      children: [
        Expanded(
          child: Text(label, style: const TextStyle(color: AppColors.inkSoft)),
        ),
        Text(value, style: const TextStyle(fontWeight: FontWeight.w800)),
      ],
    ),
  );
}
