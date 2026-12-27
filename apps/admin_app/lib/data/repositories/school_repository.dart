import '../../data/api_client.dart';
import '../../models/school_directory.dart';

/// School validation against the school's own deployment.
///
/// The only proof a subdomain is a real TrendSCORE school is that its API
/// answers. `GET /schools/public/branding` is public, per-deployment, and
/// returns the school's name + logo for the connect screen.
class SchoolRepository {
  final ApiClient client;

  SchoolRepository(this.client);

  /// Returns the connected school when [baseUrl] serves the branding API.
  Future<ConnectedSchool> validate(String baseUrl) async {
    final probe = ApiClient(baseUrl: baseUrl);
    final data = await probe.get('/schools/public/branding');
    final map = _asMap(data);
    final name = (map['schoolName'] ?? map['name'])?.toString().trim() ?? '';
    if (name.isEmpty) {
      throw const SchoolNotFoundException(
        'That address is not a TrendSCORE school server.',
      );
    }
    return ConnectedSchool(
      subdomain: ConnectedSchool.slugOf(baseUrl),
      apiBaseUrl: baseUrl,
      name: name,
      schoolId: map['id']?.toString(),
      logoUrl: (map['logoUrl'] ?? map['pwaLogoUrl'])?.toString(),
      brandColor: (map['brandColor'] ?? map['primaryColor'])?.toString(),
    );
  }

  /// Lists all known schools for Super Admin context switching.
  Future<List<ConnectedSchool>> listSchools() async {
    final raw = await client.get('/admin/schools');
    final list = _asList(raw);
    final schools = <ConnectedSchool>[];
    for (final item in list) {
      if (item is Map) {
        final m = item.cast<String, dynamic>();
        final slug = (m['subdomain'] ?? m['slug'] ?? '').toString();
        final name = (m['schoolName'] ?? m['name'] ?? slug).toString();
        if (slug.isNotEmpty) {
          schools.add(
            ConnectedSchool(
              subdomain: slug,
              apiBaseUrl: ConnectedSchool.baseUrlFor(slug),
              name: name,
              schoolId: m['id']?.toString(),
              logoUrl: m['logoUrl']?.toString(),
              brandColor: m['brandColor']?.toString(),
            ),
          );
        }
      }
    }
    return schools;
  }

  static List<dynamic> _asList(dynamic data) {
    if (data is List) return data;
    if (data is Map) {
      final inner = data['data'] ?? data['schools'] ?? data['items'];
      if (inner is List) return inner;
    }
    return const [];
  }

  static Map<String, dynamic> _asMap(dynamic data) {
    if (data is Map<String, dynamic>) {
      final inner = data['data'];
      if (inner is Map<String, dynamic>) return inner;
      return data;
    }
    return const {};
  }
}
