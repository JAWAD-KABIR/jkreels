import { net } from 'electron'
import { ApiKeyEntry, ProviderConfig, ProviderId, StudioSettings } from '../../shared/types'
import { loadStudioSettings, saveStudioSettings } from './settingsStore'

export interface KeyCallResult<T> {
  data: T
  providerUsed: string // host of the key that answered
  keyLabelUsed: string
  modelUsed: string
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 75000
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const fetchFn = typeof net !== 'undefined' && typeof net.fetch === 'function' ? net.fetch : fetch
    return (await fetchFn(url, { ...init, signal: controller.signal })) as unknown as Response
  } finally {
    clearTimeout(timer)
  }
}

function getOrderedCandidateKeys(providerCfg: ProviderConfig): ApiKeyEntry[] {
  const now = Date.now()
  const configured = (providerCfg.keys || []).filter((k) => k.apiKey && k.apiKey.trim().length > 0)
  if (configured.length === 0) return []

  // Rotate starting from activeKeyIndex so load distributes evenly
  const start = providerCfg.activeKeyIndex % configured.length
  const rotated = [...configured.slice(start), ...configured.slice(0, start)]

  // Prefer healthy keys not in cooldown first; put cooled-down keys at the end as last resort
  if (rotated.every((k) => k.status === 'invalid')) return rotated // try once anyway

  const ready = rotated.filter((k) => k.status !== 'invalid' && (!k.cooldownUntil || k.cooldownUntil <= now))
  const cooling = rotated.filter((k) => k.status !== 'invalid' && k.cooldownUntil && k.cooldownUntil > now)
  return [...ready, ...cooling]
}

function isRetryableStatus(status?: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504
}

/**
 * Writes one key's status onto the CURRENT settings on disk. Saving the snapshot taken when
 * the job started would wipe any key or setting the user changed while it was running.
 */
function patchKey(providerId: ProviderId, keyId: string, patch: Partial<ApiKeyEntry>, advance = false): void {
  const fresh = loadStudioSettings()
  const cfg = fresh.providers[providerId]
  const idx = cfg.keys.findIndex((k) => k.id === keyId)
  if (idx < 0) return // key was removed meanwhile
  Object.assign(cfg.keys[idx], patch)
  if (advance) cfg.activeKeyIndex = (idx + 1) % cfg.keys.length
  try {
    saveStudioSettings(fresh, true)
  } catch (err) {
    console.error('[KeyPool] Could not save key status:', err) // must not fail the job itself
  }
}

export function cleanBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/i, '').replace(/\/+$/, '')
}

function redact(text: string, secret: string): string {
  const s = secret.trim()
  return s ? text.split(s).join('[key]') : text
}

/** Providers wrap the useful sentence in JSON. */
function readableError(text?: string): string {
  if (!text) return 'empty response'
  try {
    const j = JSON.parse(text)
    return String((Array.isArray(j) ? j[0] : j)?.error?.message || j?.message || j?.detail || text)
  } catch {
    return text
  }
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host
  } catch {
    return baseUrl || 'no base URL'
  }
}

/** Runs an API operation across every key of one job's pool, moving past any that fail. */
export async function executeWithKeyRotation<T>(params: {
  settings: StudioSettings
  job: Exclude<ProviderId, 'ai33'>
  operation: (ctx: {
    baseUrl: string
    apiKey: string
    model: string
  }) => Promise<{ ok: boolean; status?: number; errorText?: string; retryAfterMs?: number; data?: T }>
}): Promise<KeyCallResult<T>> {
  const { settings, job, operation } = params
  let candidates = getOrderedCandidateKeys(settings.providers[job])
  if (candidates.length === 0) throw new Error(`No ${job} API key added in Settings.`)

  let attemptErrors: string[] = []

  // If every key is only rate limited for a moment, wait it out and go round again
  for (let round = 0; round < 3; round++) {
    attemptErrors = []
    const waits: number[] = []

    for (const keyEntry of candidates) {
      const keyBaseUrl = cleanBaseUrl(keyEntry.baseUrl || '')
      const keyModel = (keyEntry.selectedModel || '').trim()
      const host = hostOf(keyBaseUrl)
      const where = `[${keyEntry.label}] ${host} / ${keyModel || 'no model'}`

      if (!keyBaseUrl || !keyModel) {
        attemptErrors.push(`${where}: ${keyBaseUrl ? 'no model chosen' : 'no base URL'}`)
        continue
      }

      let failure: string
      let cooldownMs = 60_000
      let patch: Partial<ApiKeyEntry> = {}

      try {
        const res = await operation({
          baseUrl: keyBaseUrl,
          apiKey: keyEntry.apiKey.trim(),
          model: keyModel
        })

        if (res.ok && res.data !== undefined) {
          patchKey(
            job,
            keyEntry.id,
            {
              status: 'valid',
              cooldownUntil: undefined,
              lastError: undefined,
              lastErrorAt: undefined,
              lastErrorSource: undefined
            },
            true
          )
          return {
            data: res.data,
            providerUsed: host,
            keyLabelUsed: keyEntry.label,
            modelUsed: keyModel
          }
        }

        failure = `${where}: HTTP ${res.status || 'ERR'}: ${redact(readableError(res.errorText), keyEntry.apiKey).slice(0, 400)}`
        if (res.status === 401) {
          patch = { status: 'invalid' }
        } else if (isRetryableStatus(res.status)) {
          if (res.retryAfterMs) {
            cooldownMs = Math.min(15 * 60_000, res.retryAfterMs + 1000)
            waits.push(res.retryAfterMs + 1000)
          }
          patch = { status: 'cooldown', cooldownUntil: Date.now() + cooldownMs }
        }
      } catch (err: any) {
        failure =
          err?.name === 'AbortError'
            ? `${where}: request timed out`
            : `${where}: network error: ${redact(String(err?.message || 'unknown'), keyEntry.apiKey)}`
        patch = { status: 'cooldown', cooldownUntil: Date.now() + cooldownMs }
      }

      attemptErrors.push(failure)
      patchKey(job, keyEntry.id, {
        ...patch,
        lastError: failure,
        lastErrorAt: Date.now(),
        lastErrorSource: 'runtime'
      })
    }

    const wait = waits.length > 0 ? Math.min(...waits) : Infinity
    if (wait > 65_000 || round === 2) break
    await new Promise((resolve) => setTimeout(resolve, wait))
    candidates = getOrderedCandidateKeys(loadStudioSettings().providers[job])
  }

  throw new Error(
    `All ${job} API keys failed (${attemptErrors.length} tried):\n• ${attemptErrors.join('\n• ')}`
  )
}
