import '../../data/api_client.dart';

/// Live classroom attendance + teacher shift:
/// - class register: `POST /attendance/bulk` (atomic transaction)
/// - teacher clock: `POST /hr/attendance/clock-in|out`
class AttendanceRepository {
  final ApiClient client;
  AttendanceRepository(this.client);

  Future<Map<String, dynamic>> dailyClassReport({
    required String classId,
    required String date,
  }) async {
    final query = Uri(
      queryParameters: {'classId': classId, 'date': date},
    ).query;
    final raw = await client.get('/attendance/class/daily?$query');
    final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
    return (root['data'] as Map?)?.cast<String, dynamic>() ?? root;
  }

  /// Submits one learner's status. The web bulk endpoint accepts an array;
  /// this posts the whole register in a single call (see [submitRegister]).
  Future<void> submitRegister({
    required String classId,
    required String date,
    required List<RegisterEntry> entries,
  }) async {
    final list = entries
        .map(
          (e) => {
            'learnerId': e.learnerId,
            'status': e.status.name.toUpperCase(),
            if (e.remarks?.isNotEmpty == true) 'remarks': e.remarks,
          },
        )
        .toList();

    await client.post('/attendance/bulk', {
      'classId': classId,
      'date': date,
      'attendanceRecords': list,
      'attendance': list,
      'records': list,
    });
  }

  Future<void> clockIn([Map<String, dynamic>? location]) =>
      client.post('/hr/attendance/clock-in', location ?? {});
  Future<void> clockOut([Map<String, dynamic>? location]) =>
      client.post('/hr/attendance/clock-out', location ?? {});
}

class RegisterEntry {
  final String learnerId;
  final AttendanceMark status;
  final String? remarks;

  const RegisterEntry({
    required this.learnerId,
    required this.status,
    this.remarks,
  });
}

enum AttendanceMark { present, absent, late, sick, excused }
