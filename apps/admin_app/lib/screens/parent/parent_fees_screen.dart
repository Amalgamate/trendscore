import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/repositories/parent_repository.dart';
import '../../models/models.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Fees & Billing tab — family fee overview, per-child invoices, QuickPay.
///
/// Mirrors PWA `ParentPortalFees`:
/// - FamilyFeeHeader: gradient hero with total outstanding + per-child balances
/// - Invoice list: per-child invoices with status badges, amounts, progress bars
/// - QuickPay: M-Pesa STK push button (placeholder — triggers payment flow)
/// - Payment history: recent payments per child
class ParentFeesScreen extends StatefulWidget {
  const ParentFeesScreen({super.key});

  @override
  State<ParentFeesScreen> createState() => _ParentFeesScreenState();
}

class _ParentFeesScreenState extends State<ParentFeesScreen> {
  ParentRepository? _repo;
  ParentMetrics? _metrics;
  List<Invoice> _invoices = [];
  bool _loading = false;
  bool _loadingInvoices = false;
  String? _error;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final api = context.read<AppState>().api;
    if (api != null && _repo == null) {
      _repo = ParentRepository(api);
      _loadData();
    }
  }

  Future<void> _loadData() async {
    if (_repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final metrics = await _repo!.getParentMetrics();
      if (mounted) {
        setState(() => _metrics = metrics);
        _loadInvoices();
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (e) {
      if (mounted) {
        setState(() => _error = 'Unable to load data. Pull to retry.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadInvoices() async {
    if (_repo == null) return;
    setState(() => _loadingInvoices = true);
    try {
      final invoices = await _repo!.getInvoices();
      if (mounted) setState(() => _invoices = invoices);
    } catch (e) {
      // Invoices are optional — the fee header still shows from metrics
    } finally {
      if (mounted) setState(() => _loadingInvoices = false);
    }
  }

  String _fmtKes(double v) {
    if (v <= 0) return 'KES 0';
    final rounded = v.round().toString();
    return 'KES ${rounded.replaceAllMapped(
      RegExp(r'(\d)(?=(\d{3})+$)'),
      (m) => '${m[1]},',
    )}';
  }

  @override
  Widget build(BuildContext context) {
    final metrics = _metrics;
    return Scaffold(
      appBar: AppBar(title: const Text('Fees & Billing')),
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: AppColors.amber,
          onRefresh: _loadData,
          child: _loading && metrics == null
              ? const _LoadingState()
              : metrics != null
                  ? ListView(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
                      children: [
                        // Family fee hero
                        _FamilyFeeHeader(
                          metrics: metrics,
                          fmtKes: _fmtKes,
                        ),
                        const SizedBox(height: 16),

                        // QuickPay button
                        if (metrics.totalFeeBalance > 0)
                          _QuickPayButton(
                            totalBalance: metrics.totalFeeBalance,
                            fmtKes: _fmtKes,
                          ),

                        // Invoices section
                        const SizedBox(height: 16),
                        _InvoicesSection(
                          invoices: _invoices,
                          loading: _loadingInvoices,
                          fmtKes: _fmtKes,
                        ),

                        // Payment tips
                        const SizedBox(height: 16),
                        _PaymentTipsCard(),
                      ],
                    )
                  : _error != null
                      ? _ErrorStateList(
                          message: _error!, onRetry: _loadData)
                      : const _LoadingState(),
        ),
      ),
    );
  }
}

// ── Family Fee Header ────────────────────────────────────────────────────────

class _FamilyFeeHeader extends StatelessWidget {
  final ParentMetrics metrics;
  final String Function(double) fmtKes;

  const _FamilyFeeHeader({
    required this.metrics,
    required this.fmtKes,
  });

  @override
  Widget build(BuildContext context) {
    final allCleared =
        metrics.totalFeeBalance <= 0 && metrics.children.isNotEmpty;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: allCleared
              ? [Color(0xFF059669), Color(0xFF10B981), Color(0xFF34D399)]
              : [Color(0xFF1D4ED8), Color(0xFF3B82F6), Color(0xFF60A5FA)],
        ),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Stack(
        children: [
          Positioned(
            right: -20,
            top: -20,
            child: Container(
              width: 100,
              height: 100,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: Colors.white.withValues(alpha: 0.1),
              ),
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'TOTAL OUTSTANDING',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.2,
                            color: Colors.white.withValues(alpha: 0.7),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${metrics.children.length} '
                          '${metrics.children.length == 1 ? "child" : "children"} linked',
                          style: TextStyle(
                            fontSize: 12,
                            color: Colors.white.withValues(alpha: 0.6),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: Colors.white.withValues(alpha: 0.15),
                    ),
                    child: Icon(
                      allCleared
                          ? Icons.check_circle_rounded
                          : Icons.warning_amber_rounded,
                      color: Colors.white,
                      size: 18,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                fmtKes(metrics.totalFeeBalance),
                style: const TextStyle(
                  fontSize: 32,
                  fontWeight: FontWeight.w900,
                  color: Colors.white,
                  letterSpacing: -0.5,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                allCleared
                    ? 'All balances are cleared'
                    : 'Balance summary by child',
                style: TextStyle(
                  fontSize: 12,
                  color: Colors.white.withValues(alpha: 0.7),
                ),
              ),

              // Per-child breakdown
              const SizedBox(height: 14),
              ...metrics.children.map((child) {
                final bal = child.feeBalance;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Row(
                    children: [
                      InitialsAvatar(
                        initials: child.initials,
                        size: 32,
                        colorSeed: child.id,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              child.name,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: Colors.white,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            Text(
                              child.className.isEmpty
                                  ? '—'
                                  : child.className,
                              style: TextStyle(
                                fontSize: 10,
                                color: Colors.white.withValues(alpha: 0.6),
                              ),
                              maxLines: 1,
                            ),
                          ],
                        ),
                      ),
                      Text(
                        bal > 0 ? fmtKes(bal) : 'Cleared',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                          color: bal > 0
                              ? Colors.amber.withValues(alpha: 0.9)
                              : Colors.green.withValues(alpha: 0.9),
                        ),
                      ),
                    ],
                  ),
                );
              }),
            ],
          ),
        ],
      ),
    );
  }
}

// ── QuickPay Button ──────────────────────────────────────────────────────────

class _QuickPayButton extends StatelessWidget {
  final double totalBalance;
  final String Function(double) fmtKes;

  const _QuickPayButton({
    required this.totalBalance,
    required this.fmtKes,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: FilledButton.icon(
        onPressed: () {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                'QuickPay coming soon — pay ${fmtKes(totalBalance)} via M-Pesa',
              ),
              duration: const Duration(seconds: 2),
            ),
          );
        },
        icon: const Icon(Icons.phone_iphone_rounded),
        label: Text('QuickPay — ${fmtKes(totalBalance)}'),
        style: FilledButton.styleFrom(
          backgroundColor: AppColors.amber,
          foregroundColor: Colors.white,
          minimumSize: const Size.fromHeight(54),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
    );
  }
}

// ── Invoices Section ─────────────────────────────────────────────────────────

class _InvoicesSection extends StatelessWidget {
  final List<Invoice> invoices;
  final bool loading;
  final String Function(double) fmtKes;

  const _InvoicesSection({
    required this.invoices,
    required this.loading,
    required this.fmtKes,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 0, 4, 10),
          child: Row(
            children: [
              const Text(
                'Invoices',
                style: TextStyle(
                  fontSize: 15.5,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
              ),
              const Spacer(),
              if (invoices.isNotEmpty)
                Text(
                  '${invoices.length} total',
                  style: const TextStyle(
                    fontSize: 12.5,
                    color: AppColors.inkSoft,
                  ),
                ),
            ],
          ),
        ),
        if (loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(
              child: SizedBox(
                width: 24,
                height: 24,
                child: CircularProgressIndicator(strokeWidth: 2.5),
              ),
            ),
          )
        else if (invoices.isEmpty)
          _NoInvoicesState()
        else
          ...invoices.map(
            (invoice) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _InvoiceCard(invoice: invoice, fmtKes: fmtKes),
            ),
          ),
      ],
    );
  }
}

class _InvoiceCard extends StatelessWidget {
  final Invoice invoice;
  final String Function(double) fmtKes;

  const _InvoiceCard({required this.invoice, required this.fmtKes});

  @override
  Widget build(BuildContext context) {
    return SectionCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.amberSoft,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.receipt_long_outlined,
                  color: AppColors.amber,
                  size: 18,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      invoice.invoiceNo.isEmpty
                          ? 'Invoice'
                          : invoice.invoiceNo,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: AppColors.ink,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(
                      '${invoice.learnerName}'
                      '${invoice.term.isNotEmpty ? " · ${invoice.term}" : ""}'
                      '${invoice.year.isNotEmpty ? " ${invoice.year}" : ""}',
                      style: const TextStyle(
                        fontSize: 11.5,
                        color: AppColors.inkSoft,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 8,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: invoice.status.color.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  invoice.status.label,
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    color: invoice.status.color,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Amount',
                      style: TextStyle(
                        fontSize: 11,
                        color: AppColors.inkSoft,
                      ),
                    ),
                    Text(
                      fmtKes(invoice.totalAmount),
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: AppColors.ink,
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Paid',
                      style: TextStyle(
                        fontSize: 11,
                        color: AppColors.inkSoft,
                      ),
                    ),
                    Text(
                      fmtKes(invoice.paidAmount),
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: AppColors.success,
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Balance',
                      style: TextStyle(
                        fontSize: 11,
                        color: AppColors.inkSoft,
                      ),
                    ),
                    Text(
                      fmtKes(invoice.balance),
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: invoice.balance > 0
                            ? AppColors.danger
                            : AppColors.success,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (invoice.totalAmount > 0) ...[
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: invoice.progress,
                minHeight: 5,
                backgroundColor: AppColors.cardBorder,
                valueColor: AlwaysStoppedAnimation(
                  invoice.balance > 0
                      ? AppColors.amber
                      : AppColors.success,
                ),
              ),
            ),
            const SizedBox(height: 4),
            Text(
              '${(invoice.progress * 100).round()}% paid',
              style: const TextStyle(
                fontSize: 10.5,
                color: AppColors.inkSoft,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

// ── No Invoices State ────────────────────────────────────────────────────────

class _NoInvoicesState extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 32),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: AppColors.cardBorder,
          style: BorderStyle.solid,
        ),
      ),
      child: Column(
        children: [
          Icon(
            Icons.receipt_outlined,
            size: 40,
            color: AppColors.inkSoft.withValues(alpha: 0.3),
          ),
          const SizedBox(height: 8),
          const Text(
            'No invoices yet',
            style: TextStyle(
              fontSize: 13.5,
              fontWeight: FontWeight.w600,
              color: AppColors.inkSoft,
            ),
          ),
          const SizedBox(height: 2),
          const Text(
            'Invoices will appear here when fees are billed.',
            style: TextStyle(fontSize: 12, color: AppColors.inkSoft),
          ),
        ],
      ),
    );
  }
}

// ── Payment Tips Card ────────────────────────────────────────────────────────

class _PaymentTipsCard extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return SectionCard(
      title: 'Payment Methods',
      padding: const EdgeInsets.all(14),
      child: Column(
        children: [
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: AppColors.successSoft,
                borderRadius: BorderRadius.circular(8),
              ),
              child: const Icon(
                Icons.phone_iphone_rounded,
                color: AppColors.success,
                size: 18,
              ),
            ),
            title: const Text(
              'M-Pesa',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: const Text(
              'Paybill / STK push — instant',
              style: TextStyle(fontSize: 12),
            ),
            trailing: const Icon(
              Icons.check_circle_rounded,
              color: AppColors.success,
              size: 20,
            ),
          ),
          const Divider(),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: AppColors.primarySoft.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(8),
              ),
              child: const Icon(
                Icons.account_balance_outlined,
                color: AppColors.primary,
                size: 18,
              ),
            ),
            title: const Text(
              'Bank Transfer',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: const Text(
              'Direct deposit — 1-2 business days',
              style: TextStyle(fontSize: 12),
            ),
            trailing: const Icon(
              Icons.access_time_rounded,
              color: AppColors.inkSoft,
              size: 18,
            ),
          ),
          const Divider(),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: AppColors.amberSoft,
                borderRadius: BorderRadius.circular(8),
              ),
              child: const Icon(
                Icons.payments_rounded,
                color: AppColors.amber,
                size: 18,
              ),
            ),
            title: const Text(
              'Cash at School',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: const Text(
              'Pay at the bursar / finance office',
              style: TextStyle(fontSize: 12),
            ),
            trailing: const Icon(
              Icons.info_outline_rounded,
              color: AppColors.inkSoft,
              size: 18,
            ),
          ),
        ],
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
              'Loading fees…',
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
