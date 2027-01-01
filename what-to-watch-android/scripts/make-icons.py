#!/usr/bin/env python3
"""Android icons from the iPhone app's own 1024px icon (seven colour bars on near black). Needs Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[2]
src = Image.open(root / 'what-to-watch-ios/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png').convert('RGB')
res = root / 'what-to-watch-android/android/app/src/main/res'
COLORS = ['#%02X%02X%02X' % src.getpixel((154 + int(716 / 7 * (i + .5)), 512)) for i in range(7)]

# Adaptive icon: the bars, same shape as on iPhone, inside the 66dp safe circle of the 108dp canvas.
W, H = 51.5, 41.3
X, Y = (108 - W) / 2, (108 - H) / 2

def vector(bars):
    paths = ''.join(
        f'    <path android:fillColor="{c}" android:pathData="M{x:.2f},{Y:.2f}h{w:.2f}v{H}h-{w:.2f}z" />\n' for x, w, c in bars)
    return ('<?xml version="1.0" encoding="utf-8"?>\n'
            '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
            '    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n'
            f'{paths}</vector>\n')

step = W / 7
(res / 'drawable/ic_launcher_foreground.xml').write_text(vector([(X + i * step, step, c) for i, c in enumerate(COLORS)]))
# Themed icons get one colour, so the bars need gaps to stay seven bars.
(res / 'drawable/ic_launcher_monochrome.xml').write_text(vector([(X + i * step + step * .14, step * .72, '#FFFFFF') for i in range(7)]))

for name in ('ic_launcher', 'ic_launcher_round'):
    (res / f'mipmap-anydpi-v26/{name}.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
        '    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />\n'
        '</adaptive-icon>\n')

# Android 7 has no adaptive icons: plain PNGs.
for dpi, px in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    for name, radius in (('ic_launcher', px * .18), ('ic_launcher_round', px / 2)):
        big = px * 4
        mask = Image.new('L', (big, big), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius * 4, fill=255)
        icon = src.resize((px, px), Image.LANCZOS).convert('RGBA')
        icon.putalpha(mask.resize((px, px), Image.LANCZOS))
        icon.save(res / f'mipmap-{dpi}/{name}.png', optimize=True)
