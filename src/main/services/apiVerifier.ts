import { nativeImage, net } from 'electron'
import { KeyTestRequest, KeyTestResult } from '../../shared/types'

const VERIFY_TIMEOUT_MS = 25000
const SKIP_PROBE_MODEL_RE = /(embed|tts|whisper|image|guard|moderation|rerank)/i
const VISION_REJECT_MSG = 'This model cannot read images. Choose a vision model.'

interface ListedModel {
id: string
created?: number
}

function normalizeBaseUrl(raw: string): string {
let clean = raw.trim().replace(/\/+$/, '')
if (!clean) throw new Error('Base URL cannot be empty.')
clean = clean.replace(/\/chat\/completions$/i, '').replace(/\/models$/i, '')
clean = clean.replace(/\/+$/, '')
const parsed = new URL(clean)
if (!['http:', 'https:'].includes(parsed.protocol)) {
throw new Error(`Unsupported protocol "${parsed.protocol}". Use http:// or https://`)
}
return clean
}

function isGeminiNativeBaseUrl(baseUrl: string): boolean {
try {
const parsed = new URL(baseUrl)
return (
parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com' &&
!parsed.pathname.toLowerCase().includes('/openai')
)
} catch {
return false
}
}

function redactSecret(text: string, secret: string): string {
if (!text || !secret) return text
const encoded = encodeURIComponent(secret)
return text.split(secret).join('[REDACTED]').split(encoded).join('[REDACTED]')
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = VERIFY_TIMEOUT_MS): Promise<Response> {
const controller = new AbortController()
const timer = setTimeout(() => controller.abort(), timeoutMs)
try {
const fetchFn = typeof net !== 'undefined' && typeof net.fetch === 'function' ? net.fetch : fetch
return (await fetchFn(url, { ...init, signal: controller.signal })) as unknown as Response
} finally {
clearTimeout(timer)
}
}

async function extractErrorText(res: Response, apiKey: string): Promise<string> {
try {
const text = await res.text()
try {
const json = JSON.parse(text)
const msg =
json?.error?.message ||
json?.detail?.message ||
json?.detail ||
json?.message ||
text.slice(0, 320)
return redactSecret(String(msg), apiKey)
} catch {
return redactSecret(text.slice(0, 320) || res.statusText, apiKey)
}
} catch {
return redactSecret(res.statusText || 'Unknown HTTP error', apiKey)
}
}

function classifyHttpError(status: number, rawMessage: string, baseUrl: string): { title: string; detail: string } {
if (status === 401) {
return {
title: '401 Unauthorized — Invalid Key or Wrong Base URL',
detail: rawMessage || `The server at ${baseUrl} rejected this API key.`
}
}
if (status === 403) {
return {
title: '403 Forbidden — Access / Permission Denied',
detail: rawMessage || 'Key lacks permission or billing access on this endpoint.'
}
}
if (status === 404) {
return {
title: '404 Not Found — Wrong Base URL or Model ID',
detail: rawMessage || `Endpoint or model not found at ${baseUrl}.`
}
}
if (status === 429) {
return {
title: '429 Quota Exceeded / Rate Limited',
detail: rawMessage || 'This key hit its quota or rate limit. Check billing/plan or use another key.'
}
}
if (status === 502 || status === 503 || status === 504) {
return {
title: `HTTP ${status} — Provider Gateway Timeout / Overloaded`,
detail: rawMessage || 'The model server timed out or is overloaded right now.'
}
}
return {
title: `HTTP ${status} Error`,
detail: rawMessage || 'Unexpected provider error.'
}
}

/** Only a complaint about the image itself counts; Gemini also answers 400 to a bad key. */
function isImageRefusal(status: number, text: string): boolean {
  return [400, 404, 415, 422].includes(status) && /image|vision|multimodal|modalit|content must be a string/i.test(text)
}

function buildProbeImageBase64(): string {
const width = 64
const height = 64
const bitmap = Buffer.alloc(width * height * 4)
for (let y = 0; y < height; y++) {
for (let x = 0; x < width; x++) {
const offset = (y * width + x) * 4
bitmap[offset] = (x * 4) & 255 // B
bitmap[offset + 1] = (y * 4) & 255 // G
bitmap[offset + 2] = 128 // R
bitmap[offset + 3] = 255 // A
}
}
return nativeImage.createFromBitmap(bitmap, { width, height }).toJPEG(80).toString('base64')
}

function sortNewestFirst(models: ListedModel[]): ListedModel[] {
return [...models].sort((a, b) => {
if (typeof a.created === 'number' && typeof b.created === 'number' && a.created !== b.created) {
return b.created - a.created
}
return b.id.localeCompare(a.id, undefined, { numeric: true, sensitivity: 'base' })
})
}

async function probeGeminiNativeModel(params: {
baseUrl: string
apiKey: string
model: string
isVision: boolean
visionImageBase64?: string
}): Promise<{ ok: boolean; status: number; errorText: string; visionRejected?: boolean }> {
const { baseUrl, apiKey, model, isVision, visionImageBase64 } = params
const parts: any[] = [{ text: 'ok' }]
if (isVision && visionImageBase64) {
parts.push({ inlineData: { mimeType: 'image/jpeg', data: visionImageBase64 } })
}

const res = await fetchWithTimeout(
`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
{
method: 'POST',
headers: {
'Content-Type': 'application/json',
'x-goog-api-key': apiKey
},
body: JSON.stringify({
contents: [{ role: 'user', parts }],
generationConfig: { maxOutputTokens: 16 }
})
},
VERIFY_TIMEOUT_MS
)

if (res.status === 200) {
return { ok: true, status: 200, errorText: '' }
}

const errMsg = await extractErrorText(res, apiKey)
const visionRejected = isVision && isImageRefusal(res.status, errMsg)
return { ok: false, status: res.status, errorText: errMsg, visionRejected }
}

async function probeOpenAiCompatModel(params: {
baseUrl: string
apiKey: string
model: string
isVision: boolean
visionImageBase64?: string
}): Promise<{ ok: boolean; status: number; errorText: string; visionRejected?: boolean }> {
const { baseUrl, apiKey, model, isVision, visionImageBase64 } = params
const headers = {
Authorization: `Bearer ${apiKey}`,
'Content-Type': 'application/json',
'Cache-Control': 'no-cache'
}
const userContent =
isVision && visionImageBase64
? [
{ type: 'text', text: 'ok' },
{
type: 'image_url',
image_url: { url: `data:image/jpeg;base64,${visionImageBase64}`, detail: 'low' }
}
]
: 'ok'

const sendProbe = async (tokenField: 'max_tokens' | 'max_completion_tokens'): Promise<Response> => {
return await fetchWithTimeout(
`${baseUrl}/chat/completions`,
{
method: 'POST',
headers,
body: JSON.stringify({
model,
messages: [{ role: 'user', content: userContent }],
[tokenField]: 16
})
},
VERIFY_TIMEOUT_MS
)
}

let res = await sendProbe('max_tokens')
if (res.status === 200) {
return { ok: true, status: 200, errorText: '' }
}

let errMsg = await extractErrorText(res, apiKey)
if (res.status === 400 && /max_completion_tokens/i.test(errMsg)) {
res = await sendProbe('max_completion_tokens')
if (res.status === 200) {
return { ok: true, status: 200, errorText: '' }
}
errMsg = await extractErrorText(res, apiKey)
}

const visionRejected = isVision && isImageRefusal(res.status, errMsg)
return { ok: false, status: res.status, errorText: errMsg, visionRejected }
}

export async function testProviderKey(req: KeyTestRequest): Promise<KeyTestResult> {
const startedAt = Date.now()
const apiKey = req.apiKey.trim()
let currentStage = 'Initializing verification'

if (!apiKey) {
return {
ok: false,
provider: req.provider,
latencyMs: 0,
models: [],
errorTitle: 'API Key Missing',
errorDetail: 'Paste an API key before testing.'
}
}

let baseUrl: string
try {
baseUrl = normalizeBaseUrl(req.baseUrl)
} catch (err: any) {
return {
ok: false,
provider: req.provider,
latencyMs: Date.now() - startedAt,
models: [],
errorTitle: 'Invalid Base URL',
errorDetail: redactSecret(String(err?.message || 'Invalid URL'), apiKey)
}
}

try {
// =========================================================================
// 1. SCRIPT & VISION POOLS — Host-based protocol selection
// =========================================================================
if (req.provider === 'script' || req.provider === 'vision') {
const isVision = req.provider === 'vision'
const useGeminiNative = isGeminiNativeBaseUrl(baseUrl)
const preferred = req.preferredModel?.trim() || ''

  currentStage = 'GET /models'
  const listCall = useGeminiNative
    ? fetchWithTimeout(
        `${baseUrl}/models`,
        {
          method: 'GET',
          headers: { 'x-goog-api-key': apiKey, 'Cache-Control': 'no-cache' }
        },
        VERIFY_TIMEOUT_MS
      )
    : fetchWithTimeout(
        `${baseUrl}/models`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache'
          }
        },
        VERIFY_TIMEOUT_MS
      )

  // A slow or missing model list must not stop a typed model from being tested
  const listRes = await listCall.catch((err) => {
    if (!preferred) throw err
    return new Response(null, { status: 599 })
  })

  let listedModels: ListedModel[] = []

  if (listRes.ok) {
    const data: any = await listRes.json().catch(() => ({}))
    if (useGeminiNative) {
      const rawModels: any[] = Array.isArray(data?.models) ? data.models : []
      listedModels = rawModels
        .filter((m) =>
          Array.isArray(m?.supportedGenerationMethods)
            ? m.supportedGenerationMethods.includes('generateContent')
            : true
        )
        .map((m) => ({
          id: String(m?.name || '').replace(/^models\//, '')
        }))
        .filter((m) => Boolean(m.id))
    } else {
      const list: any[] = Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.models)
          ? data.models
          : Array.isArray(data)
            ? data
            : []
      listedModels = list
        .map((m) =>
          typeof m === 'string'
            ? { id: m }
            : {
                id: String(m?.id || m?.name || ''),
                created: typeof m?.created === 'number' ? m.created : undefined
              }
        )
        .filter((m) => Boolean(m.id))
    }
  } else {
    const msg = await extractErrorText(listRes, apiKey)
    if (listRes.status === 401 || !preferred) {
      const classified = classifyHttpError(listRes.status, msg, baseUrl)
      return {
        ok: false,
        provider: req.provider,
        httpStatus: listRes.status,
        latencyMs: Date.now() - startedAt,
        models: [],
        errorTitle: `${classified.title} (during ${currentStage})`,
        errorDetail: classified.detail
      }
    }
  }

  // Gemini lists no dates: put plain numbered Flash models ahead of special-purpose ones
  const isPlainFlash = (m: ListedModel): number => (/^gemini-[\d.]+-flash(-lite)?$/.test(m.id) ? 1 : 0)
  const sortedModels = sortNewestFirst(listedModels).sort((a, b) => isPlainFlash(b) - isPlainFlash(a))
  const allModelIds = sortedModels.map((m) => m.id)
  const visionImageBase64 = isVision ? buildProbeImageBase64() : undefined

  const runProbe = async (model: string) => {
    currentStage = useGeminiNative
      ? `POST :generateContent (${model})`
      : `POST /chat/completions (${model})`
    return useGeminiNative
      ? await probeGeminiNativeModel({ baseUrl, apiKey, model, isVision, visionImageBase64 })
      : await probeOpenAiCompatModel({ baseUrl, apiKey, model, isVision, visionImageBase64 })
  }

  // If preferredModel is set, probe ONLY it and never swap silently
  if (preferred) {
    const probe = await runProbe(preferred)
    const latencyMs = Date.now() - startedAt

    if (probe.ok) {
      const finalModels = allModelIds.length > 0 ? allModelIds : [preferred]
      return {
        ok: true,
        provider: req.provider,
        httpStatus: 200,
        latencyMs,
        models: finalModels,
        recommendedModel: preferred,
        metaInfo: `Verified live (${latencyMs}ms) • ${finalModels.length} model(s) • ${
          isVision ? 'Vision probe' : 'Probe'
        } OK (${preferred})`
      }
    }

    if (probe.visionRejected) {
      return {
        ok: false,
        provider: req.provider,
        httpStatus: probe.status,
        latencyMs,
        models: allModelIds,
        errorTitle: `Vision Probe Rejected (${preferred})`,
        errorDetail: `${VISION_REJECT_MSG} Server said: ${probe.errorText}`
      }
    }

    const classified = classifyHttpError(probe.status, probe.errorText, baseUrl)
    return {
      ok: false,
      provider: req.provider,
      httpStatus: probe.status,
      latencyMs,
      models: probe.status === 401 ? [] : allModelIds,
      errorTitle: `${classified.title} (during ${currentStage})`,
      errorDetail: probe.errorText || classified.detail
    }
  }

  // No preferredModel: probe up to 4 eligible models, newest first
  const probeCandidates = sortedModels
    .map((m) => m.id)
    .filter((id) => !SKIP_PROBE_MODEL_RE.test(id))
    .slice(0, 4)

  if (probeCandidates.length === 0) {
    return {
      ok: false,
      provider: req.provider,
      httpStatus: 200,
      latencyMs: Date.now() - startedAt,
      models: allModelIds,
      errorTitle: 'No Suitable Models Found to Probe',
      errorDetail: 'Type a model ID manually and test again.'
    }
  }

  let lastFailure: {
    model: string
    status: number
    errorText: string
    visionRejected?: boolean
  } | null = null

  for (const candidate of probeCandidates) {
    const probe = await runProbe(candidate)
    if (probe.ok) {
      const latencyMs = Date.now() - startedAt
      return {
        ok: true,
        provider: req.provider,
        httpStatus: 200,
        latencyMs,
        models: allModelIds,
        recommendedModel: candidate,
        metaInfo: `Verified live (${latencyMs}ms) • ${allModelIds.length} model(s) • ${
          isVision ? 'Vision probe' : 'Probe'
        } OK (${candidate})`
      }
    }

    lastFailure = {
      model: candidate,
      status: probe.status,
      errorText: probe.errorText,
      visionRejected: probe.visionRejected
    }

    if (probe.status === 401) {
      const classified = classifyHttpError(401, probe.errorText, baseUrl)
      return {
        ok: false,
        provider: req.provider,
        httpStatus: 401,
        latencyMs: Date.now() - startedAt,
        models: [],
        errorTitle: `${classified.title} (during ${currentStage})`,
        errorDetail: classified.detail
      }
    }
  }

  const latencyMs = Date.now() - startedAt
  if (lastFailure?.visionRejected) {
    return {
      ok: false,
      provider: req.provider,
      httpStatus: lastFailure.status,
      latencyMs,
      models: allModelIds,
      errorTitle: `Vision Probe Rejected (tested ${probeCandidates.length} models)`,
      errorDetail: `${VISION_REJECT_MSG} Server said: ${lastFailure.errorText}`
    }
  }

  const classified = classifyHttpError(
    lastFailure?.status || 400,
    lastFailure?.errorText || 'Probe failed',
    baseUrl
  )
  return {
    ok: false,
    provider: req.provider,
    httpStatus: lastFailure?.status,
    latencyMs,
    models: allModelIds,
    errorTitle: `${classified.title} (during ${currentStage})`,
    errorDetail: lastFailure?.errorText || classified.detail
  }
}

// =========================================================================
// 2. AI33.PRO (unchanged)
// =========================================================================
if (req.provider === 'ai33') {
  const cleanRoot = baseUrl.replace(/\/v1$/, '')
  const authHeaderSets: Array<Record<string, string>> = [
    { 'xi-api-key': apiKey, Accept: 'application/json' },
    { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
  ]

  let lastStatus = 401
  let lastErrorText = 'Authentication failed'

  for (const headers of authHeaderSets) {
    currentStage = 'GET /v1/credits'
    const res = await fetchWithTimeout(`${cleanRoot}/v1/credits`, { method: 'GET', headers }, 35000)
    if (res.ok) {
      const cData: any = await res.json().catch(() => ({}))
      const bal = cData?.credits ?? cData?.remaining_credits ?? cData?.balance
      const models: string[] = []

      currentStage = 'GET /v1/voices'
      const vRes = await fetchWithTimeout(`${cleanRoot}/v1/voices`, { method: 'GET', headers }, 35000).catch(
        () => null
      )
      if (vRes && vRes.ok) {
        const vJson: any = await vRes.json().catch(() => ({}))
        const voices = Array.isArray(vJson?.voices)
          ? vJson.voices
          : Array.isArray(vJson?.data)
            ? vJson.data
            : []
        for (const v of voices) {
          const label = v.name ? `${v.name} (${v.voice_id || v.id})` : v.voice_id || v.id
          if (label) models.push(label)
        }
      }

      if (models.length === 0) {
        models.push('eleven_multilingual_v2', 'eleven_turbo_v2_5', 'speech-02-hd')
      }

      const latencyMs = Date.now() - startedAt
      return {
        ok: true,
        provider: 'ai33',
        httpStatus: 200,
        latencyMs,
        models,
        recommendedModel: models[0],
        metaInfo: `Verified live (${latencyMs}ms)${bal !== undefined ? ` • Credits: ${bal}` : ''} • ${models.length} voices/models`
      }
    } else {
      lastStatus = res.status
      lastErrorText = await extractErrorText(res, apiKey)
    }
  }

  const classified = classifyHttpError(lastStatus, lastErrorText, baseUrl)
  return {
    ok: false,
    provider: 'ai33',
    httpStatus: lastStatus,
    latencyMs: Date.now() - startedAt,
    models: [],
    errorTitle: `${classified.title} (during ${currentStage})`,
    errorDetail: classified.detail
  }
}

throw new Error(`Unsupported provider: ${req.provider}`)
} catch (err: any) {
const isAbort = err?.name === 'AbortError'
const timeoutSec = req.provider === 'ai33' ? 35 : 25
return {
ok: false,
provider: req.provider,
latencyMs: Date.now() - startedAt,
models: [],
errorTitle: isAbort
? `Request Timed Out (${timeoutSec}s) during [${currentStage}]`
: 'Network / Connection Error',
errorDetail: isAbort
? `Endpoint ${baseUrl} did not respond within ${timeoutSec} seconds during stage: ${currentStage}.`
: `${redactSecret(String(err?.message || 'Connection failed'), apiKey)} (during ${currentStage})`
}
}
}
