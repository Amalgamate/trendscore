plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "ke.co.trendscore.trendscore_mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "ke.co.trendscore.trendscore_mobile"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        // Release signing. This is NOT optional for a distributed APK: the same
        // keystore must sign every future build or Android refuses the update
        // (the user has to uninstall first and loses their session).
        //
        // Mirrors apps/driver_app/android/app/build.gradle.kts so both apps use
        // the same credentials contract: set TRENDS_KEYSTORE_PATH,
        // TRENDS_KEYSTORE_PASSWORD, TRENDS_KEY_ALIAS and TRENDS_KEY_PASSWORD.
        create("release") {
            val keystorePath = System.getenv("TRENDS_KEYSTORE_PATH")
            if (keystorePath != null && file(keystorePath).exists()) {
                storeFile = file(keystorePath)
                storePassword = System.getenv("TRENDS_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("TRENDS_KEY_ALIAS")
                keyPassword = System.getenv("TRENDS_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            val releaseSigning = signingConfigs.findByName("release")
            // Fall back to debug keys only so `flutter run --release` still works
            // on a fresh checkout. A real distribution build must set
            // TRENDS_KEYSTORE_PATH - see scripts/build-driver-app.mjs.
            signingConfig = if (
                releaseSigning?.storeFile != null &&
                System.getenv("TRENDS_KEYSTORE_PATH") != null
            ) {
                releaseSigning
            } else {
                logger.warn(
                    "[admin_app] No release keystore configured - signing with debug keys. " +
                        "DO NOT distribute this APK; set TRENDS_KEYSTORE_PATH first."
                )
                signingConfigs.getByName("debug")
            }
        }
    }
}

flutter {
    source = "../.."
}
