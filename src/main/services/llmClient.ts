import { ProviderId, StudioSettings } from '../../shared/types'
import { executeWithKeyRotation, fetchWithTimeout } from './keyPoolManager'

type LlmJob = Exclude<ProviderId, 'ai33'>
type CallResult<T> = { ok: boolean; status?: number; errorText?: string; retryAfterMs?: number; data?: T }

export interface JsonLlmRequest<T> {
  settings: StudioSettings
  job: LlmJob
  system: string
  user: string
  imagesBase64Jpeg?: string[]
  imageDetail?: 'low' | 'high'
  temperature?: number
  timeoutMs?: number
  /** Turns the parsed JSON into the result. Throw to reject the answer. */
  parse: (json: any) => T
}

/** Pulls the JSON object out of an answer that may carry <think> text or code fences. */
export function extractJson(raw: string): any {
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  // Some servers strip the opening tag and leave only the closing one
  const strayClose = text.toLowerCase().lastIndexOf('</think>')
  if (strayClose >= 0) text = text.slice(strayClose + 8).trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : text
  const starts = [candidate.indexOf('{'), candidate.indexOf('[')].filter((i) => i >= 0)
  if (starts.length === 0) throw new Error('the answer contained no JSON')
  const start = Math.min(...starts)
  const end = candidate.lastIndexOf(candidate[start] === '{' ? '}' : ']')
  if (end <= start) throw new Error('the JSON answer was cut off')
  return JSON.parse(candidate.slice(start, end + 1))
}

function accept<T>(content: string, parse: (json: any) => T): CallResult<T> {
  try {
    return { ok: true, status: 200, data: parse(extractJson(content)) }
  } catch (err: any) {
    // 422: the key is healthy, the answer was not. Must not trigger a key cooldown.
    return { ok: false, status: 422, errorText: `Unusable answer: ${err?.message || 'bad JSON'}` }
  }
}

function isGeminiNative(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl)
    return u.hostname === 'generativelanguage.googleapis.com' && !u.pathname.includes('/openai')
  } catch {
    return false
  }
}

/** The request was too big for this model: not the key's fault, so no cooldown. */
function sizeLimited(images: number, status: number, text: string): boolean {
  return images > 1 && (status === 400 || status === 413) && /image|size|token|limit/i.test(text)
}

/** Reads how long to wait from the Retry-After header or "try again in 1m2.5s". */
export function retryAfterMs(header: string | null, text: string): number | undefined {
  if (header && Number(header) > 0) return Number(header) * 1000
  const m = text.match(/(?:try again|retry) in\s+(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i)
  if (!m || !(m[1] || m[2] || m[3])) return undefined
  const last = m[3] ? Number(m[3]) * (m[4] === 'ms' ? 1 : 1000) : 0
  return (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60) * 1000 + last
}

/** Largest answer a server allows, from "Limit 8000, Requested 16384". */
export function allowedBudget(text: string, asked: number): number | undefined {
  if (!/too large|reduce/i.test(text)) return undefined
  const limit = Number(text.match(/limit:?\s+(\d+)/i)?.[1])
  const requested = Number(text.match(/requested:?\s+(\d+)/i)?.[1])
  if (!limit) return undefined
  const promptTokens = requested > asked ? requested - asked : 0
  return Math.floor((limit - promptTokens) * 0.95)
}

interface CallShape {
  tokenBudget: number
  maxBudget: number
  effort: 'low' | 'none' | null
  tokenField: 'max_tokens' | 'max_completion_tokens'
  useTemperature: boolean
}

// What each model accepted last time, so the same rejected calls are not repeated
const learnedShapes = new Map<string, CallShape>()

async function callOpenAi<T>(
  req: JsonLlmRequest<T>,
  ctx: { baseUrl: string; apiKey: string; model: string }
): Promise<CallResult<T>> {
  const userContent = req.imagesBase64Jpeg?.length
    ? [
        { type: 'text', text: req.user },
        ...req.imagesBase64Jpeg.map((b64) => ({
          type: 'image_url',
          image_url: { url: `data:image/jpeg;base64,${b64}`, detail: req.imageDetail || 'low' }
        }))
      ]
    : req.user

  const shapeKey = `${ctx.baseUrl}|${ctx.model}`
  const shape: CallShape = learnedShapes.get(shapeKey) || {
    tokenBudget: 4096,
    maxBudget: 16384,
    effort: 'low',
    tokenField: 'max_tokens',
    useTemperature: true
  }
  learnedShapes.set(shapeKey, shape)
  let tooSmall = 0
  let last: CallResult<T> = { ok: false, status: 502, errorText: 'No answer' }

  for (let attempt = 0; attempt < 8; attempt++) {
    const body: Record<string, any> = {
      model: ctx.model,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: userContent }
      ],
      [shape.tokenField]: shape.tokenBudget
    }
    if (shape.useTemperature) body.temperature = req.temperature ?? 0.7
    if (shape.effort) body.reasoning_effort = shape.effort

    const res = await fetchWithTimeout(
      `${ctx.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${ctx.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      },
      req.timeoutMs ?? 180000
    )

    if (!res.ok) {
      const errorText = await res.text()
      last = {
        ok: false,
        status: res.status,
        errorText,
        retryAfterMs: retryAfterMs(res.headers.get('retry-after'), errorText)
      }
      if (res.status === 429 || res.status === 413) {
        // Asked for more than this plan allows: ask for less instead of blaming the key
        const allowed = allowedBudget(errorText, shape.tokenBudget)
        if (allowed && allowed >= 1024 && allowed < shape.tokenBudget && allowed > tooSmall) {
          shape.tokenBudget = allowed
          shape.maxBudget = allowed
          continue
        }
      }
      const tooBig = sizeLimited(req.imagesBase64Jpeg?.length || 0, res.status, errorText)
      if (tooBig) last = { ok: false, status: 422, errorText }
      if (res.status !== 400) return last
      // Drop whichever optional parameter this server rejects, one at a time
      if (shape.tokenField === 'max_tokens' && /max_completion_tokens/i.test(errorText)) {
        shape.tokenField = 'max_completion_tokens'
      } else if (shape.useTemperature && /temperature/i.test(errorText)) {
        shape.useTemperature = false
      } else if (shape.effort === 'low' && /reasoning/i.test(errorText) && /\bnone\b/i.test(errorText)) {
        shape.effort = 'none' // e.g. Qwen on Groq: only "none" or "default"
      } else if (shape.effort) {
        shape.effort = null
      } else {
        return last
      }
      continue
    }

    const json: any = await res.json()
    const choice = json?.choices?.[0]
    const content = String(choice?.message?.content || '')
    if (content.trim()) {
      last = accept(content, req.parse)
      if (last.ok) return last
    } else {
      last = {
        ok: false,
        status: 422,
        errorText:
          choice?.finish_reason === 'length'
            ? `Model used all ${shape.tokenBudget} tokens on reasoning and wrote nothing`
            : 'Model returned an empty answer'
      }
    }

    if (shape.tokenBudget >= shape.maxBudget) return last
    tooSmall = shape.tokenBudget
    shape.tokenBudget = shape.maxBudget // room for reasoning models to think AND answer
  }
  return last
}

async function callGemini<T>(
  req: JsonLlmRequest<T>,
  ctx: { baseUrl: string; apiKey: string; model: string }
): Promise<CallResult<T>> {
  const parts: any[] = [{ text: req.user }]
  for (const data of req.imagesBase64Jpeg || []) parts.push({ inlineData: { mimeType: 'image/jpeg', data } })

  const res = await fetchWithTimeout(
    `${ctx.baseUrl}/models/${encodeURIComponent(ctx.model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ctx.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: req.temperature ?? 0.7, responseMimeType: 'application/json' }
      })
    },
    req.timeoutMs ?? 180000
  )
  if (!res.ok) {
    const errorText = await res.text()
    const tooBig = sizeLimited(req.imagesBase64Jpeg?.length || 0, res.status, errorText)
    return {
      ok: false,
      status: tooBig ? 422 : res.status,
      errorText,
      retryAfterMs: retryAfterMs(res.headers.get('retry-after'), errorText)
    }
  }

  const json: any = await res.json()
  const content = (json?.candidates?.[0]?.content?.parts || [])
    .filter((p: any) => !p.thought)
    .map((p: any) => p.text || '')
    .join('')
  if (!content.trim()) {
    return {
      ok: false,
      status: 422,
      errorText: `Gemini returned an empty answer (${json?.candidates?.[0]?.finishReason || json?.promptFeedback?.blockReason || 'no reason given'})`
    }
  }
  return accept(content, req.parse)
}

export async function callJsonLlm<T>(
  req: JsonLlmRequest<T>
): Promise<{ data: T; providerUsed: string; modelUsed: string }> {
  return executeWithKeyRotation<T>({
    settings: req.settings,
    job: req.job,
    operation: (ctx) => (isGeminiNative(ctx.baseUrl) ? callGemini(req, ctx) : callOpenAi(req, ctx))
  })
}
