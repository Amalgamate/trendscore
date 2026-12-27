import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/repositories/parent_repository.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';

/// Inbox tab — school broadcasts and class-teacher chats.
///
/// Mirrors PWA `ParentPortalMessages`:
/// - School/Chats tab toggle at top
/// - Conversation list with colored avatar circles, unread badges, timestamps
/// - Tap to open conversation detail view
class ParentInboxScreen extends StatefulWidget {
  const ParentInboxScreen({super.key});

  @override
  State<ParentInboxScreen> createState() => _ParentInboxScreenState();
}

class _ParentInboxScreenState extends State<ParentInboxScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  ParentRepository? _repo;
  List<Conversation> _conversations = [];
  bool _loading = false;
  String? _error;
  Conversation? _selected;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final api = context.read<AppState>().api;
    if (api != null && _repo == null) {
      _repo = ParentRepository(api);
      _loadConversations();
    }
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  Future<void> _loadConversations() async {
    if (_repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final conversations = await _repo!.getConversations();
      if (mounted) setState(() => _conversations = conversations);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (e) {
      if (mounted) {
        setState(() => _error = 'Unable to load messages. Pull to retry.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // If a conversation is selected, show the detail view
    if (_selected != null) {
      return _ConversationDetailView(
        conversation: _selected!,
        onClose: () => setState(() => _selected = null),
      );
    }

    final schoolConvos = _conversations.where((c) => c.isSchool).toList();
    final chatConvos = _conversations.where((c) => !c.isSchool).toList();
    final totalUnread =
        _conversations.fold(0, (sum, c) => sum + c.unreadCount);

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const Text('Inbox'),
            if (totalUnread > 0) ...[
              const SizedBox(width: 8),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(
                  color: AppColors.danger,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  totalUnread > 9 ? '9+' : totalUnread.toString(),
                  style: const TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                  ),
                ),
              ),
            ],
          ],
        ),
        bottom: TabBar(
          controller: _tabController,
          labelColor: AppColors.primary,
          unselectedLabelColor: AppColors.inkSoft,
          indicatorColor: AppColors.primary,
          indicatorSize: TabBarIndicatorSize.tab,
          labelStyle: const TextStyle(
            fontSize: 13.5,
            fontWeight: FontWeight.w700,
          ),
          unselectedLabelStyle: const TextStyle(
            fontSize: 13.5,
            fontWeight: FontWeight.w500,
          ),
          tabs: [
            Tab(
              icon: const Icon(Icons.campaign_outlined, size: 18),
              text: 'School (${schoolConvos.length})',
            ),
            Tab(
              icon: const Icon(Icons.chat_outlined, size: 18),
              text: 'Chats (${chatConvos.length})',
            ),
          ],
        ),
      ),
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: AppColors.teal,
          onRefresh: _loadConversations,
          child: _loading && _conversations.isEmpty
              ? const _LoadingState()
              : _error != null && _conversations.isEmpty
                  ? _ErrorStateList(
                      message: _error!, onRetry: _loadConversations)
                  : TabBarView(
                      controller: _tabController,
                      children: [
                        _ConversationList(
                          conversations: schoolConvos,
                          emptyIcon: Icons.campaign_outlined,
                          emptyTitle: 'No school announcements',
                          emptySubtitle:
                              'School-wide broadcasts will appear here.',
                          onSelect: (c) => setState(() => _selected = c),
                        ),
                        _ConversationList(
                          conversations: chatConvos,
                          emptyIcon: Icons.chat_outlined,
                          emptyTitle: 'No chats yet',
                          emptySubtitle:
                              'Direct messages from class teachers\nwill appear here.',
                          onSelect: (c) => setState(() => _selected = c),
                        ),
                      ],
                    ),
        ),
      ),
    );
  }
}

// ── Conversation List ────────────────────────────────────────────────────────

class _ConversationList extends StatelessWidget {
  final List<Conversation> conversations;
  final IconData emptyIcon;
  final String emptyTitle;
  final String emptySubtitle;
  final ValueChanged<Conversation> onSelect;

  const _ConversationList({
    required this.conversations,
    required this.emptyIcon,
    required this.emptyTitle,
    required this.emptySubtitle,
    required this.onSelect,
  });

  String _fmtDate(DateTime dt) {
    final now = DateTime.now();
    final diff = now.difference(dt);
    if (diff.inMinutes < 1) return 'now';
    if (diff.inHours < 1) return '${diff.inMinutes}m';
    if (diff.inDays < 1) return '${diff.inHours}h';
    if (diff.inDays < 7) return '${diff.inDays}d';
    final months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    return '${dt.day} ${months[dt.month - 1]}';
  }

  Color _colorFor(String id) {
    final colors = [
      AppColors.violet,
      AppColors.teal,
      AppColors.primary,
      AppColors.amber,
      AppColors.danger,
      AppColors.success,
    ];
    return colors[(id.hashCode.abs()) % colors.length];
  }

  @override
  Widget build(BuildContext context) {
    if (conversations.isEmpty) {
      return ListView(
        padding: const EdgeInsets.only(top: 80),
        children: [
          Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  emptyIcon,
                  size: 48,
                  color: AppColors.inkSoft.withValues(alpha: 0.3),
                ),
                const SizedBox(height: 12),
                Text(
                  emptyTitle,
                  style: const TextStyle(
                    fontSize: 14.5,
                    fontWeight: FontWeight.w600,
                    color: AppColors.inkSoft,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  emptySubtitle,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 12.5,
                    color: AppColors.inkSoft,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 28),
      itemCount: conversations.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (context, index) {
        final convo = conversations[index];
        final color = _colorFor(convo.id);
        final hasUnread = convo.unreadCount > 0;
        return Material(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () => onSelect(convo),
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: hasUnread
                      ? color.withValues(alpha: 0.3)
                      : AppColors.cardBorder,
                ),
              ),
              child: Row(
                children: [
                  // Avatar
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: color,
                      shape: BoxShape.circle,
                    ),
                    child: Center(
                      child: Text(
                        convo.avatarInitials ??
                            _initials(convo.title),
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  // Content
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                convo.title,
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: hasUnread
                                      ? FontWeight.w800
                                      : FontWeight.w600,
                                  color: AppColors.ink,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            const SizedBox(width: 6),
                            Text(
                              _fmtDate(convo.lastMessageAt),
                              style: const TextStyle(
                                fontSize: 10.5,
                                color: AppColors.inkSoft,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 2),
                        Text(
                          convo.lastMessage.isEmpty
                              ? 'No messages yet'
                              : convo.lastMessage,
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: hasUnread
                                ? FontWeight.w500
                                : FontWeight.w400,
                            color: hasUnread
                                ? AppColors.ink
                                : AppColors.inkSoft,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                    ),
                  ),
                  // Unread badge
                  if (hasUnread) ...[
                    const SizedBox(width: 8),
                    Container(
                      width: 20,
                      height: 20,
                      decoration: BoxDecoration(
                        color: color,
                        shape: BoxShape.circle,
                      ),
                      child: Center(
                        child: Text(
                          convo.unreadCount > 9
                              ? '9+'
                              : convo.unreadCount.toString(),
                          style: const TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  String _initials(String name) {
    final parts =
        name.trim().split(' ').where((p) => p.isNotEmpty).toList();
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.isEmpty ? '?' : name[0].toUpperCase();
  }
}

// ── Conversation Detail View ─────────────────────────────────────────────────

class _ConversationDetailView extends StatelessWidget {
  final Conversation conversation;
  final VoidCallback onClose;

  const _ConversationDetailView({
    required this.conversation,
    required this.onClose,
  });

  Color _colorFor(String id) {
    final colors = [
      AppColors.violet,
      AppColors.teal,
      AppColors.primary,
      AppColors.amber,
      AppColors.danger,
      AppColors.success,
    ];
    return colors[(id.hashCode.abs()) % colors.length];
  }

  @override
  Widget build(BuildContext context) {
    final color = _colorFor(conversation.id);
    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          onPressed: onClose,
          icon: const Icon(Icons.arrow_back_rounded),
        ),
        title: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                color: color,
                shape: BoxShape.circle,
              ),
              child: Center(
                child: Text(
                  conversation.avatarInitials ??
                      _initials(conversation.title),
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    conversation.title,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  Text(
                    conversation.isSchool
                        ? 'School broadcast'
                        : 'Class teacher',
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.inkSoft,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          Expanded(
            child: _MessageList(conversation: conversation),
          ),
          _MessageInputBar(color: color),
        ],
      ),
    );
  }

  String _initials(String name) {
    final parts =
        name.trim().split(' ').where((p) => p.isNotEmpty).toList();
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.isEmpty ? '?' : name[0].toUpperCase();
  }
}

class _MessageList extends StatelessWidget {
  final Conversation conversation;

  const _MessageList({required this.conversation});

  @override
  Widget build(BuildContext context) {
    // For now, show the last message as a single bubble.
    // Full message history will be loaded when the chat API is wired.
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: AppColors.scaffold,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.cardBorder),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    conversation.lastMessage.isEmpty
                        ? 'No messages in this conversation yet.'
                        : conversation.lastMessage,
                    style: TextStyle(
                      fontSize: 14,
                      color: conversation.lastMessage.isEmpty
                          ? AppColors.inkSoft
                          : AppColors.ink,
                      height: 1.5,
                    ),
                  ),
                  if (conversation.lastMessage.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(
                      _fmtFull(conversation.lastMessageAt),
                      style: const TextStyle(
                        fontSize: 11,
                        color: AppColors.inkSoft,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 16),
            const Text(
              'Full chat history will be available once\nthe messaging API is connected.',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 12,
                color: AppColors.inkSoft,
                height: 1.4,
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _fmtFull(DateTime dt) {
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    final h = dt.hour;
    final amPm = h >= 12 ? 'PM' : 'AM';
    final hour12 = h > 12 ? h - 12 : (h == 0 ? 12 : h);
    return '${dt.day} ${months[dt.month - 1]} ${dt.year} · $hour12:${dt.minute.toString().padLeft(2, '0')} $amPm';
  }
}

class _MessageInputBar extends StatefulWidget {
  final Color color;

  const _MessageInputBar({required this.color});

  @override
  State<_MessageInputBar> createState() => _MessageInputBarState();
}

class _MessageInputBarState extends State<_MessageInputBar> {
  final _controller = TextEditingController();
  bool _canSend = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _onChanged(String value) {
    setState(() => _canSend = value.trim().isNotEmpty);
  }

  void _send() {
    final text = _controller.text.trim();
    if (text.isEmpty) return;
    _controller.clear();
    setState(() => _canSend = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: const Text('Reply will be sent when chat API is connected'),
        duration: const Duration(seconds: 1),
        backgroundColor: widget.color,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
        decoration: BoxDecoration(
          color: Colors.white,
          border: Border(
            top: BorderSide(color: AppColors.cardBorder),
          ),
        ),
        child: Row(
          children: [
            Expanded(
              child: TextField(
                controller: _controller,
                onChanged: _onChanged,
                decoration: InputDecoration(
                  hintText: 'Type a message…',
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 10,
                  ),
                  filled: true,
                  fillColor: AppColors.scaffold,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(24),
                    borderSide: BorderSide.none,
                  ),
                ),
                onSubmitted: (_) => _send(),
              ),
            ),
            const SizedBox(width: 8),
            IconButton.filled(
              onPressed: _canSend ? _send : null,
              icon: const Icon(Icons.send_rounded, size: 18),
              style: IconButton.styleFrom(
                backgroundColor: widget.color,
                foregroundColor: Colors.white,
                disabledBackgroundColor:
                    widget.color.withValues(alpha: 0.3),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ── Loading / Error States ───────────────────────────────────────────────────

class _LoadingState extends StatelessWidget {
  const _LoadingState();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.only(top: 80),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(),
            SizedBox(height: 14),
            Text(
              'Loading messages…',
              style: TextStyle(color: AppColors.inkSoft, fontSize: 13),
            ),
          ],
        ),
      ),
    );
  }
}

class _ErrorStateList extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ErrorStateList({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.only(top: 60),
      children: [
        Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.cloud_off_outlined,
                size: 48,
                color: AppColors.inkSoft.withValues(alpha: 0.4),
              ),
              const SizedBox(height: 12),
              Text(
                message,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: AppColors.inkSoft,
                  fontSize: 13.5,
                ),
              ),
              const SizedBox(height: 14),
              OutlinedButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('Retry'),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
