import '../../data/api_client.dart';

class ChatRepository {
  final ApiClient client;
  ChatRepository(this.client);

  Future<List<Map<String, dynamic>>> inbox() async =>
      _maps(await client.get('/chat/inbox'));

  Future<int> unreadCount() async {
    final raw =
        (await client.get('/chat/unread-count') as Map?)
            ?.cast<String, dynamic>() ??
        {};
    final data = (raw['data'] as Map?)?.cast<String, dynamic>() ?? raw;
    final value = data['total'];
    return value is num ? value.toInt() : int.tryParse('$value') ?? 0;
  }

  Future<List<Map<String, dynamic>>> messages(String conversationId) async =>
      _maps(await client.get('/chat/conversations/$conversationId/messages'));

  Future<void> markRead(String conversationId) async {
    await client.patch('/chat/conversations/$conversationId/read', {});
  }

  Future<void> send(String conversationId, String body) async {
    await client.post('/chat/conversations/$conversationId/messages', {
      'body': body,
    });
  }

  Future<Map<String, dynamic>> startDirect(String userId) async {
    final raw = await client.post('/chat/direct', {'otherUserId': userId});
    final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
    return (root['data'] as Map?)?.cast<String, dynamic>() ?? root;
  }

  Future<List<Map<String, dynamic>>> searchUsers(String query) async => _maps(
    await client.get('/chat/users/search?q=${Uri.encodeQueryComponent(query)}'),
  );

  static List<Map<String, dynamic>> _maps(dynamic raw) {
    final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final data = root['data'];
    if (data is! List) return const [];
    return data
        .whereType<Map>()
        .map((item) => item.cast<String, dynamic>())
        .toList();
  }
}
