import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import '../../data/repositories/broadcast_repository.dart';

/// Compose + send school broadcasts; shows the delivery log.
class BroadcastScreen extends StatefulWidget {
  const BroadcastScreen({super.key});

  @override
  State<BroadcastScreen> createState() => _BroadcastScreenState();
}

class _BroadcastScreenState extends State<BroadcastScreen> {
  final _message = TextEditingController();
  String _audience = 'Parents';
  String _channel = 'SMS';
  final _grade = TextEditingController();
  List<BroadcastRecipient> _recipients = [];
  bool _loadingRecipients = false;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    _grade.addListener(_clearRecipientsWhenGradeChanges);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final role = context.read<AppState>().session?.role;
      if (role == UserRole.admin || role == UserRole.superAdmin) {
        context.read<AppState>().loadBroadcasts();
      }
    });
  }

  @override
  void dispose() {
    _grade.removeListener(_clearRecipientsWhenGradeChanges);
    _message.dispose();
    _grade.dispose();
    super.dispose();
  }

  void _clearRecipientsWhenGradeChanges() {
    if (_audience == 'Grade' && _recipients.isNotEmpty) {
      setState(() => _recipients = []);
    }
  }

  Future<void> _send() async {
    final text = _message.text.trim();
    if (text.isEmpty) {
      if (mounted) showAppSnack(context, 'Write a message first', error: true);
      return;
    }
    if (_recipients.isEmpty) {
      if (mounted) {
        showAppSnack(context, 'Load recipients before sending', error: true);
      }
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Confirm broadcast'),
        content: Text(
          'Send this $_channel broadcast to ${_recipients.length} ${_audience == 'Staff' ? 'staff contacts' : 'parent contacts'}?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Send'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _sending = true);
    try {
      final result = await context.read<AppState>().sendBroadcast(
        message: text,
        audience: _audience == 'Grade'
            ? 'Grade ${_grade.text.trim()}'
            : _audience,
        channel: _channel,
        recipients: _recipients,
      );
      _message.clear();
      if (mounted) setState(() => _recipients = []);
      if (mounted) {
        showAppSnack(
          context,
          'Broadcast processed: ${result.sent} sent, ${result.failed} failed',
        );
      }
    } catch (e) {
      if (mounted) {
        showAppSnack(
          context,
          e.toString().replaceFirst('Exception: ', ''),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _loadRecipients() async {
    if (_audience == 'Grade' && _grade.text.trim().isEmpty) {
      showAppSnack(context, 'Enter the exact grade name first', error: true);
      return;
    }
    setState(() {
      _loadingRecipients = true;
      _recipients = [];
    });
    try {
      final recipients = await context.read<AppState>().loadBroadcastRecipients(
        audience: _audience,
        grade: _audience == 'Grade' ? _grade.text.trim() : null,
      );
      if (!mounted) return;
      setState(() => _recipients = recipients);
      showAppSnack(
        context,
        recipients.isEmpty
            ? 'No contacts with phone numbers were found'
            : 'Loaded ${recipients.length} contacts',
      );
    } catch (e) {
      if (mounted) {
        showAppSnack(
          context,
          e.toString().replaceFirst('Exception: ', ''),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _loadingRecipients = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final canManageBroadcasts =
        state.session?.role == UserRole.admin ||
        state.session?.role == UserRole.superAdmin;

    if (!canManageBroadcasts) {
      return Scaffold(
        appBar: AppBar(title: const Text('School Notices')),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.all(24),
            child: Text(
              'Notices are not available for this account in the mobile app yet.',
              textAlign: TextAlign.center,
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('Broadcast Center'),
        actions: [
          IconButton(
            onPressed: () => context.read<AppState>().loadBroadcasts(),
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh history',
          ),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () => context.read<AppState>().loadBroadcasts(),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            StaggerIn(
              child: SectionCard(
                title: 'New notice',
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AppTextField(
                      controller: _message,
                      label: 'Message',
                      hint: 'Type the announcement.',
                      maxLines: 4,
                      icon: Icons.edit_note_rounded,
                    ),
                    const SizedBox(height: 16),
                    const Text(
                      'Audience',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      children: ['Parents', 'Staff', 'Grade']
                          .map(
                            (a) => ChoiceChip(
                              label: Text(a),
                              selected: _audience == a,
                              onSelected: (_) => setState(() {
                                _audience = a;
                                _recipients = [];
                              }),
                            ),
                          )
                          .toList(),
                    ),
                    if (_audience == 'Grade') ...[
                      const SizedBox(height: 10),
                      AppTextField(
                        controller: _grade,
                        label: 'Grade name',
                        hint: 'For example: Grade 7 or PP1',
                        icon: Icons.school_outlined,
                      ),
                    ],
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: _loadingRecipients ? null : _loadRecipients,
                      icon: _loadingRecipients
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.people_alt_outlined),
                      label: Text(
                        _loadingRecipients
                            ? 'Loading contacts…'
                            : 'Load recipients',
                      ),
                    ),
                    if (_recipients.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(
                          '${_recipients.length} contacts loaded. Confirm the count before sending.',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ),
                    const SizedBox(height: 16),
                    const Text(
                      'Channels',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppColors.ink,
                      ),
                    ),
                    RadioGroup<String>(
                      groupValue: _channel,
                      onChanged: (value) {
                        if (value != null) setState(() => _channel = value);
                      },
                      child: Column(
                        children: ['SMS', 'WhatsApp']
                            .map(
                              (channel) => RadioListTile<String>(
                                contentPadding: EdgeInsets.zero,
                                dense: true,
                                title: Text(
                                  channel,
                                  style: const TextStyle(
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                value: channel,
                              ),
                            )
                            .toList(),
                      ),
                    ),
                    const Text(
                      'In-app delivery is not supported by the bulk-send API yet.',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: AppColors.inkSoft,
                      ),
                    ),
                    const SizedBox(height: 8),
                    PrimaryButton(
                      label: _sending ? 'Sending...' : 'Send broadcast',
                      icon: Icons.send_rounded,
                      onTap: _sending || _recipients.isEmpty ? null : _send,
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            StaggerIn(
              delay: const Duration(milliseconds: 120),
              child: SectionCard(
                title: 'Sent log',
                child: state.broadcasts.isEmpty
                    ? const Padding(
                        padding: EdgeInsets.symmetric(vertical: 16),
                        child: Center(
                          child: Text(
                            'No broadcasts sent yet',
                            style: TextStyle(
                              fontSize: 13,
                              color: AppColors.inkSoft,
                            ),
                          ),
                        ),
                      )
                    : Column(
                        children: [
                          ...state.broadcasts.asMap().entries.map((e) {
                            final b = e.value;
                            return Column(
                              children: [
                                if (e.key > 0) const Divider(height: 16),
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(7),
                                      decoration: BoxDecoration(
                                        color: AppColors.amber.withValues(
                                          alpha: 0.12,
                                        ),
                                        borderRadius: BorderRadius.circular(9),
                                      ),
                                      child: const Icon(
                                        Icons.campaign_rounded,
                                        size: 16,
                                        color: AppColors.amber,
                                      ),
                                    ),
                                    const SizedBox(width: 11),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            b.text,
                                            style: const TextStyle(
                                              fontSize: 13,
                                              color: AppColors.ink,
                                            ),
                                          ),
                                          const SizedBox(height: 4),
                                          Wrap(
                                            spacing: 6,
                                            runSpacing: 4,
                                            children: [
                                              PillBadge(
                                                label: b.audience,
                                                color: AppColors.primary,
                                              ),
                                              ...b.channels.map(
                                                (c) => PillBadge(
                                                  label: c,
                                                  color: AppColors.teal,
                                                ),
                                              ),
                                              PillBadge(
                                                label: formatTimeOfDay(
                                                  b.sentAt,
                                                ),
                                                color: AppColors.inkSoft,
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            );
                          }),
                        ],
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
