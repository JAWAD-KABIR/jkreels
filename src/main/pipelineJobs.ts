import { BrowserWindow } from 'electron'
import { AnalysisManifest, BackgroundAnalysisProgress, DownloadedClip, GeneratedViralScript, HookType, ScriptLanguageCode } from '../shared/types'
import { runBackgroundAnalysisPipeline } from './services/backgroundAnalyzer'
import { binaryManager } from './services/binaries'
import { downloaderManager } from './services/downloader'
import { createLimiter } from './services/limiter'
import { countWords, generateVisualSyncedViralScript } from './services/scriptGenerator'
import { settingsManager } from './services/settings'

// Motion scans are heavy and script keys have per-minute limits, so projects take turns
const analysisSlot = createLimiter(1)
const scriptSlot = createLimiter(1)

export const sendToWindow = (channel: string, payload: unknown): void =>
  BrowserWindow.getAllWindows().forEach((w) => !w.isDestroyed() && w.webContents.send(channel, payload))

export async function analyzeProject(
  p: { projectId: string; clips: DownloadedClip[]; targetDurationSec: number },
  onProgress?: (percent: number, message: string) => void
): Promise<AnalysisManifest> {
  const ffmpegBin = binaryManager.getFfmpegPath()
  if (!ffmpegBin) throw new Error('FFmpeg not found in ./bin or PATH.')
  const report = (progress: BackgroundAnalysisProgress): void => {
    sendToWindow('pipeline:progress', { ...progress, projectId: p.projectId })
    onProgress?.(progress.percent, progress.message)
  }
  const at = { stepIndex: 1, totalSteps: 4, percent: 1 }
  try {
    const manifest = await analysisSlot(
      () => runBackgroundAnalysisPipeline({ ...p, ffmpegBin, cacheDir: settingsManager.getWorkspaceDir(), onProgress: report }),
      { onWait: () => report({ ...at, stage: 'scanning_visual_motion', message: 'Waiting for another project to finish...' }) }
    )
    if (downloaderManager.getProject(p.projectId)) {
      downloaderManager.updateProject(p.projectId, { manifest, targetDurationSec: p.targetDurationSec })
    }
    return manifest
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    sendToWindow('pipeline:progress', { ...at, stage: 'error', message, error: message, projectId: p.projectId })
    throw err
  }
}

/** Words per second the chosen voice really speaks (1.07 = render speed-up), from earlier voice files. */
function measuredVoiceSpeed(voiceId: string | undefined, language: ScriptLanguageCode): number | undefined {
  const used = downloaderManager.getProjects().filter((p) => {
    const long = (p.voiceDurationSec || 0) >= 10 && countWords(p.voiceScriptText || '') >= 20
    return voiceId && long && (p.voiceUsedId || p.voiceId) === voiceId && (p.script?.language || 'en') === language
  })
  const sec = used.reduce((sum, p) => sum + p.voiceDurationSec!, 0)
  return sec ? (used.reduce((sum, p) => sum + countWords(p.voiceScriptText!), 0) / sec) * 1.07 : undefined
}

export async function writeProjectScript(p: {
  manifest: AnalysisManifest
  hookType: HookType
  language: ScriptLanguageCode
  customStyle?: string
}): Promise<GeneratedViralScript> {
  const script = await scriptSlot(() => {
    const all = downloaderManager.getProjects()
    const lead = downloaderManager.getProject(p.manifest.projectId)
    const videos = all.filter((v) => v.id === p.manifest.projectId || (lead?.groupId && v.groupId === lead.groupId))
    return generateVisualSyncedViralScript({
      ...p,
      settings: settingsManager.getSettings(),
      wordsPerSec: measuredVoiceSpeed(lead?.voiceId, p.language),
      recent: all.flatMap((v) => v.scripts || (v.script ? [v.script] : [])).sort((a, b) => b.createdAt - a.createdAt),
      sourceNotes: videos.map((v) => [v.title, v.description].filter(Boolean).join('. ')).join('\n')
    })
  })
  const proj = downloaderManager.getProject(p.manifest.projectId)
  downloaderManager.updateProject(p.manifest.projectId, {
    script,
    scripts: [...(proj?.scripts || (proj?.script ? [proj.script] : [])), script],
    activeScriptId: script.id
  })
  return script
}
