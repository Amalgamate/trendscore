import '../../models/models.dart';
import '../../data/api_client.dart';
import 'api_mappers.dart';

/// Teacher-scoped classes + schedules:
/// - classes: `GET /classes/teacher/:teacherId/workload`
/// - schedules: `GET /classes/teacher/:teacherId/schedules`
class ClassRepository {
  final ApiClient client;
  ClassRepository(this.client);

  Future<List<SchoolClass>> myClasses(String teacherId) async {
    final raw =
        await client.get('/classes/teacher/$teacherId/workload');
    return ApiMappers.unwrapList(raw).map(_classOf).toList();
  }

  Future<List<TimetableSlot>> mySchedules(String teacherId) async {
    final raw =
        await client.get('/classes/teacher/$teacherId/schedules');
    return ApiMappers.unwrapList(raw).map(_scheduleOf).toList();
  }

  /// Class roster via `GET /classes/:id` (enrollments → learner details).
  Future<List<Learner>> roster(String classId) async {
    final raw = await client.get('/classes/$classId');
    final map = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final data = (map['data'] as Map?)?.cast<String, dynamic>() ?? map;
    final enrollments = (data['enrollments'] as List?) ?? const [];
    return enrollments
        .map((e) => ((e as Map?)?.cast<String, dynamic>() ?? {})['learner'])
        .whereType<Map>()
        .map((m) => ApiMappers.learnerOf({
              ...m.cast<String, dynamic>(),
              'className': data['name'] ?? '',
            }))
        .toList();
  }

  static SchoolClass _classOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    final count = m['studentCount'] ?? m['_count'] ?? 0;
    int toInt(dynamic v) {
      if (v is num) return v.toInt();
      if (v is Map && v['enrollments'] is num) {
        return (v['enrollments'] as num).toInt();
      }
      return int.tryParse(v?.toString() ?? '') ?? 0;
    }

    return SchoolClass(
      id: (m['id'] ?? '').toString(),
      name: (m['name'] ?? m['grade'] ?? 'Class').toString(),
      room: (m['room'] ?? m['roomName'] ?? '').toString(),
      learnerCount: toInt(count),
      grade: (m['grade'] ?? '').toString(),
      stream: (m['stream'] ?? '').toString(),
      teacher: (m['teacher'] is Map)
          ? ((m['teacher'] as Map)['firstName'] ?? '').toString()
          : null,
    );
  }

  static TimetableSlot _scheduleOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    final cls = m['class'];
    final area = m['learningArea'];
    String className = '';
    if (cls is Map) {
      className = (cls['name'] ?? cls['grade'] ?? '').toString();
    }
    return TimetableSlot(
      day: (m['day'] ?? '').toString(),
      start: (m['startTime'] ?? m['start'] ?? '').toString(),
      end: (m['endTime'] ?? m['end'] ?? '').toString(),
      subject: (m['subject'] ?? (area is Map ? area['name'] : area) ?? m['name'] ?? '').toString(),
      className: className,
      room: (m['room'] ?? '').toString(),
      classId: (m['classId'] ?? (cls is Map ? cls['id'] : '') ?? '').toString(),
      learningAreaId: (m['learningAreaId'] ?? (area is Map ? area['id'] : '') ?? '').toString(),
    );
  }
}
