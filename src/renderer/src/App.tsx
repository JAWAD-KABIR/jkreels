import React, { useState, useEffect, useRef } from 'react'
import { TopStepper, StepId } from './components/TopStepper'
import { Banner } from './components/Banner'
import { SettingsModal } from './components/SettingsModal'
import { StatusBar } from './components/StatusBar'
import { ProjectQueuePanel } from './components/ProjectQueuePanel'
import { ClonedVoicesPanel } from './components/ClonedVoicesPanel'
import { MusicLibraryPanel } from './components/MusicLibraryPanel'
import { PresetPanel } from './components/PresetPanel'
import { StyleMaskPanel } from './components/StyleMaskPanel'
import { PreviewTrimmerPanel } from './components/PreviewTrimmerPanel'
import { Step2HookSelector } from './components/Step2HookSelector'
import { Step4ViralScript } from './components/Step4ViralScript'
import { drawVideoFrame } from './lib/canvas-draw'
import { Step5Render } from './components/Step5Render'
import {
  AutoProgress,
  Preset,
  Voice,
  BinaryStatus,
  GpuProbeResult,
  ProjectItem,
  DownloadProgressPayload,
  CaptionStyle,
  BackgroundAnalysisProgress,
  DownloadedClip,
  HookType,
  ScriptLanguageCode,
  SUPPORTED_SCRIPT_LANGUAGES,
  GeneratedViralScript,
  StudioSettings
} from '../../shared/types'
import { groupClips, groupProjects } from '../../shared/projectGroups'

const RUNNING_STAGES = [
  'scanning_visual_motion',
  'compacting_to_duration',
  'extracting_kept_frames',
  'vision_analysis'
]

const IDLE: BackgroundAnalysisProgress = {
  stage: 'idle',
  stepIndex: 0,
  totalSteps: 4,
  percent: 0,
  message: ''
}

/** Electron prefixes errors from the main process with plumbing text. */
const cleanError = (err: any): string =>
  String(err?.message || err || 'Unknown error').replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, '')

export const App: React.FC = () => {
  const [currentStep, setCurrentStep] = useState<StepId>(1)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [binaries, setBinaries] = useState<BinaryStatus | null>(null)
  const [gpuInfo, setGpuInfo] = useState<GpuProbeResult | null>(null)
  const [exportsDir, setExportsDir] = useState<string>('')
  const [studioSettings, setStudioSettings] = useState<StudioSettings | null>(null)
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)
  const [presets, setPresets] = useState<Preset[]>([])
  const [autoByProject, setAutoByProject] = useState<Record<string, AutoProgress>>({})
  // A voice picked before any project exists is used for the next one
  const [pendingVoice, setPendingVoice] = useState<Voice | null>(null)
  const [voicesReloadKey, setVoicesReloadKey] = useState(0)
  const ai33KeyRef = useRef<string | null>(null)
  const [isScanningBinaries, setIsScanningBinaries] = useState(false)
  const [isDetectingCaptions, setIsDetectingCaptions] = useState(false)
  const [progressByProject, setProgressByProject] = useState<Record<string, BackgroundAnalysisProgress>>({})

  const videoElementRef = useRef<HTMLVideoElement | null>(null)

  // Edits show instantly, then are saved in one batch. Waiting for the save before showing
  // them made typing jump and drop characters.
  const projectsRef = useRef<ProjectItem[]>([])
  const pendingRef = useRef<Map<string, Partial<ProjectItem>>>(new Map())
  const flushTimerRef = useRef<number | null>(null)

  const applyProjects = (fn: (prev: ProjectItem[]) => ProjectItem[]) => {
    projectsRef.current = fn(projectsRef.current)
    setProjects(projectsRef.current)
  }

  const flushPending = async (): Promise<void> => {
    if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current)
    flushTimerRef.current = null
    const batch = [...pendingRef.current.entries()]
    pendingRef.current.clear()
    await Promise.all(
      batch.map(([id, updates]) =>
        window.jkreels.project.updateProject(id, updates).catch((err) => console.error('Save failed:', err))
      )
    )
  }

  // Initialize data on mount
  useEffect(() => {
    scanBinaries()

    window.jkreels.system.getGpuInfo().then(setGpuInfo).catch(console.error)

    window.jkreels.settings
      .getSettings()
      .then((s) => {
        setStudioSettings(s)
        setExportsDir(s.exportsDir)
      })
      .catch(console.error)

    const unsubSettings = window.jkreels.settings.onSettingsUpdated?.((updated: StudioSettings) => {
      setStudioSettings(updated)
      setExportsDir(updated.exportsDir)
    })

    window.jkreels.project
      .getProjects()
      .then((items) => {
        applyProjects(() => items)
        if (items.length > 0) {
          setActiveProjectId(items[0].id)
        }
      })
      .catch(console.error)

    const unsubProgress = window.jkreels.project.onDownloadProgress(
      (data: DownloadProgressPayload) => {
        applyProjects((prev) =>
          prev.map((p) => {
            if (p.id === data.projectId) {
              return {
                ...p,
                progress: data.progress,
                progressStage: data.stage
              }
            }
            return p
          })
        )
      }
    )

    const unsubProject = window.jkreels.project.onProjectUpdated((updated: ProjectItem) => {
      applyProjects((prev) => {
        // Keep edits that have not been saved yet
        const merged = { ...updated, ...(pendingRef.current.get(updated.id) || {}) }
        return prev.some((p) => p.id === updated.id)
          ? prev.map((p) => (p.id === updated.id ? merged : p))
          : [merged, ...prev]
      })

      setActiveProjectId((curr) => {
        if (!curr) return updated.id
        return curr
      })
    })

    const unsubPipeline = window.jkreels.pipeline.onProgress((p: BackgroundAnalysisProgress) => {
      if (p.projectId) setProgressByProject((prev) => ({ ...prev, [p.projectId!]: p }))
    })

    loadPresets()
    const unsubAuto = window.jkreels.auto.onProgress((p) =>
      setAutoByProject((prev) => ({ ...prev, [p.projectId]: p }))
    )
    window.jkreels.auto
      .list()
      .then((runs) => setAutoByProject((prev) => ({ ...Object.fromEntries(runs.map((r) => [r.projectId, r])), ...prev })))
      .catch(console.error)

    const flushOnExit = () => void flushPending()
    window.addEventListener('beforeunload', flushOnExit)

    return () => {
      window.removeEventListener('beforeunload', flushOnExit)
      unsubProgress()
      unsubProject()
      unsubPipeline()
      unsubAuto()
      if (unsubSettings) unsubSettings()
    }
  }, [])

  // Hidden panels stay mounted, so stop their audio when the step changes
  useEffect(() => {
    document.querySelectorAll<HTMLMediaElement>('video, audio').forEach((v) => v.pause())
  }, [currentStep])

  // Load the cloned voices again when the AI33 key changes
  useEffect(() => {
    if (!studioSettings) return
    const key = JSON.stringify(studioSettings.providers.ai33.keys.map((k) => [k.baseUrl, k.apiKey]))
    if (ai33KeyRef.current !== null && ai33KeyRef.current !== key) setVoicesReloadKey((n) => n + 1)
    ai33KeyRef.current = key
  }, [studioSettings])

  const loadPresets = () => window.jkreels.presets.list().then(setPresets).catch(console.error)

  const scanBinaries = async () => {
    setIsScanningBinaries(true)
    try {
      const status = await window.jkreels.binaries.getBinaryStatus()
      setBinaries(status)
    } catch (err) {
      console.error('Failed to scan binaries:', err)
    } finally {
      setIsScanningBinaries(false)
    }
  }

  const handleUpdateYtDlp = async () => {
    const res = await window.jkreels.binaries.updateYtDlp()
    await scanBinaries()
    if (!res.success) {
      alert(`Update failed: ${res.message}`)
    }
  }

  const handleAddUrls = async (urls: string[]) => {
    try {
      const created = await window.jkreels.project.addUrls(urls)
      applyProjects((prev) => [...created.filter((c) => !prev.some((p) => p.id === c.id)), ...prev])
      const leadId = created[0]?.groupId
      if (leadId) {
        setActiveProjectId(leadId)
        if (pendingVoice) {
          handleUpdateActiveProject(leadId, { voiceId: pendingVoice.id, voiceName: pendingVoice.name, voicePicked: true })
          setPendingVoice(null)
        }
      }
    } catch (err) {
      console.error('Failed to add URLs:', err)
      throw new Error(`Could not add links: ${cleanError(err)}`)
    }
  }

  const handleDeleteProject = async (id: string) => {
    const group = groupProjects(projectsRef.current).find((g) => g.videos.some((v) => v.id === id))
    if (!group) return
    const count = group.videos.length
    if (!confirm(`Delete ${group.name} and its ${count} downloaded video${count > 1 ? 's' : ''}? This cannot be undone.`)) return
    const ids = group.videos.map((v) => v.id)
    for (const vid of ids) {
      pendingRef.current.delete(vid)
      await window.jkreels.project.deleteProject(vid)
    }
    applyProjects((prev) => prev.filter((p) => !ids.includes(p.id)))
    setActiveProjectId((curr) => (curr && ids.includes(curr) ? projectsRef.current[0]?.id || null : curr))
  }

  const handleUpdateActiveProject = (id: string, updates: Partial<ProjectItem>) => {
    applyProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)))
    pendingRef.current.set(id, { ...(pendingRef.current.get(id) || {}), ...updates })
    if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current)
    flushTimerRef.current = window.setTimeout(() => void flushPending(), 250)
  }

  const handleUpdateClips = (updatedClips: DownloadedClip[]) => {
    const opening = updatedClips.find((c) => c.isOpeningClip)
    const openingId = projectsRef.current.find((p) => p.sourcePath === opening?.filePath)?.id
    if (batchProject && openingId && openingId !== batchProject.openingVideoId) {
      handleUpdateActiveProject(batchProject.id, { openingVideoId: openingId })
    }
    for (const clip of updatedClips) {
      const proj = projectsRef.current.find((p) => p.sourcePath === clip.filePath)
      const before = workspaceClips.find((c) => c.id === clip.id)
      if (!proj || JSON.stringify(before) === JSON.stringify(clip)) continue
      handleUpdateActiveProject(proj.id, {
        clips: [clip],
        selectedStart: clip.hookStartSec,
        selectedEnd: clip.hookEndSec
      })
    }
  }

  const activeProject = projects.find((p) => p.id === activeProjectId) || null
  // The selected video's project; its lead video holds the analysis, style, scripts and voice
  const activeGroup = groupProjects(projects).find((g) => g.videos.some((v) => v.id === activeProjectId)) || null
  const batchProject = activeGroup?.lead || null
  const workspaceClips = activeGroup ? groupClips(activeGroup) : []
  const openingVideo = activeGroup?.videos.find((v) => v.sourcePath === workspaceClips.find((c) => c.isOpeningClip)?.filePath)
  // If the lead video failed to download, Step 3 previews another one
  const stylePreview =
    batchProject && !batchProject.mediaUrl && openingVideo
      ? { ...batchProject, mediaUrl: openingVideo.mediaUrl, metadata: openingVideo.metadata }
      : batchProject
  const analysisProgress = (batchProject && progressByProject[batchProject.id]) || IDLE
  const targetDurationSec = batchProject?.targetDurationSec ?? 60
  const scripts = batchProject?.scripts || (batchProject?.script ? [batchProject.script] : [])
  const activeScriptId = batchProject?.activeScriptId || (scripts[scripts.length - 1]?.id || null)

  const handleUpdateStyle = (styleUpdates: Partial<CaptionStyle>) => {
    const current = projectsRef.current.find((p) => p.id === batchProject?.id)
    if (!current) return
    handleUpdateActiveProject(current.id, { style: { ...current.style, ...styleUpdates } })
  }

  const handleAutoDetectCaptions = async () => {
    if (!batchProject) return
    const video = videoElementRef.current
    if (!video || !video.videoWidth) {
      throw new Error('Video source not loaded yet.')
    }

    const offscreen = document.createElement('canvas')
    offscreen.width = 540
    offscreen.height = 960
    const offCtx = offscreen.getContext('2d')
    if (!offCtx) throw new Error('Could not create offscreen canvas context')

    // Same framing as the preview, because the removal box is stored in preview coordinates
    drawVideoFrame(offCtx, video, 540, 960, { ...batchProject.style, removal: undefined })
    const dataUrl = offscreen.toDataURL('image/jpeg', 0.85)

    setIsDetectingCaptions(true)
    try {
      const res = await window.jkreels.ai.detectCaptionArea(dataUrl)
      if (
        res.found &&
        res.x !== undefined &&
        res.y !== undefined &&
        res.w !== undefined &&
        res.h !== undefined
      ) {
        handleUpdateStyle({
          removal: {
            on: true,
            x: res.x,
            y: res.y,
            w: res.w,
            h: res.h,
            amount: batchProject.style.removal?.amount || 24
          }
        })
      } else {
        throw new Error(res.error || 'No burned-in caption text found in current frame.')
      }
    } finally {
      setIsDetectingCaptions(false)
    }
  }

  const handleSelectVoice = (voice: Voice) => {
    if (!batchProject) return setPendingVoice(voice)
    handleUpdateActiveProject(batchProject.id, { voiceId: voice.id, voiceName: voice.name, voicePicked: true })
  }

  const handleSavePreset = async (name: string) => {
    if (!batchProject) throw new Error('No project selected.')
    const script = scripts.find((s) => s.id === activeScriptId)
    await window.jkreels.presets.save({
      name,
      style: batchProject.style,
      targetDurationSec,
      hookType: script?.hookType || batchProject.hookType || 'suspense',
      language: script?.language || batchProject.scriptLanguage || 'en',
      voiceId: batchProject.voiceId,
      voiceName: batchProject.voiceName,
      bgmPath: batchProject.bgmPath,
      voiceVolume: batchProject.voiceVolume ?? 1,
      bgmVolume: batchProject.bgmVolume ?? 0.3,
      originalVolume: batchProject.originalVolume ?? 0.2
    })
    await loadPresets()
  }

  const handleLoadPreset = (preset: Preset) => {
    if (!batchProject) return
    const keepVoice = !preset.voiceId || (batchProject.voiceId && batchProject.voicePicked !== false)
    handleUpdateActiveProject(batchProject.id, {
      style: structuredClone(preset.style),
      targetDurationSec: preset.targetDurationSec,
      hookType: preset.hookType,
      scriptLanguage: preset.language,
      bgmPath: preset.bgmPath,
      voiceVolume: preset.voiceVolume,
      bgmVolume: preset.bgmVolume,
      originalVolume: preset.originalVolume,
      ...(keepVoice ? {} : { voiceId: preset.voiceId, voiceName: preset.voiceName, voicePicked: false })
    })
  }

  const handleApplyPreset = async (preset: Preset) => {
    if (!batchProject) return
    await flushPending()
    await window.jkreels.auto.start({ projectId: batchProject.id, presetId: preset.id })
  }

  const handleDeletePreset = async (preset: Preset) => {
    await window.jkreels.presets.remove(preset.id)
    await loadPresets()
  }

  const cancelAuto = (id: string) => void window.jkreels.auto.cancel(id).catch(console.error)
  const retryAuto = (id: string) =>
    void flushPending()
      .then(() => window.jkreels.auto.retry(id))
      .catch((err) => alert(cleanError(err)))

  const handleChangeTargetDuration = (sec: number) => {
    if (!batchProject) return
    handleUpdateActiveProject(batchProject.id, { targetDurationSec: sec })
  }

  const isAnalyzing = RUNNING_STAGES.includes(analysisProgress.stage)

  const handleConfirmAndStartBackgroundAnalysis = async (targetSec: number) => {
    if (isAnalyzing) return
    const owner = batchProject
    if (!owner) return
    setCurrentStep(3)
    const setProgress = (p: BackgroundAnalysisProgress) =>
      setProgressByProject((prev) => ({ ...prev, [owner.id]: p }))
    const fail = (message: string) => setProgress({ ...IDLE, stage: 'error', message, error: message })

    const clipsToAnalyze = workspaceClips.filter((c) => c.includeInProject !== false)
    if (clipsToAnalyze.length === 0) {
      fail('No ready videos in this project to analyze.')
      return
    }

    setProgress({
      stage: 'scanning_visual_motion',
      stepIndex: 1,
      totalSteps: 4,
      percent: 1,
      message: 'Starting analysis...'
    })
    try {
      await flushPending()
      // The main process saves the result and sends it back as a project update
      await window.jkreels.pipeline.startBackgroundAnalysis({
        projectId: owner.id,
        clips: clipsToAnalyze,
        targetDurationSec: targetSec
      })
    } catch (err: any) {
      console.error('Background analysis failed:', err)
      fail(cleanError(err))
    }
  }

  const effectiveManifest = batchProject?.manifest || null

  const handleSelectScript = (id: string) => {
    if (!batchProject) return
    const found = scripts.find((s) => s.id === id)
    handleUpdateActiveProject(batchProject.id, {
      activeScriptId: id,
      script: found || batchProject.script
    })
  }

  const handleUpdateScriptText = (id: string, fullText: string) => {
    if (!batchProject) return
    const totalWords = fullText.trim() ? fullText.trim().split(/\s+/).length : 0
    const updated = scripts.map((s) => {
      if (s.id !== id) return s
      const wps = s.wordsPerSec || SUPPORTED_SCRIPT_LANGUAGES.find((l) => l.code === s.language)?.wordsPerSec || 3.3
      return { ...s, fullText, totalWords, estimatedDurationSec: Number((totalWords / wps).toFixed(1)) }
    })
    const activeS = updated.find((s) => s.id === id) || null
    handleUpdateActiveProject(batchProject.id, {
      scripts: updated,
      script: activeS || batchProject.script
    })
  }

  // The main process saves each new script and sends the updated project back
  const runScript = async (call: () => Promise<unknown>) => {
    try {
      await flushPending()
      await call()
    } catch (err) {
      throw new Error(cleanError(err))
    }
  }

  const requireManifest = () => {
    if (!effectiveManifest) {
      throw new Error('Analysis is not ready yet. Run Step 2 first and wait for it to finish.')
    }
    // Always save under the project shown on screen
    return { ...effectiveManifest, projectId: batchProject!.id }
  }

  const handleGenerateViralScript = async (hookType: HookType, language: ScriptLanguageCode, customStyle?: string) => {
    const manifest = requireManifest()
    await runScript(() => window.jkreels.script.generateViralScript({ manifest, hookType, language, customStyle }))
  }

  const handleEnhanceScript = async (script: GeneratedViralScript, instruction?: string) => {
    const manifest = requireManifest()
    await runScript(() => window.jkreels.script.enhanceViralScript({ script, manifest, instruction }))
  }

  const handleAdaptLanguage = async (script: GeneratedViralScript, targetLanguage: ScriptLanguageCode) => {
    const manifest = requireManifest()
    await runScript(() => window.jkreels.script.adaptScriptLanguage({ script, targetLanguage, manifest }))
  }

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0a0d14] text-slate-100 select-none overflow-hidden">
      {/* Top Stepper Bar */}
      <TopStepper
        currentStep={currentStep}
        onSelectStep={(step) => setCurrentStep(step)}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      {/* Missing Binary Warning Banner */}
      <Banner
        missingBinaries={binaries?.missing || []}
        onRescan={scanBinaries}
        isScanning={isScanningBinaries}
      />

      {/* Main 3-Column Studio Layout */}
      <main className="flex-1 flex overflow-hidden">
        {/* Left Column: queue in Step 1, style controls in Step 3, hidden otherwise (width: 320px) */}
        <section className={`${currentStep === 1 || currentStep === 3 ? '' : 'hidden'} w-80 shrink-0 h-full flex flex-col relative overflow-hidden`}>
          {/* Step 1: URL Queue Panel */}
          <div className={`w-full h-full flex flex-col ${currentStep === 1 ? 'flex' : 'hidden'}`}>
            <ProjectQueuePanel
              groups={groupProjects(projects)}
              activeVideoId={activeProjectId}
              autoByProject={autoByProject}
              onSelectVideo={setActiveProjectId}
              onAddUrls={handleAddUrls}
              onDeleteProject={handleDeleteProject}
              onCancelAuto={cancelAuto}
              onRetryAuto={retryAuto}
              onShowInFolder={(file) => void window.jkreels.render.showInFolder(file)}
            />
          </div>

          {/* Step 3: Style & Mask Panel */}
          <div className={`w-full h-full flex flex-col ${currentStep === 3 ? 'flex' : 'hidden'}`}>
            <StyleMaskPanel
              project={batchProject}
              onUpdateStyle={handleUpdateStyle}
              onAutoDetectCaptions={handleAutoDetectCaptions}
              isDetectingCaptions={isDetectingCaptions}
              progress={analysisProgress}
              onGoToScript={() => setCurrentStep(4)}
            />
          </div>
        </section>

        {/* Center Column: 9:16 Live Canvas Preview & Step Workspaces */}
        <section className="flex-1 h-full flex flex-col relative overflow-hidden border-r border-slate-800/80">
          {/* Steps 1 & 3: Live 9:16 Canvas Studio Player & Dual-handle Trimmer */}
          <div
            className={`w-full h-full flex flex-col ${
              currentStep === 1 || currentStep === 3 ? 'flex' : 'hidden'
            }`}
          >
            <PreviewTrimmerPanel
              project={currentStep === 3 ? stylePreview : activeProject}
              onUpdateProject={handleUpdateActiveProject}
              videoElementRef={videoElementRef}
            />
          </div>

          {/* Step 2: Multi-Video Hook & Order with Horizontal Filmstrip Scrubber */}
          <div className={`w-full h-full flex flex-col ${currentStep === 2 ? 'flex' : 'hidden'}`}>
            <Step2HookSelector
              key={batchProject?.id}
              clips={workspaceClips}
              targetDurationSec={targetDurationSec}
              onChangeTargetDuration={handleChangeTargetDuration}
              onUpdateClips={handleUpdateClips}
              isAnalyzing={isAnalyzing}
              presetPanel={
                <PresetPanel
                  presets={presets}
                  projectName={activeGroup?.name || null}
                  run={(batchProject && autoByProject[batchProject.id]) || null}
                  onLoad={handleLoadPreset}
                  onApply={handleApplyPreset}
                  onDelete={handleDeletePreset}
                  onCancel={() => batchProject && cancelAuto(batchProject.id)}
                  onRetry={() => batchProject && retryAuto(batchProject.id)}
                />
              }
              onConfirmAndStartBackgroundAnalysis={handleConfirmAndStartBackgroundAnalysis}
            />
          </div>

          {/* Step 4: Viral Script Engine */}
          <div className={`w-full h-full flex flex-col ${currentStep === 4 ? 'flex' : 'hidden'}`}>
            <Step4ViralScript
              key={`${batchProject?.id}-${batchProject?.hookType}-${batchProject?.scriptLanguage}`}
              defaultHook={batchProject?.hookType}
              defaultLanguage={batchProject?.scriptLanguage}
              progress={analysisProgress}
              manifest={effectiveManifest}
              scripts={scripts}
              activeScriptId={activeScriptId}
              onSelectScript={handleSelectScript}
              onUpdateScriptText={handleUpdateScriptText}
              onGenerateScript={handleGenerateViralScript}
              onEnhanceScript={handleEnhanceScript}
              onAdaptLanguage={handleAdaptLanguage}
              onProceedToRender={() => setCurrentStep(5)}
            />
          </div>

          {/* Step 5: Voiceover, Audio Mix & Render */}
          <div className={`w-full h-full flex flex-col ${currentStep === 5 ? 'flex' : 'hidden'}`}>
            <Step5Render
              project={batchProject}
              manifest={effectiveManifest}
              script={scripts.find((s) => s.id === activeScriptId) || null}
              onUpdateProject={handleUpdateActiveProject}
              onBeforeJob={flushPending}
              onCloned={() => setVoicesReloadKey((n) => n + 1)}
              presetNames={presets.map((p) => p.name)}
              onSavePreset={handleSavePreset}
            />
          </div>
        </section>

        {/* Right Column: cloned voices on top, background music below (width: 384px) */}
        <section className="w-96 shrink-0 h-full flex flex-col min-h-0">
          <div className="max-h-[45%] shrink-0 min-h-0 overflow-hidden flex flex-col">
            <ClonedVoicesPanel
              selectedVoiceId={batchProject ? batchProject.voiceId || null : pendingVoice?.id || null}
              projectName={activeGroup?.name || null}
              reloadKey={voicesReloadKey}
              onSelect={handleSelectVoice}
            />
          </div>
          <div className="flex-1 min-h-0">
            <MusicLibraryPanel
              selectedPath={batchProject?.bgmPath || null}
              projectName={batchProject ? activeGroup?.name || null : null}
              onSelect={(track) => batchProject && handleUpdateActiveProject(batchProject.id, { bgmPath: track?.path })}
            />
          </div>
        </section>
      </main>

      {/* Bottom Status Bar */}
      <StatusBar
        gpuInfo={gpuInfo}
        binaries={binaries}
        queueCount={groupProjects(projects).length}
        exportsDir={exportsDir}
        onUpdateYtDlp={handleUpdateYtDlp}
      />

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        initialSettings={studioSettings || undefined}
        onClose={() => setIsSettingsOpen(false)}
        onSaved={(updated) => {
          setStudioSettings(updated)
          setExportsDir(updated.exportsDir)
        }}
      />
    </div>
  )
}

export default App
