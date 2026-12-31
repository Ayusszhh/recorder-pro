# Recorder Pro - Wave Tile logo kit

```text
masters/       recorder-pro-symbol.svg            primary mark (Signal Coral, 256)
               recorder-pro-symbol-small.svg      three-bar cut for 16-24 px
               recorder-pro-wordmark.svg          outlined custom wordmark (Console Ink)
               recorder-pro-lockup-horizontal.svg         coral symbol + ink wordmark
               recorder-pro-lockup-horizontal-dark.svg    coral symbol + Mist wordmark (dark bg)
               recorder-pro-lockup-stacked.svg / -dark.svg
               recorder-pro-app-icon.svg          coral tile + Console Ink bars (512)
               recorder-pro-favicon.svg           small-cut favicon master
exports/       symbol/    black, white, coral mono, padded square + PNGs (32-512)
               lockups/   horizontal + stacked variants and colour renders
               app-icon/  app icon render
web-icons/     favicon.ico/svg, favicon-16/32/48.png, apple-touch-icon.png, icon-192/512, maskable-512,
               site.webmanifest, head-snippet.html
app-icons/     icon PNGs 16-1024 + multi-size recorder-pro-icon.ico
presentation/  Recorder-Pro-Brand-Board.html + slides/slide-01..05.png
Recorder-Pro-Logo-Guidelines.md
```

The app uses the mark directly in the sidebar brand and About panel (`ui/index.html`, `ui/settings.js`),
the desktop icon set in `src-tauri/icons/` and the Android launcher icons in
`src-tauri/gen/android/app/src/main/res/mipmap-*`.
