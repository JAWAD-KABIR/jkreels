import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { app, dialog, BrowserWindow, type OpenDialogOptions } from 'electron'
import type { MusicTrack } from '../../shared/types'

const MAX_UPLOAD_BYTES = 60 * 1024 * 1024
const BUILTIN_PREFIX = 'builtin:'
const MINE_PREFIX = 'mine:'
const MY_TRACKS_CATEGORY = 'My Tracks'

interface RawMusicEntry {
  id: string
  title: string
  category: string
  file: string
  artist?: string
  durationSec?: number
  source?: string
  license?: string
}

function getBuiltInDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'assets', 'music')
    : path.resolve(process.cwd(), 'assets', 'music')
}

function getMineDir(): string {
  return path.join(app.getPath('userData'), 'music')
}

function resolveWithinFolder(folder: string, fileName: string): string | null {
  if (!fileName || fileName.includes('\0')) {
    return null
  }
  const base = path.resolve(folder)
  const target = path.resolve(base, fileName)
  const rel = path.relative(base, target)
  if (
    !rel ||
    rel === '.' ||
    rel === '..' ||
    rel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rel)
  ) {
    return null
  }
  return target
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isExistingFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile()
  } catch {
    return false
  }
}

function readRawManifest(
  jsonPath: string,
  warnIfMissing: boolean
): RawMusicEntry[] {
  if (!fs.existsSync(jsonPath)) {
    if (warnIfMissing) {
      console.warn(`[MusicLibrary] Manifest not found: ${jsonPath}`)
    }
    return []
  }

  let parsed: unknown
  try {
    const text = fs.readFileSync(jsonPath, 'utf8')
    parsed = JSON.parse(text)
  } catch (err: unknown) {
    console.warn(`[MusicLibrary] Failed to parse manifest ${jsonPath}:`, err)
    return []
  }

  if (!Array.isArray(parsed)) {
    console.warn(`[MusicLibrary] Manifest is not a JSON array: ${jsonPath}`)
    return []
  }

  const entries: RawMusicEntry[] = []
  for (const item of parsed) {
    if (!isPlainObject(item)) {
      continue
    }
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const title = typeof item.title === 'string' ? item.title.trim() : ''
    const file = typeof item.file === 'string' ? item.file.trim() : ''
    const category = typeof item.category === 'string' ? item.category.trim() : ''
    if (!id || !title || !file) {
      continue
    }

    const entry: RawMusicEntry = { id, title, category, file }
    if (typeof item.artist === 'string' && item.artist.trim().length > 0) {
      entry.artist = item.artist.trim()
    }
    if (
      typeof item.durationSec === 'number' &&
      Number.isFinite(item.durationSec) &&
      item.durationSec > 0
    ) {
      entry.durationSec = item.durationSec
    }
    if (typeof item.source === 'string' && item.source.trim().length > 0) {
      entry.source = item.source.trim()
    }
    if (typeof item.license === 'string' && item.license.trim().length > 0) {
      entry.license = item.license.trim()
    }
    entries.push(entry)
  }

  return entries
}

function entriesToTracks(
  entries: RawMusicEntry[],
  folder: string,
  builtIn: boolean
): MusicTrack[] {
  const prefix = builtIn ? BUILTIN_PREFIX : MINE_PREFIX
  const seen = new Set<string>()
  const tracks: MusicTrack[] = []

  for (const entry of entries) {
    const fullId = `${prefix}${entry.id}`
    if (seen.has(fullId)) {
      continue
    }
    const resolvedPath = resolveWithinFolder(folder, entry.file)
    if (!resolvedPath || !isExistingFile(resolvedPath)) {
      continue
    }
    seen.add(fullId)

    const track: MusicTrack = {
      id: fullId,
      title: entry.title,
      category: builtIn ? entry.category || 'General' : MY_TRACKS_CATEGORY,
      path: resolvedPath,
      builtIn
    }
    if (entry.artist !== undefined) {
      track.artist = entry.artist
    }
    if (entry.durationSec !== undefined) {
      track.durationSec = entry.durationSec
    }
    tracks.push(track)
  }

  return tracks
}

function writeMineManifestAtomic(mineDir: string, entries: RawMusicEntry[]): void {
  fs.mkdirSync(mineDir, { recursive: true })
  const manifestPath = path.join(mineDir, 'mine.json')
  const tmpPath = `${manifestPath}.tmp`
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(entries, null, 2), 'utf8')
    fs.renameSync(tmpPath, manifestPath)
  } catch (err: unknown) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath)
      }
    } catch {
      // Ignore cleanup error
    }
    throw err
  }
}

function sanitizeOriginalName(originalBaseName: string): string {
  const rawExt = path.extname(originalBaseName)
  const safeExt = rawExt.replace(/[^A-Za-z0-9.]/g, '').slice(0, 12)
  const rawStem = path.basename(originalBaseName, rawExt)
  const cleanedStem =
    rawStem
      .replace(/[^A-Za-z0-9 ._-]/g, '_')
      .replace(/\.{2,}/g, '.')
      .replace(/\s+/g, ' ')
      .trim() || 'track'
  const maxStemLen = Math.max(1, 80 - safeExt.length)
  const finalStem = cleanedStem.slice(0, maxStemLen).trim() || 'track'
  return `${finalStem}${safeExt}`
}

export function listMusic(): MusicTrack[] {
  const builtInDir = getBuiltInDir()
  const builtInEntries = readRawManifest(path.join(builtInDir, 'music.json'), true)
  const builtInTracks = entriesToTracks(builtInEntries, builtInDir, true)

  const mineDir = getMineDir()
  const mineEntries = readRawManifest(path.join(mineDir, 'mine.json'), false)
  const mineTracks = entriesToTracks(mineEntries, mineDir, false)

  return [...builtInTracks, ...mineTracks]
}

export async function addMyTrack(win?: BrowserWindow | null): Promise<MusicTrack | null> {
  const dialogOptions: OpenDialogOptions = {
    title: 'Add your own track',
    properties: ['openFile'],
    filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }]
  }

  const result = win
    ? await dialog.showOpenDialog(win, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  if (result.canceled || result.filePaths.length === 0) {
    return null
  }

  const sourcePath = result.filePaths[0]
  let stat: fs.Stats
  try {
    stat = await fs.promises.stat(sourcePath)
  } catch {
    throw new Error('Could not read the selected audio file.')
  }

  if (!stat.isFile()) {
    throw new Error('Selected path is not a file.')
  }

  if (stat.size > MAX_UPLOAD_BYTES) {
    throw new Error('Audio file is too large. Maximum allowed size is 60 MB.')
  }

  const mineDir = getMineDir()
  await fs.promises.mkdir(mineDir, { recursive: true })

  const originalBaseName = path.basename(sourcePath)
  const title = path.parse(originalBaseName).name.trim() || 'Untitled Track'
  const safeOriginal = sanitizeOriginalName(originalBaseName)
  const hexPrefix = crypto.randomBytes(4).toString('hex')
  const storedFileName = `${hexPrefix}-${safeOriginal}`

  const destPath = resolveWithinFolder(mineDir, storedFileName)
  if (!destPath) {
    throw new Error('Invalid destination file name for uploaded track.')
  }

  await fs.promises.copyFile(sourcePath, destPath)

  const rawId = crypto.randomBytes(8).toString('hex')
  const newEntry: RawMusicEntry = {
    id: rawId,
    title,
    category: MY_TRACKS_CATEGORY,
    file: storedFileName
  }

  const existing = readRawManifest(path.join(mineDir, 'mine.json'), false)
  const updated = [newEntry, ...existing]

  try {
    writeMineManifestAtomic(mineDir, updated)
  } catch (err: unknown) {
    try {
      await fs.promises.unlink(destPath)
    } catch {
      // Ignore cleanup error
    }
    throw err
  }

  return {
    id: `${MINE_PREFIX}${rawId}`,
    title: newEntry.title,
    category: MY_TRACKS_CATEGORY,
    path: destPath,
    builtIn: false
  }
}

export function removeMyTrack(id: string): boolean {
  if (!id || !id.startsWith(MINE_PREFIX)) {
    return false
  }

  const rawId = id.slice(MINE_PREFIX.length)
  if (!rawId) {
    return false
  }

  const mineDir = getMineDir()
  const manifestPath = path.join(mineDir, 'mine.json')
  const entries = readRawManifest(manifestPath, false)
  const targetIndex = entries.findIndex((entry) => entry.id === rawId)
  if (targetIndex < 0) {
    return false
  }

  const targetEntry = entries[targetIndex]
  const resolvedFile = resolveWithinFolder(mineDir, targetEntry.file)
  if (resolvedFile && fs.existsSync(resolvedFile)) {
    try {
      fs.unlinkSync(resolvedFile)
    } catch {
      // Proceed to remove manifest entry if file cannot be deleted
    }
  }

  const remaining = entries.filter((_, idx) => idx !== targetIndex)
  writeMineManifestAtomic(mineDir, remaining)
  return true
}
