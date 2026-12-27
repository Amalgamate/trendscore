import '../../models/models.dart';
import '../../data/api_client.dart';

/// Backend auth: `POST /auth/login` with `{ email|phone, password }`.
class AuthRepository {
  final ApiClient client;

  AuthRepository(this.client);

  Future<PhoneOtpChallenge> requestPhoneOtp(String phone) async {
    final raw = await client.post('/auth/phone-otp/request', {'phone': phone});
    final data = (raw as Map?)?.cast<String, dynamic>() ?? {};
    return PhoneOtpChallenge(
      challengeId: (data['challengeId'] ?? '').toString(),
      requiresOtp: data['requiresOtp'] != false,
      smsConfigured: data['smsConfigured'] as bool?,
      devOtp: data['devOtp']?.toString(),
      resendAfterSeconds: (data['resendAfterSeconds'] as num?)?.toInt() ?? 60,
      message: (data['message'] ?? '').toString(),
    );
  }

  Future<LoginResult> verifyPhoneOtp({
    required String phone,
    required String challengeId,
    required String code,
  }) async {
    final raw = await client.post('/auth/phone-otp/verify', {
      'phone': phone,
      'challengeId': challengeId,
      'code': code,
      'rememberMe': true,
    });
    final data = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final user = (data['user'] as Map?)?.cast<String, dynamic>() ?? {};
    final token = data['token'] as String?;
    if (token == null || token.isEmpty) {
      throw const ApiException(401, 'Invalid or expired verification code');
    }
    client.token = token;
    final refresh = data['refreshToken'] as String?;
    if (refresh != null && refresh.isNotEmpty) client.refreshToken = refresh;
    return LoginResult(
      session: _sessionOf(user),
      token: token,
      refreshToken: refresh,
    );
  }

  Future<LoginResult> login(String identifier, String password) async {
    final id = identifier.trim();
    final looksPhone = RegExp(r'^[+\d][\d\s-]{7,}$').hasMatch(id);
    final raw = await client.post('/auth/login', {
      if (looksPhone) 'phone': id else 'email': id.toLowerCase(),
      'password': password,
    });
    final data = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final user = (data['user'] as Map?)?.cast<String, dynamic>() ?? {};
    final token = data['token'] as String?;
    if (token == null || token.isEmpty) {
      throw const ApiException(401, 'Invalid credentials');
    }
    client.token = token;
    final refresh = data['refreshToken'] as String?;
    if (refresh != null && refresh.isNotEmpty) client.refreshToken = refresh;

    return LoginResult(
      session: _sessionOf(user),
      token: token,
      refreshToken: refresh,
      requiresOtp: data['requiresOtp'] == true,
      mustChangePassword: data['mustChangePassword'] == true,
    );
  }

  UserSession _sessionOf(Map<String, dynamic> user) {
    final first = (user['firstName'] ?? '').toString().trim();
    final last = (user['lastName'] ?? '').toString().trim();
    final name = '$first $last'.trim();
    final rawRoles = [
      if (user['role'] != null) user['role'].toString(),
      ...((user['roles'] as List?)?.map((r) => r.toString()) ?? const []),
    ].map((r) => r.toUpperCase()).toSet();

    UserRole role;
    if (rawRoles.contains('SUPER_ADMIN')) {
      role = UserRole.superAdmin;
    } else if (rawRoles.contains('ADMIN') ||
        rawRoles.contains('SCHOOL_ADMIN')) {
      role = UserRole.admin;
    } else if (rawRoles.contains('HEAD_TEACHER')) {
      role = UserRole.headTeacher;
    } else if (rawRoles.contains('TEACHER') ||
        rawRoles.contains('HEAD_OF_CURRICULUM') ||
        rawRoles.contains('TUTOR')) {
      role = UserRole.teacher;
    } else if (rawRoles.contains('PARENT') ||
        rawRoles.contains('GUARDIAN')) {
      role = UserRole.parent;
    } else {
      role = UserRole.staff;
    }

    return UserSession(
      name: name.isEmpty
          ? ((user['email'] ?? user['username'] ?? 'Staff') as String)
                .toString()
          : name,
      email: (user['email'] ?? '') as String,
      title: rawRoles.isEmpty
          ? 'Staff'
          : _titleCase(rawRoles.first.replaceAll('_', ' ')),
      role: role,
      userId: user['id']?.toString(),
      schoolId: user['schoolId']?.toString(),
    );
  }

  UserSession sessionFromUser(Map<String, dynamic> user) => _sessionOf(user);

  static String _titleCase(String s) => s
      .toLowerCase()
      .split(' ')
      .map((w) => w.isEmpty ? w : '${w[0].toUpperCase()}${w.substring(1)}')
      .join(' ');
}

class PhoneOtpChallenge {
  final String challengeId;
  final bool requiresOtp;
  final bool? smsConfigured;
  final String? devOtp;
  final int resendAfterSeconds;
  final String message;

  const PhoneOtpChallenge({
    required this.challengeId,
    required this.requiresOtp,
    required this.resendAfterSeconds,
    required this.message,
    this.smsConfigured,
    this.devOtp,
  });
}

class LoginResult {
  final UserSession session;
  final String token;
  final String? refreshToken;
  final bool requiresOtp;
  final bool mustChangePassword;

  const LoginResult({
    required this.session,
    required this.token,
    this.refreshToken,
    this.requiresOtp = false,
    this.mustChangePassword = false,
  });
}
