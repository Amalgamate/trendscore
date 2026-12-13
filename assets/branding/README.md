# Branding assets

Canonical source artwork for the TrendSCORE launcher and PWA icons.

## Source of truth

| File | App | Application id |
|------|-----|----------------|
| `source/admin-icon.png` | Admin app | `ke.co.trendscore.trendscore_mobile` |
| `source/driver-icon.png` | Driver app | `co.trendscore.driver` |

Both are 1024x1024 PNG. **Edit these and re-run the generator** — never hand-edit
the generated files, they are overwritten on every run.

## Regenerating

```bash
python scripts/branding/generate-icons.py
```

Requires Pillow (`pip install pillow`). The script is idempotent: running it twice
produces byte-identical output.

It writes, per app:

```
android/app/src/main/res/mipmap-{m,h,xh,xxh,xxxh}dpi/ic_launcher.png     legacy launcher
android/app/src/main/res/drawable-{m,h,xh,xxh,xxxh}dpi/ic_launcher_foreground.png
android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml                adaptive icon
android/app/src/main/res/values/ic_launcher_background.xml               brand background
web/manifest.json                                                          PWA manifest
web/icons/Icon-{192,512}.png                                              PWA icons
web/icons/Icon-maskable-{192,512}.png                                     maskable PWA icons
web/favicon.png, web/icons/favicon-{16,32,48}.png                         favicons
```

## Why the adaptive foreground is not just a resize

Android adaptive icons are cropped by the launcher into a mask of any shape, and
only the inner 66% (72dp of a 108dp canvas) is guaranteed to survive. The source
artwork is full-bleed with its own background, so using it directly as the
foreground layer would crop the arrow or the bus off the edge.

Instead the generator:

1. strips the flat brand background to transparency,
2. scales the artwork into the 72/108 safe zone, and
3. moves the solid brand colour into the adaptive **background** layer.

The legacy square icon and the PWA icons use the artwork as-is (full bleed),
because those are not masked.

## Brand palette

| Role | Hex |
|------|-----|
| Brand orange (background, maskable margin) | `#E94C24` |
| Brand blue (artwork) | `#1F6A90` |

`ic_launcher_background` is written into whichever `values/*.xml` file already
declares it. Flutter's own template ships `values/colors.xml`; declaring the
resource in a second file fails the Android resource merger with
`Duplicate resources`.

## Signing

Both apps are release-signed with the shared keystore. See
`apps/driver_app/android/app/build.gradle.kts` for the environment variables:

```
TRENDS_KEYSTORE_PATH
TRENDS_KEYSTORE_PASSWORD
TRENDS_KEY_ALIAS
TRENDS_KEY_PASSWORD
```

Without them the Gradle build falls back to debug keys and logs a warning. A
debug-signed APK cannot be updated in place — users must uninstall first and
lose their session and queued boarding events.
