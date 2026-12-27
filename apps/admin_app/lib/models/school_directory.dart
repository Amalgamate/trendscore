/// School identity, resolved from the school's own subdomain.
///
/// The flow mirrors the web app (same-origin `/api` per deployment):
/// staff enter their school's subdomain (e.g. `zawadi-jrn`), the app
/// validates it against the school's public branding endpoint, and every
/// later request goes to that school's API. No mock registry — unknown
/// subdomains simply fail validation.
library;

/// A school the app is connected to.
class ConnectedSchool {
  final String subdomain;
  final String apiBaseUrl;
  final String name;
  final String? schoolId;
  final String? logoUrl;
  final String? brandColor;

  const ConnectedSchool({
    required this.subdomain,
    required this.apiBaseUrl,
    required this.name,
    this.schoolId,
    this.logoUrl,
    this.brandColor,
  });

  String get host => '$subdomain.trendscore.co.ke';

  /// Builds a candidate API base for [raw] user input.
  static String baseUrlFor(String raw) {
    final cleaned = raw.trim().toLowerCase();
    if (cleaned.startsWith('http')) return cleaned.replaceAll(RegExp(r'/+$'), '');
    return 'https://$cleaned.trendscore.co.ke/api';
  }

  /// Extracts the subdomain token from user input for display/persistence.
  static String slugOf(String raw) {
    var cleaned = raw.trim().toLowerCase();
    cleaned = cleaned.replaceFirst(RegExp(r'^https?://'), '');
    cleaned = cleaned.split('/').first;
    const suffix = '.trendscore.co.ke';
    if (cleaned.endsWith(suffix)) {
      cleaned = cleaned.substring(0, cleaned.length - suffix.length);
    }
    return cleaned;
  }

  static final subdomainPattern = RegExp(r'^[a-z0-9][a-z0-9-]{0,28}[a-z0-9]$');
}

class SchoolNotFoundException implements Exception {
  final String message;
  const SchoolNotFoundException(this.message);

  @override
  String toString() => message;
}
