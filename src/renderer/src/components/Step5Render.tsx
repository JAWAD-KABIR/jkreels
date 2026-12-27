import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Film,
  FolderOpen,
  Mic,
  Music,
  Play,
  RefreshCw,
  Search,
  Square,
  Volume2,
  X
} from 'lucide-react'
import {
  AnalysisManifest,
  GeneratedViralScript,
  ProjectItem,
  Voice
} from '../types'
import { SavePresetButton } from './SavePresetButton'

interface Step5RenderProps {
  project: ProjectItem | null
  manifest: AnalysisManifest | null
  script: GeneratedViralScript | null
  onUpdateProject: (id: string, updates: Partial<ProjectItem>) => void
  onBeforeJob: () => Promise<void> // saves pending edits first
  onCloned: () => void
  presetNames: string[]
  onSavePreset: (name: string) => Promise<void>
}

interface ActiveJobState {
  projectId: string
  startedAt: number
  percent: number
  message: string
}

function cleanIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

function fileBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/)
  return parts[parts.length - 1] || filePath
}

function formatDuration(sec?: number): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '0.0s'
  const mins = Math.floor(sec / 60)
  const rem = sec - mins * 60
  if (mins > 0) {
    return `${mins}m ${rem.toFixed(1)}s`
  }
  return `${rem.toFixed(1)}s`
}

function buildMediaSrc(filePath: string, cacheBust: number): string {
  return `media://video?path=${encodeURIComponent(filePath)}&t=${cacheBust}`
}

export const Step5Render: React.FC<Step5RenderProps> = ({
  project,
  manifest,
  script,
  onUpdateProject,
  onBeforeJob,
  onCloned,
  presetNames,
  onSavePreset
}) => {
  const currentProjectId = project?.id ?? null
  const currentProjectIdRef = useRef<string | null>(currentProjectId)
  currentProjectIdRef.current = currentProjectId

  // Voice library state (shared across projects)
  const [voices, setVoices] = useState<Voice[]>([])
  const [loadingVoices, setLoadingVoices] = useState(false)
  const [voiceListWarnings, setVoiceListWarnings] = useState<string[]>([])
  const [voiceListError, setVoiceListError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [providerFilter, setProviderFilter] = useState('all')
  const [genderFilter, setGenderFilter] = useState('all')

  // Clone voice state
  const [cloneName, setCloneName] = useState('')
  const [cloning, setCloning] = useState(false)
  const [cloneError, setCloneError] = useState<string | null>(null)
  const [cloneSuccess, setCloneSuccess] = useState<string | null>(null)

  // Single-job locks & progress (persists while hidden, tracks which project started it)
  const [voiceJobs, setVoiceJobs] = useState<Record<string, ActiveJobState>>({})
  const voiceJob = (currentProjectId && voiceJobs[currentProjectId]) || null
  const [renderJobs, setRenderJobs] = useState<Record<string, ActiveJobState>>({})
  const renderJob = (currentProjectId && renderJobs[currentProjectId]) || null
  const voiceJobRef = useRef<ActiveJobState | null>(null)
  const renderJobRef = useRef<ActiveJobState | null>(null)
  voiceJobRef.current = voiceJob
  renderJobRef.current = renderJob

  // Per-project display state (reset when project.id changes)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [lastRenderInfo, setLastRenderInfo] = useState<{
    projectId: string
    outputPath: string
    durationSec: number
    encoder: string
  } | null>(null)
  const [audioCacheBust, setAudioCacheBust] = useState<number>(() => Date.now())
  const [videoCacheBust, setVideoCacheBust] = useState<number>(() => Date.now())

  // Elapsed timer tick
  const [nowTs, setNowTs] = useState<number>(() => Date.now())

  // Media preview & playback coordination
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null)
  const voicePlayerRef = useRef<HTMLAudioElement | null>(null)
  const renderPlayerRef = useRef<HTMLVideoElement | null>(null)

  const pausePreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause()
      previewAudioRef.current.currentTime = 0
      previewAudioRef.current = null
    }
    setPlayingPreviewId(null)
  }

  const pauseVoicePlayer = () => {
    if (voicePlayerRef.current && !voicePlayerRef.current.paused) {
      voicePlayerRef.current.pause()
    }
  }

  const pauseRenderPlayer = () => {
    if (renderPlayerRef.current && !renderPlayerRef.current.paused) {
      renderPlayerRef.current.pause()
    }
  }

  // Subscribe to IPC progress listeners once and clean up on unmount
  useEffect(() => {
    const unsubVoice = window.jkreels.voice.onProgress((p) => {
      setVoiceJobs((prev) => {
        const job = prev[p.projectId]
        if (!job) return prev
        const percent = Math.max(0, Math.min(100, Math.round(p.percent)))
        return { ...prev, [p.projectId]: { ...job, percent, message: p.message || job.message } }
      })
    })

    const unsubRender = window.jkreels.render.onProgress((p) => {
      setRenderJobs((prev) => {
        const job = prev[p.projectId]
        if (!job) return prev
        const percent = Math.max(0, Math.min(100, Math.round(p.percent)))
        return { ...prev, [p.projectId]: { ...job, percent, message: p.message || job.message } }
      })
    })

    return () => {
      unsubVoice()
      unsubRender()
      if (previewAudioRef.current) {
        previewAudioRef.current.pause()
        previewAudioRef.current = null
      }
    }
  }, [])

  // Live elapsed seconds ticker while either job is running
  useEffect(() => {
    if (!voiceJob && !renderJob) return
    setNowTs(Date.now())
    const timer = window.setInterval(() => {
      setNowTs(Date.now())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [Boolean(voiceJob), Boolean(renderJob)])

  // Reset per-project display state when switching projects
  useEffect(() => {
    setVoiceError(null)
    setRenderError(null)
    setCloneError(null)
    setCloneSuccess(null)
    setAudioCacheBust(Date.now())
    setVideoCacheBust(Date.now())
    pausePreviewAudio()
    pauseVoicePlayer()
    pauseRenderPlayer()
  }, [currentProjectId])

  // Bump cache-busters when underlying file paths change
  useEffect(() => {
    if (project?.voicePath) {
      setAudioCacheBust(Date.now())
    }
  }, [project?.voicePath, project?.voiceScriptText, project?.voiceDurationSec])

  useEffect(() => {
    if (project?.lastRenderPath) {
      setVideoCacheBust(Date.now())
    }
  }, [project?.lastRenderPath])

  const providerOptions = useMemo(() => {
    const set = new Set<string>()
    for (const v of voices) {
      if (v.provider) set.add(v.provider)
    }
    return Array.from(set).sort()
  }, [voices])

  const genderOptions = useMemo(() => {
    const set = new Set<string>()
    for (const v of voices) {
      if (v.gender) set.add(v.gender)
    }
    return Array.from(set).sort()
  }, [voices])

  const filteredVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return voices.filter((v) => {
      if (providerFilter !== 'all' && v.provider !== providerFilter) return false
      if (genderFilter !== 'all' && v.gender !== genderFilter) return false
      if (!q) return true
      return (
        v.name.toLowerCase().includes(q) ||
        v.id.toLowerCase().includes(q) ||
        v.accent.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.provider.toLowerCase().includes(q)
      )
    })
  }, [voices, searchQuery, providerFilter, genderFilter])

  const visibleVoices = useMemo(() => filteredVoices.slice(0, 100), [filteredVoices])
  const hiddenVoiceCount = Math.max(0, filteredVoices.length - 100)

  const selectedVoiceObj = useMemo(() => {
    if (!project?.voiceId) return null
    return voices.find((v) => v.id === project.voiceId) || null
  }, [voices, project?.voiceId])

  if (!project) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-slate-400">
        <div className="rounded-xl border border-slate-800 bg-[#121724] px-6 py-5 text-center">
          Run Steps 1 to 4 first.
        </div>
      </div>
    )
  }

  const scriptText = (script?.fullText || '').trim()
  const scriptWordCount =
    script?.totalWords ?? (scriptText ? scriptText.split(/\s+/).filter(Boolean).length : 0)
  const hasFootage = Boolean(manifest && manifest.keptSegments.length > 0)
  const hasScript = scriptText.length > 0
  const hasVoice = Boolean(project.voicePath)
  const hasMusic = Boolean(project.bgmPath)

  const scriptChangedSinceVoice =
    hasVoice &&
    hasScript &&
    typeof project.voiceScriptText === 'string' &&
    project.voiceScriptText.trim() !== scriptText

  const voiceVolumePct = Math.round((project.voiceVolume ?? 1) * 100)
  const bgmVolumePct = Math.round((project.bgmVolume ?? 0.3) * 100)
  const originalVolumePct = Math.round((project.originalVolume ?? 0.2) * 100)

  const voiceRunningForThis = Boolean(voiceJob)
  const renderRunningForThis = Boolean(renderJob)

  const voiceElapsedSec = voiceRunningForThis && voiceJob
    ? Math.max(0, Math.floor((nowTs - voiceJob.startedAt) / 1000))
    : 0
  const renderElapsedSec = renderRunningForThis && renderJob
    ? Math.max(0, Math.floor((nowTs - renderJob.startedAt) / 1000))
    : 0

  const activeRenderPath = project.lastRenderPath || (lastRenderInfo?.projectId === project.id ? lastRenderInfo.outputPath : '')
  const activeRenderEncoder = lastRenderInfo?.outputPath === activeRenderPath ? lastRenderInfo.encoder : undefined

  const handleLoadVoices = async () => {
    setLoadingVoices(true)
    setVoiceListError(null)
    setVoiceListWarnings([])
    try {
      const res = await window.jkreels.voice.list()
      setVoices(res.voices || [])
      setVoiceListWarnings(res.warnings || [])
    } catch (err: unknown) {
      setVoiceListError(cleanIpcError(err))
    } finally {
      setLoadingVoices(false)
    }
  }

  const handleTogglePreview = (voice: Voice) => {
    if (!voice.previewUrl) return
    if (playingPreviewId === voice.id) {
      pausePreviewAudio()
      return
    }

    pausePreviewAudio()
    pauseVoicePlayer()
    pauseRenderPlayer()

    const audio = new Audio(voice.previewUrl)
    previewAudioRef.current = audio
    setPlayingPreviewId(voice.id)

    audio.onended = () => {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null
        setPlayingPreviewId(null)
      }
    }
    audio.onerror = () => {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null
        setPlayingPreviewId(null)
      }
    }
    audio.play().catch(() => {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null
        setPlayingPreviewId(null)
      }
    })
  }

  const handleSelectVoice = (voice: Voice) => {
    onUpdateProject(project.id, {
      voiceId: voice.id,
      voiceName: voice.name,
      voicePicked: true
    })
  }

  const handleCloneVoice = async () => {
    const trimmed = cloneName.trim()
    if (!trimmed) {
      setCloneError('Enter a name for the cloned voice first.')
      return
    }
    setCloning(true)
    setCloneError(null)
    setCloneSuccess(null)
    const startedProjectId = project.id
    try {
      const res = await window.jkreels.voice.clone({ name: trimmed })
      if (!res) {
        return
      }
      const clonedVoice: Voice = {
        id: res.voiceId,
        name: trimmed,
        provider: 'clone',
        gender: '',
        accent: '',
        description: 'Cloned voice',
        previewUrl: ''
      }
      setVoices((prev) => [clonedVoice, ...prev.filter((v) => v.id !== clonedVoice.id)])
      onUpdateProject(startedProjectId, {
        voiceId: res.voiceId,
        voiceName: trimmed,
        voicePicked: true
      })
      onCloned()
      setCloneName('')
      setCloneSuccess(`Cloned voice "${trimmed}" created and selected.`)
    } catch (err: unknown) {
      setCloneError(cleanIpcError(err))
    } finally {
      setCloning(false)
    }
  }

  const handleGenerateVoice = async () => {
    if (voiceJobRef.current) return
    if (!hasScript || !project.voiceId) return

    const startedProjectId = project.id
    const startedText = scriptText
    const startedVoiceId = project.voiceId

    setVoiceError(null)
    pausePreviewAudio()
    pauseVoicePlayer()

    const job: ActiveJobState = {
      projectId: startedProjectId,
      startedAt: Date.now(),
      percent: 0,
      message: 'Starting voice generation...'
    }
    setVoiceJobs((prev) => ({ ...prev, [startedProjectId]: job }))

    try {
      await onBeforeJob()
      const res = await window.jkreels.voice.generate({
        projectId: startedProjectId,
        text: startedText,
        voiceId: startedVoiceId
      })
      onUpdateProject(startedProjectId, {
        voicePath: res.path,
        voiceScriptText: startedText,
        voiceDurationSec: res.durationSec
      })
      if (currentProjectIdRef.current === startedProjectId) {
        setAudioCacheBust(Date.now())
      }
    } catch (err: unknown) {
      if (currentProjectIdRef.current === startedProjectId) {
        setVoiceError(cleanIpcError(err))
      }
    } finally {
      setVoiceJobs(({ [startedProjectId]: _, ...rest }) => rest)
    }
  }

  const handleCancelVoice = async () => {
    try {
      await window.jkreels.voice.cancel(project.id)
    } catch {
      // Ignore cancel error
    }
  }

  const handlePickMusic = async () => {
    try {
      const picked = await window.jkreels.render.pickMusic()
      if (picked) {
        onUpdateProject(project.id, { bgmPath: picked })
      }
    } catch (err: unknown) {
      setRenderError(cleanIpcError(err))
    }
  }

  const handleRemoveMusic = () => {
    onUpdateProject(project.id, { bgmPath: undefined })
  }

  const handleStartRender = async () => {
    if (renderJobRef.current) return
    if (!manifest) return

    const startedProjectId = project.id
    setRenderError(null)
    pausePreviewAudio()
    pauseVoicePlayer()
    pauseRenderPlayer()

    const job: ActiveJobState = {
      projectId: startedProjectId,
      startedAt: Date.now(),
      percent: 0,
      message: 'Preparing render...'
    }
    setRenderJobs((prev) => ({ ...prev, [startedProjectId]: job }))

    try {
      await onBeforeJob()
      const res = await window.jkreels.render.start({ projectId: startedProjectId })
      onUpdateProject(startedProjectId, { lastRenderPath: res.outputPath })
      setLastRenderInfo({
        projectId: startedProjectId,
        outputPath: res.outputPath,
        durationSec: res.durationSec,
        encoder: res.encoder
      })
      if (currentProjectIdRef.current === startedProjectId) {
        setVideoCacheBust(Date.now())
      }
    } catch (err: unknown) {
      if (currentProjectIdRef.current === startedProjectId) {
        setRenderError(cleanIpcError(err))
      }
    } finally {
      setRenderJobs(({ [startedProjectId]: _, ...rest }) => rest)
    }
  }

  const handleCancelRender = async () => {
    try {
      await window.jkreels.render.cancel(project.id)
    } catch {
      // Ignore cancel error
    }
  }

  const handleShowInFolder = async (filePath: string) => {
    try {
      await window.jkreels.render.showInFolder(filePath)
    } catch (err: unknown) {
      setRenderError(cleanIpcError(err))
    }
  }

  return (
    <div className="h-full overflow-y-auto p-4 text-xs text-slate-100">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        {/* 1. Checklist */}
        <div className="rounded-xl border border-slate-800 bg-[#121724] p-4">
          <h3 className="mb-3 text-sm font-semibold text-white">1. Readiness Checklist</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0a0e17] px-3 py-2">
              <div className="flex items-center gap-2">
                <Film className="h-3.5 w-3.5 text-indigo-400" />
                <div>
                  <div className="font-medium text-slate-200">Footage</div>
                  <div className="text-[11px] text-slate-400">
                    {hasFootage && manifest
                      ? `${manifest.keptSegments.length} cuts • ${formatDuration(manifest.finalActiveDurationSec)}`
                      : 'No analyzed clips'}
                  </div>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  hasFootage
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {hasFootage ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                {hasFootage ? 'Ready' : 'Missing'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0a0e17] px-3 py-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-3.5 w-3.5 text-indigo-400" />
                <div>
                  <div className="font-medium text-slate-200">Script</div>
                  <div className="text-[11px] text-slate-400">
                    {hasScript ? `${scriptWordCount} words` : 'No script generated'}
                  </div>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  hasScript
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {hasScript ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                {hasScript ? 'Ready' : 'Missing'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0a0e17] px-3 py-2">
              <div className="flex items-center gap-2">
                <Mic className="h-3.5 w-3.5 text-indigo-400" />
                <div>
                  <div className="font-medium text-slate-200">Voice</div>
                  <div className="text-[11px] text-slate-400">
                    {hasVoice
                      ? `${project.voiceName || project.voiceId || 'Generated'} • ${formatDuration(project.voiceDurationSec)}`
                      : 'Not generated yet'}
                  </div>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  hasVoice
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {hasVoice ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                {hasVoice ? 'Ready' : 'Missing'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0a0e17] px-3 py-2">
              <div className="flex items-center gap-2">
                <Music className="h-3.5 w-3.5 text-indigo-400" />
                <div>
                  <div className="font-medium text-slate-200">Music (optional)</div>
                  <div className="max-w-[160px] truncate text-[11px] text-slate-400">
                    {hasMusic && project.bgmPath ? fileBasename(project.bgmPath) : 'None selected'}
                  </div>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  hasMusic
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-700/60 text-slate-300'
                }`}
              >
                {hasMusic ? <Check className="h-3 w-3" /> : null}
                {hasMusic ? 'Ready' : 'Missing'}
              </span>
            </div>
          </div>
        </div>

        {/* 2. Voiceover */}
        <div className="rounded-xl border border-slate-800 bg-[#121724] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">2. Voiceover (AI33.pro)</h3>
              <p className="text-[11px] text-slate-400">
                Choose a voice from your AI33 library or clone a custom voice, then generate narration.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadVoices}
              disabled={loadingVoices}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/60 bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/35 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingVoices ? 'animate-spin' : ''}`} />
              {loadingVoices ? 'Loading Voices...' : 'Load Voices'}
            </button>
          </div>

          {voiceListError && (
            <div className="mb-3 rounded-lg border border-rose-500/60 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {voiceListError}
            </div>
          )}

          {voiceListWarnings.length > 0 && (
            <div className="mb-3 rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
              {voiceListWarnings.join(' • ')}
            </div>
          )}

          {/* Selected voice pinned bar */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/40 bg-indigo-950/25 px-3 py-2">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                Selected Voice
              </span>
              <div className="text-xs font-semibold text-white">
                {project.voiceId
                  ? `${project.voiceName || selectedVoiceObj?.name || project.voiceId}`
                  : 'None selected'}
              </div>
              {project.voiceId && (
                <div className="text-[10px] text-slate-400">
                  ID: {project.voiceId}
                  {selectedVoiceObj?.provider ? ` • ${selectedVoiceObj.provider}` : ''}
                  {selectedVoiceObj?.accent ? ` • ${selectedVoiceObj.accent}` : ''}
                </div>
              )}
            </div>
            {selectedVoiceObj?.previewUrl && (
              <button
                type="button"
                onClick={() => handleTogglePreview(selectedVoiceObj)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0a0e17] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-indigo-500/60"
              >
                {playingPreviewId === selectedVoiceObj.id ? (
                  <>
                    <Square className="h-3 w-3 text-rose-400" />
                    Stop
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3 text-indigo-400" />
                    Preview
                  </>
                )}
              </button>
            )}
          </div>

          {/* Search & Filters */}
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search voices by name, accent, or description..."
                className="w-full rounded-lg border border-slate-700 bg-[#0a0e17] py-1.5 pl-8 pr-3 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Providers</option>
              {providerOptions.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>

            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Genders</option>
              {genderOptions.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          {/* Voice list */}
          <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border border-slate-800 bg-[#0a0e17] p-2">
            {voices.length === 0 ? (
              <div className="py-6 text-center text-slate-400">
                Click &quot;Load Voices&quot; to fetch your cloned, ElevenLabs and MiniMax voices.
              </div>
            ) : visibleVoices.length === 0 ? (
              <div className="py-6 text-center text-slate-400">
                No voices match your search or filters.
              </div>
            ) : (
              visibleVoices.map((voice) => {
                const isSelected = project.voiceId === voice.id
                const isPlaying = playingPreviewId === voice.id
                return (
                  <div
                    key={voice.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                      isSelected
                        ? 'border-indigo-500/70 bg-indigo-950/35'
                        : 'border-slate-800/80 bg-[#121724] hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold text-white">{voice.name}</span>
                        {voice.provider && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {voice.provider}
                          </span>
                        )}
                        {voice.gender && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            {voice.gender}
                          </span>
                        )}
                        {voice.accent && (
                          <span className="text-[10px] text-slate-400">{voice.accent}</span>
                        )}
                      </div>
                      {voice.description && (
                        <div className="truncate text-[11px] text-slate-400">
                          {voice.description}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {voice.previewUrl && (
                        <button
                          type="button"
                          onClick={() => handleTogglePreview(voice)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0a0e17] px-2 py-1 text-[11px] text-slate-200 hover:border-indigo-500/60"
                        >
                          {isPlaying ? (
                            <>
                              <Square className="h-3 w-3 text-rose-400" />
                              Stop
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3 text-indigo-400" />
                              Preview
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectVoice(voice)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          isSelected
                            ? 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                            : 'bg-indigo-600 text-white hover:bg-indigo-500'
                        }`}
                      >
                        {isSelected ? 'Selected' : 'Select'}
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {hiddenVoiceCount > 0 && (
            <p className="mt-1.5 text-[11px] text-slate-400">
              Showing 100 of {filteredVoices.length} voices ({hiddenVoiceCount} hidden — refine search or filters).
            </p>
          )}

          {/* Clone Voice */}
          <div className="mt-4 rounded-lg border border-slate-800 bg-[#0a0e17] p-3">
            <div className="mb-2 text-[11px] font-semibold text-slate-300">Clone Voice (max 10 MB sample)</div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                maxLength={60}
                value={cloneName}
                onChange={(e) => setCloneName(e.target.value)}
                placeholder="New cloned voice name..."
                className="min-w-[180px] flex-1 rounded-md border border-slate-700 bg-[#121724] px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCloneVoice}
                disabled={cloning || !cloneName.trim()}
                className="rounded-md border border-indigo-500/60 bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/35 disabled:opacity-40"
              >
                {cloning ? 'Cloning...' : 'Clone Voice'}
              </button>
            </div>
            {cloneError && (
              <div className="mt-2 rounded border border-rose-500/60 bg-rose-950/50 px-2.5 py-1.5 text-[11px] text-rose-200">
                {cloneError}
              </div>
            )}
            {cloneSuccess && (
              <div className="mt-2 rounded border border-emerald-500/50 bg-emerald-950/40 px-2.5 py-1.5 text-[11px] text-emerald-200">
                {cloneSuccess}
              </div>
            )}
          </div>

          {/* Generate Voice Action */}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleGenerateVoice}
              disabled={!hasScript || !project.voiceId || Boolean(voiceJob)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Mic className="h-3.5 w-3.5" />
              {voiceRunningForThis ? 'Generating Voice...' : 'Generate Voice'}
            </button>
            <span className="text-[11px] text-slate-400">
              {scriptText.length} characters • uses AI33 credits
            </span>
          </div>

          {/* Voice progress */}
          {voiceRunningForThis && voiceJob && (
            <div className="mt-3 rounded-lg border border-indigo-500/40 bg-[#0a0e17] p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-medium text-indigo-200">{voiceJob.message}</span>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-slate-400">
                    {voiceJob.percent}% • {voiceElapsedSec}s
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelVoice}
                    className="rounded border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    Cancel
                  </button>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                  style={{ width: `${voiceJob.percent}%` }}
                />
              </div>
            </div>
          )}

          {voiceError && (
            <div className="mt-3 rounded-lg border border-rose-500/60 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {voiceError}
            </div>
          )}

          {scriptChangedSinceVoice && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              Script changed, generate the voice again
            </div>
          )}

          {/* Generated voiceover player */}
          {project.voicePath && (
            <div className="mt-3 rounded-lg border border-emerald-500/30 bg-[#0a0e17] p-3">
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-emerald-300">
                  Generated Voiceover ({project.voiceName || project.voiceId || 'Saved'})
                </span>
                <span className="text-slate-400">
                  Duration: {formatDuration(project.voiceDurationSec)}
                </span>
              </div>
              <audio
                ref={voicePlayerRef}
                controls
                onPlay={() => {
                  pausePreviewAudio()
                  pauseRenderPlayer()
                }}
                src={buildMediaSrc(project.voicePath, audioCacheBust)}
                className="h-9 w-full"
              />
            </div>
          )}
        </div>

        {/* 3. Audio Mix */}
        <div className="rounded-xl border border-slate-800 bg-[#121724] p-4">
          <div className="mb-3 flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-white">3. Audio Mix</h3>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-300">Voiceover Volume (played at 1.07x)</span>
                <span className="font-mono text-indigo-300">{voiceVolumePct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                step={1}
                value={voiceVolumePct}
                onChange={(e) =>
                  onUpdateProject(project.id, {
                    voiceVolume: Math.round(Number(e.target.value)) / 100
                  })
                }
                className="w-full accent-indigo-500"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-300">Background Music Volume</span>
                <span className="font-mono text-indigo-300">{bgmVolumePct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={bgmVolumePct}
                onChange={(e) =>
                  onUpdateProject(project.id, {
                    bgmVolume: Math.round(Number(e.target.value)) / 100
                  })
                }
                className="w-full accent-indigo-500"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-300">Original Clip Sound (ASMR / Ambient)</span>
                <span className="font-mono text-indigo-300">
                  {originalVolumePct === 0 ? 'Muted (0%)' : `${originalVolumePct}%`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={originalVolumePct}
                onChange={(e) =>
                  onUpdateProject(project.id, {
                    originalVolume: Math.round(Number(e.target.value)) / 100
                  })
                }
                className="w-full accent-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0a0e17] px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Background Music File
                </div>
                <div className="truncate text-xs text-slate-200">
                  {project.bgmPath ? fileBasename(project.bgmPath) : 'No background music selected'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePickMusic}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <Music className="h-3.5 w-3.5" />
                  Choose Music
                </button>
                {project.bgmPath && (
                  <button
                    type="button"
                    onClick={handleRemoveMusic}
                    className="rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 4. Render */}
        <div className="rounded-xl border border-slate-800 bg-[#121724] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">4. Render Final Video</h3>
              <p className="text-[11px] text-slate-400">
                Exports 1080x1920 30fps MP4 with captions, masking, filters, and mixed audio.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
            {activeRenderPath && (
              <SavePresetButton key={project.id} existingNames={presetNames} onSave={onSavePreset} />
            )}
            <button
              type="button"
              onClick={handleStartRender}
              disabled={!manifest || Boolean(renderJob)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Film className="h-3.5 w-3.5" />
              {renderRunningForThis
                ? 'Rendering...'
                : hasVoice
                  ? 'Render Video'
                  : 'Render without voiceover'}
            </button>
            </div>
          </div>

          {renderRunningForThis && renderJob && (
            <div className="mb-3 rounded-lg border border-emerald-500/40 bg-[#0a0e17] p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-medium text-emerald-200">{renderJob.message}</span>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-slate-400">
                    {renderJob.percent}% • {renderElapsedSec}s
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelRender}
                    className="rounded border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    Cancel
                  </button>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${renderJob.percent}%` }}
                />
              </div>
            </div>
          )}

          {renderError && (
            <div className="mb-3 rounded-lg border border-rose-500/60 bg-rose-950/50 px-3 py-2 whitespace-pre-wrap break-words text-xs text-rose-200">
              {renderError}
            </div>
          )}

          {activeRenderPath && (
            <div className="rounded-lg border border-emerald-500/40 bg-[#0a0e17] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-emerald-300">Rendered MP4 Ready</span>
                    {activeRenderEncoder && (
                      <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] text-indigo-200">
                        {activeRenderEncoder}
                      </span>
                    )}
                    {lastRenderInfo?.outputPath === activeRenderPath && (
                      <span className="text-[11px] text-slate-400">
                        {formatDuration(lastRenderInfo.durationSec)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                    {activeRenderPath}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleShowInFolder(activeRenderPath)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Show in Folder
                </button>
              </div>

              <div className="flex justify-center">
                <video
                  ref={renderPlayerRef}
                  controls
                  onPlay={() => {
                    pausePreviewAudio()
                    pauseVoicePlayer()
                  }}
                  src={buildMediaSrc(activeRenderPath, videoCacheBust)}
                  className="max-h-[460px] rounded-lg border border-slate-800 bg-black"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
