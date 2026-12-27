import '../../models/models.dart';

/// Maps raw backend JSON into the app's display models.
/// Unknown/missing fields degrade to safe defaults so schema drift shows
/// empty tiles instead of crashing the app.
class ApiMappers {
  /// Unwraps the common backend envelopes into a list.
  static List<dynamic> unwrapList(dynamic raw) {
    if (raw is List) return raw;
    if (raw is Map) {
      final map = raw.cast<String, dynamic>();
      for (final key in ['data', 'staff', 'items', 'results', 'learners', 'classes']) {
        final v = map[key];
        if (v is List) return v;
        if (v is Map) {
          final inner = v.cast<String, dynamic>();
          for (final k2 in ['items', 'results', 'rows', 'classes']) {
            if (inner[k2] is List) return inner[k2] as List;
          }
        }
      }
    }
    return const [];
  }

  static double numOf(dynamic v) {
    if (v is num) return v.toDouble();
    return double.tryParse(v?.toString() ?? '') ?? 0;
  }
  static List<StaffMember> staffList(List<dynamic> raw) =>
      raw.map(staffOf).toList();

  static StaffMember staffOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    final user = (m['user'] is Map)
        ? (m['user'] as Map).cast<String, dynamic>()
        : null;
    final first =
        (user?['firstName'] ?? m['firstName'] ?? '').toString().trim();
    final last =
        (user?['lastName'] ?? m['lastName'] ?? '').toString().trim();
    final name = '$first $last'.trim();
    final role = (user?['role'] ??
            m['role'] ??
            m['subject'] ??
            m['title'] ??
            'Staff')
        .toString();
    final status = _shiftOf(m);
    return StaffMember(
      id: (user?['id'] ?? m['userId'] ?? m['id'] ?? (name.isNotEmpty ? name : 'staff')).toString(),
      name: name.isEmpty
          ? (user?['staffId'] ?? m['staffId'] ?? 'Staff Member').toString()
          : name,
      title: role,
      department: (m['department'] ?? user?['department'] ?? 'Academic').toString(),
      phone: (user?['phone'] ?? m['phone'] ?? '').toString(),
      clockInAt: _dateOf(m['clockInAt'] ?? m['clockInTime'] ?? m['checkedInAt']),
      status: status,
    );
  }

  static ShiftStatus _shiftOf(Map<String, dynamic> m) {
    final raw = [
      m['status'],
      m['attendanceStatus'],
      m['clockStatus'],
    ].map((v) => v?.toString().toUpperCase() ?? '').join(' ');
    if (raw.contains('LATE')) return ShiftStatus.late;
    if (raw.contains('ABSENT') || raw.contains('NOT_REPORTED')) {
      return ShiftStatus.absent;
    }
    if (raw.contains('ON_DUTY') ||
        raw.contains('PRESENT') ||
        raw.contains('CLOCKED_IN') ||
        raw.contains('ON_TIME') ||
        m['clockInAt'] != null ||
        m['clockInTime'] != null) {
      return ShiftStatus.onDuty;
    }
    return ShiftStatus.off;
  }

  static List<LeaveRequest> leaveList(List<dynamic> raw) =>
      raw.map(leaveOf).toList();

  static LeaveRequest leaveOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    final staff = m['staff'] ?? m['user'] ?? m['applicant'];
    String staffName = '';
    String dept = '';
    if (staff is Map) {
      final sm = staff.cast<String, dynamic>();
      staffName =
          '${sm['firstName'] ?? ''} ${sm['lastName'] ?? ''}'.trim();
      if (staffName.isEmpty) {
        staffName = (sm['name'] ?? sm['email'] ?? '').toString();
      }
      dept = (sm['department'] ?? '').toString();
    }
    final status = (m['status'] ?? '').toString().toUpperCase();
    return LeaveRequest(
      id: (m['id'] ?? '').toString(),
      staffName: staffName.isEmpty ? 'Staff' : staffName,
      department: dept.isEmpty ? 'General' : dept,
      type: (m['type'] ?? m['leaveType'] ?? 'Leave').toString(),
      dates: _leaveDates(m),
      reason: (m['reason'] ?? m['notes'] ?? '').toString(),
      status: status.contains('APPROV')
          ? LeaveStatus.approved
          : status.contains('DECLIN') || status.contains('REJECT')
              ? LeaveStatus.declined
              : LeaveStatus.pending,
    );
  }

  static String _leaveDates(Map<String, dynamic> m) {
    final from = (m['startDate'] ?? m['from'] ?? m['fromDate'] ?? '').toString();
    final to = (m['endDate'] ?? m['to'] ?? m['toDate'] ?? '').toString();
    if (from.isEmpty && to.isEmpty) return '';
    if (to.isEmpty || to == from) return from;
    return '$from – $to';
  }

  static List<Learner> learnerList(List<dynamic> raw) =>
      raw.map(learnerOf).toList();

  static Learner learnerOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    final first = (m['firstName'] ?? '').toString();
    final last = (m['lastName'] ?? '').toString();
    final cls = m['class'] ?? m['className'];
    String className = '';
    if (cls is Map) {
      className = (cls['name'] ?? '').toString();
    } else if (cls != null) {
      className = cls.toString();
    }
    if (className.isEmpty) {
      final grade = (m['grade'] ?? '').toString();
      final stream = (m['stream'] ?? '').toString();
      className = '$grade $stream'.trim();
    }
    return Learner(
      id: (m['id'] ?? '').toString(),
      admissionNo: (m['admissionNumber'] ?? m['admissionNo'] ?? '').toString(),
      name: '$first $last'.trim().isEmpty
          ? 'Scholar'
          : '$first $last'.trim(),
      className: className,
      gender: (m['gender'] ?? '').toString().toUpperCase().startsWith('F')
          ? 'F'
          : 'M',
      attendanceRate: _num(m['attendanceRate'] ?? m['attendance']),
      averageScore: _num(m['averageScore'] ?? m['average']),
      feeBalance: _num(m['feeBalance'] ?? m['balance']),
      guardianName: (m['guardianName'] ?? m['parentName'] ?? 'Guardian').toString(),
      guardianPhone: (m['guardianPhone'] ?? m['parentPhone'] ?? m['phone'] ?? '').toString(),
    );
  }

  static List<Payment> paymentList(List<dynamic> raw) =>
      raw.map(paymentOf).toList();

  static Payment paymentOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    final learner = m['learner'] ?? m['student'];
    String learnerName = '';
    if (learner is Map) {
      final lm = learner.cast<String, dynamic>();
      learnerName =
          '${lm['firstName'] ?? ''} ${lm['lastName'] ?? ''}'.trim();
    }
    return Payment(
      receiptNo: (m['receiptNo'] ?? m['reference'] ?? m['id'] ?? '')
          .toString(),
      learnerName: learnerName.isEmpty
          ? (m['learnerName'] ?? '').toString()
          : learnerName,
      amount: _num(m['amount']),
      method: (m['paymentMethod'] ?? m['method'] ?? '').toString(),
      date: _dateOf(m['paymentDate'] ?? m['createdAt'] ?? m['date']) ??
          DateTime.now(),
    );
  }

  static double _num(dynamic v) {
    if (v is num) return v.toDouble();
    return double.tryParse(v?.toString() ?? '') ?? 0;
  }

  static DateTime? _dateOf(dynamic v) {
    if (v == null) return null;
    if (v is DateTime) return v;
    return DateTime.tryParse(v.toString());
  }
}
