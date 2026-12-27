import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// Errors surfaced to the UI layer.
class ApiException implements Exception {
  final int status;
  final String message;
  const ApiException(this.status, this.message);

  @override
  String toString() => message;
}

/// Minimal HTTP client mirroring the web `core.js`/`axiosConfig.js` contract:
/// - JWT Bearer auth (supported by `auth.middleware.ts` alongside cookies)
/// - single refresh attempt on 401 via `/auth/refresh`
/// - server error messages surfaced verbatim
class ApiClient {
  final String baseUrl;
  String? token;
  String? refreshToken;
  String? _csrfToken;
  Future<void> Function(String? token, String? refreshToken)? onTokensChanged;

  ApiClient({required this.baseUrl, this.token, this.refreshToken});

  bool get isConfigured => baseUrl.isNotEmpty;
  bool get isAuthed => token != null && token!.isNotEmpty;

  Uri uri(String path) => Uri.parse('$baseUrl$path');

  Map<String, String> get _headers => {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    if (isAuthed) 'Authorization': 'Bearer $token',
  };

  Future<dynamic> get(String path) => _send('GET', path, null);

  Future<String> getText(String path) async {
    final response = await _sendText('GET', path, retried: false);
    return response;
  }

  Future<String> _sendText(
    String method,
    String path, {
    required bool retried,
  }) async {
    final client = HttpClient()
      ..connectionTimeout = const Duration(seconds: 20);
    try {
      final request = await client.openUrl(method, uri(path));
      _headers.forEach(request.headers.set);
      request.headers.set(HttpHeaders.acceptHeader, 'text/csv');
      final response = await request.close().timeout(
        const Duration(seconds: 45),
      );
      final text = await response.transform(utf8.decoder).join();
      if (response.statusCode == 401 && isAuthed && !retried) {
        final refreshed = await _tryRefresh(client);
        if (refreshed) return _sendText(method, path, retried: true);
        throw const ApiException(401, 'Session expired. Please sign in again.');
      }
      if (response.statusCode >= 200 && response.statusCode < 300) return text;
      dynamic data;
      try {
        data = jsonDecode(text);
      } catch (_) {
        data = {'message': text};
      }
      throw ApiException(
        response.statusCode,
        _messageOf(data, response.statusCode),
      );
    } on SocketException {
      throw const ApiException(
        0,
        'No connection to the school server. Check your internet and try again.',
      );
    } on TimeoutException {
      throw const ApiException(
        0,
        'The school server took too long to respond. Try again.',
      );
    } finally {
      client.close();
    }
  }

  Future<dynamic> post(String path, Map<String, dynamic>? body) =>
      _send('POST', path, body);

  Future<dynamic> postWithCsrf(String path, Map<String, dynamic>? body) async {
    _csrfToken ??= await _fetchCsrfToken();
    try {
      return await _send(
        'POST',
        path,
        body,
        extraHeaders: {'X-CSRF-Token': _csrfToken!},
      );
    } on ApiException catch (error) {
      if (error.status != 403) rethrow;
      _csrfToken = await _fetchCsrfToken();
      return _send(
        'POST',
        path,
        body,
        extraHeaders: {'X-CSRF-Token': _csrfToken!},
      );
    }
  }

  Future<String> _fetchCsrfToken() async {
    final raw = await get('/auth/csrf');
    final data = (raw as Map?)?.cast<String, dynamic>() ?? const {};
    final value = data['token']?.toString() ?? '';
    if (value.isEmpty) {
      throw const ApiException(
        0,
        'Could not prepare a secure request. Please try again.',
      );
    }
    return value;
  }

  Future<dynamic> put(String path, Map<String, dynamic>? body) =>
      _send('PUT', path, body);

  Future<dynamic> patch(String path, Map<String, dynamic>? body) =>
      _send('PATCH', path, body);

  Future<dynamic> delete(String path) => _send('DELETE', path, null);

  void clearCsrfToken() => _csrfToken = null;

  Future<dynamic> _send(
    String method,
    String path,
    Map<String, dynamic>? body, {
    bool retried = false,
    Map<String, String>? extraHeaders,
  }) async {
    // Keep HttpClient's default certificate validation. Accepting arbitrary
    // certificates would expose school credentials and learner data to MITM.
    final client = HttpClient()
      ..connectionTimeout = const Duration(seconds: 20);
    try {
      final request = await client.openUrl(method, uri(path));
      _headers.forEach(request.headers.set);
      extraHeaders?.forEach(request.headers.set);
      if (body != null) {
        request.write(jsonEncode(body));
      }
      final response = await request.close().timeout(
        const Duration(seconds: 45),
      );
      final text = await response.transform(utf8.decoder).join();
      dynamic data;
      try {
        data = text.isEmpty ? null : jsonDecode(text);
      } catch (_) {
        data = {'message': text};
      }

      if (response.statusCode == 401 && isAuthed && !retried) {
        final refreshed = await _tryRefresh(client);
        client.close();
        if (refreshed) {
          return _send(
            method,
            path,
            body,
            retried: true,
            extraHeaders: extraHeaders,
          );
        }
        throw const ApiException(401, 'Session expired. Please sign in again.');
      }

      if (response.statusCode >= 200 && response.statusCode < 300) {
        return data;
      }
      throw ApiException(
        response.statusCode,
        _messageOf(data, response.statusCode),
      );
    } on SocketException {
      throw const ApiException(
        0,
        'No connection to the school server. Check your internet and try again.',
      );
    } on TimeoutException {
      throw const ApiException(
        0,
        'The school server took too long to respond. Try again.',
      );
    } finally {
      client.close();
    }
  }

  Future<bool> _tryRefresh(HttpClient client) async {
    if (refreshToken == null || refreshToken!.isEmpty) return false;
    try {
      final request = await client.openUrl('POST', uri('/auth/refresh'));
      request.headers.contentType = ContentType.json;
      request.write(jsonEncode({'refreshToken': refreshToken}));
      final response = await request.close();
      final text = await response.transform(utf8.decoder).join();
      if (response.statusCode != 200) return false;
      final data = jsonDecode(text) as Map<String, dynamic>;
      final next = data['token'] as String?;
      if (next == null || next.isEmpty) return false;
      token = next;
      final nextRefresh = data['refreshToken'] as String?;
      if (nextRefresh != null && nextRefresh.isNotEmpty) {
        refreshToken = nextRefresh;
      }
      await onTokensChanged?.call(token, refreshToken);
      return true;
    } catch (_) {
      return false;
    }
  }

  static String _messageOf(dynamic data, int status) {
    if (data is Map<String, dynamic>) {
      final m = data['message'];
      if (m is String && m.isNotEmpty) return m;
      final err = data['error'];
      if (err is String && err.isNotEmpty) return err;
      if (err is Map && err['message'] is String) {
        return err['message'] as String;
      }
    }
    return 'Request failed (HTTP $status).';
  }
}
