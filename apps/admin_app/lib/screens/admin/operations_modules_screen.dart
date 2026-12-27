import 'package:flutter/material.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';

class OperationsModulesScreen extends StatelessWidget {
  const OperationsModulesScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('School Modules')),
    body: ListView(padding: const EdgeInsets.all(16), children: const [
      Text('Mobile screens currently available', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)),
      SizedBox(height: 10),
      _ModuleCard(icon: Icons.directions_bus_rounded, title: 'Transport', state: 'Implemented', detail: 'Students, routes, vehicles, assignments, and transport reports.'),
      _ModuleCard(icon: Icons.bed_rounded, title: 'Boarding', state: 'Implemented', detail: 'Boarding overview, dormitories, exeats, and admin exeat decisions.'),
      _ModuleCard(icon: Icons.approval_rounded, title: 'Approvals', state: 'Implemented', detail: 'Personal requests and admin review queue with approve/reject actions.'),
      _ModuleCard(icon: Icons.insights_rounded, title: 'Analytics', state: 'Partial', detail: 'School overview, attendance trends, grade breakdown, at-risk learners, and late patterns. Broader reports, filters, and exports are not implemented in mobile.'),
      SizedBox(height: 18),
      Text('Other modules', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink)),
      SizedBox(height: 10),
      _ModuleCard(icon: Icons.inventory_2_rounded, title: 'Inventory', state: 'Core stock', detail: 'View item balances, low-stock levels, store quantities, and recent stock receipts, issues, and adjustments.'),
      _ModuleCard(icon: Icons.school_rounded, title: 'Learning Hub', state: 'Not implemented', detail: 'Lesson authoring, courses, assignments, and learning progress remain in the web module.'),
    ]),
  );
}

class _ModuleCard extends StatelessWidget {
  const _ModuleCard({required this.icon, required this.title, required this.state, required this.detail});
  final IconData icon; final String title; final String state; final String detail;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(bottom: 9), child: SectionCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Row(children: [Icon(icon, color: state == 'Implemented' ? AppColors.success : AppColors.amber), const SizedBox(width: 10), Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink))), Text(state, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: state == 'Implemented' ? AppColors.success : AppColors.amber))]), const SizedBox(height: 7), Text(detail, style: const TextStyle(color: AppColors.inkSoft, fontSize: 12))])));
}
