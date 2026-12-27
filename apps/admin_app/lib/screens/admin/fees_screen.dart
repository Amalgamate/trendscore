import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:flutter/services.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Finance summary: collection rate, outstanding, record payment, receipts.
class FeesScreen extends StatefulWidget {
  const FeesScreen({super.key});

  @override
  State<FeesScreen> createState() => _FeesScreenState();
}

class _FeesScreenState extends State<FeesScreen> {
  bool _exporting = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AppState>().loadFees();
      context.read<AppState>().loadLearners();
    });
  }

  static bool _isToday(DateTime d) {
    final now = DateTime.now();
    return d.year == now.year && d.month == now.month && d.day == now.day;
  }

  Future<void> _exportInvoices() async {
    setState(() => _exporting = true);
    try {
      final csv = await context.read<AppState>().exportInvoicesCsv();
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Invoice CSV ready'),
          content: SizedBox(
            width: 560,
            child: SingleChildScrollView(
              child: SelectableText(
                csv.isEmpty ? 'No invoices to export.' : csv,
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Close'),
            ),
            FilledButton.icon(
              onPressed: csv.isEmpty
                  ? null
                  : () async {
                      await Clipboard.setData(ClipboardData(text: csv));
                      if (dialogContext.mounted) Navigator.pop(dialogContext);
                      if (mounted) {
                        showAppSnack(
                          context,
                          'Invoice CSV copied to clipboard.',
                        );
                      }
                    },
              icon: const Icon(Icons.copy_rounded),
              label: const Text('Copy CSV'),
            ),
          ],
        ),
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
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Fees & Finance'),
        actions: [
          IconButton(
            onPressed: state.loadingFees
                ? null
                : () {
                    context.read<AppState>().loadFees();
                    context.read<AppState>().loadLearners();
                  },
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh fees',
          ),
          IconButton(
            onPressed: _exporting ? null : _exportInvoices,
            icon: _exporting
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.file_download_outlined),
            tooltip: 'Export invoices as CSV',
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _showRecordPaymentSheet(context),
        icon: const Icon(Icons.add_card_rounded),
        label: const Text('Record payment'),
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          await Future.wait([
            context.read<AppState>().loadFees(),
            context.read<AppState>().loadLearners(),
          ]);
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          children: [
            // â”€â”€ Headline collection card â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            StaggerIn(
              child: SectionCard(
                padding: EdgeInsets.zero,
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Fee Collection',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: AppColors.inkSoft,
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.scaffold,
                              borderRadius: BorderRadius.circular(20),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.circle,
                                  size: 8,
                                  color: AppColors.teal,
                                ),
                                const SizedBox(width: 5),
                                Text(
                                  state.loadingFees
                                      ? 'Updating...'
                                      : 'Live Ledger',
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.ink,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      AnimatedCount(
                        value: state.feesCollected,
                        style: const TextStyle(
                          fontSize: 32,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink,
                          letterSpacing: -0.8,
                        ),
                      ),
                      const SizedBox(height: 14),
                      TweenAnimationBuilder<double>(
                        tween: Tween(begin: 0, end: state.collectionRate),
                        duration: const Duration(milliseconds: 1000),
                        curve: Curves.easeOutCubic,
                        builder: (context, v, _) => ClipRRect(
                          borderRadius: BorderRadius.circular(99),
                          child: LinearProgressIndicator(
                            value: v,
                            minHeight: 9,
                            backgroundColor: AppColors.cardBorder,
                            valueColor: const AlwaysStoppedAnimation(
                              AppColors.amber,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '${(state.collectionRate * 100).toStringAsFixed(1)}% collected',
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: AppColors.ink,
                            ),
                          ),
                          Text(
                            'of ${formatKes(state.feesBilled)} billed',
                            style: TextStyle(
                              fontSize: 12.5,
                              color: AppColors.inkSoft,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 14),

            // â”€â”€ Mini KPI statistics â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            Row(
              children: [
                Expanded(
                  child: _MiniStat(
                    label: 'Outstanding',
                    value: formatKes(state.feesOutstanding),
                    color: AppColors.danger,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _MiniStat(
                    label: 'Payments today',
                    value:
                        '${state.payments.where((p) => _isToday(p.date)).length}',
                    color: AppColors.teal,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _MiniStat(
                    label: 'Receipts',
                    value: '${state.payments.length}',
                    color: AppColors.violet,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),

            // â”€â”€ Recent Payments Section â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            SectionCard(
              title: 'Recent payments & receipts',
              trailing: PillBadge(
                label: '${state.payments.length} captured',
                color: AppColors.teal,
              ),
              child: _buildPaymentsList(context, state),
            ),
            const SizedBox(height: 90),
          ],
        ),
      ),
    );
  }

  Widget _buildPaymentsList(BuildContext context, AppState state) {
    if (state.loadingFees && state.payments.isEmpty) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 8),
        child: SkeletonList(count: 4),
      );
    }

    if (state.feesError != null && state.payments.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 20),
        child: Center(
          child: Column(
            children: [
              const Icon(
                Icons.cloud_off_rounded,
                color: AppColors.danger,
                size: 32,
              ),
              const SizedBox(height: 8),
              Text(
                state.feesError!,
                style: const TextStyle(fontSize: 13, color: AppColors.inkSoft),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 10),
              TextButton.icon(
                onPressed: () => context.read<AppState>().loadFees(),
                icon: const Icon(Icons.refresh_rounded, size: 16),
                label: const Text('Try again'),
              ),
            ],
          ),
        ),
      );
    }

    if (state.payments.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 32, horizontal: 16),
        child: Center(
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.teal.withValues(alpha: 0.08),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.payments_outlined,
                  size: 38,
                  color: AppColors.teal,
                ),
              ),
              const SizedBox(height: 14),
              const Text(
                'No payments recorded yet',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 4),
              const Text(
                'Tap "Record payment" below to capture fee remittances.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12.5, color: AppColors.inkSoft),
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      children: state.payments.take(12).toList().asMap().entries.map((e) {
        final p = e.value;
        return StaggerIn(
          delay: Duration(milliseconds: 25 * e.key),
          offset: const Offset(0.03, 0.03),
          child: Column(
            children: [
              if (e.key > 0) const Divider(height: 18),
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(9),
                    decoration: BoxDecoration(
                      color: AppColors.teal.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(
                      Icons.receipt_long_rounded,
                      size: 18,
                      color: AppColors.teal,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          p.learnerName.isNotEmpty
                              ? p.learnerName
                              : 'Remittance ${p.receiptNo}',
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${p.receiptNo.isNotEmpty ? "${p.receiptNo} â€¢ " : ""}${p.method} â€¢ ${formatTimeOfDay(p.date)}',
                          style: const TextStyle(
                            fontSize: 11.5,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    formatKes(p.amount),
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: AppColors.success,
                    ),
                  ),
                ],
              ),
            ],
          ),
        );
      }).toList(),
    );
  }
}

class _MiniStat extends StatelessWidget {
  const _MiniStat({
    required this.label,
    required this.value,
    required this.color,
  });

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 13.5,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
          const SizedBox(height: 3),
          Text(
            label,
            style: const TextStyle(fontSize: 10.5, color: AppColors.inkSoft),
          ),
        ],
      ),
    );
  }
}

Future<void> _showRecordPaymentSheet(BuildContext context) {
  final amount = TextEditingController();
  final refNumber = TextEditingController();
  var learnerId = '';
  var method = 'M-Pesa';
  var isSaving = false;

  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        20,
        20,
        20 + MediaQuery.of(ctx).viewInsets.bottom,
      ),
      child: StatefulBuilder(
        builder: (ctx, setSheet) {
          final state = ctx.watch<AppState>();
          final learners = state.learners;
          if (learnerId.isEmpty && learners.isNotEmpty) {
            learnerId = learners.first.id;
          }

          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Record fee payment',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w800,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 16),
              if (learners.isNotEmpty) ...[
                const Text(
                  'Scholar',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.cardBorder),
                  ),
                  child: DropdownButtonHideUnderline(
                    child: DropdownButton<String>(
                      value: learnerId.isNotEmpty ? learnerId : null,
                      isExpanded: true,
                      items: learners.map((l) {
                        return DropdownMenuItem(
                          value: l.id,
                          child: Text('${l.name} (${l.admissionNo})'),
                        );
                      }).toList(),
                      onChanged: isSaving
                          ? null
                          : (v) {
                              if (v != null) setSheet(() => learnerId = v);
                            },
                    ),
                  ),
                ),
                const SizedBox(height: 14),
              ],
              AppTextField(
                controller: amount,
                label: 'Amount (KES)',
                hint: '15000',
                keyboard: TextInputType.number,
              ),
              const SizedBox(height: 14),
              AppTextField(
                controller: refNumber,
                label: 'Transaction / Receipt ref (optional)',
                hint: 'e.g. QHA789XYZ',
              ),
              const SizedBox(height: 14),
              const Text(
                'Payment method',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                children: ['M-Pesa', 'Cash', 'Bank Transfer', 'Card', 'Cheque']
                    .map(
                      (m) => ChoiceChip(
                        label: Text(m),
                        selected: method == m,
                        onSelected: isSaving
                            ? null
                            : (_) => setSheet(() => method = m),
                      ),
                    )
                    .toList(),
              ),
              const SizedBox(height: 22),
              PrimaryButton(
                label: 'Capture payment',
                icon: Icons.check_rounded,
                busy: isSaving,
                onTap: isSaving
                    ? null
                    : () async {
                        final parsed = double.tryParse(amount.text.trim());
                        if (parsed == null || parsed <= 0) {
                          showAppSnack(
                            ctx,
                            'Enter a valid payment amount',
                            error: true,
                          );
                          return;
                        }
                        if (learnerId.isEmpty) {
                          showAppSnack(
                            ctx,
                            'Select a scholar for payment',
                            error: true,
                          );
                          return;
                        }

                        setSheet(() => isSaving = true);
                        try {
                          await ctx.read<AppState>().recordPayment(
                            learnerId: learnerId,
                            amount: parsed,
                            method: method,
                            referenceNumber: refNumber.text.trim(),
                          );
                          if (ctx.mounted) Navigator.pop(ctx);
                          if (context.mounted) {
                            showAppSnack(
                              context,
                              'Payment recorded successfully',
                            );
                            context.read<AppState>().loadDashboard();
                          }
                        } catch (e) {
                          if (ctx.mounted) {
                            setSheet(() => isSaving = false);
                            showAppSnack(
                              ctx,
                              e.toString().replaceFirst('Exception: ', ''),
                              error: true,
                            );
                          }
                        }
                      },
              ),
            ],
          );
        },
      ),
    ),
  );
}
