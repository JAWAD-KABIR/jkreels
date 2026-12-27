import React, { useRef, useState } from 'react'
import { DownloadedClip, TargetDurationPreset } from '../types'

interface Props {
  clips: DownloadedClip[]
  targetDurationSec: number
  onChangeTargetDuration: (sec: number) => void
  onUpdateClips: (clips: DownloadedClip[]) => void
  onConfirmAndStartBackgroundAnalysis: (targetDurationSec: number) => void
  isAnalyzing?: boolean
  presetPanel?: React.ReactNode
}

const DURATION_PRESETS: Array<{ value: TargetDurationPreset; label: string }> = [
  { value: 30, label: '30s' },
  { value: 45, label: '45s' },
  { value: 60, label: '1 Min (60s)' },
  { value: 75, label: '75s' },
  { value: 90, label: '90s' },
  { value: 120, label: '2 Min' },
  { value: 0, label: 'Auto (All Active)' }
]

export const Step2HookSelector: React.FC<Props> = ({
  clips,
  targetDurationSec,
  onChangeTargetDuration,
  onUpdateClips,
  onConfirmAndStartBackgroundAnalysis,
  isAnalyzing,
  presetPanel
}) => {
  const [activeClipId, setActiveClipId] = useState<string>(clips[0]?.id || '')
  const [currentTime, setCurrentTime] = useState(0)
  const [customDraft, setCustomDraft] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const activeClip = clips.find((c) => c.id === activeClipId) || clips[0]
  if (!activeClip) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-4 text-sm text-slate-400">
        Download one or more videos in Step 1 first.
        <div className="w-full max-w-xl">{presetPanel}</div>
      </div>
    )
  }

  const includedClips = clips.filter((c) => c.includeInProject !== false)
  const combinedOriginalSec = includedClips.reduce((s, c) => s + c.durationSec, 0)

  const setAsOpeningClip = (clipId: string) => {
    const updated = clips.map((c) => ({
      ...c,
      isOpeningClip: c.id === clipId,
      includeInProject: c.id === clipId ? true : c.includeInProject !== false,
      orderIndex: c.id === clipId ? 0 : c.orderIndex + 1
    }))
    onUpdateClips(updated)
  }

  const toggleIncludeClip = (clipId: string) => {
    const target = clips.find((c) => c.id === clipId)
    if (!target || target.isOpeningClip) return // Opening clip must stay included
    onUpdateClips(
      clips.map((c) =>
        c.id === clipId ? { ...c, includeInProject: c.includeInProject === false } : c
      )
    )
  }

  const updateClipRange = (clipId: string, startSec: number, endSec: number) => {
    onUpdateClips(
      clips.map((c) =>
        c.id === clipId
          ? {
              ...c,
              hookStartSec: Math.max(0, Math.min(startSec, c.durationSec - 0.5)),
              hookEndSec: Math.min(c.durationSec, Math.max(startSec + 0.5, endSec))
            }
          : c
      )
    )
  }

  // Typing is only applied when finished: applying each digit wiped the field under 15
  const commitCustom = () => {
    const v = parseInt(customDraft || '', 10)
    if (Number.isFinite(v)) onChangeTargetDuration(Math.max(15, Math.min(300, v)))
    setCustomDraft(null)
  }

  const seekTo = (sec: number) => {
    setCurrentTime(sec)
    if (videoRef.current) videoRef.current.currentTime = sec
  }

  const videoSrc = activeClip.filePath
    ? `media://video?path=${encodeURIComponent(activeClip.filePath)}`
    : ''

  return (
    <div className="flex h-full min-h-0 gap-3 p-4">
      {/* Left: videos, analysis and target length */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        <div className="space-y-3 rounded-xl border border-slate-800 bg-[#121724] p-3">
          <p className="text-xs font-semibold text-white">Videos in this project</p>
          <div className="flex flex-col gap-2">
            {clips.map((clip, idx) => {
              const isIncluded = clip.includeInProject !== false
              return (
                <div
                  key={clip.id}
                  onClick={() => {
                    setActiveClipId(clip.id)
                    seekTo(clip.hookStartSec)
                  }}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                    clip.id === activeClip.id
                      ? 'border-indigo-500 bg-indigo-500/15 text-white'
                      : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isIncluded}
                    disabled={clip.isOpeningClip}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleIncludeClip(clip.id)}
                    title="Include this video in final edit"
                    className="accent-emerald-500"
                  />
                  <span className="font-semibold">Video {idx + 1}</span>
                  <span className="max-w-[130px] truncate text-slate-400">{clip.title}</span>
                  <span className="font-mono text-[10px] text-slate-500">{clip.durationSec.toFixed(1)}s</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setAsOpeningClip(clip.id)
                    }}
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                      clip.isOpeningClip
                        ? 'border border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-300 hover:bg-indigo-600 hover:text-white'
                    }`}
                  >
                    {clip.isOpeningClip ? '★ Opening Hook' : 'Set as Opening'}
                  </button>
                </div>
              )
            })}
          </div>
          <button
            onClick={() => onConfirmAndStartBackgroundAnalysis(targetDurationSec)}
            disabled={isAnalyzing}
            className="w-full disabled:opacity-40 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
          >
            Confirm Opening &amp; Analyze All ({includedClips.length}) in Background →
          </button>
        </div>

        {/* Row 2: Target Final Video Duration Selector (Clock Icon + Presets + Custom Seconds) */}
        <div className="flex flex-col gap-3 rounded-xl border border-indigo-500/30 bg-[#11162a] px-4 py-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-500/20 text-sm text-indigo-300">
              ⏱
            </span>
            <div>
              <span className="font-semibold text-white">Target Final Video Duration</span>
              <span className="mt-0.5 block text-[11px] text-slate-400">
                Combined source: {combinedOriginalSec.toFixed(1)}s ({includedClips.length} videos) → Dead air &amp; low-activity parts cut automatically
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {DURATION_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => onChangeTargetDuration(preset.value)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  targetDurationSec === preset.value
                    ? 'bg-emerald-500 text-slate-950 shadow'
                    : 'border border-slate-700 bg-[#0a0e17] text-slate-300 hover:border-indigo-400'
                }`}
              >
                {preset.label}
              </button>
            ))}

            <div className="ml-1 flex items-center gap-1 rounded-md border border-slate-700 bg-[#0a0e17] px-2 py-1 text-[11px]">
              <span className="text-slate-400">Custom:</span>
              <input
                type="number"
                min={15}
                max={300}
                value={customDraft ?? (targetDurationSec || '')}
                placeholder="60"
                onChange={(e) => setCustomDraft(e.target.value)}
                onBlur={commitCustom}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="w-12 bg-transparent text-right font-mono text-white focus:outline-none"
              />
              <span className="text-slate-400">s</span>
            </div>
          </div>
        </div>

      </div>

      {/* Right: presets, the video preview and the scrubber */}
      <div className="flex min-h-0 w-[440px] shrink-0 flex-col gap-3">
        {presetPanel && <div className="shrink-0">{presetPanel}</div>}

        <div className="flex min-h-[240px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-black/50 p-2">
          <video
            ref={videoRef}
            src={videoSrc}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            controls
            className="h-full max-h-full max-w-full aspect-[9/16] rounded-lg bg-black object-contain"
          />
        </div>

        <div className="shrink-0 rounded-xl border border-slate-800 bg-[#121724] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <span>
              Clip Active Range: <strong>{activeClip.hookStartSec.toFixed(1)}s</strong> →{' '}
              <strong>{activeClip.hookEndSec.toFixed(1)}s</strong> (Playhead: {currentTime.toFixed(1)}s)
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => updateClipRange(activeClip.id, currentTime, activeClip.hookEndSec)}
                className="rounded bg-indigo-600/30 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-600/50"
              >
                Set Start Here
              </button>
              <button
                onClick={() => updateClipRange(activeClip.id, activeClip.hookStartSec, currentTime)}
                className="rounded bg-slate-700/60 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-600"
              >
                Set End Here
              </button>
            </div>
          </div>


          <div
            className="relative flex h-14 w-full cursor-pointer items-center rounded-lg border border-slate-700 bg-[#090d16]"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
              seekTo(ratio * activeClip.durationSec)
            }}
          >
            <div className="pointer-events-none flex h-full w-full overflow-hidden rounded-lg opacity-75">
              {(activeClip.thumbnails || []).map((thumb, idx) => (
                <img key={idx} src={thumb} alt="" className="h-full min-w-0 flex-1 border-r border-black/30 object-cover" />
              ))}
            </div>
            <div
              className="pointer-events-none absolute bottom-0 top-0 border-x-2 border-indigo-400 bg-indigo-500/25"
              style={{
                left: `${(activeClip.hookStartSec / activeClip.durationSec) * 100}%`,
                width: `${((activeClip.hookEndSec - activeClip.hookStartSec) / activeClip.durationSec) * 100}%`
              }}
            />
            <div
              className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-amber-400 shadow-[0_0_8px_#fbbf24]"
              style={{ left: `${(currentTime / activeClip.durationSec) * 100}%` }}
            />
          </div>

          <input
            type="range"
            min={0}
            max={activeClip.durationSec}
            step={0.1}
            value={currentTime}
            onChange={(e) => seekTo(parseFloat(e.target.value))}
            className="mt-2 w-full accent-indigo-500"
          />
        </div>
      </div>
    </div>
  )
}
