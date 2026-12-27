import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/models.dart';
import '../models/school_directory.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';

/// Wraps [child] in a delayed fade + slide entrance (staggered lists).
class StaggerIn extends StatefulWidget {
  const StaggerIn({
    super.key,
    required this.child,
    this.delay = Duration.zero,
    this.offset = const Offset(0, 0.08),
  });

  final Widget child;
  final Duration delay;
  final Offset offset;

  @override
  State<StaggerIn> createState() => _StaggerInState();
}

class _StaggerInState extends State<StaggerIn>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 480),
  );
  late final Animation<double> _opacity = CurvedAnimation(
    parent: _controller,
    curve: Curves.easeOutCubic,
  );
  late final Animation<Offset> _slide = Tween<Offset>(
    begin: widget.offset,
    end: Offset.zero,
  ).animate(CurvedAnimation(parent: _controller, curve: Curves.easeOutCubic));

  @override
  void initState() {
    super.initState();
    Future<void>.delayed(widget.delay, () {
      if (mounted) _controller.forward();
    });
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FadeTransition(
      opacity: _opacity,
      child: SlideTransition(position: _slide, child: widget.child),
    );
  }
}

/// Counts [value] up from zero when first built.
class AnimatedCount extends StatelessWidget {
  const AnimatedCount({
    super.key,
    required this.value,
    this.suffix = '',
    this.decimals = 0,
    this.style,
    this.duration = const Duration(milliseconds: 900),
  });

  final double value;
  final String suffix;
  final int decimals;
  final TextStyle? style;
  final Duration duration;

  static String compact(double v, int decimals) {
    if (v.abs() >= 1000000) {
      return '${(v / 1000000).toStringAsFixed(decimals == 0 ? 1 : decimals)}M';
    }
    if (v.abs() >= 10000) {
      return '${(v / 1000).toStringAsFixed(decimals == 0 ? 1 : decimals)}k';
    }
    return v.toStringAsFixed(decimals);
  }

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value),
      duration: duration,
      curve: Curves.easeOutCubic,
      builder: (context, v, _) =>
          Text('${compact(v, decimals)}$suffix', style: style),
    );
  }
}

/// Small pulsing dot for live indicators.
class LivePulseDot extends StatefulWidget {
  const LivePulseDot({
    super.key,
    this.color = AppColors.success,
    this.size = 9,
  });

  final Color color;
  final double size;

  @override
  State<LivePulseDot> createState() => _LivePulseDotState();
}

class _LivePulseDotState extends State<LivePulseDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1200),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, _) {
        final t = Curves.easeInOut.transform(_controller.value);
        return Container(
          width: widget.size + (4 * t),
          height: widget.size + (4 * t),
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: widget.color.withValues(alpha: 0.85 - 0.6 * t),
          ),
        );
      },
    );
  }
}

/// White rounded card with optional title and trailing widget.
class SectionCard extends StatelessWidget {
  const SectionCard({
    super.key,
    required this.child,
    this.title,
    this.trailing,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
  });

  final String? title;
  final Widget? trailing;
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final header = title == null
        ? null
        : Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    title!,
                    style: const TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                ),
                ?trailing,
              ],
            ),
          );

    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: double.infinity,
        padding: padding,
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: AppColors.cardBorder),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [?header, child],
        ),
      ),
    );
  }
}

/// Dashboard stat tile with icon, animated number and optional trend.
class StatCard extends StatelessWidget {
  const StatCard({
    super.key,
    required this.icon,
    required this.label,
    required this.value,
    this.subvalue,
    this.color = AppColors.ink,
    this.duration = const Duration(milliseconds: 1100),
    this.trend,
    this.delay = Duration.zero,
    this.suffix = '',
    this.decimals = 0,
    this.onTap,
  });

  final IconData icon;
  final String label;
  final double value;
  final double? subvalue;
  final Color color;
  final Duration duration;
  final String? trend;
  final Duration delay;
  final String suffix;
  final int decimals;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final content = Row(
      children: [
        Icon(icon, size: 20, color: color),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppColors.inkSoft,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              const SizedBox(height: 4),
              AnimatedCount(
                value: value,
                suffix: suffix,
                decimals: decimals,
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                  color: color,
                ),
                duration: duration,
              ),
            ],
          ),
        ),
        if (subvalue != null)
          Padding(
            padding: const EdgeInsets.only(left: 12),
            child: Text(
              '$subvalue',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.inkSoft,
              ),
            ),
          ),
        if (trend != null)
          Padding(
            padding: const EdgeInsets.only(left: 8),
            child: Text(
              trend!,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: color,
              ),
            ),
          ),
      ],
    );

    final card = Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.cardBorder),
      ),
      child: content,
    );

    return StaggerIn(
      delay: delay,
      child: onTap != null
          ? Material(
              color: Colors.transparent,
              child: InkWell(
                onTap: onTap,
                borderRadius: BorderRadius.circular(16),
                child: card,
              ),
            )
          : card,
    );
  }
}

/// Quick tappable square tile with an icon and label.
class QuickActionTile extends StatelessWidget {
  const QuickActionTile({
    super.key,
    required this.icon,
    required this.label,
    this.color = AppColors.ink,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 96,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Material(
            color: color.withValues(alpha: 0.12),
            borderRadius: BorderRadius.circular(14),
            child: SizedBox(
              width: 56,
              height: 56,
              child: InkWell(
                onTap: onTap,
                borderRadius: BorderRadius.circular(14),
                child: Icon(icon, size: 26, color: color),
              ),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              color: AppColors.ink,
            ),
            textAlign: TextAlign.center,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}

/// Primary rounded button with an optional icon.
class PrimaryButton extends StatelessWidget {
  const PrimaryButton({
    super.key,
    required this.label,
    this.onTap,
    this.icon,
    this.busy = false,
    this.color = AppColors.primary,
  });

  final String label;
  final void Function()? onTap;
  final IconData? icon;
  final bool busy;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return FilledButton.icon(
      onPressed: busy ? null : onTap,
      icon: busy
          ? const SizedBox(
              width: 16,
              height: 16,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
          : Icon(icon, size: 18),
      label: Text(label),
      style: FilledButton.styleFrom(
        backgroundColor: color,
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
  }
}

/// Outlined text input with a label and optional hint.
class AppTextField extends StatelessWidget {
  const AppTextField({
    super.key,
    required this.label,
    this.hint,
    this.controller,
    this.keyboard,
    this.icon,
    this.maxLines = 1,
    this.textCapitalization = TextCapitalization.none,
    this.autocorrect = true,
  });

  final String label;
  final String? hint;
  final TextEditingController? controller;
  final TextInputType? keyboard;
  final IconData? icon;
  final int? maxLines;
  final TextCapitalization textCapitalization;
  final bool autocorrect;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
            color: AppColors.inkSoft,
          ),
        ),
        const SizedBox(height: 6),
        TextFormField(
          controller: controller,
          keyboardType: keyboard,
          maxLines: maxLines,
          textAlignVertical: TextAlignVertical.center,
          textCapitalization: textCapitalization,
          autocorrect: autocorrect,
          style: const TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w600,
            color: AppColors.ink,
          ),
          decoration: InputDecoration(
            hintText: hint,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 14,
            ),
            prefixIcon: icon != null
                ? Icon(icon, size: 20, color: AppColors.inkSoft)
                : null,
          ),
        ),
      ],
    );
  }
}

/// Rounded pill badge used for status labels.
class PillBadge extends StatelessWidget {
  const PillBadge({
    super.key,
    required this.label,
    this.color = AppColors.primary,
    this.icon,
    this.suffix,
  });

  final String label;
  final String? suffix;
  final Color color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withValues(alpha: 0.4), width: 1),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 14, color: color),
            const SizedBox(width: 4),
          ],
          Text(
            '$label${suffix ?? ''}',
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}

/// Avatar showing the user initials inside a coloured circle.
class InitialsAvatar extends StatelessWidget {
  const InitialsAvatar({
    super.key,
    required this.initials,
    this.size = 16,
    this.colorSeed,
  });

  final String initials;
  final double size;
  final Object? colorSeed;

  static Color _colorForSeed(Object? seed) {
    if (seed == null) return AppColors.primary;
    final colors = [
      AppColors.primary,
      AppColors.teal,
      AppColors.amber,
      AppColors.violet,
      AppColors.success,
      AppColors.danger,
    ];
    return colors[seed.hashCode.abs() % colors.length];
  }

  @override
  Widget build(BuildContext context) {
    final color = _colorForSeed(colorSeed);

    return CircleAvatar(
      radius: size,
      backgroundColor: color.withValues(alpha: 0.15),
      foregroundColor: color,
      child: Text(
        initials.toUpperCase(),
        style: TextStyle(fontSize: size * 0.55, fontWeight: FontWeight.w700),
      ),
    );
  }
}

/// Format a [DateTime] as "HH:mm".
String formatTimeOfDay(DateTime dt) =>
    '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';

/// Format a [Duration] as "HH:mm" or "HH:mm:ss" when seconds are non-zero.
String formatDuration(Duration d) {
  final h = d.inHours;
  final m = d.inMinutes.remainder(60);
  final s = d.inSeconds.remainder(60);
  if (s > 0) {
    return '${h.toString().padLeft(2, '0')}:${m.toString().padLeft(2, '0')}:$s';
  }
  return '${h.toString().padLeft(2, '0')}:${m.toString().padLeft(2, '0')}';
}

/// Insert thousands separators into a non-negative integer string.
String groupThousands(int n) {
  final s = n.toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write(',');
    b.write(s[i]);
  }
  return b.toString();
}

/// Format a number as a compact KES string, e.g. "KES 1,200" or "KES 1.2M".
String formatKes(double v) {
  if (v.abs() >= 1000000) {
    return 'KES ${(v / 1000000).toStringAsFixed(1)}M';
  }
  if (v.abs() >= 1000) {
    return 'KES ${groupThousands(v.truncate())}';
  }
  return 'KES $v';
}

/// Gradient header banner used at the top of dashboard screens.
class GradientHeader extends StatelessWidget {
  const GradientHeader({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.symmetric(vertical: 24, horizontal: 20),
    this.alignment = CrossAxisAlignment.start,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final CrossAxisAlignment alignment;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: padding,
      decoration: const BoxDecoration(
        borderRadius: BorderRadius.only(
          bottomLeft: Radius.circular(26),
          bottomRight: Radius.circular(26),
        ),
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [AppColors.primarySoft, AppColors.primary],
        ),
      ),
      child: Stack(
        children: [
          Positioned(
            top: -60,
            right: -40,
            child: _blob(160, Colors.white.withValues(alpha: 0.06)),
          ),
          Positioned(
            bottom: -80,
            left: -30,
            child: _blob(180, Colors.white.withValues(alpha: 0.05)),
          ),
          child,
        ],
      ),
    );
  }

  Widget _blob(double size, Color color) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(shape: BoxShape.circle, color: color),
  );
}

/// Success dialog with an animated check; auto-dismisses.
class SuccessPulse extends StatelessWidget {
  const SuccessPulse({super.key, required this.title, this.message});

  final String title;
  final String? message;

  static Future<void> show(
    BuildContext context, {
    required String title,
    String? message,
  }) {
    return showGeneralDialog<void>(
      context: context,
      barrierDismissible: false,
      barrierLabel: 'success',
      transitionDuration: const Duration(milliseconds: 260),
      pageBuilder: (context, _, _) =>
          SuccessPulse(title: title, message: message),
      transitionBuilder: (context, animation, _, child) {
        final curved = CurvedAnimation(
          parent: animation,
          curve: Curves.easeOutBack,
        );
        return FadeTransition(
          opacity: animation,
          child: ScaleTransition(scale: curved, child: child),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    Future<void>.delayed(const Duration(milliseconds: 1100), () {
      if (context.mounted) Navigator.of(context).pop();
    });

    return Center(
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        child: Container(
          width: 240,
          padding: const EdgeInsets.symmetric(vertical: 30, horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TweenAnimationBuilder<double>(
                tween: Tween(begin: 0, end: 1),
                duration: const Duration(milliseconds: 500),
                curve: Curves.elasticOut,
                builder: (context, v, child) =>
                    Transform.scale(scale: v, child: child),
                child: Container(
                  padding: const EdgeInsets.all(16),
                  decoration: const BoxDecoration(
                    color: AppColors.successSoft,
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(
                    Icons.check_rounded,
                    color: AppColors.success,
                    size: 34,
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Text(
                title,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: AppColors.ink,
                ),
              ),
              if (message != null) ...[
                const SizedBox(height: 6),
                Text(
                  message!,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.inkSoft,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

void showAppSnack(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Row(
          children: [
            Icon(
              error ? Icons.error_outline : Icons.check_circle_outline,
              color: error ? AppColors.danger : AppColors.success,
              size: 19,
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(message)),
          ],
        ),
      ),
    );
}

// ─── Skeleton / shimmer loaders ─────────────────────────────────────────────

/// Animated pulsing placeholder box used to build skeleton screens.
class SkeletonBox extends StatefulWidget {
  const SkeletonBox({
    super.key,
    required this.width,
    required this.height,
    this.radius = 8.0,
  });

  final double width;
  final double height;
  final double radius;

  @override
  State<SkeletonBox> createState() => _SkeletonBoxState();
}

class _SkeletonBoxState extends State<SkeletonBox>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (context, child) => Opacity(
        opacity: 0.35 + _ctrl.value * 0.35,
        child: Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            color: AppColors.cardBorder,
            borderRadius: BorderRadius.circular(widget.radius),
          ),
        ),
      ),
    );
  }
}

/// A single skeleton list item (avatar + two lines of text).
class SkeletonListTile extends StatelessWidget {
  const SkeletonListTile({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          const SkeletonBox(width: 44, height: 44, radius: 22),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SkeletonBox(width: double.infinity, height: 13),
                const SizedBox(height: 7),
                const SkeletonBox(width: 140, height: 11),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Stack of [SkeletonListTile]s used as a screen-loading placeholder.
class SkeletonList extends StatelessWidget {
  const SkeletonList({super.key, this.count = 6});

  final int count;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [for (int i = 0; i < count; i++) const SkeletonListTile()],
    );
  }
}

/// Metric tile skeleton (used on dashboards).
class SkeletonMetricTile extends StatelessWidget {
  const SkeletonMetricTile({super.key});

  @override
  Widget build(BuildContext context) {
    return SectionCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SkeletonBox(width: 80, height: 11),
          const SizedBox(height: 8),
          const SkeletonBox(width: 50, height: 22, radius: 6),
          const SizedBox(height: 6),
          const SkeletonBox(width: 110, height: 10),
        ],
      ),
    );
  }
}

// ════════════════════════════════════════════════════════════════════════════
// Enterprise Privileged Workflows (Impersonation Banner & Modals)
// ════════════════════════════════════════════════════════════════════════════

/// High-visibility persistent banner displayed when an administrator is
/// impersonating another staff member or teacher.
class ImpersonationBanner extends StatelessWidget {
  const ImpersonationBanner({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    if (!state.isImpersonating || state.session == null) {
      return const SizedBox.shrink();
    }
    final user = state.session!;

    return Material(
      color: const Color(0xFFDC2626), // Security red
      elevation: 4,
      child: SafeArea(
        bottom: false,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          child: Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: const BoxDecoration(
                  color: Colors.white,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 8),
              const Icon(Icons.security_rounded, color: Colors.white, size: 16),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Active session: ${user.name} (${user.title})',
                  style: const TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.w700,
                    fontSize: 12.5,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              const SizedBox(width: 8),
              Tooltip(
                message:
                    'Exit impersonation and return to your administrator account',
                child: InkWell(
                  onTap: state.stoppingImpersonation
                      ? null
                      : () => context.read<AppState>().stopImpersonation(),
                  borderRadius: BorderRadius.circular(9),
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 44),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 13,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: state.stoppingImpersonation
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Color(0xFFDC2626),
                            ),
                          )
                        : const Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.logout_rounded,
                                size: 17,
                                color: Color(0xFFDC2626),
                              ),
                              SizedBox(width: 6),
                              Text(
                                'Exit impersonation',
                                style: TextStyle(
                                  color: Color(0xFFDC2626),
                                  fontWeight: FontWeight.w800,
                                  fontSize: 11.5,
                                ),
                              ),
                            ],
                          ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Modal bottom sheet allowing School Admin to search and impersonate a user.
Future<void> showImpersonationSheet(BuildContext context) {
  return showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => const _ImpersonationSheetContent(),
  );
}

class _ImpersonationSheetContent extends StatefulWidget {
  const _ImpersonationSheetContent();

  @override
  State<_ImpersonationSheetContent> createState() =>
      _ImpersonationSheetContentState();
}

class _ImpersonationSheetContentState
    extends State<_ImpersonationSheetContent> {
  final _searchCtrl = TextEditingController();
  List<ImpersonationCandidate> _candidates = [];
  List<ImpersonationCandidate> _directory = [];
  Timer? _searchDebounce;
  int _searchVersion = 0;
  bool _loading = false;
  bool _loadingMore = false;
  bool _hasMoreDirectory = false;
  bool _searching = false;
  String? _error;
  String? _startingUserId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadDirectory());
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  bool _matches(ImpersonationCandidate candidate, String query) {
    final haystack = [
      candidate.name,
      candidate.email,
      candidate.phone,
      candidate.role,
      candidate.staffId ?? '',
      ...candidate.classes,
    ].join(' ').toLowerCase();
    return haystack.contains(query.toLowerCase());
  }

  Future<void> _loadDirectory() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await context.read<AppState>().searchImpersonateUsers('');
      if (mounted) {
        setState(() {
          _directory = results;
          _hasMoreDirectory = results.length == 100;
          final query = _searchCtrl.text.trim();
          _candidates = query.isEmpty
              ? results
              : results
                    .where((candidate) => _matches(candidate, query))
                    .toList();
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString().replaceFirst('Exception: ', '');
          _loading = false;
        });
      }
    }
  }

  Future<void> _loadMoreDirectory() async {
    if (_loadingMore || !_hasMoreDirectory) return;
    setState(() => _loadingMore = true);
    try {
      final page = await context.read<AppState>().loadMoreImpersonateUsers(
        offset: _directory.length,
      );
      if (!mounted) return;
      setState(() {
        final merged = <String, ImpersonationCandidate>{
          for (final user in _directory) user.id: user,
          for (final user in page) user.id: user,
        };
        _directory = merged.values.toList();
        _hasMoreDirectory = page.length == 100;
        final query = _searchCtrl.text.trim();
        _candidates = query.isEmpty
            ? _directory
            : _directory.where((user) => _matches(user, query)).toList();
        _loadingMore = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadingMore = false;
          _error = e.toString().replaceFirst('Exception: ', '');
        });
      }
    }
  }

  void _onSearchChanged(String value) {
    final query = value.trim();
    final version = ++_searchVersion;
    _searchDebounce?.cancel();
    setState(() {
      _error = null;
      _searching = false;
      _candidates = query.isEmpty
          ? _directory
          : _directory
                .where((candidate) => _matches(candidate, query))
                .toList();
    });
    // A short query is still useful locally; only ask the server once it can
    // meaningfully narrow a remote directory search.
    if (query.length < 2) return;
    _searchDebounce = Timer(const Duration(milliseconds: 280), () {
      _performSearch(query, version);
    });
  }

  Future<void> _performSearch(String query, int version) async {
    if (!mounted || version != _searchVersion) return;
    setState(() {
      _searching = true;
      _error = null;
    });
    try {
      final results = await context.read<AppState>().searchImpersonateUsers(
        query,
      );
      if (!mounted || version != _searchVersion) return;
      setState(() {
        final mergedDirectory = <String, ImpersonationCandidate>{
          for (final candidate in _directory) candidate.id: candidate,
          for (final candidate in results) candidate.id: candidate,
        };
        _directory = mergedDirectory.values.toList();
        final refreshedQuery = _searchCtrl.text.trim();
        _candidates = refreshedQuery.isEmpty
            ? _directory
            : _directory
                  .where((candidate) => _matches(candidate, refreshedQuery))
                  .toList();
        _searching = false;
      });
    } catch (e) {
      if (mounted && version == _searchVersion) {
        setState(() {
          _error = e.toString().replaceFirst('Exception: ', '');
          _searching = false;
        });
      }
    }
  }

  Future<void> _selectUser(ImpersonationCandidate candidate) async {
    final nav = Navigator.of(context);
    setState(() => _startingUserId = candidate.id);
    try {
      await context.read<AppState>().startImpersonation(candidate);
      if (mounted) {
        nav.pop();
        showAppSnack(
          context,
          'Now impersonating ${candidate.name} (${candidate.role})',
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
      if (mounted) setState(() => _startingUserId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      height: MediaQuery.of(context).size.height * 0.82,
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      child: Column(
        children: [
          Container(
            margin: const EdgeInsets.only(top: 10, bottom: 8),
            width: 42,
            height: 4,
            decoration: BoxDecoration(
              color: AppColors.cardBorder,
              borderRadius: BorderRadius.circular(99),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 14),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(
                    Icons.switch_account_rounded,
                    color: AppColors.primary,
                    size: 20,
                  ),
                ),
                const SizedBox(width: 12),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Impersonate User',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink,
                        ),
                      ),
                      Text(
                        'Experience the app as any teacher or staff member',
                        style: TextStyle(
                          fontSize: 12,
                          color: AppColors.inkSoft,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close_rounded, size: 20),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18),
            child: TextField(
              controller: _searchCtrl,
              autofocus: true,
              onChanged: _onSearchChanged,
              decoration: InputDecoration(
                hintText: 'Search staff name, email, role or ID...',
                prefixIcon: const Icon(Icons.search_rounded, size: 20),
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                suffixIcon: _searchCtrl.text.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.clear_rounded, size: 18),
                        onPressed: () {
                          _searchCtrl.clear();
                          _onSearchChanged('');
                        },
                      )
                    : null,
              ),
            ),
          ),
          if (_searching)
            const LinearProgressIndicator(
              minHeight: 2,
              backgroundColor: Colors.transparent,
              valueColor: AlwaysStoppedAnimation(AppColors.primarySoft),
            ),
          const SizedBox(height: 10),
          Expanded(
            child: _loading && _directory.isEmpty
                ? const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 18),
                    child: SkeletonList(count: 6),
                  )
                : _error != null && _candidates.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.cloud_off_rounded,
                            color: AppColors.danger,
                            size: 36,
                          ),
                          const SizedBox(height: 10),
                          Text(
                            _error!,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 13,
                              color: AppColors.inkSoft,
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextButton.icon(
                            onPressed: _loadDirectory,
                            icon: const Icon(Icons.refresh_rounded, size: 16),
                            label: const Text('Try again'),
                          ),
                        ],
                      ),
                    ),
                  )
                : _candidates.isEmpty
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.person_search_rounded,
                          size: 44,
                          color: AppColors.inkSoft,
                        ),
                        const SizedBox(height: 10),
                        Text(
                          _searchCtrl.text.trim().isEmpty
                              ? 'No active staff users were found.'
                              : _searchCtrl.text.trim().length < 2
                              ? 'No match in the loaded list. Type 2 or more characters to search all users.'
                              : 'No users found matching query.',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 13.5,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ],
                    ),
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(18, 6, 18, 24),
                    itemCount:
                        _candidates.length +
                        (_searchCtrl.text.trim().isEmpty && _hasMoreDirectory
                            ? 1
                            : 0),
                    separatorBuilder: (context, index) =>
                        const Divider(height: 1),
                    itemBuilder: (context, i) {
                      if (i == _candidates.length) {
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          child: Center(
                            child: TextButton.icon(
                              onPressed: _loadingMore
                                  ? null
                                  : _loadMoreDirectory,
                              icon: _loadingMore
                                  ? const SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Icon(Icons.expand_more_rounded),
                              label: Text(
                                _loadingMore
                                    ? 'Loading users…'
                                    : 'Load more users',
                              ),
                            ),
                          ),
                        );
                      }
                      final u = _candidates[i];
                      return ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 4,
                        ),
                        leading: InitialsAvatar(
                          initials: u.initials,
                          size: 40,
                          colorSeed: u.email,
                        ),
                        title: Text(
                          u.name,
                          style: const TextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                          ),
                        ),
                        subtitle: Text(
                          '${u.role} • ${u.email}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.inkSoft,
                          ),
                        ),
                        trailing: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 6,
                            ),
                            textStyle: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(8),
                            ),
                          ),
                          onPressed: _startingUserId != null
                              ? null
                              : () => _selectUser(u),
                          child: _startingUserId == u.id
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Colors.white,
                                  ),
                                )
                              : const Text('Impersonate'),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

/// Modal bottom sheet allowing Super Admin to search and switch between schools.
Future<void> showSchoolSwitchSheet(BuildContext context) {
  if (context.read<AppState>().session?.role.canSwitchSchools != true ||
      context.read<AppState>().isImpersonating) {
    showAppSnack(
      context,
      'School context switching is available to Super Admins outside impersonation.',
      error: true,
    );
    return Future<void>.value();
  }
  return showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => const _SchoolSwitchSheetContent(),
  );
}

class _SchoolSwitchSheetContent extends StatefulWidget {
  const _SchoolSwitchSheetContent();

  @override
  State<_SchoolSwitchSheetContent> createState() =>
      _SchoolSwitchSheetContentState();
}

class _SchoolSwitchSheetContentState extends State<_SchoolSwitchSheetContent> {
  final _searchCtrl = TextEditingController();
  final _manualCtrl = TextEditingController();
  List<ConnectedSchool> _schools = [];
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadSchools();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _manualCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadSchools() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await context.read<AppState>().listAvailableSchools();
      if (mounted) {
        setState(() {
          _schools = list;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString().replaceFirst('Exception: ', '');
          _loading = false;
        });
      }
    }
  }

  Future<void> _switchTo(String slugOrUrl, String name) async {
    final nav = Navigator.of(context);
    final targetUrl = ConnectedSchool.baseUrlFor(slugOrUrl);
    try {
      await context.read<AppState>().switchSchoolContext(targetUrl);
      if (mounted) {
        nav.pop();
        showAppSnack(context, 'Operating context switched to $name');
      }
    } catch (e) {
      if (mounted) {
        showAppSnack(
          context,
          'Failed to switch school: ${e.toString().replaceFirst('Exception: ', '')}',
          error: true,
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final currentSubdomain = state.school?.subdomain ?? '';

    final filtered = _schools.where((s) {
      final q = _searchCtrl.text.trim().toLowerCase();
      if (q.isEmpty) return true;
      return s.name.toLowerCase().contains(q) ||
          s.subdomain.toLowerCase().contains(q);
    }).toList();

    return Container(
      height: MediaQuery.of(context).size.height * 0.85,
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      child: Column(
        children: [
          Container(
            margin: const EdgeInsets.only(top: 10, bottom: 8),
            width: 42,
            height: 4,
            decoration: BoxDecoration(
              color: AppColors.cardBorder,
              borderRadius: BorderRadius.circular(99),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 14),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: AppColors.teal.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(
                    Icons.domain_rounded,
                    color: AppColors.teal,
                    size: 20,
                  ),
                ),
                const SizedBox(width: 12),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Switch School Context',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink,
                        ),
                      ),
                      Text(
                        'Super Admin multi-school operating scope',
                        style: TextStyle(
                          fontSize: 12,
                          color: AppColors.inkSoft,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close_rounded, size: 20),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18),
            child: TextField(
              controller: _searchCtrl,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                hintText: 'Search schools by name or address...',
                prefixIcon: const Icon(Icons.search_rounded, size: 20),
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
              ),
            ),
          ),
          const SizedBox(height: 10),
          Expanded(
            child: _loading
                ? const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 18),
                    child: SkeletonList(count: 6),
                  )
                : _error != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        _error!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: AppColors.danger,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(18, 6, 18, 24),
                    children: [
                      // Manual entry card
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: AppColors.scaffold,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.cardBorder),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Connect to other school deployment',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: AppColors.ink,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Expanded(
                                  child: TextField(
                                    controller: _manualCtrl,
                                    decoration: const InputDecoration(
                                      hintText: 'e.g. zawadi',
                                      isDense: true,
                                      contentPadding: EdgeInsets.symmetric(
                                        horizontal: 12,
                                        vertical: 10,
                                      ),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                ElevatedButton(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: AppColors.primary,
                                    foregroundColor: Colors.white,
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                      vertical: 10,
                                    ),
                                  ),
                                  onPressed: () {
                                    final text = _manualCtrl.text.trim();
                                    if (text.isNotEmpty) {
                                      _switchTo(text, text);
                                    }
                                  },
                                  child: const Text('Switch'),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                      if (filtered.isNotEmpty) ...[
                        const Text(
                          'Available School Deployments',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.inkSoft,
                          ),
                        ),
                        const SizedBox(height: 8),
                        ...filtered.map((s) {
                          final isCurrent = s.subdomain == currentSubdomain;
                          return Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            decoration: BoxDecoration(
                              color: isCurrent
                                  ? AppColors.primary.withValues(alpha: 0.04)
                                  : Colors.white,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: isCurrent
                                    ? AppColors.primary
                                    : AppColors.cardBorder,
                              ),
                            ),
                            child: ListTile(
                              leading: InitialsAvatar(
                                initials: s.name.isNotEmpty
                                    ? s.name.substring(0, 1).toUpperCase()
                                    : 'S',
                                size: 38,
                                colorSeed: s.subdomain,
                              ),
                              title: Text(
                                s.name,
                                style: const TextStyle(
                                  fontSize: 14.5,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.ink,
                                ),
                              ),
                              subtitle: Text(
                                '${s.subdomain}.trendscore.co.ke',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.inkSoft,
                                ),
                              ),
                              trailing: isCurrent
                                  ? const PillBadge(
                                      label: 'Active',
                                      color: AppColors.primary,
                                    )
                                  : TextButton(
                                      onPressed: () =>
                                          _switchTo(s.subdomain, s.name),
                                      child: const Text('Switch'),
                                    ),
                            ),
                          );
                        }),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}
