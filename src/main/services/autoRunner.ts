import { groupClips, groupProjects, ProjectGroup } from '../../shared/projectGroups'
import {
  AutoProgress,
  AutoStage,
  CaptionStyle,
  DownloadedClip,
  GeneratedViralScript,
  HookType,
  Preset,
  ProjectItem,
  ScriptLanguageCode
} from '../../shared/types'

export interface AutoDeps {
  getProjects(): ProjectItem[]
  updateProject(id: string, updates: Partial<ProjectItem>): void
  fileExists(path: string): boolean
  analyze(p: {
    projectId: string
    clips: DownloadedClip[]
    targetDurationSec: number
    onProgress: (percent: number, message: string) => void
  }): Promise<void>
  writeScript(p: {
    projectId: string
    hookType: HookType
    language: ScriptLanguageCode
  }): Promise<GeneratedViralScript>
  generateVoice(p: {
    projectId: string
    text: string
    voiceId: string
    signal: AbortSignal
    onProgress: (percent: number, message: string) => void
  }): Promise<void>
  render(p: {
    projectId: string
    signal: AbortSignal
    onProgress: (percent: number, message: string) => void
  }): Promise<{ outputPath: string }>
  emit(p: AutoProgress): void
  pollMs?: number
}

type WorkStage = 'download' | 'analysis' | 'script' | 'voice' | 'render'

const WORK_STAGE_ORDER: WorkStage[] = ['download', 'analysis', 'script', 'voice', 'render']

const STAGE_RANGE: Record<WorkStage, [number, number]> = {
  download: [0, 10],
  analysis: [10, 45],
  script: [45, 55],
  voice: [55, 70],
  render: [70, 100]
}

interface RunRecord {
  leadId: string
  preset: Preset
  running: boolean
  token: number
  controller: AbortController | null
  completedStages: Set<WorkStage>
  scriptText: string | null
  maxPercent: number
  progress: AutoProgress
}

class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled')
    this.name = 'RunCancelledError'
  }
}

function cleanErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim() || 'Unexpected error'
}

function cloneStyle(style: CaptionStyle): CaptionStyle {
  return JSON.parse(JSON.stringify(style)) as CaptionStyle
}

function clonePreset(preset: Preset): Preset {
  return {
    ...preset,
    style: cloneStyle(preset.style)
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new RunCancelledError())
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new RunCancelledError())
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  // Always attach a rejection handler so late failures after abort never go unhandled
  const guarded = promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error })
  )

  if (signal.aborted) {
    return Promise.reject(new RunCancelledError())
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(new RunCancelledError())
    }
    signal.addEventListener('abort', onAbort, { once: true })

    void guarded.then((outcome) => {
      signal.removeEventListener('abort', onAbort)
      if (signal.aborted) {
        return
      }
      if (outcome.ok) {
        resolve(outcome.value)
      } else {
        reject(outcome.error)
      }
    })
  })
}

export class AutoRunner {
  private readonly deps: AutoDeps
  private readonly runs = new Map<string, RunRecord>()
  private nextToken = 1

  constructor(deps: AutoDeps) {
    this.deps = deps
  }

  private findGroup(leadId: string): ProjectGroup | undefined {
    return groupProjects(this.deps.getProjects()).find((g) => g.id === leadId)
  }

  private isTokenActive(leadId: string, token: number, signal: AbortSignal): boolean {
    const record = this.runs.get(leadId)
    return Boolean(record && record.running && record.token === token && !signal.aborted)
  }

  private safeEmit(record: RunRecord, progress: AutoProgress): void {
    record.progress = progress
    try {
      this.deps.emit({ ...progress })
    } catch {
      // Never let a listener error break the background run
    }
  }

  private emitStageProgress(
    leadId: string,
    token: number,
    signal: AbortSignal,
    stage: WorkStage,
    stagePercent: number,
    message: string
  ): void {
    if (!this.isTokenActive(leadId, token, signal)) {
      return
    }
    const record = this.runs.get(leadId)
    if (!record) return

    const [min, max] = STAGE_RANGE[stage]
    const safePct = Number.isFinite(stagePercent)
      ? Math.min(100, Math.max(0, stagePercent))
      : 0
    const mapped = Math.round(min + (safePct / 100) * (max - min))
    const capped = Math.min(99, Math.max(record.maxPercent, mapped))
    record.maxPercent = capped

    this.safeEmit(record, {
      projectId: leadId,
      presetName: record.preset.name,
      stage,
      percent: capped,
      message
    })
  }

  private emitTerminal(
    leadId: string,
    token: number,
    stage: Extract<AutoStage, 'done' | 'error' | 'cancelled'>,
    message: string,
    outputPath?: string
  ): void {
    const record = this.runs.get(leadId)
    if (!record || record.token !== token) {
      return
    }
    record.running = false
    record.controller = null

    const percent = stage === 'done' ? 100 : Math.min(99, record.maxPercent)
    if (stage === 'done') {
      record.maxPercent = 100
    }

    this.safeEmit(record, {
      projectId: leadId,
      presetName: record.preset.name,
      stage,
      percent,
      message,
      ...(outputPath ? { outputPath } : {})
    })
  }

  start(leadId: string, preset: Preset): void {
    const existing = this.runs.get(leadId)
    if (existing?.running) {
      throw new Error('This project is already running.')
    }

    const group = this.findGroup(leadId)
    if (!group) {
      throw new Error('Project not found.')
    }

    // A voice that came from an earlier preset may be replaced by this one
    const projectVoiceId = group.lead.voicePicked === false ? '' : group.lead.voiceId?.trim() || ''
    const presetVoiceId = preset.voiceId?.trim() || ''
    if (!group.lead.voiceId?.trim() && !presetVoiceId) {
      throw new Error(`Pick a voice for ${group.name} or save one in the preset.`)
    }

    if (preset.bgmPath && preset.bgmPath.trim() && !this.deps.fileExists(preset.bgmPath)) {
      throw new Error(`Background music file not found: ${preset.bgmPath}`)
    }

    const presetCopy = clonePreset(preset)

    const updates: Partial<ProjectItem> = {
      style: cloneStyle(presetCopy.style),
      targetDurationSec: presetCopy.targetDurationSec,
      bgmPath: presetCopy.bgmPath,
      voiceVolume: presetCopy.voiceVolume,
      bgmVolume: presetCopy.bgmVolume,
      originalVolume: presetCopy.originalVolume
    }
    if (!projectVoiceId && presetVoiceId) {
      updates.voiceId = presetVoiceId
      updates.voiceName = presetCopy.voiceName
      updates.voicePicked = false
    }
    this.deps.updateProject(leadId, updates)

    const token = this.nextToken++
    const controller = new AbortController()
    const record: RunRecord = {
      leadId,
      preset: presetCopy,
      running: true,
      token,
      controller,
      completedStages: new Set<WorkStage>(),
      scriptText: null,
      maxPercent: 0,
      progress: {
        projectId: leadId,
        presetName: presetCopy.name,
        stage: 'download',
        percent: 0,
        message: 'Starting preset...'
      }
    }

    this.runs.set(leadId, record)
    this.safeEmit(record, record.progress)
    void this.executeRun(record, token, controller.signal)
  }

  retry(leadId: string): void {
    const record = this.runs.get(leadId)
    if (!record) {
      throw new Error('No previous run found to retry.')
    }
    if (record.running) {
      throw new Error('This project is already running.')
    }
    if (record.progress.stage !== 'error' && record.progress.stage !== 'cancelled') {
      throw new Error('Only failed or cancelled runs can be retried.')
    }

    const group = this.findGroup(leadId)
    if (!group) {
      throw new Error('Project not found.')
    }

    if (!record.completedStages.has('voice')) {
      const voiceId = group.lead.voiceId?.trim() || record.preset.voiceId?.trim() || ''
      if (!voiceId) {
        throw new Error(`Pick a voice for ${group.name} or save one in the preset.`)
      }
    }

    if (
      !record.completedStages.has('render') &&
      record.preset.bgmPath &&
      record.preset.bgmPath.trim() &&
      !this.deps.fileExists(record.preset.bgmPath)
    ) {
      throw new Error(`Background music file not found: ${record.preset.bgmPath}`)
    }

    const resumeStage =
      WORK_STAGE_ORDER.find((s) => !record.completedStages.has(s)) ?? 'render'
    const token = this.nextToken++
    const controller = new AbortController()
    const startPercent = STAGE_RANGE[resumeStage][0]

    record.running = true
    record.token = token
    record.controller = controller
    record.maxPercent = startPercent

    this.safeEmit(record, {
      projectId: leadId,
      presetName: record.preset.name,
      stage: resumeStage,
      percent: startPercent,
      message: `Retrying ${resumeStage}...`
    })

    void this.executeRun(record, token, controller.signal)
  }

  cancel(leadId: string): void {
    const record = this.runs.get(leadId)
    if (!record || !record.running) {
      return
    }
    const controller = record.controller
    record.running = false
    record.controller = null
    record.token = this.nextToken++

    if (controller && !controller.signal.aborted) {
      controller.abort()
    }

    this.safeEmit(record, {
      projectId: leadId,
      presetName: record.preset.name,
      stage: 'cancelled',
      percent: Math.min(99, record.maxPercent),
      message: 'Cancelled'
    })
  }

  isRunning(leadId: string): boolean {
    return Boolean(this.runs.get(leadId)?.running)
  }

  list(): AutoProgress[] {
    return Array.from(this.runs.values()).map((r) => ({ ...r.progress }))
  }

  forget(leadId: string): void {
    const record = this.runs.get(leadId)
    if (!record) return
    const controller = record.controller
    record.running = false
    record.controller = null
    record.token = this.nextToken++
    this.runs.delete(leadId)
    if (controller && !controller.signal.aborted) {
      controller.abort()
    }
  }

  private async executeRun(record: RunRecord, token: number, signal: AbortSignal): Promise<void> {
    const { leadId, preset } = record
    const pollMs = Math.max(0, this.deps.pollMs ?? 1000)

    try {
      // 1. Download stage
      if (!record.completedStages.has('download')) {
        await this.runDownloadStage(leadId, token, signal, pollMs)
        if (!this.isTokenActive(leadId, token, signal)) return
        record.completedStages.add('download')
      }

      // 2. Analysis stage
      if (!record.completedStages.has('analysis')) {
        const group = this.findGroup(leadId)
        if (!group) {
          this.emitTerminal(leadId, token, 'cancelled', 'Project removed')
          return
        }
        const clips = groupClips(group).filter((c) => c.includeInProject !== false)
        if (clips.length === 0) {
          throw new Error('No ready clips available for analysis.')
        }

        this.emitStageProgress(leadId, token, signal, 'analysis', 0, 'Analyzing clips...')
        await raceWithAbort(
          this.deps.analyze({
            projectId: leadId,
            clips,
            targetDurationSec: preset.targetDurationSec,
            onProgress: (pct, msg) => {
              this.emitStageProgress(leadId, token, signal, 'analysis', pct, msg || 'Analyzing clips...')
            }
          }),
          signal
        )
        if (!this.isTokenActive(leadId, token, signal)) return
        this.emitStageProgress(leadId, token, signal, 'analysis', 100, 'Analysis complete')
        record.completedStages.add('analysis')
      }

      // 3. Script stage
      if (!record.completedStages.has('script')) {
        this.emitStageProgress(leadId, token, signal, 'script', 0, 'Writing script...')
        const script = await raceWithAbort(
          this.deps.writeScript({
            projectId: leadId,
            hookType: preset.hookType,
            language: preset.language
          }),
          signal
        )
        if (!this.isTokenActive(leadId, token, signal)) return

        const text = (script?.fullText || '').trim()
        if (!text) {
          throw new Error('Script generation returned empty text.')
        }
        record.scriptText = text
        this.emitStageProgress(leadId, token, signal, 'script', 100, 'Script ready')
        record.completedStages.add('script')
      }

      // 4. Voice stage
      if (!record.completedStages.has('voice')) {
        const group = this.findGroup(leadId)
        if (!group) {
          this.emitTerminal(leadId, token, 'cancelled', 'Project removed')
          return
        }
        const voiceId = group.lead.voiceId?.trim() || preset.voiceId?.trim() || ''
        if (!voiceId) {
          throw new Error(`Pick a voice for ${group.name} or save one in the preset.`)
        }
        const text = (record.scriptText || '').trim()
        if (!text) {
          throw new Error('Script text is missing for voice generation.')
        }

        this.emitStageProgress(leadId, token, signal, 'voice', 0, 'Generating voiceover...')
        await raceWithAbort(
          this.deps.generateVoice({
            projectId: leadId,
            text,
            voiceId,
            signal,
            onProgress: (pct, msg) => {
              this.emitStageProgress(leadId, token, signal, 'voice', pct, msg || 'Generating voiceover...')
            }
          }),
          signal
        )
        if (!this.isTokenActive(leadId, token, signal)) return
        this.emitStageProgress(leadId, token, signal, 'voice', 100, 'Voiceover ready')
        record.completedStages.add('voice')
      }

      // 5. Render stage
      if (!record.completedStages.has('render')) {
        this.emitStageProgress(leadId, token, signal, 'render', 0, 'Rendering video...')
        const rendered = await raceWithAbort(
          this.deps.render({
            projectId: leadId,
            signal,
            onProgress: (pct, msg) => {
              this.emitStageProgress(leadId, token, signal, 'render', pct, msg || 'Rendering video...')
            }
          }),
          signal
        )
        if (!this.isTokenActive(leadId, token, signal)) return
        record.completedStages.add('render')
        this.emitTerminal(leadId, token, 'done', 'Video ready', rendered.outputPath)
      }
    } catch (err: unknown) {
      if (err instanceof RunCancelledError || !this.isTokenActive(leadId, token, signal)) {
        return
      }
      this.emitTerminal(leadId, token, 'error', cleanErrorMessage(err))
    }
  }

  private async runDownloadStage(
    leadId: string,
    token: number,
    signal: AbortSignal,
    pollMs: number
  ): Promise<void> {
    while (true) {
      if (!this.isTokenActive(leadId, token, signal)) {
        throw new RunCancelledError()
      }

      const group = this.findGroup(leadId)
      if (!group) {
        this.emitTerminal(leadId, token, 'cancelled', 'Project removed')
        throw new RunCancelledError()
      }

      const videos = group.videos
      const pending = videos.some(
        (v) => v.status === 'queued' || v.status === 'downloading' || v.status === 'analyzing'
      )

      const avgPct =
        videos.length === 0
          ? 0
          : videos.reduce((sum, v) => {
              if (v.status === 'ready') return sum + 100
              const p = Number.isFinite(v.progress) ? Math.min(100, Math.max(0, v.progress)) : 0
              return sum + p
            }, 0) / videos.length

      if (!pending) {
        const readyCount = videos.filter((v) => v.status === 'ready').length
        if (readyCount > 0) {
          this.emitStageProgress(leadId, token, signal, 'download', 100, 'Downloads ready')
          return
        }
        const firstErr =
          videos.find((v) => v.errorMsg && v.errorMsg.trim())?.errorMsg?.trim() ||
          'Download failed for all videos in this project.'
        throw new Error(firstErr)
      }

      const readyCount = videos.filter((v) => v.status === 'ready').length
      this.emitStageProgress(
        leadId,
        token,
        signal,
        'download',
        avgPct,
        `Waiting for downloads (${readyCount}/${videos.length} ready)...`
      )

      await sleepAbortable(pollMs, signal)
    }
  }
}
