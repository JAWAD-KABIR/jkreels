import crypto from 'crypto'
import fs from 'fs'
import http from 'http'
import path from 'path'
import { AutoProgress, Preset, ProjectItem } from '../../shared/types'
import { AGENT_PAGE } from './agentPage'

/** What the agent server needs from the rest of the app. Passed in so it can be tested alone. */
export interface AgentDeps {
  listPresets: () => Preset[]
  addUrls: (urls: string[]) => Promise<ProjectItem[]>
  start: (leadId: string, preset: Preset) => void
  cancel: (leadId: string) => void
  runs: () => AutoProgress[]
  getProjects: () => ProjectItem[]
  onProjectsAdded: (items: ProjectItem[]) => void
}

export interface AgentSettings {
  enabled: boolean
  port: number
  key: string
  dailyLimit: number
  day: string
  usedToday: number
}

export interface AgentJob {
  projectId: string
  projectName: string
  links: string[]
  presetName: string
  stage: AutoProgress['stage']
  percent: number
  message: string
  ready: boolean
  needsReview: boolean
  reviewNotes: string[]
  caption: string
  videoUrl: string | null
  fileName: string | null
}

const MAX_LINKS = 10
const HASHTAGS: Record<string, string> = {
  grooming: '#doggrooming #dogsoftiktok #groomer #satisfying #fyp',
  car_detailing: '#cardetailing #detailing #carcleaning #satisfying #fyp',
  woodcarving: '#woodcarving #woodworking #handmade #satisfying #fyp',
  leather: '#leathercraft #handmade #leatherwork #satisfying #fyp',
  shoes: '#shoerestoration #sneakers #restoration #satisfying #fyp',
  caps: '#caprestoration #hats #cleaning #satisfying #fyp',
  restoration: '#restoration #satisfying #oddlysatisfying #fyp',
  tattoo: '#tattoo #tattooartist #tattoostory #fyp',
  barber: '#barber #haircut #transformation #fyp'
}

const today = (): string => new Date().toISOString().slice(0, 10)

export function defaultAgentSettings(): AgentSettings {
  return { enabled: false, port: 7788, key: crypto.randomBytes(18).toString('base64url'), dailyLimit: 20, day: today(), usedToday: 0 }
}

/** Settings file in the app's own folder. A broken file gives fresh settings, never a crash. */
export function loadAgentSettings(file: string): AgentSettings {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    const base = defaultAgentSettings()
    const s: AgentSettings = {
      enabled: raw.enabled === true,
      port: Number.isInteger(raw.port) && raw.port >= 1024 && raw.port <= 65535 ? raw.port : base.port,
      key: typeof raw.key === 'string' && raw.key.length >= 20 ? raw.key : base.key,
      dailyLimit: Number.isInteger(raw.dailyLimit) && raw.dailyLimit >= 1 && raw.dailyLimit <= 500 ? raw.dailyLimit : base.dailyLimit,
      day: typeof raw.day === 'string' ? raw.day : base.day,
      usedToday: Number.isInteger(raw.usedToday) && raw.usedToday >= 0 ? raw.usedToday : 0
    }
    return s
  } catch {
    return defaultAgentSettings()
  }
}

export function saveAgentSettings(file: string, s: AgentSettings): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(s, null, 2))
  fs.renameSync(`${file}.tmp`, file)
}

/** First sentence of the script plus hashtags for the niche. */
export function buildCaption(lead: ProjectItem): string {
  const script = lead.scripts?.find((s) => s.id === lead.activeScriptId) || lead.script
  const text = (lead.voiceScriptText || script?.fullText || '').replace(/\s+/g, ' ').trim()
  const first = text.match(/^.+?[.?!](?=\s|$)/)?.[0] || text
  const hook = first.length > 150 ? `${first.slice(0, 147).replace(/\s+\S*$/, '')}...` : first
  const tags = HASHTAGS[script?.nicheId || ''] || '#satisfying #oddlysatisfying #fyp'
  return [hook, tags].filter(Boolean).join(' ')
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

export class AgentServer {
  private server: http.Server | null = null
  private settings: AgentSettings

  constructor(
    private deps: AgentDeps,
    private settingsFile: string
  ) {
    this.settings = loadAgentSettings(settingsFile)
  }

  get state(): AgentSettings & { running: boolean; link: string } {
    return { ...this.settings, running: this.server !== null, link: this.link() }
  }

  link(): string {
    return `http://127.0.0.1:${this.settings.port}/?key=${encodeURIComponent(this.settings.key)}`
  }

  private save(): void {
    saveAgentSettings(this.settingsFile, this.settings)
  }

  async setEnabled(on: boolean): Promise<void> {
    this.settings.enabled = on
    this.save()
    if (on) await this.listen()
    else await this.close()
  }

  async newKey(): Promise<void> {
    this.settings.key = crypto.randomBytes(18).toString('base64url')
    this.save()
  }

  setDailyLimit(n: number): void {
    if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error('The daily limit must be a whole number from 1 to 500.')
    this.settings.dailyLimit = n
    this.save()
  }

  /** Starts the server when it was left on last time. */
  async resume(): Promise<void> {
    if (this.settings.enabled) await this.listen().catch((err) => console.warn('[Agent] Could not start:', err))
  }

  private listen(): Promise<void> {
    if (this.server) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this.handle(req, res).catch((err: Error & { status?: number }) =>
          this.send(res, err?.status || 500, { error: err instanceof Error ? err.message : String(err) })
        )
      })
      server.once('error', (err: NodeJS.ErrnoException) =>
        reject(new Error(err.code === 'EADDRINUSE' ? `Port ${this.settings.port} is already used by another program.` : err.message))
      )
      // Only this computer can connect
      server.listen(this.settings.port, '127.0.0.1', () => {
        this.server = server
        resolve()
      })
    })
  }

  close(): Promise<void> {
    const s = this.server
    this.server = null
    return new Promise((resolve) => (s ? s.close(() => resolve()) : resolve()))
  }

  private send(res: http.ServerResponse, status: number, body: unknown): void {
    if (res.headersSent) return void res.end()
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }

  private countToday(): number {
    if (this.settings.day !== today()) {
      this.settings.day = today()
      this.settings.usedToday = 0
    }
    return this.settings.usedToday
  }

  jobs(): AgentJob[] {
    const projects = this.deps.getProjects()
    const runs = new Map(this.deps.runs().map((r) => [r.projectId, r]))
    const leads = projects.filter((p) => runs.has(p.id))
    return leads
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((lead) => {
        const run = runs.get(lead.id)!
        const output = run.outputPath || (run.stage === 'done' ? lead.lastRenderPath : undefined)
        const ready = run.stage === 'done' && Boolean(output && fs.existsSync(output))
        const script = lead.scripts?.find((s) => s.id === lead.activeScriptId) || lead.script
        const notes = script?.warnings || []
        return {
          projectId: lead.id,
          projectName: `Project ${lead.groupNumber || ''}`.trim(),
          links: projects.filter((p) => (p.groupId || p.id) === lead.id).map((p) => p.url),
          presetName: run.presetName,
          stage: run.stage,
          percent: run.percent,
          message: run.message,
          ready,
          needsReview: ready && notes.length > 0,
          reviewNotes: notes,
          caption: ready ? buildCaption(lead) : '',
          videoUrl: ready ? `/video/${encodeURIComponent(lead.id)}` : null,
          fileName: ready && output ? path.basename(output) : null
        }
      })
  }

  async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // Block other websites that point a fake name at this computer
    const host = String(req.headers.host || '')
    if (host !== `127.0.0.1:${this.settings.port}` && host !== `localhost:${this.settings.port}`) {
      return this.send(res, 403, { error: 'Wrong host.' })
    }
    const url = new URL(req.url || '/', `http://${host}`)
    const key = String(req.headers['x-jkreels-key'] || url.searchParams.get('key') || '')
    if (!safeEqual(key, this.settings.key)) {
      if (url.pathname === '/') {
        res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' })
        return void res.end('JKReels: this link is missing its key. Copy the full Agent link from the app.')
      }
      return this.send(res, 401, { error: 'Missing or wrong key.' })
    }

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src 'self'",
        'Referrer-Policy': 'no-referrer'
      })
      return void res.end(AGENT_PAGE)
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      const used = this.countToday()
      return this.send(res, 200, {
        ok: true,
        app: 'JKReels',
        presets: this.deps.listPresets().map((p) => p.name),
        dailyLimit: this.settings.dailyLimit,
        usedToday: used,
        jobs: this.jobs()
      })
    }
    if (req.method === 'GET' && url.pathname.startsWith('/video/')) {
      return this.sendVideo(req, res, decodeURIComponent(url.pathname.slice(7)))
    }
    if (req.method === 'POST') {
      // A JSON body cannot be sent by a plain web form, so other sites cannot post here
      if (!String(req.headers['content-type'] || '').includes('application/json')) {
        return this.send(res, 415, { error: 'Send JSON.' })
      }
      const body = await readJson(req)
      if (url.pathname === '/api/jobs') return this.createJob(res, body)
      if (url.pathname === '/api/stop-all') {
        for (const r of this.deps.runs()) if (!['done', 'error', 'cancelled'].includes(r.stage)) this.deps.cancel(r.projectId)
        return this.send(res, 200, { ok: true })
      }
      const m = /^\/api\/jobs\/([^/]+)\/cancel$/.exec(url.pathname)
      if (m) {
        this.deps.cancel(decodeURIComponent(m[1]))
        return this.send(res, 200, { ok: true })
      }
    }
    return this.send(res, 404, { error: 'Not found.' })
  }

  private async createJob(res: http.ServerResponse, body: Record<string, unknown>): Promise<void> {
    const urls = (Array.isArray(body.links) ? body.links : String(body.links || '').split(/\s+/))
      .map((u) => String(u).trim())
      .filter((u) => /^https?:\/\/\S+$/i.test(u))
    if (urls.length === 0) return this.send(res, 400, { error: 'Paste at least one http(s) video link.' })
    if (urls.length > MAX_LINKS) return this.send(res, 400, { error: `At most ${MAX_LINKS} links per video.` })
    const name = String(body.preset || '').trim().toLowerCase()
    const preset = this.deps.listPresets().find((p) => p.name.toLowerCase() === name)
    if (!preset) return this.send(res, 400, { error: 'Choose one of the saved presets.' })
    if (this.countToday() >= this.settings.dailyLimit) {
      return this.send(res, 429, { error: `Daily limit reached (${this.settings.dailyLimit} videos). Raise it in the app or try tomorrow.` })
    }
    const added = await this.deps.addUrls(urls)
    const lead = added.find((p) => p.status !== 'error')
    if (!lead) return this.send(res, 400, { error: 'None of the links could be used.' })
    this.deps.onProjectsAdded(added)
    try {
      this.deps.start(lead.id, preset)
    } catch (err) {
      return this.send(res, 400, { error: err instanceof Error ? err.message : String(err), projectId: lead.id })
    }
    this.settings.usedToday++
    this.save()
    return this.send(res, 200, { ok: true, projectId: lead.id, skippedLinks: added.filter((p) => p.status === 'error').map((p) => p.url) })
  }

  private sendVideo(req: http.IncomingMessage, res: http.ServerResponse, projectId: string): void {
    const job = this.jobs().find((j) => j.projectId === projectId)
    const lead = this.deps.getProjects().find((p) => p.id === projectId)
    const run = this.deps.runs().find((r) => r.projectId === projectId)
    const file = run?.outputPath || lead?.lastRenderPath
    if (!job?.ready || !file) return this.send(res, 404, { error: 'This video is not ready.' })
    const size = fs.statSync(file).size
    const name = path.basename(file).replace(/[^\w .()-]/g, '_')
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''))
    const headers: http.OutgoingHttpHeaders = {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Disposition': `${new URL(req.url || '/', 'http://x').searchParams.has('play') ? 'inline' : 'attachment'}; filename="${name}"`,
      'Cache-Control': 'no-store'
    }
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
      if (start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` })
        return void res.end()
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 })
      fs.createReadStream(file, { start, end }).pipe(res)
      return
    }
    res.writeHead(200, { ...headers, 'Content-Length': size })
    fs.createReadStream(file).pipe(res)
  }
}

function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size <= 64 * 1024) chunks.push(c)
    })
    req.on('end', () => {
      if (size > 64 * 1024) return reject(Object.assign(new Error('Request too large.'), { status: 413 }))
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {})
      } catch {
        reject(Object.assign(new Error('The request is not valid JSON.'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}
