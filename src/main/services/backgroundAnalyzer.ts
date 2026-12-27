import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import {
  AnalysisManifest,
  BackgroundAnalysisProgress,
  DownloadedClip,
  KeptSegment,
  VisualBeat
} from '../../shared/types'
import { settingsManager } from './settings'
import { callJsonLlm } from './llmClient'

interface MotionSample {
  timeSec: number // Absolute timestamp in source clip
  diffY: number // Visual frame-to-frame luminance delta (0 = identical static frame, >4 = clear hand/tool motion)
}

interface ActiveWindow {
  clip: DownloadedClip
  startSec: number
  endSec: number
  avgMotion: number
}

interface CandidateBeat {
  clip: DownloadedClip
  startSec: number
  endSec: number
  durationSec: number
  motionScore: number
  isLockedHook: boolean
  isLockedPayoff: boolean
  chronologicalIndex: number
}

function runProcess(
  bin: string,
  args: string[]
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d.toString()))
    child.stderr.on('data', (d) => (stderr += d.toString()))
    child.on('error', reject)
    child.on('close', (code) => resolve({ stdout, stderr, code: code ?? 0 }))
  })
}

/**
 * PASS 1: Frame-by-frame visual activity scanner (2 FPS = every 0.5s).
 * Computes exact inter-frame pixel difference using FFmpeg tblend + signalstats.
 * Completely independent of audio volume, so quiet POV crafting/ASMR is preserved
 * while empty-desk / walked-away / pre-action static pauses drop near 0.
 */
async function scanVisualMotionTimeline(
  ffmpegBin: string,
  clip: DownloadedClip
): Promise<MotionSample[]> {
  const start = Math.max(0, clip.hookStartSec)
  const end = Math.min(clip.durationSec, clip.hookEndSec > start + 0.5 ? clip.hookEndSec : clip.durationSec)

  const { stderr } = await runProcess(ffmpegBin, [
    '-hide_banner',
    '-ss',
    start.toFixed(3),
    '-to',
    end.toFixed(3),
    '-i',
    clip.filePath,
    '-vf',
    'fps=2,scale=160:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=mode=print:file=-',
    '-f',
    'null',
    '-'
  ])

  return parseSignalStats(stderr, start)
}

async function scanVisualMotionWithTempFile(
  ffmpegBin: string,
  clip: DownloadedClip,
  tempDir: string
): Promise<MotionSample[]> {
  fs.mkdirSync(tempDir, { recursive: true })
  const metaFile = path.join(tempDir, `motion_${clip.id.replace(/[^a-zA-Z0-9_-]/g, '')}.txt`)
  const start = Math.max(0, clip.hookStartSec)
  const end = Math.min(clip.durationSec, clip.hookEndSec > start + 0.5 ? clip.hookEndSec : clip.durationSec)

  // Escape Windows backslashes/colons for FFmpeg metadata filter path
  const escapedMeta = metaFile.replace(/\\/g, '/').replace(/:/g, '\\:')

  await runProcess(ffmpegBin, [
    '-hide_banner',
    '-y',
    '-ss',
    start.toFixed(3),
    '-to',
    end.toFixed(3),
    '-i',
    clip.filePath,
    '-vf',
    `fps=2,scale=160:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=mode=print:file='${escapedMeta}'`,
    '-f',
    'null',
    '-'
  ])

  if (!fs.existsSync(metaFile)) {
    return await scanVisualMotionTimeline(ffmpegBin, clip)
  }

  const content = fs.readFileSync(metaFile, 'utf8')
  try {
    fs.unlinkSync(metaFile)
  } catch {
    // ignore cleanup errors
  }
  return parseSignalStats(content, start)
}

function parseSignalStats(raw: string, baseStartSec: number): MotionSample[] {
  const samples: MotionSample[] = []
  const lines = raw.split(/\r?\n/)
  let currentPtsTime: number | null = null

  for (const line of lines) {
    const ptsMatch = line.match(/pts_time:([0-9.]+)/)
    if (ptsMatch) {
      currentPtsTime = parseFloat(ptsMatch[1])
      continue
    }
    const yavgMatch = line.match(/lavfi\.signalstats\.YAVG=([0-9.]+)/)
    if (yavgMatch && currentPtsTime !== null) {
      samples.push({
        timeSec: Number((baseStartSec + currentPtsTime).toFixed(2)),
        diffY: parseFloat(yavgMatch[1])
      })
      currentPtsTime = null
    }
  }
  return samples
}

/**
 * Classifies TRUE visual dead air (empty workbench, walked away for 20s, pre-action wait)
 * using an adaptive motion floor per clip so dimly lit or macro shots aren't wrongly wiped.
 */
function splitIntoActiveAndDeadAir(
  clip: DownloadedClip,
  samples: MotionSample[]
): {
  activeWindows: ActiveWindow[]
  deadAirIntervals: Array<{
    clipId: string
    startSec: number
    endSec: number
    reason: 'visual_no_activity' | 'pre_action_delay' | 'trimmed_by_user'
  }>
} {
  const start = Math.max(0, clip.hookStartSec)
  const end = Math.min(clip.durationSec, clip.hookEndSec > start + 0.5 ? clip.hookEndSec : clip.durationSec)
  const deadAirIntervals: Array<{
    clipId: string
    startSec: number
    endSec: number
    reason: 'visual_no_activity' | 'pre_action_delay' | 'trimmed_by_user'
  }> = []

  if (start > 0.25) {
    deadAirIntervals.push({
      clipId: clip.id,
      startSec: 0,
      endSec: Number(start.toFixed(2)),
      reason: 'trimmed_by_user'
    })
  }
  if (clip.durationSec - end > 0.25) {
    deadAirIntervals.push({
      clipId: clip.id,
      startSec: Number(end.toFixed(2)),
      endSec: Number(clip.durationSec.toFixed(2)),
      reason: 'trimmed_by_user'
    })
  }

  // Fallback if FFmpeg metadata parsing returned too few samples: keep whole user window
  if (samples.length < 4) {
    return {
      activeWindows: [{ clip, startSec: start, endSec: end, avgMotion: 5.0 }],
      deadAirIntervals
    }
  }

  // Adaptive dead-air threshold:
  // Compute 60th-percentile active motion. Dead air is < 18% of normal activity AND < 2.2 luminance diff.
  const sortedDiffs = [...samples].map((s) => s.diffY).sort((a, b) => a - b)
  const p60 = sortedDiffs[Math.floor(sortedDiffs.length * 0.6)] || 5.0
  const deadThreshold = Math.min(2.2, Math.max(0.65, p60 * 0.22))

  // Smooth with 3-sample moving average (1.5s window) to ignore single-frame camera micro-jitter
  const smoothed = samples.map((s, i) => {
    const prev = samples[Math.max(0, i - 1)].diffY
    const next = samples[Math.min(samples.length - 1, i + 1)].diffY
    return {
      timeSec: s.timeSec,
      score: (prev + s.diffY + next) / 3
    }
  })

  // Only mark a span as TRUE dead air if sustained inactivity lasts >= 2.0 seconds (4 samples at 2 FPS)
  const MIN_DEAD_SAMPLES = 4
  const isDeadFlag = new Array(smoothed.length).fill(false)

  let runStart = -1
  for (let i = 0; i <= smoothed.length; i++) {
    const low = i < smoothed.length && smoothed[i].score < deadThreshold
    if (low && runStart === -1) {
      runStart = i
    } else if (!low && runStart !== -1) {
      const runLen = i - runStart
      if (runLen >= MIN_DEAD_SAMPLES) {
        // Leave 0.5s (1 sample) breathing pad on edges unless it's at the very start (pre-action delay)
        const trimFrom = runStart === 0 ? 0 : runStart + 1
        const trimTo = i === smoothed.length ? i : i - 1
        for (let k = trimFrom; k < trimTo; k++) isDeadFlag[k] = true
      }
      runStart = -1
    }
  }

  // Safety guard: NEVER delete >65% of a single clip as pure dead air unless truly frozen
  const deadCount = isDeadFlag.filter(Boolean).length
  if (deadCount > smoothed.length * 0.65) {
    isDeadFlag.fill(false)
    let rStart = -1
    for (let i = 0; i <= smoothed.length; i++) {
      const staticFrame = i < smoothed.length && smoothed[i].score < 0.75
      if (staticFrame && rStart === -1) rStart = i
      else if (!staticFrame && rStart !== -1) {
        if (i - rStart >= 6) {
          for (let k = rStart; k < i; k++) isDeadFlag[k] = true
        }
        rStart = -1
      }
    }
  }

  const activeWindows: ActiveWindow[] = []
  let segStart = start
  let currentlyDead = isDeadFlag[0]
  let motionSum = 0
  let motionCount = 0

  for (let i = 0; i < smoothed.length; i++) {
    const t = smoothed[i].timeSec
    if (isDeadFlag[i] !== currentlyDead) {
      if (currentlyDead) {
        if (t - segStart >= 1.5) {
          deadAirIntervals.push({
            clipId: clip.id,
            startSec: Number(segStart.toFixed(2)),
            endSec: Number(t.toFixed(2)),
            reason: segStart <= start + 0.5 ? 'pre_action_delay' : 'visual_no_activity'
          })
        }
      } else {
        if (t - segStart >= 0.6) {
          activeWindows.push({
            clip,
            startSec: Number(segStart.toFixed(2)),
            endSec: Number(t.toFixed(2)),
            avgMotion: motionCount > 0 ? Number((motionSum / motionCount).toFixed(2)) : 3.0
          })
        }
      }
      segStart = t
      currentlyDead = isDeadFlag[i]
      motionSum = 0
      motionCount = 0
    }
    motionSum += smoothed[i].score
    motionCount++;
  }

  // Flush final segment
  if (currentlyDead) {
    if (end - segStart >= 1.5) {
      deadAirIntervals.push({
        clipId: clip.id,
        startSec: Number(segStart.toFixed(2)),
        endSec: Number(end.toFixed(2)),
        reason: 'visual_no_activity'
      })
    }
  } else if (end - segStart >= 0.6) {
    activeWindows.push({
      clip,
      startSec: Number(segStart.toFixed(2)),
      endSec: Number(end.toFixed(2)),
      avgMotion: motionCount > 0 ? Number((motionSum / motionCount).toFixed(2)) : 3.0
    })
  }

  if (activeWindows.length === 0) {
    activeWindows.push({ clip, startSec: start, endSec: end, avgMotion: 2.0 })
  }

  return { activeWindows, deadAirIntervals }
}

/**
 * PASS 2: Cortia-Style Scene-Aware Beat Slicing & Target-Duration Compactor across ALL Clips.
 * Guarantees BOTH/ALL videos are included proportionally, locks Opening Hook + Final Payoff,
 * and trims lowest-activity stretches to hit the user's exact target duration (e.g., 60s).
 */
function compactToTargetDuration(params: {
  orderedClips: DownloadedClip[]
  activeByClip: Map<string, ActiveWindow[]>
  samplesByClip: Map<string, MotionSample[]>
  targetDurationSec: number // 0 = Auto (keep all active)
}): {
  keptSegments: KeptSegment[]
  compactedIntervals: Array<{
    clipId: string
    startSec: number
    endSec: number
    reason: 'pacing_compaction'
  }>
  totalActiveBeforeCompaction: number
} {
  const { orderedClips, activeByClip, samplesByClip, targetDurationSec } = params

  const allWindows: ActiveWindow[] = []
  for (const clip of orderedClips) {
    allWindows.push(...(activeByClip.get(clip.id) || []))
  }

  const totalActiveBeforeCompaction = allWindows.reduce(
    (sum, w) => sum + (w.endSec - w.startSec),
    0
  )

  const scoreSlice = (clipId: string, s: number, e: number, fallback: number): number => {
    const arr = (samplesByClip.get(clipId) || []).filter((x) => x.timeSec >= s && x.timeSec <= e)
    if (arr.length === 0) return fallback
    return Number((arr.reduce((a, b) => a + b.diffY, 0) / arr.length).toFixed(2))
  }

  // If Auto (0) or active footage is already <= targetDuration + 2s, keep all active windows intact!
  if (targetDurationSec <= 0 || totalActiveBeforeCompaction <= targetDurationSec + 2.0) {
    let vCursor = 0
    const keptSegments: KeptSegment[] = allWindows.map((w) => {
      const dur = Number((w.endSec - w.startSec).toFixed(3))
      const seg: KeptSegment = {
        clipId: w.clip.id,
        clipTitle: w.clip.title,
        clipFilePath: w.clip.filePath,
        sourceStartSec: w.startSec,
        sourceEndSec: w.endSec,
        virtualStartSec: Number(vCursor.toFixed(3)),
        virtualEndSec: Number((vCursor + dur).toFixed(3)),
        durationSec: dur,
        motionScore: w.avgMotion
      }
      vCursor += dur
      return seg
    })
    return { keptSegments, compactedIntervals: [], totalActiveBeforeCompaction }
  }

  // Slice every clip's active windows into 3.2-second fast-paced Cortia micro-beats
  const BEAT_LEN = 3.2
  const beatsByClip = new Map<string, CandidateBeat[]>()
  let globalIdx = 0

  for (let cIdx = 0; cIdx < orderedClips.length; cIdx++) {
    const clip = orderedClips[cIdx]
    const windows = activeByClip.get(clip.id) || []
    const clipBeats: CandidateBeat[] = []

    for (const w of windows) {
      let cur = w.startSec
      while (cur < w.endSec - 0.5) {
        const next = Math.min(w.endSec, cur + BEAT_LEN)
        const dur = Number((next - cur).toFixed(2))
        if (dur >= 0.8) {
          clipBeats.push({
            clip,
            startSec: Number(cur.toFixed(2)),
            endSec: Number(next.toFixed(2)),
            durationSec: dur,
            motionScore: scoreSlice(clip.id, cur, next, w.avgMotion),
            isLockedHook: false,
            isLockedPayoff: false,
            chronologicalIndex: globalIdx++
          })
        }
        cur = next
      }
    }

    // Lock the Opening Hook on Clip 0 (first beat ~3.2s)
    if (cIdx === 0 && clipBeats.length > 0) {
      clipBeats[0].isLockedHook = true
    }
    // Lock the Final Reveal/Payoff on the Last Clip (last beat ~3.2s)
    if (cIdx === orderedClips.length - 1 && clipBeats.length > 0) {
      clipBeats[clipBeats.length - 1].isLockedPayoff = true
    }

    beatsByClip.set(clip.id, clipBeats)
  }

  const selectedBeats: CandidateBeat[] = []
  const compactedIntervals: Array<{
    clipId: string
    startSec: number
    endSec: number
    reason: 'pacing_compaction'
  }> = []

  const minSharePerClip = Math.min(targetDurationSec / orderedClips.length, Math.max(8, targetDurationSec * 0.25))

  for (const clip of orderedClips) {
    const clipBeats = beatsByClip.get(clip.id) || []
    const clipActiveDur = clipBeats.reduce((s, b) => s + b.durationSec, 0)
    const proportionalBudget = (clipActiveDur / totalActiveBeforeCompaction) * targetDurationSec
    const clipBudget = Math.min(clipActiveDur, Math.max(minSharePerClip, proportionalBudget))

    const chosenSet = new Set<number>()
    let usedSec = 0

    for (const b of clipBeats) {
      if (b.isLockedHook || b.isLockedPayoff) {
        chosenSet.add(b.chronologicalIndex)
        usedSec += b.durationSec
      }
    }

    const remaining = clipBeats.filter((b) => !chosenSet.has(b.chronologicalIndex))
    const bucketCount = Math.max(1, Math.min(6, Math.ceil((clipBudget - usedSec) / BEAT_LEN)))
    const bucketSize = Math.ceil(remaining.length / bucketCount)

    const bucketPool: CandidateBeat[] = []
    for (let bi = 0; bi < bucketCount; bi++) {
      const slice = remaining.slice(bi * bucketSize, (bi + 1) * bucketSize)
      if (slice.length === 0) continue
      slice.sort((a, b) => b.motionScore - a.motionScore)
      const best = slice[0]
      if (usedSec + best.durationSec <= clipBudget + 1.2) {
        chosenSet.add(best.chronologicalIndex)
        usedSec += best.durationSec
      }
      bucketPool.push(...slice.slice(1))
    }

    bucketPool.sort((a, b) => b.motionScore - a.motionScore)
    for (const b of bucketPool) {
      if (usedSec + b.durationSec <= clipBudget + 0.8) {
        chosenSet.add(b.chronologicalIndex)
        usedSec += b.durationSec
      }
    }

    for (const b of clipBeats) {
      if (chosenSet.has(b.chronologicalIndex)) {
        selectedBeats.push(b)
      } else {
        compactedIntervals.push({
          clipId: clip.id,
          startSec: b.startSec,
          endSec: b.endSec,
          reason: 'pacing_compaction'
        })
      }
    }
  }

  selectedBeats.sort((a, b) => a.chronologicalIndex - b.chronologicalIndex)
  const merged: CandidateBeat[] = []
  for (const beat of selectedBeats) {
    const prev = merged[merged.length - 1]
    if (prev && prev.clip.id === beat.clip.id && Math.abs(prev.endSec - beat.startSec) < 0.08) {
      const combinedDur = Number((beat.endSec - prev.startSec).toFixed(2))
      prev.endSec = beat.endSec
      prev.motionScore = Number(((prev.motionScore + beat.motionScore) / 2).toFixed(2))
      prev.durationSec = combinedDur
      prev.isLockedPayoff = prev.isLockedPayoff || beat.isLockedPayoff
    } else {
      merged.push({ ...beat })
    }
  }

  let virtualCursor = 0
  const keptSegments: KeptSegment[] = merged.map((m) => {
    const dur = Number((m.endSec - m.startSec).toFixed(3))
    const seg: KeptSegment = {
      clipId: m.clip.id,
      clipTitle: m.clip.title,
      clipFilePath: m.clip.filePath,
      sourceStartSec: m.startSec,
      sourceEndSec: m.endSec,
      virtualStartSec: Number(virtualCursor.toFixed(3)),
      virtualEndSec: Number((virtualCursor + dur).toFixed(3)),
      durationSec: dur,
      motionScore: m.motionScore,
      isLockedHook: m.isLockedHook,
      isLockedPayoff: m.isLockedPayoff
    }
    virtualCursor += dur
    return seg
  })

  return { keptSegments, compactedIntervals, totalActiveBeforeCompaction }
}

async function extractFramesFromKeptSegments(
  ffmpegBin: string,
  keptSegments: KeptSegment[],
  workDir: string,
  targetFrameCount = 24
): Promise<Array<{ virtualSec: number; clipId: string; clipTitle: string; motionScore: number; framePath: string }>> {
  fs.mkdirSync(workDir, { recursive: true })
  const totalDur = keptSegments.reduce((s, seg) => s + seg.durationSec, 0)
  const sampleIntervalSec = Math.max(1.8, Math.min(4.0, totalDur / targetFrameCount))

  const frames: Array<{
    virtualSec: number
    clipId: string
    clipTitle: string
    motionScore: number
    framePath: string
  }> = []

  let nextSampleVirtualSec = 0.25
  let frameIdx = 0

  for (const seg of keptSegments) {
    while (nextSampleVirtualSec < seg.virtualEndSec) {
      if (nextSampleVirtualSec >= seg.virtualStartSec) {
        const offset = nextSampleVirtualSec - seg.virtualStartSec
        const sourceSeek = seg.sourceStartSec + offset
        const framePath = path.join(workDir, `kept_frame_${String(frameIdx).padStart(4, '0')}.jpg`)

        await runProcess(ffmpegBin, [
          '-hide_banner',
          '-y',
          '-ss',
          sourceSeek.toFixed(3),
          '-i',
          seg.clipFilePath,
          '-frames:v',
          '1',
          '-vf',
          'scale=540:-2',
          '-q:v',
          '5',
          framePath
        ])

        if (fs.existsSync(framePath)) {
          frames.push({
            virtualSec: Number(nextSampleVirtualSec.toFixed(2)),
            clipId: seg.clipId,
            clipTitle: seg.clipTitle,
            motionScore: seg.motionScore,
            framePath
          })
          frameIdx++
        }
      }
      nextSampleVirtualSec += sampleIntervalSec
    }
  }

  return frames
}

/**
 * Describes one batch of frames. Throws when vision fails: made-up descriptions would put
 * events in the script that never happen on screen.
 */
async function analyzeFramesBatchDefault(
  frames: Array<{
    virtualSec: number
    clipId: string
    clipTitle: string
    motionScore: number
    framePath: string
  }>,
  batchOffset: number
): Promise<VisualBeat[]> {
  const settings = settingsManager.getSettings()
  const { data } = await callJsonLlm<any[]>({
    settings,
    job: 'vision',
    temperature: 0.4,
    timeoutMs: 60000,
    imagesBase64Jpeg: frames.map((f) => fs.readFileSync(f.framePath).toString('base64')),
    system: `You describe video frames for a scriptwriter. The video is voiceless: report only what is visible, never speech. For each of the ${frames.length} frames, in order, give one sentence on the visible action and its intensity. Return ONLY JSON: {"beats":[{"description":"...","actionIntensity":"low"|"medium"|"high"}]} with exactly ${frames.length} entries.`,
    user: `Describe these ${frames.length} sequential frames. Source title (context only): ${frames[0].clipTitle}`,
    parse: (json) => {
      const list = Array.isArray(json?.beats) ? json.beats : Array.isArray(json) ? json : []
      if (list.length !== frames.length || list.some((b: any) => !String(b?.description || '').trim())) {
        throw new Error(`expected ${frames.length} frame descriptions, got ${list.length}`)
      }
      return list
    }
  })

  return frames.map((f, i) => ({
    beatIndex: batchOffset + i + 1,
    virtualStartSec: f.virtualSec,
    virtualEndSec: f.virtualSec, // set once all beats are known
    clipId: f.clipId,
    clipTitle: f.clipTitle,
    framePath: f.framePath,
    description: String(data[i].description).trim(),
    motionScore: f.motionScore,
    actionIntensity: (['low', 'medium', 'high'].includes(data[i].actionIntensity)
      ? data[i].actionIntensity
      : 'medium') as VisualBeat['actionIntensity']
  }))
}

export async function runBackgroundAnalysisPipeline(params: {
  projectId: string
  clips: DownloadedClip[]
  targetDurationSec: number // 0 = Auto, or 30/45/60/75/90/120
  ffmpegBin: string
  cacheDir: string
  analyzeFramesBatch?: (
    frames: Array<{
      virtualSec: number
      clipId: string
      clipTitle: string
      motionScore: number
      framePath: string
    }>,
    batchOffset: number
  ) => Promise<VisualBeat[]>
  onProgress: (p: BackgroundAnalysisProgress) => void
}): Promise<AnalysisManifest> {
  const { projectId, clips, targetDurationSec, ffmpegBin, cacheDir, analyzeFramesBatch, onProgress } = params

  // CRITICAL FIX: Include ALL downloaded clips in workspace (Opening clip first, then remaining clips in order!)
  const includedClips = clips.filter((c) => c.includeInProject !== false)
  const missing = includedClips.find((c) => !fs.existsSync(c.filePath))
  if (missing) throw new Error(`Source video file is missing: ${missing.title}`)
  const orderedClips = [...includedClips].sort((a, b) => {
    if (a.isOpeningClip && !b.isOpeningClip) return -1
    if (!a.isOpeningClip && b.isOpeningClip) return 1
    return a.orderIndex - b.orderIndex
  })

  if (orderedClips.length === 0) {
    throw new Error('No ready videos selected in Project Queue to analyze.')
  }

  if (orderedClips.length !== includedClips.length) {
    throw new Error(`Ordered clips count mismatch: ${orderedClips.length} vs ${includedClips.length}`)
  }
  console.log(
    `[BackgroundAnalyzer] Merging ${orderedClips.length} clips: ${orderedClips
      .map((c) => `${c.title} (${c.durationSec.toFixed(1)}s)`)
      .join(' + ')}`
  )

  const tempDir = path.join(cacheDir, projectId, 'motion_scan')
  const activeByClip = new Map<string, ActiveWindow[]>()
  const samplesByClip = new Map<string, MotionSample[]>()
  const allDeadAir: AnalysisManifest['removedDeadAirIntervals'] = []

  let originalTotalDurationSec = 0

  // STAGE 1: Frame-by-frame visual motion scan across EVERY clip
  for (let i = 0; i < orderedClips.length; i++) {
    const clip = orderedClips[i]
    originalTotalDurationSec += clip.durationSec

    onProgress({
      stage: 'scanning_visual_motion',
      stepIndex: 1,
      totalSteps: 4,
      percent: Math.round(5 + (i / orderedClips.length) * 30),
      message: `Scanning visual motion frame-by-frame on Video ${i + 1}/${orderedClips.length}: ${clip.title}`,
      activeClipTitle: clip.title
    })

    const samples = await scanVisualMotionWithTempFile(ffmpegBin, clip, tempDir)
    samplesByClip.set(clip.id, samples)

    const { activeWindows, deadAirIntervals } = splitIntoActiveAndDeadAir(clip, samples)
    activeByClip.set(clip.id, activeWindows)
    allDeadAir.push(...deadAirIntervals)
  }

  // STAGE 2: Compact active visual beats across ALL clips to user's Target Duration
  onProgress({
    stage: 'compacting_to_duration',
    stepIndex: 2,
    totalSteps: 4,
    percent: 42,
    message:
      targetDurationSec > 0
        ? `Trimming boring pauses & pacing all ${orderedClips.length} video(s) into a ${targetDurationSec}s cut...`
        : `Building clean dead-air-free timeline across all ${orderedClips.length} video(s)...`
  })

  const { keptSegments, compactedIntervals, totalActiveBeforeCompaction } = compactToTargetDuration({
    orderedClips,
    activeByClip,
    samplesByClip,
    targetDurationSec
  })

  allDeadAir.push(...compactedIntervals)

  const finalActiveDurationSec = Number(
    keptSegments.reduce((sum, s) => sum + s.durationSec, 0).toFixed(2)
  )
  const trueDeadAirRemovedSec = Number(
    Math.max(0, originalTotalDurationSec - totalActiveBeforeCompaction).toFixed(2)
  )
  const pacingCompactedSec = Number(
    Math.max(0, totalActiveBeforeCompaction - finalActiveDurationSec).toFixed(2)
  )

  // STAGE 3: Extract 540px frames strictly from keptSegments[] across ALL clips
  onProgress({
    stage: 'extracting_kept_frames',
    stepIndex: 3,
    totalSteps: 4,
    percent: 58,
    message: `Extracting kept visual frames across ${orderedClips.length} video(s) (${keptSegments.length} cuts)...`
  })

  const framesDir = path.join(cacheDir, projectId, 'kept_frames')
  const extractedFrames = await extractFramesFromKeptSegments(ffmpegBin, keptSegments, framesDir)

  // STAGE 4: Vision Analysis on kept frames only
  const allBeats: VisualBeat[] = []
  const warnings: string[] = []
  let lastVisionError = ''
  const batchSize = 5 // some providers (e.g. Groq) cap images per request
  const totalBatches = Math.max(1, Math.ceil(extractedFrames.length / batchSize))

  for (let b = 0; b < totalBatches; b++) {
    const slice = extractedFrames.slice(b * batchSize, (b + 1) * batchSize)
    if (slice.length === 0) continue

    onProgress({
      stage: 'vision_analysis',
      stepIndex: 4,
      totalSteps: 4,
      percent: Math.min(98, Math.round(65 + ((b + 1) / totalBatches) * 33)),
      message: `Analyzing kept visual scenes with AI Vision (Batch ${b + 1}/${totalBatches})...`
    })

    const batchOffset = b * batchSize
    const analyze = analyzeFramesBatch || analyzeFramesBatchDefault
    try {
      allBeats.push(...(await analyze(slice, batchOffset)))
    } catch (err: any) {
      lastVisionError = err?.message || String(err)
      console.warn('[BackgroundAnalyzer] Vision batch failed:', err)
      // Nothing worked on the very first batch: stop now instead of waiting on every batch
      if (allBeats.length === 0) break
      warnings.push(
        `AI Vision could not read ${slice[0].virtualSec}s-${slice[slice.length - 1].virtualSec}s, so the script will skip that part.`
      )
    }
  }

  if (allBeats.length === 0) {
    throw new Error(
      extractedFrames.length === 0
        ? 'FFmpeg could not extract any frames from the kept footage.'
        : `AI Vision failed. ${lastVisionError}`
    )
  }

  // Each beat lasts until the next one, so the script timeline has no gaps or overlaps
  for (let i = 0; i < allBeats.length; i++) {
    allBeats[i].virtualEndSec = allBeats[i + 1]?.virtualStartSec ?? finalActiveDurationSec
  }

  const manifest: AnalysisManifest = {
    projectId,
    clipsAnalyzedCount: orderedClips.length,
    targetDurationSec,
    originalTotalDurationSec: Number(originalTotalDurationSec.toFixed(2)),
    trueDeadAirRemovedSec,
    pacingCompactedSec,
    deadAirRemovedSec: Number(Math.max(0, originalTotalDurationSec - finalActiveDurationSec).toFixed(2)),
    finalActiveDurationSec,
    keptSegments,
    removedDeadAirIntervals: allDeadAir,
    visualBeats: allBeats,
    warnings,
    completedAt: Date.now()
  }

  onProgress({
    stage: 'completed',
    stepIndex: 4,
    totalSteps: 4,
    percent: 100,
    message: `Ready! Analyzed ${orderedClips.length} video(s) (${manifest.originalTotalDurationSec}s → ${manifest.finalActiveDurationSec}s active).`
  })

  return manifest
}
