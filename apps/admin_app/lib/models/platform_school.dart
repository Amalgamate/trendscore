class PlatformSchool {
  final String id;
  final String name;
  final String domain;
  final String tenantKey;
  final String tier;
  final String kind;
  final String status;
  final String composeProject;
  final String? version;
  final String? created;
  final int containers;
  final int runningContainers;
  final double storageGb;
  final bool archived;
  final bool paused;
  final bool discovered;

  const PlatformSchool({
    required this.id,
    required this.name,
    required this.domain,
    required this.tenantKey,
    required this.tier,
    required this.kind,
    required this.status,
    required this.composeProject,
    required this.containers,
    required this.runningContainers,
    required this.storageGb,
    required this.archived,
    required this.paused,
    required this.discovered,
    this.version,
    this.created,
  });

  factory PlatformSchool.fromJson(Map<String, dynamic> json) {
    int asInt(dynamic value) => int.tryParse(value?.toString() ?? '') ?? 0;
    double asDouble(dynamic value) =>
        double.tryParse(value?.toString() ?? '') ?? 0;

    return PlatformSchool(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? json['id']?.toString() ?? 'School',
      domain: json['domain']?.toString() ?? '',
      tenantKey: json['tenantKey']?.toString() ?? json['id']?.toString() ?? '',
      tier: json['tier']?.toString() ?? 'production',
      kind: json['kind']?.toString() ?? 'stack',
      status: json['status']?.toString() ?? 'Unknown',
      composeProject: json['composeProject']?.toString() ?? '',
      version: json['version']?.toString(),
      created: json['created']?.toString(),
      containers: asInt(json['containers']),
      runningContainers: asInt(json['runningContainers']),
      storageGb: asDouble(json['storageGb']),
      archived: json['archived'] == true,
      paused: json['paused'] == true,
      discovered: json['discovered'] == true,
    );
  }
}
