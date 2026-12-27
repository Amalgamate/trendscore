# TrendSCORE Admin & Staff Mobile App

Flutter companion app for school administrators, staff, and tutors. The
separate driver product lives in `apps/driver_app/`.

## Run locally

From this directory:

```sh
flutter pub get
flutter run
```

Build an Android debug APK with `flutter build apk --debug` or a release APK
with `flutter build apk --release`. Configure release signing outside source
control; never commit keystores or passwords.

Connect to the appropriate school deployment from the app's Connect School
screen, then sign in with an account authorized by that school's TrendSCORE
API. Do not add production credentials or school URLs to source files.

## Project map

- `lib/screens/auth/`: school connection and sign-in.
- `lib/screens/shell/`: role-specific navigation.
- `lib/screens/admin/`: administrator workflows.
- `lib/screens/teacher/`: tutor and teacher workflows.
- `lib/data/repositories/`: API access and response mapping.
- `lib/state/app_state.dart`: application session and loaded data.
- `docs/COMPLETION_PLAN.md`: staged plan, known gaps, and release gates.

The app is under active completion. Check the plan before adding a screen so
that actions stay aligned with confirmed server contracts and permissions.
