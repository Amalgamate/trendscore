import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../models/platform_school.dart';

class PlatformConsoleRepository {
  static const _baseUrl = 'https://admin.trendscore.co.ke/api';
  static const _cookieKey = 'ts_platform_console_cookie';
  static const _secureStorage = FlutterSecureStorage();

  Future<bool> get hasSession async =>
      (await _secureStorage.read(key: _cookieKey))?.isNotEmpty ?? false;

  Future<void> login(String email, String password) async {
    final response = await _send(
      'POST',
      '/login',
      body: {'email': email, 'password': password},
      includeCookie: false,
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw _apiError(response.body, response.statusCode);
    }
    final cookieHeader = response.setCookie;
    final cookie = cookieHeader
        .split(',')
        .map((line) => line.split(';').first.trim())
        .where((line) => line.startsWith('trends_core_token='))
        .firstWhere((line) => line.isNotEmpty, orElse: () => '');
    if (cookie.isEmpty) {
      throw const HttpException('Platform Console did not return a session.');
    }
    await _secureStorage.write(key: _cookieKey, value: cookie);
  }

  Future<List<PlatformSchool>> listSchools() async {
    final response = await _send('GET', '/deploy/targets');
    if (response.statusCode == 401) await logout();
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw _apiError(response.body, response.statusCode);
    }
    final decoded = jsonDecode(response.body);
    final rows = decoded is Map ? decoded['targets'] : null;
    if (rows is! List) {
      throw const HttpException('Invalid school directory response.');
    }
    List<dynamic> runtimeRows = const [];
    try {
      final runtime = await _send('GET', '/runtime');
      if (runtime.statusCode == 401) await logout();
      if (runtime.statusCode >= 200 && runtime.statusCode < 300) {
        final runtimeJson = jsonDecode(runtime.body);
        if (runtimeJson is Map && runtimeJson['instances'] is List) {
          runtimeRows = runtimeJson['instances'] as List;
        }
      }
    } catch (_) {
      // The manifest still provides the school directory when Docker metrics
      // are temporarily unavailable.
    }
    return rows
        .whereType<Map>()
        .where((row) => ['stack', 'main'].contains(row['kind']))
        .map((row) {
          final target = row.cast<String, dynamic>();
          final project = target['composeProject']?.toString() ?? '';
          final runtime = runtimeRows.whereType<Map>().cast<Map>().firstWhere(
            (instance) => instance['composeProject']?.toString() == project,
            orElse: () => const {},
          );
          final archived = target['archived'] == true;
          final paused =
              target['paused'] == true ||
              (!archived && runtime['status'] == 'Offline');
          return PlatformSchool.fromJson({
            ...target,
            'tenantKey': target['id'],
            'name': target['label'] ?? target['name'],
            'status': archived
                ? 'Archived'
                : paused
                ? 'Paused'
                : runtime['status'] ?? 'Offline',
            'paused': paused,
            'archived': archived,
            'version': runtime['version'],
            'created': runtime['created'],
            'containers': runtime['containers'],
            'runningContainers': runtime['runningContainers'],
            'storageGb': runtime['storage'],
          });
        })
        .toList();
  }

  Future<void> lifecycleAction(String composeProject, String action) async {
    final serverAction = switch (action) {
      'pause' => 'stop',
      'resume' => 'start',
      _ => action,
    };
    final response = await _send(
      'POST',
      '/instances/${Uri.encodeComponent(composeProject)}/${Uri.encodeComponent(serverAction)}',
      body: const {},
    );
    if (response.statusCode == 401) await logout();
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw _apiError(response.body, response.statusCode);
    }
  }

  Future<void> decommission(String schoolId, String schoolName) async {
    final response = await _send(
      'POST',
      '/billing/schools/${Uri.encodeComponent(schoolId)}/decommission',
      body: {'confirmName': schoolName},
    );
    if (response.statusCode == 401) await logout();
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw _apiError(response.body, response.statusCode);
    }
  }

  Future<void> logout() => _secureStorage.delete(key: _cookieKey);

  Future<HttpClientResponseData> _send(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool includeCookie = true,
  }) async {
    final client = HttpClient()
      ..connectionTimeout = const Duration(seconds: 20);
    try {
      final request = await client.openUrl(method, Uri.parse('$_baseUrl$path'));
      request.headers.set(HttpHeaders.acceptHeader, 'application/json');
      request.headers.set(HttpHeaders.contentTypeHeader, 'application/json');
      if (includeCookie) {
        final cookie = await _secureStorage.read(key: _cookieKey);
        if (cookie != null && cookie.isNotEmpty) {
          request.headers.set(HttpHeaders.cookieHeader, cookie);
        }
      }
      if (body != null) request.write(jsonEncode(body));
      final response = await request.close().timeout(
        const Duration(seconds: 45),
      );
      final responseBody = await response.transform(utf8.decoder).join();
      return HttpClientResponseData(
        response.statusCode,
        responseBody,
        response.headers.value(HttpHeaders.setCookieHeader) ?? '',
      );
    } finally {
      client.close(force: true);
    }
  }

  HttpException _apiError(String body, int status) {
    try {
      final decoded = jsonDecode(body);
      if (decoded is Map && decoded['error'] is String) {
        return HttpException(decoded['error'] as String);
      }
    } catch (_) {}
    return HttpException('Platform Console request failed (HTTP $status).');
  }
}

class HttpClientResponseData {
  final int statusCode;
  final String body;
  final String setCookie;
  const HttpClientResponseData(this.statusCode, this.body, this.setCookie);
}
