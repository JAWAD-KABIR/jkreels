import { CaptionStyle } from './captions'
export * from './captions'
export * from './render-recipe'

export type ProviderId = 'script' | 'vision' | 'ai33'

export type KeyVerificationStatus =
  | 'unconfigured'
  | 'unverified'
  | 'testing'
  | 'valid'
  | 'invalid'
  | 'cooldown'

export interface ApiKeyEntry {
  id: string
  label: string
  baseUrl: string // Per-key Base URL (e.g., OpenAI key vs NVIDIA NIM key vs OpenRouter key!)
  apiKey: string // Always hydrated on local desktop so saved keys NEVER disappear
  selectedModel: string // Model chosen strictly for THIS key
  availableModels: string[] // Models fetched live strictly from THIS key (never stale cache)
  status: KeyVerificationStatus
  lastError?: string // Exact test OR runtime error (401, 429 quota, 504 timeout, etc.)
  lastErrorAt?: number // Timestamp of last test or runtime failure
  lastErrorSource?: 'test' | 'runtime'
  lastCheckedAt?: number
  cooldownUntil?: number
  metaInfo?: string
}

export interface ProviderConfig {
  id: ProviderId
  baseUrl: string // Default fallback URL for new keys added to this provider
  keys: ApiKeyEntry[]
  activeKeyIndex: number
  selectedModel: string // Active model synced from the active valid key
  availableModels: string[]
  status: KeyVerificationStatus
  lastError?: string
  metaInfo?: string
}

export interface StudioSettings {
  workspaceDir?: string
  exportsDir: string
  providers: Record<ProviderId, ProviderConfig>
}

// Backward-compatible AppSettings alias
export type AppSettings = StudioSettings

export interface KeyTestRequest {
  provider: ProviderId
  baseUrl: string
  apiKey: string
  preferredModel?: string
}

export interface KeyTestResult {
  ok: boolean
  provider: ProviderId
  httpStatus?: number
  latencyMs: number
  models: string[]
  recommendedModel?: string
  metaInfo?: string
  errorTitle?: string
  errorDetail?: string
}

export type TargetDurationPreset = 30 | 45 | 60 | 75 | 90 | 120 | 0 // 0 = Auto (keep all active)

export type HookType =
  | 'suspense'
  | 'mystery'
  | 'shocking'
  | 'curiosity_warning'
  | 'insider_secret'
  | 'challenge_stakes'
  | 'emotional'
  | 'before_after'
  | 'price_shock'
  | 'funny'
  | 'confession'
  | 'question'
  | 'custom'

export type ScriptLanguageCode = 'en' | 'de' | 'es' | 'fr'

export const SUPPORTED_SCRIPT_LANGUAGES: Array<{
  code: ScriptLanguageCode
  label: string
  nativeName: string
  wordsPerSec: number
}> = [
  { code: 'en', label: 'English', nativeName: 'English', wordsPerSec: 3.3 },
  { code: 'de', label: 'German', nativeName: 'Deutsch', wordsPerSec: 2.45 },
  { code: 'es', label: 'Spanish', nativeName: 'Español', wordsPerSec: 2.85 },
  { code: 'fr', label: 'French', nativeName: 'Français', wordsPerSec: 2.70 }
]

export const HOOK_TYPE_OPTIONS: Array<{
  id: HookType
  label: string
  description: string
}> = [
  { id: 'suspense', label: 'Suspense', description: 'High tension—"Wait until the blade hits..."' },
  { id: 'mystery', label: 'Mystery', description: 'Unexplained curiosity—"Nobody knows why he did this..."' },
  { id: 'shocking', label: 'Shocking', description: 'Pattern-interrupt surprise—"He destroyed a $400 hide to..."' },
  { id: 'curiosity_warning', label: 'Curiosity / Warning', description: 'Urgent warning—"Stop scrolling before you miss..."' },
  { id: 'insider_secret', label: 'Secret / Insider', description: 'Craftsman trick—"Master makers hide this one step..."' },
  { id: 'challenge_stakes', label: 'Challenge / Stakes', description: 'High-stakes bet—"One wrong cut ruins 12 hours of work..."' },
  { id: 'emotional', label: 'Emotional', description: 'A person and what it means to them—"She hasn\'t driven this car since her dad sold it to her..."' },
  { id: 'before_after', label: 'Before / After', description: 'The worst state first—"This truck hadn\'t been washed in 11 years..."' },
  { id: 'price_shock', label: 'Price Shock', description: 'A number that hurts—"He paid $700 for a wallet nobody asked for..."' },
  { id: 'funny', label: 'Funny / Absurd', description: 'A ridiculous bet or mistake—"He lost a bet, and now his dog has a mohawk..."' },
  { id: 'confession', label: 'Confession', description: 'Admit something—"This was the job I almost turned down..."' },
  { id: 'question', label: 'Question', description: 'Ask the viewer straight away—"Would you pay $400 to save a 30-year-old boot?"' },
  { id: 'custom', label: 'Custom', description: 'Your own hook style, written in the box below' }
]

export interface DownloadedClip {
  id: string
  url: string
  title: string
  filePath: string
  durationSec: number
  width: number
  height: number
  orderIndex: number
  isOpeningClip: boolean
  includeInProject?: boolean // Defaults to true for ALL downloaded clips
  hookStartSec: number
  hookEndSec: number
  thumbnails: string[] // Local file://, media:// or data URLs for horizontal scrubber strip
}

export interface KeptSegment {
  clipId: string
  clipTitle: string
  clipFilePath: string
  sourceStartSec: number
  sourceEndSec: number
  virtualStartSec: number // Remapped timeline start AFTER dead air removal
  virtualEndSec: number // Remapped timeline end AFTER dead air removal
  durationSec: number
  motionScore: number // Average visual frame-diff activity score
  isLockedHook?: boolean
  isLockedPayoff?: boolean
}

export interface VisualBeat {
  beatIndex: number
  virtualStartSec: number
  virtualEndSec: number
  clipId: string
  clipTitle: string
  framePath: string
  description: string
  motionScore: number
  actionIntensity: 'low' | 'medium' | 'high'
}

export interface AnalysisManifest {
  projectId: string
  clipsAnalyzedCount: number
  targetDurationSec: number // 0 = Auto
  originalTotalDurationSec: number
  trueDeadAirRemovedSec: number
  pacingCompactedSec: number
  deadAirRemovedSec: number // Total removed (true dead air + pacing compaction)
  finalActiveDurationSec: number
  keptSegments: KeptSegment[]
  removedDeadAirIntervals: Array<{
    clipId: string
    startSec: number
    endSec: number
    reason:
      | 'visual_no_activity'
      | 'pre_action_delay'
      | 'pacing_compaction'
      | 'trimmed_by_user'
      | 'silence'
      | 'static_dead_air'
      | 'trimmed_before_hook'
  }>
  visualBeats: VisualBeat[]
  warnings?: string[] // e.g. frames AI Vision could not describe
  completedAt: number
}

export type AnalysisStage =
  | 'idle'
  | 'scanning_visual_motion'
  | 'compacting_to_duration'
  | 'extracting_kept_frames'
  | 'vision_analysis'
  | 'completed'
  | 'error'
  | 'detecting_dead_air'
  | 'building_keep_list'

export interface BackgroundAnalysisProgress {
  stage: AnalysisStage
  stepIndex: number // 1 to 4
  totalSteps: number // 4
  percent: number // 0 to 100
  message: string
  projectId?: string
  activeClipTitle?: string
  error?: string
}

export interface SyncedScriptLine {
  id: string
  stage:
    | '1. Hook (0-3s)'
    | '2. Visual Setup (3-15s)'
    | '3. Mid-Roll CTA (15-20s)'
    | '4. Main Body + Hooks'
    | '5. Debate Bait'
    | '6. Loop Payoff'
  virtualStartSec: number
  virtualEndSec: number
  visualCue: string
  narration: string
  wordCount: number
}

export interface GeneratedViralScript {
  id: string
  label: string // e.g., "Suspense • English (v1)" or "Adapted • German"
  language: ScriptLanguageCode
  hookType: HookType
  isEnhanced: boolean
  totalWords: number
  targetWordBudget: number
  estimatedDurationSec: number // Calculated from words / language wps
  finalDurationSec: number // Video active footage duration
  fullText: string
  lines: SyncedScriptLine[]
  warnings?: string[] // Script rules still unmet after the rewrite passes
  providerUsed: string
  modelUsed: string
  createdAt: number // Epoch timestamp shown in bottom Script Date bar
  wordsPerSec?: number // speaking speed the script was sized for
  formulaId?: string // story formula and CTAs used, so the next script picks others
  nicheId?: string
  commentCtaId?: string
  followCtaId?: string
  customStyle?: string // your own hook style, when hookType is custom
}

export interface BinaryInfo {
  name: string
  path: string | null
  found: boolean
  source: 'bin' | 'path' | 'missing'
  version?: string
}

export interface BinaryStatus {
  ytdlp: BinaryInfo
  ffmpeg: BinaryInfo
  ffprobe: BinaryInfo
  missing: string[]
}

export interface GpuProbeResult {
  encoder: 'h264_nvenc' | 'h264_qsv' | 'libx264'
  label: string
  details?: string
  cudaAvailable: boolean
}

export interface SilenceInterval {
  start: number
  end: number
  duration: number
}

export interface ProjectMetadata {
  durationSec: number
  width: number
  height: number
  fps: number
  silenceIntervals: SilenceInterval[]
  sceneCuts: number[]
  framesCount: number
}

export type ProjectStatus = 'queued' | 'downloading' | 'analyzing' | 'ready' | 'error'

export interface ProjectItem {
  id: string
  url: string
  title: string
  description?: string
  status: ProjectStatus
  progress: number
  progressStage?: string
  errorMsg?: string
  createdAt: number
  sourcePath?: string
  mediaUrl?: string
  infoJsonPath?: string
  framesDir?: string
  metadata?: ProjectMetadata
  selectedStart: number
  selectedEnd: number
  style: CaptionStyle
  clips?: DownloadedClip[]
  targetDurationSec?: number
  manifest?: AnalysisManifest | null
  script?: GeneratedViralScript | null
  scripts?: GeneratedViralScript[]
  activeScriptId?: string | null
  voiceId?: string
  voiceName?: string
  voicePath?: string
  voiceScriptText?: string // the exact text the voice file speaks
  voiceDurationSec?: number
  voiceUsedId?: string // the voice that made the voice file
  bgmPath?: string
  voiceVolume?: number
  bgmVolume?: number
  originalVolume?: number
  lastRenderPath?: string
  groupId?: string // id of the project's lead video; same for every video added together
  groupNumber?: number // "Project 1", "Project 2", ...
  openingVideoId?: string // kept on the lead video
  voicePicked?: boolean // false = the voice came from a preset
  hookType?: HookType // set by Load Settings
  scriptLanguage?: ScriptLanguageCode
}

export interface MusicTrack {
  id: string
  title: string
  category: string
  path: string
  builtIn: boolean
  artist?: string
  durationSec?: number
}

export interface AgentState {
  enabled: boolean
  running: boolean
  port: number
  dailyLimit: number
  usedToday: number
  link: string
}

export interface Preset {
  id: string
  name: string
  createdAt: number
  style: CaptionStyle
  targetDurationSec: number
  hookType: HookType
  language: ScriptLanguageCode
  voiceId?: string
  voiceName?: string
  bgmPath?: string
  voiceVolume: number
  bgmVolume: number
  originalVolume: number
}

export type AutoStage = 'download' | 'analysis' | 'script' | 'voice' | 'render' | 'done' | 'error' | 'cancelled'

/** Progress of a preset running on one project in the background. */
export interface AutoProgress {
  projectId: string // the project's lead video id
  presetName: string
  stage: AutoStage
  percent: number // 0 to 100 over the whole run
  message: string // the error text when stage is 'error'
  outputPath?: string // set when stage is 'done'
}

export interface Voice {
  id: string
  name: string
  provider: string
  gender: string
  accent: string
  description: string
  previewUrl: string
}

export interface JobProgress {
  projectId: string
  percent: number
  message: string
}

export interface DownloadProgressPayload {
  projectId: string
  progress: number
  stage: string
  text?: string
}

export interface CaptionDetectResult {
  found: boolean
  x?: number
  y?: number
  w?: number
  h?: number
  error?: string
}

export interface JKReelsAPI {
  binaries: {
    getBinaryStatus: () => Promise<BinaryStatus>
    updateYtDlp: () => Promise<{ success: boolean; message: string }>
    onBinaryStatusChanged: (callback: (status: BinaryStatus) => void) => () => void
  }
  settings: {
    getSettings: () => Promise<StudioSettings>
    saveSettings: (settings: StudioSettings) => Promise<StudioSettings>
    testProviderKey: (req: KeyTestRequest) => Promise<KeyTestResult>
    openFolder: (type: 'workspace' | 'exports') => Promise<void>
    selectFolder: (type: 'workspace' | 'exports') => Promise<string | null>
    onSettingsUpdated: (callback: (updated: StudioSettings) => void) => () => void
  }
  project: {
    addUrls: (urls: string[]) => Promise<ProjectItem[]>
    getProjects: () => Promise<ProjectItem[]>
    getProject: (id: string) => Promise<ProjectItem | null>
    updateProject: (id: string, updates: Partial<ProjectItem>) => Promise<ProjectItem>
    deleteProject: (id: string) => Promise<boolean>
    onDownloadProgress: (callback: (data: DownloadProgressPayload) => void) => () => void
    onProjectUpdated: (callback: (project: ProjectItem) => void) => () => void
  }
  pipeline: {
    startBackgroundAnalysis: (params: {
      projectId: string
      clips: DownloadedClip[]
      targetDurationSec: number
    }) => Promise<AnalysisManifest>
    onProgress: (callback: (p: BackgroundAnalysisProgress) => void) => () => void
  }
  script: {
    generateViralScript: (params: {
      manifest: AnalysisManifest
      hookType: HookType
      language: ScriptLanguageCode
      customStyle?: string
    }) => Promise<GeneratedViralScript>
    enhanceViralScript: (params: {
      script: GeneratedViralScript
      manifest: AnalysisManifest
      instruction?: string
    }) => Promise<GeneratedViralScript>
    adaptScriptLanguage: (params: {
      script: GeneratedViralScript
      targetLanguage: ScriptLanguageCode
      manifest: AnalysisManifest
    }) => Promise<GeneratedViralScript>
  }
  voice: {
    list: () => Promise<{ voices: Voice[]; warnings: string[] }>
    listCloned: () => Promise<Voice[]>
    generate: (p: { projectId: string; text: string; voiceId: string }) => Promise<{ path: string; durationSec: number }>
    cancel: (projectId: string) => Promise<void>
    clone: (p: { name: string }) => Promise<{ voiceId: string } | null>
    onProgress: (callback: (p: JobProgress) => void) => () => void
  }
  agent: {
    state: () => Promise<AgentState>
    setEnabled: (on: boolean) => Promise<AgentState>
    newKey: () => Promise<AgentState>
    setDailyLimit: (n: number) => Promise<AgentState>
    copyLink: () => Promise<void>
  }
  music: {
    list: () => Promise<MusicTrack[]>
    add: () => Promise<MusicTrack | null>
    remove: (id: string) => Promise<boolean>
  }
  render: {
    pickMusic: () => Promise<string | null>
    start: (p: { projectId: string }) => Promise<{ outputPath: string; durationSec: number; encoder: string }>
    cancel: (projectId: string) => Promise<void>
    onProgress: (callback: (p: JobProgress) => void) => () => void
    showInFolder: (path: string) => Promise<void>
  }
  presets: {
    list: () => Promise<Preset[]>
    save: (preset: Omit<Preset, 'id' | 'createdAt'>) => Promise<Preset>
    remove: (id: string) => Promise<boolean>
  }
  auto: {
    start: (p: { projectId: string; presetId: string }) => Promise<void>
    retry: (projectId: string) => Promise<void>
    cancel: (projectId: string) => Promise<void>
    list: () => Promise<AutoProgress[]>
    onProgress: (callback: (p: AutoProgress) => void) => () => void
  }
  system: {
    getGpuInfo: () => Promise<GpuProbeResult>
    openExternal: (url: string) => Promise<void>
  }
  ai: {
    detectCaptionArea: (imageDataUrl: string) => Promise<CaptionDetectResult>
  }
}
