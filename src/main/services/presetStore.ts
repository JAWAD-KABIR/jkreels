import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { CaptionStyle, Preset } from '../../shared/types'

function isEnoent(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'ENOENT'
  )
}

function normalizeName(raw: string): string {
  const cleaned = (typeof raw === 'string' ? raw : '').trim().replace(/\s+/g, ' ')
  if (cleaned.length < 1 || cleaned.length > 60) {
    throw new Error('Preset name must be between 1 and 60 characters.')
  }
  return cleaned
}

function isValidPresetEntry(entry: unknown): entry is Preset {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return false
  }
  const obj = entry as Record<string, unknown>
  if (typeof obj.id !== 'string' || obj.id.length === 0) {
    return false
  }
  if (typeof obj.name !== 'string' || obj.name.length === 0) {
    return false
  }
  if (typeof obj.style !== 'object' || obj.style === null || Array.isArray(obj.style)) {
    return false
  }
  return true
}

function cloneStyle(style: CaptionStyle): CaptionStyle {
  return JSON.parse(JSON.stringify(style)) as CaptionStyle
}

export class PresetStore {
  private readonly filePath: string

  constructor(filePath: string) {
    this.filePath = filePath
  }

  private quarantineCorruptFile(): void {
    const brokenPath = `${this.filePath}.broken-${Date.now()}`
    fs.renameSync(this.filePath, brokenPath)
  }

  private readAll(): Preset[] {
    let raw: string
    try {
      raw = fs.readFileSync(this.filePath, 'utf8')
    } catch (err: unknown) {
      if (isEnoent(err)) {
        return []
      }
      this.quarantineCorruptFile()
      return []
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      this.quarantineCorruptFile()
      return []
    }

    if (!Array.isArray(parsed)) {
      this.quarantineCorruptFile()
      return []
    }

    const valid: Preset[] = []
    for (const item of parsed) {
      if (isValidPresetEntry(item)) {
        valid.push({
          ...item,
          style: cloneStyle(item.style)
        })
      }
    }
    return valid
  }

  private writeAll(presets: Preset[]): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    const tmpPath = `${this.filePath}.tmp`
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(presets, null, 2), 'utf8')
      fs.renameSync(tmpPath, this.filePath)
    } catch (err: unknown) {
      try {
        if (fs.existsSync(tmpPath)) {
          fs.unlinkSync(tmpPath)
        }
      } catch {
        // Ignore temp file cleanup failure
      }
      throw err
    }
  }

  list(): Preset[] {
    const presets = this.readAll()
    return presets.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    )
  }

  save(input: Omit<Preset, 'id' | 'createdAt'>): Preset {
    const name = normalizeName(input.name)
    const lowerName = name.toLowerCase()
    const presets = this.readAll()

    const existingIdx = presets.findIndex(
      (p) => p.name.trim().replace(/\s+/g, ' ').toLowerCase() === lowerName
    )

    const saved: Preset = {
      ...input,
      id: existingIdx >= 0 ? presets[existingIdx].id : crypto.randomUUID(),
      name,
      createdAt: Date.now(),
      style: cloneStyle(input.style)
    }

    if (existingIdx >= 0) {
      presets[existingIdx] = saved
    } else {
      presets.push(saved)
    }

    this.writeAll(presets)

    return {
      ...saved,
      style: cloneStyle(saved.style)
    }
  }

  remove(id: string): boolean {
    const presets = this.readAll()
    const next = presets.filter((p) => p.id !== id)
    if (next.length === presets.length) {
      return false
    }
    this.writeAll(next)
    return true
  }
}
