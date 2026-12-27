import { app, shell, BrowserWindow, ipcMain, protocol, dialog } from 'electron'
import path from 'path'
import fs from 'fs'
import { fileToWebStream, parseByteRange } from './services/mediaStream'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { binaryManager } from './services/binaries'
import { settingsManager } from './services/settings'
import { downloaderManager } from './services/downloader'
import { registerVoiceRenderIpc } from './voiceRenderIpc'
import { registerAutoIpc, stopProject } from './autoIpc'
import { analyzeProject, writeProjectScript } from './pipelineJobs'
import { visionManager } from './services/vision'
import {
  enhanceViralScript,
  adaptScriptLanguage
} from './services/scriptGenerator'
import {
  AnalysisManifest,
  DownloadedClip,
  GeneratedViralScript,
  HookType,
  KeyTestRequest,
  ScriptLanguageCode,
  StudioSettings
} from '../shared/types'

// 1. Register media protocol privileges before app ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

let mainWindow: BrowserWindow | null = null

function setupMediaProtocol(): void {
  protocol.handle('media', async (request) => {
    try {
      let targetPath = ''
      const urlObj = new URL(request.url)

      if (urlObj.searchParams.has('path')) {
        // searchParams.get() already decodes; decoding twice breaks paths containing '%'
        targetPath = urlObj.searchParams.get('path')!
      } else {
        let p = decodeURIComponent(urlObj.pathname)
        if (urlObj.host && urlObj.host !== 'video' && urlObj.host !== 'local') {
          p = urlObj.host + (p ? '/' + p : '')
        }
        if (/^\/[a-zA-Z]:/.test(p)) {
          p = p.slice(1)
        }
        targetPath = p
      }

      // Normalize Windows backslashes
      targetPath = path.normalize(targetPath)

      if (!fs.existsSync(targetPath)) {
        console.warn(`[media://] File not found: ${targetPath}`)
        return new Response('File not found', { status: 404 })
      }

      const stat = fs.statSync(targetPath)
      const fileSize = stat.size
      const rangeHeader = request.headers.get('range')

      const mimeType = targetPath.endsWith('.mp3')
        ? 'audio/mpeg'
        : targetPath.endsWith('.wav')
          ? 'audio/wav'
          : targetPath.endsWith('.jpg') || targetPath.endsWith('.jpeg')
            ? 'image/jpeg'
            : targetPath.endsWith('.png')
              ? 'image/png'
              : 'video/mp4'

      if (rangeHeader) {
        // Range: bytes=start-end
        const range = parseByteRange(rangeHeader, fileSize)
        if (!range) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${fileSize}`, 'Access-Control-Allow-Origin': '*' }
          })
        }
        const { start, end } = range
        const chunkSize = end - start + 1

        return new Response(fileToWebStream(targetPath, start, end), {
          status: 206,
          statusText: 'Partial Content',
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': mimeType
          }
        })
      } else {
        return new Response(fileToWebStream(targetPath), {
          status: 200,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Accept-Ranges': 'bytes',
            'Content-Length': String(fileSize),
            'Content-Type': mimeType
          }
        })
      }
    } catch (err: any) {
      console.error('[media://] Protocol error:', err)
      return new Response(`Media streaming error: ${err.message}`, { status: 500 })
    }
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1560,
    height: 960,
    minWidth: 1280,
    minHeight: 800,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0a0d14',
    title: 'JKReels Desktop Studio',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  downloaderManager.setMainWindow(mainWindow)

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function registerIpcHandlers(): void {
  // Binaries
  ipcMain.handle('binaries:getStatus', async () => {
    return await binaryManager.scanBinaries()
  })

  ipcMain.handle('binaries:updateYtDlp', async () => {
    return await binaryManager.updateYtDlp()
  })

  // Settings
  ipcMain.handle('settings:get', async () => {
    return settingsManager.getSettings()
  })

  ipcMain.handle('settings:testProviderKey', async (_, req: KeyTestRequest) => {
    return await settingsManager.testProvider(req)
  })

  ipcMain.handle('settings:save', async (_, params: any) => {
    if (params && params.providers) {
      return settingsManager.saveStudioSettings(params as StudioSettings)
    }
    if (params && params.settings) {
      return settingsManager.saveStudioSettings(params.settings)
    }
    return settingsManager.saveStudioSettings(params)
  })

  ipcMain.handle('settings:openFolder', async (_, type: 'workspace' | 'exports') => {
    const targetDir =
      type === 'workspace' ? settingsManager.getWorkspaceDir() : settingsManager.getExportsDir()
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true })
    }
    await shell.openPath(targetDir)
  })

  ipcMain.handle('settings:selectFolder', async (_, type: 'workspace' | 'exports') => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: `Select ${type === 'workspace' ? 'Workspace' : 'Exports'} Folder`,
      properties: ['openDirectory', 'createDirectory']
    })
    if (!result.canceled && result.filePaths.length > 0) {
      const selected = result.filePaths[0]
      const cur = settingsManager.getSettings()
      if (type === 'workspace') {
        settingsManager.saveStudioSettings({ ...cur, workspaceDir: selected })
      } else {
        settingsManager.saveStudioSettings({ ...cur, exportsDir: selected })
      }
      return selected
    }
    return null
  })

  // Pipeline Background Analysis
  ipcMain.handle(
    'pipeline:startBackgroundAnalysis',
    (_, p: { projectId: string; clips: DownloadedClip[]; targetDurationSec: number }) => analyzeProject(p)
  )

  // Viral Script Generation
  ipcMain.handle(
    'script:generateViralScript',
    (_, p: { manifest: AnalysisManifest; hookType: HookType; language: ScriptLanguageCode; customStyle?: string }) =>
      writeProjectScript(p)
  )

  // AI Enhance Script
  ipcMain.handle(
    'script:enhanceViralScript',
    async (
      _,
      params: {
        script: GeneratedViralScript
        manifest: AnalysisManifest
        instruction?: string
      }
    ) => {
      const settings = settingsManager.getSettings()
      const enhanced = await enhanceViralScript({
        script: params.script,
        manifest: params.manifest,
        settings,
        instruction: params.instruction
      })

      const proj = downloaderManager.getProject(params.manifest.projectId)
      const existingScripts = proj?.scripts || (proj?.script ? [proj.script] : [])
      const updatedScripts = [...existingScripts, enhanced]

      downloaderManager.updateProject(params.manifest.projectId, {
        script: enhanced,
        scripts: updatedScripts,
        activeScriptId: enhanced.id
      })
      return enhanced
    }
  )

  // Adapt Script Language
  ipcMain.handle(
    'script:adaptScriptLanguage',
    async (
      _,
      params: {
        script: GeneratedViralScript
        targetLanguage: ScriptLanguageCode
        manifest: AnalysisManifest
      }
    ) => {
      const settings = settingsManager.getSettings()
      const adapted = await adaptScriptLanguage({
        script: params.script,
        targetLanguage: params.targetLanguage,
        manifest: params.manifest,
        settings
      })

      const proj = downloaderManager.getProject(params.manifest.projectId)
      const existingScripts = proj?.scripts || (proj?.script ? [proj.script] : [])
      const updatedScripts = [...existingScripts, adapted]

      downloaderManager.updateProject(params.manifest.projectId, {
        script: adapted,
        scripts: updatedScripts,
        activeScriptId: adapted.id
      })
      return adapted
    }
  )

  // Projects / Downloader
  ipcMain.handle('project:addUrls', async (_, urls: string[]) => {
    return await downloaderManager.addUrls(urls)
  })

  ipcMain.handle('project:getProjects', async () => {
    return downloaderManager.getProjects()
  })

  ipcMain.handle('project:getProject', async (_, id: string) => {
    return downloaderManager.getProject(id)
  })

  ipcMain.handle('project:updateProject', async (_, id: string, updates: any) => {
    // The window already shows this edit; echoing it back would overwrite newer typing
    return downloaderManager.updateProject(id, updates, false)
  })

  ipcMain.handle('project:deleteProject', async (_, id: string) => {
    stopProject(id)
    return downloaderManager.deleteProject(id)
  })

  // System
  ipcMain.handle('system:getGpuInfo', async () => {
    return await binaryManager.probeGpu()
  })

  ipcMain.handle('system:openExternal', async (_, url: string) => {
    await shell.openExternal(url)
  })

  // AI Vision
  ipcMain.handle('ai:detectCaptionArea', async (_, imageDataUrl: string) => {
    return await visionManager.detectCaptionArea(imageDataUrl)
  })
}

// Two windows would overwrite each other's projects file
if (!app.requestSingleInstanceLock()) app.exit(0)

app.on('second-instance', () => {
  if (mainWindow?.isMinimized()) mainWindow.restore()
  mainWindow?.focus()
})

app.on('will-quit', () => downloaderManager.flushToDisk())

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.jkreels.desktop')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  setupMediaProtocol()
  registerIpcHandlers()
  registerVoiceRenderIpc()
  registerAutoIpc()

  // Run initial binary and GPU probes in background
  binaryManager.scanBinaries().catch(console.error)
  binaryManager.probeGpu().catch(console.error)

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
