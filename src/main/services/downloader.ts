import { BrowserWindow } from 'electron'
import path from 'path'
import fs from 'fs'
import { ChildProcess, spawn } from 'child_process'
import { binaryManager } from './binaries'
import { settingsManager } from './settings'
import {
  DownloadProgressPayload,
  ProjectItem,
  ProjectMetadata,
  SilenceInterval,
  DEFAULT_STYLE,
  DownloadedClip
} from '../../shared/types'
import { assignMissingGroups } from '../../shared/projectGroups'

export class DownloaderManager {
  private static instance: DownloaderManager
  private projects: Map<string, ProjectItem> = new Map()
  private queue: string[] = []
  private isProcessing = false
  private mainWindow: BrowserWindow | null = null
  private saveDebounceTimer: NodeJS.Timeout | null = null
  private activeDownload: { id: string; child: ChildProcess } | null = null

  private constructor() {
    this.loadProjectsFromDisk()
  }

  public static getInstance(): DownloaderManager {
    if (!DownloaderManager.instance) {
      DownloaderManager.instance = new DownloaderManager()
    }
    return DownloaderManager.instance
  }

  public setMainWindow(window: BrowserWindow | null): void {
    this.mainWindow = window
  }

  private getProjectsJsonPath(): string {
    const ws = settingsManager.getWorkspaceDir()
    return path.join(ws, 'projects.json')
  }

  private loadProjectsFromDisk(): void {
    const ws = settingsManager.getWorkspaceDir()
    try {
      if (!fs.existsSync(ws)) {
        fs.mkdirSync(ws, { recursive: true })
      }

      const loadedMap = new Map<string, ProjectItem>()

      // 1. Check workspace/projects.json
      const mainProjectsPath = this.getProjectsJsonPath()
      if (fs.existsSync(mainProjectsPath)) {
        try {
          const raw = fs.readFileSync(mainProjectsPath, 'utf8')
          const items: ProjectItem[] = JSON.parse(raw)
          for (const item of items) {
            loadedMap.set(item.id, item)
          }
        } catch (e) {
          console.warn('[Downloader] Failed parsing projects.json:', e)
        }
      }

      // 2. Scan workspace directories for individual project.json files
      if (fs.existsSync(ws)) {
        const subdirs = fs.readdirSync(ws, { withFileTypes: true })
        for (const dir of subdirs) {
          if (dir.isDirectory()) {
            const singleProjFile = path.join(ws, dir.name, 'project.json')
            if (fs.existsSync(singleProjFile)) {
              try {
                const raw = fs.readFileSync(singleProjFile, 'utf8')
                const singleItem: ProjectItem = JSON.parse(raw)
                loadedMap.set(singleItem.id, singleItem)
              } catch (e) {
                console.warn(`[Downloader] Failed parsing ${singleProjFile}:`, e)
              }
            }
          }
        }
      }

      // 3. Normalize all items
      for (const [id, item] of loadedMap.entries()) {
        if (item.status === 'downloading' || item.status === 'analyzing') {
          if (item.sourcePath && fs.existsSync(item.sourcePath)) {
            item.status = 'ready'
            item.progress = 100
          } else {
            item.status = 'error'
            item.errorMsg = 'Interrupted during previous session'
          }
        }
        item.style = {
          ...DEFAULT_STYLE,
          ...(item.style || {}),
          removal: {
            ...DEFAULT_STYLE.removal!,
            ...(item.style?.removal || {})
          },
          overlay: {
            ...DEFAULT_STYLE.overlay!,
            ...(item.style?.overlay || {})
          }
        }
        if (item.selectedStart === undefined) item.selectedStart = 0
        if (item.selectedEnd === undefined) {
          item.selectedEnd = item.metadata?.durationSec ? Math.min(item.metadata.durationSec, 60) : 60
        }

        // Ensure clips array exists
        if ((!item.clips || item.clips.length === 0) && item.sourcePath && item.metadata) {
          const thumbsDir = path.join(path.dirname(item.sourcePath), 'thumbs')
          let thumbnails: string[] = []
          if (fs.existsSync(thumbsDir)) {
            try {
              const files = fs.readdirSync(thumbsDir).filter((f) => f.startsWith('thumb_') && f.endsWith('.jpg')).sort()
              thumbnails = files.map((f) => `media://video?path=${encodeURIComponent(path.join(thumbsDir, f))}`)
            } catch (e) {
              console.warn('[Downloader] Failed listing thumbs:', e)
            }
          }
          item.clips = [
            {
              id: `clip_${item.id}_1`,
              url: item.url,
              title: item.title,
              filePath: item.sourcePath,
              durationSec: item.metadata.durationSec,
              width: item.metadata.width,
              height: item.metadata.height,
              orderIndex: 0,
              isOpeningClip: true,
              hookStartSec: item.selectedStart || 0,
              hookEndSec: item.selectedEnd || Math.min(Math.max(15, item.metadata.durationSec), 60),
              thumbnails
            }
          ]
        }

        this.projects.set(id, item)
      }
      assignMissingGroups([...this.projects.values()])
    } catch (err) {
      console.error('[Downloader] Error loading projects from disk:', err)
    }
  }

  private saveProjectsToDisk(): void {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer)
    }
    this.saveDebounceTimer = setTimeout(() => {
      this.writeProjectsToDiskSync()
    }, 250)
  }

  /** Saves anything still waiting in the debounce window (used on quit). */
  public flushToDisk(): void {
    if (!this.saveDebounceTimer) return
    clearTimeout(this.saveDebounceTimer)
    this.writeProjectsToDiskSync()
  }

  private writeProjectsToDiskSync(): void {
    this.saveDebounceTimer = null
    const ws = settingsManager.getWorkspaceDir()
    try {
      const p = this.getProjectsJsonPath()
      const dir = path.dirname(p)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
      const items = Array.from(this.projects.values())
      fs.writeFileSync(p, JSON.stringify(items, null, 2), 'utf8')

      // Also persist to each <workspace>/<projectId>/project.json
      for (const item of items) {
        const itemDir = path.join(ws, item.id)
        if (fs.existsSync(itemDir)) {
          const itemProjFile = path.join(itemDir, 'project.json')
          fs.writeFileSync(itemProjFile, JSON.stringify(item, null, 2), 'utf8')
        }
      }
    } catch (err) {
      console.error('[Downloader] Error saving projects to disk:', err)
    }
  }

  public addUrls(urls: string[]): ProjectItem[] {
    const added: ProjectItem[] = []
    const now = Date.now()

    for (const url of urls) {
      const trimmed = url.trim()
      if (!trimmed) continue

      // One bad line must not discard the rest of the batch
      let parsed: URL
      try {
        parsed = new URL(trimmed)
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('unsupported protocol')
      } catch {
        added.push(this.addInvalidProject(trimmed, now))
        continue
      }

      const id = `proj_${now}_${Math.random().toString(36).substring(2, 7)}`
      const project: ProjectItem = {
        id,
        url: trimmed,
        title: `Video (${parsed.hostname.replace('www.', '')})`,
        status: 'queued',
        progress: 0,
        createdAt: now,
        selectedStart: 0,
        selectedEnd: 60,
        style: { ...DEFAULT_STYLE }
      }

      this.projects.set(id, project)
      added.push(project)
      this.queue.push(id)
    }

    // Links added together are one project, owned by its first valid video
    const lead = added.find((p) => p.status !== 'error') || added[0]
    const groupNumber = Math.max(0, ...[...this.projects.values()].map((p) => p.groupNumber || 0)) + 1
    for (const p of added) Object.assign(p, { groupId: lead.id, groupNumber })

    this.saveProjectsToDisk()
    this.processQueue()
    return added
  }

  private addInvalidProject(url: string, createdAt: number): ProjectItem {
    const project: ProjectItem = {
      id: `proj_${createdAt}_${Math.random().toString(36).substring(2, 7)}`,
      url,
      title: 'Invalid link',
      status: 'error',
      errorMsg: 'This is not a valid http(s) video link.',
      progress: 0,
      createdAt,
      selectedStart: 0,
      selectedEnd: 60,
      style: { ...DEFAULT_STYLE }
    }
    this.projects.set(project.id, project)
    return project
  }

  public getProjects(): ProjectItem[] {
    return Array.from(this.projects.values()).sort((a, b) => b.createdAt - a.createdAt)
  }

  public getProject(id: string): ProjectItem | null {
    return this.projects.get(id) || null
  }

  public updateProject(id: string, updates: Partial<ProjectItem>, emit = true): ProjectItem {
    const existing = this.projects.get(id)
    if (!existing) {
      throw new Error(`Project ${id} not found`)
    }

    // Update in place: an active download holds a reference to this same object, and
    // replacing it made finished downloads vanish from disk.
    const updated: ProjectItem = Object.assign(existing, {
      ...updates,
      style: updates.style
        ? {
            ...existing.style,
            ...updates.style,
            removal: {
              ...(existing.style.removal || DEFAULT_STYLE.removal!),
              ...(updates.style.removal || {})
            },
            overlay: {
              ...(existing.style.overlay || DEFAULT_STYLE.overlay!),
              ...(updates.style.overlay || {})
            }
          }
        : existing.style
    })

    this.saveProjectsToDisk()
    if (emit) this.emitProjectUpdated(updated)
    return updated
  }

  public deleteProject(id: string): boolean {
    const existing = this.projects.get(id)
    if (!existing) return false

    this.projects.delete(id)
    if (this.activeDownload?.id === id) this.activeDownload.child.kill()
    this.queue = this.queue.filter((qId) => qId !== id)

    // Remove project files on disk
    try {
      const ws = settingsManager.getWorkspaceDir()
      const projectDir = path.join(ws, id)
      if (fs.existsSync(projectDir)) {
        fs.rmSync(projectDir, { recursive: true, force: true })
      }
    } catch (err) {
      console.warn(`[Downloader] Could not delete folder for ${id}:`, err)
    }

    this.saveProjectsToDisk()
    return true
  }

  private emitProgress(projectId: string, progress: number, stage: string, text?: string): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return
    const payload: DownloadProgressPayload = {
      projectId,
      progress: Math.min(100, Math.max(0, Math.round(progress))),
      stage,
      text
    }
    this.mainWindow.webContents.send('downloader:progress', payload)
  }

  private emitProjectUpdated(project: ProjectItem): void {
    this.saveProjectsToDisk()
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return
    this.mainWindow.webContents.send('project:updated', project)
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing || this.queue.length === 0) return
    this.isProcessing = true

    const currentId = this.queue.shift()!
    const item = this.projects.get(currentId)

    if (!item) {
      this.isProcessing = false
      this.processQueue()
      return
    }

    try {
      await this.processDownload(item)
    } catch (err: any) {
      console.error(`[Downloader] Failed processing project ${currentId}:`, err)
      // Deleted mid-download: do not resurrect it in the queue
      if (this.projects.has(currentId)) {
        item.status = 'error'
        item.errorMsg = err.message || 'Download failed'
        this.emitProjectUpdated(item)
      }
    } finally {
      this.activeDownload = null
      this.isProcessing = false
      this.processQueue()
    }
  }

  private async processDownload(item: ProjectItem): Promise<void> {
    const ws = settingsManager.getWorkspaceDir()
    const projectDir = path.join(ws, item.id)
    const framesDir = path.join(projectDir, 'frames')
    const thumbsDir = path.join(projectDir, 'thumbs')

    if (!fs.existsSync(projectDir)) {
      fs.mkdirSync(projectDir, { recursive: true })
    }
    if (!fs.existsSync(framesDir)) {
      fs.mkdirSync(framesDir, { recursive: true })
    }
    if (!fs.existsSync(thumbsDir)) {
      fs.mkdirSync(thumbsDir, { recursive: true })
    }

    const ytdlpPath = binaryManager.getYtDlpPath()
    const ffmpegPath = binaryManager.getFfmpegPath()
    const ffprobePath = binaryManager.getFfprobePath()

    if (!ytdlpPath) {
      throw new Error('yt-dlp binary missing. Place yt-dlp.exe in ./bin or install to PATH.')
    }
    if (!ffmpegPath || !ffprobePath) {
      throw new Error('FFmpeg/FFprobe missing. Place ffmpeg.exe & ffprobe.exe in ./bin.')
    }

    item.status = 'downloading'
    item.progress = 5
    item.progressStage = 'Starting download'
    this.emitProjectUpdated(item)

    // 1. Run yt-dlp
    const finalSourcePath = path.join(projectDir, 'source.mp4')
    const infoJsonPath = path.join(projectDir, 'source.info.json')

    const ytdlpArgs = [
      '--no-playlist',
      '--write-info-json',
      '--ffmpeg-location',
      path.dirname(ffmpegPath),
      '-f',
      'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
      // TikTok often offers HEVC first, which the in-app player may not decode
      '-S',
      'vcodec:h264',
      '--merge-output-format',
      'mp4',
      '-o',
      path.join(projectDir, 'source.%(ext)s'),
      '--newline',
      item.url
    ]

    await new Promise<void>((resolve, reject) => {
      const child = spawn(ytdlpPath, ytdlpArgs, { windowsHide: true })
      this.activeDownload = { id: item.id, child }
      let stderr = ''
      child.on('error', reject)

      child.stdout.on('data', (data) => {
        const text = data.toString()
        const match = text.match(/\[download\]\s+([\d\.]+)%/)
        if (match) {
          const rawPct = parseFloat(match[1])
          const scaled = 5 + Math.round((rawPct / 100) * 65)
          item.progress = scaled
          item.progressStage = 'Downloading source video'
          this.emitProgress(item.id, scaled, 'Downloading video', text.trim())
        }
      })

      child.stderr.on('data', (data) => {
        stderr = (stderr + data.toString()).slice(-4000)
        console.warn(`[yt-dlp stderr] ${data.toString()}`)
      })

      child.on('close', (code) => {
        if (code === 0) resolve()
        else {
          const reason = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR')).pop()
          reject(new Error(reason || `yt-dlp exited with error code ${code}`))
        }
      })
    })

    if (!this.projects.has(item.id)) throw new Error('Project was removed during download.')

    if (!fs.existsSync(finalSourcePath)) {
      const files = fs.readdirSync(projectDir)
      const mp4File = files.find((f) => f.endsWith('.mp4'))
      if (mp4File) {
        fs.renameSync(path.join(projectDir, mp4File), finalSourcePath)
      } else {
        throw new Error('Downloaded source.mp4 file was not created.')
      }
    }

    // Read metadata from .info.json if available
    let videoTitle = item.title
    let videoDesc = ''
    try {
      const infoFiles = fs.readdirSync(projectDir).filter((f) => f.endsWith('.info.json'))
      if (infoFiles.length > 0) {
        const actualInfoPath = path.join(projectDir, infoFiles[0])
        const rawJson = fs.readFileSync(actualInfoPath, 'utf8')
        const parsed = JSON.parse(rawJson)
        videoTitle = parsed.title || videoTitle
        videoDesc = parsed.description || ''
      }
    } catch (err) {
      console.warn('[Downloader] Could not read info.json:', err)
    }

    item.title = videoTitle
    item.description = videoDesc
    item.sourcePath = finalSourcePath
    item.mediaUrl = `media://video?path=${encodeURIComponent(finalSourcePath)}`
    item.infoJsonPath = infoJsonPath
    item.framesDir = framesDir

    // 2. FFprobe Analysis
    item.status = 'analyzing'
    item.progress = 72
    item.progressStage = 'Probing video stream'
    this.emitProjectUpdated(item)

    const probeMetadata = await this.probeVideo(ffprobePath, finalSourcePath)

    // 3. Extract up to 60 timestamped JPEG frames
    item.progress = 78
    item.progressStage = 'Extracting frames'
    this.emitProgress(item.id, 78, 'Extracting 540px frames')

    const gpuInfo = await binaryManager.probeGpu()
    const framesCount = await this.extractFrames(
      ffmpegPath,
      finalSourcePath,
      framesDir,
      probeMetadata.durationSec,
      gpuInfo.cudaAvailable
    )

    // 4. Silence detection
    item.progress = 88
    item.progressStage = 'Detecting silence intervals'
    this.emitProgress(item.id, 88, 'Detecting audio silence')
    const silenceIntervals = await this.detectSilence(ffmpegPath, finalSourcePath)

    // 5. Scene cut detection
    item.progress = 94
    item.progressStage = 'Detecting scene cuts'
    this.emitProgress(item.id, 94, 'Detecting scene transitions')
    const sceneCuts = await this.detectSceneCuts(ffmpegPath, finalSourcePath)

    // 6. Extract filmstrip thumbnails for horizontal scrubber
    const thumbnails = await this.extractThumbnails(ffmpegPath, finalSourcePath, thumbsDir, probeMetadata.durationSec)

    const fullMetadata: ProjectMetadata = {
      ...probeMetadata,
      framesCount,
      silenceIntervals,
      sceneCuts
    }

    const clip: DownloadedClip = {
      id: `clip_${item.id}_1`,
      url: item.url,
      title: item.title,
      filePath: finalSourcePath,
      durationSec: fullMetadata.durationSec,
      width: fullMetadata.width,
      height: fullMetadata.height,
      orderIndex: 0,
      isOpeningClip: true,
      includeInProject: true,
      hookStartSec: 0,
      // Full clip: the analyzer removes dead time and fits the target length itself
      hookEndSec: fullMetadata.durationSec,
      thumbnails
    }

    item.metadata = fullMetadata
    item.clips = [clip]
    item.selectedStart = 0
    item.selectedEnd = fullMetadata.durationSec
    item.errorMsg = undefined
    item.status = 'ready'
    item.progress = 100
    item.progressStage = 'Ready'
    this.emitProjectUpdated(item)
  }

  private async probeVideo(
    ffprobePath: string,
    videoPath: string
  ): Promise<Omit<ProjectMetadata, 'framesCount' | 'silenceIntervals' | 'sceneCuts'>> {
    return new Promise((resolve, reject) => {
      const args = [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        videoPath
      ]

      const child = spawn(ffprobePath, args, { stdio: ['ignore', 'pipe', 'pipe'] })
      let stdout = ''
      let stderr = ''

      child.stdout.on('data', (d) => (stdout += d.toString()))
      child.stderr.on('data', (d) => (stderr += d.toString()))

      child.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`ffprobe failed with code ${code}: ${stderr}`))
          return
        }

        try {
          const parsed = JSON.parse(stdout)
          const videoStream = parsed.streams?.find((s: any) => s.codec_type === 'video') || {}
          const duration =
            parseFloat(parsed.format?.duration) ||
            parseFloat(videoStream.duration) ||
            0

          const width = parseInt(videoStream.width || '1080', 10)
          const height = parseInt(videoStream.height || '1920', 10)

          let fps = 30
          if (videoStream.r_frame_rate) {
            const [num, den] = videoStream.r_frame_rate.split('/').map(Number)
            if (den && den > 0) {
              fps = Math.round(num / den)
            }
          }

          resolve({
            durationSec: Math.round(duration * 100) / 100,
            width,
            height,
            fps
          })
        } catch (err) {
          reject(err)
        }
      })
    })
  }

  private async extractFrames(
    ffmpegPath: string,
    videoPath: string,
    framesDir: string,
    durationSec: number,
    cudaAvailable: boolean
  ): Promise<number> {
    const validDuration = durationSec > 0 ? durationSec : 60
    const targetCount = Math.min(60, Math.max(10, Math.floor(validDuration)))
    const interval = Math.max(0.1, validDuration / targetCount)

    const args: string[] = ['-y']
    if (cudaAvailable) {
      args.push('-hwaccel', 'cuda')
    }
    args.push(
      '-i',
      videoPath,
      '-vf',
      `fps=1/${interval.toFixed(3)},scale=540:-1`,
      '-q:v',
      '3',
      path.join(framesDir, 'frame_%03d.jpg')
    )

    await new Promise<void>((resolve, reject) => {
      const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
      let stderr = ''
      child.stderr.on('data', (d) => (stderr += d.toString()))
      child.on('error', reject)
      child.on('close', (code) => {
        if (code === 0) resolve()
        else {
          if (cudaAvailable) {
            const fallbackArgs = [
              '-y',
              '-i',
              videoPath,
              '-vf',
              `fps=1/${interval.toFixed(3)},scale=540:-1`,
              '-q:v',
              '3',
              path.join(framesDir, 'frame_%03d.jpg')
            ]
            const fbChild = spawn(ffmpegPath, fallbackArgs, { stdio: ['ignore', 'ignore', 'ignore'] })
            fbChild.on('close', (fbCode) => {
              if (fbCode === 0) resolve()
              else reject(new Error(`Frame extraction failed with code ${fbCode}`))
            })
          } else {
            reject(new Error(`Frame extraction failed: ${stderr.slice(-300)}`))
          }
        }
      })
    })

    try {
      const files = fs.readdirSync(framesDir).filter((f) => f.endsWith('.jpg'))
      return files.length
    } catch {
      return 0
    }
  }

  private async detectSilence(ffmpegPath: string, videoPath: string): Promise<SilenceInterval[]> {
    return new Promise((resolve) => {
      const args = [
        '-i',
        videoPath,
        '-af',
        'silencedetect=noise=-30dB:d=0.5',
        '-f',
        'null',
        '-'
      ]

      const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
      let stderr = ''
      child.stderr.on('data', (d) => (stderr += d.toString()))

      child.on('close', () => {
        const intervals: SilenceInterval[] = []
        let currentStart: number | null = null

        const lines = stderr.split(/\r?\n/)
        for (const line of lines) {
          const startMatch = line.match(/silence_start:\s+([\d\.]+)/)
          if (startMatch) {
            currentStart = parseFloat(startMatch[1])
          }

          const endMatch = line.match(/silence_end:\s+([\d\.]+)\s+\|\s+silence_duration:\s+([\d\.]+)/)
          if (endMatch && currentStart !== null) {
            const end = parseFloat(endMatch[1])
            const duration = parseFloat(endMatch[2])
            intervals.push({
              start: Math.round(currentStart * 100) / 100,
              end: Math.round(end * 100) / 100,
              duration: Math.round(duration * 100) / 100
            })
            currentStart = null
          }
        }

        resolve(intervals)
      })
    })
  }

  private async detectSceneCuts(ffmpegPath: string, videoPath: string): Promise<number[]> {
    return new Promise((resolve) => {
      const args = [
        '-i',
        videoPath,
        '-filter_complex',
        "select='gt(scene,0.3)',showinfo",
        '-f',
        'null',
        '-'
      ]

      const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
      let stderr = ''
      child.stderr.on('data', (d) => (stderr += d.toString()))

      child.on('close', () => {
        const cuts: number[] = []
        const lines = stderr.split(/\r?\n/)
        for (const line of lines) {
          const match = line.match(/pts_time:([\d\.]+)/)
          if (match) {
            const time = parseFloat(match[1])
            cuts.push(Math.round(time * 100) / 100)
          }
        }
        resolve(cuts)
      })
    })
  }

  private async extractThumbnails(
    ffmpegPath: string,
    videoPath: string,
    thumbsDir: string,
    durationSec: number
  ): Promise<string[]> {
    fs.mkdirSync(thumbsDir, { recursive: true })
    const validDuration = durationSec > 0 ? durationSec : 30
    const count = 12
    const interval = Math.max(0.1, validDuration / count)

    const args = [
      '-y',
      '-i',
      videoPath,
      '-vf',
      `fps=1/${interval.toFixed(3)},scale=160:-1`,
      '-q:v',
      '6',
      path.join(thumbsDir, 'thumb_%02d.jpg')
    ]

    await new Promise<void>((resolve) => {
      const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'ignore'] })
      child.on('close', () => resolve())
    })

    const thumbnails: string[] = []
    try {
      const files = fs.readdirSync(thumbsDir).filter((f) => f.startsWith('thumb_') && f.endsWith('.jpg')).sort()
      for (const file of files) {
        const full = path.join(thumbsDir, file)
        thumbnails.push(`media://video?path=${encodeURIComponent(full)}`)
      }
    } catch (err) {
      console.warn('[Downloader] Failed reading thumbnails:', err)
    }
    return thumbnails
  }
}

export const downloaderManager = DownloaderManager.getInstance()
