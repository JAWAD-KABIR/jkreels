import React, { useState, useRef, useEffect, useCallback } from 'react'
import {
  Play,
  Pause,
  RotateCcw,
  Scissors,
  CheckCircle,
  AlertTriangle,
  Volume2,
  VolumeX,
  Move,
  Scan
} from 'lucide-react'
import { ProjectItem, SilenceInterval } from '../types'
import { drawVideoFrame, drawCaption, drawOverlay, captionAt } from '../lib/canvas-draw'

interface PreviewTrimmerPanelProps {
  project: ProjectItem | null
  onUpdateProject: (id: string, updates: Partial<ProjectItem>) => void
  videoElementRef?: React.MutableRefObject<HTMLVideoElement | null>
}

export const PreviewTrimmerPanel: React.FC<PreviewTrimmerPanelProps> = ({
  project,
  onUpdateProject,
  videoElementRef
}) => {
  const internalVideoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)

  // Pass video ref back if requested
  const setVideoRef = (el: HTMLVideoElement | null) => {
    internalVideoRef.current = el
    if (videoElementRef) {
      videoElementRef.current = el
    }
  }

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isLoopingSelection, setIsLoopingSelection] = useState(false)
  const [isMuted, setIsMuted] = useState(false)

  // Drag interaction states
  const [isDraggingRemoval, setIsDraggingRemoval] = useState(false)
  const [resizeHandle, setResizeHandle] = useState<string | null>(null)
  const [isDraggingCaption, setIsDraggingCaption] = useState(false)
  const dragStartRef = useRef<{ clientX: number; clientY: number; initial: any }>({
    clientX: 0,
    clientY: 0,
    initial: {}
  })

  // Refs for animation frame loop
  const currentTimeRef = useRef(0)
  const durationRef = useRef(60)
  currentTimeRef.current = currentTime
  durationRef.current = duration

  // Sync state when project changes
  useEffect(() => {
    if (project?.metadata?.durationSec) {
      setDuration(project.metadata.durationSec)
    } else {
      setDuration(60)
    }
    setCurrentTime(project?.selectedStart || 0)
    setIsPlaying(false)
    if (internalVideoRef.current) {
      internalVideoRef.current.currentTime = project?.selectedStart || 0
    }
  }, [project?.id])

  // Continuous Canvas 60fps Render Loop via requestAnimationFrame
  useEffect(() => {
    let animId: number

    const render = () => {
      const canvas = canvasRef.current
      const video = internalVideoRef.current
      if (canvas && video && project) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const W = 540
          const H = 960

          // 1. Draw video frame with background blur, vertical scale, mirror, split masks, removal box
          drawVideoFrame(ctx, video, W, H, project.style)

          // 2. Draw sample or generated caption with active animations & presets
          const capSlice = captionAt(
            null,
            currentTimeRef.current,
            durationRef.current,
            project.style.animation
          )
          drawCaption(ctx, W, H, capSlice, project.style)

          // 3. Draw static text overlay
          drawOverlay(ctx, W, H, project.style.overlay)
        }
      }
      animId = requestAnimationFrame(render)
    }

    animId = requestAnimationFrame(render)
    return () => cancelAnimationFrame(animId)
  }, [project])

  const handleTimeUpdate = () => {
    const video = internalVideoRef.current
    if (!video || !project) return
    const t = video.currentTime
    setCurrentTime(t)

    // Enforce selection loop if active
    if (isLoopingSelection) {
      if (t >= project.selectedEnd || t < project.selectedStart) {
        video.currentTime = project.selectedStart
      }
    }
  }

  const togglePlay = () => {
    const video = internalVideoRef.current
    if (!video) return
    if (isPlaying) {
      video.pause()
      setIsPlaying(false)
    } else {
      if (isLoopingSelection && project) {
        if (video.currentTime >= project.selectedEnd || video.currentTime < project.selectedStart) {
          video.currentTime = project.selectedStart
        }
      }
      video.play().catch((err) => console.warn('Playback failed:', err))
    }
  }

  const seekTo = (sec: number) => {
    const video = internalVideoRef.current
    if (!video) return
    const clamped = Math.max(0, Math.min(duration, sec))
    video.currentTime = clamped
    setCurrentTime(clamped)
  }

  const handleStartChange = (val: number) => {
    if (!project) return
    const newStart = Math.max(0, Math.min(val, project.selectedEnd - 1))
    onUpdateProject(project.id, { selectedStart: Math.round(newStart * 10) / 10 })
    seekTo(newStart)
  }

  const handleEndChange = (val: number) => {
    if (!project) return
    const newEnd = Math.max(project.selectedStart + 1, Math.min(duration, val))
    onUpdateProject(project.id, { selectedEnd: Math.round(newEnd * 10) / 10 })
  }

  // One update for both ends: two separate ones each used the other's old value
  const setRange = (end: number) => {
    if (!project) return
    onUpdateProject(project.id, { selectedStart: 0, selectedEnd: Math.round(end * 10) / 10 })
    seekTo(0)
  }

  const setHookPreset = () => setRange(Math.min(3, duration))

  const setFirst30s = () => setRange(Math.min(30, duration))

  const setFirst60s = () => setRange(Math.min(60, duration))

  const resetToFull = () => setRange(duration)

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60)
    const s = Math.floor(secs % 60)
    const ms = Math.floor((secs % 1) * 10)
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}`
  }

  // Handle Removal Box Drag & Resize
  const handleRemovalMouseDown = (e: React.MouseEvent, handle: string | null) => {
    e.stopPropagation()
    if (!project?.style.removal) return

    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return

    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      initial: { ...project.style.removal }
    }

    if (handle) {
      setResizeHandle(handle)
    } else {
      setIsDraggingRemoval(true)
    }
  }

  // Handle Caption Dragging directly on canvas
  const handleCaptionMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!project) return

    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return

    setIsDraggingCaption(true)
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      initial: {
        x: project.style.x ?? 0.5,
        y: project.style.y ?? 0.78
      }
    }
  }

  // Global mousemove/mouseup listener for smooth dragging
  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!project || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const deltaX = (e.clientX - dragStartRef.current.clientX) / rect.width
      const deltaY = (e.clientY - dragStartRef.current.clientY) / rect.height

      if (isDraggingRemoval && project.style.removal) {
        const init = dragStartRef.current.initial
        const newX = Math.max(0, Math.min(1 - init.w, init.x + deltaX))
        const newY = Math.max(0, Math.min(1 - init.h, init.y + deltaY))

        onUpdateProject(project.id, {
          style: {
            ...project.style,
            removal: {
              ...project.style.removal,
              x: Math.round(newX * 1000) / 1000,
              y: Math.round(newY * 1000) / 1000
            }
          }
        })
      } else if (resizeHandle && project.style.removal) {
        const init = dragStartRef.current.initial
        let { x, y, w, h } = init

        if (resizeHandle === 'se') {
          w = Math.max(0.05, Math.min(1 - x, init.w + deltaX))
          h = Math.max(0.03, Math.min(1 - y, init.h + deltaY))
        } else if (resizeHandle === 'sw') {
          const proposedX = Math.max(0, Math.min(init.x + init.w - 0.05, init.x + deltaX))
          w = init.w + (init.x - proposedX)
          x = proposedX
          h = Math.max(0.03, Math.min(1 - y, init.h + deltaY))
        } else if (resizeHandle === 'ne') {
          const proposedY = Math.max(0, Math.min(init.y + init.h - 0.03, init.y + deltaY))
          h = init.h + (init.y - proposedY)
          y = proposedY
          w = Math.max(0.05, Math.min(1 - x, init.w + deltaX))
        } else if (resizeHandle === 'nw') {
          const proposedX = Math.max(0, Math.min(init.x + init.w - 0.05, init.x + deltaX))
          const proposedY = Math.max(0, Math.min(init.y + init.h - 0.03, init.y + deltaY))
          w = init.w + (init.x - proposedX)
          h = init.h + (init.y - proposedY)
          x = proposedX
          y = proposedY
        }

        onUpdateProject(project.id, {
          style: {
            ...project.style,
            removal: {
              ...project.style.removal,
              x: Math.round(x * 1000) / 1000,
              y: Math.round(y * 1000) / 1000,
              w: Math.round(w * 1000) / 1000,
              h: Math.round(h * 1000) / 1000
            }
          }
        })
      } else if (isDraggingCaption) {
        const init = dragStartRef.current.initial
        const newX = Math.max(0.05, Math.min(0.95, init.x + deltaX))
        const newY = Math.max(0.05, Math.min(0.95, init.y + deltaY))

        onUpdateProject(project.id, {
          style: {
            ...project.style,
            position: 'manual',
            x: Math.round(newX * 1000) / 1000,
            y: Math.round(newY * 1000) / 1000
          }
        })
      }
    },
    [project, isDraggingRemoval, resizeHandle, isDraggingCaption, onUpdateProject]
  )

  const handleMouseUp = useCallback(() => {
    setIsDraggingRemoval(false)
    setResizeHandle(null)
    setIsDraggingCaption(false)
  }, [])

  useEffect(() => {
    if (isDraggingRemoval || resizeHandle || isDraggingCaption) {
      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', handleMouseUp)
      return () => {
        window.removeEventListener('mousemove', handleMouseMove)
        window.removeEventListener('mouseup', handleMouseUp)
      }
    }
  }, [isDraggingRemoval, resizeHandle, isDraggingCaption, handleMouseMove, handleMouseUp])

  if (!project) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-[#0a0d14] text-center text-slate-500">
        <div className="w-16 h-16 rounded-2xl bg-[#111724] border border-slate-800 flex items-center justify-center mb-4">
          <Scissors className="w-8 h-8 text-slate-600" />
        </div>
        <h3 className="text-sm font-semibold text-slate-300 mb-1">No Active Clip Selected</h3>
        <p className="text-xs text-slate-500 max-w-sm">
          Select a project from the left queue or paste new video links to preview in 9:16 and trim the Hook Start and End bounds.
        </p>
      </div>
    )
  }

  const selectedDuration = Math.max(0, (project.selectedEnd || 0) - (project.selectedStart || 0))
  const isValidDuration = selectedDuration >= 15 && selectedDuration <= 180

  const startPercent = duration > 0 ? ((project.selectedStart || 0) / duration) * 100 : 0
  const endPercent = duration > 0 ? ((project.selectedEnd || duration) / duration) * 100 : 100
  const playheadPercent = duration > 0 ? (currentTime / duration) * 100 : 0

  const removal = project.style.removal
  const captionX = project.style.position === 'manual' ? (project.style.x ?? 0.5) : 0.5
  const captionY =
    project.style.position === 'top'
      ? 0.16
      : project.style.position === 'middle'
        ? 0.5
        : project.style.position === 'manual'
          ? (project.style.y ?? 0.78)
          : 0.78

  return (
    <div className="flex-1 flex flex-col h-full bg-[#0a0d14] overflow-hidden">
      {/* Top Header info */}
      <div className="h-10 border-b border-slate-800/80 px-4 bg-[#0e131e] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-slate-200 truncate">{project.title}</span>
          {project.metadata && (
            <span className="text-[10px] text-slate-400 font-mono px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700">
              {project.metadata.width}x{project.metadata.height} @ {project.metadata.fps}fps
            </span>
          )}
        </div>

        {/* Selected Duration Badge */}
        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
              isValidDuration
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
            }`}
          >
            {isValidDuration ? (
              <CheckCircle className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            <span className="font-mono font-semibold">{selectedDuration.toFixed(1)}s</span>
            <span className="text-[10px] text-slate-400">
              {isValidDuration
                ? '(Target 15s–180s)'
                : selectedDuration < 15
                  ? '(<15s minimum)'
                  : '(>180s max)'}
            </span>
          </div>
        </div>
      </div>

      {/* Center 9:16 Canvas Studio Player */}
      <div className="flex-1 flex items-center justify-center p-3 bg-gradient-to-b from-[#090c13] via-[#0c101a] to-[#090c13] overflow-hidden select-none">
        {/* Hidden video source */}
        {project.mediaUrl && (
          <video
            ref={setVideoRef}
            src={project.mediaUrl}
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={() => {
              if (internalVideoRef.current) {
                setDuration(internalVideoRef.current.duration)
                if (!project.selectedEnd || project.selectedEnd === 60) {
                  onUpdateProject(project.id, {
                    selectedEnd: Math.min(internalVideoRef.current.duration, 60)
                  })
                }
              }
            }}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            muted={isMuted}
            playsInline
            crossOrigin="anonymous"
            className="hidden"
          />
        )}

        {/* 9:16 Phone Frame & Live Canvas */}
        <div
          ref={containerRef}
          className="relative aspect-[9/16] h-full max-h-[580px] bg-black rounded-2xl overflow-hidden shadow-2xl shadow-indigo-950/30 border-2 border-slate-800 group"
        >
          {/* Native HTML5 540x960 Canvas */}
          <canvas
            ref={canvasRef}
            width={540}
            height={960}
            onClick={togglePlay}
            className="w-full h-full object-contain cursor-pointer"
          />

          {/* Interactive Caption Drag Handle Overlay */}
          {project.style.enabled && (
            <div
              onMouseDown={handleCaptionMouseDown}
              style={{
                left: `${captionX * 100}%`,
                top: `${captionY * 100}%`
              }}
              title="Drag caption position"
              className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing border-2 border-transparent hover:border-indigo-400/60 rounded-xl p-3 group/cap transition z-20"
            >
              <div className="opacity-0 group-hover/cap:opacity-100 absolute -top-5 left-1/2 -translate-x-1/2 bg-indigo-600/90 text-white text-[9px] font-mono px-1.5 py-0.5 rounded shadow pointer-events-none flex items-center gap-1">
                <Move className="w-2.5 h-2.5" /> Drag Caption
              </div>
            </div>
          )}

          {/* Interactive Caption Removal Box (Draggable & Resizable) */}
          {removal && removal.on && (
            <div
              onMouseDown={(e) => handleRemovalMouseDown(e, null)}
              style={{
                left: `${removal.x * 100}%`,
                top: `${removal.y * 100}%`,
                width: `${removal.w * 100}%`,
                height: `${removal.h * 100}%`
              }}
              className="absolute border-2 border-dashed border-rose-500/80 bg-rose-500/10 cursor-move rounded transition-shadow hover:border-rose-400 group/removal z-20"
            >
              {/* Badge */}
              <div className="absolute top-1 left-1.5 bg-rose-600/90 text-white text-[9px] font-mono px-1.5 py-0.5 rounded shadow pointer-events-none flex items-center gap-1">
                <Scan className="w-2.5 h-2.5" /> Blur Removal Box ({removal.amount}px)
              </div>

              {/* 4 Corner Resize Handles */}
              <div
                onMouseDown={(e) => handleRemovalMouseDown(e, 'nw')}
                className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white border border-rose-600 rounded-sm cursor-nwse-resize shadow"
              />
              <div
                onMouseDown={(e) => handleRemovalMouseDown(e, 'ne')}
                className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white border border-rose-600 rounded-sm cursor-nesw-resize shadow"
              />
              <div
                onMouseDown={(e) => handleRemovalMouseDown(e, 'sw')}
                className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white border border-rose-600 rounded-sm cursor-nesw-resize shadow"
              />
              <div
                onMouseDown={(e) => handleRemovalMouseDown(e, 'se')}
                className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border border-rose-600 rounded-sm cursor-nwse-resize shadow"
              />
            </div>
          )}

          {/* Live Studio Badges */}
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1 pointer-events-none z-10">
            <span className="px-2 py-0.5 rounded bg-black/60 backdrop-blur-md text-[10px] font-mono text-slate-300 border border-white/10">
              9:16 Canvas
            </span>
            {project.style.filter !== 'none' && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-500/60 backdrop-blur-md text-[10px] font-mono text-white capitalize">
                {project.style.filter}
              </span>
            )}
          </div>

          <div className="absolute top-2.5 right-2.5 flex items-center gap-1 z-30">
            <button
              onClick={() => setIsMuted(!isMuted)}
              className="p-1.5 rounded-lg bg-black/60 hover:bg-black/80 backdrop-blur-md text-slate-300 border border-white/10 transition"
            >
              {isMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-rose-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-slate-300" />
              )}
            </button>
          </div>

          {/* Center Play Button overlay when paused */}
          {!isPlaying && (
            <button
              onClick={togglePlay}
              className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-indigo-600/90 text-white flex items-center justify-center shadow-xl shadow-indigo-600/40 hover:scale-105 transition z-10"
            >
              <Play className="w-5 h-5 ml-0.5 fill-current" />
            </button>
          )}

          {/* Bottom Video HUD on hover */}
          <div className="absolute bottom-2 inset-x-2 px-3 py-1.5 rounded-xl bg-black/75 backdrop-blur-md border border-white/10 flex items-center justify-between text-xs text-white opacity-0 group-hover:opacity-100 transition z-30 pointer-events-none">
            <span className="font-mono text-[11px]">{formatTime(currentTime)}</span>
            <span className="text-[10px] text-slate-400">Total: {formatTime(duration)}</span>
          </div>
        </div>
      </div>

      {/* Bottom Timeline Dual-Handle Scrubber & Controls */}
      <div className="h-44 border-t border-slate-800/80 bg-[#0e1320] p-3 flex flex-col justify-between shrink-0">
        {/* Scrubber Bar with Dual Handles */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <div className="flex items-center gap-2">
              <span className="text-slate-300 font-medium">Hook Start / End Timeline</span>
              <span className="font-mono text-[10px] text-indigo-400">
                [{project.selectedStart.toFixed(1)}s ➔ {project.selectedEnd.toFixed(1)}s]
              </span>
            </div>
            <div className="font-mono text-[11px]">
              <span className="text-indigo-400 font-semibold">{formatTime(currentTime)}</span>
              <span className="text-slate-500"> / {formatTime(duration)}</span>
            </div>
          </div>

          {/* Interactive Timeline Track */}
          <div
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const pct = (e.clientX - rect.left) / rect.width
              seekTo(pct * duration)
            }}
            className="relative h-10 bg-[#070a10] border border-slate-800 rounded-lg overflow-hidden cursor-pointer select-none group"
          >
            {/* Trimmed selection zone highlight */}
            <div
              className="absolute top-0 bottom-0 bg-indigo-500/25 border-x-2 border-indigo-400"
              style={{
                left: `${startPercent}%`,
                width: `${Math.max(0, endPercent - startPercent)}%`
              }}
            />

            {/* Playhead line */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white z-20 shadow-md shadow-white/50"
              style={{ left: `${playheadPercent}%` }}
            >
              <div className="w-2 h-2 -ml-[3px] bg-white rounded-full mt-0.5" />
            </div>

            {/* Silence and Scene Cuts markers preview */}
            {project.metadata?.sceneCuts?.map((cutTime: number, idx: number) => {
              const cutPct = duration > 0 ? (cutTime / duration) * 100 : 0
              return (
                <div
                  key={`cut-${idx}`}
                  title={`Scene cut at ${cutTime}s`}
                  className="absolute top-0 bottom-0 w-px bg-amber-500/40 z-10"
                  style={{ left: `${cutPct}%` }}
                />
              )
            })}

            {project.metadata?.silenceIntervals?.map((silence: SilenceInterval, idx: number) => {
              const silStartPct = duration > 0 ? (silence.start / duration) * 100 : 0
              const silEndPct = duration > 0 ? (silence.end / duration) * 100 : 0
              return (
                <div
                  key={`sil-${idx}`}
                  title={`Silence: ${silence.start}s - ${silence.end}s`}
                  className="absolute top-0 bottom-0 bg-rose-500/15"
                  style={{ left: `${silStartPct}%`, width: `${silEndPct - silStartPct}%` }}
                />
              )
            })}

            {/* Start handle indicator */}
            <div
              className="absolute top-0 bottom-0 flex flex-col items-center z-30"
              style={{ left: `${startPercent}%` }}
            >
              <div className="bg-indigo-500 text-white text-[9px] font-mono px-1 rounded-t -mt-0.5">
                IN
              </div>
            </div>

            {/* End handle indicator */}
            <div
              className="absolute top-0 bottom-0 flex flex-col items-center z-30"
              style={{ left: `${endPercent}%` }}
            >
              <div className="bg-violet-500 text-white text-[9px] font-mono px-1 rounded-t -mt-0.5">
                OUT
              </div>
            </div>
          </div>

          {/* Slider Inputs for precision dragging */}
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-slate-400 w-12">START:</span>
              <input
                type="range"
                min={0}
                max={Math.max(0, (project.selectedEnd || duration) - 1)}
                step={0.1}
                value={project.selectedStart || 0}
                onChange={(e) => handleStartChange(parseFloat(e.target.value))}
                className="flex-1 accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
              />
              <span className="text-[11px] font-mono text-indigo-300 w-12 text-right">
                {(project.selectedStart || 0).toFixed(1)}s
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-slate-400 w-12">END:</span>
              <input
                type="range"
                min={Math.min(duration, (project.selectedStart || 0) + 1)}
                max={duration || 60}
                step={0.1}
                value={project.selectedEnd || duration || 60}
                onChange={(e) => handleEndChange(parseFloat(e.target.value))}
                className="flex-1 accent-violet-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
              />
              <span className="text-[11px] font-mono text-violet-300 w-12 text-right">
                {(project.selectedEnd || duration).toFixed(1)}s
              </span>
            </div>
          </div>
        </div>

        {/* Trimmer Presets & Play Controls Toolbar */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-800/60">
          <div className="flex items-center gap-1.5">
            <button
              onClick={togglePlay}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-indigo-600/30 transition"
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              onClick={() => {
                setIsLoopingSelection(!isLoopingSelection)
                if (!isLoopingSelection && project) {
                  seekTo(project.selectedStart)
                }
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                isLoopingSelection
                  ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                  : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              <RotateCcw className={`w-3 h-3 ${isLoopingSelection ? 'text-indigo-400' : ''}`} />
              <span>Loop Selection</span>
            </button>
          </div>

          {/* Quick Trimming Presets */}
          <div className="flex items-center gap-1">
            <button
              onClick={setHookPreset}
              title="Set to First 3 Seconds (Hook Phase)"
              className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] transition"
            >
              Hook (0-3s)
            </button>
            <button
              onClick={setFirst30s}
              title="First 30 seconds"
              className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] transition"
            >
              First 30s
            </button>
            <button
              onClick={setFirst60s}
              title="First 60 seconds"
              className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] transition"
            >
              First 60s
            </button>
            <button
              onClick={resetToFull}
              title="Reset to full clip length"
              className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white border border-slate-700 text-[11px] transition"
            >
              Reset
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
