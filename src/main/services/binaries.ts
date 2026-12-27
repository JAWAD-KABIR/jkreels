import { app } from 'electron'
import path from 'path'
import fs from 'fs'
import { exec, execFile, execSync } from 'child_process'
import { promisify } from 'util'
import { BinaryInfo, BinaryStatus, GpuProbeResult } from '../../shared/types'

const execFileAsync = promisify(execFile)
const execAsync = promisify(exec)

export class BinaryManager {
  private static instance: BinaryManager
  private binaryStatus: BinaryStatus | null = null
  private gpuResult: GpuProbeResult | null = null

  private constructor() {}

  public static getInstance(): BinaryManager {
    if (!BinaryManager.instance) {
      BinaryManager.instance = new BinaryManager()
    }
    return BinaryManager.instance
  }

  public getBinDir(): string {
    const isDev = !app.isPackaged
    if (isDev) {
      return path.resolve(process.cwd(), 'bin')
    }
    return path.resolve(process.resourcesPath, 'bin')
  }

  public resolveBinary(binaryName: string): BinaryInfo {
    const exeName = process.platform === 'win32' && !binaryName.endsWith('.exe') ? `${binaryName}.exe` : binaryName
    const localBin = path.join(this.getBinDir(), exeName)

    if (fs.existsSync(localBin)) {
      return {
        name: binaryName,
        path: localBin,
        found: true,
        source: 'bin',
        version: this.extractVersion(localBin, binaryName)
      }
    }

    // Fallback to system PATH
    const pathExe = this.findInPath(exeName)
    if (pathExe) {
      return {
        name: binaryName,
        path: pathExe,
        found: true,
        source: 'path',
        version: this.extractVersion(pathExe, binaryName)
      }
    }

    return {
      name: binaryName,
      path: null,
      found: false,
      source: 'missing'
    }
  }

  private findInPath(exeName: string): string | null {
    if (process.platform === 'win32') {
      try {
        const stdout = execSync(`where ${exeName}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] })
        const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        if (lines.length > 0 && fs.existsSync(lines[0])) {
          return lines[0]
        }
      } catch {
        // Not in PATH
      }
    } else {
      try {
        const stdout = execSync(`which ${exeName}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] })
        const trimmed = stdout.trim()
        if (trimmed && fs.existsSync(trimmed)) {
          return trimmed
        }
      } catch {
        // Not in PATH
      }
    }

    const envPath = process.env.PATH || ''
    const dirs = envPath.split(path.delimiter)
    for (const dir of dirs) {
      const full = path.join(dir, exeName)
      if (fs.existsSync(full)) {
        return full
      }
    }
    return null
  }

  private extractVersion(binPath: string, binaryName: string): string | undefined {
    try {
      if (binaryName.includes('yt-dlp')) {
        const out = execSync(`"${binPath}" --version`, { encoding: 'utf8', timeout: 5000 }).trim()
        return out
      } else if (binaryName.includes('ffmpeg')) {
        const out = execSync(`"${binPath}" -version`, { encoding: 'utf8', timeout: 5000 })
        const match = out.match(/ffmpeg version ([\w\.-]+)/)
        return match ? match[1] : undefined
      } else if (binaryName.includes('ffprobe')) {
        const out = execSync(`"${binPath}" -version`, { encoding: 'utf8', timeout: 5000 })
        const match = out.match(/ffprobe version ([\w\.-]+)/)
        return match ? match[1] : undefined
      }
    } catch {
      // Ignore version probe error
    }
    return undefined
  }

  public async scanBinaries(): Promise<BinaryStatus> {
    const ytdlp = this.resolveBinary('yt-dlp')
    const ffmpeg = this.resolveBinary('ffmpeg')
    const ffprobe = this.resolveBinary('ffprobe')

    const missing: string[] = []
    if (!ytdlp.found) missing.push('yt-dlp.exe')
    if (!ffmpeg.found) missing.push('ffmpeg.exe')
    if (!ffprobe.found) missing.push('ffprobe.exe')

    this.binaryStatus = {
      ytdlp,
      ffmpeg,
      ffprobe,
      missing
    }

    return this.binaryStatus
  }

  public getStatus(): BinaryStatus {
    if (!this.binaryStatus) {
      const ytdlp = this.resolveBinary('yt-dlp')
      const ffmpeg = this.resolveBinary('ffmpeg')
      const ffprobe = this.resolveBinary('ffprobe')
      const missing: string[] = []
      if (!ytdlp.found) missing.push('yt-dlp.exe')
      if (!ffmpeg.found) missing.push('ffmpeg.exe')
      if (!ffprobe.found) missing.push('ffprobe.exe')

      this.binaryStatus = { ytdlp, ffmpeg, ffprobe, missing }
    }
    return this.binaryStatus
  }

  public async probeGpu(): Promise<GpuProbeResult> {
    if (this.gpuResult) {
      return this.gpuResult
    }

    const ffmpeg = this.resolveBinary('ffmpeg')
    if (!ffmpeg.found || !ffmpeg.path) {
      this.gpuResult = {
        encoder: 'libx264',
        label: 'CPU x264 (FFmpeg missing)',
        details: 'Install ffmpeg to enable hardware acceleration',
        cudaAvailable: false
      }
      return this.gpuResult
    }

    const ffmpegPath = ffmpeg.path

    // Probe 1: h264_nvenc
    try {
      await execAsync(
        `"${ffmpegPath}" -f lavfi -i color=c=black:s=256x256:d=0.1 -c:v h264_nvenc -f null -`,
        { timeout: 8000 }
      )
      this.gpuResult = {
        encoder: 'h264_nvenc',
        label: 'RTX NVENC Ready',
        details: 'NVIDIA NVENC Hardware Encoder',
        cudaAvailable: true
      }
      return this.gpuResult
    } catch {
      // nvenc failed, try qsv
    }

    // Probe 2: h264_qsv
    try {
      await execAsync(
        `"${ffmpegPath}" -f lavfi -i color=c=black:s=256x256:d=0.1 -c:v h264_qsv -f null -`,
        { timeout: 8000 }
      )
      this.gpuResult = {
        encoder: 'h264_qsv',
        label: 'Intel QSV Ready',
        details: 'Intel Quick Sync Hardware Encoder',
        cudaAvailable: false
      }
      return this.gpuResult
    } catch {
      // qsv failed, fallback to libx264
    }

    // Probe 3: libx264 fallback
    this.gpuResult = {
      encoder: 'libx264',
      label: 'CPU x264',
      details: 'CPU Software Encoder',
      cudaAvailable: false
    }
    return this.gpuResult
  }

  public async updateYtDlp(): Promise<{ success: boolean; message: string }> {
    const ytdlp = this.resolveBinary('yt-dlp')
    if (!ytdlp.found || !ytdlp.path) {
      return {
        success: false,
        message: 'yt-dlp binary was not found. Please install or place yt-dlp.exe in ./bin first.'
      }
    }

    try {
      const { stdout, stderr } = await execFileAsync(ytdlp.path, ['-U'], { timeout: 30000 })
      const output = `${stdout || ''} ${stderr || ''}`.trim()
      await this.scanBinaries()
      return {
        success: true,
        message: output || 'yt-dlp updated successfully.'
      }
    } catch (err: any) {
      return {
        success: false,
        message: err.message || 'Failed to update yt-dlp.'
      }
    }
  }

  /** Path lookup only: running "-version" on every call froze the window. */
  private locate(binaryName: string): { found: boolean; path: string | null } {
    const exeName = process.platform === 'win32' ? `${binaryName}.exe` : binaryName
    const local = path.join(this.getBinDir(), exeName)
    const found = fs.existsSync(local) ? local : this.findInPath(exeName)
    return { found: !!found, path: found }
  }

  public getYtDlpPath(): string {
    const info = this.locate('yt-dlp')
    if (!info.found || !info.path) throw new Error('yt-dlp.exe is missing. Please place it in ./bin or PATH.')
    return info.path
  }

  public getFfmpegPath(): string {
    const info = this.locate('ffmpeg')
    if (!info.found || !info.path) throw new Error('ffmpeg.exe is missing. Please place it in ./bin or PATH.')
    return info.path
  }

  public getFfprobePath(): string {
    const info = this.locate('ffprobe')
    if (!info.found || !info.path) throw new Error('ffprobe.exe is missing. Please place it in ./bin or PATH.')
    return info.path
  }
}

export const binaryManager = BinaryManager.getInstance()
