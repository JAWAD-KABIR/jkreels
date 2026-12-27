import React, { useEffect, useMemo, useState } from 'react'
import { Folder, FolderOpen } from 'lucide-react'
import {
ApiKeyEntry,
KeyTestResult,
ProviderConfig,
ProviderId,
StudioSettings
} from '../types'

interface Props {
isOpen?: boolean
initialSettings?: StudioSettings
onClose: () => void
onSaved?: (updated: StudioSettings) => void
onSettingsSaved?: (updated: StudioSettings) => void
}

const POOL_ORDER: ProviderId[] = ['script', 'vision', 'ai33']

const QUICK_FILL_URLS: Array<{ label: string; url: string }> = [
{ label: 'OpenAI', url: 'https://api.openai.com/v1' },
{ label: 'Groq', url: 'https://api.groq.com/openai/v1' },
{ label: 'Gemini', url: 'https://generativelanguage.googleapis.com/v1beta' },
{ label: 'NVIDIA', url: 'https://integrate.api.nvidia.com/v1' },
{ label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' }
]

const QUICK_FILL_URL_SET = new Set(QUICK_FILL_URLS.map((q) => q.url.toLowerCase()))

const PROVIDER_META: Record<
  ProviderId,
  { title: string; subtitle: string; defaultBaseUrl: string; keyPlaceholder: string; modelPlaceholder: string }
> = {
  script: { title: 'Script Writing Keys', subtitle: 'Any provider. Paste its base URL and key.', defaultBaseUrl: '', keyPlaceholder: 'Paste API key...', modelPlaceholder: 'Type or pick a model ID...' },
  vision: { title: 'Vision Analysis Keys', subtitle: 'Any provider. Paste its base URL and key. The model must be able to read images.', defaultBaseUrl: '', keyPlaceholder: 'Paste API key...', modelPlaceholder: 'Type or pick a vision model ID...' },
  ai33: { title: 'AI33.pro Voiceover', subtitle: 'ElevenLabs / MiniMax voice synthesis gateway', defaultBaseUrl: 'https://api.ai33.pro', keyPlaceholder: 'Paste AI33.pro API key...', modelPlaceholder: 'Type or pick a voice / model...' }
}

function makeEmptyKey(index: number, defaultBaseUrl: string): ApiKeyEntry {
return {
id: `key_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
label: index === 0 ? 'Primary Key' : `Backup Key #${index + 1}`,
baseUrl: defaultBaseUrl,
apiKey: '',
selectedModel: '',
availableModels: [],
status: 'unconfigured'
}
}

function detectSuggestedBaseUrl(apiKey: string, currentUrl: string): string | null {
const trimmedKey = apiKey.trim()
const normalizedUrl = currentUrl.trim().replace(/\/+$/, '').toLowerCase()
const canAutoSuggest = !normalizedUrl || QUICK_FILL_URL_SET.has(normalizedUrl)

if (!canAutoSuggest) return null

if (trimmedKey.startsWith('nvapi-')) {
return 'https://integrate.api.nvidia.com/v1'
}
if (trimmedKey.startsWith('gsk_')) {
return 'https://api.groq.com/openai/v1'
}
if (trimmedKey.startsWith('sk-or-')) {
return 'https://openrouter.ai/api/v1'
}
if (trimmedKey.startsWith('AIza')) {
return 'https://generativelanguage.googleapis.com/v1beta'
}
if (trimmedKey.startsWith('sk-')) {
return 'https://api.openai.com/v1'
}
return null
}

/** Only what the user can edit or test; live status changes are not unsaved edits. */
function editSignature(s: StudioSettings): string {
  return JSON.stringify([
    s.workspaceDir,
    s.exportsDir,
    POOL_ORDER.map((id) =>
      s.providers[id].keys.map((k) => [k.id, k.label, k.baseUrl, k.apiKey, k.selectedModel, k.availableModels, k.metaInfo || ''])
    )
  ])
}

function derivePoolStatus(keys: ApiKeyEntry[]): ProviderConfig['status'] {
if (keys.some((k) => k.status === 'valid')) return 'valid'
if (keys.some((k) => k.status === 'invalid')) return 'invalid'
if (keys.some((k) => k.apiKey.trim())) return 'unverified'
return 'unconfigured'
}

export const SettingsModal: React.FC<Props> = ({
isOpen = true,
initialSettings,
onClose,
onSaved,
onSettingsSaved
}) => {
const [loadedSettings, setLoadedSettings] = useState<StudioSettings | null>(initialSettings || null)

useEffect(() => {
if (isOpen && !initialSettings) {
window.jkreels.settings
.getSettings()
.then((s) => {
setLoadedSettings(s)
})
.catch(console.error)
} else if (initialSettings) {
setLoadedSettings(initialSettings)
}
}, [isOpen, initialSettings])

if (!isOpen || !loadedSettings) return null

return (
<SettingsModalContent
initialSettings={loadedSettings}
onClose={onClose}
onSaved={(updated) => {
if (onSaved) onSaved(updated)
if (onSettingsSaved) onSettingsSaved(updated)
}}
/>
)
}

const SettingsModalContent: React.FC<{
initialSettings: StudioSettings
onClose: () => void
onSaved: (updated: StudioSettings) => void
}> = ({ initialSettings, onClose, onSaved }) => {
const normalizedInitial = useMemo<StudioSettings>(() => {
const clone: StudioSettings = JSON.parse(JSON.stringify(initialSettings))
POOL_ORDER.forEach((id) => {
const defUrl = PROVIDER_META[id].defaultBaseUrl
if (!clone.providers[id]) {
clone.providers[id] = {
id,
baseUrl: defUrl,
keys: [makeEmptyKey(0, defUrl)],
activeKeyIndex: 0,
selectedModel: '',
availableModels: [],
status: 'unconfigured'
}
return
}
if (!clone.providers[id].keys || clone.providers[id].keys.length === 0) {
clone.providers[id].keys = [makeEmptyKey(0, defUrl)]
} else {
clone.providers[id].keys = clone.providers[id].keys.map((k, idx) => ({
...k,
baseUrl: k.baseUrl ?? clone.providers[id].baseUrl ?? defUrl,
availableModels: Array.isArray(k.availableModels) ? k.availableModels : [],
selectedModel: k.selectedModel || '',
label: k.label || (idx === 0 ? 'Primary Key' : `Backup Key #${idx + 1}`)
}))
}
})
return clone
}, [initialSettings])

const [settings, setSettings] = useState<StudioSettings>(normalizedInitial)
const [savedSnapshot, setSavedSnapshot] = useState(editSignature(normalizedInitial))
const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({})
const [saving, setSaving] = useState(false)
const [testingAll, setTestingAll] = useState(false)
const [globalError, setGlobalError] = useState<string | null>(null)
const [globalSuccess, setGlobalSuccess] = useState<string | null>(null)

const [now, setNow] = useState(Date.now())

// Changes a key's live status without counting as an unsaved edit
const patchLive = (fn: (k: ApiKeyEntry, pool: ProviderId) => ApiKeyEntry) => {
  const apply = (s: StudioSettings): StudioSettings => {
    const providers = { ...s.providers }
    POOL_ORDER.forEach((id) => {
      providers[id] = { ...providers[id], keys: providers[id].keys.map((k) => fn(k, id)) }
    })
    return { ...s, providers }
  }
  setSettings(apply)
}

// Cooldowns end on their own, even while this window is open
useEffect(() => {
  const timer = window.setInterval(() => {
    setNow(Date.now())
    const ended = (k: ApiKeyEntry) => k.status === 'cooldown' && !((k.cooldownUntil || 0) > Date.now())
    if (!POOL_ORDER.some((id) => settings.providers[id].keys.some(ended))) return
    patchLive((k) =>
      ended(k)
        ? { ...k, status: k.metaInfo ? 'valid' : 'unverified', cooldownUntil: undefined, lastError: undefined }
        : k
    )
  }, 1000)
  return () => window.clearInterval(timer)
}, [settings])

// Show results of jobs that run while this window is open
useEffect(() => {
  patchLive((k, pool) => {
    const live = initialSettings.providers[pool]?.keys.find((x) => x.id === k.id)
    if (!live || k.status === 'testing') return k
    if (live.apiKey !== k.apiKey || live.baseUrl !== k.baseUrl || live.selectedModel !== k.selectedModel) return k
    return {
      ...k,
      status: live.status,
      cooldownUntil: live.cooldownUntil,
      lastError: live.lastError,
      lastErrorAt: live.lastErrorAt,
      lastErrorSource: live.lastErrorSource
    }
  })
}, [initialSettings])

const handleModelChange = (id: ProviderId, keyId: string, val: string) => {
  updateProvider(id, (p) => {
    const nextKeys = p.keys.map((x) =>
      x.id === keyId
        ? {
            ...x,
            selectedModel: val,
            status: (x.apiKey.trim() ? 'unverified' : 'unconfigured') as ApiKeyEntry['status'],
            lastError: undefined,
            lastErrorAt: undefined,
            lastErrorSource: undefined,
            cooldownUntil: undefined,
            metaInfo: undefined
          }
        : x
    )
    return { ...p, keys: nextKeys, selectedModel: val || p.selectedModel, status: derivePoolStatus(nextKeys) }
  })
}

const isDirty = editSignature(settings) !== savedSnapshot

const updateProvider = (id: ProviderId, updater: (p: ProviderConfig) => ProviderConfig) => {
setGlobalSuccess(null)
setSettings((prev) => ({
...prev,
providers: {
...prev.providers,
[id]: updater(prev.providers[id])
}
}))
}

const handleClose = () => {
if (isDirty && !window.confirm('You have unsaved changes. Close without saving?')) {
return
}
onClose()
}

const handleRemoveKey = (providerId: ProviderId, keyEntry: ApiKeyEntry) => {
if (
keyEntry.apiKey.trim() &&
!window.confirm(`Remove "${keyEntry.label || 'this key'}"? This key has a value.`)
) {
return
}
updateProvider(providerId, (p) => {
const remaining = p.keys.filter((x) => x.id !== keyEntry.id)
const nextKeys =
remaining.length > 0 ? remaining : [makeEmptyKey(0, PROVIDER_META[providerId].defaultBaseUrl)]
return {
...p,
keys: nextKeys,
status: derivePoolStatus(nextKeys)
}
})
}

const handleCopyKeyToPool = (fromPool: 'script' | 'vision', sourceKey: ApiKeyEntry) => {
const targetPool: 'script' | 'vision' = fromPool === 'script' ? 'vision' : 'script'
const copied: ApiKeyEntry = {
id: `key_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
label: sourceKey.label || 'Copied Key',
baseUrl: sourceKey.baseUrl || '',
apiKey: sourceKey.apiKey || '',
selectedModel: sourceKey.selectedModel || '',
availableModels: [],
status: sourceKey.apiKey.trim() ? 'unverified' : 'unconfigured'
}

updateProvider(targetPool, (p) => {
  const isSingleEmptyPlaceholder =
    p.keys.length === 1 &&
    !p.keys[0].apiKey.trim() &&
    !p.keys[0].baseUrl.trim() &&
    !p.keys[0].selectedModel.trim()
  const nextKeys = isSingleEmptyPlaceholder ? [copied] : [...p.keys, copied]
  return {
    ...p,
    keys: nextKeys,
    status: derivePoolStatus(nextKeys)
  }
})

setGlobalSuccess(
  `Copied "${copied.label}" to ${targetPool === 'vision' ? 'Vision Analysis Keys' : 'Script Writing Keys'}.`
)
}

const handleBaseUrlChange = (providerId: ProviderId, keyId: string, newUrl: string) => {
updateProvider(providerId, (p) => {
const nextKeys = p.keys.map((x) =>
x.id === keyId
? {
...x,
baseUrl: newUrl,
availableModels: [],
status: (x.apiKey.trim() ? 'unverified' : 'unconfigured') as ApiKeyEntry['status'],
lastError: undefined,
lastErrorAt: undefined,
lastErrorSource: undefined,
cooldownUntil: undefined,
metaInfo: undefined
}
: x
)
return {
...p,
keys: nextKeys,
status: derivePoolStatus(nextKeys)
}
})
}

const handleTestSingleKey = async (
providerId: ProviderId,
keySnapshot: { id: string; baseUrl: string; apiKey: string; selectedModel: string }
): Promise<KeyTestResult> => {
setGlobalError(null)
const testBaseUrl = (keySnapshot.baseUrl || PROVIDER_META[providerId].defaultBaseUrl).trim()
const trimmedKey = keySnapshot.apiKey.trim()
const preferredModel = keySnapshot.selectedModel.trim()

updateProvider(providerId, (p) => ({
  ...p,
  keys: p.keys.map((k) =>
    k.id === keySnapshot.id ? { ...k, status: 'testing', lastError: undefined } : k
  )
}))

let res: KeyTestResult
try {
  res = await window.jkreels.settings.testProviderKey({
    provider: providerId,
    baseUrl: testBaseUrl,
    apiKey: trimmedKey,
    preferredModel: preferredModel || undefined
  })
} catch (err: any) {
  res = {
    ok: false,
    provider: providerId,
    latencyMs: 0,
    models: [],
    errorTitle: 'Verification Error',
    errorDetail: err?.message || 'Unexpected error during test.'
  }
}

setSettings((prev) => {
  const p = prev.providers[providerId]
  const updatedKeys = p.keys.map((k) => {
    if (k.id !== keySnapshot.id) return k
    if (res.ok) {
      const chosenModel = k.selectedModel.trim() || res.recommendedModel || res.models[0] || ''
      return {
        ...k,
        status: 'valid' as const,
        availableModels: res.models,
        selectedModel: chosenModel,
        lastError: undefined,
        lastErrorAt: undefined,
        lastErrorSource: undefined,
        cooldownUntil: undefined,
        metaInfo: res.metaInfo,
        lastCheckedAt: Date.now()
      }
    }
    return {
      ...k,
      status: (res.httpStatus === 401 ? 'invalid' : 'unverified') as ApiKeyEntry['status'],
      availableModels: res.models?.length ? res.models : k.availableModels,
      lastError: `${res.errorTitle || 'Verification failed'}: ${res.errorDetail || 'Check key and base URL'}`,
      lastErrorAt: Date.now(),
      lastErrorSource: 'test' as const,
      metaInfo: undefined,
      lastCheckedAt: Date.now()
    }
  })

  const firstValidKey = updatedKeys.find((k) => k.status === 'valid')

  return {
    ...prev,
    providers: {
      ...prev.providers,
      [providerId]: {
        ...p,
        keys: updatedKeys,
        status: derivePoolStatus(updatedKeys),
        availableModels: firstValidKey?.availableModels || (res.ok ? res.models : p.availableModels),
        selectedModel: firstValidKey?.selectedModel || p.selectedModel,
        metaInfo: res.ok ? res.metaInfo : p.metaInfo,
        lastError: res.ok ? undefined : `${res.errorTitle}: ${res.errorDetail}`
      }
    }
  }
})

return res
}

const handleTestAll = async () => {
setTestingAll(true)
setGlobalError(null)
setGlobalSuccess(null)

const tasks: Array<Promise<{ pool: ProviderId; label: string; res: KeyTestResult }>> = []

for (const poolId of POOL_ORDER) {
  const cfg = settings.providers[poolId]
  for (const k of cfg.keys) {
    if (!k.apiKey.trim()) continue
    const snapshot = {
      id: k.id,
      baseUrl: k.baseUrl || cfg.baseUrl || PROVIDER_META[poolId].defaultBaseUrl,
      apiKey: k.apiKey,
      selectedModel: k.selectedModel || ''
    }
    const label = k.label || k.id
    tasks.push(
      handleTestSingleKey(poolId, snapshot).then((res) => ({
        pool: poolId,
        label,
        res
      }))
    )
  }
}

if (tasks.length === 0) {
  setGlobalError('No API keys to test. Paste at least one key first.')
  setTestingAll(false)
  return
}

try {
  const results = await Promise.all(tasks)
  const failures = results.filter((r) => !r.res.ok)
  if (failures.length > 0) {
    setGlobalError(
      `Tested ${results.length} key(s): ${results.length - failures.length} passed, ${failures.length} failed:\n• ${failures
        .map((f) => `${PROVIDER_META[f.pool].title} (${f.label}): ${f.res.errorDetail || f.res.errorTitle}`)
        .join('\n• ')}`
    )
  } else {
    setGlobalSuccess(`✓ All ${results.length} configured key(s) passed live verification.`)
  }
} finally {
  setTestingAll(false)
}
}

const handleSelectFolder = async (type: 'workspace' | 'exports') => {
const selected = await window.jkreels.settings.selectFolder(type)
if (selected) {
setGlobalSuccess(null)
setSettings((prev) => ({
...prev,
[type === 'workspace' ? 'workspaceDir' : 'exportsDir']: selected
}))
}
}

const handleOpenFolder = async (type: 'workspace' | 'exports') => {
await window.jkreels.settings.openFolder(type)
}

const handleSave = async () => {
setSaving(true)
setGlobalError(null)
setGlobalSuccess(null)

try {
  const persisted: StudioSettings = await window.jkreels.settings.saveSettings(settings)
  setSettings(persisted)
  setSavedSnapshot(editSignature(persisted))
  setGlobalSuccess('✓ Settings saved to disk. Keys are stored encrypted.')
  onSaved(persisted)
} catch (err: any) {
  setGlobalError(err?.message || 'Failed to save settings.')
} finally {
  setSaving(false)
}
}

return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0d111a] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Studio Settings &amp; API Keys</h2>
            <p className="text-xs text-slate-400">
              Add keys from any provider for scripts and vision. If one fails, the next key is tried.
            </p>
          </div>
          <button onClick={handleClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white">
            ✕
          </button>
        </div>

    <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
      {globalError && (
        <div className="whitespace-pre-wrap rounded-xl border border-rose-500/60 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
          {globalError}
        </div>
      )}
      {globalSuccess && (
        <div className="rounded-xl border border-emerald-500/60 bg-emerald-950/50 px-4 py-3 text-xs text-emerald-200">
          {globalSuccess}
        </div>
      )}

      {POOL_ORDER.map((id) => {
        const meta = PROVIDER_META[id]
        const cfg = settings.providers[id]
        const hasValid = cfg.keys.some((k) => k.status === 'valid')
        const hasInvalid = cfg.keys.some((k) => k.status === 'invalid')
        const isLlmPool = id === 'script' || id === 'vision'

        return (
          <div
            key={id}
            className={`rounded-xl border p-4 ${
              hasInvalid
                ? 'border-rose-500/70 bg-rose-950/15'
                : hasValid
                  ? 'border-emerald-500/40 bg-emerald-950/10'
                  : 'border-slate-800 bg-[#131926]'
            }`}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">{meta.title}</h3>
                <p className="text-xs text-slate-400">{meta.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateProvider(id, (p) => ({
                    ...p,
                    keys: [...p.keys, makeEmptyKey(p.keys.length, meta.defaultBaseUrl)]
                  }))
                }
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                + Add Key
              </button>
            </div>

            <div className="space-y-3">
              {cfg.keys.map((k, idx) => {
                return (
                  <div key={k.id} className="rounded-lg border border-slate-800 bg-[#0a0e17] p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <input
                        type="text"
                        value={k.label}
                        placeholder={idx === 0 ? 'Primary Key' : `Backup Key #${idx + 1}`}
                        onChange={(e) => {
                          const newLabel = e.target.value
                          updateProvider(id, (p) => ({
                            ...p,
                            keys: p.keys.map((x) => (x.id === k.id ? { ...x, label: newLabel } : x))
                          }))
                        }}
                        className="w-48 rounded border border-transparent bg-transparent px-1 py-0.5 font-semibold text-slate-200 hover:border-slate-700 focus:border-indigo-500 focus:bg-[#0d121d] focus:outline-none"
                      />
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            k.status === 'valid'
                              ? 'text-emerald-400'
                              : k.status === 'invalid'
                                ? 'text-rose-400'
                                : k.status === 'cooldown'
                                  ? 'text-amber-400'
                                  : 'text-slate-400'
                          }`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              k.status === 'valid'
                                ? 'bg-emerald-400'
                                : k.status === 'invalid'
                                  ? 'bg-rose-500'
                                  : k.status === 'testing'
                                    ? 'bg-indigo-400 animate-ping'
                                    : k.status === 'cooldown'
                                      ? 'bg-amber-400'
                                      : 'bg-slate-500'
                            }`}
                          />
                          {k.status === 'valid'
                            ? 'Verified'
                            : k.status === 'invalid'
                              ? 'Invalid'
                              : k.status === 'testing'
                                ? 'Testing...'
                                : k.status === 'cooldown'
                                  ? `Cooldown ${Math.max(1, Math.ceil(((k.cooldownUntil || 0) - now) / 1000))}s`
                                  : k.apiKey.trim()
                                    ? 'Unverified'
                                    : 'Empty'}
                        </span>
                        {isLlmPool && (
                          <button
                            type="button"
                            onClick={() => handleCopyKeyToPool(id, k)}
                            className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-indigo-500/60 hover:text-white"
                          >
                            {id === 'script' ? 'Copy to Vision' : 'Copy to Script'}
                          </button>
                        )}
                        {cfg.keys.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveKey(id, k)}
                            className="text-rose-400 hover:text-rose-300"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Row 1: Per-Key Base URL + Quick-Fill */}
                    <div className="mb-2">
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                        <label className="text-[10px] font-medium text-slate-400">
                          Base URL
                        </label>
                        {isLlmPool && (
                          <div className="flex flex-wrap items-center gap-1">
                            {QUICK_FILL_URLS.map((qf) => (
                              <button
                                key={qf.label}
                                type="button"
                                onClick={() => handleBaseUrlChange(id, k.id, qf.url)}
                                className="rounded border border-slate-700/80 bg-[#0d121d] px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-indigo-500/60 hover:text-white"
                              >
                                {qf.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <input
                        type="text"
                        value={k.baseUrl || ''}
                        placeholder={meta.defaultBaseUrl || 'https://...'}
                        onChange={(e) => handleBaseUrlChange(id, k.id, e.target.value)}
                        className="w-full rounded-md border border-slate-700 bg-[#0d121d] px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    {/* Row 2: API Key + Test Key */}
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type={revealedKeys[k.id] ? 'text' : 'password'}
                          value={k.apiKey}
                          placeholder={meta.keyPlaceholder}
                          onChange={(e) => {
                            const val = e.target.value
                            updateProvider(id, (p) => {
                              const nextKeys = p.keys.map((x) => {
                                if (x.id !== k.id) return x
                                const suggestedUrl = isLlmPool
                                  ? detectSuggestedBaseUrl(val, x.baseUrl || '')
                                  : null
                                return {
                                  ...x,
                                  apiKey: val,
                                  baseUrl: suggestedUrl ?? x.baseUrl,
                                  availableModels: [],
                                  status: (val.trim()
                                    ? 'unverified'
                                    : 'unconfigured') as ApiKeyEntry['status'],
                                  lastError: undefined,
                                  lastErrorAt: undefined,
                                  lastErrorSource: undefined,
                                  cooldownUntil: undefined,
                                  metaInfo: undefined
                                }
                              })
                              return {
                                ...p,
                                keys: nextKeys,
                                status: derivePoolStatus(nextKeys)
                              }
                            })
                          }}
                          className="w-full rounded-md border border-slate-700 bg-[#0d121d] px-3 py-1.5 pr-14 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedKeys((prev) => ({ ...prev, [k.id]: !prev[k.id] }))
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 hover:text-white"
                        >
                          {revealedKeys[k.id] ? 'Hide' : 'Show'}
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={!k.apiKey.trim() || k.status === 'testing'}
                        onClick={() =>
                          handleTestSingleKey(id, {
                            id: k.id,
                            baseUrl: k.baseUrl || cfg.baseUrl || meta.defaultBaseUrl,
                            apiKey: k.apiKey,
                            selectedModel: k.selectedModel || ''
                          })
                        }
                        className="rounded-md border border-indigo-500/60 bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/40 disabled:opacity-40"
                      >
                        {k.status === 'testing' ? 'Testing...' : 'Test Key'}
                      </button>
                    </div>

                    {/* Row 3: Single Model Input + Datalist */}
                    <div className="mt-2">
                      <label className="mb-0.5 block text-[10px] font-medium text-slate-400">
                        Model
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={k.selectedModel || ''}
                          placeholder={meta.modelPlaceholder}
                          onChange={(e) => handleModelChange(id, k.id, e.target.value)}
                          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#0d121d] px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                        />
                        {/* A real list: typing suggestions hide every model except the one already filled in */}
                        <select
                          value={k.availableModels.includes(k.selectedModel) ? k.selectedModel : ''}
                          disabled={k.availableModels.length === 0}
                          onChange={(e) => e.target.value && handleModelChange(id, k.id, e.target.value)}
                          className="w-64 rounded-md border border-slate-700 bg-[#0d121d] px-2 py-1.5 text-xs text-slate-100 disabled:opacity-50"
                        >
                          <option value="">
                            {k.availableModels.length > 0
                              ? `Choose from ${k.availableModels.length} models...`
                              : 'Press Test Key to load models'}
                          </option>
                          {k.availableModels.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {k.metaInfo && k.status === 'valid' && (
                      <p className="mt-1.5 text-[11px] text-emerald-400">✓ {k.metaInfo}</p>
                    )}

                    {k.lastError && (
                        <div className="mt-2 rounded border border-rose-500/50 bg-rose-950/40 p-2 text-[11px] text-rose-300">
                          <span className="font-semibold text-rose-200">
                            {k.lastErrorSource === 'runtime' ? '⚠️ Runtime Failure' : '❌ Test Error'}
                            {k.lastErrorAt ? ` (${new Date(k.lastErrorAt).toLocaleTimeString()})` : ''}:
                          </span>{' '}
                          {k.lastError}
                        </div>
                      )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}

      {/* Local Storage Folders */}
      <div className="rounded-xl border border-slate-800 bg-[#131926] p-4">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Local Storage Folders
        </h3>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-slate-300">Workspace Directory</label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={settings.workspaceDir || ''}
                className="flex-1 rounded-lg border border-slate-700 bg-[#0a0e17] px-3 py-2 text-xs text-slate-300"
              />
              <button
                type="button"
                onClick={() => handleSelectFolder('workspace')}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Folder className="h-3.5 w-3.5" />
                Browse
              </button>
              <button
                type="button"
                onClick={() => handleOpenFolder('workspace')}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Open
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">Exports Directory</label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={settings.exportsDir}
                className="flex-1 rounded-lg border border-slate-700 bg-[#0a0e17] px-3 py-2 text-xs text-slate-300"
              />
              <button
                type="button"
                onClick={() => handleSelectFolder('exports')}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Folder className="h-3.5 w-3.5" />
                Browse
              </button>
              <button
                type="button"
                onClick={() => handleOpenFolder('exports')}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Open
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div className="flex items-center justify-between border-t border-slate-800 px-6 py-4">
      <span className="text-xs text-slate-400">
        {isDirty ? '● Unsaved changes' : '✓ All settings synced to disk'}
      </span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleClose}
          className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
        >
          Close
        </button>
        <button
          type="button"
          onClick={handleTestAll}
          disabled={testingAll}
          className="rounded-lg border border-indigo-500/60 bg-indigo-600/20 px-4 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/40 disabled:opacity-50"
        >
          {testingAll ? 'Testing All...' : 'Test All'}
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !isDirty}
          className={`rounded-lg px-5 py-2 text-xs font-semibold transition ${
            !isDirty
              ? 'border border-emerald-500/40 bg-emerald-500/20 text-emerald-300 cursor-default'
              : 'bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50'
          }`}
        >
          {saving ? 'Saving...' : isDirty ? 'Save' : '✓ Settings Saved'}
        </button>
      </div>
    </div>
  </div>
</div>
)
}
