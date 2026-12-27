import 'package:flutter/material.dart';

/// Shared raised bottom navigation used by every signed-in role.
/// Each role supplies only its own permitted destinations.
class RoleBottomNavigationBar extends StatelessWidget {
  const RoleBottomNavigationBar({
    super.key,
    required this.selectedIndex,
    required this.onDestinationSelected,
    required this.labels,
    required this.icons,
    required this.selectedIcons,
    required this.colors,
  }) : assert(labels.length == icons.length),
       assert(labels.length == selectedIcons.length),
       assert(labels.length == colors.length),
       assert(labels.length > 0);

  final int selectedIndex;
  final ValueChanged<int> onDestinationSelected;
  final List<String> labels;
  final List<Widget> icons;
  final List<Widget> selectedIcons;
  final List<Color> colors;

  static const _background = Color(0xFF171923);

  @override
  Widget build(BuildContext context) {
    final bottomSafe = MediaQuery.viewPaddingOf(context).bottom;
    final activeColor = colors[selectedIndex.clamp(0, colors.length - 1)];
    return Container(
      color: _background,
      padding: EdgeInsets.only(bottom: bottomSafe),
      child: SizedBox(
        height: 78,
        child: LayoutBuilder(
          builder: (context, constraints) {
            final itemWidth = constraints.maxWidth / labels.length;
            return Stack(
              clipBehavior: Clip.none,
              children: [
                Positioned.fill(
                  child: TweenAnimationBuilder<double>(
                    tween: Tween<double>(
                      begin: selectedIndex.toDouble(),
                      end: selectedIndex.toDouble(),
                    ),
                    duration: const Duration(milliseconds: 340),
                    curve: Curves.easeInOutCubic,
                    builder: (context, value, _) => ClipPath(
                      clipper: _RaisedNavClipper(
                        center: itemWidth * (value + 0.5),
                      ),
                      child: const ColoredBox(color: _background),
                    ),
                  ),
                ),
                AnimatedPositioned(
                  duration: const Duration(milliseconds: 340),
                  curve: Curves.easeInOutCubic,
                  left: itemWidth * (selectedIndex + 0.5) - 25,
                  top: -1,
                  width: 50,
                  height: 50,
                  child: IgnorePointer(
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 260),
                      curve: Curves.easeOutCubic,
                      decoration: BoxDecoration(
                        color: activeColor,
                        shape: BoxShape.circle,
                        boxShadow: [
                          BoxShadow(
                            color: activeColor.withValues(alpha: 0.38),
                            blurRadius: 18,
                            offset: const Offset(0, 5),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                Row(
                  children: List.generate(labels.length, (index) {
                    final selected = selectedIndex == index;
                    return Expanded(
                      child: Semantics(
                        button: true,
                        selected: selected,
                        label: labels[index],
                        child: Material(
                          color: Colors.transparent,
                          child: InkWell(
                            onTap: () => onDestinationSelected(index),
                            child: SizedBox(
                              height: 78,
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Transform.translate(
                                    offset: Offset(0, selected ? -9 : 0),
                                    child: AnimatedScale(
                                      duration: const Duration(
                                        milliseconds: 260,
                                      ),
                                      curve: Curves.easeOutBack,
                                      scale: selected ? 1.04 : 0.9,
                                      child: SizedBox(
                                        width: 50,
                                        height: 50,
                                        child: IconTheme(
                                          data: IconThemeData(
                                            color: Colors.white.withValues(
                                              alpha: selected ? 1 : 0.72,
                                            ),
                                            size: 22,
                                          ),
                                          child: Center(
                                            child: selected
                                                ? selectedIcons[index]
                                                : icons[index],
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 1),
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 2,
                                    ),
                                    child: Text(
                                      labels[index],
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: labels.length > 5 ? 9 : 10.5,
                                        height: 1.1,
                                        fontWeight: selected
                                            ? FontWeight.w800
                                            : FontWeight.w500,
                                        color: Colors.white.withValues(
                                          alpha: selected ? 1 : 0.68,
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    );
                  }),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _RaisedNavClipper extends CustomClipper<Path> {
  const _RaisedNavClipper({required this.center});

  final double center;

  @override
  Path getClip(Size size) {
    final boundedCenter = center.clamp(35.0, size.width - 35.0);
    const shoulder = 35.0;
    return Path()
      ..moveTo(0, 15)
      ..lineTo(boundedCenter - shoulder, 15)
      ..cubicTo(boundedCenter - 18, 15, boundedCenter - 21, 0, boundedCenter, 0)
      ..cubicTo(
        boundedCenter + 21,
        0,
        boundedCenter + 18,
        15,
        boundedCenter + shoulder,
        15,
      )
      ..lineTo(size.width, 15)
      ..lineTo(size.width, size.height)
      ..lineTo(0, size.height)
      ..close();
  }

  @override
  bool shouldReclip(covariant _RaisedNavClipper oldClipper) =>
      oldClipper.center != center;
}
