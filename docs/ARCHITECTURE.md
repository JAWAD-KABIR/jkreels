# Architecture

JKReels is an **Electron 34** desktop application built with **electron-vite**, **React 19**, **TypeScript**, and **Tailwind CSS**.

---

## Process Boundaries

| Process | Entry | Responsibility |
| :--- | :--- | :--- |
| **Main** | `src/main/index.ts` | Single-instance lock, `media://` streaming protocol, IPC registration, native dialogs, `safeStorage` encryption, child process execution (`yt-dlp`, `ffmpeg`, `ffprobe`), LLM & AI33 HTTP calls, local Agent HTTP server. |
| **Preload** | `src/preload/index.ts` | Exposes typed `window.jkreels` bridge via `contextBridge.exposeInMainWorld`. Renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: false`. |
| **Renderer** | `src/renderer/src/App.tsx` | 3-column studio UI, live 540×960 HTML5 canvas preview (`canvas-draw.ts`), optimistic batched edits (250 ms debounce), step workspaces (Steps 1–5), Settings modal, right-side Voices & Music panels. |
| **Shared** | `src/shared/*` | Pure TypeScript types, caption styles/filters/templates, render recipe helpers, and project grouping logic shared by main, preload, and renderer. |

---

## Data Flow

```mermaid
flowchart LR
  UI["Renderer (React 19)"] <-->|window.jkreels IPC| Preload["Preload Bridge"]
  Preload <--> Main["Main Process (Node / Electron)"]
  Main --> YTDLP["yt-dlp.exe"]
  Main --> FFMPEG["ffmpeg.exe / ffprobe.exe"]
  Main --> LLM["Script & Vision LLM APIs"]
  Main --> AI33["AI33.pro Voice API"]
  Main --> Disk["userData & Videos/JKReels"]
  UI -->|media://video?path=...| Main
  Agent["Browser / Agent on 127.0.0.1"] <-->|HTTP + key| Main
```

### Custom `media://` Protocol
Registered before `app.whenReady()` with `standard`, `secure`, `supportFetchAPI`, `corsEnabled`, and `stream` privileges.
- Accepts `media://video?path=<encodedPath>` (with fallback pathname handling).
- Streams local MP4, MP3, WAV, JPG, and PNG files using `fileToWebStream()` (`src/main/services/mediaStream.ts`) in 256 KB chunks.
- Supports HTTP `Range` (`206 Partial Content` and `416 Range Not Satisfiable`) so video scrubbing works cleanly without closing-controller errors.

---

## Concurrency & Background Jobs

| Limiter | Max Concurrent | Where | Purpose |
| :--- | :--- | :--- | :--- |
| `analysisSlot` | `1` | `src/main/pipelineJobs.ts` | Motion scans are CPU/disk-heavy; projects take turns. |
| `scriptSlot` | `1` | `src/main/pipelineJobs.ts` | Avoids hitting per-minute LLM rate limits. |
| `slots.voice` | `2` | `src/main/voiceRenderIpc.ts` | Allows up to 2 AI33 voice tasks concurrently. |
| `slots.render` | `1` | `src/main/voiceRenderIpc.ts` | Shares one GPU / CPU encoder cleanly. |
| Download queue | `1` | `src/main/services/downloader.ts` | Sequential `yt-dlp` queue per app session. |

`AutoRunner` (`src/main/services/autoRunner.ts`) orchestrates full preset runs in the background with weighted progress:
- `download`: `0%–10%` (polls download readiness every `1000 ms`)
- `analysis`: `10%–45%`
- `script`: `45%–55%`
- `voice`: `55%–70%`
- `render`: `70%–100%`

Each completed stage is recorded in `completedStages`, so **Retry** resumes at the first incomplete stage rather than re-running finished work. `cancel` aborts the active `AbortController` and kills active FFmpeg processes; deleting a project stops its run and removes its workspace directory.

---

## On-Disk Storage

### App Data (`app.getPath('userData')`, typically `%APPDATA%\jkreels-desktop`)
| File / Folder | Purpose |
| :--- | :--- |
| `jkreels-settings.v3.json` | Workspace/exports folders and provider key pools (`encryptedApiKey` + `encryptionMode`: `safeStorage` or `b64`). |
| `jkreels-settings.v3.backup.json` | One-time backup created before migrating legacy settings format. |
| `presets.json` | Saved presets (quarantined to `.broken-<timestamp>` if JSON is corrupt). |
| `agent.json` | Agent Access enabled state, port, random key, daily limit, and today's count. |
| `music/mine.json` + uploaded audio | User-uploaded background music tracks (max 60 MB each). |

### Workspace & Exports (defaults under `Videos\JKReels\`, configurable in Settings)
| Path | Contents |
| :--- | :--- |
| `workspace/projects.json` | All project records (flushed on quit, debounced 250 ms). |
| `workspace/<projectId>/project.json` | Per-video backup record. |
| `workspace/<projectId>/source.mp4` | Downloaded H.264 MP4 video + `source.info.json`. |
| `workspace/<projectId>/frames/` | Up to 60 extracted 540px JPEG frames. |
| `workspace/<projectId>/thumbs/` | 12 filmstrip thumbnails (160px wide) for Step 2 scrubber. |
| `workspace/<projectId>/motion_scan/` | Temporary FFmpeg `signalstats` output (deleted after scan). |
| `workspace/<projectId>/kept_frames/` | Up to 24 extracted 540px frames from kept segments sent to Vision AI. |
| `workspace/<projectId>/voice.mp3` | Generated AI33 narration audio. |
| `workspace/<projectId>/render/` | `captions.ass`, copied `fonts/`, and `graph.txt` used by FFmpeg. |
| `exports/<title>_9x16.mp4` | Final rendered videos (`_2`, `_3`, ... appended to avoid overwriting). |

---

## Project Grouping

Every press of **Add to Queue** creates one **Project** (`src/shared/projectGroups.ts`). All videos added together share `groupId` (the lead video's ID) and `groupNumber`. The lead video holds the shared `style`, `manifest`, `scripts`, `voice*`, `bgmPath`, volumes, `openingVideoId`, and `lastRenderPath`. Older ungrouped records are assigned groups by `assignMissingGroups()` on startup.

---

## IPC Channels

### Invoke (`ipcRenderer.invoke` → `ipcMain.handle`)

| Channel | Handler File | Purpose |
| :--- | :--- | :--- |
| `binaries:getStatus` | `src/main/index.ts` | Scan `./bin` and `PATH` for `yt-dlp`, `ffmpeg`, `ffprobe`. |
| `binaries:updateYtDlp` | `src/main/index.ts` | Execute `yt-dlp -U` and rescan. |
| `settings:get` | `src/main/index.ts` | Load hydrated `StudioSettings` (keys decrypted in memory). |
| `settings:save` | `src/main/index.ts` | Persist encrypted settings atomically and broadcast `settings:updated`. |
| `settings:testProviderKey` | `src/main/index.ts` | Live-probe a Script, Vision, or AI33 key and fetch models/voices. |
| `settings:openFolder` | `src/main/index.ts` | Open `workspace` or `exports` folder in Explorer. |
| `settings:selectFolder` | `src/main/index.ts` | Native folder picker for `workspace` or `exports`. |
| `project:addUrls` | `src/main/index.ts` | Add a batch of URLs as a new project group and start downloading. |
| `project:getProjects` | `src/main/index.ts` | List all projects (newest first). |
| `project:getProject` | `src/main/index.ts` | Fetch one project by ID. |
| `project:updateProject` | `src/main/index.ts` | Update project in place (no echo event back to renderer). |
| `project:deleteProject` | `src/main/index.ts` | Stop active jobs/runs and delete project folder from disk. |
| `pipeline:startBackgroundAnalysis` | `src/main/index.ts` | Run motion scan, compaction, frame extraction, and Vision AI. |
| `script:generateViralScript` | `src/main/index.ts` | Plan, draft, edit, check, rewrite, and save a new script. |
| `script:enhanceViralScript` | `src/main/index.ts` | Rewrite active script (optional instruction) and save new version. |
| `script:adaptScriptLanguage` | `src/main/index.ts` | Adapt active script into target language and save new version. |
| `voice:list` | `src/main/voiceRenderIpc.ts` | Fetch `clone`, `elevenlabs`, and `minimax` voices from AI33. |
| `voice:listCloned` | `src/main/voiceRenderIpc.ts` | Fetch only cloned voices from AI33. |
| `voice:generate` | `src/main/voiceRenderIpc.ts` | Submit TTS task, poll to completion, save `voice.mp3`, measure duration. |
| `voice:cancel` | `src/main/voiceRenderIpc.ts` | Abort active voice job for a project. |
| `voice:clone` | `src/main/voiceRenderIpc.ts` | Pick audio sample (≤10 MB) and clone voice on AI33. |
| `music:list` | `src/main/voiceRenderIpc.ts` | List built-in tracks (from `music.json` if MP3 exists) + user tracks. |
| `music:add` | `src/main/voiceRenderIpc.ts` | Pick and copy an audio file (≤60 MB) into `userData/music/`. |
| `music:remove` | `src/main/voiceRenderIpc.ts` | Delete a user-uploaded track (`mine:` prefix only). |
| `render:pickMusic` | `src/main/voiceRenderIpc.ts` | One-off native file picker for background music. |
| `render:start` | `src/main/voiceRenderIpc.ts` | Align captions, build ASS/filtergraph, render 1080×1920 MP4. |
| `render:cancel` | `src/main/voiceRenderIpc.ts` | Abort active render and kill FFmpeg. |
| `render:showInFolder` | `src/main/voiceRenderIpc.ts` | Reveal output file in Explorer. |
| `presets:list` | `src/main/autoIpc.ts` | List saved presets sorted by name. |
| `presets:save` | `src/main/autoIpc.ts` | Create or replace a preset (case-insensitive name match). |
| `presets:remove` | `src/main/autoIpc.ts` | Delete a preset by ID. |
| `auto:start` | `src/main/autoIpc.ts` | Start an `AutoRunner` preset run on a project. |
| `auto:retry` | `src/main/autoIpc.ts` | Resume a failed or cancelled run from its last incomplete stage. |
| `auto:cancel` | `src/main/autoIpc.ts` | Cancel a running preset job. |
| `auto:list` | `src/main/autoIpc.ts` | List all tracked `AutoProgress` entries. |
| `agent:state` | `src/main/autoIpc.ts` | Get Agent server status, port, daily limit, usage, and link. |
| `agent:setEnabled` | `src/main/autoIpc.ts` | Start or stop the `127.0.0.1` HTTP server and persist setting. |
| `agent:newKey` | `src/main/autoIpc.ts` | Rotate the random access key. |
| `agent:setDailyLimit` | `src/main/autoIpc.ts` | Set daily video limit (`1–500`). |
| `agent:copyLink` | `src/main/autoIpc.ts` | Copy the full agent URL (with key) to clipboard. |
| `system:getGpuInfo` | `src/main/index.ts` | Probe `h264_nvenc` → `h264_qsv` → `libx264`. |
| `system:openExternal` | `src/main/index.ts` | Open URL in default system browser. |
| `ai:detectCaptionArea` | `src/main/index.ts` | Run Vision LLM detection on a 540×960 JPEG frame. |

### Events (Main → Renderer)

| Channel | Payload | Emitter |
| :--- | :--- | :--- |
| `downloader:progress` | `DownloadProgressPayload` | `downloader.ts` |
| `project:updated` | `ProjectItem` | `downloader.ts`, `autoIpc.ts` |
| `pipeline:progress` | `BackgroundAnalysisProgress` | `pipelineJobs.ts` |
| `voice:progress` | `JobProgress` | `voiceRenderIpc.ts` |
| `render:progress` | `JobProgress` | `voiceRenderIpc.ts` |
| `auto:progress` | `AutoProgress` | `autoIpc.ts` |
| `settings:updated` | `StudioSettings` | `settingsStore.ts` |
| `binaries:statusChanged` | `BinaryStatus` | Subscribed in preload (no main emitter currently wired) |
