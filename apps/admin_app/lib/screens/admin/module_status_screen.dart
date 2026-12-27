import 'package:flutter/material.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

/// Honest placeholder for a module that has no implemented native workflows.
class ModuleStatusScreen extends StatelessWidget {
  const ModuleStatusScreen({super.key, required this.title, required this.detail});
  final String title;
  final String detail;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(title)),
    body: Center(child: Padding(padding: const EdgeInsets.all(24), child: SectionCard(child: Column(mainAxisSize: MainAxisSize.min, children: [
      const Icon(Icons.construction_rounded, size: 44, color: AppColors.amber),
      const SizedBox(height: 14),
      Text('$title is not implemented in this mobile app yet.', textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: AppColors.ink)),
      const SizedBox(height: 10),
      Text(detail, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.inkSoft)),
    ])))),
  );
}
