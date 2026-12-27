import '../../data/api_client.dart';

/// Live dashboard metrics, backed by the real endpoints:
/// - admin: `GET /dashboard/admin`
/// - teacher: `GET /dashboard/teacher?filter=today`
///
/// Response envelopes are unwrapped defensively; unknown keys fall back to 0
/// so a backend schema drift degrades to empty tiles instead of a crash.
class DashboardRepository {
  final ApiClient client;
  DashboardRepository(this.client);

  /// Returns a flat map of metric name → numeric value.
  Future<Map<String, double>> adminMetrics() async {
    final raw = await client.get('/dashboard/admin');
    return _flatten(raw);
  }

  Future<Map<String, double>> teacherMetrics() async {
    final raw = await client.get('/dashboard/teacher?filter=today');
    return _flatten(raw);
  }

  static Map<String, double> _flatten(dynamic data) {
    final out = <String, double>{};
    void put(String key, dynamic v) {
      if (v is num) out[key] = v.toDouble();
    }

    final root = (data as Map?)?.cast<String, dynamic>() ?? {};
    final payload = (root['data'] as Map?)?.cast<String, dynamic>() ?? root;
    for (final entry in payload.entries) {
      if (entry.value is num) {
        put(entry.key, entry.value);
      } else if (entry.value is Map) {
        final inner = (entry.value as Map).cast<String, dynamic>();
        for (final sub in inner.entries) {
          put('${entry.key}.${sub.key}', sub.value);
        }
      }
    }
    return out;
  }
}
