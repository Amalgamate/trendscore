import '../../data/api_client.dart';
import '../../models/models.dart';
import 'api_mappers.dart';

/// Live learner registry:
/// - list: `GET /learners?search=&page=` (paged; web `learnerAPI.getAll`)
/// - create: `POST /learners`
/// - single: `GET /learners/:id`
class LearnerRepository {
  final ApiClient client;
  LearnerRepository(this.client);

  Future<int> totalCount() async {
    final raw = await client.get('/learners/stats');
    final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final data = (root['data'] as Map?)?.cast<String, dynamic>() ?? root;
    final value = data['total'];
    if (value is num) return value.toInt();
    return int.tryParse(value?.toString() ?? '') ?? 0;
  }

  Future<List<Learner>> list({String search = '', int page = 1}) async {
    final qs = [
      if (search.isNotEmpty) 'search=${Uri.encodeQueryComponent(search)}',
      'page=$page',
    ].join('&');
    final raw = await client.get('/learners${qs.isEmpty ? '' : '?$qs'}');
    return ApiMappers.learnerList(ApiMappers.unwrapList(raw));
  }

  Future<Learner> create({
    required String firstName,
    required String lastName,
    required String admissionNumber,
    String? grade,
    String? stream,
    String? gender,
  }) async {
    final raw = await client.post('/learners', {
      'firstName': firstName,
      'lastName': lastName,
      'admissionNumber': admissionNumber,
      if (grade != null && grade.isNotEmpty) 'grade': grade,
      if (stream != null && stream.isNotEmpty) 'stream': stream,
      if (gender != null && gender.isNotEmpty) 'gender': gender,
    });
    final map = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final created = map['data'] ?? map['learner'] ?? map;
    return ApiMappers.learnerOf(created);
  }
}

/// Live fees:
/// - stats: `GET /fees/stats` → `{ billed, collected, outstanding, ... }`
/// - record: `POST /fees/payments`
///   `{ learnerId, amount, paymentMethod: CASH|BANK_TRANSFER|CHEQUE|MPESA|CARD|OTHER }`
class FeeRepository {
  final ApiClient client;
  FeeRepository(this.client);

  Future<String> exportInvoicesCsv() => client.getText('/fees/invoices/export');

  Future<FeeStats> stats() async {
    final raw =
        (await client.get('/fees/stats') as Map?)?.cast<String, dynamic>() ??
        {};
    final map = (raw['data'] as Map?)?.cast<String, dynamic>() ?? raw;
    return FeeStats(
      billed: ApiMappers.numOf(
        map['billed'] ?? map['totalBilled'] ?? map['totalExpected'],
      ),
      collected: ApiMappers.numOf(map['collected'] ?? map['totalCollected']),
      outstanding: ApiMappers.numOf(
        map['outstanding'] ?? map['totalOutstanding'],
      ),
    );
  }

  Future<List<Payment>> listRecentPayments() async {
    try {
      final raw = await client.get('/fees/invoices?limit=25');
      final list = ApiMappers.unwrapList(raw);
      final out = <Payment>[];
      for (final item in list) {
        if (item is Map) {
          final m = item.cast<String, dynamic>();
          final learner = m['learner'];
          final pmts = m['payments'];
          if (pmts is List) {
            for (final p in pmts) {
              if (p is Map) {
                out.add(
                  ApiMappers.paymentOf({
                    ...p.cast<String, dynamic>(),
                    'learner': learner,
                  }),
                );
              }
            }
          }
        }
      }
      out.sort((a, b) => b.date.compareTo(a.date));
      return out;
    } catch (_) {
      return const [];
    }
  }

  Future<void> recordPayment({
    required String learnerId,
    required double amount,
    required String method,
    String? referenceNumber,
  }) async {
    final cleanMethod = method
        .toUpperCase()
        .replaceAll('-', '')
        .replaceAll(' ', '');
    final normMethod = switch (cleanMethod) {
      'MPESA' => 'MPESA',
      'CASH' => 'CASH',
      'BANK' || 'BANKTRANSFER' => 'BANK_TRANSFER',
      'CHEQUE' => 'CHEQUE',
      'CARD' => 'CARD',
      _ => 'OTHER',
    };

    await client.post('/fees/payments', {
      'learnerId': learnerId,
      'amount': amount,
      'paymentMethod': normMethod,
      if (referenceNumber != null && referenceNumber.isNotEmpty)
        'referenceNumber': referenceNumber,
    });
  }
}

class FeeStats {
  final double billed;
  final double collected;
  final double outstanding;

  const FeeStats({
    required this.billed,
    required this.collected,
    required this.outstanding,
  });

  double get rate =>
      billed <= 0 ? 0 : (collected / billed).clamp(0, 1).toDouble();
}

/// Assignments repository.
/// - list: `GET /assignments?page=` returns teacher's own assignments
/// - create: `POST /assignments`
class AssignmentRepository {
  final ApiClient client;
  AssignmentRepository(this.client);

  Future<List<Assignment>> list({int page = 1}) async {
    try {
      final raw = await client.get('/assignments?page=$page&limit=50');
      final items = ApiMappers.unwrapList(raw);
      return items.whereType<Map>().map((m) {
        final d = m.cast<String, dynamic>();
        final cls = (d['class'] as Map?)?.cast<String, dynamic>() ?? {};
        final graded = ApiMappers.numOf(d['gradedCount'] ?? d['graded']);
        final submitted = ApiMappers.numOf(
          d['submittedCount'] ?? d['submitted'] ?? graded,
        );
        final total = ApiMappers.numOf(
          d['totalLearners'] ?? d['learnerCount'] ?? cls['size'],
        );
        return Assignment(
          id: (d['_id'] ?? d['id'] ?? '').toString(),
          title: (d['title'] ?? 'Assignment').toString(),
          className: (cls['name'] ?? d['class'] ?? '').toString(),
          subject: (d['subject'] ?? '').toString(),
          dueDate: (d['dueDate'] ?? d['due'] ?? '').toString(),
          submittedCount: submitted.round(),
          totalLearners: total.round(),
          status: (d['status'] ?? 'OPEN').toString().toUpperCase(),
        );
      }).toList();
    } catch (_) {
      return const [];
    }
  }
}

/// Schemes-of-work repository.
/// - list: `GET /schemes?page=` returns teacher's own schemes
class SchemeRepository {
  final ApiClient client;
  SchemeRepository(this.client);

  Future<List<SchemeOfWork>> list({int page = 1}) async {
    try {
      final raw = await client.get('/schemes?page=$page&limit=50');
      final items = ApiMappers.unwrapList(raw);
      return items.whereType<Map>().map((m) {
        final d = m.cast<String, dynamic>();
        final topics = ApiMappers.unwrapList(d['topics']);
        final total = ApiMappers.numOf(d['totalTopics'] ?? topics.length);
        final completed = ApiMappers.numOf(
          d['completedTopics'] ??
              topics.where((t) => (t as Map?)?['completed'] == true).length,
        );
        return SchemeOfWork(
          id: (d['_id'] ?? d['id'] ?? '').toString(),
          title: (d['title'] ?? 'Scheme').toString(),
          subject: (d['subject'] ?? '').toString(),
          grade: (d['grade'] ?? d['class'] ?? '').toString(),
          term: (d['term'] ?? '').toString(),
          year: (d['year'] ?? DateTime.now().year.toString()).toString(),
          totalTopics: total.round(),
          completedTopics: completed.round(),
        );
      }).toList();
    } catch (_) {
      return const [];
    }
  }
}
