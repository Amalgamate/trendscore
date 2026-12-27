import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';

/// GPS location acquisition and verification service for teacher clock-in.
///
/// Complies with `attendanceLocationPayloadBodySchema`:
/// - latitude, longitude
/// - accuracyMeters
/// - capturedAt (ISO string)
/// - timestamp (ISO string)
/// - source: 'mobile'
class LocationService {
  static Future<LocationStatus> checkStatus() async {
    final serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) {
      return const LocationStatus(
        serviceEnabled: false,
        permission: LocationPermission.denied,
        message: 'Location services are disabled on this device.',
      );
    }

    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied) {
        return const LocationStatus(
          serviceEnabled: true,
          permission: LocationPermission.denied,
          message: 'Location permission was denied.',
        );
      }
    }

    if (permission == LocationPermission.deniedForever) {
      return const LocationStatus(
        serviceEnabled: true,
        permission: LocationPermission.deniedForever,
        message:
            'Location permission is permanently denied. Enable it in device settings.',
      );
    }

    return LocationStatus(
      serviceEnabled: true,
      permission: permission,
      message: 'Location available.',
    );
  }

  /// Obtains the current device location.
  ///
  /// Attempts high accuracy first. If high accuracy times out after 8s,
  /// falls back to last known position or medium accuracy.
  static Future<Position> acquireCurrentPosition() async {
    final status = await checkStatus();
    if (!status.canAcquire) {
      throw LocationException(status.message);
    }

    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 8),
        ),
      );
    } catch (e) {
      debugPrint(
          '[LocationService] High accuracy position timed out, checking last known: $e');
      final lastKnown = await Geolocator.getLastKnownPosition();
      if (lastKnown != null) return lastKnown;

      // Fallback with balanced accuracy
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.medium,
          timeLimit: Duration(seconds: 6),
        ),
      );
    }
  }

  /// Formats the [Position] into the backend location payload envelope.
  static Map<String, dynamic> formatLocationPayload(Position pos) {
    return {
      'latitude': pos.latitude,
      'longitude': pos.longitude,
      'accuracyMeters': pos.accuracy,
      'capturedAt': pos.timestamp.toUtc().toIso8601String(),
      'timestamp': DateTime.now().toUtc().toIso8601String(),
      'source': 'mobile',
    };
  }

  /// Calculates the Haversine distance in meters between teacher and campus.
  static double distanceBetween({
    required double startLatitude,
    required double startLongitude,
    required double endLatitude,
    required double endLongitude,
  }) {
    return Geolocator.distanceBetween(
      startLatitude,
      startLongitude,
      endLatitude,
      endLongitude,
    );
  }
}

class LocationStatus {
  final bool serviceEnabled;
  final LocationPermission permission;
  final String message;

  const LocationStatus({
    required this.serviceEnabled,
    required this.permission,
    required this.message,
  });

  bool get canAcquire =>
      serviceEnabled &&
      (permission == LocationPermission.whileInUse ||
          permission == LocationPermission.always);
}

class LocationException implements Exception {
  final String message;
  const LocationException(this.message);

  @override
  String toString() => message;
}