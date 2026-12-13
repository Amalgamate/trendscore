#!/usr/bin/env python3
"""
Generate every launcher / PWA icon asset for the admin app and the driver app
from the source artwork in assets/branding/source/.

WHAT THIS PRODUCES
------------------
Per app:
  * Android legacy launcher icons      mipmap-{m,h,xh,xxh,xxxh}dpi/ic_launcher.png
  * Android adaptive foreground        drawable-{...}dpi/ic_launcher_foreground.png
  * Android adaptive icon XML          mipmap-anydpi-v26/ic_launcher.xml
  * PWA icons                          web/icons/Icon-{size}.png
  * PWA maskable icons                 web/icons/Icon-maskable-{size}.png
  * PWA favicons                       web/favicon.png, web/icons/favicon-{size}.png
  * Apple touch icon                   web/icons/Icon-192.png is reused for iOS

WHY THE ADAPTIVE FOREGROUND IS NOT JUST A RESIZE
-------------------------------------------------
Android adaptive icons are cropped by the launcher into a mask of any shape.
The artwork is a full-bleed square with its own background, so using it as the
foreground layer directly would crop the arrow or the bus off the edge.

Instead the foreground layer is:
  * the artwork rendered on a TRANSPARENT background, scaled to sit inside the
    66% safe zone that Android guarantees is never masked, and
  * the solid brand colour moved into the background layer.

The legacy square icon and the PWA icons use the artwork as-is (full bleed),
because those are not masked.

Run:  python scripts/branding/generate-icons.py
"""

from __future__ import annotations

import os
import re
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIR = ROOT / "assets" / "branding" / "source"

# Brand palette, sampled from the source artwork.
BRAND_ORANGE = (233, 76, 36, 255)   # #E94C24
BRAND_BLUE = (31, 106, 144, 255)     # #1F6A90

# Android launcher densities -> legacy icon pixels.
ANDROID_DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}

# Android adaptive foreground layers are 108dp; the inner 72dp is the safe zone.
# Android renders the foreground at 1.5x the legacy size.
ADAPTIVE_SIZES = {
    "mdpi": 108,
    "hdpi": 162,
    "xhdpi": 216,
    "xxhdpi": 324,
    "xxxhdpi": 432,
}

# Legacy launcher icons are drawn at 48dp with the artwork filling the canvas.
# The adaptive foreground is drawn at 108dp, so the artwork occupies 72/108 of it.
LEGACY_ART_SCALE = 1.0
ADAPTIVE_ART_SCALE = 72 / 108

PWA_SIZES = [192, 512]
PWA_MASKABLE_SIZES = [192, 512]
FAVICON_SIZES = [16, 32, 48]

APPS = {
    "admin_app": {
        "source": "admin-icon.png",
        "app_name": "TrendSCORE",
        "short_name": "TrendSCORE",
        "theme_color": "#E94C24",
        "background_color": "#E94C24",
        "description": "TrendSCORE school management app.",
        "web": True,
    },
    "driver_app": {
        "source": "driver-icon.png",
        "app_name": "TrendsCORE Driver",
        "short_name": "Driver",
        "theme_color": "#E94C24",
        "background_color": "#E94C24",
        "description": "TrendsCORE school transport driver app.",
        # The driver app has no web target yet. Its PWA icon set is still
        # generated so the assets exist the moment web is enabled.
        "web": True,
    },
}


def load_source(app_key: str) -> Image.Image:
    cfg = APPS[app_key]
    path = SOURCE_DIR / cfg["source"]
    if not path.exists():
        raise SystemExit(f"missing source artwork: {path}")
    return Image.open(path).convert("RGBA")


def flatten_on_brand(img: Image.Image, colour=BRAND_ORANGE) -> Image.Image:
    """Composite a transparent image onto a solid brand background."""
    base = Image.new("RGBA", img.size, colour)
    base.alpha_composite(img)
    return base.convert("RGB")


def fit_square(img: Image.Image, size: int) -> Image.Image:
    """Resize to `size` x `size`, preserving aspect ratio, centred."""
    ratio = size / img.width
    scaled = img.resize((size, max(1, round(img.height * ratio))), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.alpha_composite(scaled, ((size - scaled.width) // 2, (size - scaled.height) // 2))
    return out


def write(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG", optimize=True)


def strip_background(img: Image.Image, colour=BRAND_ORANGE, tolerance: int = 40) -> Image.Image:
    """
    Remove the flat brand background so the artwork can be used as an adaptive
    foreground layer.

    Only pixels close to the exact background colour are cleared; the artwork's
    own anti-aliased edges keep their colour and are left in place, so the
    result still reads correctly on the coloured background layer.
    """
    px = img.load()
    cr, cg, cb, _ = colour
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            dist = abs(r - cr) + abs(g - cg) + abs(b - cb)
            if dist <= tolerance:
                px[x, y] = (r, g, b, 0)
    return img


def generate_android(app_key: str, source: Image.Image, app_dir: Path) -> None:
    res = app_dir / "android" / "app" / "src" / "main" / "res"

    # --- legacy square launcher icons (full bleed artwork) ---
    for density, px in ANDROID_DENSITIES.items():
        write(fit_square(source, px), res / f"mipmap-{density}" / "ic_launcher.png")

    # --- adaptive foreground (artwork inside the 66% safe zone) ---
    art = strip_background(source)
    for density, px in ADAPTIVE_SIZES.items():
        inner = round(px * ADAPTIVE_ART_SCALE)
        fg = Image.new("RGBA", (px, px), (0, 0, 0, 0))
        scaled = fit_square(art, inner)
        offset = (px - inner) // 2
        fg.alpha_composite(scaled, (offset, offset))
        write(fg, res / f"drawable-{density}" / "ic_launcher_foreground.png")

    # --- adaptive icon XML ---
    anydpi = res / "mipmap-anydpi-v26"
    anydpi.mkdir(parents=True, exist_ok=True)
    (anydpi / "ic_launcher.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '  <background android:drawable="@color/ic_launcher_background"/>\n'
        '  <foreground>\n'
        '      <inset\n'
        '          android:drawable="@drawable/ic_launcher_foreground"\n'
        '          android:inset="16%" />\n'
        '  </foreground>\n'
        '</adaptive-icon>\n',
        encoding="utf-8",
    )

    # --- background colour resource ---
    # The resource name may already be declared in a file we did not create
    # (Flutter's own template ships `values/colors.xml`). Declaring it twice
    # fails the Android resource merger with "Duplicate resources", so we
    # rewrite whichever file already owns the declaration and only fall back to
    # creating our own file when nothing declares it.
    write_launcher_background(res)


def write_launcher_background(res: Path) -> None:
    """Declare `ic_launcher_background` exactly once, in the file that owns it."""
    values = res / "values"
    values.mkdir(parents=True, exist_ok=True)

    declaration = '<color name="ic_launcher_background">#E94C24</color>'
    pattern = re.compile(
        r'<color\s+name="ic_launcher_background"\s*>.*?</color>',
        re.DOTALL,
    )

    for candidate in sorted(values.glob("*.xml")):
        text = candidate.read_text(encoding="utf-8")
        if pattern.search(text):
            candidate.write_text(pattern.sub(declaration, text), encoding="utf-8")
            return

    # Nothing declared it yet - own the name in a dedicated file.
    (values / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        f'    {declaration}\n'
        '</resources>\n',
        encoding="utf-8",
    )


def generate_pwa(app_key: str, source: Image.Image, app_dir: Path, cfg: dict) -> None:
    web = app_dir / "web"
    icons = web / "icons"
    icons.mkdir(parents=True, exist_ok=True)

    # --- standard PWA icons (full bleed artwork) ---
    for size in PWA_SIZES:
        write(fit_square(source, size), icons / f"Icon-{size}.png")

    # --- maskable icons ---
    #
    # A maskable icon may be cropped to a circle, so the artwork is scaled down
    # into the middle 80% of the canvas and the remaining margin is filled with
    # the brand colour. That guarantees the subject survives the harshest mask.
    for size in PWA_MASKABLE_SIZES:
        margin = round(size * 0.20)
        inner = size - (margin * 2)
        art = fit_square(source, inner)
        canvas = Image.new("RGBA", (size, size), BRAND_ORANGE)
        canvas.alpha_composite(art, (margin, margin))
        write(canvas.convert("RGB"), icons / f"Icon-maskable-{size}.png")

    # --- favicons ---
    for size in FAVICON_SIZES:
        write(fit_square(source, size), icons / f"favicon-{size}.png")
    write(fit_square(source, 32), web / "favicon.png")

    # --- manifest ---
    manifest = {
        "name": cfg["app_name"],
        "short_name": cfg["short_name"],
        "start_url": ".",
        "display": "standalone",
        "background_color": cfg["background_color"],
        "theme_color": cfg["theme_color"],
        "description": cfg["description"],
        "orientation": "portrait-primary",
        "prefer_related_applications": False,
        "icons": [
            {"src": "icons/Icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "icons/Icon-512.png", "sizes": "512x512", "type": "image/png"},
            {
                "src": "icons/Icon-maskable-192.png",
                "sizes": "192x192",
                "type": "image/png",
                "purpose": "maskable",
            },
            {
                "src": "icons/Icon-maskable-512.png",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "maskable",
            },
        ],
    }

    import json

    (web / "manifest.json").write_text(json.dumps(manifest, indent=4) + "\n", encoding="utf-8")

    # --- index.html head: point the favicon links at the generated assets ---
    index = web / "index.html"
    if index.exists():
        html = index.read_text(encoding="utf-8")
        link_block = (
            '    <link rel="icon" type="image/png" sizes="32x32" href="favicon.png">\n'
            '    <link rel="icon" type="image/png" sizes="16x16" href="icons/favicon-16.png">\n'
            '    <link rel="apple-touch-icon" sizes="192x192" href="icons/Icon-192.png">\n'
            '    <link rel="manifest" href="manifest.json">\n'
        )
        if 'rel="manifest"' in html:
            # Replace the existing head links with the generated ones.
            import re

            html = re.sub(
                r'[ \t]*<link rel="icon"[^>]*>\n',
                "",
                html,
            )
            html = re.sub(
                r'[ \t]*<link rel="apple-touch-icon"[^>]*>\n',
                "",
                html,
            )
            html = re.sub(
                r'[ \t]*<link rel="manifest"[^>]*>\n',
                "",
                html,
            )
        marker = "  <head>"
        if marker in html:
            html = html.replace(marker, marker + "\n" + link_block, 1)
        else:
            html = link_block + html
        index.write_text(html, encoding="utf-8")


def generate(app_key: str) -> None:
    cfg = APPS[app_key]
    app_dir = ROOT / "apps" / app_key
    if not app_dir.exists():
        raise SystemExit(f"app directory not found: {app_dir}")

    source = load_source(app_key)
    print(f"== {app_key}")
    generate_android(app_key, source, app_dir)
    print("   android: legacy + adaptive icons, background colour")
    if cfg["web"]:
        generate_pwa(app_key, source, app_dir, cfg)
        print("   pwa: icons, maskable icons, favicons, manifest, index.html links")
    else:
        print("   pwa: skipped (web disabled for this app)")


def main() -> int:
    for app_key in APPS:
        generate(app_key)
    print("\nAll launcher and PWA icon assets regenerated.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
