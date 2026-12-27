# Features & Settings Reference

Every feature, default, and range below is taken directly from the JKReels source code.

---

## Step 1: Links & Project Queue (`ProjectQueuePanel.tsx`, `downloader.ts`)

| Feature | Behavior / Default / Limit |
| :--- | :--- |
| Batch URL input | One `http://` or `https://` URL per line. Each press of **Add to Queue** creates one grouped **Project** (`Project 1`, `Project 2`, ...). Invalid lines are marked as `error` without stopping valid links. |
| Downloader | Sequential `yt-dlp` queue using `--no-playlist --write-info-json -f bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best -S vcodec:h264 --merge-output-format mp4`. |
| Automatic analysis on download | `ffprobe` metadata (`durationSec`, `width`, `height`, `fps`), up to `60` JPEG frames (`540px` wide, uses CUDA hwaccel if NVENC probe succeeded with CPU fallback), audio silence markers (`-30dB`, `≥0.5s`), scene cuts (`gt(scene,0.3)`), and `12` filmstrip thumbnails (`160px` wide). |
| Preview & trimmer (`PreviewTrimmerPanel.tsx`) | Live 540×960 canvas player with dual start/end sliders, play/pause, mute, loop selection, quick buttons (`Hook (0-3s)`, `First 30s`, `First 60s`, `Reset`), and silence/scene-cut markers. Target duration indicator highlights `15s–180s`. |
| Queue actions | Select project or individual video, delete entire project (stops active jobs and deletes folders), cancel/retry background preset runs, **Show in Folder** for rendered MP4s. |

---

## Step 2: Hook & Order (`Step2HookSelector.tsx`, `backgroundAnalyzer.ts`)

| Setting | Default | Options / Range |
| :--- | :--- | :--- |
| Opening video | First ready clip | Click **Set as Opening** on any clip (always included in edit). |
| Include in project | `true` for all clips | Checkbox per non-opening clip. |
| Per-clip active range | `0s` → full clip duration | Set via filmstrip click/scrubber + **Set Start Here** / **Set End Here** (min `0.5s` span). |
| Target final duration | `60s` | Presets: `30s`, `45s`, `60s`, `75s`, `90s`, `120s`, `0` (`Auto (All Active)`). Custom input: `15`–`300` s. |
| Dead-air detection | Visual motion diff (2 fps, `160px` grayscale) | Adaptive threshold `min(2.2, max(0.65, p60 * 0.22))`, sustained `≥2.0s` (4 samples), 3-sample smoothing. Safety guard prevents deleting >65% of a clip unless truly static (`<0.75` for `≥3s`). |
| Beat compaction | `3.2s` micro-beats | Locks first beat of opening clip and last beat of final clip; shares budget proportionally with per-clip minimum `min(target/clips, max(8, target*0.25))`. |
| Frame extraction for Vision | Up to `24` frames | `540px` wide JPEG (`-q:v 5`), spaced `1.8s–4.0s` across kept segments, sent in batches of `5`. |

---

## Step 3: Style & Mask (`StyleMaskPanel.tsx`, `src/shared/captions.ts`)

### Captions Tab
| Setting | Default (`DEFAULT_STYLE`) | Options / Range |
| :--- | :--- | :--- |
| `enabled` | `true` | On / Off |
| `template` | `hormozi` | **12 templates:** `hormozi` (Hormozi Gold), `beast` (MrBeast Green), `neonpink` (Neon Pink), `boxwhite` (Box White), `boxblack` (Box Black), `minimal` (Clean Minimal), `cinema` (Cinema Classic), `outline` (Sky Outline), `comic` (Comic Pop), `retro` (Retro Terminal), `gamer` (Gamer Cyan), `story` (Story Purple) |
| `preset` | `bold` | **8 presets:** `bold`, `box`, `neon`, `minimal`, `shadow`, `outline`, `pop`, `classic` |
| `animation` | `karaoke` | `karaoke` (3 words, active highlighted), `word` (1 word), `phrase` (5 words) |
| `font` | `Sora` | `Sora`, `Arial`, `Impact`, `Georgia`, `Courier New`, `Trebuchet MS`, `Verdana`, `Comic Sans MS` |
| `size` | `42` px | `20`–`72` px (scaled ×2 for 1080×1920 ASS output) |
| `color` | `#FFFFFF` | Hex color picker |
| `highlight` | `#22C55E` | Hex color picker |
| `bg` / `bgOpacity` | `#000000` / `0.65` | Hex color / `0`–`1` (step `0.05`) |
| `position` | `bottom` | `top` (y=`0.16`), `middle` (y=`0.50`), `bottom` (y=`0.78`), `manual` (drag on canvas, clamped `0.05–0.95`) |
| `align` | `center` | `left`, `center`, `right` |

### Mask & Blur Tab
| Setting | Default | Options / Range |
| :--- | :--- | :--- |
| `blur` (9:16 background blur) | `false` | On / Off (fills 16:9 video in 9:16 frame with darkened blurred copy) |
| `blurAmount` | `24` px | `8`–`60` px |
| `scale` (vertical scale) | `1` (100%) | `0.8`–`1.5` (step `0.02`) |
| `mirror` (horizontal flip) | `false` | On / Off (applied before captions and removal box) |
| `maskTop` / `maskBottom` | `0` / `0` | `0`–`0.45` (step `0.01`, 0%–45% of frame height) |
| `maskBlur` | `20` px | `5`–`50` px |
| `removal.on` (caption-removal box) | `false` | On / Off; default box `x:0.15, y:0.7, w:0.7, h:0.18`; drag/resize directly on canvas |
| `removal.amount` | `24` px | `6`–`50` px |
| **Auto-Detect Captions (AI)** | — | Sends current 540×960 JPEG frame to configured Vision LLM; pads detected `[ymin,xmin,ymax,xmax]` box by `0.015` |

### Filter & Text Tab
| Setting | Default | Options / Range |
| :--- | :--- | :--- |
| `filter` | `none` | **12 filters:** `none` (Original), `enhance`, `hdr`, `vivid`, `warm`, `cool`, `vintage`, `fade`, `bw` (B&W), `noir`, `sharp`, `glow` |
| `filterStrength` | `1` (100%) | `0`–`2` (step `0.05`) |
| `overlay.text` | `""` | Optional multi-line text overlay (preview displays up to 4 lines; ASS renders all non-empty lines) |
| `overlay.font` | `Sora` | Same 8 fonts as captions |
| `overlay.size` | `28` px | `16`–`48` px |
| `overlay.color` / `overlay.bg` | `#FFFFFF` / `#000000` | Hex color pickers (`bgOpacity` defaults to `0.6`, no slider in UI) |
| `overlay.x` / `overlay.y` | `0.5` / `0.15` | Normalized coordinates (no drag handle in UI) |

---

## Step 4: Viral Script (`Step4ViralScript.tsx`, `scriptGenerator.ts`)

| Setting | Default | Options / Limit |
| :--- | :--- | :--- |
| Hook style | `suspense` | **13 styles:** `suspense`, `mystery`, `shocking`, `curiosity_warning`, `insider_secret`, `challenge_stakes`, `emotional`, `before_after`, `price_shock`, `funny`, `confession`, `question`, `custom` |
| Custom hook style box | `""` | Required when `custom` is selected; max `400` chars |
| Language | `en` | `en` (English, `3.3` wps), `de` (German, `2.45` wps), `es` (Spanish, `2.85` wps), `fr` (French, `2.70` wps) |
| Rewrite instruction | `""` | Optional; max `400` chars |
| Adapt language | First language other than current | Converts active script naturally into target language |
| Version selector | Latest generated | Keeps all generated/enhanced/adapted versions per project |
| Scene timestamps toggle | Off (`false`) | Switches between editable plain-text narration and read-only timestamped line cards |
| Warnings panel | Shown when non-empty | Displays Vision warnings + any remaining `checkScript()` notes |

See [SCRIPT_ENGINE.md](./SCRIPT_ENGINE.md) for planning, rewriting, and quality-check rules.

---

## Step 5: Voiceover, Music & Render (`Step5Render.tsx`, `voiceEngine.ts`, `renderEngine.ts`)

### Voiceover (AI33.pro)
- **Voice library:** Fetches up to `10` pages (`100`/page) each for `clone`, `elevenlabs`, and `minimax`. Searchable and filterable by provider and gender; displays up to `100` rows at a time.
- **Right-side Cloned Voices panel (`ClonedVoicesPanel.tsx`):** Loads only `clone` voices; search bar appears when >8 voices; plays previews.
- **Clone Voice:** Max `60`-character name, audio sample max `10 MB` (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`).
- **Generate Voice:** Max `8,000` characters. Polls `/v1/task/<id>` every `3s` up to `10 minutes`. Never auto-retries `POST /v3/text-to-speech` to prevent double billing. Downloads audio only over `https://` without sending the API key header. Rejects responses ≤ `1,000` bytes or JSON/HTML bodies.
- Warns if the script text changed after voice generation.

### Background Music (`MusicLibraryPanel.tsx`, `musicLibrary.ts`)
- Built-in catalog defined in `assets/music/music.json` (`22` tracks across `Captivating`, `Suspense`, `Sad`, `Mysterious`); only entries whose `.mp3` files exist on disk appear in the list.
- **Upload own track:** Copies audio file (max `60 MB`) into `%APPDATA%\jkreels-desktop\music\` under `My Tracks`. Supports delete with inline confirmation.
- **One-off picker** in Step 5 (**Choose Music**).

### Audio Mix Defaults & Ranges
| Track | Default | Range | Notes |
| :--- | :--- | :--- | :--- |
| Voiceover | `100%` (`1.0`) | `0%`–`150%` | Played at `1.07x` (up to `1.07 × 1.08` if voice outlasts footage) |
| Background music | `30%` (`0.3`) | `0%`–`100%` | Looped with `-stream_loop -1` and `1s` fade-out at end |
| Original clip audio | `20%` (`0.2`) | `0%`–`100%` | `0%` mutes source audio |

Audio mix is resampled to `48 kHz` stereo with `amix` (`normalize=0`) + `alimiter=limit=0.95:attack=5:release=50`.

### Final Render Output
- Resolution & format: **`1080×1920`**, **`30 fps`**, `yuv420p`, `aac` `192k` `48kHz` stereo, `-movflags +faststart`.
- Duration guard: **`15s`–`180s`**. If a voiceover is longer than available footage, voice speeds up to at most `1.07 × 1.08` and the last frame holds (`tpad=stop_mode=clone`).
- Encoder fallback order:
  1. `h264_nvenc` (`-preset p4 -rc vbr -cq 23 -b:v 0`)
  2. `h264_qsv` (`-preset medium -global_quality 23`)
  3. `libx264` (`-preset veryfast -crf 20`)
- Writes to `<output>.part.mp4` and renames on success; never overwrites earlier exports (`_2`, `_3`, ...).
- Caption timing: measures voice mean dB (`volumedetect`), runs `silencedetect` (`clamp(meanDb - 9, -38, -26)` dB, `d=0.15s`), aligns words to speech pauses (`splitWordsAtPauses` in `captionTiming.ts`), renders with `ass=captions.ass:fontsdir=fonts`.

---

## Presets & Settings

- **Save as Preset** (in Step 5 after a render): Name `1–60` characters (case-insensitive duplicate replaces existing preset). Saves `style`, `targetDurationSec`, `hookType`, `language`, `voiceId`, `voiceName`, `bgmPath`, and all 3 audio volumes.
- **Load Settings / Apply & Run in Background** (in Step 2): Loads preset into the current project or runs Download → Analysis → Script → Voice → Render in the background with Retry/Cancel.
- **Settings Modal (`SettingsModal.tsx`):**
  - 3 independent pools: **Script Writing Keys**, **Vision Analysis Keys**, **AI33.pro Voiceover** (default base URL `https://api.ai33.pro`).
  - Quick-fill base URLs: OpenAI, Groq, Gemini, NVIDIA, OpenRouter (plus auto-suggestion by key prefix: `nvapi-`, `gsk_`, `sk-or-`, `AIza`, `sk-`).
  - Live per-key **Test Key** and **Test All** (LLM: `GET /models` + probe request, with 64×64 JPEG image probe for Vision; AI33: `GET /v1/credits` + `GET /v1/voices`).
  - Native **Gemini** protocol automatically selected for `generativelanguage.googleapis.com` (excluding `/openai` paths); OpenAI-compatible protocol for everything else.
  - Runtime key rotation skips `invalid` keys, retries `408`/`429`/`500`/`502`/`503`/`504`, honors `Retry-After` headers, and puts failing keys on cooldown (`60s` default, up to `15 min` when `Retry-After` specifies it).
  - Workspace & Exports folder pickers and open buttons.

---

## Agent Access (`AgentAccessButton.tsx`)

See [AGENT_API.md](./AGENT_API.md) for full endpoint and security documentation.
