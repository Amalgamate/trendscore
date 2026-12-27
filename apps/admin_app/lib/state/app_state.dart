import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../data/api_client.dart';
import '../data/repositories/academic_repository.dart';
import '../data/repositories/attendance_repository.dart';
import '../data/repositories/auth_repository.dart';
import '../data/repositories/broadcast_repository.dart';
import '../data/repositories/class_repository.dart';
import '../data/repositories/impersonation_repository.dart';
import '../data/repositories/dashboard_repository.dart';
import '../data/repositories/school_repository.dart';
import '../data/repositories/staff_repository.dart';
import '../data/repositories/notification_repository.dart';
import '../data/repositories/chat_repository.dart';
import '../models/models.dart';
import '../models/school_directory.dart';

/// Application-wide state for release v0.1.1 (live backend).
///
/// All data comes from the connected school's API once a school is
/// selected. Until then every collection is empty — no sample data ships
/// in the app.
class AppState extends ChangeNotifier {
  UserSession? session;
  bool busy = false;
  bool stoppingImpersonation = false;
  bool loadingClock = false;
  Timer? _inboxPoller;

  // ── Connected school ────────────────────────────────────────────────────
  static const _schoolSlugKey = 'ts_connected_subdomain';
  static const _tokenKey = 'ts_auth_token';
  static const _refreshKey = 'ts_auth_refresh';
  static const _secureTokenKey = 'ts_auth_token';
  static const _secureRefreshKey = 'ts_auth_refresh';
  static const _secureStorage = FlutterSecureStorage();

  ConnectedSchool? school;
  ApiClient? api;
  bool get hasSchool => school != null;

  // ── Repositories (assigned in connectSchool) ────────────────────────────
  late SchoolRepository schoolRepo;
  late AuthRepository _authRepo;
  late DashboardRepository _dashboardRepo;
  late StaffRepository _staffRepo;
  late LeaveRepository _leaveRepo;
  late LearnerRepository _learnerRepo;
  late FeeRepository _feeRepo;
  late AttendanceRepository _attendanceRepo;
  late BroadcastRepository _broadcastRepo;
  late ClassRepository _classRepo;
  late ImpersonationRepository _impersonationRepo;
  late AssignmentRepository _assignmentRepo;
  late SchemeRepository _schemeRepo;
  late NotificationRepository _notificationRepo;
  late ChatRepository _chatRepo;

  UserSession? _originalAdminSession;
  String? _originalAdminToken;
  String? _originalAdminRefreshToken;

  bool get isImpersonating => session?.isImpersonated == true;

  @override
  void dispose() {
    _inboxPoller?.cancel();
    super.dispose();
  }

  // ── Collections consumed by the screens ─────────────────────────────────
  final List<StaffMember> staff = [];
  final List<StaffMember> liveFeed = [];
  bool loadingStaff = false;
  String? staffError;
  bool loadingLiveFeed = false;
  String? liveFeedError;
  bool loadingLeave = false;
  String? leaveError;
  bool loadingFees = false;
  String? feesError;
  bool loadingClasses = false;
  String? classesError;
  final List<LeaveRequest> leaveRequests = [];
  final List<Learner> learners = [];
  bool loadingLearners = false;
  String? learnersError;
  bool loadingLearnerCount = false;
  String? learnerCountError;
  int? learnerCount;
  final List<AppNotification> notifications = [];
  bool loadingNotifications = false;
  String? notificationsError;
  final Map<String, bool> notificationPreferences = {
    'inAppEnabled': true,
    'general': true,
    'approvals': true,
    'systemUpdates': true,
  };
  final List<Map<String, dynamic>> chatConversations = [];
  bool loadingChatInbox = false;
  String? chatInboxError;
  int chatUnreadCount = 0;

  int get unreadNotificationCount =>
      chatUnreadCount +
      (notificationPreferences['inAppEnabled'] == false
              ? const <AppNotification>[]
              : notifications)
          .where(
            (notification) =>
                !notification.isRead &&
                notificationPreferences[notification.preferenceGroup] != false,
          )
          .length;

  List<AppNotification> get visibleNotifications =>
      notificationPreferences['inAppEnabled'] == false
      ? const <AppNotification>[]
      : notifications
            .where(
              (notification) =>
                  notificationPreferences[notification.preferenceGroup] !=
                  false,
            )
            .toList(growable: false);
  final List<Payment> payments = [];
  final List<BroadcastMessage> broadcasts = [];
  final List<SchoolClass> classes = [];
  final List<TimetableSlot> schedules = [];
  final Map<String, double> adminMetrics = {};
  final Map<String, double> teacherMetrics = {};
  final List<Assignment> assignments = [];
  bool loadingAssignments = false;
  String? assignmentsError;
  final List<SchemeOfWork> schemes = [];
  bool loadingSchemes = false;
  String? schemesError;

  /// Local (unsaved) register marks, keyed classId → learnerId → status.
  final Map<String, Map<String, AttendanceStatus>> registers = {};

  // ── Live-derived values ─────────────────────────────────────────────────
  DateTime? clockedInAt;
  bool get isClockedIn => clockedInAt != null;
  Duration get onDutyFor => clockedInAt == null
      ? Duration.zero
      : DateTime.now().difference(clockedInAt!);

  int get totalLearners {
    if (learnerCount != null) return learnerCount!;
    final fromMetrics =
        adminMetrics['stats.totalStudents'] ??
        adminMetrics['totalStudents'] ??
        adminMetrics['stats.activeStudents'] ??
        adminMetrics['activeStudents'];
    if (fromMetrics != null && fromMetrics > 0) return fromMetrics.toInt();
    return learners.length;
  }

  int get totalStaff {
    final fromMetrics =
        adminMetrics['stats.totalTeachers'] ??
        adminMetrics['totalTeachers'] ??
        adminMetrics['stats.activeTeachers'] ??
        adminMetrics['activeTeachers'];
    if (fromMetrics != null && fromMetrics > 0) return fromMetrics.toInt();
    return staff.length;
  }

  int get onDutyNow {
    final list = liveFeed.isNotEmpty ? liveFeed : staff;
    return list
        .where(
          (s) =>
              s.status == ShiftStatus.onDuty ||
              s.status == ShiftStatus.late ||
              s.status == ShiftStatus.onTime,
        )
        .length;
  }

  int get pendingLeaveCount =>
      leaveRequests.where((l) => l.status == LeaveStatus.pending).length;

  double get feesCollected => _feeStats?.collected ?? 0;
  double get feesBilled => _feeStats?.billed ?? 0;
  double get feesOutstanding => _feeStats?.outstanding ?? 0;
  double get collectionRate => _feeStats?.rate ?? 0;

  /// Learners whose attendance is below 80% — from dashboard metrics or
  /// the local learner list, whichever has data.
  int get attendanceDefaulters {
    final fromMetrics =
        adminMetrics['stats.lowAttendanceCount'] ??
        adminMetrics['lowAttendanceCount'] ??
        adminMetrics['stats.attendanceDefaulters'] ??
        adminMetrics['attendanceDefaulters'];
    if (fromMetrics != null && fromMetrics > 0) return fromMetrics.toInt();
    return learners.where((l) => l.attendanceRate < 80).length;
  }

  /// Overdue gradebook submissions — from dashboard metrics.
  int get gradebookOverdue {
    final fromMetrics =
        adminMetrics['stats.gradebookOverdue'] ??
        adminMetrics['gradebookOverdue'] ??
        adminMetrics['overdueSubmissions'];
    if (fromMetrics != null && fromMetrics > 0) return fromMetrics.toInt();
    return 0;
  }

  FeeStats? _feeStats;

  // ── Startup restore ─────────────────────────────────────────────────────

  /// Restores the connected school + auth tokens from local storage.
  /// Called once from RootSwitcher at launch.
  Future<void> restoreState() async {
    final prefs = await SharedPreferences.getInstance();
    final subdomain = prefs.getString(_schoolSlugKey);
    final token = await _secureStorage.read(key: _secureTokenKey);
    final refresh = await _secureStorage.read(key: _secureRefreshKey);
    // Remove credentials written by older builds to unencrypted preferences.
    await prefs.remove(_tokenKey);
    await prefs.remove(_refreshKey);

    if (subdomain != null && subdomain.isNotEmpty) {
      try {
        await connectSchool(baseUrlFor(subdomain), persist: false);
      } catch (_) {
        // Offline or transient failure: keep the slug and continue with a
        // best-effort school entry so the login screen stays usable.
        final base = baseUrlFor(subdomain);
        api = ApiClient(baseUrl: base);
        school = ConnectedSchool(
          subdomain: subdomain,
          apiBaseUrl: base,
          name: subdomain,
        );
        _bindRepositories();
      }
    }

    if (token != null && token.isNotEmpty && school != null) {
      api!.token = token;
      api!.refreshToken = refresh;
      api!.onTokensChanged = _persistTokens;
      try {
        final raw = await api!.get('/auth/me');
        final outer = (raw as Map?)?.cast<String, dynamic>() ?? {};
        final user = (outer['data'] as Map?)?.cast<String, dynamic>() ?? outer;
        final userResult = AuthRepository(api!).sessionFromUser(user);
        if (user['passwordResetToken'] != null) {
          throw const ApiException(403, 'Password change required');
        }
        session = userResult;
        _startInboxPolling();
      } catch (error) {
        if (error is ApiException && error.status == 0) return;
        session = null;
        api!.token = null;
        api!.refreshToken = null;
        await _clearTokens();
      }
    }
  }

  static String baseUrlFor(String raw) {
    final cleaned = raw.trim().toLowerCase();
    if (cleaned.startsWith('http')) {
      return cleaned.replaceAll(RegExp(r'/+$'), '');
    }
    return 'https://$cleaned.trendscore.co.ke/api';
  }

  // ── School connection ───────────────────────────────────────────────────

  /// Validates the subdomain against the school's branding endpoint,
  /// then builds the API client + repositories.
  Future<void> connectSchool(String baseUrl, {bool persist = true}) async {
    final probe = ApiClient(baseUrl: baseUrl);
    final resolved = await SchoolRepository(probe).validate(baseUrl);
    school = resolved;
    api = probe;
    _bindRepositories();
    probe.onTokensChanged = _persistTokens;
    if (persist) {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_schoolSlugKey, baseUrl);
    }
    notifyListeners();
  }

  void _bindRepositories() {
    schoolRepo = SchoolRepository(api!);
    _authRepo = AuthRepository(api!);
    _dashboardRepo = DashboardRepository(api!);
    _staffRepo = StaffRepository(api!);
    _leaveRepo = LeaveRepository(api!);
    _learnerRepo = LearnerRepository(api!);
    _feeRepo = FeeRepository(api!);
    _attendanceRepo = AttendanceRepository(api!);
    _broadcastRepo = BroadcastRepository(api!);
    _classRepo = ClassRepository(api!);
    _impersonationRepo = ImpersonationRepository(api!);
    _assignmentRepo = AssignmentRepository(api!);
    _schemeRepo = SchemeRepository(api!);
    _notificationRepo = NotificationRepository(api!);
    _chatRepo = ChatRepository(api!);
  }

  /// Switches school: clears school + session so the connect flow restarts.
  Future<void> disconnectSchool() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_schoolSlugKey);
    await _clearTokens();
    school = null;
    api = null;
    session = null;
    clockedInAt = null;
    staff.clear();
    liveFeed.clear();
    leaveRequests.clear();
    learners.clear();
    notifications.clear();
    notificationsError = null;
    chatConversations.clear();
    chatUnreadCount = 0;
    chatInboxError = null;
    payments.clear();
    broadcasts.clear();
    adminMetrics.clear();
    teacherMetrics.clear();
    _feeStats = null;
    loadingLearners = false;
    learnersError = null;
    loadingLearnerCount = false;
    learnerCountError = null;
    learnerCount = null;
    notifyListeners();
  }

  // ── Auth ────────────────────────────────────────────────────────────────

  Future<PhoneOtpChallenge> requestPhoneOtp(String phone) =>
      _authRepo.requestPhoneOtp(phone);

  Future<void> verifyPhoneOtp({
    required String phone,
    required String challengeId,
    required String code,
  }) async {
    busy = true;
    notifyListeners();
    try {
      final result = await _authRepo.verifyPhoneOtp(
        phone: phone,
        challengeId: challengeId,
        code: code,
      );
      session = result.session;
      api!.token = result.token;
      api!.refreshToken = result.refreshToken;
      api!.onTokensChanged = _persistTokens;
      await _persistTokens(result.token, result.refreshToken);
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('ts_user_name', session!.name);
      await prefs.setString('ts_user_email', session!.email);
      await prefs.setString('ts_user_title', session!.title);
      await prefs.setString('ts_user_role', session!.role.label);
      await prefs.setString('ts_user_role_key', session!.role.name);
      await prefs.setString('ts_user_id', session!.userId ?? '');
      await prefs.setString('ts_user_school_id', session!.schoolId ?? '');
      _startInboxPolling();
      notifyListeners();
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> signIn(String identifier, String password) async {
    busy = true;
    notifyListeners();
    try {
      final result = await _authRepo.login(identifier, password);
      if (result.mustChangePassword || result.requiresOtp) {
        api!.token = null;
        api!.refreshToken = null;
        await _clearTokens();
        throw ApiException(
          result.mustChangePassword ? 403 : 409,
          result.mustChangePassword
              ? 'Please set a new password on the web portal first.'
              : 'This school requires phone verification. Return to the phone verification step and request a code. If a code cannot be sent, ask the school administrator to configure SMS or turn off OTP.',
        );
      }

      final prefs = await SharedPreferences.getInstance();
      session = result.session;
      api!.token = result.token;
      api!.refreshToken = result.refreshToken;
      api!.onTokensChanged = _persistTokens;
      await _persistTokens(result.token, result.refreshToken);
      await prefs.setString('ts_user_name', session!.name);
      await prefs.setString('ts_user_email', session!.email);
      await prefs.setString('ts_user_title', session!.title);
      await prefs.setString('ts_user_role', session!.role.label);
      await prefs.setString('ts_user_role_key', session!.role.name);
      await prefs.setString('ts_user_id', session!.userId ?? '');
      await prefs.setString('ts_user_school_id', session!.schoolId ?? '');

      _startInboxPolling();

      notifyListeners();
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> loadAssignments() async {
    if (loadingAssignments) return;
    loadingAssignments = true;
    assignmentsError = null;
    notifyListeners();
    try {
      final data = await _assignmentRepo.list();
      assignments
        ..clear()
        ..addAll(data);
    } catch (e) {
      assignmentsError = e.toString();
    } finally {
      loadingAssignments = false;
      notifyListeners();
    }
  }

  Future<void> loadSchemes() async {
    if (loadingSchemes) return;
    loadingSchemes = true;
    schemesError = null;
    notifyListeners();
    try {
      final data = await _schemeRepo.list();
      schemes
        ..clear()
        ..addAll(data);
    } catch (e) {
      schemesError = e.toString();
    } finally {
      loadingSchemes = false;
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    _inboxPoller?.cancel();
    _inboxPoller = null;
    try {
      await api?.post('/auth/logout', {});
    } catch (_) {
      // Local credentials are still cleared if the server cannot be reached.
    }
    await _clearTokens();
    session = null;
    api!.token = null;
    api!.refreshToken = null;
    clockedInAt = null;
    staff.clear();
    liveFeed.clear();
    leaveRequests.clear();
    learners.clear();
    notifications.clear();
    notificationsError = null;
    chatConversations.clear();
    chatUnreadCount = 0;
    chatInboxError = null;
    learnerCount = null;
    learnerCountError = null;
    payments.clear();
    broadcasts.clear();
    classes.clear();
    schedules.clear();
    assignments.clear();
    schemes.clear();
    registers.clear();
    adminMetrics.clear();
    teacherMetrics.clear();
    _feeStats = null;
    notifyListeners();
  }

  Future<void> _persistTokens(String? token, String? refresh) async {
    if (token == null || token.isEmpty) {
      await _secureStorage.delete(key: _secureTokenKey);
    } else {
      await _secureStorage.write(key: _secureTokenKey, value: token);
    }
    if (refresh == null || refresh.isEmpty) {
      await _secureStorage.delete(key: _secureRefreshKey);
    } else {
      await _secureStorage.write(key: _secureRefreshKey, value: refresh);
    }
  }

  Future<void> _clearTokens() async {
    await _secureStorage.delete(key: _secureTokenKey);
    await _secureStorage.delete(key: _secureRefreshKey);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_tokenKey);
    await prefs.remove(_refreshKey);
  }

  // ── Loaders (screens call these on init) ────────────────────────────────

  Future<void> loadDashboard() async {
    if (session?.role == UserRole.admin) {
      adminMetrics.clear();
      adminMetrics.addAll(await _dashboardRepo.adminMetrics());
    } else {
      teacherMetrics.clear();
      teacherMetrics.addAll(await _dashboardRepo.teacherMetrics());
    }
    notifyListeners();
  }

  Future<void> loadLiveFeed() async {
    loadingLiveFeed = true;
    liveFeedError = null;
    notifyListeners();
    try {
      final list = await _staffRepo.liveFeed();
      liveFeed.clear();
      liveFeed.addAll(list);
      await loadTodayClock();
    } catch (e) {
      liveFeedError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingLiveFeed = false;
      notifyListeners();
    }
  }

  Future<void> loadStaffDirectory() async {
    loadingStaff = true;
    staffError = null;
    notifyListeners();
    try {
      final list = await _staffRepo.directory();
      staff.clear();
      liveFeed.clear();
      staff.addAll(list);
    } catch (e) {
      staffError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingStaff = false;
      notifyListeners();
    }
  }

  Future<void> loadTodayClock() async {
    loadingClock = true;
    notifyListeners();
    try {
      final data = await api!.get('/hr/attendance/today');
      _applyTodayClock(data);
    } catch (_) {
      // Today's clock state is informational — never block the UI.
    } finally {
      loadingClock = false;
      notifyListeners();
    }
  }

  void _applyTodayClock(dynamic raw) {
    final map = (raw is Map)
        ? raw.cast<String, dynamic>()
        : <String, dynamic>{};
    final inner = (map['data'] as Map?)?.cast<String, dynamic>() ?? map;
    final clocked =
        (inner['clockedIn'] ??
            inner['onDuty'] ??
            inner['checkedIn'] ??
            false) ==
        true;
    final clockIn =
        inner['clockInAt'] ?? inner['clockInTime'] ?? inner['checkedInAt'];
    if (clocked && clockIn != null) {
      clockedInAt = DateTime.tryParse(clockIn.toString());
    } else if (!clocked) {
      clockedInAt = null;
    }
  }

  Future<void> loadLeaveRequests() async {
    loadingLeave = true;
    leaveError = null;
    notifyListeners();
    try {
      final list = await _leaveRepo.requests();
      leaveRequests.clear();
      leaveRequests.addAll(list);
    } catch (e) {
      leaveError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingLeave = false;
      notifyListeners();
    }
  }

  Future<void> loadLearners({String search = '', int page = 1}) async {
    loadingLearners = true;
    learnersError = null;
    notifyListeners();
    try {
      final list = await _learnerRepo.list(search: search, page: page);
      learners.clear();
      learners.addAll(list);
    } catch (e) {
      learnersError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingLearners = false;
      notifyListeners();
    }
    await loadLearnerCount();
  }

  Future<void> loadLearnerCount() async {
    if (loadingLearnerCount) return;
    loadingLearnerCount = true;
    learnerCountError = null;
    notifyListeners();
    try {
      learnerCount = await _learnerRepo.totalCount();
    } catch (e) {
      learnerCountError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingLearnerCount = false;
      notifyListeners();
    }
  }

  Future<void> loadFees() async {
    loadingFees = true;
    feesError = null;
    notifyListeners();
    try {
      _feeStats = await _feeRepo.stats();
      final recent = await _feeRepo.listRecentPayments();
      payments.clear();
      payments.addAll(recent);
    } catch (e) {
      feesError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingFees = false;
      notifyListeners();
    }
  }

  Future<String> exportInvoicesCsv() => _feeRepo.exportInvoicesCsv();

  Future<void> loadBroadcasts() async {
    broadcasts.clear();
    broadcasts.addAll(await _broadcastRepo.history());
    notifyListeners();
  }

  Future<void> loadNotifications() async {
    if (loadingNotifications) return;
    loadingNotifications = true;
    notificationsError = null;
    notifyListeners();
    try {
      final result = await _notificationRepo.list();
      notifications
        ..clear()
        ..addAll(result);
    } catch (e) {
      notificationsError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingNotifications = false;
      notifyListeners();
    }
  }

  Future<void> loadChatInbox() async {
    if (loadingChatInbox) return;
    loadingChatInbox = true;
    chatInboxError = null;
    notifyListeners();
    try {
      final results = await Future.wait([
        _chatRepo.inbox(),
        _chatRepo.unreadCount(),
      ]);
      chatConversations
        ..clear()
        ..addAll(results[0] as List<Map<String, dynamic>>);
      chatUnreadCount = results[1] as int;
    } catch (e) {
      chatInboxError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingChatInbox = false;
      notifyListeners();
    }
  }

  Future<List<Map<String, dynamic>>> searchChatUsers(String query) =>
      _chatRepo.searchUsers(query);

  Future<Map<String, dynamic>> startDirectChat(String userId) async {
    final conversation = await _chatRepo.startDirect(userId);
    await loadChatInbox();
    return conversation;
  }

  Future<List<Map<String, dynamic>>> loadChatMessages(String conversationId) =>
      _chatRepo.messages(conversationId);

  Future<void> markChatRead(
    String conversationId, {
    bool refreshInbox = true,
  }) async {
    await _chatRepo.markRead(conversationId);
    for (var index = 0; index < chatConversations.length; index++) {
      if (chatConversations[index]['id'] == conversationId) {
        chatConversations[index] = {
          ...chatConversations[index],
          'unreadCount': 0,
        };
      }
    }
    if (refreshInbox) await loadChatInbox();
    notifyListeners();
  }

  Future<void> sendChatMessage(String conversationId, String body) async {
    await _chatRepo.send(conversationId, body);
    await loadChatInbox();
  }

  Future<void> markNotificationRead(String id) async {
    await _notificationRepo.markRead(id);
    final index = notifications.indexWhere((item) => item.id == id);
    if (index >= 0) {
      notifications[index] = notifications[index].copyWith(isRead: true);
    }
    notifyListeners();
  }

  Future<void> markAllNotificationsRead() async {
    await _notificationRepo.markAllRead();
    for (var i = 0; i < notifications.length; i++) {
      notifications[i] = notifications[i].copyWith(isRead: true);
    }
    notifyListeners();
  }

  Future<void> loadNotificationPreferences() async {
    final prefs = await SharedPreferences.getInstance();
    final userId = session?.userId ?? 'unknown';
    final schoolId = school?.subdomain ?? 'unknown-school';
    for (final key in notificationPreferences.keys.toList()) {
      notificationPreferences[key] =
          prefs.getBool('ts_notif_${schoolId}_${userId}_$key') ??
          prefs.getBool('ts_notif_${userId}_$key') ??
          true;
    }
    notifyListeners();
  }

  Future<void> setNotificationPreference(String key, bool enabled) async {
    if (!notificationPreferences.containsKey(key)) return;
    notificationPreferences[key] = enabled;
    final prefs = await SharedPreferences.getInstance();
    final userId = session?.userId ?? 'unknown';
    final schoolId = school?.subdomain ?? 'unknown-school';
    await prefs.setBool('ts_notif_${schoolId}_${userId}_$key', enabled);
    notifyListeners();
  }

  void _startInboxPolling() {
    _inboxPoller?.cancel();
    if (session == null) return;
    unawaited(loadNotificationPreferences());
    if (notificationPreferences['inAppEnabled'] != false) {
      unawaited(loadNotifications());
    }
    unawaited(loadChatInbox());
    _inboxPoller = Timer.periodic(const Duration(seconds: 60), (_) {
      if (session == null || busy) return;
      if (notificationPreferences['inAppEnabled'] != false) {
        unawaited(loadNotifications());
      }
      unawaited(loadChatInbox());
    });
  }

  Future<BroadcastSendResult> sendBroadcast({
    required String message,
    required String audience,
    required String channel,
    required List<BroadcastRecipient> recipients,
  }) async {
    final result = await _broadcastRepo.send(
      message: message,
      audience: audience,
      channel: channel,
      recipients: recipients,
      schoolName: school?.name ?? 'School',
    );
    // Sending has already been confirmed by the server. A history refresh
    // failure must not make the caller think the send failed and retry it.
    try {
      await loadBroadcasts();
    } catch (_) {}
    return result;
  }

  Future<List<BroadcastRecipient>> loadBroadcastRecipients({
    required String audience,
    String? grade,
  }) => _broadcastRepo.recipients(audience: audience, grade: grade);

  /// Loads the signed-in teacher's classes + weekly schedules.
  Future<void> loadMyClasses() async {
    final id = session?.userId;
    if (id == null || id.isEmpty) return;
    loadingClasses = true;
    classesError = null;
    notifyListeners();
    try {
      classes.clear();
      classes.addAll(await _classRepo.myClasses(id));
      schedules.clear();
      schedules.addAll(await _classRepo.mySchedules(id));
    } catch (e) {
      classesError = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loadingClasses = false;
      notifyListeners();
    }
  }

  Future<List<TimetableSlot>> loadStaffSchedule(String staffId) =>
      _classRepo.mySchedules(staffId);

  /// Roster for one class (used by the register screen).
  Future<List<Learner>> loadRoster(String classId) =>
      _classRepo.roster(classId);

  Future<Map<String, dynamic>> loadDailyClassAttendance({
    required String classId,
    required String date,
  }) => _attendanceRepo.dailyClassReport(classId: classId, date: date);

  // ── Register marks (local staging until submit) ─────────────────────────

  Map<String, AttendanceStatus> registerFor(String classId) =>
      registers.putIfAbsent(classId, () => {});

  void setAttendance(String classId, String learnerId, AttendanceStatus s) {
    registerFor(classId)[learnerId] = s;
    notifyListeners();
  }

  void replaceRegister(String classId, Map<String, AttendanceStatus> staged) {
    registers[classId] = Map<String, AttendanceStatus>.from(staged);
    notifyListeners();
  }

  void markAllPresent(String classId, List<Learner> roster) {
    for (final l in roster) {
      registerFor(classId)[l.id] = AttendanceStatus.present;
    }
    notifyListeners();
  }

  int countStatus(String classId, AttendanceStatus status) =>
      registerFor(classId).values.where((v) => v == status).length;

  // ── Actions ─────────────────────────────────────────────────────────────

  Future<void> decideLeave(String id, {required bool approve}) async {
    await _leaveRepo.decide(id, approve: approve);
    await loadLeaveRequests();
  }

  Future<List<Map<String, dynamic>>> loadLeaveTypes() =>
      _leaveRepo.leaveTypes();

  Future<void> submitLeaveRequest({
    required String leaveTypeId,
    required String startDate,
    required String endDate,
    String? reason,
  }) async {
    await _leaveRepo.apply(
      leaveTypeId: leaveTypeId,
      startDate: startDate,
      endDate: endDate,
      reason: reason,
    );
    await loadLeaveRequests();
  }

  Future<void> recordPayment({
    required String learnerId,
    required double amount,
    required String method,
    String? referenceNumber,
  }) async {
    await _feeRepo.recordPayment(
      learnerId: learnerId,
      amount: amount,
      method: method,
      referenceNumber: referenceNumber,
    );
    await loadFees();
  }

  Future<void> clockIn([Map<String, dynamic>? location]) async {
    await _attendanceRepo.clockIn(location);
    await loadTodayClock();
  }

  Future<void> clockOut([Map<String, dynamic>? location]) async {
    await _attendanceRepo.clockOut(location);
    await loadTodayClock();
  }

  Future<void> submitRegister({
    required String classId,
    required String date,
    required List<RegisterEntry> entries,
  }) async {
    await _attendanceRepo.submitRegister(
      classId: classId,
      date: date,
      entries: entries,
    );
    registers.remove(classId);
    notifyListeners();
  }

  Future<Learner> addLearner({
    required String firstName,
    required String lastName,
    required String admissionNo,
    String? grade,
    String? stream,
    String? gender,
  }) async {
    final learner = await _learnerRepo.create(
      firstName: firstName,
      lastName: lastName,
      admissionNumber: admissionNo,
      grade: grade,
      stream: stream,
      gender: gender,
    );
    learners.insert(0, learner);
    notifyListeners();
    return learner;
  }

  /// Onboards a staff member via `POST /users` (EDIT_USER permission).
  Future<void> addStaff({
    required String firstName,
    required String lastName,
    required String email,
    required String role,
    String? phone,
  }) async {
    await _staffRepo.createStaff(
      firstName: firstName,
      lastName: lastName,
      email: email,
      role: role,
      phone: phone,
    );
    await loadStaffDirectory();
  }

  // ─── Super Admin School Switching ───

  Future<List<ConnectedSchool>> listAvailableSchools() =>
      schoolRepo.listSchools();

  /// Switches into another school context (Super Admin).
  /// Flushes previous school-scoped data, updates ApiClient base URL,
  /// rebinds repositories and fetches fresh metrics for the new school.
  Future<void> switchSchoolContext(String newBaseUrl) async {
    if (session?.role.canSwitchSchools != true || isImpersonating) {
      throw const ApiException(
        403,
        'Only a signed-in Super Admin can switch school context.',
      );
    }
    busy = true;
    notifyListeners();
    try {
      // Validate the target completely before replacing the active school.
      // If this fails, the current school and its data stay usable.
      final nextApi = ApiClient(baseUrl: newBaseUrl);
      final resolved = await SchoolRepository(nextApi).validate(newBaseUrl);

      UserSession? nextSession;
      String? nextToken;
      String? nextRefreshToken;
      final savedToken = api?.token;
      if (savedToken != null && savedToken.isNotEmpty) {
        nextApi.token = savedToken;
        nextApi.refreshToken = api?.refreshToken;
        try {
          final raw = await nextApi.get('/auth/me');
          final outer = (raw as Map?)?.cast<String, dynamic>() ?? {};
          final user =
              (outer['data'] as Map?)?.cast<String, dynamic>() ?? outer;
          final verified = AuthRepository(nextApi).sessionFromUser(user);
          if (verified.role != UserRole.superAdmin) {
            throw const ApiException(
              403,
              'This account is not a Super Admin on the selected school. Sign in with an authorized account.',
            );
          }
          nextSession = verified;
          nextToken = nextApi.token;
          nextRefreshToken = nextApi.refreshToken;
        } on ApiException catch (error) {
          if (error.status != 401 && error.status != 403) rethrow;
          // A valid school may have a separate identity store. Commit the
          // selected school, but require a fresh sign-in before showing data.
        }
      }

      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_schoolSlugKey, newBaseUrl);

      // Only discard old tenant data after destination branding and auth have
      // been checked. Old-school credentials are never sent to arbitrary hosts.
      staff.clear();
      liveFeed.clear();
      leaveRequests.clear();
      learners.clear();
      notifications.clear();
      notificationsError = null;
      chatConversations.clear();
      chatUnreadCount = 0;
      chatInboxError = null;
      learnerCount = null;
      learnerCountError = null;
      payments.clear();
      broadcasts.clear();
      adminMetrics.clear();
      teacherMetrics.clear();
      classes.clear();
      schedules.clear();
      assignments.clear();
      schemes.clear();
      registers.clear();
      _feeStats = null;

      api = nextApi;
      school = resolved;
      session = nextSession;
      nextApi.token = nextToken;
      nextApi.refreshToken = nextRefreshToken;
      _bindRepositories();
      nextApi.onTokensChanged = _persistTokens;
      await _persistTokens(nextToken, nextRefreshToken);

      if (nextSession != null) {
        await loadNotificationPreferences();
        await Future.wait([
          loadDashboard(),
          loadStaffDirectory(),
          loadLiveFeed(),
          loadLeaveRequests(),
          loadFees(),
          loadLearners(),
        ]);
      }
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  // ─── School Admin User Impersonation ───

  Future<List<ImpersonationCandidate>> searchImpersonateUsers(String q) =>
      _impersonationRepo.search(q);

  Future<List<ImpersonationCandidate>> loadMoreImpersonateUsers({
    required int offset,
  }) => _impersonationRepo.directoryPage(offset: offset);

  Future<void> startImpersonation(ImpersonationCandidate candidate) async {
    if (session == null || !session!.role.canImpersonate) {
      throw const ApiException(
        403,
        'Only administrators can impersonate users.',
      );
    }
    busy = true;
    notifyListeners();
    try {
      final res = await _impersonationRepo.start(candidate.id);

      // Back up original admin session
      _originalAdminSession = session;
      _originalAdminToken = api!.token;
      _originalAdminRefreshToken = api!.refreshToken;

      // Swap to impersonated token (no refresh token issued by design)
      api!.token = res.accessToken;
      api!.refreshToken = null;
      api!.clearCsrfToken();

      final roleUpper = res.role.toUpperCase();
      final targetRole = switch (roleUpper) {
        'ADMIN' || 'SCHOOL_ADMIN' => UserRole.admin,
        'HEAD_TEACHER' => UserRole.headTeacher,
        'TEACHER' || 'HEAD_OF_CURRICULUM' || 'TUTOR' => UserRole.teacher,
        _ => UserRole.staff,
      };
      final expectedRole = switch (candidate.role.toUpperCase()) {
        'ADMIN' || 'SCHOOL_ADMIN' => UserRole.admin,
        'HEAD_TEACHER' => UserRole.headTeacher,
        'TEACHER' || 'HEAD_OF_CURRICULUM' || 'TUTOR' => UserRole.teacher,
        _ => UserRole.staff,
      };

      if (targetRole != expectedRole) {
        api!.token = _originalAdminToken;
        api!.refreshToken = _originalAdminRefreshToken;
        _originalAdminSession = null;
        _originalAdminToken = null;
        _originalAdminRefreshToken = null;
        throw const ApiException(
          502,
          'The server returned a different user role than the selected account. Please refresh and try again.',
        );
      }

      session = UserSession(
        name: res.name.isNotEmpty ? res.name : candidate.name,
        email: res.email.isNotEmpty ? res.email : candidate.email,
        title: candidate.role,
        role: targetRole,
        userId: res.userId,
        schoolId: _originalAdminSession?.schoolId,
        isImpersonated: true,
        originalAdminId: res.originalAdminId,
        originalAdminName: _originalAdminSession?.name,
      );

      // Reset user-specific operational cache
      notifications.clear();
      notificationsError = null;
      chatConversations.clear();
      chatUnreadCount = 0;
      chatInboxError = null;
      classes.clear();
      schedules.clear();
      assignments.clear();
      schemes.clear();
      clockedInAt = null;
      _startInboxPolling();

      if (targetRole.isTeacher) {
        await loadMyClasses();
      }
      if (targetRole.requiresClockIn) {
        await loadTodayClock();
      }
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> stopImpersonation() async {
    if (!isImpersonating ||
        _originalAdminSession == null ||
        stoppingImpersonation) {
      return;
    }
    stoppingImpersonation = true;
    notifyListeners();
    try {
      try {
        await _impersonationRepo.stop();
      } catch (e) {
        debugPrint('[AppState] Impersonation stop notice: $e');
      }

      // Restore admin credentials and session
      api!.token = _originalAdminToken;
      api!.refreshToken = _originalAdminRefreshToken;
      api!.clearCsrfToken();
      session = _originalAdminSession;

      _originalAdminSession = null;
      _originalAdminToken = null;
      _originalAdminRefreshToken = null;

      notifications.clear();
      notificationsError = null;
      chatConversations.clear();
      chatUnreadCount = 0;
      chatInboxError = null;
      classes.clear();
      schedules.clear();
      assignments.clear();
      schemes.clear();
      clockedInAt = null;
      _startInboxPolling();

      // Restore the admin immediately; dashboard refreshes must never hold the
      // exit control in a blocking spinner.
      stoppingImpersonation = false;
      notifyListeners();
      unawaited(() async {
        try {
          await Future.wait([
            loadDashboard(),
            loadStaffDirectory(),
            loadLiveFeed(),
            loadLeaveRequests(),
          ]);
        } catch (e) {
          debugPrint('[AppState] Admin refresh after impersonation: $e');
        }
      }());
    } finally {
      stoppingImpersonation = false;
      notifyListeners();
    }
  }

  void clearErrors() {}
}

/// Persisted-session helpers kept for compatibility with screens written
/// against the old mock state. Screens should migrate to the named loaders
/// above.
extension AppStateCompat on AppState {
  bool get loading => busy;
}
