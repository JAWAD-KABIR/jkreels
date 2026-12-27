import { app, clipboard, ipcMain } from 'electron'
import fs from 'fs'
import path from 'path'
import { Preset } from '../shared/types'
import { analyzeProject, sendToWindow, writeProjectScript } from './pipelineJobs'
import { AgentServer } from './services/agentServer'
import { AutoRunner } from './services/autoRunner'
import { downloaderManager } from './services/downloader'
import { PresetStore } from './services/presetStore'
import { cancelProjectJobs, generateVoice, renderProject } from './voiceRenderIpc'

const runner = new AutoRunner({
  getProjects: () => downloaderManager.getProjects(),
  updateProject: (id, updates) => void downloaderManager.updateProject(id, updates),
  fileExists: (file) => fs.existsSync(file),
  analyze: async ({ onProgress, ...p }) => void (await analyzeProject(p, onProgress)),
  writeScript: async ({ projectId, hookType, language }) => {
    const manifest = downloaderManager.getProject(projectId)?.manifest
    if (!manifest) throw new Error('The analysis is missing for this project.')
    return writeProjectScript({ manifest: { ...manifest, projectId }, hookType, language })
  },
  generateVoice: async ({ signal, onProgress, ...p }) => void (await generateVoice(p, { signal, onProgress })),
  render: ({ signal, onProgress, ...p }) => renderProject(p, { signal, onProgress }),
  emit: (p) => sendToWindow('auto:progress', p)
})

/** Stops everything running for a project that is being deleted. */
export function stopProject(id: string): void {
  runner.forget(id)
  cancelProjectJobs(id)
}

export function registerAutoIpc(): void {
  const store = new PresetStore(path.join(app.getPath('userData'), 'presets.json'))

  // Local page for a browser agent: same pipeline as "Apply & Run in Background"
  const agent = new AgentServer(
    {
      listPresets: () => store.list(),
      addUrls: async (urls) => downloaderManager.addUrls(urls),
      start: (leadId, preset) => runner.start(leadId, preset),
      cancel: (leadId) => runner.cancel(leadId),
      runs: () => runner.list(),
      getProjects: () => downloaderManager.getProjects(),
      onProjectsAdded: (items) => items.forEach((p) => sendToWindow('project:updated', p))
    },
    path.join(app.getPath('userData'), 'agent.json')
  )
  void agent.resume()
  app.on('before-quit', () => void agent.close())
  ipcMain.handle('agent:state', () => agent.state)
  ipcMain.handle('agent:setEnabled', async (_, on: boolean) => {
    await agent.setEnabled(on === true)
    return agent.state
  })
  ipcMain.handle('agent:newKey', async () => {
    await agent.newKey()
    return agent.state
  })
  ipcMain.handle('agent:setDailyLimit', (_, n: number) => {
    agent.setDailyLimit(Number(n))
    return agent.state
  })
  ipcMain.handle('agent:copyLink', () => clipboard.writeText(agent.link()))
  ipcMain.handle('presets:list', () => store.list())
  ipcMain.handle('presets:save', (_, input: Omit<Preset, 'id' | 'createdAt'>) => store.save(input))
  ipcMain.handle('presets:remove', (_, id: string) => store.remove(id))

  ipcMain.handle('auto:start', (_, p: { projectId: string; presetId: string }) => {
    const preset = store.list().find((x) => x.id === p.presetId)
    if (!preset) throw new Error('This preset no longer exists.')
    runner.start(p.projectId, preset)
  })
  ipcMain.handle('auto:retry', (_, projectId: string) => runner.retry(projectId))
  ipcMain.handle('auto:cancel', (_, projectId: string) => runner.cancel(projectId))
  ipcMain.handle('auto:list', () => runner.list())
}
