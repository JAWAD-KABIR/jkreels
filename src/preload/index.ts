import { contextBridge, ipcRenderer } from 'electron'
import {
  JKReelsAPI,
  DownloadProgressPayload,
  ProjectItem,
  BinaryStatus,
  BackgroundAnalysisProgress,
  JobProgress,
  AutoProgress
} from '../shared/types'

const onJob = <T = JobProgress>(channel: string) => (callback: (p: T) => void) => {
  const handler = (_: any, p: T): void => callback(p)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api: JKReelsAPI = {
  binaries: {
    getBinaryStatus: () => ipcRenderer.invoke('binaries:getStatus'),
    updateYtDlp: () => ipcRenderer.invoke('binaries:updateYtDlp'),
    onBinaryStatusChanged: (callback: (status: BinaryStatus) => void) => {
      const handler = (_: any, status: BinaryStatus): void => callback(status)
      ipcRenderer.on('binaries:statusChanged', handler)
      return () => {
        ipcRenderer.removeListener('binaries:statusChanged', handler)
      }
    }
  },
  settings: {
    getSettings: () => ipcRenderer.invoke('settings:get'),
    saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
    testProviderKey: (req) => ipcRenderer.invoke('settings:testProviderKey', req),
    openFolder: (type) => ipcRenderer.invoke('settings:openFolder', type),
    selectFolder: (type) => ipcRenderer.invoke('settings:selectFolder', type),
    onSettingsUpdated: (callback: (updated: any) => void) => {
      const handler = (_: any, updated: any): void => callback(updated)
      ipcRenderer.on('settings:updated', handler)
      return () => {
        ipcRenderer.removeListener('settings:updated', handler)
      }
    }
  },
  project: {
    addUrls: (urls) => ipcRenderer.invoke('project:addUrls', urls),
    getProjects: () => ipcRenderer.invoke('project:getProjects'),
    getProject: (id) => ipcRenderer.invoke('project:getProject', id),
    updateProject: (id, updates) => ipcRenderer.invoke('project:updateProject', id, updates),
    deleteProject: (id) => ipcRenderer.invoke('project:deleteProject', id),
    onDownloadProgress: (callback: (data: DownloadProgressPayload) => void) => {
      const handler = (_: any, data: DownloadProgressPayload): void => callback(data)
      ipcRenderer.on('downloader:progress', handler)
      return () => {
        ipcRenderer.removeListener('downloader:progress', handler)
      }
    },
    onProjectUpdated: (callback: (project: ProjectItem) => void) => {
      const handler = (_: any, project: ProjectItem): void => callback(project)
      ipcRenderer.on('project:updated', handler)
      return () => {
        ipcRenderer.removeListener('project:updated', handler)
      }
    }
  },
  pipeline: {
    startBackgroundAnalysis: (params) =>
      ipcRenderer.invoke('pipeline:startBackgroundAnalysis', params),
    onProgress: (callback: (p: BackgroundAnalysisProgress) => void) => {
      const handler = (_: any, p: BackgroundAnalysisProgress): void => callback(p)
      ipcRenderer.on('pipeline:progress', handler)
      return () => {
        ipcRenderer.removeListener('pipeline:progress', handler)
      }
    }
  },
  script: {
    generateViralScript: (params) => ipcRenderer.invoke('script:generateViralScript', params),
    enhanceViralScript: (params) => ipcRenderer.invoke('script:enhanceViralScript', params),
    adaptScriptLanguage: (params) => ipcRenderer.invoke('script:adaptScriptLanguage', params)
  },
  agent: {
    state: () => ipcRenderer.invoke('agent:state'),
    setEnabled: (on) => ipcRenderer.invoke('agent:setEnabled', on),
    newKey: () => ipcRenderer.invoke('agent:newKey'),
    setDailyLimit: (n) => ipcRenderer.invoke('agent:setDailyLimit', n),
    copyLink: () => ipcRenderer.invoke('agent:copyLink')
  },
  music: {
    list: () => ipcRenderer.invoke('music:list'),
    add: () => ipcRenderer.invoke('music:add'),
    remove: (id) => ipcRenderer.invoke('music:remove', id)
  },
  voice: {
    list: () => ipcRenderer.invoke('voice:list'),
    listCloned: () => ipcRenderer.invoke('voice:listCloned'),
    generate: (p) => ipcRenderer.invoke('voice:generate', p),
    cancel: (projectId) => ipcRenderer.invoke('voice:cancel', projectId),
    clone: (p) => ipcRenderer.invoke('voice:clone', p),
    onProgress: onJob('voice:progress')
  },
  render: {
    pickMusic: () => ipcRenderer.invoke('render:pickMusic'),
    start: (p) => ipcRenderer.invoke('render:start', p),
    cancel: (projectId) => ipcRenderer.invoke('render:cancel', projectId),
    onProgress: onJob('render:progress'),
    showInFolder: (path) => ipcRenderer.invoke('render:showInFolder', path)
  },
  presets: {
    list: () => ipcRenderer.invoke('presets:list'),
    save: (preset) => ipcRenderer.invoke('presets:save', preset),
    remove: (id) => ipcRenderer.invoke('presets:remove', id)
  },
  auto: {
    start: (p) => ipcRenderer.invoke('auto:start', p),
    retry: (projectId) => ipcRenderer.invoke('auto:retry', projectId),
    cancel: (projectId) => ipcRenderer.invoke('auto:cancel', projectId),
    list: () => ipcRenderer.invoke('auto:list'),
    onProgress: onJob<AutoProgress>('auto:progress')
  },
  system: {
    getGpuInfo: () => ipcRenderer.invoke('system:getGpuInfo'),
    openExternal: (url) => ipcRenderer.invoke('system:openExternal', url)
  },
  ai: {
    detectCaptionArea: (imageDataUrl: string) => ipcRenderer.invoke('ai:detectCaptionArea', imageDataUrl)
  }
}

try {
  contextBridge.exposeInMainWorld('jkreels', api)
} catch (error) {
  console.error('[Preload] Failed to expose contextBridge API:', error)
}
