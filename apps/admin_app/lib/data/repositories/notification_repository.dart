import '../../data/api_client.dart';
import '../../models/models.dart';

class NotificationRepository {
  final ApiClient client;
  NotificationRepository(this.client);

  Future<List<AppNotification>> list() async {
    final raw = await client.get('/user-notifications?limit=100');
    final root = (raw as Map?)?.cast<String, dynamic>() ?? {};
    final data = root['data'];
    if (data is! List) return const [];
    return data
        .whereType<Map>()
        .map((item) => AppNotification.fromJson(item.cast<String, dynamic>()))
        .toList();
  }

  Future<void> markRead(String id) async {
    await client.patch('/user-notifications/$id/read', {});
  }

  Future<void> markAllRead() async {
    await client.patch('/user-notifications/read-all', {});
  }
}
