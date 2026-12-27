import { app, BrowserWindow, safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import { ApiKeyEntry, ProviderConfig, ProviderId, StudioSettings } from '../../shared/types'

const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'jkreels-settings.v3.json')
const SETTINGS_BACKUP_FILE = () => path.join(app.getPath('userData'), 'jkreels-settings.v3.backup.json')
const LEGACY_STUDIO_SETTINGS_FILE = () => path.join(app.getPath('userData'), 'studio-settings.json')
const LEGACY_SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json')

const ALL_POOL_IDS: ProviderId[] = ['script', 'vision', 'ai33']

interface PreservedEncryptedSecret {
encryptedApiKey: string
encryptionMode?: 'safeStorage' | 'b64'
}

type DecryptResult =
| { ok: true; value: string }
| { ok: false; preserved: PreservedEncryptedSecret }

const preservedSecretsByKeyId = new Map<string, PreservedEncryptedSecret>()

export function createDefaultSettings(): StudioSettings {
const defaultExportsDir = path.join(app.getPath('videos'), 'JKReels', 'exports')
const defaultWorkspaceDir = path.join(app.getPath('videos'), 'JKReels', 'workspace')

return {
workspaceDir: defaultWorkspaceDir,
exportsDir: defaultExportsDir,
providers: {
script: {
id: 'script',
baseUrl: '',
keys: [
{
id: 'script_key_1',
label: 'Primary Key',
baseUrl: '',
apiKey: '',
selectedModel: '',
availableModels: [],
status: 'unconfigured'
}
],
activeKeyIndex: 0,
selectedModel: '',
availableModels: [],
status: 'unconfigured'
},
vision: {
id: 'vision',
baseUrl: '',
keys: [
{
id: 'vision_key_1',
label: 'Primary Key',
baseUrl: '',
apiKey: '',
selectedModel: '',
availableModels: [],
status: 'unconfigured'
}
],
activeKeyIndex: 0,
selectedModel: '',
availableModels: [],
status: 'unconfigured'
},
ai33: {
id: 'ai33',
baseUrl: 'https://api.ai33.pro',
keys: [
{
id: 'ai33_key_1',
label: 'Primary Key',
baseUrl: 'https://api.ai33.pro',
apiKey: '',
selectedModel: '',
availableModels: [],
status: 'unconfigured'
}
],
activeKeyIndex: 0,
selectedModel: '',
availableModels: [],
status: 'unconfigured'
}
}
}
}

function encryptSecret(plain: string): { enc: string; mode: 'safeStorage' | 'b64' } {
if (!plain) return { enc: '', mode: 'b64' }
try {
if (safeStorage.isEncryptionAvailable()) {
return { enc: safeStorage.encryptString(plain).toString('base64'), mode: 'safeStorage' }
}
} catch {
// Fallback to base64 below if OS keychain unavailable
}
return { enc: Buffer.from(plain, 'utf8').toString('base64'), mode: 'b64' }
}

function looksCorruptedText(value: string): boolean {
return /[\uFFFD\x00-\x08\x0E-\x1F]/.test(value)
}

function decryptSecret(
enc?: string,
mode?: 'safeStorage' | 'b64',
legacyPlain?: string
): DecryptResult {
if (typeof enc === 'string' && enc.trim().length > 0) {
const rawEnc = enc.trim()
try {
const buf = Buffer.from(rawEnc, 'base64')
if (mode === 'b64') {
const decoded = buf.toString('utf8')
return { ok: true, value: decoded }
}
if (mode === 'safeStorage') {
if (safeStorage.isEncryptionAvailable()) {
const decrypted = safeStorage.decryptString(buf)
return { ok: true, value: decrypted }
}
return { ok: false, preserved: { encryptedApiKey: rawEnc, encryptionMode: 'safeStorage' } }
}
// Mode unspecified (legacy encrypted fields)
if (safeStorage.isEncryptionAvailable()) {
try {
const decrypted = safeStorage.decryptString(buf)
return { ok: true, value: decrypted }
} catch {
// Fall through to check if it was valid UTF-8 base64
}
}
const utf8 = buf.toString('utf8')
if (!utf8 || looksCorruptedText(utf8)) {
return { ok: false, preserved: { encryptedApiKey: rawEnc, encryptionMode: mode } }
}
return { ok: true, value: utf8 }
} catch {
return { ok: false, preserved: { encryptedApiKey: rawEnc, encryptionMode: mode } }
}
}

return { ok: true, value: typeof legacyPlain === 'string' ? legacyPlain : '' }
}

interface ExtractedRawKey {
sourceOldId: string
label: string
baseUrl: string
apiKey: string
selectedModel: string
availableModels: string[]
preserved?: PreservedEncryptedSecret
}

function extractKeysFromOldProvider(
raw: any,
oldPid: 'openai_oss' | 'gemini'
): ExtractedRawKey[] {
const savedP = raw?.providers?.[oldPid]
const providerBaseUrl = typeof savedP?.baseUrl === 'string' ? savedP.baseUrl.trim() : ''
const providerModel = typeof savedP?.selectedModel === 'string' ? savedP.selectedModel.trim() : ''
const providerModels = Array.isArray(savedP?.availableModels)
? savedP.availableModels.filter((m: unknown): m is string => typeof m === 'string')
: []

const results: ExtractedRawKey[] = []
const rawKeys: any[] = Array.isArray(savedP?.keys) ? savedP.keys : []

rawKeys.forEach((k, idx) => {
const dec = decryptSecret(k?.encryptedApiKey, k?.encryptionMode, k?.apiKey)
const plain = dec.ok ? dec.value.trim() : ''
const preserved = dec.ok ? undefined : dec.preserved
if (!plain && !preserved) return

results.push({
  sourceOldId: String(k?.id || `${oldPid}_${idx + 1}`),
  label: String(k?.label || (idx === 0 ? 'Primary Key' : `Backup Key #${idx + 1}`)),
  baseUrl: String(k?.baseUrl || providerBaseUrl || '').trim(),
  apiKey: plain,
  selectedModel: String(k?.selectedModel || providerModel || '').trim(),
  availableModels: Array.isArray(k?.availableModels)
    ? k.availableModels.filter((m: unknown): m is string => typeof m === 'string')
    : [...providerModels],
  preserved
})
})

if (results.length === 0) {
const legacyEnc =
oldPid === 'openai_oss'
? raw?.encryptedOpenAiApiKey || raw?.encryptedOssLlmApiKey
: raw?.encryptedGeminiApiKey
const legacyPlain =
oldPid === 'openai_oss'
? raw?.openAiApiKey || raw?.ossLlmApiKey
: raw?.geminiApiKey
const dec = decryptSecret(legacyEnc, legacyEnc ? 'safeStorage' : undefined, legacyPlain)
const plain = dec.ok ? dec.value.trim() : ''
const preserved = dec.ok ? undefined : dec.preserved
if (plain || preserved) {
results.push({
sourceOldId: `${oldPid}_legacy_1`,
label: 'Primary Key',
baseUrl: providerBaseUrl,
apiKey: plain,
selectedModel: providerModel,
availableModels: [...providerModels],
preserved
})
}
}

return results
}

function recoverGeminiKeysFromLegacySettingsFile(): ExtractedRawKey[] {
const legacyPath = LEGACY_SETTINGS_FILE()
if (!fs.existsSync(legacyPath)) return []

try {
const oldRaw = JSON.parse(fs.readFileSync(legacyPath, 'utf8'))
const recovered: ExtractedRawKey[] = []
const seen = new Set<string>()
const pushIfDecrypted = (
dec: DecryptResult,
meta: {
sourceOldId: string
label: string
baseUrl?: string
selectedModel?: string
availableModels?: string[]
}
) => {
if (!dec.ok) return
const trimmed = dec.value.trim()
if (!trimmed || seen.has(trimmed)) return
seen.add(trimmed)
recovered.push({
sourceOldId: meta.sourceOldId,
label: meta.label,
baseUrl: (meta.baseUrl || '').trim() || 'https://generativelanguage.googleapis.com/v1beta',
apiKey: trimmed,
selectedModel: (meta.selectedModel || '').trim(),
availableModels: Array.isArray(meta.availableModels) ? meta.availableModels : []
})
}

const oldGemini = oldRaw?.providers?.gemini
if (oldGemini && Array.isArray(oldGemini.keys)) {
  oldGemini.keys.forEach((k: any, idx: number) => {
    const dec = decryptSecret(k?.encryptedApiKey, k?.encryptionMode, k?.apiKey)
    pushIfDecrypted(dec, {
      sourceOldId: String(k?.id || `legacy_gemini_${idx + 1}`),
      label: String(k?.label || (idx === 0 ? 'Primary Key' : `Backup Key #${idx + 1}`)),
      baseUrl: k?.baseUrl || oldGemini.baseUrl,
      selectedModel: k?.selectedModel || oldGemini.selectedModel,
      availableModels: Array.isArray(k?.availableModels) ? k.availableModels : []
    })
  })
}

const legacyFields: Array<{ enc?: string; plain?: string; mode?: 'safeStorage' | 'b64' }> = [
  { enc: oldRaw?.encryptedGeminiApiKey, mode: 'safeStorage' },
  { enc: oldRaw?.encryptedApiKeys?.GEMINI_API_KEY, mode: 'safeStorage' },
  { enc: oldRaw?.secrets?.GEMINI_API_KEY, mode: 'safeStorage' },
  { plain: oldRaw?.geminiApiKey },
  { plain: oldRaw?.GEMINI_API_KEY }
]

legacyFields.forEach((f, idx) => {
  if (!f.enc && !f.plain) return
  const dec = decryptSecret(f.enc, f.mode, f.plain)
  pushIfDecrypted(dec, {
    sourceOldId: `legacy_settings_gemini_${idx + 1}`,
    label: 'Recovered Key',
    baseUrl: oldRaw?.geminiBaseUrl || oldGemini?.baseUrl,
    selectedModel: oldRaw?.geminiModel || oldRaw?.visionModel || oldGemini?.selectedModel
  })
})

return recovered
} catch (err) {
console.error('[SettingsStore] Failed reading legacy settings.json for recovery:', err)
return []
}
}

function buildMigratedPool(
poolId: 'script' | 'vision',
orderedSources: Array<{ oldPid: 'openai_oss' | 'gemini'; keys: ExtractedRawKey[] }>,
defaultConfig: ProviderConfig
): ProviderConfig {
const usedIds = new Set<string>()
const migratedKeys: ApiKeyEntry[] = []

for (const source of orderedSources) {
source.keys.forEach((k, idx) => {
let newId = `${poolId}_${source.oldPid}_${idx + 1}_${k.sourceOldId}`
while (usedIds.has(newId)) {
newId = `${newId}_dup`
}
usedIds.add(newId)

  if (k.preserved) {
    preservedSecretsByKeyId.set(newId, k.preserved)
  }

  migratedKeys.push({
    id: newId,
    label: k.label,
    baseUrl: k.baseUrl,
    apiKey: k.apiKey,
    selectedModel: k.selectedModel,
    availableModels: [...k.availableModels],
    status: 'unverified',
    cooldownUntil: undefined,
    lastError: undefined,
    lastErrorAt: undefined,
    lastErrorSource: undefined,
    lastCheckedAt: undefined,
    metaInfo: undefined
  })
})
}

if (migratedKeys.length === 0) {
return {
...defaultConfig,
keys: defaultConfig.keys.map((k) => ({ ...k }))
}
}

return {
id: poolId,
baseUrl: migratedKeys[0].baseUrl || '',
keys: migratedKeys,
activeKeyIndex: 0,
selectedModel: migratedKeys[0].selectedModel || '',
availableModels: [...migratedKeys[0].availableModels],
status: 'unverified'
}
}

function hydratePool(
pid: ProviderId,
raw: any,
defP: ProviderConfig
): ProviderConfig {
const savedP = raw?.providers?.[pid]
if (!savedP) {
return {
...defP,
keys: defP.keys.map((k) => ({ ...k }))
}
}

const rawKeys: any[] = Array.isArray(savedP.keys) ? savedP.keys : []
const hydratedKeys: ApiKeyEntry[] = rawKeys.map((k, idx) => {
const id = String(k?.id || `${pid}_key_${idx + 1}`)
const dec = decryptSecret(k?.encryptedApiKey, k?.encryptionMode, k?.apiKey)
const plainKey = dec.ok ? dec.value : ''
if (!dec.ok) {
preservedSecretsByKeyId.set(id, dec.preserved)
} else {
preservedSecretsByKeyId.delete(id)
}
const hasSecret = plainKey.trim().length > 0 || !dec.ok
const cooled = k?.status === 'cooldown' && !(Number(k?.cooldownUntil) > Date.now())

return {
  id,
  label: k?.label || (idx === 0 ? 'Primary Key' : `Backup Key #${idx + 1}`),
  baseUrl: k?.baseUrl ?? savedP.baseUrl ?? defP.baseUrl,
  apiKey: plainKey,
  selectedModel: k?.selectedModel ?? savedP.selectedModel ?? '',
  availableModels: Array.isArray(k?.availableModels) ? k.availableModels : [],
  // A test interrupted by closing the app must not lock the key
  // Cooldowns end by themselves
  status: (k?.status === 'testing' ? undefined : cooled ? (k?.metaInfo ? 'valid' : 'unverified') : k?.status) || (hasSecret ? 'unverified' : 'unconfigured'),
  lastError: cooled ? undefined : k?.lastError,
  lastErrorAt: k?.lastErrorAt,
  lastErrorSource: k?.lastErrorSource,
  lastCheckedAt: k?.lastCheckedAt,
  cooldownUntil: k?.cooldownUntil,
  metaInfo: k?.metaInfo
}
})

if (hydratedKeys.length === 0 && pid === 'ai33') {
const dec = decryptSecret(
raw?.encryptedAi33ApiKey,
raw?.encryptedAi33ApiKey ? 'safeStorage' : undefined,
raw?.ai33ApiKey
)
const plain = dec.ok ? dec.value : ''
if (plain || !dec.ok) {
const id = 'ai33_key_1'
if (!dec.ok) {
preservedSecretsByKeyId.set(id, dec.preserved)
}
hydratedKeys.push({
id,
label: 'Primary Key',
baseUrl: savedP.baseUrl || defP.baseUrl,
apiKey: plain,
selectedModel: savedP.selectedModel || '',
availableModels: Array.isArray(savedP.availableModels) ? savedP.availableModels : [],
status: 'unverified'
})
}
}

return {
id: pid,
baseUrl: savedP.baseUrl ?? defP.baseUrl,
keys: hydratedKeys.length > 0 ? hydratedKeys : defP.keys.map((k) => ({ ...k })),
activeKeyIndex: Number(savedP.activeKeyIndex || 0),
selectedModel: savedP.selectedModel || hydratedKeys[0]?.selectedModel || '',
availableModels: Array.isArray(savedP.availableModels) ? savedP.availableModels : [],
status: savedP.status || 'unconfigured',
lastError: savedP.lastError,
metaInfo: savedP.metaInfo
}
}

export function loadStudioSettings(): StudioSettings {
const defaults = createDefaultSettings()
const v3Path = SETTINGS_FILE()
let filePath = v3Path

if (!fs.existsSync(filePath)) {
if (fs.existsSync(LEGACY_STUDIO_SETTINGS_FILE())) {
filePath = LEGACY_STUDIO_SETTINGS_FILE()
} else if (fs.existsSync(LEGACY_SETTINGS_FILE())) {
filePath = LEGACY_SETTINGS_FILE()
} else {
return defaults
}
}

try {
const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
const merged: StudioSettings = {
workspaceDir: raw.workspaceDir || defaults.workspaceDir,
exportsDir: raw.exportsDir || defaults.exportsDir,
providers: {
script: { ...defaults.providers.script, keys: defaults.providers.script.keys.map((k) => ({ ...k })) },
vision: { ...defaults.providers.vision, keys: defaults.providers.vision.keys.map((k) => ({ ...k })) },
ai33: { ...defaults.providers.ai33, keys: defaults.providers.ai33.keys.map((k) => ({ ...k })) }
}
}

const missingScript = !raw?.providers?.script
const missingVision = !raw?.providers?.vision

if (missingScript || missingVision) {
  const oldOpenAiKeys = extractKeysFromOldProvider(raw, 'openai_oss')
  let oldGeminiKeys = extractKeysFromOldProvider(raw, 'gemini')

  const geminiHasNonEmpty = oldGeminiKeys.some((k) => k.apiKey.trim().length > 0 || Boolean(k.preserved))
  if (!geminiHasNonEmpty && filePath === v3Path) {
    const recovered = recoverGeminiKeysFromLegacySettingsFile()
    if (recovered.length > 0) {
      // The old file may name a model Google has retired since
      const newerModel = String(raw?.providers?.gemini?.selectedModel || '').trim()
      oldGeminiKeys = recovered.map((k) => ({ ...k, selectedModel: newerModel || k.selectedModel }))
    }
  }

  const oldScriptRoute = raw?.routing?.scriptProvider === 'gemini' ? 'gemini' : 'openai_oss'
  const oldVisionRoute = raw?.routing?.visionProvider === 'openai_oss' ? 'openai_oss' : 'gemini'

  const scriptOrder: Array<{ oldPid: 'openai_oss' | 'gemini'; keys: ExtractedRawKey[] }> =
    oldScriptRoute === 'gemini'
      ? [
          { oldPid: 'gemini', keys: oldGeminiKeys },
          { oldPid: 'openai_oss', keys: oldOpenAiKeys }
        ]
      : [
          { oldPid: 'openai_oss', keys: oldOpenAiKeys },
          { oldPid: 'gemini', keys: oldGeminiKeys }
        ]

  const visionOrder: Array<{ oldPid: 'openai_oss' | 'gemini'; keys: ExtractedRawKey[] }> =
    oldVisionRoute === 'openai_oss'
      ? [
          { oldPid: 'openai_oss', keys: oldOpenAiKeys },
          { oldPid: 'gemini', keys: oldGeminiKeys }
        ]
      : [
          { oldPid: 'gemini', keys: oldGeminiKeys },
          { oldPid: 'openai_oss', keys: oldOpenAiKeys }
        ]

  merged.providers.script = missingScript
    ? buildMigratedPool('script', scriptOrder, defaults.providers.script)
    : hydratePool('script', raw, defaults.providers.script)

  merged.providers.vision = missingVision
    ? buildMigratedPool('vision', visionOrder, defaults.providers.vision)
    : hydratePool('vision', raw, defaults.providers.vision)
} else {
  merged.providers.script = hydratePool('script', raw, defaults.providers.script)
  merged.providers.vision = hydratePool('vision', raw, defaults.providers.vision)
}

merged.providers.ai33 = hydratePool('ai33', raw, defaults.providers.ai33)

return merged
} catch (err) {
console.error('[SettingsStore] Failed to load settings from disk, returning defaults:', err)
return defaults
}
}

function isOldFormatFile(filePath: string): boolean {
try {
const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
return !raw?.providers?.script || !raw?.providers?.vision
} catch {
return false
}
}

function collectUndecryptableFromDisk(filePath: string): Map<string, PreservedEncryptedSecret> {
const map = new Map<string, PreservedEncryptedSecret>()
if (!fs.existsSync(filePath)) return map
try {
const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
const providersObj = raw?.providers || {}
for (const p of Object.values(providersObj) as any[]) {
if (!p || !Array.isArray(p.keys)) continue
for (const k of p.keys) {
if (!k?.id || !k?.encryptedApiKey) continue
const dec = decryptSecret(k.encryptedApiKey, k.encryptionMode, k.apiKey)
if (!dec.ok) {
map.set(String(k.id), dec.preserved)
}
}
}
} catch {
// Ignore read errors
}
return map
}

export function saveStudioSettings(settings: StudioSettings, broadcast = true): StudioSettings {
const filePath = SETTINGS_FILE()
const backupPath = SETTINGS_BACKUP_FILE()
fs.mkdirSync(path.dirname(filePath), { recursive: true })// Back up the old-format v3 file once before the first new-format save
if (fs.existsSync(filePath) && !fs.existsSync(backupPath) && isOldFormatFile(filePath)) {
try {
fs.copyFileSync(filePath, backupPath)
} catch (err) {
console.error('[SettingsStore] Failed to back up legacy settings file:', err)
throw new Error('Could not back up the old settings file, so nothing was changed.')
}
}

const diskUndecryptable = collectUndecryptableFromDisk(filePath)

const diskPayload: Record<string, unknown> = {
workspaceDir: settings.workspaceDir,
exportsDir: settings.exportsDir,
providers: {} as Record<ProviderId, unknown>
}

const providersOut = diskPayload.providers as Record<ProviderId, unknown>

ALL_POOL_IDS.forEach((pid) => {
const p = settings.providers[pid]
providersOut[pid] = {
...p,
keys: (p.keys || []).map((k) => {
const plain = (k.apiKey || '').trim()
const { apiKey: _stripPlainOnDisk, ...rest } = k

    if (!plain) {
      const preserved = preservedSecretsByKeyId.get(k.id) || diskUndecryptable.get(k.id)
      if (preserved) {
        return {
          ...rest,
          encryptedApiKey: preserved.encryptedApiKey,
          ...(preserved.encryptionMode ? { encryptionMode: preserved.encryptionMode } : {})
        }
      }
      return {
        ...rest,
        encryptedApiKey: '',
        encryptionMode: 'b64'
      }
    }

    preservedSecretsByKeyId.delete(k.id)
    const { enc, mode } = encryptSecret(plain)
    return {
      ...rest,
      encryptedApiKey: enc,
      encryptionMode: mode
    }
  })
}
})

const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
try {
fs.writeFileSync(tmpPath, JSON.stringify(diskPayload, null, 2), 'utf8')
fs.renameSync(tmpPath, filePath)
} catch (err) {
console.error('[SettingsStore] Failed to write settings to disk:', err)
try {
if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
} catch {
// Ignore cleanup error
}
// Never report a failed save as saved
throw new Error('Could not write the settings file to disk.')
}

const hydrated = loadStudioSettings()

if (broadcast) {
for (const win of BrowserWindow.getAllWindows()) {
if (!win.isDestroyed()) {
win.webContents.send('settings:updated', hydrated)
}
}
}

return hydrated
}
