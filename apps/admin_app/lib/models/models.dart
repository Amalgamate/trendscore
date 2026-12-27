import 'package:flutter/material.dart';

enum UserRole { superAdmin, admin, headTeacher, teacher, staff, parent }

extension UserRoleX on UserRole {
  String get label => switch (this) {
    UserRole.superAdmin => 'Super Admin',
    UserRole.admin => 'School Administrator',
    UserRole.headTeacher => 'Head Teacher',
    UserRole.teacher => 'Teacher',
    UserRole.staff => 'Staff / Support',
    UserRole.parent => 'Parent / Guardian',
  };

  bool get isSuperAdmin => this == UserRole.superAdmin;
  bool get isAdmin => this == UserRole.admin || this == UserRole.superAdmin;
  bool get canManageSchoolOperations =>
      this == UserRole.admin ||
      this == UserRole.superAdmin ||
      this == UserRole.headTeacher;
  bool get isTeacher => this == UserRole.teacher;
  bool get isStaff => this == UserRole.staff;
  bool get isParent => this == UserRole.parent;
  bool get canImpersonate =>
      this == UserRole.superAdmin || this == UserRole.admin;
  bool get canSwitchSchools => this == UserRole.superAdmin;
  bool get requiresClockIn =>
      this == UserRole.staff || this == UserRole.teacher;
}

/// A signed-in user. Mock constants live in test/demo helpers; live logins
/// are built by `AuthRepository` from `/auth/login` responses.
class UserSession {
  final String name;
  final String email;
  final String title;
  final UserRole role;
  final String? userId;
  final String? schoolId;
  final bool isImpersonated;
  final String? originalAdminId;
  final String? originalAdminName;

  const UserSession({
    required this.name,
    required this.email,
    required this.title,
    required this.role,
    this.userId,
    this.schoolId,
    this.isImpersonated = false,
    this.originalAdminId,
    this.originalAdminName,
  });

  String get initials {
    final parts = name.split(' ').where((p) => p.trim().isNotEmpty).toList();
    if (parts.length >= 2) {
      return (parts.first[0] + parts.last[0]).toUpperCase();
    }
    return name.isEmpty ? '?' : name.substring(0, 1).toUpperCase();
  }

  UserSession copyWith({
    String? name,
    String? email,
    String? title,
    UserRole? role,
    String? userId,
    String? schoolId,
    bool? isImpersonated,
    String? originalAdminId,
    String? originalAdminName,
  }) => UserSession(
    name: name ?? this.name,
    email: email ?? this.email,
    title: title ?? this.title,
    role: role ?? this.role,
    userId: userId ?? this.userId,
    schoolId: schoolId ?? this.schoolId,
    isImpersonated: isImpersonated ?? this.isImpersonated,
    originalAdminId: originalAdminId ?? this.originalAdminId,
    originalAdminName: originalAdminName ?? this.originalAdminName,
  );
}

class ImpersonationCandidate {
  final String id;
  final String name;
  final String email;
  final String phone;
  final String role;
  final String? staffId;
  final String status;
  final List<String> classes;

  const ImpersonationCandidate({
    required this.id,
    required this.name,
    required this.email,
    required this.phone,
    required this.role,
    this.staffId,
    this.status = 'ACTIVE',
    this.classes = const [],
  });

  String get initials {
    final parts = name.split(' ').where((p) => p.trim().isNotEmpty).toList();
    if (parts.length >= 2) {
      return (parts.first[0] + parts.last[0]).toUpperCase();
    }
    return name.isEmpty ? '?' : name.substring(0, 1).toUpperCase();
  }
}

enum ShiftStatus { onDuty, onTime, late, absent, off }

class StaffMember {
  final String id;
  final String name;
  final String title;
  final String department;
  final String phone;
  final DateTime? clockInAt;
  final ShiftStatus status;

  const StaffMember({
    required this.id,
    required this.name,
    required this.title,
    required this.department,
    this.phone = '',
    this.clockInAt,
    this.status = ShiftStatus.off,
  });

  String get initials {
    final parts = name
        .replaceFirst('Tr. ', '')
        .replaceFirst('Mr. ', '')
        .replaceFirst('Mrs. ', '')
        .split(' ');
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return parts[0].substring(0, 1).toUpperCase();
  }

  StaffMember copyWith({DateTime? clockInAt, ShiftStatus? status}) =>
      StaffMember(
        id: id,
        name: name,
        title: title,
        department: department,
        phone: phone,
        clockInAt: clockInAt ?? this.clockInAt,
        status: status ?? this.status,
      );
}

enum LeaveStatus { pending, approved, declined }

class LeaveRequest {
  final String id;
  final String staffName;
  final String department;
  final String type;
  final String dates;
  final String reason;
  final LeaveStatus status;

  const LeaveRequest({
    required this.id,
    required this.staffName,
    required this.department,
    required this.type,
    required this.dates,
    required this.reason,
    this.status = LeaveStatus.pending,
  });

  LeaveRequest copyWith({LeaveStatus status = LeaveStatus.pending}) =>
      LeaveRequest(
        id: id,
        staffName: staffName,
        department: department,
        type: type,
        dates: dates,
        reason: reason,
        status: status,
      );
}

class Learner {
  final String id;
  final String admissionNo;
  final String name;
  final String className;
  final String gender;
  final double attendanceRate;
  final double averageScore;
  final double feeBalance;
  final String guardianName;
  final String guardianPhone;

  const Learner({
    required this.id,
    required this.admissionNo,
    required this.name,
    required this.className,
    required this.gender,
    required this.attendanceRate,
    required this.averageScore,
    required this.feeBalance,
    this.guardianName = 'Guardian',
    this.guardianPhone = '',
  });

  String get initials {
    final parts = name.split(' ');
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.substring(0, 1).toUpperCase();
  }
}

class SchoolClass {
  final String id;
  final String name;
  final String room;
  final int learnerCount;
  final String? teacher;
  final String grade;
  final String stream;

  const SchoolClass({
    required this.id,
    required this.name,
    required this.room,
    required this.learnerCount,
    this.teacher,
    this.grade = '',
    this.stream = '',
  });
}

class TimetableSlot {
  final String day; // Mon..Fri
  final String start;
  final String end;
  final String subject;
  final String className;
  final String room;
  final String classId;
  final String learningAreaId;

  const TimetableSlot({
    required this.day,
    required this.start,
    required this.end,
    required this.subject,
    required this.className,
    required this.room,
    this.classId = '',
    this.learningAreaId = '',
  });
}

class Payment {
  final String receiptNo;
  final String learnerName;
  final double amount;
  final String method;
  final DateTime date;

  const Payment({
    required this.receiptNo,
    required this.learnerName,
    required this.amount,
    required this.method,
    required this.date,
  });
}

class BroadcastMessage {
  final String id;
  final String text;
  final String audience;
  final List<String> channels;
  final DateTime sentAt;

  const BroadcastMessage({
    required this.id,
    required this.text,
    required this.audience,
    required this.channels,
    required this.sentAt,
  });
}

enum AttendanceStatus { present, absent, late, sick, excused }

extension AttendanceStatusX on AttendanceStatus {
  String get shortLabel => switch (this) {
    AttendanceStatus.present => 'P',
    AttendanceStatus.absent => 'A',
    AttendanceStatus.late => 'L',
    AttendanceStatus.sick => 'S',
    AttendanceStatus.excused => 'E',
  };

  String get label => switch (this) {
    AttendanceStatus.present => 'Present',
    AttendanceStatus.absent => 'Absent',
    AttendanceStatus.late => 'Late',
    AttendanceStatus.sick => 'Sick',
    AttendanceStatus.excused => 'Excused',
  };
}

// ── Assignments ──────────────────────────────────────────────────────────────
class Assignment {
  final String id;
  final String title;
  final String className;
  final String subject;
  final String dueDate;
  final int submittedCount;
  final int totalLearners;
  final String status; // OPEN | CLOSED | GRADED

  const Assignment({
    required this.id,
    required this.title,
    required this.className,
    required this.subject,
    required this.dueDate,
    required this.submittedCount,
    required this.totalLearners,
    required this.status,
  });

  bool get isOverdue {
    try {
      return status == 'OPEN' &&
          DateTime.parse(dueDate).isBefore(DateTime.now());
    } catch (_) {
      return false;
    }
  }
}

// ── Schemes of Work ───────────────────────────────────────────────────────────
class SchemeOfWork {
  final String id;
  final String title;
  final String subject;
  final String grade;
  final String term;
  final String year;
  final int totalTopics;
  final int completedTopics;

  const SchemeOfWork({
    required this.id,
    required this.title,
    required this.subject,
    required this.grade,
    required this.term,
    required this.year,
    required this.totalTopics,
    required this.completedTopics,
  });

  double get progress =>
      totalTopics <= 0 ? 0 : (completedTopics / totalTopics).clamp(0, 1);
}

class AppNotification {
  final String id;
  final String title;
  final String message;
  final String type;
  final String? link;
  final bool isRead;
  final DateTime createdAt;

  const AppNotification({
    required this.id,
    required this.title,
    required this.message,
    required this.type,
    required this.isRead,
    required this.createdAt,
    this.link,
  });

  factory AppNotification.fromJson(Map<String, dynamic> json) =>
      AppNotification(
        id: (json['id'] ?? '').toString(),
        title: (json['title'] ?? 'Notification').toString(),
        message: (json['message'] ?? '').toString(),
        type: (json['type'] ?? 'INFO').toString().toUpperCase(),
        link: json['link']?.toString(),
        isRead: json['isRead'] == true,
        createdAt:
            DateTime.tryParse((json['createdAt'] ?? '').toString()) ??
            DateTime.fromMillisecondsSinceEpoch(0),
      );

  AppNotification copyWith({bool? isRead}) => AppNotification(
    id: id,
    title: title,
    message: message,
    type: type,
    link: link,
    isRead: isRead ?? this.isRead,
    createdAt: createdAt,
  );

  String get preferenceGroup => switch (type) {
    'APPROVAL' => 'approvals',
    'GIT_UPDATE' => 'systemUpdates',
    _ => 'general',
  };
}

// ── Parent / Guardian models ─────────────────────────────────────────────────

/// A child (learner) as seen from the parent's perspective — includes only
/// the fields a parent is allowed to view (no guardian contacts, no internal IDs).
class Child {
  final String id;
  final String admissionNo;
  final String name;
  final String className;
  final String gender;
  final double attendanceRate;
  final double averageScore;
  final double feeBalance;
  final double feePaid;
  final double feeTotal;
  final String? photoUrl;

  const Child({
    required this.id,
    required this.admissionNo,
    required this.name,
    required this.className,
    required this.gender,
    this.attendanceRate = 0,
    this.averageScore = 0,
    this.feeBalance = 0,
    this.feePaid = 0,
    this.feeTotal = 0,
    this.photoUrl,
  });

  String get initials {
    final parts = name.split(' ');
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.isEmpty ? '?' : name.substring(0, 1).toUpperCase();
  }

  /// 0..1 fraction of fees paid.
  double get feeProgress =>
      feeTotal <= 0 ? 0 : (feePaid / feeTotal).clamp(0, 1);

  Child copyWith({
    double? attendanceRate,
    double? averageScore,
    double? feeBalance,
    double? feePaid,
    double? feeTotal,
    String? photoUrl,
  }) =>
      Child(
        id: id,
        admissionNo: admissionNo,
        name: name,
        className: className,
        gender: gender,
        attendanceRate: attendanceRate ?? this.attendanceRate,
        averageScore: averageScore ?? this.averageScore,
        feeBalance: feeBalance ?? this.feeBalance,
        feePaid: feePaid ?? this.feePaid,
        feeTotal: feeTotal ?? this.feeTotal,
        photoUrl: photoUrl ?? this.photoUrl,
      );
}

/// Aggregated family metrics returned by `GET /dashboard/parent/metrics`.
class ParentMetrics {
  final List<Child> children;
  final double totalFeeBalance;
  final double totalFeePaid;
  final double totalFeeTotal;
  final double familyAttendanceRate;
  final double familyAverageScore;
  final int unreadMessages;

  const ParentMetrics({
    this.children = const [],
    this.totalFeeBalance = 0,
    this.totalFeePaid = 0,
    this.totalFeeTotal = 0,
    this.familyAttendanceRate = 0,
    this.familyAverageScore = 0,
    this.unreadMessages = 0,
  });

  ParentMetrics copyWith({
    List<Child>? children,
    double? totalFeeBalance,
    double? totalFeePaid,
    double? totalFeeTotal,
    double? familyAttendanceRate,
    double? familyAverageScore,
    int? unreadMessages,
  }) =>
      ParentMetrics(
        children: children ?? this.children,
        totalFeeBalance: totalFeeBalance ?? this.totalFeeBalance,
        totalFeePaid: totalFeePaid ?? this.totalFeePaid,
        totalFeeTotal: totalFeeTotal ?? this.totalFeeTotal,
        familyAttendanceRate:
            familyAttendanceRate ?? this.familyAttendanceRate,
        familyAverageScore: familyAverageScore ?? this.familyAverageScore,
        unreadMessages: unreadMessages ?? this.unreadMessages,
      );
}

/// Fee invoice for a learner, as visible to parents.
enum InvoiceStatus { paid, partial, unpaid, overdue }

extension InvoiceStatusX on InvoiceStatus {
  String get label => switch (this) {
    InvoiceStatus.paid => 'Paid',
    InvoiceStatus.partial => 'Partial',
    InvoiceStatus.unpaid => 'Unpaid',
    InvoiceStatus.overdue => 'Overdue',
  };

  Color get color => switch (this) {
    InvoiceStatus.paid => const Color(0xFF059669),
    InvoiceStatus.partial => const Color(0xFFF59E0B),
    InvoiceStatus.unpaid => const Color(0xFF6B7280),
    InvoiceStatus.overdue => const Color(0xFFDC2626),
  };
}

class Invoice {
  final String id;
  final String invoiceNo;
  final String learnerId;
  final String learnerName;
  final String term;
  final String year;
  final double totalAmount;
  final double paidAmount;
  final double balance;
  final DateTime dueDate;
  final InvoiceStatus status;

  const Invoice({
    required this.id,
    required this.invoiceNo,
    required this.learnerId,
    required this.learnerName,
    required this.term,
    required this.year,
    required this.totalAmount,
    required this.paidAmount,
    required this.balance,
    required this.dueDate,
    required this.status,
  });

  double get progress =>
      totalAmount <= 0 ? 0 : (paidAmount / totalAmount).clamp(0, 1);

  factory Invoice.fromJson(Map<String, dynamic> json) {
    final total = _numOf(json['totalAmount'] ?? json['amount']);
    final paid = _numOf(json['paidAmount'] ?? json['amountPaid']);
    final bal = _numOf(json['balance'] ?? json['amountDue']);
    return Invoice(
      id: (json['id'] ?? '').toString(),
      invoiceNo: (json['invoiceNumber'] ?? json['invoiceNo'] ?? json['reference'] ?? '')
          .toString(),
      learnerId: (json['learnerId'] ?? json['studentId'] ?? '').toString(),
      learnerName: (json['learnerName'] ?? json['studentName'] ?? '')
          .toString(),
      term: (json['term'] ?? json['feePeriod'] ?? '').toString(),
      year: (json['year'] ?? '').toString(),
      totalAmount: total,
      paidAmount: paid,
      balance: bal,
      dueDate: DateTime.tryParse(
              (json['dueDate'] ?? json['paymentDeadline'] ?? '').toString()) ??
          DateTime.fromMillisecondsSinceEpoch(0),
      status: _invoiceStatusOf(json['status'], bal, json['dueDate']),
    );
  }

  static double _numOf(dynamic v) {
    if (v is num) return v.toDouble();
    return double.tryParse(v?.toString() ?? '') ?? 0;
  }

  static InvoiceStatus _invoiceStatusOf(
    dynamic raw,
    double balance,
    dynamic dueDateRaw,
  ) {
    if (balance <= 0) return InvoiceStatus.paid;
    final statusStr = raw?.toString().toUpperCase() ?? '';
    if (statusStr.contains('OVERDUE')) return InvoiceStatus.overdue;
    final due = DateTime.tryParse(dueDateRaw?.toString() ?? '');
    if (due != null && due.isBefore(DateTime.now())) {
      return InvoiceStatus.overdue;
    }
    if (statusStr.contains('PARTIAL')) return InvoiceStatus.partial;
    if (balance > 0) return InvoiceStatus.unpaid;
    return InvoiceStatus.paid;
  }
}

// ── Parent messaging ─────────────────────────────────────────────────────────

class Conversation {
  final String id;
  final String title;
  final String? avatarInitials;
  final String lastMessage;
  final DateTime lastMessageAt;
  final int unreadCount;
  final bool isSchool; // true = school broadcast, false = class teacher chat

  const Conversation({
    required this.id,
    required this.title,
    required this.lastMessage,
    required this.lastMessageAt,
    this.avatarInitials,
    this.unreadCount = 0,
    this.isSchool = false,
  });

  factory Conversation.fromJson(Map<String, dynamic> json) => Conversation(
    id: (json['id'] ?? '').toString(),
    title: (json['title'] ?? json['name'] ?? 'Conversation').toString(),
    lastMessage: (json['lastMessage'] ?? json['preview'] ?? '').toString(),
    lastMessageAt:
        DateTime.tryParse((json['lastMessageAt'] ?? json['updatedAt'] ?? '').toString()) ??
        DateTime.now(),
    avatarInitials: json['avatarInitials']?.toString(),
    unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
    isSchool: json['isSchool'] == true ||
        (json['type'] ?? '').toString().toUpperCase() == 'SCHOOL',
  );
}

// ── Quick action shortcuts for parent home ───────────────────────────────────

enum ParentQuickAction {
  payFees,
  viewResults,
  checkAttendance,
  messageSchool,
  homework,
  transport,
  documents,
  support,
}

extension ParentQuickActionX on ParentQuickAction {
  String get label => switch (this) {
    ParentQuickAction.payFees => 'Pay Fees',
    ParentQuickAction.viewResults => 'Results',
    ParentQuickAction.checkAttendance => 'Attendance',
    ParentQuickAction.messageSchool => 'Message',
    ParentQuickAction.homework => 'Homework',
    ParentQuickAction.transport => 'Transport',
    ParentQuickAction.documents => 'Documents',
    ParentQuickAction.support => 'Support',
  };

  IconData get icon => switch (this) {
    ParentQuickAction.payFees => Icons.payments_outlined,
    ParentQuickAction.viewResults => Icons.assessment_outlined,
    ParentQuickAction.checkAttendance => Icons.check_circle_outline,
    ParentQuickAction.messageSchool => Icons.chat_outlined,
    ParentQuickAction.homework => Icons.assignment_outlined,
    ParentQuickAction.transport => Icons.directions_bus_outlined,
    ParentQuickAction.documents => Icons.folder_outlined,
    ParentQuickAction.support => Icons.support_outlined,
  };

  IconData get selectedIcon => switch (this) {
    ParentQuickAction.payFees => Icons.payments_rounded,
    ParentQuickAction.viewResults => Icons.assessment_rounded,
    ParentQuickAction.checkAttendance => Icons.check_circle_rounded,
    ParentQuickAction.messageSchool => Icons.chat_rounded,
    ParentQuickAction.homework => Icons.assignment_rounded,
    ParentQuickAction.transport => Icons.directions_bus_rounded,
    ParentQuickAction.documents => Icons.folder_rounded,
    ParentQuickAction.support => Icons.support_rounded,
  };
}
