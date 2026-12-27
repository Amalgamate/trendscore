import '../../models/models.dart';
import '../../data/api_client.dart';
import 'api_mappers.dart';

/// Broadcast recipient resolution and delivery through the school API.
class BroadcastRepository {
  final ApiClient client;
  BroadcastRepository(this.client);

  Future<List<BroadcastRecipient>> recipients({
    required String audience,
    String? grade,
  }) async {
    final path = audience == 'Staff'
        ? '/communication/staff'
        : '/communication/recipients${grade == null || grade.isEmpty ? '' : '?grade=${Uri.encodeQueryComponent(grade)}'}';
    final raw = await client.get(path);
    return _unwrap(raw)
        .whereType<Map>()
        .map((item) => BroadcastRecipient.fromJson(item.cast<String, dynamic>()))
        .where((recipient) => recipient.phone.isNotEmpty)
        .toList();
  }

  /// Deliver a bulk SMS or WhatsApp broadcast. Recipient resolution is done
  /// by the school communication endpoints above; the API remains the
  /// authority for role, school, rate-limit, and provider checks.
  Future<BroadcastSendResult> send({
    required String message,
    required String audience,
    required String channel,
    required List<BroadcastRecipient> recipients,
    required String schoolName,
  }) async {
    final raw = await client.post('/broadcasts/send-bulk', {
      'channel': channel.toLowerCase(),
      'recipientSource': audience,
      'messageTemplate': message,
      'messagePreview': message.length > 150 ? message.substring(0, 150) : message,
      'recipients': recipients.map((recipient) => {
            'id': recipient.id,
            'phone': recipient.phone,
            'name': recipient.name,
            'studentName': recipient.studentName,
            'grade': recipient.grade,
            'message': message
                .replaceAll(RegExp(r'\{name\}', caseSensitive: false), recipient.name)
                .replaceAll(RegExp(r'\{grade\}', caseSensitive: false), recipient.grade)
                .replaceAll(RegExp(r'\{schoolName\}', caseSensitive: false), schoolName),
          }).toList(),
    });
    final map = (raw as Map?)?.cast<String, dynamic>() ?? const {};
    if (map['success'] != true) {
      throw Exception((map['message'] ?? 'Broadcast could not be confirmed').toString());
    }
    return BroadcastSendResult(
      sent: ApiMappers.numOf(map['sentCount']).round(),
      failed: ApiMappers.numOf(map['failedCount']).round(),
    );
  }

  Future<List<BroadcastMessage>> history() async {
    final raw = await client.get('/broadcasts');
    return _unwrap(raw).map(_itemOf).toList();
  }

  static List<dynamic> _unwrap(dynamic raw) {
    if (raw is List) return raw;
    if (raw is Map) {
      final map = raw.cast<String, dynamic>();
      for (final key in ['data', 'campaigns', 'items', 'results']) {
        final v = map[key];
        if (v is List) return v;
      }
    }
    return const [];
  }

  static BroadcastMessage _itemOf(dynamic r) {
    final m = (r as Map?)?.cast<String, dynamic>() ?? {};
    return BroadcastMessage(
      id: (m['id'] ?? '').toString(),
      text: (m['messagePreview'] ?? m['message'] ?? '').toString(),
      audience: (m['recipientSource'] ?? m['audience'] ?? 'School').toString(),
      channels: [(m['messageChannel'] ?? 'SMS').toString()],
      sentAt: DateTime.tryParse((m['sentAt'] ?? m['createdAt'] ?? '').toString()) ??
          DateTime.fromMillisecondsSinceEpoch(0),
    );
  }
}

class BroadcastRecipient {
  final String id;
  final String name;
  final String phone;
  final String studentName;
  final String grade;

  const BroadcastRecipient({
    required this.id,
    required this.name,
    required this.phone,
    this.studentName = '',
    this.grade = '',
  });

  factory BroadcastRecipient.fromJson(Map<String, dynamic> json) =>
      BroadcastRecipient(
        id: (json['id'] ?? '').toString(),
        name: (json['name'] ?? 'Contact').toString(),
        phone: (json['phone'] ?? json['phoneNumber'] ?? '').toString(),
        studentName: (json['studentName'] ?? '').toString(),
        grade: (json['grade'] ?? '').toString(),
      );
}

class BroadcastSendResult {
  final int sent;
  final int failed;
  const BroadcastSendResult({required this.sent, required this.failed});
}
