import '../../data/api_client.dart';
import '../../models/models.dart';

class ImpersonationRepository {
  final ApiClient client;
  ImpersonationRepository(this.client);

  final Map<String, List<ImpersonationCandidate>> _cache = {};
  final Map<String, DateTime> _cachedAt = {};

  Future<List<ImpersonationCandidate>> search(String query) async {
    final normalized = query.trim();
    if (normalized.isEmpty) return directoryPage(offset: 0);
    final cacheKey = normalized.toLowerCase().isEmpty
        ? '__directory'
        : normalized.toLowerCase();
    final cached = _cache[cacheKey];
    final cachedAt = _cachedAt[cacheKey];
    if (cached != null &&
        cachedAt != null &&
        DateTime.now().difference(cachedAt) < const Duration(minutes: 1)) {
      return cached;
    }

    final q = Uri.encodeQueryComponent(normalized);
    final raw = await client.get('/admin/impersonate/search?q=$q&limit=10');
    final results = _candidatesFromRaw(raw);
    _cache[cacheKey] = results;
    _cachedAt[cacheKey] = DateTime.now();
    return results;
  }

  Future<List<ImpersonationCandidate>> directoryPage({
    required int offset,
  }) async {
    final cacheKey = '__directory:$offset';
    final cached = _cache[cacheKey];
    final cachedAt = _cachedAt[cacheKey];
    if (cached != null &&
        cachedAt != null &&
        DateTime.now().difference(cachedAt) < const Duration(minutes: 1)) {
      return cached;
    }
    final raw = await client.get(
      '/admin/impersonate/search?q=&mode=directory&limit=100&offset=$offset',
    );
    final results = _candidatesFromRaw(raw);
    _cache[cacheKey] = results;
    _cachedAt[cacheKey] = DateTime.now();
    return results;
  }

  List<ImpersonationCandidate> _candidatesFromRaw(dynamic raw) {
    final list = _unwrapList(raw);
    return list
        .map((item) {
          final m = (item as Map?)?.cast<String, dynamic>() ?? {};
          final first = (m['firstName'] ?? '').toString();
          final last = (m['lastName'] ?? '').toString();
          final name = '$first $last'.trim();
          final classes = <String>[];
          if (m['classesAsTeacher'] is List) {
            for (final c in m['classesAsTeacher']) {
              if (c is Map && c['name'] != null) {
                classes.add(c['name'].toString());
              }
            }
          }
          return ImpersonationCandidate(
            id: (m['id'] ?? '').toString(),
            name: name.isEmpty ? (m['email'] ?? 'User').toString() : name,
            email: (m['email'] ?? '').toString(),
            phone: (m['phone'] ?? '').toString(),
            role: (m['role'] ?? 'STAFF').toString(),
            staffId: m['staffId']?.toString(),
            status: (m['status'] ?? 'ACTIVE').toString(),
            classes: classes,
          );
        })
        .where((candidate) {
          final role = candidate.role.toUpperCase();
          return role != 'PARENT' && role != 'STUDENT' && role != 'SUPER_ADMIN';
        })
        .toList();
  }

  Future<ImpersonationStartResult> start(String targetUserId) async {
    final raw = await client.postWithCsrf('/admin/impersonate/start', {
      'targetUserId': targetUserId,
    });
    final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final data = (root['data'] as Map?)?.cast<String, dynamic>() ?? root;
    final token = (data['accessToken'] ?? data['token'] ?? '').toString();
    if (token.isEmpty) {
      throw const ApiException(
        502,
        'The server did not return an impersonation session. Try again.',
      );
    }
    final userMap =
        (data['impersonatedUser'] as Map?)?.cast<String, dynamic>() ?? {};
    final originalAdminId = (data['originalAdminId'] ?? '').toString();

    return ImpersonationStartResult(
      accessToken: token,
      userId: (userMap['id'] ?? targetUserId).toString(),
      name: (userMap['name'] ?? '').toString(),
      email: (userMap['email'] ?? '').toString(),
      role: (userMap['role'] ?? 'TEACHER').toString(),
      originalAdminId: originalAdminId,
    );
  }

  Future<void> stop() async {
    await client.postWithCsrf('/admin/impersonate/stop', {});
  }

  static List<dynamic> _unwrapList(dynamic raw) {
    if (raw is List) return raw;
    if (raw is Map) {
      final m = raw.cast<String, dynamic>();
      for (final key in ['data', 'users', 'results']) {
        if (m[key] is List) return m[key] as List;
      }
    }
    return const [];
  }
}

class ImpersonationStartResult {
  final String accessToken;
  final String userId;
  final String name;
  final String email;
  final String role;
  final String originalAdminId;

  const ImpersonationStartResult({
    required this.accessToken,
    required this.userId,
    required this.name,
    required this.email,
    required this.role,
    required this.originalAdminId,
  });
}
