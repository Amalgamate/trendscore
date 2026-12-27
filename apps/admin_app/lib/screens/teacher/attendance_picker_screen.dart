import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import 'rapid_attendance_screen.dart';

/// Choose which class register to open (teacher's classes from the API).
class AttendancePickerScreen extends StatefulWidget {
  const AttendancePickerScreen({super.key});

  @override
  State<AttendancePickerScreen> createState() => _AttendancePickerScreenState();
}

class _AttendancePickerScreenState extends State<AttendancePickerScreen> {
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      await context.read<AppState>().loadMyClasses();
      if (mounted) setState(() => _error = null);
    } catch (e) {
      if (mounted) {
        setState(
            () => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final classes = context.watch<AppState>().classes;

    return Scaffold(
      appBar: AppBar(title: const Text('Take Register')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(_error!,
                    style: const TextStyle(
                        fontSize: 12.5, color: AppColors.danger)),
              ),
            const Text(
              'Select a class to open its attendance register',
              style: TextStyle(fontSize: 13, color: AppColors.inkSoft),
            ),
            const SizedBox(height: 14),
            if (classes.isEmpty && _error == null)
              const Center(
                child: Padding(
                  padding: EdgeInsets.only(top: 30),
                  child: CircularProgressIndicator(),
                ),
              ),
            if (classes.isEmpty && _error != null)
              const Center(
                child: Padding(
                  padding: EdgeInsets.only(top: 30),
                  child: Text('No classes could be loaded.',
                      style: TextStyle(color: AppColors.inkSoft)),
                ),
              ),
            ...classes.asMap().entries.map((e) {
              final cls = e.value;
              return StaggerIn(
                delay: Duration(milliseconds: 60 * e.key),
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: SectionCard(
                    padding: const EdgeInsets.all(15),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) =>
                            RapidAttendanceScreen(schoolClass: cls),
                      ),
                    ),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(11),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(13),
                          ),
                          child: const Icon(Icons.class_rounded,
                              color: AppColors.primary, size: 23),
                        ),
                        const SizedBox(width: 13),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                cls.name,
                                style: const TextStyle(
                                  fontSize: 15.5,
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.ink,
                                ),
                              ),
                              Text(
                                cls.learnerCount > 0
                                    ? '${cls.learnerCount} learners'
                                        '${cls.room.isEmpty ? '' : ' • ${cls.room}'}'
                                    : (cls.room.isEmpty
                                        ? 'Register'
                                        : cls.room),
                                style: const TextStyle(
                                    fontSize: 12.5, color: AppColors.inkSoft),
                              ),
                            ],
                          ),
                        ),
                        const Icon(Icons.chevron_right_rounded,
                            color: AppColors.inkSoft),
                      ],
                    ),
                  ),
                ),
              );
            }),
          ],
        ),
      ),
    );
  }
}
