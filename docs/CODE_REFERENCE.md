# Code Reference

Every file in `src/` (56 files total) is listed below with its purpose, exported functions/classes/constants, inputs, outputs, and key errors. Shared type definitions live in `src/shared/types.ts` and `src/shared/captions.ts`.

---

## Main Process (`src/main/`)

### `src/main/index.ts`
App entry point. Enforces a single instance lock, registers the `media://` streaming protocol, creates the 1560×960 `BrowserWindow` (min 1280×800), registers core IPC handlers, starts background binary/GPU probes, and flushes projects on exit. No named exports.

### `src/main/autoIpc.ts`
Connects `PresetStore`, `AutoRunner`, and `AgentServer` to Electron IPC.
- **`stopProject(id: string): void`** — Stops background preset runs (`runner.forget`) and cancels active voice/render jobs (`cancelProjectJobs`) for a deleted project.
- **`registerAutoIpc(): void`** — Loads `presets.json` and `agent.json` from `userData`, resumes the Agent server if enabled, registers `agent:*`, `presets:*`, and `auto:*` IPC handlers, and closes the Agent server on `before-quit`.

### `src/main/pipelineJobs.ts`
Serializes heavy analysis (`analysisSlot = 1`) and script generation (`scriptSlot = 1`) across projects.
- **`sendToWindow(channel: string, payload: unknown): void`** — Broadcasts an IPC event to every non-destroyed `BrowserWindow`.
- **`analyzeProject(p: { projectId, clips, targetDurationSec }, onProgress?): Promise<AnalysisManifest>`** — Runs `runBackgroundAnalysisPipeline` with FFmpeg, emits `pipeline:progress`, and persists `manifest` and `targetDurationSec` on the project. Throws if FFmpeg is missing or pipeline fails.
- **`writeProjectScript(p: { manifest, hookType, language, customStyle? }): Promise<GeneratedViralScript>`** — Computes `measuredVoiceSpeed()` from prior voice files (`≥10s`, `≥20` words, multiplied by `1.07`), collects recent scripts and source notes, calls `generateVisualSyncedViralScript`, and appends the saved script to the project.

### `src/main/voiceRenderIpc.ts`
Manages AI33 voice generation (`slots.voice = 2`), music library IPC, and video rendering (`slots.render = 1`).
- **`exportPath(dir: string, title: string): string`** — Sanitizes `title` (max 60 chars) into `<title>_9x16.mp4`, appending `_2`, `_3`, … so earlier exports are never overwritten.
- **`cancelProjectJobs(projectId: string): void`** — Aborts active voice and render `AbortController`s for `projectId`.
- **`generateVoice(p: VoiceParams, opts?: JobOptions): Promise<{ path, durationSec }>`** — Calls `synthesize()` into `<workspace>/<projectId>/voice.mp3`, measures duration with `ffprobe`, and updates project metadata. Throws if project or AI33 key is missing or a voice job is already running for that project.
- **`renderProject(p: { projectId }, opts?: JobOptions): Promise<{ outputPath, durationSec, encoder }>`** — Reads latest project state inside the render slot and invokes `renderVideo()`, saving `lastRenderPath`. Throws if project or analysis `manifest` is missing or a render is already running for that project.
- **`registerVoiceRenderIpc(): void`** — Registers `voice:*`, `music:*`, and `render:*` IPC handlers and aborts all active jobs on `before-quit`.

---

## Main Services (`src/main/services/`)

### `src/main/services/agentPage.ts`
- **`AGENT_PAGE: string`** — Self-contained dark-mode HTML/CSS/JS control page served by `AgentServer` at `GET /`.

### `src/main/services/agentServer.ts`
Loopback-only HTTP server (`127.0.0.1`) for browser agents.
- **`defaultAgentSettings(): AgentSettings`** — Returns `{ enabled: false, port: 7788, key: <18-byte base64url>, dailyLimit: 20, day: <UTC YYYY-MM-DD>, usedToday: 0 }`.
- **`loadAgentSettings(file: string): AgentSettings`** — Reads and validates `agent.json`; returns fresh defaults on any parse or read error.
- **`saveAgentSettings(file: string, s: AgentSettings): void`** — Writes atomically via `<file>.tmp` + rename.
- **`buildCaption(lead: ProjectItem): string`** — Takes the first sentence of the voice/active script (truncated to ≤150 chars on a word boundary) and appends niche hashtags.
- **`class AgentServer`** — Constructor `(deps: AgentDeps, settingsFile: string)`.
  - `state` getter, `link()`, `setEnabled(on)` (starts/stops server; throws on `EADDRINUSE`), `newKey()`, `setDailyLimit(n)` (throws unless integer `1–500`), `resume()`, `close()`, `jobs()`, `handle(req, res)` (enforces host header, `timingSafeEqual` key check, JSON-only POST ≤64 KB, routes `/`, `/api/status`, `/api/jobs`, `/api/jobs/:id/cancel`, `/api/stop-all`, `/video/:id` with byte ranges).

### `src/main/services/apiVerifier.ts`
Live API key verification without leaking secrets.
- **`testProviderKey(req: KeyTestRequest): Promise<KeyTestResult>`** — Validates non-empty key and `http(s)` base URL. For `script`/`vision`, detects Gemini native vs OpenAI-compatible protocol, fetches `GET /models`, and probes the specified model (or up to 4 candidates, newest plain Flash first) — including a 64×64 JPEG image probe for `vision`. For `ai33`, checks `GET /v1/credits` and `GET /v1/voices` using `xi-api-key` then `Bearer`. Returns structured `ok`, `httpStatus`, `latencyMs`, `models`, `recommendedModel`, `metaInfo`, `errorTitle`, `errorDetail` (keys redacted). Timeouts: `25s` (LLM), `35s` (AI33).

### `src/main/services/autoRunner.ts`
Background orchestrator for preset runs (`download` → `analysis` → `script` → `voice` → `render`).
- **`class AutoRunner`** — Constructor `(deps: AutoDeps)`.
  - `start(leadId, preset)` — Validates not already running, project exists, voice exists (or preset has one), and BGM file exists; updates project settings and starts async execution. Throws descriptive validation errors.
  - `retry(leadId)` — Resumes a `error`/`cancelled` run from its first incomplete stage. Throws if missing, running, not retryable, or missing required voice/BGM.
  - `cancel(leadId)` — Aborts active controller and emits `cancelled`.
  - `isRunning(leadId): boolean`
  - `list(): AutoProgress[]`
  - `forget(leadId)` — Cancels and removes tracking record when deleting a project.

### `src/main/services/backgroundAnalyzer.ts`
Visual motion dead-air scanner, beat compactor, frame extractor, and Vision batch describer.
- **`runBackgroundAnalysisPipeline(params): Promise<AnalysisManifest>`** — Runs 4 stages: (1) FFmpeg 2 fps `tblend=difference` + `signalstats` scan per clip; (2) `3.2s` micro-beat compaction locking clip 0 start and final clip end; (3) extracts up to 24 `540px` JPEGs from kept segments; (4) describes frames via Vision LLM in batches of 5 (stops immediately if batch 1 fails, warns if a later batch fails). Throws if no ready clips, missing source file, no frames extracted, or all Vision batches fail.

### `src/main/services/binaries.ts`
Locates `yt-dlp`, `ffmpeg`, `ffprobe` in `./bin` (`process.resourcesPath/bin` when packaged) or system `PATH`, and probes hardware encoding.
- **`class BinaryManager`** & singleton **`binaryManager`**:
  - `getBinDir(): string`
  - `resolveBinary(name): BinaryInfo` — Checks local `bin` then `PATH`, runs `--version`/`-version`.
  - `scanBinaries(): Promise<BinaryStatus>` — Scans all 3 tools and populates `missing[]`.
  - `getStatus(): BinaryStatus` — Returns cached or fresh scan.
  - `probeGpu(): Promise<GpuProbeResult>` — Tests `h264_nvenc` → `h264_qsv` → `libx264` with a 0.1s lavfi encode (cached).
  - `updateYtDlp(): Promise<{ success, message }>` — Runs `yt-dlp -U` (30s timeout) and rescans.
  - `getYtDlpPath()`, `getFfmpegPath()`, `getFfprobePath()` — Fast lookup without spawning `--version`; throws if missing.

### `src/main/services/captionTiming.ts`
Aligns written words to detected voice speech spans.
- **`spokenWeight(word: string): number`** — Estimates spoken length in letters, expanding numbers (`57` → `fifty seven`), `$`, and `%`. Minimum `2`.
- **`splitWordsAtPauses(words: string[], spans: SpeechSpan[]): number[] | null`** — Dynamic-programming partitioner matching punctuation pauses to silence gaps so timing resets at every pause. Returns end word index per span, or `null` when `spans.length < 2` or `words.length < spans.length` or no valid path exists.

### `src/main/services/downloader.ts`
Sequential `yt-dlp` downloader and project store.
- **`class DownloaderManager`** & singleton **`downloaderManager`**:
  - `setMainWindow(win)`
  - `flushToDisk()` — Writes pending debounced updates synchronously on quit.
  - `addUrls(urls: string[]): ProjectItem[]` — Creates one grouped project; invalid URLs are saved with `status: 'error'`. Triggers queue processing.
  - `getProjects(): ProjectItem[]` — Sorted newest first.
  - `getProject(id): ProjectItem | null`
  - `updateProject(id, updates, emit?): ProjectItem` — Mutates in place (safe during active downloads) and schedules debounced disk save. Throws if project not found.
  - `deleteProject(id): boolean` — Kills active download if matching, removes from queue, deletes workspace folder.

### `src/main/services/keyPoolManager.ts`
Multi-key rotation, cooldown tracking, and secret redaction.
- **`fetchWithTimeout(url, init, timeoutMs?): Promise<Response>`** — Uses Electron `net.fetch` (falling back to global `fetch`) with `AbortController` timeout (default `75s`).
- **`cleanBaseUrl(raw: string): string`** — Trims trailing slashes and `/chat/completions` or `/models`.
- **`executeWithKeyRotation<T>(params): Promise<KeyCallResult<T>>`** — Rotates from `activeKeyIndex`, prioritizes non-invalid/non-cooldown keys, retries up to 3 rounds when all keys are temporarily rate limited (`wait ≤ 65s`), marks `401` as `invalid` and retryable errors (`408`/`429`/`5xx`/network/timeout) as `cooldown`, and patches only that key onto fresh disk settings. Throws listing every redacted attempt error if all keys fail.

### `src/main/services/limiter.ts`
- **`createLimiter(max: number)`** — Returns an async runner limiting concurrency to `max`, queuing extras FIFO with `AbortSignal` and `onWait` support. Throws `Error('Cancelled')` when aborted while waiting.

### `src/main/services/llmClient.ts`
Unified JSON LLM caller for OpenAI-compatible and Gemini native APIs.
- **`extractJson(raw: string): any`** — Strips `<think>...</think>` blocks and markdown code fences, extracts the outer `{...}` or `[...]`, and parses JSON. Throws if no JSON found or truncated.
- **`retryAfterMs(header, text): number | undefined`** — Parses numeric `Retry-After` headers or `"try again in 1m2.5s"` messages.
- **`allowedBudget(text, asked): number | undefined`** — Computes reduced token budget from `"Limit X, Requested Y"` rate-limit errors.
- **`callJsonLlm<T>(req: JsonLlmRequest<T>): Promise<{ data, providerUsed, modelUsed }>`** — Routes to native Gemini or OpenAI-compatible caller via `executeWithKeyRotation`. Remembers each model's accepted request shape (`max_tokens` vs `max_completion_tokens`, `temperature`, `reasoning_effort`) and expands token budget up to `16384` if a reasoning model exhausts tokens. Unparseable answers return status `422` so healthy keys are not put in cooldown.

### `src/main/services/mediaStream.ts`
Helpers for the custom `media://` protocol.
- **`parseByteRange(header: string, fileSize: number): { start, end } | null`** — Parses a single HTTP `bytes=` range (including suffix ranges). Returns `null` if invalid or out of bounds.
- **`fileToWebStream(filePath, start?, end?): ReadableStream<Uint8Array>`** — Streams files in 256 KB reads with safe cancellation handling during video scrubbing.

### `src/main/services/musicLibrary.ts`
Built-in catalog loader + user-uploaded audio manager (`userData/music/mine.json`).
- **`listMusic(): MusicTrack[]`** — Reads `assets/music/music.json` (built-in) and `userData/music/mine.json`, returning only entries whose files exist safely inside their folder (path-traversal guarded).
- **`addMyTrack(win?): Promise<MusicTrack | null>`** — Opens native audio picker, checks file ≤60 MB, copies with random 4-byte hex prefix, atomically updates `mine.json` (cleans up copied file on write failure). Throws on invalid or oversized file.
- **`removeMyTrack(id): boolean`** — Removes only `mine:`-prefixed tracks, deletes file, updates `mine.json`.

### `src/main/services/presetStore.ts`
- **`class PresetStore`** — Constructor `(filePath: string)`.
  - `list(): Preset[]` — Reads and validates entries sorted case-insensitively by name. Corrupt files are quarantined to `<file>.broken-<timestamp>`.
  - `save(input): Preset` — Trims name (`1–60` chars; throws otherwise), replaces case-insensitive duplicate or assigns UUID, writes atomically.
  - `remove(id): boolean` — Deletes matching preset and rewrites file.

### `src/main/services/renderEngine.ts`
FFmpeg filtergraph builder, ASS subtitle generator, pause-aware word aligner, and hardware-accelerated renderer.
- **`planSegments(segments, targetSec): KeptSegment[]`** — Trims segments proportionally so the final reveal stays intact, splits a single overly long clip in half, and absorbs/borrows to avoid pieces `<0.1s`.
- **`alignWords(text, speech): CaptionWord[]`** — Merges overlapping speech spans, aligns words using `splitWordsAtPauses` (falling back to proportional `spokenWeight` timing).
- **`buildAss(words, style, totalDurationSec?): string`** — Builds v4+ ASS script (1080×1920) with preset styling, font line-height scaling, auto-shrink tags (`MAX_CAPTION_WIDTH_PX = 1000`), `BorderStyle: 4` seamless boxes, static overlay layer 0, and dynamic captions layer 1 (`karaoke`/`word`/`phrase`).
- **`detectVoiceSpeechSpans(ffmpegBin, voicePath, rawVoiceDurationSec, signal?, speed?): Promise<Array<{ start, end }>>`** — Runs `volumedetect` then adaptive `silencedetect` (`clamp(meanDb - 9, -38, -26)` dB, `d=0.15s`), returning speed-adjusted speech spans.
- **`renderVideo(p: RenderParams): Promise<RenderResult>`** — Validates files and duration (`15s–180s`), speeds voice up slightly (max `1.07 × 1.08`) if longer than footage, copies TTF fonts, writes `captions.ass` and `graph.txt`, tries `h264_nvenc` → `h264_qsv` → `libx264` writing to `.part.mp4` then renaming atomically. Throws on missing assets, out-of-range duration, cancellation, or failure of all encoders.

### `src/main/services/scriptCtas.ts`
- **`COMMENT_CTAS: CtaPattern[]`** — 10 closing comment-ask patterns.
- **`FOLLOWER_BETS: CtaPattern[]`** — 12 doubter/follower-bet patterns.
- **`TURN_PHRASES: string[]`** — 28 narrative turn phrases checked by `checkScript`.

### `src/main/services/scriptDna.ts`
- **`STORY_FORMULAS: StoryFormula[]`** — 7 story arc skeletons.
- **`NICHE_GUIDES: NicheGuide[]`** — 2 core niches (`grooming`, `car_detailing`) + `...MORE_NICHES`.
- **`detectNiche(text: string): NicheGuide`** — Returns niche with highest keyword hit count (falls back to `general`).
- **`pickLeastRecent<T extends { id: string }>(pool, recentIds, random?): T`** — Returns random unused item, or least-recently-used item. Throws if `pool` is empty.

### `src/main/services/scriptExamples.ts`
- **`SCRIPT_EXAMPLES`** — 3 original reference scripts (`grooming`, `car_detailing`, `woodcarving`).

### `src/main/services/scriptGenerator.ts`
- **`BANNED_PHRASES: string[]`** — 14 disallowed cliché phrases.
- **`countWords(text: string): number`** — Whitespace-split word counter.
- **`findBannedPhrases(text: string): string[]`** — Returns matched banned phrases (case-insensitive word-boundary search).
- **`wordRange(durationSec, wordsPerSec): { min, target, max }`** — Returns `[ceil(full*0.84), min(max, round(full*0.93)), floor(full*0.97)]`.
- **`parseLines(json: any): SyncedScriptLine[]`** — Extracts, strips emojis, validates stages, and counts words. Throws if zero narration lines exist.
- **`checkScript(text, range, language): { score, notes }`** — Scores word count, banned phrases, `{slots}`, and (for `en`) hook, meta-talk, single follow bet at 48–62%, look lines, payoff promise, flat ending reactions, single ending comment ask, turn phrases, numbers, `I`-starter streaks, and avg sentence length.
- **`generateVisualSyncedViralScript(params): Promise<GeneratedViralScript>`** — Full generate pipeline: niche detection → LRU selection → `planStory` → draft + editor pass + up to 3 rewrites + `fitToLength`.
- **`enhanceViralScript(params): Promise<GeneratedViralScript>`** — Rewrites active script with optional custom instruction (max 400 chars).
- **`adaptScriptLanguage(params): Promise<GeneratedViralScript>`** — Adapts active script to `en`/`de`/`es`/`fr`.

### `src/main/services/scriptNiches.ts`
- **`MORE_NICHES: NicheGuide[]`** — 7 additional niches (`woodcarving`, `leather`, `shoes`, `caps`, `restoration`, `tattoo`, `barber`) + `general`.

### `src/main/services/settings.ts`
- **`class SettingsManager`** & singleton **`settingsManager`** — Thin wrapper over `settingsStore` that ensures `workspaceDir` and `exportsDir` exist. Exposes `getSettings()`, `testProvider(req)`, `saveStudioSettings(incoming, broadcast?)`, `getProviderKey(provider)`, `getProviderConfig(provider)`, `getWorkspaceDir()`, `getExportsDir()`.

### `src/main/services/settingsStore.ts`
Encrypted settings persistence (`jkreels-settings.v3.json`) with legacy migration and automatic backup.
- **`createDefaultSettings(): StudioSettings`** — Returns defaults with `Videos\JKReels\{workspace,exports}` and empty `script`, `vision`, `ai33` pools (`ai33` defaults to `https://api.ai33.pro`).
- **`loadStudioSettings(): StudioSettings`** — Loads v3 or legacy settings, migrates old provider formats if needed, decrypts secrets via `safeStorage` (or `b64`), preserves undecryptable blobs in memory, expires elapsed cooldowns, and resets stuck `testing` states.
- **`saveStudioSettings(settings, broadcast?): StudioSettings`** — One-time backs up old-format v3 file (throws if backup fails), strips plaintext `apiKey` on disk, writes encrypted payload atomically (throws if write fails), re-hydrates, and optionally broadcasts `settings:updated`.

### `src/main/services/vision.ts`
- **`boxToArea(json: any): CaptionDetectResult`** — Converts `[ymin,xmin,ymax,xmax]` (0–1000) into normalized padded box (`+0.015` margin, min `0.02×0.01`).
- **`visionManager.detectCaptionArea(imageDataUrl): Promise<CaptionDetectResult>`** — Sends frame to configured `vision` LLM pool (`detail: 'high'`, `temperature: 0.1`); catches errors and returns `{ found: false, error }`.

### `src/main/services/voiceEngine.ts`
AI33.pro HTTP client (`xi-api-key` auth, secret redaction in errors).
- **`listClonedVoices(ctx): Promise<Voice[]>`** — Fetches up to 10 pages (`100`/page) of `clone` voices. Throws on missing key, `401`, timeout, or malformed JSON.
- **`listVoices(ctx): Promise<{ voices, warnings }>`** — Fetches `clone`, `elevenlabs`, and `minimax`; returns partial results with warnings if some fail, throws only if all 3 fail.
- **`synthesize(ctx, { text, voiceId, outputPath, onProgress? }): Promise<{ path, rawTask }>`** — Validates text (non-empty, ≤8,000 chars) and voice ID, posts **once** to `/v3/text-to-speech` (never auto-retries to avoid double billing), polls `/v1/task/<id>` every `3s` (max `10 min`, up to 10 consecutive network errors), enforces HTTPS-only download without sending `xi-api-key`, verifies `>1,000` bytes and non-JSON/HTML body, saves atomically via `.part` rename.
- **`cloneVoice(ctx, { name, filePath }): Promise<{ voiceId }>`** — Validates name (≤60 chars) and sample file (exists, non-empty, ≤10 MB), posts multipart to `/v3/text-to-speech/voice-clone`, returns prefixed `voiceId`.

---

## Preload (`src/preload/`)

- **`src/preload/index.ts`** — Exposes the typed `JKReelsAPI` object on `window.jkreels` using `contextBridge.exposeInMainWorld`. No named exports.
- **`src/preload/index.d.ts`** — Augments global `Window` interface with `jkreels: JKReelsAPI`. No named exports.

---

## Renderer (`src/renderer/`)

- **`src/renderer/index.html`** — HTML shell loading `/src/main.tsx`.
- **`src/renderer/src/index.css`** — Imports `@fontsource/sora`, Tailwind directives, dark theme base, custom scrollbar styles.
- **`src/renderer/src/main.tsx`** — Mounts `<App />` in `React.StrictMode`.
- **`src/renderer/src/types.ts`** — Re-exports `../../shared/types`.
- **`src/renderer/src/App.tsx`** — Exports `App` (named and default). Root studio shell managing active step (`1–5`), projects, optimistic batched edits (`250 ms`), presets, auto-runs, pending voice selection, Settings modal, and IPC subscriptions.
- **`src/renderer/src/lib/canvas-draw.ts`** — Live 9:16 preview rendering engine:
  - **`captionAt(customWords, t, totalSec?, animation?): CaptionSlice`** — Cycles sample or custom words across `karaoke` (3w), `word` (1w), or `phrase` (5w).
  - **`drawVideoFrame(ctx, video, W, H, style): void`** — Draws black clear, horizontal mirror, optional darkened blur fill, vertical scale, CSS color filter, top/bottom split blur masks (1.1× zoom), and screen-space caption-removal blur box.
  - **`drawCaption(ctx, W, H, capSlice, style): { x, y, w, h } | null`** — Draws words with preset effects (`bold`, `neon`, `outline`, `pop`, `shadow`, `minimal`, `classic`, `box`) and optional background pill.
  - **`drawOverlay(ctx, W, H, overlay?): void`** — Draws up to 4 lines of static overlay text with rounded background pill.

### Renderer Components (`src/renderer/src/components/`)

| File | Export | Purpose |
| :--- | :--- | :--- |
| `AgentAccessButton.tsx` | `AgentAccessButton` | Status-bar popover to toggle local Agent Access, copy link, set daily limit (`1–500`), and rotate key. |
| `BackgroundProgressBar.tsx` | `BackgroundProgressBar` | Step progress bar for background visual motion + Vision analysis with shortcut button to Step 4. |
| `Banner.tsx` | `Banner` | Top warning banner shown when `yt-dlp.exe`, `ffmpeg.exe`, or `ffprobe.exe` is missing, with Rescan button. |
| `ClonedVoicesPanel.tsx` | `ClonedVoicesPanel` | Right-side top panel displaying AI33 cloned voices with search (>8 voices), preview playback, and selection. |
| `MusicLibraryPanel.tsx` | `MusicLibraryPanel` | Right-side bottom panel showing categorized built-in + uploaded tracks, preview playback, upload, and delete confirmation. |
| `PresetPanel.tsx` | `PresetPanel` | Step 2 panel to choose a preset, load its settings, run it in the background, delete, cancel, or retry. |
| `PreviewTrimmerPanel.tsx` | `PreviewTrimmerPanel` | Steps 1 & 3 live 9:16 canvas player, draggable caption/removal box handles, corner resize handles, dual-slider timeline trimmer with silence/scene markers. |
| `ProjectQueuePanel.tsx` | `ProjectQueuePanel` | Step 1 left panel for batch URL pasting, grouped project cards, video progress, background run controls, and delete/show-in-folder actions. |
| `SavePresetButton.tsx` | `SavePresetButton` | Inline Step 5 button/form to save or replace a named preset (`1–60` chars). |
| `SettingsModal.tsx` | `SettingsModal` | Modal for Script, Vision, and AI33 multi-key pools (per-key URL, quick-fill, live test, reveal, model picker) and workspace/exports folders. |
| `StatusBar.tsx` | `StatusBar` | Bottom bar showing GPU encoder status, `yt-dlp`/`ffmpeg`/`ffprobe` indicators, `yt-dlp -U` button, `AgentAccessButton`, project count, and exports folder link. |
| `Step2HookSelector.tsx` | `Step2HookSelector` | Step 2 workspace: clip checklist, opening clip button, target duration presets/custom (`15–300s`), `PresetPanel`, preview video, and filmstrip range scrubber. |
| `Step4ViralScript.tsx` | `Step4ViralScript` | Step 4 workspace: 13 hook styles (+ custom), language selector, write/rewrite/adapt actions, warnings, version dropdown, editable textarea, timestamped line cards, and metadata bar. |
| `Step5Render.tsx` | `Step5Render` | Step 5 workspace: readiness checklist, full AI33 voice browser & clone form, voice generation, 3-track audio mixer, `SavePresetButton`, render trigger, progress/cancel, and output preview player. |
| `StyleMaskPanel.tsx` | `StyleMaskPanel` | Step 3 left panel with 3 tabs: Captions (12 templates, 8 presets, animations, font/size/colors/position), Mask & Blur (bg blur, mirror, split masks, removal box + AI detect), Filter & Text (12 filters, strength, static overlay). |
| `TopStepper.tsx` | `TopStepper`, `StepId` | Top header with brand mark, Previous/Next buttons, 5-step navigation, and Settings button. |

---

## Shared (`src/shared/`)

### `src/shared/captions.ts`
- **`FONTS`** — 8 supported caption/overlay font names.
- **`FILTERS: FilterDefinition[]`** — 12 filter definitions (`none` through `glow`).
- **`filterCss(id: string, strength = 1): string`** — Computes CSS filter string scaled by `strength` (`0–2`).
- **`TEMPLATES: Record<string, TemplateDefinition>`** — 12 one-tap caption templates.
- **`DEFAULT_STYLE: CaptionStyle`** — Default style applied to new projects.
- Types: `CaptionPreset`, `CaptionAnimation`, `CaptionPosition`, `CaptionAlign`, `CaptionRemoval`, `CaptionOverlay`, `CaptionStyle`, `FilterDefinition`, `TemplateDefinition`.

### `src/shared/projectGroups.ts`
- **`groupProjects(items: ProjectItem[]): ProjectGroup[]`** — Groups items by `groupId` (fallback `id`), newest `groupNumber` first.
- **`groupClips(group: ProjectGroup): DownloadedClip[]`** — Converts ready videos into ordered `DownloadedClip[]` with opening clip flagged.
- **`assignMissingGroups(items: ProjectItem[]): void`** — Assigns `groupId` and `groupNumber` to legacy ungrouped items sharing the same `createdAt` timestamp.

### `src/shared/render-recipe.ts`
- **`hexToAssColor(hex: string, alpha = 0): string`** — Converts `#RGB`/`#RRGGBB` + transparency (`0` opaque → `1` transparent) to ASS `&HAABBGGRR`.
- **`createRenderRecipe(style: CaptionStyle, showSubtitles = true): RenderRecipe`** — Maps `CaptionStyle` into structured ASS style, mask, overlay, and effect metadata.

### `src/shared/types.ts`
All shared interfaces, type unions, and constants (`SUPPORTED_SCRIPT_LANGUAGES`, `HOOK_TYPE_OPTIONS`, `JKReelsAPI`, `ProjectItem`, `AnalysisManifest`, `GeneratedViralScript`, `StudioSettings`, `Preset`, `AutoProgress`, `AgentState`, `MusicTrack`, `Voice`, etc.).
