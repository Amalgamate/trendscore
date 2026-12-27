import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../models/school_directory.dart';
import '../../state/app_state.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// First-run screen: enter the school's subdomain, validate it against the
/// school's public branding endpoint, and connect the app to that server.
class ConnectSchoolScreen extends StatefulWidget {
  const ConnectSchoolScreen({super.key});

  @override
  State<ConnectSchoolScreen> createState() => _ConnectSchoolScreenState();
}

class _ConnectSchoolScreenState extends State<ConnectSchoolScreen> {
  final _code = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _connect() async {
    setState(() {
      _error = null;
      _busy = true;
    });
    final slug = ConnectedSchool.slugOf(_code.text);
    if (!ConnectedSchool.subdomainPattern.hasMatch(slug)) {
      setState(() {
        _busy = false;
        _error = 'Enter your school address, e.g. zawadi-jrn';
      });
      return;
    }
    try {
      // On success RootSwitcher swaps to the Login screen automatically.
      await context.read<AppState>().connectSchool(AppState.baseUrlFor(slug));
    } on SchoolNotFoundException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) {
        setState(
            () => _error = 'Could not reach that school server. Try again.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 26, vertical: 32),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              StaggerIn(
                child: Center(
                  child: Hero(
                    tag: 'app-logo',
                    child: Container(
                      width: 78,
                      height: 78,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(22),
                        gradient: const LinearGradient(
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                          colors: [AppColors.primary, AppColors.primarySoft],
                        ),
                      ),
                      child: const Icon(Icons.school_rounded,
                          color: Colors.white, size: 38),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 22),
              const StaggerIn(
                delay: Duration(milliseconds: 80),
                child: Column(
                  children: [
                    Text(
                      'Connect your school',
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                        letterSpacing: -0.5,
                      ),
                    ),
                    SizedBox(height: 6),
                    Text(
                      'Enter your school’s TrendSCORE address.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 14, color: AppColors.inkSoft),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 28),
              StaggerIn(
                delay: const Duration(milliseconds: 160),
                child: SectionCard(
                  child: Column(
                    children: [
                      AppTextField(
                        controller: _code,
                        label: 'School address',
                        hint: 'e.g. zawadi',
                        textCapitalization: TextCapitalization.none,
                        autocorrect: false,
                        icon: Icons.domain_rounded,
                        keyboard: TextInputType.text,
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            const Icon(Icons.error_outline_rounded,
                                size: 16, color: AppColors.danger),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                _error!,
                                style: const TextStyle(
                                    fontSize: 12.5, color: AppColors.danger),
                              ),
                            ),
                          ],
                        ),
                      ],
                      const SizedBox(height: 18),
                      PrimaryButton(
                        label: 'Connect to my school',
                        busy: _busy,
                        icon: Icons.link_rounded,
                        onTap: _busy ? null : _connect,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 22),
              const Center(
                child: Text(
                  'Your school address appears in its web address,\n e.g. zawadi.trendscore.co.ke',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: AppColors.inkSoft),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
