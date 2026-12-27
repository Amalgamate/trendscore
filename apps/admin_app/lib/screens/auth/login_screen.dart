import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Staff sign-in for the connected school.
/// Phone entry is a separate first step; authentication still uses the
/// school's existing phone + password endpoint.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _compass = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 28),
  )..repeat();

  final _phone = TextEditingController();
  final _password = TextEditingController();
  final _otp = TextEditingController();
  bool _passwordStep = false;
  bool _otpStep = false;
  bool _requestingOtp = false;
  bool _verifyingOtp = false;
  bool _showPassword = false;
  String _challengeId = '';
  String? _notice;
  int _resendSeconds = 0;
  Timer? _resendTimer;
  String? _error;

  @override
  void dispose() {
    _compass.dispose();
    _phone.dispose();
    _password.dispose();
    _otp.dispose();
    _resendTimer?.cancel();
    super.dispose();
  }

  String _normalizedPhone() {
    final digits = _phone.text.replaceAll(RegExp(r'\D'), '');
    if (digits.startsWith('254') && digits.length == 12) return '+$digits';
    if (digits.startsWith('0') && digits.length == 10) {
      return '+254${digits.substring(1)}';
    }
    if (digits.length == 9) return '+254$digits';
    return '';
  }

  Future<void> _continueWithPhone() async {
    if (_normalizedPhone().isEmpty) {
      setState(() => _error = 'Enter a valid Kenyan phone number.');
      return;
    }
    await _requestPhoneOtp();
  }

  void _startResendCooldown(int seconds) {
    _resendTimer?.cancel();
    setState(() => _resendSeconds = seconds);
    if (seconds <= 0) return;
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted || _resendSeconds <= 1) {
        timer.cancel();
        if (mounted) setState(() => _resendSeconds = 0);
      } else {
        setState(() => _resendSeconds--);
      }
    });
  }

  Future<void> _requestPhoneOtp() async {
    setState(() {
      _requestingOtp = true;
      _error = null;
      _notice = null;
    });
    try {
      final challenge = await context.read<AppState>().requestPhoneOtp(
        _normalizedPhone(),
      );
      if (!mounted) return;
      if (!challenge.requiresOtp) {
        setState(() {
          _otpStep = false;
          _passwordStep = true;
          _notice = challenge.message;
        });
        return;
      }
      if (challenge.challengeId.isEmpty) {
        setState(() {
          _otpStep = false;
          _passwordStep = false;
          _error = challenge.message.isNotEmpty
              ? challenge.message
              : 'This school requires OTP, but no verification code could be sent. Contact the school administrator.';
        });
        return;
      }
      setState(() {
        _passwordStep = false;
        _otpStep = true;
        _challengeId = challenge.challengeId;
        _otp.clear();
        _notice = challenge.message;
      });
      _startResendCooldown(challenge.resendAfterSeconds);

      // The server exposes its designated bootstrap code for these accounts.
      // Use it exactly as the PWA does, without hardcoding it in the app.
      final serverProvidedCode = challenge.devOtp;
      if (serverProvidedCode != null && serverProvidedCode.length == 6) {
        _otp.text = serverProvidedCode;
        await _verifyPhoneOtp(serverProvidedCode);
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _requestingOtp = false);
    }
  }

  Future<void> _verifyPhoneOtp([String? code]) async {
    final value = (code ?? _otp.text).replaceAll(RegExp(r'\D'), '');
    if (_verifyingOtp) return;
    if (value.length != 6 || _challengeId.isEmpty) {
      setState(() => _error = 'Enter the 6-digit code sent to your phone.');
      return;
    }
    setState(() {
      _verifyingOtp = true;
      _error = null;
    });
    try {
      await context.read<AppState>().verifyPhoneOtp(
        phone: _normalizedPhone(),
        challengeId: _challengeId,
        code: value,
      );
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _verifyingOtp = false);
    }
  }

  Future<void> _submit() async {
    if (_normalizedPhone().isEmpty) {
      setState(() => _error = 'Enter a valid Kenyan phone number.');
      return;
    }
    if (_password.text.isEmpty) {
      setState(() => _error = 'Enter your password.');
      return;
    }
    setState(() => _error = null);
    try {
      await context.read<AppState>().signIn(_normalizedPhone(), _password.text);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  /// Builds the school logo: uses the school's dynamic logoUrl when available
  /// (fetched from `GET /schools/public/branding`), falling back to the
  /// bundled TrendSCORE asset when no school logo is configured.
  Widget _schoolLogo() {
    final school = context.read<AppState>().school;
    final logoUrl = school?.logoUrl;
    if (logoUrl != null && logoUrl.isNotEmpty) {
      return Image.network(
        logoUrl,
        height: 86,
        fit: BoxFit.contain,
        errorBuilder: (_, _, _) => const Icon(
          Icons.school_rounded,
          color: AppColors.primary,
          size: 58,
        ),
      );
    }
    return Image.asset(
      'assets/auth/trendscore-logo.png',
      height: 86,
      fit: BoxFit.contain,
      errorBuilder: (_, _, _) =>
          const Icon(Icons.school_rounded, color: AppColors.primary, size: 58),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<AppState>();
    final school = state.school;

    return Scaffold(
      body: Stack(
        fit: StackFit.expand,
        children: [
          Image.asset('assets/auth/splash-light.png', fit: BoxFit.cover),
          const DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  Color(0xBFFFFFFF),
                  Color(0xEFFFFFFF),
                  Color(0xF7FAF9F6),
                ],
              ),
            ),
          ),
          Positioned(
            right: -168,
            bottom: -188,
            child: IgnorePointer(
              child: AnimatedBuilder(
                animation: _compass,
                builder: (context, child) => Transform.rotate(
                  angle: _compass.value * 2 * math.pi,
                  child: child,
                ),
                child: Opacity(
                  opacity: 0.12,
                  child: CustomPaint(
                    size: const Size(470, 470),
                    painter: _CompassPainter(color: const Color(0xFF041635)),
                  ),
                ),
              ),
            ),
          ),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(26, 30, 26, 24),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(child: _schoolLogo()),
                      const SizedBox(height: 16),
                      Text(
                        school?.name ?? 'TrendSCORE',
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: AppColors.ink,
                          fontSize: 23,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.4,
                        ),
                      ),
                      const SizedBox(height: 5),
                      Text(
                        school == null ? 'Staff sign in' : school.host,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: AppColors.inkSoft,
                          fontSize: 12.5,
                        ),
                      ),
                      const SizedBox(height: 26),
                      SectionCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              _otpStep
                                  ? 'Enter verification code'
                                  : _passwordStep
                                  ? 'Welcome back'
                                  : 'Sign in with your phone',
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: Color(0xFF0E2A5A),
                                fontSize: 20,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 5),
                            Text(
                              _otpStep
                                  ? 'Enter the 6-digit code sent to your phone.'
                                  : _passwordStep
                                  ? 'Enter your password to continue.'
                                  : 'Use the phone number registered with your school.',
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: AppColors.inkSoft,
                                fontSize: 12.5,
                              ),
                            ),
                            const SizedBox(height: 22),
                            if (!_passwordStep && !_otpStep) ...[
                              const Text(
                                'PHONE NUMBER',
                                style: TextStyle(
                                  color: AppColors.inkSoft,
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                  letterSpacing: 1,
                                ),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _phone,
                                autofocus: true,
                                keyboardType: TextInputType.phone,
                                textAlignVertical: TextAlignVertical.center,
                                textInputAction: TextInputAction.done,
                                inputFormatters: [
                                  FilteringTextInputFormatter.digitsOnly,
                                  LengthLimitingTextInputFormatter(12),
                                ],
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.ink,
                                ),
                                onSubmitted: (_) => _continueWithPhone(),
                                onChanged: (_) {
                                  if (_error != null) {
                                    setState(() => _error = null);
                                  }
                                },
                                decoration: const InputDecoration(
                                  contentPadding: EdgeInsets.symmetric(
                                    horizontal: 14,
                                    vertical: 14,
                                  ),
                                  prefixIcon: Padding(
                                    padding: EdgeInsets.symmetric(
                                      horizontal: 12,
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Text(
                                          '🇰🇪',
                                          style: TextStyle(fontSize: 18),
                                        ),
                                        SizedBox(width: 8),
                                        Text(
                                          '+254',
                                          style: TextStyle(
                                            color: AppColors.inkSoft,
                                            fontWeight: FontWeight.w600,
                                            fontSize: 15,
                                          ),
                                        ),
                                        SizedBox(width: 8),
                                        SizedBox(
                                          height: 20,
                                          child: VerticalDivider(width: 1),
                                        ),
                                      ],
                                    ),
                                  ),
                                  hintText: '712 345 678',
                                  filled: true,
                                  fillColor: Colors.white,
                                ),
                              ),
                              const SizedBox(height: 18),
                              PrimaryButton(
                                label: 'Continue',
                                busy: _requestingOtp,
                                icon: Icons.arrow_forward_rounded,
                                onTap: _requestingOtp
                                    ? null
                                    : _continueWithPhone,
                              ),
                            ] else if (_otpStep) ...[
                              Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Text(
                                    '+254 ${_phone.text.replaceAllMapped(RegExp(r'(\d{3})(\d{3})(\d{0,3})'), (m) => [m[1], m[2], m[3]].where((part) => part != null && part.isNotEmpty).join(' '))}',
                                    style: const TextStyle(
                                      color: AppColors.ink,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  TextButton(
                                    onPressed: () => setState(() {
                                      _otpStep = false;
                                      _passwordStep = false;
                                      _challengeId = '';
                                      _otp.clear();
                                      _error = null;
                                      _notice = null;
                                    }),
                                    child: const Text('Change'),
                                  ),
                                ],
                              ),
                              TextField(
                                controller: _otp,
                                autofocus: true,
                                keyboardType: TextInputType.number,
                                textAlign: TextAlign.center,
                                inputFormatters: [
                                  FilteringTextInputFormatter.digitsOnly,
                                  LengthLimitingTextInputFormatter(6),
                                ],
                                style: const TextStyle(
                                  fontSize: 24,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 8,
                                  color: Color(0xFF0E2A5A),
                                ),
                                onChanged: (value) {
                                  if (_error != null) {
                                    setState(() => _error = null);
                                  }
                                  if (value.length == 6) {
                                    _verifyPhoneOtp(value);
                                  }
                                },
                                decoration: const InputDecoration(
                                  hintText: '••••••',
                                  filled: true,
                                  fillColor: Colors.white,
                                ),
                              ),
                              const SizedBox(height: 14),
                              if (_notice?.isNotEmpty == true)
                                Text(
                                  _notice!,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                    color: AppColors.inkSoft,
                                    fontSize: 12,
                                  ),
                                ),
                              const SizedBox(height: 12),
                              PrimaryButton(
                                label: 'Verify & sign in',
                                busy: _verifyingOtp || state.busy,
                                icon: Icons.verified_user_rounded,
                                onTap: _verifyingOtp || state.busy
                                    ? null
                                    : _verifyPhoneOtp,
                              ),
                              Center(
                                child: TextButton(
                                  onPressed:
                                      _resendSeconds > 0 || _requestingOtp
                                      ? null
                                      : _requestPhoneOtp,
                                  child: Text(
                                    _resendSeconds > 0
                                        ? 'Resend code in ${_resendSeconds}s'
                                        : 'Resend code',
                                  ),
                                ),
                              ),
                              Center(
                                child: TextButton.icon(
                                  onPressed: () => setState(() {
                                    _otpStep = false;
                                    _passwordStep = true;
                                    _otp.clear();
                                    _error = null;
                                  }),
                                  icon: const Icon(
                                    Icons.lock_outline_rounded,
                                    size: 16,
                                  ),
                                  label: const Text('Use password instead'),
                                ),
                              ),
                            ] else ...[
                              Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Text(
                                    '+254 ${_phone.text.replaceAllMapped(RegExp(r'(\d{3})(\d{3})(\d{0,3})'), (m) => [m[1], m[2], m[3]].where((part) => part != null && part.isNotEmpty).join(' '))}',
                                    style: const TextStyle(
                                      color: AppColors.ink,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  TextButton(
                                    onPressed: () => setState(() {
                                      _passwordStep = false;
                                      _password.clear();
                                      _error = null;
                                    }),
                                    child: const Text('Change'),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 6),
                              TextField(
                                controller: _password,
                                obscureText: !_showPassword,
                                autofocus: true,
                                textAlignVertical: TextAlignVertical.center,
                                textInputAction: TextInputAction.done,
                                style: const TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.ink,
                                ),
                                onSubmitted: (_) => _submit(),
                                decoration: InputDecoration(
                                  labelText: 'Password',
                                  contentPadding: const EdgeInsets.symmetric(
                                    horizontal: 16,
                                    vertical: 14,
                                  ),
                                  prefixIcon: const Icon(
                                    Icons.lock_outline_rounded,
                                  ),
                                  suffixIcon: IconButton(
                                    onPressed: () => setState(
                                      () => _showPassword = !_showPassword,
                                    ),
                                    icon: Icon(
                                      _showPassword
                                          ? Icons.visibility_off_rounded
                                          : Icons.visibility_rounded,
                                    ),
                                  ),
                                  filled: true,
                                  fillColor: Colors.white,
                                ),
                              ),
                              const SizedBox(height: 18),
                              PrimaryButton(
                                label: 'Sign in',
                                busy: state.busy,
                                icon: Icons.login_rounded,
                                onTap: state.busy ? null : _submit,
                              ),
                            ],
                            if (_notice?.isNotEmpty == true && !_otpStep) ...[
                              const SizedBox(height: 12),
                              Text(
                                _notice!,
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  color: AppColors.inkSoft,
                                  fontSize: 12,
                                ),
                              ),
                            ],
                            if (_error != null) ...[
                              const SizedBox(height: 14),
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Icon(
                                    Icons.error_outline_rounded,
                                    size: 17,
                                    color: AppColors.danger,
                                  ),
                                  const SizedBox(width: 7),
                                  Expanded(
                                    child: Text(
                                      _error!,
                                      style: const TextStyle(
                                        fontSize: 12.5,
                                        color: AppColors.danger,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                      Center(
                        child: TextButton.icon(
                          onPressed: () =>
                              context.read<AppState>().disconnectSchool(),
                          icon: const Icon(Icons.swap_horiz_rounded, size: 17),
                          label: const Text('Switch school'),
                          style: TextButton.styleFrom(
                            foregroundColor: AppColors.inkSoft,
                          ),
                        ),
                      ),
                      const Center(
                        child: Text(
                          'TrendSCORE Mobile',
                          style: TextStyle(
                            fontSize: 11.5,
                            color: AppColors.inkSoft,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CompassPainter extends CustomPainter {
  const _CompassPainter({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final unit = size.shortestSide / 300;
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 0.65 * unit;
    for (final radius in [145.0, 138.0, 118.0, 112.0]) {
      canvas.drawCircle(center, radius * unit, stroke);
    }
    for (var i = 0; i < 72; i++) {
      final angle = i * 5 * math.pi / 180;
      final major = i % 9 == 0;
      final mid = i % 3 == 0;
      final inner = major
          ? 128.0
          : mid
          ? 132.0
          : 136.0;
      final outerPoint = Offset(
        center.dx + 145 * unit * math.sin(angle),
        center.dy - 145 * unit * math.cos(angle),
      );
      final innerPoint = Offset(
        center.dx + inner * unit * math.sin(angle),
        center.dy - inner * unit * math.cos(angle),
      );
      canvas.drawLine(outerPoint, innerPoint, stroke);
    }
    final label = TextPainter(textDirection: TextDirection.ltr);
    for (final entry in const {
      'N': Offset(0, -105),
      'S': Offset(0, 105),
      'E': Offset(105, 0),
      'W': Offset(-105, 0),
    }.entries) {
      label.text = TextSpan(
        text: entry.key,
        style: TextStyle(
          color: color,
          fontSize: 9 * unit,
          fontWeight: FontWeight.w600,
        ),
      );
      label.layout();
      label.paint(
        canvas,
        center + entry.value * unit - Offset(label.width / 2, label.height / 2),
      );
    }
    canvas.drawCircle(center, 28 * unit, stroke);
    canvas.drawCircle(center, 4 * unit, stroke);
    final needle = Path()
      ..moveTo(center.dx, center.dy - 32 * unit)
      ..lineTo(center.dx + 3 * unit, center.dy)
      ..lineTo(center.dx, center.dy + 10 * unit)
      ..lineTo(center.dx - 3 * unit, center.dy)
      ..close();
    canvas.drawPath(needle, stroke);
  }

  @override
  bool shouldRepaint(covariant _CompassPainter oldDelegate) =>
      oldDelegate.color != color;
}
