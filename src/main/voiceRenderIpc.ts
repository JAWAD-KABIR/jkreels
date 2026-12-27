import { addMyTrack, listMusic, removeMyTrack } from './services/musicLibrary'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { promisify } from 'util'
import { binaryManager } from './services/binaries'
import { downloaderManager } from './services/downloader'
import { createLimiter } from './services/limiter'
import { renderVideo } from './services/renderEngine'
import { settingsManager } from './services/settings'
import { cloneVoice, listClonedVoices, listVoices, synthesize } from './services/voiceEngine'

// Several projects can run at once; renders share one GPU, so they go one after another
const jobs = new Map<string, AbortController>()
const closing = new Map<string, Promise<unknown>>() // cancelled jobs still shutting down
const slots = { voice: createLimiter(2), render: createLimiter(1) }

interface JobOptions {
  signal?: AbortSignal
  onProgress?: (percent: number, message: string) => void
}
export interface VoiceParams {
  projectId: string
  text: string
  voiceId: string
}

const send = (channel: string, payload: unknown): void =>
  BrowserWindow.getAllWindows().forEach((w) => !w.isDestroyed() && w.webContents.send(channel, payload))

function voiceCtx(signal?: AbortSignal) {
  const key = settingsManager.getProviderConfig('ai33').keys.find((k) => k.apiKey.trim())
  if (!key) throw new Error('Add your AI33.pro key in Settings first.')
  return { baseUrl: key.baseUrl, apiKey: key.apiKey, signal }
}

function requireProject(id: string) {
  const project = downloaderManager.getProject(id)
  if (!project) throw new Error('This project no longer exists.')
  return project
}

async function audioSeconds(file: string): Promise<number> {
  const args = ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]
  const { stdout } = await promisify(execFile)(binaryManager.getFfprobePath(), args)
  return Math.round(parseFloat(stdout) * 100) / 100 || 0
}

/** <title>_9x16.mp4, never overwriting an earlier export. */
export function exportPath(dir: string, title: string): string {
  const base = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '') || 'video'
  for (let n = 1; ; n++) {
    const file = path.join(dir, `${base}_9x16${n > 1 ? `_${n}` : ''}.mp4`)
    if (!fs.existsSync(file)) return file
  }
}

async function pickAudio(title: string): Promise<string | null> {
  const res = await dialog.showOpenDialog({
    title,
    properties: ['openFile'],
    filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac'] }]
  })
  return res.canceled ? null : res.filePaths[0] || null
}

async function runJob<T>(
  kind: 'voice' | 'render',
  projectId: string,
  opts: JobOptions,
  fn: (signal: AbortSignal, report: (percent: number, message: string) => void) => Promise<T>
): Promise<T> {
  const key = `${kind}:${projectId}`
  if (jobs.get(key)?.signal.aborted) await closing.get(key)
  if (jobs.has(key)) throw new Error(`A ${kind === 'voice' ? 'voiceover' : 'render'} is already running for this project.`)
  const job = new AbortController()
  jobs.set(key, job)
  let closed = (): void => {}
  closing.set(key, new Promise<void>((resolve) => (closed = resolve)))
  const abort = (): void => job.abort()
  if (opts.signal?.aborted) abort()
  opts.signal?.addEventListener('abort', abort, { once: true })
  const report = (percent: number, message: string): void => {
    send(`${kind}:progress`, { projectId, percent, message })
    opts.onProgress?.(percent, message)
  }
  try {
    return await slots[kind](() => fn(job.signal, report), {
      signal: job.signal,
      onWait: () => report(0, 'Waiting for another project to finish...')
    })
  } finally {
    opts.signal?.removeEventListener('abort', abort)
    jobs.delete(key)
    closing.delete(key)
    closed()
  }
}

export function cancelProjectJobs(projectId: string): void {
  jobs.get(`voice:${projectId}`)?.abort()
  jobs.get(`render:${projectId}`)?.abort()
}

export async function generateVoice(p: VoiceParams, opts: JobOptions = {}): Promise<{ path: string; durationSec: number }> {
  requireProject(p.projectId)
  return runJob('voice', p.projectId, opts, async (signal, onProgress) => {
    const outputPath = path.join(settingsManager.getWorkspaceDir(), p.projectId, 'voice.mp3')
    const res = await synthesize(voiceCtx(signal), { text: p.text, voiceId: p.voiceId, outputPath, onProgress })
    const durationSec = await audioSeconds(res.path)
    downloaderManager.updateProject(p.projectId, {
      voicePath: res.path,
      voiceScriptText: p.text,
      voiceDurationSec: durationSec,
      voiceUsedId: p.voiceId
    })
    return { path: res.path, durationSec }
  })
}

export async function renderProject(
  p: { projectId: string },
  opts: JobOptions = {}
): Promise<{ outputPath: string; durationSec: number; encoder: string }> {
  return runJob('render', p.projectId, opts, async (signal, onProgress) => {
    // Read inside the job, so a render that waited in line uses the latest edits
    const project = requireProject(p.projectId)
    if (!project.manifest) throw new Error('Run the analysis in Step 2 first.')
    const script = project.scripts?.find((s) => s.id === project.activeScriptId) || project.script
    const result = await renderVideo({
      ffmpegBin: binaryManager.getFfmpegPath(),
      ffprobeBin: binaryManager.getFfprobePath(),
      fontsDir: app.isPackaged
        ? path.join(process.resourcesPath, 'assets', 'fonts')
        : path.resolve(process.cwd(), 'assets', 'fonts'),
      workDir: path.join(settingsManager.getWorkspaceDir(), project.id, 'render'),
      outputPath: exportPath(settingsManager.getExportsDir(), project.title),
      segments: project.manifest.keptSegments,
      style: project.style,
      // Captions must match what the voice actually says
      scriptText: (project.voicePath && project.voiceScriptText) || script?.fullText || '',
      voicePath: project.voicePath,
      bgmPath: project.bgmPath,
      voiceVolume: project.voiceVolume,
      bgmVolume: project.bgmVolume,
      originalVolume: project.originalVolume,
      signal,
      onProgress
    })
    if (downloaderManager.getProject(project.id)) {
      downloaderManager.updateProject(project.id, { lastRenderPath: result.outputPath })
    }
    return result
  })
}

export function registerVoiceRenderIpc(): void {
  ipcMain.handle('voice:list', () => listVoices(voiceCtx()))

  ipcMain.handle('voice:listCloned', () => listClonedVoices(voiceCtx()))
  ipcMain.handle('voice:generate', (_, p: VoiceParams) => generateVoice(p))
  ipcMain.handle('voice:cancel', (_, projectId: string) => jobs.get(`voice:${projectId}`)?.abort())

  ipcMain.handle('voice:clone', async (_, p: { name: string }) => {
    const filePath = await pickAudio('Choose a voice sample (max 10 MB)')
    return filePath ? cloneVoice(voiceCtx(), { name: p.name, filePath }) : null
  })

  ipcMain.handle('render:pickMusic', () => pickAudio('Choose background music'))
  ipcMain.handle('music:list', () => listMusic())
  ipcMain.handle('music:add', (e) => addMyTrack(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('music:remove', (_, id: string) => removeMyTrack(String(id)))

  ipcMain.handle('render:start', (_, p: { projectId: string }) => renderProject(p))
  ipcMain.handle('render:cancel', (_, projectId: string) => jobs.get(`render:${projectId}`)?.abort())
  ipcMain.handle('render:showInFolder', (_, file: string) => shell.showItemInFolder(file))

  // Do not leave FFmpeg running after the window closes
  app.on('before-quit', () => {
    for (const job of jobs.values()) job.abort()
  })
}
