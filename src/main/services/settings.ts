import { app } from 'electron'
import path from 'path'
import fs from 'fs'
import {
  KeyTestRequest,
  KeyTestResult,
  ProviderConfig,
  ProviderId,
  StudioSettings
} from '../../shared/types'
import { testProviderKey } from './apiVerifier'
import { loadStudioSettings, saveStudioSettings } from './settingsStore'

export { loadStudioSettings, saveStudioSettings }

export class SettingsManager {
  private static instance: SettingsManager

  private constructor() {
    this.ensureDirs()
  }

  public static getInstance(): SettingsManager {
    if (!SettingsManager.instance) {
      SettingsManager.instance = new SettingsManager()
    }
    return SettingsManager.instance
  }

  private ensureDirs(): void {
    try {
      const settings = this.getSettings()
      if (settings.workspaceDir && !fs.existsSync(settings.workspaceDir)) {
        fs.mkdirSync(settings.workspaceDir, { recursive: true })
      }
      if (settings.exportsDir && !fs.existsSync(settings.exportsDir)) {
        fs.mkdirSync(settings.exportsDir, { recursive: true })
      }
    } catch (err) {
      console.error('[Settings] Failed to create directories:', err)
    }
  }

  public getSettings(): StudioSettings {
    return loadStudioSettings()
  }

  public async testProvider(req: KeyTestRequest): Promise<KeyTestResult> {
    return await testProviderKey(req)
  }

  public saveStudioSettings(incoming: StudioSettings, broadcast = true): StudioSettings {
    const saved = saveStudioSettings(incoming, broadcast)
    this.ensureDirs()
    return saved
  }

  public getProviderKey(provider: ProviderId): string {
    const settings = this.getSettings()
    const cfg = settings.providers[provider]
    if (!cfg || !cfg.keys || cfg.keys.length === 0) return ''
    for (const k of cfg.keys) {
      if (k.apiKey && k.apiKey.trim().length > 0) return k.apiKey.trim()
    }
    return ''
  }

  public getProviderConfig(provider: ProviderId): ProviderConfig {
    return this.getSettings().providers[provider]
  }

  public getWorkspaceDir(): string {
    return this.getSettings().workspaceDir || path.join(app.getPath('videos'), 'JKReels', 'workspace')
  }

  public getExportsDir(): string {
    return this.getSettings().exportsDir
  }
}

export const settingsManager = SettingsManager.getInstance()
