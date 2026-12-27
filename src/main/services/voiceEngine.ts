import fs from 'fs'
import path from 'path'
import { Voice } from '../../shared/types'

const DEFAULT_BASE_URL = 'https://api.ai33.pro'
const API_TIMEOUT_MS = 30_000
const LONG_TIMEOUT_MS = 120_000
const POLL_INTERVAL_MS = 3_000
const MAX_POLL_DURATION_MS = 10 * 60 * 1000
const MAX_CONSECUTIVE_NETWORK_ERRORS = 10
const MAX_TEXT_LENGTH = 8_000
const MAX_CLONE_FILE_BYTES = 10 * 1024 * 1024
const MAX_CLONE_NAME_LENGTH = 60
const MAX_VOICE_PAGES = 10
const VOICE_PAGE_SIZE = 100
const MIN_AUDIO_BYTES = 1_000

const KNOWN_VOICE_PREFIXES = [
  'elevenlabs_',
  'minimax',
  'clone',
  'edge_',
  'kokoro_',
  'vbee_',
  'fishaudio_'
]

const WAIT_STATUS_RE = /^(busy|queued|processing|pending|running|waiting|in[\s_-]?progress|doing)$/i
const WAIT_TEXT_RE = /(busy|queued|processing|pending|running|waiting|in progress|doing)/i
const DONE_STATUS_RE = /^(done|completed|success)$/i
const FAIL_STATUS_RE = /^(error|failed)$/i

export interface VoiceCtx {
  baseUrl: string
  apiKey: string
  signal?: AbortSignal
}

class CancelledError extends Error {
  constructor() {
    super('Voice generation cancelled')
    this.name = 'CancelledError'
  }
}

function isCancelledError(err: unknown): boolean {
  return err instanceof CancelledError || (err instanceof Error && err.message === 'Voice generation cancelled')
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CancelledError()
  }
}

function redactKey(text: string, apiKey: string): string {
  if (!text || !apiKey) return text
  const trimmed = apiKey.trim()
  if (!trimmed) return text
  const encoded = encodeURIComponent(trimmed)
  return text.split(trimmed).join('[REDACTED]').split(encoded).join('[REDACTED]')
}

function snippet(text: string, apiKey: string): string {
  return redactKey(text.replace(/\s+/g, ' ').trim().slice(0, 300), apiKey)
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
  const stripped = trimmed.replace(/\/v[13]$/i, '').replace(/\/+$/, '')
  const parsed = new URL(stripped || DEFAULT_BASE_URL)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported API URL protocol: ${parsed.protocol}`)
  }
  return stripped || DEFAULT_BASE_URL
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null
}

function asString(val: unknown): string {
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number' && Number.isFinite(val)) return String(val)
  return ''
}

function normalizeVoiceId(rawId: string, provider: string): string {
  const id = rawId.trim()
  if (!id) return ''
  if (KNOWN_VOICE_PREFIXES.some((prefix) => id.startsWith(prefix))) {
    return id
  }
  if (provider === 'elevenlabs') {
    return `elevenlabs_${id}`
  }
  if (provider === 'clone') {
    return `clone_${id}`
  }
  return id
}

function guessAudioMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  switch (ext) {
    case '.wav':
      return 'audio/wav'
    case '.ogg':
      return 'audio/ogg'
    case '.m4a':
      return 'audio/mp4'
    case '.flac':
      return 'audio/flac'
    case '.webm':
      return 'audio/webm'
    default:
      return 'audio/mpeg'
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  apiKey: string,
  externalSignal?: AbortSignal
): Promise<Response> {
  checkAborted(externalSignal)

  const controller = new AbortController()
  let timedOut = false

  const onExternalAbort = (): void => {
    controller.abort()
  }

  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }

  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (err: unknown) {
    if (externalSignal?.aborted) {
      throw new CancelledError()
    }
    if (timedOut) {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`)
    }
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(redactKey(`Network request failed: ${msg}`, apiKey))
  } finally {
    clearTimeout(timer)
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
}

async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  checkAborted(signal)
  await new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new CancelledError())
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}

async function safeUnlink(filePath: string): Promise<void> {
  try {
    await fs.promises.unlink(filePath)
  } catch {
    // Ignore missing/cleanup error
  }
}

async function safeRename(fromPath: string, toPath: string): Promise<void> {
  try {
    await fs.promises.rename(fromPath, toPath)
  } catch {
    await safeUnlink(toPath)
    await fs.promises.rename(fromPath, toPath)
  }
}

function parseJsonStrict(rawText: string, apiKey: string, contextLabel: string): unknown {
  try {
    return JSON.parse(rawText)
  } catch {
    throw new Error(`${contextLabel}: expected JSON response, got: ${snippet(rawText, apiKey)}`)
  }
}

function extractVoiceListItems(parsed: unknown): unknown[] | null {
  const root = asRecord(parsed)
  if (!root) {
    return Array.isArray(parsed) ? parsed : null
  }
  if (Array.isArray(root.data)) return root.data
  const dataObj = asRecord(root.data)
  if (dataObj) {
    if (Array.isArray(dataObj.voices)) return dataObj.voices
    if (Array.isArray(dataObj.items)) return dataObj.items
  }
  if (Array.isArray(root.voices)) return root.voices
  if (Array.isArray(root.items)) return root.items
  return null
}

function parseVoiceEntry(raw: unknown, provider: string): Voice | null {
  const obj = asRecord(raw)
  if (!obj) return null

  const rawId = asString(obj.voice_id) || asString(obj.id)
  if (!rawId) return null

  const id = normalizeVoiceId(rawId, provider)
  const labels = asRecord(obj.labels)
  const languages = Array.isArray(obj.languages) ? obj.languages : []
  const firstLang = asRecord(languages[0])

  const name = asString(obj.name) || asString(obj.voice_name) || id
  const previewUrl =
    asString(obj.preview_url) ||
    asString(firstLang?.preview_url) ||
    asString(obj.sample_audio) ||
    asString(obj.preview) ||
    ''
  const gender = (asString(obj.gender) || asString(labels?.gender) || '').toLowerCase()
  const accent =
    asString(obj.accent) ||
    asString(labels?.accent) ||
    asString(obj.language) ||
    asString(labels?.language) ||
    ''
  const description =
    asString(obj.description) ||
    asString(labels?.description) ||
    asString(labels?.use_case) ||
    asString(obj.use_case) ||
    ''

  return {
    id,
    name,
    provider,
    gender,
    accent,
    description,
    previewUrl
  }
}

async function fetchProviderVoices(
  baseUrl: string,
  apiKey: string,
  provider: 'elevenlabs' | 'minimax' | 'clone',
  signal?: AbortSignal
): Promise<Voice[]> {
  const seenIds = new Set<string>()
  const collected: Voice[] = []

  for (let page = 1; page <= MAX_VOICE_PAGES; page++) {
    checkAborted(signal)
    const url = `${baseUrl}/v3/voices?provider=${encodeURIComponent(provider)}&page=${page}&page_size=${VOICE_PAGE_SIZE}`
    const res = await fetchWithTimeout(
      url,
      {
        method: 'GET',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'application/json'
        }
      },
      API_TIMEOUT_MS,
      apiKey,
      signal
    )

    const rawText = await res.text()

    if (res.status === 401) {
      throw new Error('AI33.pro API key was rejected or has no credits left (HTTP 401).')
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${snippet(rawText, apiKey) || res.statusText}`)
    }

    const parsed = parseJsonStrict(rawText, apiKey, `${provider} voices page ${page}`)
    const items = extractVoiceListItems(parsed)
    if (!items) {
      throw new Error(`Unexpected ${provider} voices response shape: ${snippet(rawText, apiKey)}`)
    }

    let addedOnPage = 0
    for (const item of items) {
      const voice = parseVoiceEntry(item, provider)
      if (!voice || seenIds.has(voice.id)) continue
      seenIds.add(voice.id)
      collected.push(voice)
      addedOnPage++
    }

    if (items.length < VOICE_PAGE_SIZE || addedOnPage === 0) {
      break
    }
  }

  return collected
}

/** Only the voices cloned on this AI33 account. */
export async function listClonedVoices(ctx: VoiceCtx): Promise<Voice[]> {
  const apiKey = (ctx.apiKey || '').trim()
  if (!apiKey) throw new Error('AI33.pro API key is missing. Add it in Settings first.')
  return fetchProviderVoices(normalizeBaseUrl(ctx.baseUrl), apiKey, 'clone', ctx.signal)
}

export async function listVoices(
  ctx: VoiceCtx
): Promise<{ voices: Voice[]; warnings: string[] }> {
  checkAborted(ctx.signal)
  const apiKey = (ctx.apiKey || '').trim()
  if (!apiKey) {
    throw new Error('AI33.pro API key is missing. Add it in Settings first.')
  }
  const baseUrl = normalizeBaseUrl(ctx.baseUrl)

  const providers: Array<'clone' | 'elevenlabs' | 'minimax'> = ['clone', 'elevenlabs', 'minimax']
  const voices: Voice[] = []
  const warnings: string[] = []
  const seenIds = new Set<string>()
  let succeededCount = 0

  for (const provider of providers) {
    checkAborted(ctx.signal)
    try {
      const list = await fetchProviderVoices(baseUrl, apiKey, provider, ctx.signal)
      succeededCount++
      for (const v of list) {
        if (!seenIds.has(v.id)) {
          seenIds.add(v.id)
          voices.push(v)
        }
      }
    } catch (err: unknown) {
      if (isCancelledError(err)) {
        throw err
      }
      const msg = redactKey(err instanceof Error ? err.message : String(err), apiKey)
      warnings.push(`${provider}: ${msg}`)
    }
  }

  if (succeededCount === 0) {
    throw new Error(`Failed to load voices from all providers (${warnings.join('; ')})`)
  }

  return { voices, warnings }
}

function extractTaskId(parsed: unknown): string {
  const root = asRecord(parsed)
  if (!root) return ''
  const data = asRecord(root.data)
  return (
    asString(root.task_id) ||
    asString(root.id) ||
    asString(data?.task_id) ||
    asString(data?.id)
  )
}

function extractTaskAudioUrl(parsed: unknown): string {
  const root = asRecord(parsed)
  if (!root) return ''
  const meta = asRecord(root.metadata)
  const data = asRecord(root.data)
  const dataMeta = asRecord(data?.metadata)

  return (
    asString(meta?.audio_url) ||
    asString(meta?.output_uri) ||
    asString(root.output_uri) ||
    asString(root.audio_url) ||
    asString(dataMeta?.audio_url) ||
    asString(dataMeta?.output_uri) ||
    asString(data?.output_uri) ||
    asString(data?.audio_url)
  )
}

function extractTaskStatus(parsed: unknown): string {
  const root = asRecord(parsed)
  if (!root) return ''
  const data = asRecord(root.data)
  return asString(root.status) || asString(data?.status)
}

function extractTaskErrorMessage(parsed: unknown, rawText: string, apiKey: string): string {
  const root = asRecord(parsed)
  const data = asRecord(root?.data)
  const msg =
    asString(root?.error_message) ||
    asString(data?.error_message) ||
    asString(root?.error) ||
    asString(data?.error) ||
    asString(root?.message) ||
    asString(data?.message)
  return msg ? redactKey(msg, apiKey) : snippet(rawText, apiKey)
}

function looksLikeJsonOrHtml(buf: Buffer, contentType: string): boolean {
  const ct = contentType.toLowerCase()
  if (ct.includes('application/json') || ct.includes('text/html') || ct.includes('application/xml') || ct.includes('text/xml')) {
    return true
  }
  const head = buf.subarray(0, Math.min(256, buf.length)).toString('utf8').trimStart()
  if (!head) return true
  if (head.startsWith('{') || head.startsWith('[')) return true
  if (/^<(!doctype|html|head|body|\?xml|error)/i.test(head)) return true
  return false
}

export async function synthesize(
  ctx: VoiceCtx,
  p: {
    text: string
    voiceId: string
    outputPath: string
    onProgress?: (percent: number, message: string) => void
  }
): Promise<{ path: string; rawTask: unknown }> {
  checkAborted(ctx.signal)

  const apiKey = (ctx.apiKey || '').trim()
  if (!apiKey) {
    throw new Error('AI33.pro API key is missing. Add it in Settings first.')
  }

  const text = (p.text || '').trim()
  if (!text) {
    throw new Error('Script text cannot be empty.')
  }
  if (text.length > MAX_TEXT_LENGTH) {
    throw new Error(`Script text exceeds the ${MAX_TEXT_LENGTH} character limit (${text.length} characters).`)
  }

  const voiceId = (p.voiceId || '').trim()
  if (!voiceId) {
    throw new Error('Select a voice before generating.')
  }

  const baseUrl = normalizeBaseUrl(ctx.baseUrl)
  p.onProgress?.(5, 'Submitting voiceover request...')

  // POST /v3/text-to-speech — NEVER retry automatically to prevent double billing
  const fd = new FormData()
  fd.append('text', text)
  fd.append('voice_id', voiceId)
  fd.append('speed', '1')

  // The text was sent, so a timeout here may still be charged by the service
  const postRes = await fetchWithTimeout(
    `${baseUrl}/v3/text-to-speech`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey
      },
      body: fd
    },
    LONG_TIMEOUT_MS,
    apiKey,
    ctx.signal
  )

  const postRaw = await postRes.text()

  if (postRes.status === 401) {
    throw new Error('AI33.pro API key was rejected or has no credits left (HTTP 401).')
  }
  if (!postRes.ok) {
    throw new Error(`Voice generation request failed (HTTP ${postRes.status}): ${snippet(postRaw, apiKey)}`)
  }

  const postParsed = parseJsonStrict(postRaw, apiKey, 'TTS submit')
  const taskId = extractTaskId(postParsed)
  if (!taskId) {
    throw new Error(`Voice service did not return a task ID: ${snippet(postRaw, apiKey)}`)
  }

  p.onProgress?.(15, 'Queued on AI33.pro...')

  // Poll GET /v1/task/<id> every 3s, up to 10 minutes
  const pollStartedAt = Date.now()
  let consecutiveNetworkErrors = 0
  let pollAttempts = 0
  let completedTask: unknown = null
  let audioUrl = ''

  while (true) {
    checkAborted(ctx.signal)

    if (Date.now() - pollStartedAt > MAX_POLL_DURATION_MS) {
      throw new Error('Voice generation timed out after 10 minutes of polling.')
    }

    pollAttempts++
    let pollRes: Response
    try {
      pollRes = await fetchWithTimeout(
        `${baseUrl}/v1/task/${encodeURIComponent(taskId)}`,
        {
          method: 'GET',
          headers: {
            'xi-api-key': apiKey,
            Accept: 'application/json'
          }
        },
        API_TIMEOUT_MS,
        apiKey,
        ctx.signal
      )
      consecutiveNetworkErrors = 0
    } catch (err: unknown) {
      if (isCancelledError(err)) {
        throw err
      }
      consecutiveNetworkErrors++
      if (consecutiveNetworkErrors > MAX_CONSECUTIVE_NETWORK_ERRORS) {
        const msg = redactKey(err instanceof Error ? err.message : String(err), apiKey)
        throw new Error(`Polling failed after ${MAX_CONSECUTIVE_NETWORK_ERRORS} network errors: ${msg}`)
      }
      p.onProgress?.(
        Math.min(82, 15 + pollAttempts * 2),
        `Connection hiccup (${consecutiveNetworkErrors}/${MAX_CONSECUTIVE_NETWORK_ERRORS}), retrying...`
      )
      await sleepAbortable(POLL_INTERVAL_MS, ctx.signal)
      continue
    }

    const pollRaw = await pollRes.text()

    if (pollRes.status === 401) {
      throw new Error('AI33.pro API key was rejected or has no credits left (HTTP 401).')
    }

    if (pollRes.status === 429 || (pollRes.status >= 500 && pollRes.status <= 599)) {
      p.onProgress?.(
        Math.min(82, 15 + pollAttempts * 2),
        `Voice server busy (HTTP ${pollRes.status}), waiting...`
      )
      await sleepAbortable(POLL_INTERVAL_MS, ctx.signal)
      continue
    }

    if (!pollRes.ok) {
      if (WAIT_TEXT_RE.test(pollRaw)) {
        p.onProgress?.(Math.min(82, 15 + pollAttempts * 2), 'Processing voiceover...')
        await sleepAbortable(POLL_INTERVAL_MS, ctx.signal)
        continue
      }
      throw new Error(`Voice status check failed (HTTP ${pollRes.status}): ${snippet(pollRaw, apiKey)}`)
    }

    const pollParsed = parseJsonStrict(pollRaw, apiKey, 'TTS task poll')
    const status = extractTaskStatus(pollParsed)

    if (DONE_STATUS_RE.test(status)) {
      const candidateUrl = extractTaskAudioUrl(pollParsed)
      if (!candidateUrl) {
        throw new Error(`Voice task finished without an audio URL: ${snippet(pollRaw, apiKey)}`)
      }
      audioUrl = candidateUrl
      completedTask = pollParsed
      break
    }

    if (FAIL_STATUS_RE.test(status)) {
      const errMsg = extractTaskErrorMessage(pollParsed, pollRaw, apiKey)
      if (/\b(busy|queued|try again)\b/i.test(errMsg)) {
        p.onProgress?.(Math.min(82, 15 + pollAttempts * 2), 'Voice server busy, waiting...')
        await sleepAbortable(POLL_INTERVAL_MS, ctx.signal)
        continue
      }
      throw new Error(`Voice generation failed: ${errMsg}`)
    }

    if (WAIT_STATUS_RE.test(status) || WAIT_TEXT_RE.test(status)) {
      const pct = Math.min(85, 18 + Math.round((1 - Math.exp(-pollAttempts / 12)) * 67))
      p.onProgress?.(pct, `Synthesizing voice (${status})...`)
      await sleepAbortable(POLL_INTERVAL_MS, ctx.signal)
      continue
    }

    throw new Error(`Unexpected voice task status "${status || 'unknown'}": ${snippet(pollRaw, apiKey)}`)
  }

  // Validate HTTPS-only download URL
  let parsedAudioUrl: URL
  try {
    parsedAudioUrl = new URL(audioUrl)
  } catch {
    throw new Error(`Invalid audio download URL returned: ${snippet(audioUrl, apiKey)}`)
  }
  if (parsedAudioUrl.protocol !== 'https:') {
    throw new Error(`Refusing non-HTTPS audio download URL (${parsedAudioUrl.protocol}).`)
  }

  p.onProgress?.(90, 'Downloading generated audio...')

  // Download WITHOUT xi-api-key header
  const partPath = `${p.outputPath}.part`
  try {
    const audioRes = await fetchWithTimeout(
      parsedAudioUrl.toString(),
      { method: 'GET' },
      LONG_TIMEOUT_MS,
      apiKey,
      ctx.signal
    )

    if (!audioRes.ok) {
      const errText = await audioRes.text().catch(() => '')
      throw new Error(`Audio download failed (HTTP ${audioRes.status}): ${snippet(errText, apiKey)}`)
    }

    const contentType = audioRes.headers.get('content-type') || ''
    const arrBuf = await audioRes.arrayBuffer()
    checkAborted(ctx.signal)

    const buf = Buffer.from(arrBuf)
    if (buf.byteLength <= MIN_AUDIO_BYTES) {
      throw new Error(
        `Downloaded audio file is too small (${buf.byteLength} bytes): ${snippet(buf.toString('utf8'), apiKey)}`
      )
    }
    if (looksLikeJsonOrHtml(buf, contentType)) {
      throw new Error(
        `Downloaded audio appears to be JSON/HTML instead of audio: ${snippet(buf.toString('utf8'), apiKey)}`
      )
    }

    await fs.promises.mkdir(path.dirname(p.outputPath), { recursive: true })
    await fs.promises.writeFile(partPath, buf)
    checkAborted(ctx.signal)
    await safeRename(partPath, p.outputPath)
  } catch (err: unknown) {
    await safeUnlink(partPath)
    if (isCancelledError(err)) {
      throw err
    }
    const msg = redactKey(err instanceof Error ? err.message : String(err), apiKey)
    throw new Error(msg)
  }

  p.onProgress?.(100, 'Voiceover ready')
  return { path: p.outputPath, rawTask: completedTask }
}

export async function cloneVoice(
  ctx: VoiceCtx,
  p: { name: string; filePath: string }
): Promise<{ voiceId: string }> {
  checkAborted(ctx.signal)

  const apiKey = (ctx.apiKey || '').trim()
  if (!apiKey) {
    throw new Error('AI33.pro API key is missing. Add it in Settings first.')
  }

  const voiceName = (p.name || '').trim().slice(0, MAX_CLONE_NAME_LENGTH)
  if (!voiceName) {
    throw new Error('Enter a name for the cloned voice.')
  }

  if (!p.filePath || !fs.existsSync(p.filePath)) {
    throw new Error('Selected voice sample file does not exist.')
  }

  const stat = await fs.promises.stat(p.filePath)
  if (!stat.isFile() || stat.size === 0) {
    throw new Error('Selected voice sample file is empty.')
  }
  if (stat.size > MAX_CLONE_FILE_BYTES) {
    throw new Error('Voice sample file must be 10 MB or smaller.')
  }

  const fileBuf = await fs.promises.readFile(p.filePath)
  checkAborted(ctx.signal)

  const baseUrl = normalizeBaseUrl(ctx.baseUrl)
  const fd = new FormData()
  fd.append('voice_name', voiceName)
  fd.append(
    'audio_file',
    new Blob([new Uint8Array(fileBuf)], { type: guessAudioMime(p.filePath) }),
    path.basename(p.filePath)
  )

  const res = await fetchWithTimeout(
    `${baseUrl}/v3/text-to-speech/voice-clone`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey
      },
      body: fd
    },
    LONG_TIMEOUT_MS,
    apiKey,
    ctx.signal
  )

  const rawText = await res.text()

  if (res.status === 401) {
    throw new Error('AI33.pro API key was rejected or has no credits left (HTTP 401).')
  }
  if (!res.ok) {
    throw new Error(`Voice cloning failed (HTTP ${res.status}): ${snippet(rawText, apiKey)}`)
  }

  const parsed = parseJsonStrict(rawText, apiKey, 'Voice clone')
  const root = asRecord(parsed)
  const data = asRecord(root?.data)

  const prefixed = asString(root?.prefixed_voice_id) || asString(data?.prefixed_voice_id)
  const rawDataId = asString(data?.voice_id)
  const voiceId = prefixed || (rawDataId ? (rawDataId.startsWith('clone_') ? rawDataId : `clone_${rawDataId}`) : '')

  if (!voiceId) {
    throw new Error(`Voice clone succeeded but returned no voice ID: ${snippet(rawText, apiKey)}`)
  }

  return { voiceId }
}
