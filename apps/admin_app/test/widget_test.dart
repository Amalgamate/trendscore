import 'package:flutter_test/flutter_test.dart';
import 'package:trendscore_mobile/main.dart';

void main() {
  testWidgets('App renders splash and boots properly',
      (WidgetTester tester) async {
    await tester.pumpWidget(const TrendScoreApp());
    expect(find.text('TrendSCORE'), findsOneWidget);
  });
}