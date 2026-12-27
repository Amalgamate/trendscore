import '../../data/api_client.dart';
import '../../models/models.dart';
import 'api_mappers.dart';

/// Live staff data:
/// - clock-in feed: `GET /hr/attendance/live` (mirrors the web live radar)
/// - today's clock state: `GET /hr/attendance/today`
/// - directory: `GET /hr/staff`
/// - clock actions: `POST /hr/attendance/clock-in|out`
/// - create staff: `POST /users` (EDIT_USER permission)
class StaffRepository {
  final ApiClient client;
  StaffRepository(this.client);

  Future<List<StaffMember>> liveFeed() async {
    final raw = await client.get('/hr/attendance/live');
    return ApiMappers.staffList(ApiMappers.unwrapList(raw));
  }

  Future<List<StaffMember>> directory() async {
    final raw = await client.get('/hr/staff');
    return ApiMappers.staffList(ApiMappers.unwrapList(raw));
  }

  Future<void> createStaff({
    required String firstName,
    required String lastName,
    required String email,
    required String role,
    String? phone,
  }) async {
    await client.post('/users', {
      'firstName': firstName,
      'lastName': lastName,
      'email': email,
      'role': role,
      if (phone != null && phone.isNotEmpty) 'phone': phone,
    });
  }

  static List<dynamic> _listOf(dynamic raw) => ApiMappers.unwrapList(raw);

  Future<void> clockIn([Map<String, dynamic>? extra]) async {
    await client.post('/hr/attendance/clock-in', extra ?? {});
  }

  Future<void> clockOut([Map<String, dynamic>? extra]) async {
    await client.post('/hr/attendance/clock-out', extra ?? {});
  }
}

/// Live leave workflow:
/// - list: `GET /hr/leave/requests`
/// - decide: `PUT /hr/leave/approve/:id` with `{ action: approve|decline }`
class LeaveRepository {
  final ApiClient client;
  LeaveRepository(this.client);

  Future<List<LeaveRequest>> requests() async {
    final raw = await client.get('/hr/leave/requests');
    final list = StaffRepository._listOf(raw);
    return ApiMappers.leaveList(list);
  }

  Future<void> decide(String id, {required bool approve}) async {
    await client.put('/hr/leave/approve/$id', {
      'action': approve ? 'approve' : 'decline',
    });
  }

  Future<List<Map<String, dynamic>>> leaveTypes() async {
    try {
      final raw = await client.get('/hr/leave/types');
      final list = StaffRepository._listOf(raw);
      return list.whereType<Map>().map((m) => m.cast<String, dynamic>()).toList();
    } catch (_) {
      return [
        {'id': 'sick', 'name': 'Sick Leave'},
        {'id': 'annual', 'name': 'Annual Leave'},
        {'id': 'compassionate', 'name': 'Compassionate Leave'},
        {'id': 'maternity', 'name': 'Maternity / Paternity'},
        {'id': 'duty', 'name': 'Official School Duty'},
      ];
    }
  }

  Future<void> apply({
    required String leaveTypeId,
    required String startDate,
    required String endDate,
    String? reason,
  }) async {
    await client.post('/hr/leave/apply', {
      'leaveTypeId': leaveTypeId,
      'startDate': startDate,
      'endDate': endDate,
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    });
  }
}