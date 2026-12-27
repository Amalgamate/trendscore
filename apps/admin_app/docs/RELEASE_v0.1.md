# TrendSCORE Mobile — Release v0.1

Branded Flutter companion app for **school administrators** and **tutors**,
mirroring the core daily workflows of the TrendSCORE web platform
(`src/`, `server/`). Built as an **incremental app**: every release adds
screens while protecting the ones that already ship.

## Run it

```bash
cd mobile_app
flutter pub get
flutter run
```

Demo accounts (password: `demo1234`):

| Role | Email |
|------|-------|
| Administrator | `admin@trendscore.app` |
| Tutor | `teacher@trendscore.app` |

The email decides the role, which decides the shell (bottom navigation).

## What is in v0.1

**Both roles**
- Branded login: animated gradient background, hero logo, loading state,
  inline errors, one-tap demo accounts.
- Foundation: `ThemeData` (Material 3) matching the web brand colors
  (navy `#030B82`, teal `#0D9488`, amber `#F59E0B`), shared widgets
  (staggered entrances, animated counters, pulsing live dots, cards,
  snackbars, success dialogs), `AppState` (provider-based, mock
  repositories that map 1:1 to future REST/socket services).

**Administrator** (`lib/screens/admin/`)
- Command Center: executive stats, live staff strip, fee collection card,
  quick actions, pending-attention alerts.
- Live Clock-In Radar: filterable feed with live-status simulation,
  on-duty timers, and manual clock-in override.
- Staff & Tutors: directory with search, onboard-staff sheet, and a
  leave-approval tab (approve/decline with decision log).
- Scholars: search, gender filter, add-scholar sheet, profile detail
  (attendance, scores, fee balance, quick actions).
- Fees & Finance: collection progress, outstanding, record-payment sheet,
  receipts list.
- Broadcast Center: audience filters, channel toggles (In-App / SMS /
  WhatsApp), sent log.
- More: module hub and sign out. Placeholder tiles mark future releases.

**Tutor** (`lib/screens/teacher/`)
- Today Hub: clock-in status banner, next-class card with one-tap
  register, stats, today’s schedule timeline, quick actions.
- Clock Portal: geofence verification animation, big clock-in/out button,
  shift stats, recent-days log.
- Rapid attendance: class picker + P/A/L register with live counts,
  mark-all, save-and-sync confirmation.
- Timetable: day selector with live "Now" highlighting.
- Profile: staff details, preferences, sign out.

## Roadmap (incremental releases)

| Release | Focus (candidate) |
|---------|--------------------|
| v0.1 | This release: login, admin core, tutor daily loop |
| v0.2 | Real auth (JWT), socket live feed, leave requests (tutor side), schemes of work |
| v0.3 | Gradebook radar, learner risk analytics, defaulter SMS flow |
| v0.4 | LMS assignments, inventory, transport, settings |

## Notes

- All data is **in-memory mock data** (`lib/data/mock_data.dart`) so you
  can review flows instantly. `AppState` methods mirror the web API
  operations (attendance, payments, approvals, broadcasts) to keep the
  backend swap-in mechanical.
- Placeholder actions show a snackbar naming the release they land in —
  that is the living contract for the next increment.
