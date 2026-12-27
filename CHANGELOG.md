# Changelog

All notable changes to **JKReels** are documented in this file.

## [1.0.0]

Initial release of JKReels Desktop Studio for Windows.

### Added
- **5-step desktop workflow** built with Electron 34, electron-vite, React 19, TypeScript, and Tailwind CSS:
  1. **Links:** Batch URL download queue powered by `yt-dlp` (with H.264 preference and MP4 merging). Links added together form one grouped project. Automatic FFprobe metadata probing, frame extraction, silence detection, scene-cut detection, and scrubber thumbnails.
  2. **Hook & Order:** Multi-clip ordering, opening clip selection, include/exclude checkboxes, per-clip trim ranges, horizontal filmstrip scrubber, target length presets (`30s`–`120s`, `Auto`, or custom `15s`–`300s`), and visual frame-difference dead-air analysis (`backgroundAnalyzer.ts`).
  3. **Style & Mask:** Live 540×960 HTML5 canvas preview with 8 caption presets, 12 one-tap templates, 3 animation modes (`karaoke`, `word`, `phrase`), 8 fonts, 12 color filters with strength control, 9:16 background blur, vertical scale, horizontal mirror, top/bottom split blur masks, draggable/resizable caption-removal blur box with optional Vision AI auto-detection, and static text overlay.
  4. **Viral Script:** Visual-beat-synced script writer with story planning, retention editor pass, up to 3 automatic rule-checked rewrite passes, whole-sentence length fitting, 13 hook styles (including `Custom`), AI rewrite with optional custom instructions, and natural language adaptation across English, German, Spanish, and French.
  5. **Render:** AI33.pro voice library browser (cloned, ElevenLabs, MiniMax), in-app voice cloning (max 10 MB sample), background music library (`music.json` metadata + user uploads up to 60 MB), 3-track audio mixer, pause-aligned ASS caption timing, and 1080×1920 30fps MP4 rendering with `h264_nvenc` → `h264_qsv` → `libx264` fallback.
- **Presets & background automation:** Save settings as reusable presets and run entire projects through download, analysis, script, voice, and render in the background with cancel and resume/retry support.
- **Multi-key provider pools:** Separate Script Writing, Vision Analysis, and AI33.pro pools with per-key base URLs, live verification probes, automatic rotation, and cooldown handling. API keys are encrypted locally via Electron `safeStorage` (with a Base64 fallback if OS encryption is unavailable).
- **Local Agent Access:** Optional HTTP control page on `127.0.0.1` (default port `7788`, off by default), protected by a random key, host-header verification, CSP, JSON-only POST checks, and a configurable daily video limit (default `20`).
- **Windows installer build:** `npm run dist` produces an unsigned NSIS x64 installer via `electron-builder`.
