# Recorder Pro - Logo Guidelines

## 1. The logo

**Wave Tile.** A coral console key with the five bars of a waveform cut out of it. The capsule bars
echo the rounded strokes used in the wordmark and the app's rounded controls; the coral tile is the
record accent from the dark console UI.

| Version | Use |
| --- | --- |
| Symbol (Wave Tile) | App icon, launcher icon, avatar, favicon, tight spaces |
| Small-cut symbol (3 bars) | 16-24 px only (favicons) |
| Horizontal lockup | Headers, README, slides - where the name sits beside the mark |
| Stacked lockup | Tall or square spaces: posters, splash screens, stickers |
| Wordmark only | Text-only sign-offs, footers |

Masters are in `masters/`; ready-made variants in `exports/`, `web-icons/`, `app-icons/`.

## 2. Construction

- **Grid:** 256 x 256. Tile 216 x 216 at (20, 20), corner radius 60 (radius ratio 27.8 %).
- **Bars:** five capsules, width 20, rounded ends r = 10, gap 16; centres at x = 56, 92, 128, 164,
  200; heights 44, 80, 136, 100, 60. They are true even-odd cut-outs in one path - never white shapes.
- **Small cut:** tile 240 x 240 at (8, 8), radius 68; three bars width 34, heights 84, 148, 108, at
  x = 70, 128, 186. Used for 16-24 px.
- **App icon:** same geometry on 512: tile 432 x 432 at (40, 40), radius 120; bars filled Console Ink
  `#0B1114` so the icon reads on any wallpaper. Android adaptive icon: Coral background
  (`#FF5B45`), bars as the foreground layer inside the 66/108 dp safe zone.
- **Wordmark:** custom outlined letterforms built on 24-unit capsule strokes (x-height 100, cap
  height 136, baseline 150). `PRO` is the same caps scaled to 56 % with 24-unit spacing. Never retype
  it; use the outlined SVG.

## 3. Clear space

Keep a clear zone of at least **one bar pitch** around the logo on all sides, where one bar pitch is
one bar plus its gap = 36 units = **1/6 of the tile width** (18 px when the symbol is 108 px wide).
The clear zone scales with the artwork. On app icons and launcher icons, respect the system mask /
safe zone instead (Android foreground stays inside the 66 dp centre of the 108 dp canvas).

## 4. Minimum size

| Version | Screen | Print |
| --- | --- | --- |
| Symbol (5-bar) | 24 px wide | 8 mm wide |
| Small-cut symbol (3-bar) | 16 px wide | 6 mm wide |
| Horizontal lockup | 120 px wide | 32 mm wide |
| Stacked lockup | 72 px wide | 20 mm wide |
| Wordmark only | 90 px wide | 24 mm wide |

## 5. Colour

| Name | Role | HEX | RGB | CMYK (approx.) | Nearest Pantone |
| --- | --- | --- | --- | --- | --- |
| Signal Coral | Primary mark, accents | `#FF5B45` | 255, 91, 69 | 0, 64, 73, 0 | 1787 C (approx.) |
| Console Ink | Dark surfaces, wordmark on light | `#0B1114` | 11, 17, 20 | 45, 15, 0, 92 | Black 6 C (approx.) |
| Mist | Light ink on dark | `#EEF4F0` | 238, 244, 240 | 2, 0, 2, 4 | - (paper white) |
| App background | App dark background | `#090D0F` | 9, 13, 15 | - | - |
| Wave Mint | Supporting accent only (not part of the mark) | `#4BE3B0` | 75, 227, 176 | 67, 0, 22, 11 | 3385 C (approx.) |

CMYK values are screen-converted approximations and Pantone matches are nearest references - proof
against a physical swatch before print runs.

**Approved mark/background pairs**

- Signal Coral tile on white, Mist, `#090D0F` or Console Ink (cut-out bars show the background).
- Mist (white) mark on Console Ink, Signal Coral or `#090D0F`.
- Console Ink or black mark on white / Mist.
- Keep at least 3:1 contrast between the tile and its background; do not place the coral tile on
  mid-red or busy photographic areas without a container.

## 6. Typography

- **Wordmark:** custom outlined artwork (`recorder-pro-wordmark.svg`, included in the lockups).
- **App UI display face:** Bahnschrift (Windows system font; not redistributed with the logo).
- **App UI text face:** Segoe UI Variable Text / Segoe UI / system sans stack.

## 7. Don'ts

- Don't stretch, squash, rotate or skew the mark or lockups.
- Don't recolour the tile outside the palette; don't fill the cut-out bars with a third colour
  (the app icon's Console Ink bars are the one allowed filled version).
- Don't add outlines, inner shadows, gloss, gradients or drop shadows beyond the app's own subtle
  accent glow on dark UI. (The logo itself is flat.)
- Don't rearrange, resize or add bars; don't replace the cut-outs with a waveform icon or a dot.
- Don't place the tile on a similar coral/red background where it disappears.
- Don't retype the wordmark or swap its font.
- Don't assemble new lockups with different spacing; use the supplied masters.

## 8. Files

```
masters/       editable SVG masters (symbol, small cut, wordmark, lockups, app icon)
exports/       one-colour black/white/coral symbol + lockup variants, PNG renders
web-icons/     favicon.ico, favicon.svg, PNG favicons, apple-touch-icon, PWA icons, manifest snippet
app-icons/     Windows/launcher PNG set (16-1024), multi-size ICO
presentation/  final brand board (HTML + PNG slides) and mockups
```

Master files use real cut-outs (`fill-rule="evenodd"`), single SVG paths and the palette above.
