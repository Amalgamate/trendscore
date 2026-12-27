import '../../models/models.dart';
import '../../data/api_client.dart';

/// Data access for the parent / guardian role.
///
/// Endpoints (all behind parent auth middleware):
/// - `GET /dashboard/parent/metrics` — family overview: children, fee totals, attendance, unread count
/// - `GET /fees/parent/invoices` — invoices for the parent's children
/// - `GET /attendance/parent/learner/:learnerId/summary` — attendance summary for a child
/// - `GET /reports/parent/learner/:learnerId/analytics` — performance analytics for a child
/// - `GET /messages/parent/conversations` — chat / broadcast conversations
///
/// Response envelopes are unwrapped defensively — unknown keys degrade to
/// safe defaults so schema drift shows empty tiles instead of crashing.
class ParentRepository {
  final ApiClient client;
  ParentRepository(this.client);

  /// Fetches the aggregated family overview.
  Future<ParentMetrics> getParentMetrics() async {
    final raw = await client.get('/dashboard/parent/metrics');
    return _metricsOf(raw);
  }

  /// Fetches all fee invoices for the parent's children.
  Future<List<Invoice>> getInvoices({String? learnerId}) async {
    final path = learnerId == null
        ? '/fees/parent/invoices'
        : '/fees/parent/invoices?learnerId=$learnerId';
    final raw = await client.get(path);
    return _invoiceList(raw);
  }

  /// Fetches attendance summary for a specific child.
  Future<Map<String, dynamic>> getLearnerAttendance(String learnerId) async {
    final raw = await client.get(
      '/attendance/parent/learner/$learnerId/summary',
    );
    final data = (raw as Map?)?.cast<String, dynamic>() ?? {};
    return (data['data'] as Map?)?.cast<String, dynamic>() ?? data;
  }

  /// Fetches performance analytics for a specific child.
  Future<Map<String, dynamic>> getLearnerAnalytics(String learnerId) async {
    final raw = await client.get(
      '/reports/parent/learner/$learnerId/analytics',
    );
    final data = (raw as Map?)?.cast<String, dynamic>() ?? {};
    return (data['data'] as Map?)?.cast<String, dynamic>() ?? data;
  }

  /// Fetches messaging conversations (school broadcasts + class chats).
  Future<List<Conversation>> getConversations() async {
    final raw = await client.get('/messages/parent/conversations');
    return _conversationList(raw);
  }

  // ── Mappers ──────────────────────────────────────────────────────────────

  static ParentMetrics _metricsOf(dynamic raw) {
    final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final payload = (root['data'] as Map?)?.cast<String, dynamic>() ?? root;

    // Children array may be under `children`, `learners`, or `students`.
    final childrenRaw = _findList(payload, ['children', 'learners', 'students']);
    final children = childrenRaw.map(_childOf).toList();

    // Fee totals may be at root or nested under `fees`.
    final feesNode = (payload['fees'] as Map?)?.cast<String, dynamic>();
    final feeSource = feesNode ?? payload;

    return ParentMetrics(
      children: children,
      totalFeeBalance: _numOf(feeSource['totalBalance'] ??
          feeSource['totalFeeBalance'] ??
          payload['totalFeeBalance']),
      totalFeePaid: _numOf(feeSource['totalPaid'] ??
          feeSource['totalFeePaid'] ??
          payload['totalFeePaid']),
      totalFeeTotal: _numOf(feeSource['totalAmount'] ??
          feeSource['totalFeeTotal'] ??
          payload['totalFeeTotal']),
      familyAttendanceRate: _numOf(
        payload['familyAttendanceRate'] ??
            payload['avgAttendance'] ??
            payload['attendanceRate'],
      ),
      familyAverageScore: _numOf(
        payload['familyAverageScore'] ??
            payload['avgScore'] ??
            payload['averageScore'],
      ),
      unreadMessages:
          (payload['unreadMessages'] as num?)?.toInt() ??
          (payload['unreadCount'] as num?)?.toInt() ??
          0,
    );
  }

  static Child _childOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    final first = (m['firstName'] ?? '').toString().trim();
    final last = (m['lastName'] ?? '').toString().trim();
    final name = '$first $last'.trim();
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
    // Fee info may be nested under `fees` or at the child level.
    final feesNode = (m['fees'] as Map?)?.cast<String, dynamic>();
    final feeSource = feesNode ?? m;
    return Child(
      id: (m['id'] ?? m['learnerId'] ?? '').toString(),
      admissionNo: (m['admissionNumber'] ?? m['admissionNo'] ?? '').toString(),
      name: name.isEmpty ? 'Scholar' : name,
      className: className,
      gender: (m['gender'] ?? '').toString().toUpperCase().startsWith('F')
          ? 'F'
          : 'M',
      attendanceRate: _numOf(m['attendanceRate'] ?? m['attendance']),
      averageScore: _numOf(m['averageScore'] ?? m['average']),
      feeBalance: _numOf(feeSource['balance'] ?? feeSource['feeBalance']),
      feePaid: _numOf(feeSource['paid'] ?? feeSource['feePaid']),
      feeTotal: _numOf(feeSource['total'] ?? feeSource['feeTotal'] ??
          feeSource['amountDue']),
      photoUrl: m['photoUrl']?.toString(),
    );
  }

  static List<Invoice> _invoiceList(dynamic raw) {
    final list = _findList(raw, ['data', 'invoices', 'items', 'results']);
    return list.map((e) {
      if (e is Map<String, dynamic>) {
        return Invoice.fromJson(e);
      }
      return Invoice.fromJson((e as Map).cast<String, dynamic>());
    }).toList();
  }

  static List<Conversation> _conversationList(dynamic raw) {
    final list = _findList(raw, ['data', 'conversations', 'items', 'results']);
    return list.map((e) {
      if (e is Map<String, dynamic>) {
        return Conversation.fromJson(e);
      }
      return Conversation.fromJson((e as Map).cast<String, dynamic>());
    }).toList();
  }

  /// Tries multiple keys to find a list inside an envelope.
  static List<dynamic> _findList(dynamic raw, List<String> keys) {
    if (raw is List) return raw;
    if (raw is Map) {
      final map = raw.cast<String, dynamic>();
      for (final key in keys) {
        final v = map[key];
        if (v is List) return v;
        if (v is Map) {
          final inner = v.cast<String, dynamic>();
          for (final k2 in ['items', 'results', 'rows']) {
            if (inner[k2] is List) return inner[k2] as List;
          }
        }
      }
    }
    return const [];
  }

  static double _numOf(dynamic v) {
    if (v is num) return v.toDouble();
    return double.tryParse(v?.toString() ?? '') ?? 0;
  }
}
