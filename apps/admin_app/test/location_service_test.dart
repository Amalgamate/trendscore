import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:trendscore_mobile/services/location_service.dart';

void main() {
  group('LocationService formatLocationPayload', () {
    test('formats valid Position into backend contract shape', () {
      final pos = Position(
        longitude: 36.8219,
        latitude: -1.2921,
        timestamp: DateTime.utc(2026, 10, 20, 8, 30),
        accuracy: 12.5,
        altitude: 1680.0,
        altitudeAccuracy: 5.0,
        heading: 0.0,
        headingAccuracy: 0.0,
        speed: 0.0,
        speedAccuracy: 0.0,
      );

      final payload = LocationService.formatLocationPayload(pos);

      expect(payload['latitude'], -1.2921);
      expect(payload['longitude'], 36.8219);
      expect(payload['accuracyMeters'], 12.5);
      expect(payload['source'], 'mobile');
      expect(payload['capturedAt'], '2026-10-20T08:30:00.000Z');
      expect(payload['timestamp'], isNotNull);
    });

    test('calculates Haversine distance correctly', () {
      // Nairobi CBD to Ruaraka (~7-8 km)
      final distance = LocationService.distanceBetween(
        startLatitude: -1.2921,
        startLongitude: 36.8219,
        endLatitude: -1.2400,
        endLongitude: 36.8700,
      );

      expect(distance, greaterThan(6000));
      expect(distance, lessThan(9000));
    });
  });
}