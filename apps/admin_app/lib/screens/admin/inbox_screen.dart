import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import 'notification_settings_screen.dart';

class NotificationBellButton extends StatelessWidget {
  const NotificationBellButton({super.key});

  @override
  Widget build(BuildContext context) {
    final unread = context.watch<AppState>().unreadNotificationCount;
    return IconButton(
      tooltip: unread == 0 ? 'Inbox' : 'Inbox, $unread unread',
      onPressed: () => Navigator.of(
        context,
      ).push(MaterialPageRoute(builder: (_) => const InboxScreen())),
      icon: SizedBox(
        width: 28,
        height: 28,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            const Align(
              alignment: Alignment.center,
              child: Icon(Icons.notifications_none_rounded),
            ),
            if (unread > 0)
              Positioned(
                top: -2,
                right: -4,
                child: Container(
                  constraints: const BoxConstraints(
                    minWidth: 16,
                    minHeight: 16,
                  ),
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  decoration: const BoxDecoration(
                    color: AppColors.danger,
                    shape: BoxShape.circle,
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    unread > 99 ? '99+' : '$unread',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 9,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class InboxMenuIcon extends StatelessWidget {
  const InboxMenuIcon({super.key});

  @override
  Widget build(BuildContext context) {
    final unread = context.watch<AppState>().unreadNotificationCount;
    return Stack(
      clipBehavior: Clip.none,
      children: [
        const Icon(Icons.inbox_outlined),
        if (unread > 0)
          Positioned(
            top: -5,
            right: -8,
            child: Container(
              constraints: const BoxConstraints(minWidth: 15, minHeight: 15),
              padding: const EdgeInsets.symmetric(horizontal: 3),
              decoration: const BoxDecoration(
                color: AppColors.danger,
                shape: BoxShape.circle,
              ),
              alignment: Alignment.center,
              child: Text(
                unread > 99 ? '99+' : '$unread',
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 8,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class InboxScreen extends StatefulWidget {
  const InboxScreen({super.key});

  @override
  State<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends State<InboxScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final state = context.read<AppState>();
      state.loadNotificationPreferences();
      state.loadNotifications();
      state.loadChatInbox();
    });
  }

  Future<void> _open(AppNotification notification) async {
    final state = context.read<AppState>();
    if (!notification.isRead) {
      try {
        await state.markNotificationRead(notification.id);
      } catch (e) {
        if (mounted) {
          showAppSnack(context, e.toString(), error: true);
        }
      }
    }
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(notification.title),
        content: SingleChildScrollView(child: Text(notification.message)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  Future<void> _markNotificationsRead() async {
    try {
      await context.read<AppState>().markAllNotificationsRead();
    } catch (e) {
      if (mounted) showAppSnack(context, e.toString(), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final items = state.visibleNotifications;
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Inbox'),
          actions: [
            if (state.notifications.any((item) => !item.isRead))
              IconButton(
                tooltip: 'Mark all as read',
                onPressed: _markNotificationsRead,
                icon: const Icon(Icons.done_all_rounded),
              ),
            IconButton(
              tooltip: 'Notification settings',
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => const NotificationSettingsScreen(),
                ),
              ),
              icon: const Icon(Icons.settings_outlined),
            ),
            IconButton(
              tooltip: 'Refresh inbox',
              onPressed: state.loadingNotifications || state.loadingChatInbox
                  ? null
                  : () async {
                      final appState = context.read<AppState>();
                      await Future.wait([
                        appState.loadNotifications(),
                        appState.loadChatInbox(),
                      ]);
                    },
              icon: const Icon(Icons.refresh_rounded),
            ),
          ],
          bottom: const TabBar(
            tabs: [
              Tab(text: 'Chats'),
              Tab(text: 'Notifications'),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            _ChatsTab(
              onRefresh: () => context.read<AppState>().loadChatInbox(),
            ),
            _NotificationsTab(
              items: items,
              onRefresh: () => context.read<AppState>().loadNotifications(),
              onOpen: _open,
            ),
          ],
        ),
      ),
    );
  }
}

class _NotificationsTab extends StatelessWidget {
  const _NotificationsTab({
    required this.items,
    required this.onRefresh,
    required this.onOpen,
  });
  final List<AppNotification> items;
  final Future<void> Function() onRefresh;
  final Future<void> Function(AppNotification) onOpen;

  String _dateLabel(DateTime value) {
    final local = value.toLocal();
    final now = DateTime.now();
    if (local.year == now.year &&
        local.month == now.month &&
        local.day == now.day) {
      return '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
    }
    return '${local.day}/${local.month}/${local.year}';
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: onRefresh,
      child: state.loadingNotifications && items.isEmpty
          ? const Center(child: CircularProgressIndicator())
          : state.notificationsError != null && state.notifications.isEmpty
          ? _InboxError(message: state.notificationsError!, onRetry: onRefresh)
          : items.isEmpty
          ? ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              children: const [
                SizedBox(height: 110),
                Icon(Icons.inbox_outlined, size: 52, color: AppColors.inkSoft),
                SizedBox(height: 12),
                Center(
                  child: Text(
                    'You’re all caught up',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      color: AppColors.inkSoft,
                    ),
                  ),
                ),
              ],
            )
          : ListView.separated(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              itemCount: items.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, index) {
                final item = items[index];
                final typeLabel = switch (item.type) {
                  'INFO' => 'General update',
                  'SUCCESS' => 'General update',
                  'WARNING' => 'General update',
                  'ERROR' => 'General update',
                  'APPROVAL' => 'Approval',
                  'GIT_UPDATE' => 'System update',
                  'WAIVER' => 'General update',
                  _ => 'General update',
                };
                return SectionCard(
                  padding: const EdgeInsets.all(14),
                  onTap: () => onOpen(item),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        item.isRead
                            ? Icons.notifications_none_rounded
                            : Icons.notifications_active_rounded,
                        color: item.isRead
                            ? AppColors.inkSoft
                            : AppColors.primary,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.title,
                              style: TextStyle(
                                fontWeight: item.isRead
                                    ? FontWeight.w600
                                    : FontWeight.w800,
                                color: AppColors.ink,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              item.message,
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 13,
                                color: AppColors.inkSoft,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '$typeLabel · ${_dateLabel(item.createdAt)}',
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.inkSoft,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (!item.isRead)
                        const Padding(
                          padding: EdgeInsets.only(top: 5),
                          child: Icon(
                            Icons.circle,
                            size: 8,
                            color: AppColors.primary,
                          ),
                        ),
                    ],
                  ),
                );
              },
            ),
    );
  }
}

class _ChatsTab extends StatelessWidget {
  const _ChatsTab({required this.onRefresh});
  final Future<void> Function() onRefresh;

  String _title(Map<String, dynamic> conversation, String? userId) {
    final name = (conversation['name'] ?? '').toString().trim();
    if (name.isNotEmpty) return name;
    final participants = (conversation['participants'] as List?) ?? const [];
    for (final raw in participants) {
      if (raw is! Map) continue;
      final participant = raw.cast<String, dynamic>();
      final user =
          (participant['user'] as Map?)?.cast<String, dynamic>() ?? const {};
      if ((user['id'] ?? participant['userId'])?.toString() == userId) continue;
      final full = '${user['firstName'] ?? ''} ${user['lastName'] ?? ''}'
          .trim();
      if (full.isNotEmpty) return full;
    }
    return 'Conversation';
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final conversations = state.chatConversations;
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _newMessage(context),
        icon: const Icon(Icons.edit_outlined),
        label: const Text('New message'),
      ),
      appBar: AppBar(
        title: const Text('Chats'),
        actions: [
          IconButton(
            tooltip: 'Notification settings',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const NotificationSettingsScreen(),
              ),
            ),
            icon: const Icon(Icons.settings_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: onRefresh,
        child: state.loadingChatInbox && conversations.isEmpty
            ? const Center(child: CircularProgressIndicator())
            : state.chatInboxError != null && conversations.isEmpty
            ? _InboxError(message: state.chatInboxError!, onRetry: onRefresh)
            : conversations.isEmpty
            ? ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: const [
                  SizedBox(height: 120),
                  Icon(
                    Icons.chat_bubble_outline_rounded,
                    size: 48,
                    color: AppColors.inkSoft,
                  ),
                  SizedBox(height: 12),
                  Center(
                    child: Text(
                      'No conversations yet',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: AppColors.inkSoft,
                      ),
                    ),
                  ),
                ],
              )
            : ListView.separated(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(16),
                itemCount: conversations.length,
                separatorBuilder: (_, _) => const SizedBox(height: 8),
                itemBuilder: (context, index) {
                  final item = conversations[index];
                  final last =
                      (item['lastMessage'] as Map?)?.cast<String, dynamic>() ??
                      const {};
                  final unread =
                      int.tryParse('${item['unreadCount'] ?? 0}') ?? 0;
                  return SectionCard(
                    padding: const EdgeInsets.all(14),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => _ChatConversationScreen(
                          conversation: item,
                          title: _title(item, state.session?.userId),
                        ),
                      ),
                    ),
                    child: Row(
                      children: [
                        CircleAvatar(
                          child: Text(
                            _title(
                              item,
                              state.session?.userId,
                            ).characters.first.toUpperCase(),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                _title(item, state.session?.userId),
                                style: TextStyle(
                                  fontWeight: unread > 0
                                      ? FontWeight.w800
                                      : FontWeight.w600,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                (last['body'] ?? 'Start a conversation')
                                    .toString(),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (unread > 0)
                          CircleAvatar(
                            radius: 11,
                            backgroundColor: AppColors.primary,
                            child: Text(
                              '$unread',
                              style: const TextStyle(
                                fontSize: 10,
                                color: Colors.white,
                              ),
                            ),
                          ),
                      ],
                    ),
                  );
                },
              ),
      ),
    );
  }

  Future<void> _newMessage(BuildContext context) async {
    final state = context.read<AppState>();
    final controller = TextEditingController();
    Timer? debounce;
    List<Map<String, dynamic>> users = [];
    bool loading = false;
    String? error;
    final selectedId = await showDialog<String>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: const Text('New message'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: controller,
                  autofocus: true,
                  decoration: const InputDecoration(
                    labelText: 'Find a user',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onChanged: (value) {
                    debounce?.cancel();
                    if (value.trim().length < 2) {
                      setState(() {
                        users = [];
                        error = null;
                        loading = false;
                      });
                      return;
                    }
                    setState(() {
                      loading = true;
                      error = null;
                    });
                    debounce = Timer(
                      const Duration(milliseconds: 300),
                      () async {
                        try {
                          final result = await state.searchChatUsers(
                            value.trim(),
                          );
                          if (context.mounted) {
                            setState(() {
                              users = result;
                              loading = false;
                            });
                          }
                        } catch (e) {
                          if (context.mounted) {
                            setState(() {
                              error = e.toString();
                              loading = false;
                            });
                          }
                        }
                      },
                    );
                  },
                ),
                const SizedBox(height: 12),
                if (loading) const LinearProgressIndicator(),
                if (error != null)
                  Text(error!, style: const TextStyle(color: AppColors.danger)),
                if (controller.text.trim().length < 2)
                  const Text('Enter at least 2 characters to search.'),
                if (!loading &&
                    error == null &&
                    controller.text.trim().length >= 2 &&
                    users.isEmpty)
                  const Text('No users found.'),
                Flexible(
                  child: ListView(
                    shrinkWrap: true,
                    children: users.map((user) {
                      final name =
                          '${user['firstName'] ?? ''} ${user['lastName'] ?? ''}'
                              .trim();
                      return ListTile(
                        title: Text(name.isEmpty ? 'User' : name),
                        subtitle: Text(
                          '${user['email'] ?? ''} · ${user['role'] ?? ''}',
                        ),
                        onTap: () => Navigator.pop(
                          dialogContext,
                          user['id']?.toString(),
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Close'),
            ),
          ],
        ),
      ),
    );
    debounce?.cancel();
    controller.dispose();
    if (selectedId == null || !context.mounted) return;
    try {
      final conversation = await state.startDirectChat(selectedId);
      if (!context.mounted) return;
      final title = _title(conversation, state.session?.userId);
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) =>
              _ChatConversationScreen(conversation: conversation, title: title),
        ),
      );
    } catch (e) {
      if (context.mounted) showAppSnack(context, e.toString(), error: true);
    }
  }
}

class _ChatConversationScreen extends StatefulWidget {
  const _ChatConversationScreen({
    required this.conversation,
    required this.title,
  });
  final Map<String, dynamic> conversation;
  final String title;

  @override
  State<_ChatConversationScreen> createState() =>
      _ChatConversationScreenState();
}

class _ChatConversationScreenState extends State<_ChatConversationScreen> {
  List<Map<String, dynamic>> messages = [];
  bool loading = true;
  bool sending = false;
  String? error;
  final composer = TextEditingController();
  final scrollController = ScrollController();
  Timer? refreshTimer;
  bool _loadingMessages = false;
  String get id => (widget.conversation['id'] ?? '').toString();

  @override
  void initState() {
    super.initState();
    _load();
    refreshTimer = Timer.periodic(
      const Duration(seconds: 20),
      (_) => _load(quiet: true),
    );
  }

  @override
  void dispose() {
    refreshTimer?.cancel();
    composer.dispose();
    scrollController.dispose();
    super.dispose();
  }

  Future<void> _load({bool quiet = false}) async {
    if (_loadingMessages) return;
    _loadingMessages = true;
    if (!quiet && mounted) {
      setState(() {
        loading = true;
        error = null;
      });
    }
    try {
      final state = context.read<AppState>();
      final result = await state.loadChatMessages(id);
      await state.markChatRead(id, refreshInbox: !quiet);
      if (mounted) {
        setState(() {
          messages = result;
          loading = false;
          error = null;
        });
      }
      if (scrollController.hasClients) {
        scrollController.jumpTo(scrollController.position.maxScrollExtent);
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          loading = false;
          error = e.toString();
        });
      }
    } finally {
      _loadingMessages = false;
    }
  }

  Future<void> _send() async {
    final body = composer.text.trim();
    if (body.isEmpty || sending) return;
    setState(() => sending = true);
    try {
      await context.read<AppState>().sendChatMessage(id, body);
      composer.clear();
      await _load(quiet: true);
    } catch (e) {
      if (mounted) showAppSnack(context, e.toString(), error: true);
    }
    if (mounted) setState(() => sending = false);
  }

  @override
  Widget build(BuildContext context) {
    final userId = context.watch<AppState>().session?.userId;
    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const Icon(Icons.chat_bubble_outline_rounded),
            const SizedBox(width: 10),
            Text(widget.title),
          ],
        ),
        actions: [
          IconButton(
            onPressed: loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          if (error != null)
            MaterialBanner(
              content: Text(error!),
              actions: [
                TextButton(onPressed: _load, child: const Text('Retry')),
              ],
            ),
          Expanded(
            child: loading && messages.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : ListView.builder(
                    controller: scrollController,
                    padding: const EdgeInsets.all(16),
                    itemCount: messages.length,
                    itemBuilder: (context, index) {
                      final message = messages[index];
                      final mine = message['senderId']?.toString() == userId;
                      return Align(
                        alignment: mine
                            ? Alignment.centerRight
                            : Alignment.centerLeft,
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.all(12),
                          constraints: const BoxConstraints(maxWidth: 320),
                          decoration: BoxDecoration(
                            color: mine ? AppColors.primary : Colors.white,
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Text(
                            (message['body'] ?? '').toString(),
                            style: TextStyle(
                              color: mine ? Colors.white : AppColors.ink,
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: composer,
                      minLines: 1,
                      maxLines: 4,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: const InputDecoration(
                        hintText: 'Write a message',
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    onPressed: sending ? null : _send,
                    icon: sending
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.send_rounded),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _InboxError extends StatelessWidget {
  const _InboxError({required this.message, required this.onRetry});
  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => ListView(
    physics: const AlwaysScrollableScrollPhysics(),
    children: [
      const SizedBox(height: 100),
      const Icon(Icons.cloud_off_rounded, size: 44, color: AppColors.danger),
      const SizedBox(height: 12),
      Center(child: Text(message, textAlign: TextAlign.center)),
      Center(
        child: TextButton.icon(
          onPressed: onRetry,
          icon: const Icon(Icons.refresh_rounded),
          label: const Text('Try again'),
        ),
      ),
    ],
  );
}
