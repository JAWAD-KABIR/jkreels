# JKReels: Local AI Studio for 9:16 Story Videos

A local-first Windows desktop studio that turns silent craft videos (grooming, car detailing, woodcarving, leather, caps, tattoo, restoration, and more) into narrated 1080×1920 MP4 story videos.

[![CI](https://github.com/JAWAD-KABIR/jkreels/actions/workflows/ci.yml/badge.svg)](https://github.com/JAWAD-KABIR/jkreels/actions/workflows/ci.yml)
![Platform: Windows](https://img.shields.io/badge/Platform-Windows%2010%2F11-0f172a?logo=windows&logoColor=white)
![Electron: 34](https://img.shields.io/badge/Electron-34-47848f?logo=electron&logoColor=white)
![React: 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![TypeScript: 5](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)

![JKReels Desktop Studio — Step 1 Links & Queue](./docs/screenshots/01-links.png)

*Additional populated screenshots (`02`–`03`, `05`–`07`) require sample footage, scripts, and cloned voices; see [`docs/screenshots/README.md`](./docs/screenshots/README.md).*

---

## What It Does

JKReels organizes short-form video creation into a 5-step local desktop workflow built with Electron, electron-vite, React 19, TypeScript, and Tailwind CSS. Your media files stay on your PC, while optional external APIs handle AI vision analysis, script writing, and voice synthesis.

### Key Features
- **Grouped project queue:** Paste one or more URLs and download them via `yt-dlp` (H.264 preferred, MP4 merged). Links added together form one project.
- **Visual dead-air trimming:** Scans clips at 2 fps with FFmpeg frame-difference analysis (`tblend` + `signalstats`) to cut static pauses and compact footage into `3.2s` micro-beats matching your target length (`30s`–`120s`, `Auto`, or custom `15s`–`300s`).
- **Live 9:16 style & mask studio:** 540×960 HTML5 canvas preview with 12 templates, 8 caption presets, 3 animations (`karaoke`, `word`, `phrase`), 8 fonts, 12 color filters, background blur, vertical scale, horizontal mirror, top/bottom split blur masks, a draggable caption-removal blur box with AI auto-detect, and static text overlay.
- **AI script engine:** Plans a story, drafts present-tense narration synced to visual beats, runs an editor pass plus up to 3 rule-checked rewrites, and trims whole sentences so narration ends before the footage does. Supports 13 hook styles (including `Custom`), AI rewrite with custom instructions, and 4 languages (`en`, `de`, `es`, `fr`).
- **AI33 voiceover & FFmpeg export:** Browse cloned, ElevenLabs, and MiniMax voices, clone custom voices (max 10 MB sample), mix voiceover (`1.07x`), background music (`22` track entries via `music.json` + custom uploads up to 60 MB), and original audio, sync captions to voice pauses, and export `1080×1920` `30 fps` MP4 with `h264_nvenc` → `h264_qsv` → `libx264` fallback.
- **Reusable presets & background runs:** Save full settings as presets and run Download → Analysis → Script → Voice → Render in the background with cancel and retry support.
- **Local Agent Access:** Optional HTTP control page on `127.0.0.1` (default port `7788`, off by default), protected by a random key and configurable daily video limit (default `20`).

---

## How It Works

```mermaid
flowchart LR
  Links["1. Links (URLs)"] --> Download["Download (yt-dlp + FFprobe)"]
  Download --> Analysis["2. Motion Analysis & Vision Beats"]
  Analysis --> Script["4. Story Script Engine"]
  Script --> Voice["5. AI33 Voiceover"]
  Voice --> Render["FFmpeg 1080x1920 Render"]
```

*(Step 3 — Style & Mask — runs alongside or right after analysis to configure captions, blur masks, filters, and overlays before rendering.)*

---

## The 5-Step Workflow

1. **Links:** Paste TikTok, YouTube, or Instagram URLs (one per line). Press **Add to Queue** to group them into a project. JKReels downloads each video, probes metadata, extracts frames and thumbnails, and marks audio silences and scene cuts.
2. **Hook & Order:** Pick the opening clip, check which clips to include, adjust per-clip start/end ranges on the filmstrip scrubber, choose a target duration (`30s`–`120s`, `Auto`, or custom `15s`–`300s`), and start background analysis — or load/run a saved preset in the background.
3. **Style & Mask:** Design captions (12 templates, 8 presets, 3 animations, 8 fonts, colors, drag position), enable 9:16 background blur or horizontal mirror, add top/bottom split blur masks, place or AI-detect a caption-removal blur box, apply one of 12 color filters, and add an optional static text overlay.
4. **Viral Script:** Pick one of 13 hook styles (or write a `Custom` style) and a language (`English`, `German`, `Spanish`, `French`). Generate a story script, inspect warnings or scene timestamps, edit text directly, rewrite with an optional instruction, or adapt the script into another language.

   ![JKReels — Step 4 Viral Script](./docs/screenshots/04-viral-script.png)

5. **Render:** Select or clone an AI33 voice and generate narration (max `8,000` characters). Choose background music from the right panel or file picker, balance Voiceover (`0–150%`, played at `1.07x`), Music (`0–100%`), and Original audio (`0–100%`), render your `1080×1920` MP4, and optionally **Save as Preset**.

### Local Agent Access

![JKReels — Local Agent Access Popover](./docs/screenshots/08-agent-access.png)

---

## Requirements

- **Windows 10 or 11 (x64)**
- **Node.js 20+** and **npm** (for running from source or building the installer)
- **External binaries** (not included in this repository — place in `bin/` or on system `PATH`):
  - `ffmpeg.exe` and `ffprobe.exe` — [ffmpeg.org/download.html](https://ffmpeg.org/download.html)
  - `yt-dlp.exe` — [github.com/yt-dlp/yt-dlp/releases](https://github.com/yt-dlp/yt-dlp/releases)
- **API keys** (bring your own):
  - At least one OpenAI-compatible or Gemini API key for **Script Writing**
  - At least one image-capable OpenAI-compatible or Gemini API key for **Vision Analysis**
  - An **AI33.pro** API key for voice synthesis and voice cloning
- **Optional:** NVIDIA GPU (NVENC) or Intel iGPU (QSV) for faster hardware encoding. CPU `libx264` is used automatically as fallback.

---

## Installation from Source

1. **Clone the repository and install dependencies:**
   ```bash
   git clone https://github.com/JAWAD-KABIR/jkreels.git
   cd jkreels
   npm ci
   ```
   *(If npm blocks install scripts, allow Electron's postinstall script so `node_modules\electron\dist\electron.exe` is downloaded before running `npm run dev` or `launch.bat`.)*

2. **Add `ffmpeg.exe`, `ffprobe.exe`, and `yt-dlp.exe`:**
   Download the official Windows builds from the links above and place all three executables inside:
   ```text
   bin\
   ├── ffmpeg.exe
   ├── ffprobe.exe
   └── yt-dlp.exe
   ```
   This folder is git-ignored. You can also place them anywhere on your Windows `PATH`.

3. **Optional — Add background music tracks:**
   Pixabay MP3 files are not redistributed in this repository. Open [`assets/music/music.json`](./assets/music/music.json), download any tracks you want from their listed `source` URLs, and save them into `assets/music/` using the matching `file` name. You can also upload any audio file (max `60 MB`) directly in the app's **Background Music** panel.

4. **Typecheck, build, and launch:**
   ```bash
   npm run typecheck
   npm run build
   ```
   Run the app in development mode with `npm run dev`, or launch the built app via `launch.bat`.

5. **Add your API keys:**
   Click **Settings** in the top-right corner, paste your keys and base URLs (quick-fill buttons exist for OpenAI, Groq, Gemini, NVIDIA, and OpenRouter; AI33 defaults to `https://api.ai33.pro`), click **Test Key** to verify live and load models, then click **Save**.

6. **Build the Windows installer:**
   ```bash
   npm run dist
   ```
   The NSIS installer is written to `release\JKReels-Setup-1.0.0.exe`. (Remember: `bin\`, `assets\fonts\`, and any MP3s in `assets\music\` are bundled as `extraResources` if present during packaging.)

---

## Tech Stack

- **Desktop shell:** Electron `34.5.8`, `electron-vite` `6.0.0`, `electron-builder` `26.0.12`
- **Frontend:** React `19.3.1`, TypeScript `5.9.3`, Tailwind CSS `3.4.19`, `lucide-react`
- **Typography:** Sora variable font (`assets/fonts/variable/Sora-Variable.ttf` and `@fontsource/sora`)
- **Media pipeline:** `yt-dlp`, `ffmpeg`, `ffprobe` (invoked locally via `child_process.spawn`)

---

## Folder Structure

```text
assets/
  fonts/variable/Sora-Variable.ttf   # Bundled Sora font (OFL-1.1)
  music/music.json                   # Metadata & Pixabay source links (no MP3s in repo)
docs/
  AGENT_API.md                       # Local 127.0.0.1 HTTP API & security model
  ARCHITECTURE.md                    # Processes, media:// protocol, limiters, IPC channels
  CODE_REFERENCE.md                  # Every file and exported symbol in src/
  FEATURES.md                        # Every setting, default, and range from code
  SCRIPT_ENGINE.md                   # Story planning, rule checker, rewrite & length fit
  screenshots/README.md              # Checklist for app screenshots
src/
  main/                              # Electron main process & IPC handlers
    services/                        # Downloader, analyzer, script, voice, render, agent, settings
  preload/                           # contextBridge API (window.jkreels)
  renderer/                          # React 19 UI, canvas preview & 5-step components
  shared/                            # Types, captions/filters/templates, grouping, render recipe
launch.bat                           # Launches built app from node_modules/electron
CHANGELOG.md                         # Release notes (1.0.0)
THIRD_PARTY.md                       # Third-party licenses & notices
LICENSE                              # All rights reserved
```

---

## Privacy & External Services

JKReels has no developer backend, telemetry, or tracking. Settings, API keys, presets, agent settings, and uploaded music are stored locally in `%APPDATA%\jkreels-desktop\`. Downloaded videos, extracted frames, voices, and exports are stored locally under `Videos\JKReels\` (configurable in Settings).

- **API key storage:** Keys are encrypted with Electron `safeStorage` (Windows DPAPI) when OS encryption is available (`encryptionMode: "safeStorage"`). If OS encryption is unavailable on a system, `settingsStore.ts` falls back to Base64 encoding (`encryptionMode: "b64"`).
- **Exact data sent to external services (only when you trigger the corresponding action):**
  - **Source video platforms (via `yt-dlp`):** The video URLs you paste.
  - **Vision LLM provider (your configured key & base URL):** Up to 24 extracted `540px` JPEG frames (batches of 5) + source clip title during Step 2 analysis; a single `540×960` JPEG frame when you click **Auto-Detect Captions (AI)**.
  - **Script LLM provider (your configured key & base URL):** Visual beat descriptions, clip titles/descriptions, recent script openings/endings, your custom style or rewrite instruction, and draft script text.
  - **AI33.pro (or your configured AI33 URL):** Your API key (for listing/credits), your script text and selected voice ID (for TTS), and any audio sample file you choose for voice cloning (max 10 MB). Voice preview audio URLs are loaded directly by your app when you click Preview.
  - **Local Agent Access:** Off by default. Listens only on `127.0.0.1` when enabled.

---

## Troubleshooting

- **"Missing Local Binaries" banner:** Make sure `ffmpeg.exe`, `ffprobe.exe`, and `yt-dlp.exe` are inside `bin\` (or on system `PATH`), then click **Rescan Binaries**.
- **Downloads fail on a site:** Click the refresh icon next to `yt-dlp` in the bottom status bar to run `yt-dlp -U`.
- **Windows SmartScreen warning (`"Windows protected your PC"`):** Installer builds from `npm run dist` are **not code-signed** (`signAndEditExecutable: false`). Click **More info → Run anyway** if you trust the build you created. If **Smart App Control** is turned **On**, Windows blocks unsigned executables completely; only a code-signing certificate resolves that.
- **Vision or Script key test fails:** Confirm the base URL matches the provider (for Gemini native, use `https://generativelanguage.googleapis.com/v1beta`; for OpenAI-compatible endpoints, include `/v1`). Vision models must accept image input — text-only models are rejected by the 64×64 image probe.
- **Hardware encoder falls back to CPU (`libx264`):** Check that your GPU drivers are installed and that your `ffmpeg.exe` build includes `h264_nvenc` or `h264_qsv`.

---

## Known Limits

- **Windows only** for the installer script (`npm run dist` targets NSIS x64) and binary naming (`*.exe`).
- **Unsigned installer:** SmartScreen/Smart App Control warnings apply until code-signed.
- **Render duration range:** Final output must be between `15s` and `180s`.
- **English-only script rule checks:** Word count, banned phrases, and `{slot}` checks run in all 4 languages, while hook, doubter/follow-bet, look-line, and comment-ask checks in `checkScript()` currently run only for English (`en`).
- **External binaries and MP3 tracks are not bundled** in this repository.
- **Static overlay UI:** `StyleMaskPanel` currently exposes text, font, size, text color, and background color (not an opacity slider or drag handle for the static overlay).
- **npm audit:** Transitive dev dependencies from `electron-builder` report vulnerabilities under `npm audit` on the locked dependency tree; updating them should be tested carefully before packaging.

---

## Documentation

- [Features & Settings Reference](./docs/FEATURES.md)
- [Architecture & IPC Reference](./docs/ARCHITECTURE.md)
- [Code Reference (all 56 files in `src/`)](./docs/CODE_REFERENCE.md)
- [Script Engine](./docs/SCRIPT_ENGINE.md)
- [Local Agent API](./docs/AGENT_API.md)
- [Changelog](./CHANGELOG.md)
- [Third-Party Notices & Licenses](./THIRD_PARTY.md)

---

## Responsible Use

- Only download, edit, clone voices for, or republish content that **you own or have explicit permission to use**.
- Follow the Terms of Service and community rules of every platform you download from or post to.
- Clearly **label AI-generated narration or modified media** where required by platform policies or local laws.

---

## License & Credits

Copyright © 2026 `JAWAD-KABIR`. **All rights reserved.** See [LICENSE](./LICENSE).

This repository is made **public for viewing only** — no permission is granted to copy, modify, redistribute, or sell the original JKReels code, assets, or documentation without written permission.

Third-party tools, npm packages, the Sora font, and Pixabay music references retain their own licenses; see [THIRD_PARTY.md](./THIRD_PARTY.md).
