import { spokenWeight, splitWordsAtPauses } from './captionTiming'
import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import {
  CaptionStyle,
  KeptSegment,
  hexToAssColor
} from '../../shared/types'

const OUTPUT_WIDTH = 1080
const OUTPUT_HEIGHT = 1920
const OUTPUT_FPS = 30
const VOICE_SPEED = 1.07
const MIN_DURATION_SEC = 15
const MAX_DURATION_SEC = 180
const MIN_SEGMENT_SEC = 0.1
const MAX_STDERR_BYTES = 8 * 1024
const MAX_CAPTION_WIDTH_PX = 1000

export interface CaptionWord {
  word: string
  startSec: number
  endSec: number
}

export interface RenderParams {
  ffmpegBin: string
  ffprobeBin: string
  fontsDir: string
  workDir: string
  outputPath: string
  segments: KeptSegment[]
  style: CaptionStyle
  scriptText: string
  captionWords?: CaptionWord[]
  voicePath?: string
  bgmPath?: string
  voiceVolume?: number
  bgmVolume?: number
  originalVolume?: number
  onProgress?: (percent: number, message: string) => void
  signal?: AbortSignal
}

export interface RenderResult {
  outputPath: string
  durationSec: number
  encoder: string
}

interface MediaProbeInfo {
  durationSec: number
  hasAudio: boolean
}

interface PlannedPieceInternal {
  base: KeptSegment
  sourceStartSec: number
  sourceEndSec: number
  minStart: number
  maxEnd: number
}

interface EncoderCandidate {
  name: 'h264_nvenc' | 'h264_qsv' | 'libx264'
  args: string[]
}

const ENCODER_CANDIDATES: EncoderCandidate[] = [
  {
    name: 'h264_nvenc',
    args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0']
  },
  {
    name: 'h264_qsv',
    args: ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', '23']
  },
  {
    name: 'libx264',
    args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20']
  }
]

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function clampEven(value: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, value))
  const even = Math.floor(clamped / 2) * 2
  return even < min ? Math.ceil(min / 2) * 2 : even
}

function appendRollingStderr(current: string, chunk: string): string {
  const combined = current + chunk
  if (Buffer.byteLength(combined, 'utf8') <= MAX_STDERR_BYTES) {
    return combined
  }
  const buf = Buffer.from(combined, 'utf8')
  return buf.subarray(buf.length - MAX_STDERR_BYTES).toString('utf8')
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Render cancelled')
  }
}

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
  } catch {
    // Ignore cleanup errors
  }
}

function safeRename(fromPath: string, toPath: string): void {
  try {
    fs.renameSync(fromPath, toPath)
  } catch {
    safeUnlink(toPath)
    fs.renameSync(fromPath, toPath)
  }
}

let assAlphaIsNormalized: boolean | null = null

function detectAssAlphaMode(): boolean {
  if (assAlphaIsNormalized === null) {
    try {
      const probe = hexToAssColor('#000000', 1)
      assAlphaIsNormalized = /^&HFF/i.test(probe.trim())
    } catch {
      assAlphaIsNormalized = true
    }
  }
  return assAlphaIsNormalized
}

function toAssStyleColor(hex: string, opacity: number): string {
  const safeHex = typeof hex === 'string' && hex.trim() ? hex.trim() : '#FFFFFF'
  const clampedOpacity = clamp(opacity, 0, 1)
  if (clampedOpacity >= 0.999) {
    return hexToAssColor(safeHex, 0).replace(/&$/, '')
  }
  const transparency = 1 - clampedOpacity
  const alphaArg = detectAssAlphaMode() ? transparency : Math.round(transparency * 255)
  return hexToAssColor(safeHex, alphaArg).replace(/&$/, '')
}

function toAssInlineColor(hex: string): string {
  const full = toAssStyleColor(hex, 1).replace(/^&H/i, '')
  const bgr = full.length >= 6 ? full.slice(-6) : full.padStart(6, '0')
  return `&H${bgr.toUpperCase()}&`
}

function escapeAssText(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '/') // ASS has no way to print a backslash
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
}

function formatAssTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const totalCs = Math.round(safe * 100)
  const cs = totalCs % 100
  const totalSec = Math.floor(totalCs / 100)
  const s = totalSec % 60
  const totalMin = Math.floor(totalSec / 60)
  const m = totalMin % 60
  const h = Math.floor(totalMin / 60)
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

function estimateTextWidthPx(text: string, fontSize: number, fontName: string, bold: boolean): number {
  const lowerFont = fontName.toLowerCase()
  let baseFactor = 0.56
  if (lowerFont.includes('impact')) {
    baseFactor = 0.46
  } else if (lowerFont.includes('courier')) {
    baseFactor = 0.62
  } else if (lowerFont.includes('verdana') || lowerFont.includes('comic')) {
    baseFactor = 0.62
  }
  if (bold) {
    baseFactor *= 1.05
  }

  let widthUnits = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === ' ') {
      widthUnits += 0.32
    } else if ('iIl1|.,!\':;'.includes(ch)) {
      widthUnits += baseFactor * 0.55
    } else if ('MW@#%&'.includes(ch)) {
      widthUnits += baseFactor * 1.45
    } else if (ch >= 'A' && ch <= 'Z') {
      widthUnits += baseFactor * 1.12
    } else {
      widthUnits += baseFactor
    }
  }
  return widthUnits * fontSize
}

function computeShrinkTags(text: string, fontSize: number, fontName: string, bold: boolean, extraPaddingPx: number): string {
  const estimated = estimateTextWidthPx(text, fontSize, fontName, bold) + extraPaddingPx
  if (estimated <= MAX_CAPTION_WIDTH_PX) {
    return ''
  }
  const pct = Math.max(30, Math.floor((MAX_CAPTION_WIDTH_PX / estimated) * 100))
  return `\\fscx${pct}\\fscy${pct}`
}

// ASS sizes a font by its full line height, the preview by its em size
const LINE_HEIGHT: Record<string, number> = {
  Sora: 1.26,
  Arial: 1.12,
  Impact: 1.22,
  Georgia: 1.14,
  'Courier New': 1.13,
  'Trebuchet MS': 1.16,
  Verdana: 1.22,
  'Comic Sans MS': 1.39
}

function assFontSize(font: string, cssPx: number): number {
  return Math.round(cssPx * (LINE_HEIGHT[font] ?? 1.15))
}

export function planSegments(segments: KeptSegment[], targetSec: number): KeptSegment[] {
  if (!Array.isArray(segments) || segments.length === 0 || !Number.isFinite(targetSec) || targetSec <= 0) {
    return []
  }

  const allValid = segments.filter((s) => {
    const dur = s.sourceEndSec - s.sourceStartSec
    return Number.isFinite(s.sourceStartSec) && Number.isFinite(s.sourceEndSec) && dur > 0.001
  })
  if (allValid.length === 0) {
    return []
  }

  const normalValid = allValid.filter((s) => s.sourceEndSec - s.sourceStartSec >= MIN_SEGMENT_SEC)
  let pool = normalValid.length > 0 ? normalValid : allValid
  if (pool.length === 1 && pool[0].sourceEndSec - pool[0].sourceStartSec > targetSec) {
    // One long clip: halve it so both its opening and its ending survive the trim
    const mid = (pool[0].sourceStartSec + pool[0].sourceEndSec) / 2
    pool = [
      { ...pool[0], sourceEndSec: mid },
      { ...pool[0], sourceStartSec: mid }
    ]
  }

  const pieces: PlannedPieceInternal[] = []
  let remaining = targetSec
  let idx = 0
  let safetyCounter = 0
  // Too much footage: trim every clip a little so the reveal at the end is never cut off
  const footageSec = pool.reduce((sum, s) => sum + s.sourceEndSec - s.sourceStartSec, 0)
  const ratio = Math.min(1, targetSec / footageSec)

  while (remaining > 0.0001 && safetyCounter < 5000) {
    const src = pool[idx % pool.length]
    const avail = src.sourceEndSec - src.sourceStartSec
    const take = Math.min(avail * ratio, remaining)
    // The last clip loses its beginning instead, so its final moment stays
    const from = ratio < 1 && idx === pool.length - 1 ? src.sourceEndSec - take : src.sourceStartSec
    pieces.push({
      base: src,
      sourceStartSec: from,
      sourceEndSec: from + take,
      minStart: src.sourceStartSec,
      maxEnd: src.sourceEndSec
    })
    remaining -= take
    idx++
    safetyCounter++
  }

  // Eliminate any piece shorter than MIN_SEGMENT_SEC (0.1s) without exceeding any segment's source range
  for (let i = pieces.length - 1; i >= 0; i--) {
    const piece = pieces[i]
    const dur = piece.sourceEndSec - piece.sourceStartSec
    if (dur >= MIN_SEGMENT_SEC || pieces.length <= 1) {
      continue
    }

    // 1. If tiny enough (<= 0.01s), dropping it keeps total within 0.01s of targetSec
    if (dur <= 0.01) {
      pieces.splice(i, 1)
      continue
    }

    // 2. Try dropping this piece and extending a neighbour within its source bounds
    let absorbed = false
    if (i > 0) {
      const prev = pieces[i - 1]
      const headRoomAfter = prev.maxEnd - prev.sourceEndSec
      const headRoomBefore = prev.sourceStartSec - prev.minStart
      if (headRoomAfter >= dur - 0.005) {
        prev.sourceEndSec = Math.min(prev.maxEnd, prev.sourceEndSec + dur)
        pieces.splice(i, 1)
        absorbed = true
      } else if (headRoomBefore >= dur - 0.005) {
        prev.sourceStartSec = Math.max(prev.minStart, prev.sourceStartSec - dur)
        pieces.splice(i, 1)
        absorbed = true
      }
    }
    if (absorbed) continue

    if (i < pieces.length - 1) {
      const next = pieces[i + 1]
      const headRoomBefore = next.sourceStartSec - next.minStart
      const headRoomAfter = next.maxEnd - next.sourceEndSec
      if (headRoomBefore >= dur - 0.005) {
        next.sourceStartSec = Math.max(next.minStart, next.sourceStartSec - dur)
        pieces.splice(i, 1)
        absorbed = true
      } else if (headRoomAfter >= dur - 0.005) {
        next.sourceEndSec = Math.min(next.maxEnd, next.sourceEndSec + dur)
        pieces.splice(i, 1)
        absorbed = true
      }
    }
    if (absorbed) continue

    // 3. Otherwise keep this piece by borrowing up to (0.1 - dur) from a neighbour so both stay >= 0.1s
    const need = MIN_SEGMENT_SEC - dur
    const pieceRoomAfter = piece.maxEnd - piece.sourceEndSec
    const pieceRoomBefore = piece.sourceStartSec - piece.minStart
    if (pieceRoomAfter + pieceRoomBefore >= need - 0.0001) {
      let borrowed = 0
      const neighbourOrder: number[] = []
      if (i > 0) neighbourOrder.push(i - 1)
      if (i < pieces.length - 1) neighbourOrder.push(i + 1)
      for (let j = i - 2; j >= 0; j--) neighbourOrder.push(j)

      for (const nIdx of neighbourOrder) {
        if (borrowed >= need - 0.0001) break
        const nb = pieces[nIdx]
        const nbDur = nb.sourceEndSec - nb.sourceStartSec
        const spare = nbDur - MIN_SEGMENT_SEC
        if (spare > 0.0001) {
          const takeFromNb = Math.min(spare, need - borrowed)
          nb.sourceEndSec -= takeFromNb
          borrowed += takeFromNb
        }
      }

      if (borrowed >= need - 0.001) {
        const addAfter = Math.min(pieceRoomAfter, borrowed)
        piece.sourceEndSec += addAfter
        const addBefore = Math.min(pieceRoomBefore, borrowed - addAfter)
        piece.sourceStartSec -= addBefore
        continue
      }
    }

    // 4. Fallback: drop the piece and absorb as much as possible into neighbours within bounds
    pieces.splice(i, 1)
    let deficit = dur
    for (let j = pieces.length - 1; j >= 0 && deficit > 0.001; j--) {
      const nb = pieces[j]
      const afterRoom = nb.maxEnd - nb.sourceEndSec
      if (afterRoom > 0) {
        const add = Math.min(afterRoom, deficit)
        nb.sourceEndSec += add
        deficit -= add
      }
      if (deficit > 0.001) {
        const beforeRoom = nb.sourceStartSec - nb.minStart
        if (beforeRoom > 0) {
          const add = Math.min(beforeRoom, deficit)
          nb.sourceStartSec -= add
          deficit -= add
        }
      }
    }
  }

  let cursor = 0
  return pieces.map((item) => {
    const start = round4(item.sourceStartSec)
    const end = round4(item.sourceEndSec)
    const durationSec = round4(Math.max(0, end - start))
    const virtualStartSec = round4(cursor)
    cursor += durationSec
    const virtualEndSec = round4(cursor)
    return {
      ...item.base,
      sourceStartSec: start,
      sourceEndSec: end,
      virtualStartSec,
      virtualEndSec,
      durationSec
    }
  })
}

export function alignWords(
  text: string,
  speech: Array<{ start: number; end: number }>
): CaptionWord[] {
  const words = text
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (words.length === 0 || !Array.isArray(speech) || speech.length === 0) {
    return []
  }

  const sorted = speech
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .map((s) => ({ start: Math.max(0, s.start), end: s.end }))
    .sort((a, b) => a.start - b.start)

  if (sorted.length === 0) {
    return []
  }

  const merged: Array<{ start: number; end: number }> = []
  for (const span of sorted) {
    const prev = merged[merged.length - 1]
    if (prev && span.start <= prev.end + 1e-6) {
      prev.end = Math.max(prev.end, span.end)
    } else {
      merged.push({ start: span.start, end: span.end })
    }
  }

  const spanDurs = merged.map((s) => s.end - s.start)
  const totalSpeechSec = spanDurs.reduce((acc, d) => acc + d, 0)
  if (totalSpeechSec <= 0) {
    return []
  }

  const mapStartOffset = (offset: number): number => {
    let rem = clamp(offset, 0, totalSpeechSec)
    for (let i = 0; i < merged.length; i++) {
      const dur = spanDurs[i]
      if (rem < dur - 1e-9 || i === merged.length - 1) {
        return merged[i].start + Math.min(rem, dur)
      }
      rem -= dur
    }
    return merged[merged.length - 1].end
  }

  const mapEndOffset = (offset: number): number => {
    let rem = clamp(offset, 0, totalSpeechSec)
    for (let i = 0; i < merged.length; i++) {
      const dur = spanDurs[i]
      if (rem <= dur + 1e-9 || i === merged.length - 1) {
        return merged[i].start + Math.min(rem, dur)
      }
      rem -= dur
    }
    return merged[merged.length - 1].end
  }

  const cuts = splitWordsAtPauses(words, merged)
  if (cuts) {
    const timed: CaptionWord[] = []
    merged.forEach((span, i) => {
      const part = words.slice(i ? cuts[i - 1] : 0, cuts[i])
      const total = part.reduce((sum, w) => sum + spokenWeight(w), 0)
      let at = span.start
      for (const word of part) {
        const end = at + (spokenWeight(word) / total) * (span.end - span.start)
        timed.push({ word, startSec: round4(at), endSec: round4(Math.max(end, at + 0.001)) })
        at = end
      }
    })
    return timed
  }

  const weights = words.map(spokenWeight)
  const totalWeight = weights.reduce((acc, w) => acc + w, 0)

  const result: CaptionWord[] = []
  let cumWeight = 0

  for (let i = 0; i < words.length; i++) {
    const startOff = (cumWeight / totalWeight) * totalSpeechSec
    cumWeight += weights[i]
    const endOff = (cumWeight / totalWeight) * totalSpeechSec

    let startSec = mapStartOffset(startOff)
    let endSec = mapEndOffset(endOff)

    if (i > 0 && startSec < result[i - 1].endSec) {
      startSec = result[i - 1].endSec
    }
    if (endSec <= startSec) {
      endSec = startSec + 0.001
    }

    result.push({
      word: words[i],
      startSec: round4(startSec),
      endSec: round4(endSec)
    })
  }

  return result
}

export function buildAss(
  words: CaptionWord[],
  style: CaptionStyle,
  totalDurationSec?: number
): string {
  const preset = style.preset || 'bold'
  const fontName = style.font || 'Sora'
  const fontSize = Math.max(12, Math.round((style.size || 42) * 2))
  const primaryHex = style.color || '#FFFFFF'
  const highlightHex = style.highlight || '#22C55E'
  const bgHex = style.bg || '#000000'
  const rawBgOpacity = style.bgOpacity ?? 0

  const isBold = preset !== 'minimal' && preset !== 'classic'

  const primaryColour = toAssStyleColor(preset === 'neon' ? '#FFFFFF' : primaryHex, 1)
  const secondaryColour = toAssStyleColor(highlightHex, 1)
  let outlineColour = toAssStyleColor('#000000', 1)
  let backColour = toAssStyleColor('#000000', 0.65)
  let borderStyle = 1
  let outlinePx = 0
  let shadowPx = 2
  let extraPresetTag = ''

  // Stroke and shadow sizes are the preview's, doubled
  if (preset === 'bold') {
    outlinePx = 6
  } else if (preset === 'pop') {
    outlinePx = 7
    shadowPx = 6
    backColour = toAssStyleColor('#000000', 1)
  } else if (preset === 'outline') {
    outlinePx = 8
    shadowPx = 0
  } else if (preset === 'neon') {
    outlinePx = 4
    // Like the preview: white letters, only the glow changes colour
    outlineColour = toAssStyleColor('#38BDF8', 1)
    backColour = toAssStyleColor('#38BDF8', 0.4)
    shadowPx = 0
    extraPresetTag = '\\blur5'
  } else if (preset === 'shadow') {
    shadowPx = 8
    backColour = toAssStyleColor('#000000', 1)
  }

  // BorderStyle 4 draws ONE box behind the whole line (3 draws one per colour change, which
  // leaves dark seams in karaoke). Its padding is the shadow value.
  if (preset === 'box' || rawBgOpacity > 0) {
    borderStyle = 4
    shadowPx = 20
    backColour = toAssStyleColor(bgHex, rawBgOpacity)
  }

  const stylesLines: string[] = [
    `Style: Default,${fontName},${assFontSize(fontName, fontSize)},${primaryColour},${secondaryColour},${outlineColour},${backColour},${isBold ? -1 : 0},0,0,0,100,100,0,0,${borderStyle},${outlinePx},${shadowPx},5,40,40,40,1`
  ]

  const overlay = style.overlay
  const hasOverlay = Boolean(overlay && overlay.text && overlay.text.trim().length > 0)
  let overlayFontSize = 56
  let overlayFontName = 'Sora'
  let overlayHasBox = false

  if (hasOverlay && overlay) {
    overlayFontName = overlay.font || 'Sora'
    overlayFontSize = Math.max(12, Math.round((overlay.size || 28) * 2))
    const ovPrimary = toAssStyleColor(overlay.color || '#FFFFFF', 1)
    const ovBgOpacity = clamp(overlay.bgOpacity ?? 0.65, 0, 1)
    overlayHasBox = ovBgOpacity > 0
    const ovBorderStyle = overlayHasBox ? 4 : 1
    const ovOutline = overlayHasBox ? 0 : 2
    const ovOutlineColour = overlayHasBox
      ? toAssStyleColor(overlay.bg || '#000000', ovBgOpacity)
      : toAssStyleColor('#000000', 0.85)
    const ovBackColour = toAssStyleColor(overlay.bg || '#000000', overlayHasBox ? ovBgOpacity : 0.6)

    stylesLines.push(
      `Style: Overlay,${overlayFontName},${assFontSize(overlayFontName, overlayFontSize)},${ovPrimary},${ovPrimary},${ovOutlineColour},${ovBackColour},-1,0,0,0,100,100,0,0,${ovBorderStyle},${ovOutline},${overlayHasBox ? 20 : 2},5,40,40,40,1`
    )
  }

  const dialogues: string[] = []

  // Static overlay (Layer 0, full duration)
  if (hasOverlay && overlay) {
    const rawLines = overlay.text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)

    if (rawLines.length > 0) {
      const escapedLines = rawLines.map((line) => escapeAssText(line))
      const longestRaw = rawLines.reduce((a, b) => (b.length > a.length ? b : a), '')
      const shrink = computeShrinkTags(
        longestRaw,
        overlayFontSize,
        overlayFontName,
        true,
        overlayHasBox ? overlayFontSize * 0.8 : 16
      )
      const ox = Math.round(clamp(overlay.x ?? 0.5, 0.02, 0.98) * OUTPUT_WIDTH)
      const oy = Math.round(clamp(overlay.y ?? 0.15, 0.02, 0.98) * OUTPUT_HEIGHT)
      const ovAlign = overlay.align === 'left' ? 4 : overlay.align === 'right' ? 6 : 5
      const endSec =
        typeof totalDurationSec === 'number' && Number.isFinite(totalDurationSec) && totalDurationSec > 0
          ? totalDurationSec
          : words.length > 0
            ? Math.max(...words.map((w) => w.endSec))
            : 3600

      dialogues.push(
        `Dialogue: 0,${formatAssTime(0)},${formatAssTime(endSec)},Overlay,,0,0,0,,{\\an${ovAlign}\\pos(${ox},${oy})${shrink}}${escapedLines.join('\\N')}`
      )
    }
  }

  // Dynamic captions (Layer 1)
  if (style.enabled !== false && words.length > 0) {
    const posX =
      style.position === 'manual'
        ? Math.round(clamp(style.x ?? 0.5, 0.05, 0.95) * OUTPUT_WIDTH)
        : Math.round(0.5 * OUTPUT_WIDTH)
    const posYFrac =
      style.position === 'manual'
        ? clamp(style.y ?? 0.78, 0.05, 0.95)
        : style.position === 'top'
          ? 0.16
          : style.position === 'middle'
            ? 0.5
            : 0.78
    const posY = Math.round(posYFrac * OUTPUT_HEIGHT)

    const anim = style.animation || 'karaoke'
    const groupSize = anim === 'word' ? 1 : anim === 'phrase' ? 5 : 3
    const activeTag = preset === 'neon' ? '\\3c' : '\\1c'
    const normalInline = toAssInlineColor(preset === 'neon' ? '#38BDF8' : primaryHex)
    const highlightInline = toAssInlineColor(highlightHex)
    const paddingPx = borderStyle === 4 ? 56 : outlinePx * 2 + 12

    const transformWord = (w: string): string => {
      const cleaned = w.replace(/[\r\n]+/g, ' ').trim()
      return cleaned // same letters as the live preview
    }

    for (let gStart = 0; gStart < words.length; gStart += groupSize) {
      const group = words.slice(gStart, gStart + groupSize)
      if (group.length === 0) continue

      const displayWords = group.map((w) => transformWord(w.word))
      const escapedWords = displayWords.map((w) => escapeAssText(w))
      const fullPlain = displayWords.join(' ')
      const shrink = computeShrinkTags(fullPlain, fontSize, fontName, isBold, paddingPx)
      const baseTags = `\\an5\\pos(${posX},${posY})${shrink}${extraPresetTag}`

      if (anim === 'phrase') {
        const startSec = group[0].startSec
        const endSec = Math.max(group[group.length - 1].endSec, startSec + 0.02)
        dialogues.push(
          `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},Default,,0,0,0,,{${baseTags}}${escapedWords.join(' ')}`
        )
      } else if (anim === 'word') {
        const w = group[0]
        const startSec = w.startSec
        const endSec = Math.max(w.endSec, startSec + 0.02)
        const hlTag = `${activeTag}${highlightInline}`
        dialogues.push(
          `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},Default,,0,0,0,,{${baseTags}${hlTag}}${escapedWords[0]}`
        )
      } else {
        // karaoke: one Dialogue per word, full group visible, no gaps inside group
        for (let i = 0; i < group.length; i++) {
          const w = group[i]
          const startSec = w.startSec
          let endSec = i < group.length - 1 ? group[i + 1].startSec : w.endSec
          if (endSec <= startSec + 0.005) {
            endSec = Math.max(w.endSec, startSec + 0.02)
          }

          const renderedTokens = escapedWords.map((tok, tokenIdx) => {
            const active = tokenIdx === i
            return active ? `{${activeTag}${highlightInline}}${tok}{${activeTag}${normalInline}}` : tok
          })

          dialogues.push(
            `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},Default,,0,0,0,,{${baseTags}}${renderedTokens.join(' ')}`
          )
        }
      }
    }
  }

  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${OUTPUT_WIDTH}`,
    `PlayResY: ${OUTPUT_HEIGHT}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...stylesLines,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...dialogues,
    ''
  ].join('\n')
}

function buildColorFilterChain(filterId?: string, strengthRaw?: number): string {
  const id = (filterId || 'none').toLowerCase()
  const k = clamp(strengthRaw ?? 1, 0, 2)
  if (id === 'none' || id === 'original' || k <= 0.001) {
    return ''
  }

  const lerp1 = (target: number): number => 1 + (target - 1) * k
  const eqBrightness = (cssBrightness: number): number => clamp((cssBrightness - 1) * 0.6 * k, -0.6, 0.6)

  const sepiaFilter = (baseAmount: number): string => {
    const s = clamp(baseAmount * k, 0, 1)
    const rr = (1 - 0.607 * s).toFixed(4)
    const rg = (0.769 * s).toFixed(4)
    const rb = (0.189 * s).toFixed(4)
    const gr = (0.349 * s).toFixed(4)
    const gg = (1 - 0.314 * s).toFixed(4)
    const gb = (0.168 * s).toFixed(4)
    const br = (0.272 * s).toFixed(4)
    const bg = (0.534 * s).toFixed(4)
    const bb = (1 - 0.869 * s).toFixed(4)
    return `colorchannelmixer=rr=${rr}:rg=${rg}:rb=${rb}:gr=${gr}:gg=${gg}:gb=${gb}:br=${br}:bg=${bg}:bb=${bb}`
  }

  switch (id) {
    case 'enhance': {
      const c = clamp(lerp1(1.12), 0.1, 3).toFixed(3)
      const s = clamp(lerp1(1.18), 0, 3).toFixed(3)
      const b = eqBrightness(1.04).toFixed(3)
      return `eq=contrast=${c}:saturation=${s}:brightness=${b}`
    }
    case 'hdr': {
      const c = clamp(lerp1(1.3), 0.1, 3).toFixed(3)
      const s = clamp(lerp1(1.35), 0, 3).toFixed(3)
      const b = eqBrightness(1.06).toFixed(3)
      return `eq=contrast=${c}:saturation=${s}:brightness=${b}`
    }
    case 'vivid': {
      const s = clamp(lerp1(1.6), 0, 3).toFixed(3)
      const c = clamp(lerp1(1.08), 0.1, 3).toFixed(3)
      return `eq=saturation=${s}:contrast=${c}`
    }
    case 'warm': {
      const s = clamp(lerp1(1.2), 0, 3).toFixed(3)
      const b = eqBrightness(1.03).toFixed(3)
      return `${sepiaFilter(0.25)},eq=saturation=${s}:brightness=${b}`
    }
    case 'cool': {
      const h = (-12 * k).toFixed(2)
      const s = clamp(lerp1(1.1), 0, 3).toFixed(3)
      const b = eqBrightness(1.02).toFixed(3)
      return `hue=h=${h},eq=saturation=${s}:brightness=${b}`
    }
    case 'vintage': {
      const c = clamp(lerp1(0.95), 0.1, 3).toFixed(3)
      const b = eqBrightness(0.98).toFixed(3)
      return `${sepiaFilter(0.5)},eq=contrast=${c}:brightness=${b}`
    }
    case 'fade': {
      const c = clamp(lerp1(0.82), 0.1, 3).toFixed(3)
      const b = eqBrightness(1.1).toFixed(3)
      const s = clamp(lerp1(0.85), 0, 3).toFixed(3)
      return `eq=contrast=${c}:brightness=${b}:saturation=${s}`
    }
    case 'bw': {
      const s = clamp(1 - k, 0, 1).toFixed(3)
      const c = clamp(lerp1(1.15), 0.1, 3).toFixed(3)
      return `eq=saturation=${s}:contrast=${c}`
    }
    case 'noir': {
      const s = clamp(1 - k, 0, 1).toFixed(3)
      const c = clamp(lerp1(1.5), 0.1, 3).toFixed(3)
      const b = eqBrightness(0.9).toFixed(3)
      return `eq=saturation=${s}:contrast=${c}:brightness=${b}`
    }
    case 'sharp': {
      const c = clamp(lerp1(1.2), 0.1, 3).toFixed(3)
      const b = eqBrightness(1.02).toFixed(3)
      const amt = clamp(0.85 * k, 0, 2).toFixed(3)
      return `eq=contrast=${c}:brightness=${b},unsharp=5:5:${amt}:5:5:0.0`
    }
    case 'glow': {
      const b = eqBrightness(1.15).toFixed(3)
      const s = clamp(lerp1(1.25), 0, 3).toFixed(3)
      const c = clamp(lerp1(0.95), 0.1, 3).toFixed(3)
      return `eq=brightness=${b}:saturation=${s}:contrast=${c}`
    }
    default:
      return ''
  }
}

async function runSimpleProcess(
  bin: string,
  args: string[],
  options: {
    cwd?: string
    signal?: AbortSignal
    onStdoutLine?: (line: string) => void
    onStderrLine?: (line: string) => void
  }
): Promise<{ stdout: string; stderr: string }> {
  checkAborted(options.signal)

  return await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    let settled = false
    let stdout = ''
    let stderr = ''
    let stdoutBuf = ''
    let stderrBuf = ''

    const child = spawn(bin, args, {
      cwd: options.cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    const cleanup = () => {
      if (options.signal) {
        options.signal.removeEventListener('abort', onAbort)
      }
    }

    const onAbort = () => {
      // Reject only once FFmpeg has exited: until then Windows will not delete its part file
      if (settled) return
      try {
        child.kill('SIGKILL')
      } catch {
        try {
          child.kill()
        } catch {
          // Ignore kill error
        }
      }
    }

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort()
      }
      options.signal.addEventListener('abort', onAbort, { once: true })
    }

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      if (options.onStdoutLine) {
        stdoutBuf += text
        const lines = stdoutBuf.split(/\r?\n/)
        stdoutBuf = lines.pop() ?? ''
        for (const line of lines) {
          options.onStdoutLine(line)
        }
      } else {
        stdout += text
      }
    })

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      stderr = appendRollingStderr(stderr, text)
      if (options.onStderrLine) {
        stderrBuf += text
        const lines = stderrBuf.split(/\r?\n/)
        stderrBuf = lines.pop() ?? ''
        for (const line of lines) {
          options.onStderrLine(line)
        }
      }
    })

    child.on('error', (err) => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error(`Failed to spawn "${bin}": ${err.message}`))
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      cleanup()
      if (options.onStdoutLine && stdoutBuf) {
        options.onStdoutLine(stdoutBuf)
      }
      if (options.onStderrLine && stderrBuf) {
        options.onStderrLine(stderrBuf)
      }
      if (options.signal?.aborted) {
        reject(new Error('Render cancelled'))
      } else if (code === 0) {
        resolve({ stdout, stderr })
      } else {
        reject(new Error(stderr.slice(-600) || `Process "${bin}" exited with code ${code}`))
      }
    })
  })
}

async function probeMedia(
  ffprobeBin: string,
  filePath: string,
  signal?: AbortSignal
): Promise<MediaProbeInfo> {
  const { stdout } = await runSimpleProcess(
    ffprobeBin,
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_type,duration',
      '-of',
      'json',
      filePath
    ],
    { signal }
  )

  let parsed: { format?: { duration?: string }; streams?: Array<{ codec_type?: string; duration?: string }> }
  try {
    parsed = JSON.parse(stdout)
  } catch {
    throw new Error(`ffprobe returned invalid JSON for "${filePath}"`)
  }

  const streams = Array.isArray(parsed.streams) ? parsed.streams : []
  const hasAudio = streams.some((s) => s.codec_type === 'audio')
  let durationSec = Number(parsed.format?.duration)
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    const streamDur = streams
      .map((s) => Number(s.duration))
      .filter((d) => Number.isFinite(d) && d > 0)
    durationSec = streamDur.length > 0 ? Math.max(...streamDur) : 0
  }

  return { durationSec, hasAudio }
}

export async function detectVoiceSpeechSpans(
  ffmpegBin: string,
  voicePath: string,
  rawVoiceDurationSec: number,
  signal?: AbortSignal,
  speed: number = VOICE_SPEED
): Promise<Array<{ start: number; end: number }>> {
  const silences: Array<{ start: number; end: number }> = []
  let openSilenceStart: number | null = null

  // Cloned voices have breath noise between sentences, so "quiet" is measured against this voice
  let meanDb = -26
  await runSimpleProcess(ffmpegBin, ['-hide_banner', '-i', voicePath, '-af', 'volumedetect', '-f', 'null', '-'], {
    signal,
    onStderrLine: (line) => {
      const m = /mean_volume:\s*(-?[0-9.]+)/.exec(line)
      if (m) meanDb = Number(m[1])
    }
  })
  const quietDb = Math.round(clamp(meanDb - 9, -38, -26))

  const startRe = /silence_start:\s*([0-9.]+)/
  const endRe = /silence_end:\s*([0-9.]+)/

  await runSimpleProcess(
    ffmpegBin,
    [
      '-hide_banner',
      '-i',
      voicePath,
      '-af',
      `silencedetect=noise=${quietDb}dB:d=0.15`,
      '-f',
      'null',
      '-'
    ],
    {
      signal,
      onStderrLine: (line) => {
        const sm = startRe.exec(line)
        if (sm) {
          const val = Number(sm[1])
          if (Number.isFinite(val)) {
            openSilenceStart = val
          }
          return
        }
        const em = endRe.exec(line)
        if (em) {
          const endVal = Number(em[1])
          if (Number.isFinite(endVal)) {
            const startVal = openSilenceStart ?? 0
            if (endVal > startVal) {
              silences.push({ start: startVal, end: endVal })
            }
            openSilenceStart = null
          }
        }
      }
    }
  )

  if (openSilenceStart !== null && rawVoiceDurationSec > openSilenceStart) {
    silences.push({ start: openSilenceStart, end: rawVoiceDurationSec })
  }

  silences.sort((a, b) => a.start - b.start)

  const spans: Array<{ start: number; end: number }> = []
  let cursor = 0

  for (const s of silences) {
    const sStart = clamp(s.start, 0, rawVoiceDurationSec)
    const sEnd = clamp(s.end, 0, rawVoiceDurationSec)
    if (sStart > cursor + 0.02) {
      spans.push({ start: cursor / speed, end: sStart / speed })
    }
    cursor = Math.max(cursor, sEnd)
  }

  if (rawVoiceDurationSec > cursor + 0.02) {
    spans.push({ start: cursor / speed, end: rawVoiceDurationSec / speed })
  }

  if (spans.length === 0) {
    return [{ start: 0, end: rawVoiceDurationSec / speed }]
  }
  return spans
}

function copyFontsToWorkDir(fontsDir: string, workDir: string): void {
  const destDir = path.join(workDir, 'fonts')
  fs.mkdirSync(destDir, { recursive: true })
  if (!fontsDir || !fs.existsSync(fontsDir)) {
    return
  }
  const entries = fs.readdirSync(fontsDir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isFile() && /\.ttf$/i.test(entry.name)) {
      const src = path.join(fontsDir, entry.name)
      const dst = path.join(destDir, entry.name)
      fs.copyFileSync(src, dst)
    }
  }
}

function buildFilterGraph(params: {
  planned: KeptSegment[]
  audioInputs: Array<number | null>
  style: CaptionStyle
  totalSec: number
  voiceInputIndex: number | null
  bgmInputIndex: number | null
  voiceVolume: number
  bgmVolume: number
  originalVolume: number
  hasAssFile: boolean
  voiceSpeed?: number
  holdEndSec?: number
}): string {
  const {
    planned,
    audioInputs,
    style,
    totalSec,
    voiceInputIndex,
    bgmInputIndex,
    voiceVolume,
    bgmVolume,
    originalVolume,
    hasAssFile
  } = params
  const voiceSpeed = params.voiceSpeed ?? VOICE_SPEED
  const holdEndSec = Math.max(2, params.holdEndSec ?? 2)

  const chains: string[] = []
  const totalStr = totalSec.toFixed(4)
  const scaleVal = clamp(style.scale ?? 1, 0.2, 4)
  const scaleStr = scaleVal.toFixed(4)
  const colorFilter = buildColorFilterChain(style.filter, style.filterStrength)

  // Per-piece video framing + foreground colour filter + normalize to 1080x1920 30fps yuv420p
  const videoPiecePads: string[] = []
  const origAudioPiecePads: string[] = []

  // Top / bottom masks, made like the preview: a blurred copy of the whole clip, zoomed 1.1x,
  // laid over the strip. Blurring the finished frame instead left black bars black.
  const maskTopFrac = clamp(style.maskTop ?? 0, 0, 0.45)
  const maskBottomFrac = clamp(style.maskBottom ?? 0, 0, 0.45)
  const topH = maskTopFrac > 0 ? clampEven(Math.round(maskTopFrac * OUTPUT_HEIGHT), 0, Math.floor(OUTPUT_HEIGHT * 0.45)) : 0
  const botH = maskBottomFrac > 0 ? clampEven(Math.round(maskBottomFrac * OUTPUT_HEIGHT), 0, Math.floor(OUTPUT_HEIGHT * 0.45)) : 0
  const masks = [topH >= 2 ? { h: topH, y: 0, tag: 't' } : null, botH >= 2 ? { h: botH, y: OUTPUT_HEIGHT - botH, tag: 'b' } : null].filter(
    (m): m is { h: number; y: number; tag: string } => m !== null
  )
  // Worked at 270x480 (a quarter of the output, half the preview) so the blur stays fast
  const maskRadius = Math.round(clamp((style.maskBlur ?? 20) * 0.5, 1, 60))

  for (let i = 0; i < planned.length; i++) {
    const seg = planned[i]
    const durStr = Math.max(0.01, seg.sourceEndSec - seg.sourceStartSec).toFixed(4)

    let vInPad = `[${i}:v:0]`
    const vFinalPad = `[vp_${i}]`
    videoPiecePads.push(vFinalPad)
    let vOutPad = vFinalPad

    if (masks.length) {
      chains.push(`${vInPad}split=2[vsrc_${i}][vmsk_in_${i}]`)
      chains.push(
        `[vmsk_in_${i}]trim=duration=${durStr},setpts=PTS-STARTPTS,scale=297:528,crop=270:480,boxblur=luma_radius=${maskRadius}:luma_power=2:chroma_radius=${Math.min(maskRadius, 60)}:chroma_power=2,scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:flags=bilinear,fps=${OUTPUT_FPS},setsar=1,format=yuv420p,split=${masks.length}${masks.map((m) => `[vmsk_${m.tag}_src_${i}]`).join('')}`
      )
      vInPad = `[vsrc_${i}]`
      vOutPad = `[vpm_${i}]`
    }

    if (style.blur) {
      const blurAmountPreview = Math.max(1, style.blurAmount ?? 24)
      // 270x480 is 1/2 of 540x960 preview (and 1/4 of 1080x1920), chroma plane is 135x240 -> max boxblur radius 60
      const bgRadius = Math.round(clamp(blurAmountPreview * 0.5, 1, 60))
      chains.push(
        `${vInPad}trim=duration=${durStr},setpts=PTS-STARTPTS,split=2[vbg_in_${i}][vfg_in_${i}]`
      )
      chains.push(
        `[vbg_in_${i}]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=luma_radius=${bgRadius}:luma_power=2:chroma_radius=${bgRadius}:chroma_power=2,colorchannelmixer=rr=0.7:gg=0.7:bb=0.7,scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:flags=bilinear,format=yuv420p,setsar=1[vbg_${i}]`
      )
      const fgParts = [
        `scale=w='max(2,trunc(iw*min(${OUTPUT_WIDTH}/iw,${OUTPUT_HEIGHT}/ih)/2)*2)':h='max(2,trunc(ih*min(${OUTPUT_WIDTH}/iw,${OUTPUT_HEIGHT}/ih)*${scaleStr}/2)*2)'`,
        `crop=w=iw:h='min(ih,${OUTPUT_HEIGHT})':x=0:y='(ih-min(ih,${OUTPUT_HEIGHT}))/2'`
      ]
      if (colorFilter) {
        fgParts.push(colorFilter)
      }
      fgParts.push('format=yuv420p', 'setsar=1')
      chains.push(`[vfg_in_${i}]${fgParts.join(',')}[vfg_${i}]`)
      chains.push(
        `[vbg_${i}][vfg_${i}]overlay=(W-w)/2:(H-h)/2:shortest=1,fps=${OUTPUT_FPS},setsar=1,format=yuv420p${vOutPad}`
      )
    } else {
      const parts = [
        `trim=duration=${durStr}`,
        'setpts=PTS-STARTPTS',
        `scale=w='max(2,trunc(iw*max(${OUTPUT_WIDTH}/iw,${OUTPUT_HEIGHT}/ih)/2)*2)':h='max(2,trunc(ih*max(${OUTPUT_WIDTH}/iw,${OUTPUT_HEIGHT}/ih)*${scaleStr}/2)*2)'`,
        `pad=w='max(iw,${OUTPUT_WIDTH})':h='max(ih,${OUTPUT_HEIGHT})':x='(ow-iw)/2':y='(oh-ih)/2':color=black`,
        `crop=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:(iw-${OUTPUT_WIDTH})/2:(ih-${OUTPUT_HEIGHT})/2`
      ]
      if (colorFilter) {
        parts.push(colorFilter)
      }
      parts.push(`fps=${OUTPUT_FPS}`, 'setsar=1', 'format=yuv420p')
      chains.push(`${vInPad}${parts.join(',')}${vOutPad}`)
    }

    if (masks.length) {
      let pad = vOutPad
      masks.forEach((m, k) => {
        const next = k === masks.length - 1 ? vFinalPad : `[vpm_${i}_${k}]`
        chains.push(`[vmsk_${m.tag}_src_${i}]crop=${OUTPUT_WIDTH}:${m.h}:0:${m.y}[vmsk_${m.tag}_${i}]`)
        chains.push(`${pad}[vmsk_${m.tag}_${i}]overlay=0:${m.y}:shortest=1,setsar=1,format=yuv420p${next}`)
        pad = next
      })
    }

    // Per-piece original audio (if enabled)
    if (originalVolume > 0) {
      // Counted in samples: a source's sound can end before its picture, leaving no timestamps to go by
      const durSamples = Math.round(Number(durStr) * 48000)
      const aOutPad = `[ap_${i}]`
      origAudioPiecePads.push(aOutPad)
      if (audioInputs[i] !== null) {
        chains.push(
          `[${audioInputs[i]}:a:0]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,asetpts=N/SR/TB,apad=whole_len=${durSamples},atrim=end_sample=${durSamples},asetpts=N/SR/TB${aOutPad}`
        )
      } else {
        chains.push(
          `anullsrc=r=48000:cl=stereo,atrim=duration=${durStr},asetpts=PTS-STARTPTS${aOutPad}`
        )
      }
    }
  }

  // Concat video pieces
  let currentVideoPad = videoPiecePads[0]
  if (videoPiecePads.length > 1) {
    chains.push(`${videoPiecePads.join('')}concat=n=${videoPiecePads.length}:v=1:a=0[vconcat]`)
    currentVideoPad = '[vconcat]'
  }

  // Rounding each piece to whole frames can leave the picture a little shorter than the sound
  chains.push(`${currentVideoPad}tpad=stop_mode=clone:stop_duration=${holdEndSec.toFixed(3)}[vpadded]`)
  currentVideoPad = '[vpadded]'

  // Mirror (hflip)
  if (style.mirror) {
    chains.push(`${currentVideoPad}hflip[vmirrored]`)
    currentVideoPad = '[vmirrored]'
  }

  // Burned-in caption removal blur box
  const rem = style.removal
  if (rem && rem.on && rem.w > 0 && rem.h > 0) {
    const rx = clampEven(Math.round(clamp(rem.x, 0, 1) * OUTPUT_WIDTH), 0, OUTPUT_WIDTH - 2)
    const ry = clampEven(Math.round(clamp(rem.y, 0, 1) * OUTPUT_HEIGHT), 0, OUTPUT_HEIGHT - 2)
    const rw = clampEven(Math.round(clamp(rem.w, 0, 1) * OUTPUT_WIDTH), 0, OUTPUT_WIDTH - rx)
    const rh = clampEven(Math.round(clamp(rem.h, 0, 1) * OUTPUT_HEIGHT), 0, OUTPUT_HEIGHT - ry)

    if (rw >= 2 && rh >= 2) {
      const rawRemSigma = clamp((rem.amount ?? 16) * 2, 0.5, 120)
      const remSigma = Math.min(rawRemSigma, Math.max(1, Math.min(rw, rh) / 2)).toFixed(2)
      chains.push(`${currentVideoPad}split=2[vrem_base][vrem_src]`)
      chains.push(`[vrem_src]crop=${rw}:${rh}:${rx}:${ry},gblur=sigma=${remSigma}:steps=2[vrem_blur]`)
      chains.push(`[vrem_base][vrem_blur]overlay=${rx}:${ry}[v_after_rem]`)
      currentVideoPad = '[v_after_rem]'
    }
  }

  // Captions / static overlay LAST so text is never mirrored or blurred
  if (hasAssFile) {
    chains.push(`${currentVideoPad}ass=captions.ass:fontsdir=fonts,format=yuv420p[vout]`)
  } else {
    chains.push(`${currentVideoPad}format=yuv420p[vout]`)
  }

  // Audio graph (48kHz stereo)
  const mixInputs: string[] = []

  if (originalVolume > 0 && origAudioPiecePads.length > 0) {
    let origRawPad = origAudioPiecePads[0]
    if (origAudioPiecePads.length > 1) {
      chains.push(`${origAudioPiecePads.join('')}concat=n=${origAudioPiecePads.length}:v=0:a=1[a_orig_cat]`)
      origRawPad = '[a_orig_cat]'
    }
    chains.push(
      `${origRawPad}volume=${originalVolume.toFixed(4)},apad=whole_dur=${totalStr},atrim=0:${totalStr},asetpts=PTS-STARTPTS[a_orig]`
    )
    mixInputs.push('[a_orig]')
  }

  if (voiceInputIndex !== null && voiceVolume > 0) {
    chains.push(
      `[${voiceInputIndex}:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,atempo=${voiceSpeed.toFixed(4)},volume=${voiceVolume.toFixed(4)},apad=whole_dur=${totalStr},atrim=0:${totalStr},asetpts=PTS-STARTPTS[a_voice]`
    )
    mixInputs.push('[a_voice]')
  }

  if (bgmInputIndex !== null && bgmVolume > 0) {
    const fadeStart = Math.max(0, totalSec - 1).toFixed(4)
    chains.push(
      `[${bgmInputIndex}:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${totalStr},asetpts=PTS-STARTPTS,afade=t=out:st=${fadeStart}:d=1,volume=${bgmVolume.toFixed(4)}[a_bgm]`
    )
    mixInputs.push('[a_bgm]')
  }

  if (mixInputs.length === 0) {
    chains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${totalStr},asetpts=PTS-STARTPTS[aout]`)
  } else if (mixInputs.length === 1) {
    chains.push(
      `${mixInputs[0]}alimiter=limit=0.95:attack=5:release=50,atrim=0:${totalStr},asetpts=PTS-STARTPTS[aout]`
    )
  } else {
    chains.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95:attack=5:release=50,atrim=0:${totalStr},asetpts=PTS-STARTPTS[aout]`
    )
  }

  return chains.join(';\n')
}

export async function renderVideo(p: RenderParams): Promise<RenderResult> {
  checkAborted(p.signal)

  if (!Array.isArray(p.segments) || p.segments.length === 0) {
    throw new Error('Cannot render video: no segments provided.')
  }

  const absWorkDir = path.resolve(p.workDir)
  const absOutputPath = path.resolve(p.outputPath)
  const absPartPath = `${absOutputPath}.part.mp4`
  const absFontsDir = p.fontsDir ? path.resolve(p.fontsDir) : ''

  // Validate existence of all source clips, voice, and BGM files
  const uniqueClipPaths: string[] = []
  const seenClips = new Set<string>()
  for (const seg of p.segments) {
    const absClip = path.resolve(seg.clipFilePath)
    if (!fs.existsSync(absClip)) {
      throw new Error(`Missing source clip file: ${seg.clipFilePath}`)
    }
    if (!seenClips.has(absClip)) {
      seenClips.add(absClip)
      uniqueClipPaths.push(absClip)
    }
  }

  const absVoicePath = p.voicePath ? path.resolve(p.voicePath) : undefined
  if (absVoicePath && !fs.existsSync(absVoicePath)) {
    throw new Error(`Missing voice file: ${p.voicePath}`)
  }

  const absBgmPath = p.bgmPath ? path.resolve(p.bgmPath) : undefined
  if (absBgmPath && !fs.existsSync(absBgmPath)) {
    throw new Error(`Missing background music file: ${p.bgmPath}`)
  }

  fs.mkdirSync(absWorkDir, { recursive: true })
  fs.mkdirSync(path.dirname(absOutputPath), { recursive: true })

  p.onProgress?.(2, 'Probing media files...')

  // Probe voice duration if provided
  let rawVoiceDurationSec = 0
  let totalSec = 0

  if (absVoicePath) {
    const voiceInfo = await probeMedia(p.ffprobeBin, absVoicePath, p.signal)
    if (voiceInfo.durationSec <= 0) {
      throw new Error(`Could not determine duration of voice file: ${p.voicePath}`)
    }
    rawVoiceDurationSec = voiceInfo.durationSec
    totalSec = rawVoiceDurationSec / VOICE_SPEED
  } else {
    totalSec = p.segments.reduce((sum, seg) => {
      const segDur = seg.sourceEndSec > seg.sourceStartSec ? seg.sourceEndSec - seg.sourceStartSec : seg.durationSec
      return sum + Math.max(0, Number.isFinite(segDur) ? segDur : 0)
    }, 0)
  }

  if (!Number.isFinite(totalSec) || totalSec < MIN_DURATION_SEC || totalSec > MAX_DURATION_SEC) {
    throw new Error(
      `Total video length (${totalSec.toFixed(2)}s) must be between ${MIN_DURATION_SEC}s and ${MAX_DURATION_SEC}s.`
    )
  }

  // A voice longer than the footage must never replay the video from the start: speak up to 8%
  // faster, and hold the last frame for whatever is left
  const footageSec = p.segments.reduce((sum, s) => sum + Math.max(0, s.sourceEndSec - s.sourceStartSec), 0)
  let voiceSpeed = VOICE_SPEED
  if (absVoicePath && footageSec > 1 && totalSec > footageSec + 0.25) {
    voiceSpeed = Math.min(VOICE_SPEED * 1.08, rawVoiceDurationSec / footageSec)
    totalSec = rawVoiceDurationSec / voiceSpeed
  }
  const planned = planSegments(p.segments, absVoicePath && footageSec > 1 ? Math.min(totalSec, footageSec) : totalSec)
  const plannedSec = planned.reduce((sum, s) => sum + (s.sourceEndSec - s.sourceStartSec), 0)
  const holdEndSec = totalSec - plannedSec + 2
  if (planned.length === 0) {
    throw new Error('Cannot render video: no valid segments remained after planning.')
  }

  // Probe each unique clip used by planned segments for audio stream presence
  const usedClipOrder: string[] = []
  const usedClipSet = new Set<string>()
  for (const seg of planned) {
    const absClip = path.resolve(seg.clipFilePath)
    if (!usedClipSet.has(absClip)) {
      usedClipSet.add(absClip)
      usedClipOrder.push(absClip)
    }
  }

  const clipInputMap = new Map<string, { hasAudio: boolean }>()
  for (let i = 0; i < usedClipOrder.length; i++) {
    checkAborted(p.signal)
    const clipPath = usedClipOrder[i]
    const probe = await probeMedia(p.ffprobeBin, clipPath, p.signal)
    clipInputMap.set(clipPath, { hasAudio: probe.hasAudio })
  }

  const voiceVolume = clamp(p.voiceVolume ?? 1, 0, 5)
  const bgmVolume = clamp(p.bgmVolume ?? 0.3, 0, 5)
  const originalVolume = clamp(p.originalVolume ?? 0.2, 0, 5)

  // Prepare captions & ASS file
  p.onProgress?.(8, 'Preparing captions and fonts...')
  let captionWords: CaptionWord[] = []
  const wantCaptions = p.style.enabled !== false
  const hasOverlay = Boolean(p.style.overlay?.text && p.style.overlay.text.trim().length > 0)

  if (wantCaptions) {
    if (Array.isArray(p.captionWords) && p.captionWords.length > 0) {
      captionWords = p.captionWords
        .filter((w) => w && typeof w.word === 'string' && w.word.trim().length > 0 && w.endSec > w.startSec)
        .map((w) => ({
          word: w.word.trim(),
          startSec: Math.max(0, w.startSec),
          endSec: Math.max(w.startSec + 0.01, w.endSec)
        }))
    } else if (p.scriptText && p.scriptText.trim().length > 0) {
      let spans: Array<{ start: number; end: number }>
      if (absVoicePath) {
        p.onProgress?.(10, 'Detecting speech timing...')
        spans = await detectVoiceSpeechSpans(p.ffmpegBin, absVoicePath, rawVoiceDurationSec, p.signal, voiceSpeed)
      } else {
        spans = [{ start: 0, end: totalSec }]
      }
      captionWords = alignWords(p.scriptText, spans)
    }
  }

  const hasAssFile = (wantCaptions && captionWords.length > 0) || hasOverlay
  if (hasAssFile) {
    copyFontsToWorkDir(absFontsDir, absWorkDir)
    const assContent = buildAss(wantCaptions ? captionWords : [], p.style, totalSec)
    fs.writeFileSync(path.join(absWorkDir, 'captions.ass'), assContent, 'utf8')
  }

  // Build input arguments
  const inputArgs: string[] = []
  for (const seg of planned) {
    inputArgs.push('-threads', '2', '-ss', seg.sourceStartSec.toFixed(4), '-t', (seg.sourceEndSec - seg.sourceStartSec + 0.1).toFixed(4), '-i', path.resolve(seg.clipFilePath))
  }

  let nextInputIdx = planned.length

  // Sound gets its own inputs: sharing one with the picture makes the two wait on each other forever
  const audioInputs: Array<number | null> = planned.map((seg) => {
    if (originalVolume <= 0 || !clipInputMap.get(path.resolve(seg.clipFilePath))?.hasAudio) return null
    inputArgs.push('-vn', '-ss', seg.sourceStartSec.toFixed(4), '-t', (seg.sourceEndSec - seg.sourceStartSec + 0.1).toFixed(4), '-i', path.resolve(seg.clipFilePath))
    return nextInputIdx++
  })
  let voiceInputIndex: number | null = null
  if (absVoicePath && voiceVolume > 0) {
    voiceInputIndex = nextInputIdx++
    inputArgs.push('-i', absVoicePath)
  }

  let bgmInputIndex: number | null = null
  if (absBgmPath && bgmVolume > 0) {
    bgmInputIndex = nextInputIdx++
    inputArgs.push('-stream_loop', '-1', '-i', absBgmPath)
  }

  // Build and write filter graph
  const graphText = buildFilterGraph({
    planned,
    audioInputs,
    style: p.style,
    totalSec,
    voiceInputIndex,
    bgmInputIndex,
    voiceVolume,
    bgmVolume,
    originalVolume,
    hasAssFile,
    voiceSpeed,
    holdEndSec
  })
  fs.writeFileSync(path.join(absWorkDir, 'graph.txt'), graphText, 'utf8')

  let lastStderr = ''

  for (let encIdx = 0; encIdx < ENCODER_CANDIDATES.length; encIdx++) {
    checkAborted(p.signal)
    const candidate = ENCODER_CANDIDATES[encIdx]
    safeUnlink(absPartPath)

    p.onProgress?.(15, `Encoding with ${candidate.name}...`)

    const ffmpegArgs: string[] = [
      '-hide_banner',
      '-y',
      ...inputArgs,
      '-/filter_complex',
      'graph.txt',
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      ...candidate.args,
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(OUTPUT_FPS),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      '-t',
      totalSec.toFixed(4),
      '-progress',
      'pipe:1',
      '-nostats',
      absPartPath
    ]

    let lastReportedPct = 15

    try {
      await runSimpleProcess(p.ffmpegBin, ffmpegArgs, {
        cwd: absWorkDir,
        signal: p.signal,
        onStdoutLine: (line) => {
          const trimmed = line.trim()
          if (trimmed.startsWith('out_time_us=')) {
            const us = Number(trimmed.slice('out_time_us='.length))
            if (Number.isFinite(us) && us >= 0) {
              const sec = us / 1_000_000
              const pct = Math.min(98, 15 + Math.round((sec / totalSec) * 83))
              if (pct > lastReportedPct) {
                lastReportedPct = pct
                p.onProgress?.(pct, `Rendering (${candidate.name}) ${Math.min(100, Math.round((sec / totalSec) * 100))}%`)
              }
            }
          } else if (trimmed === 'progress=end') {
            if (lastReportedPct < 99) {
              lastReportedPct = 99
              p.onProgress?.(99, 'Finalizing MP4...')
            }
          }
        }
      })

      checkAborted(p.signal)

      if (!fs.existsSync(absPartPath)) {
        throw new Error(`FFmpeg (${candidate.name}) finished without producing output file.`)
      }

      safeRename(absPartPath, absOutputPath)
      p.onProgress?.(100, 'Render complete')

      return {
        outputPath: absOutputPath,
        durationSec: round4(totalSec),
        encoder: candidate.name
      }
    } catch (err: unknown) {
      safeUnlink(absPartPath)
      if (p.signal?.aborted || (err instanceof Error && err.message === 'Render cancelled')) {
        throw new Error('Render cancelled')
      }
      lastStderr = err instanceof Error ? err.message : String(err)
      if (encIdx === ENCODER_CANDIDATES.length - 1) {
        throw new Error(lastStderr.slice(-600))
      }
    }
  }

  throw new Error(lastStderr.slice(-600) || 'All video encoders failed.')
}
