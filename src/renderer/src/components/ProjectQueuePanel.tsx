import React, { useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { ProjectGroup } from '../../../shared/projectGroups'
import { AutoProgress, ProjectItem } from '../types'

interface ProjectQueuePanelProps {
  groups: ProjectGroup[]
  activeVideoId: string | null
  autoByProject: Record<string, AutoProgress>
  onSelectVideo: (videoId: string) => void
  onAddUrls: (urls: string[]) => Promise<void>
  onDeleteProject: (groupId: string) => void
  onCancelAuto: (groupId: string) => void
  onRetryAuto: (groupId: string) => void
  onShowInFolder: (path: string) => void
}

function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s'
  const rounded = Math.round(sec)
  const mins = Math.floor(rounded / 60)
  const rem = rounded % 60
  if (mins > 0) {
    return `${mins}:${String(rem).padStart(2, '0')}`
  }
  return `${rem}s`
}

function isAutoRunning(auto: AutoProgress): boolean {
  return (
    auto.stage === 'download' ||
    auto.stage === 'analysis' ||
    auto.stage === 'script' ||
    auto.stage === 'voice' ||
    auto.stage === 'render'
  )
}

function videoStatusText(video: ProjectItem): string {
  switch (video.status) {
    case 'queued':
      return 'Queued'
    case 'downloading': {
      const pct = Number.isFinite(video.progress) ? Math.round(video.progress) : 0
      return `Downloading ${pct}%`
    }
    case 'analyzing':
      return 'Analyzing'
    case 'ready':
      return 'Ready'
    case 'error':
      return 'Error'
  }
}

function videoStatusClass(status: ProjectItem['status']): string {
  switch (status) {
    case 'ready':
      return 'text-emerald-400'
    case 'error':
      return 'text-rose-400'
    case 'downloading':
    case 'analyzing':
      return 'text-indigo-300'
    default:
      return 'text-slate-400'
  }
}

export const ProjectQueuePanel: React.FC<ProjectQueuePanelProps> = ({
  groups,
  activeVideoId,
  autoByProject,
  onSelectVideo,
  onAddUrls,
  onDeleteProject,
  onCancelAuto,
  onRetryAuto,
  onShowInFolder
}) => {
  const [rawLinks, setRawLinks] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const parsedUrls = useMemo(
    () =>
      rawLinks
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    [rawLinks]
  )

  const nextProjectNumber = useMemo(() => {
    let highest = 0
    for (const g of groups) {
      if (g.number > highest) highest = g.number
    }
    return highest + 1
  }, [groups])

  const addButtonLabel =
    parsedUrls.length === 0
      ? 'Add to Queue'
      : parsedUrls.length === 1
        ? `Add 1 Link as Project ${nextProjectNumber}`
        : `Add ${parsedUrls.length} Links as Project ${nextProjectNumber}`

  const handleSubmit = async (): Promise<void> => {
    if (submitting || parsedUrls.length === 0) return
    setSubmitting(true)
    setAddError(null)
    try {
      await onAddUrls(parsedUrls)
      if (mountedRef.current) {
        setRawLinks('')
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setAddError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  return (
    <div className="flex flex-col h-full bg-[#0d121c] border-r border-slate-800/80 text-xs text-slate-100 min-w-0">
      {/* Top Link Input */}
      <div className="border-b border-slate-800/80 p-3 space-y-2">
        <label className="block text-[11px] font-semibold text-slate-300">
          Paste Video Links
        </label>
        <textarea
          rows={3}
          value={rawLinks}
          disabled={submitting}
          onChange={(e) => {
            setRawLinks(e.target.value)
            if (addError) setAddError(null)
          }}
          placeholder="Paste one TikTok, YouTube Shorts, or Reels link per line..."
          className="w-full resize-none rounded-lg border border-slate-800 bg-[#0a0e17] px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
        />
        <button
          type="button"
          disabled={submitting || parsedUrls.length === 0}
          onClick={() => void handleSubmit()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{submitting ? 'Adding...' : addButtonLabel}</span>
        </button>
        <p className="text-[10px] text-slate-400">Each press creates a new project.</p>
        {addError && (
          <div className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-300 break-words">
            {addError}
          </div>
        )}
      </div>

      {/* Projects List Header */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Projects ({groups.length})
        </h3>
      </div>

      {/* Scrollable Projects List */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2.5 min-w-0">
        {groups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-[#121824]/50 p-4 text-center text-[11px] text-slate-500">
            No projects yet. Paste links above to start.
          </div>
        ) : (
          groups.map((group) => {
            const isGroupActive =
              activeVideoId !== null && group.videos.some((v) => v.id === activeVideoId)
            const readyTotalSec = group.videos.reduce((sum, v) => {
              if (v.status !== 'ready') return sum
              const d = v.metadata?.durationSec
              return sum + (typeof d === 'number' && Number.isFinite(d) ? d : 0)
            }, 0)
            const auto = autoByProject[group.id]
            const fallbackOutputPath = group.lead.lastRenderPath

            return (
              <div
                key={group.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectVideo(group.lead.id)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    onSelectVideo(group.lead.id)
                  }
                }}
                className={`rounded-xl border p-2.5 cursor-pointer transition-colors min-w-0 ${
                  isGroupActive
                    ? 'bg-[#182132] border-indigo-500/60'
                    : 'bg-[#121824] border-slate-800/80 hover:border-slate-700'
                }`}
              >
                {/* Card Header */}
                <div className="mb-2 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-bold text-xs text-white truncate">{group.name}</span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {group.videos.length} {group.videos.length === 1 ? 'video' : 'videos'}
                      </span>
                      {readyTotalSec > 0 && (
                        <span className="shrink-0 text-[10px] text-slate-400">
                          • {formatDuration(readyTotalSec)}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    title={`Delete ${group.name}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onDeleteProject(group.id)
                    }}
                    className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Video Rows */}
                <div className="space-y-1.5 min-w-0">
                  {group.videos.map((video) => {
                    const isVideoSelected = video.id === activeVideoId
                    const displayTitle = video.title?.trim() || video.url
                    const duration = video.metadata?.durationSec
                    const showBar = video.status === 'downloading' || video.status === 'analyzing'
                    const barPct = Number.isFinite(video.progress)
                      ? Math.min(100, Math.max(0, Math.round(video.progress)))
                      : 0

                    return (
                      <div
                        key={video.id}
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelectVideo(video.id)
                        }}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault()
                            e.stopPropagation()
                            onSelectVideo(video.id)
                          }
                        }}
                        className={`rounded-lg border px-2 py-1.5 min-w-0 transition-colors ${
                          isVideoSelected
                            ? 'border-indigo-500/50 bg-indigo-950/30'
                            : 'border-slate-800/70 bg-[#0d121c]/70 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span
                            title={displayTitle}
                            className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-200"
                          >
                            {displayTitle}
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                            {typeof duration === 'number' && duration > 0 && (
                              <span className="text-slate-400">{formatDuration(duration)}</span>
                            )}
                            <span className={`font-medium ${videoStatusClass(video.status)}`}>
                              {videoStatusText(video)}
                            </span>
                          </div>
                        </div>

                        {showBar && (
                          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        )}

                        {video.errorMsg && (
                          <p className="mt-1 text-[10px] text-rose-400 break-words">
                            {video.errorMsg}
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Background Preset Progress */}
                {auto ? (
                  <div className="mt-2.5 border-t border-slate-800/80 pt-2 space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="truncate text-[10px] font-semibold text-slate-300">
                        {auto.presetName}
                      </span>
                      {isAutoRunning(auto) && (
                        <span className="shrink-0 text-[10px] font-mono text-indigo-300">
                          {Math.round(auto.percent)}%
                        </span>
                      )}
                    </div>

                    {isAutoRunning(auto) && (
                      <>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                            style={{ width: `${Math.min(100, Math.max(0, auto.percent))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="min-w-0 flex-1 truncate text-[10px] text-slate-400">
                            {auto.message}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onCancelAuto(group.id)
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-300 hover:bg-rose-500/20"
                          >
                            <X className="h-2.5 w-2.5" />
                            Cancel
                          </button>
                        </div>
                      </>
                    )}

                    {auto.stage === 'done' && (
                      <div className="space-y-1.5">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div className="h-full w-full rounded-full bg-emerald-500" />
                        </div>
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="text-[11px] font-semibold text-emerald-400">
                            Video ready
                          </span>
                          {(auto.outputPath || fallbackOutputPath) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                const target = auto.outputPath || fallbackOutputPath
                                if (target) onShowInFolder(target)
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-slate-700"
                            >
                              <FolderOpen className="h-3 w-3" />
                              Show in Folder
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {auto.stage === 'error' && (
                      <div className="space-y-1.5 min-w-0">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-rose-500"
                            style={{ width: `${Math.min(100, Math.max(0, auto.percent))}%` }}
                          />
                        </div>
                        <p className="text-[10px] text-rose-300 break-words whitespace-pre-wrap">
                          {auto.message}
                        </p>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onRetryAuto(group.id)
                            }}
                            className="inline-flex items-center gap-1 rounded border border-indigo-500/50 bg-indigo-600/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-600/35"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            Retry
                          </button>
                        </div>
                      </div>
                    )}

                    {auto.stage === 'cancelled' && (
                      <div className="space-y-1.5 min-w-0">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-slate-500"
                            style={{ width: `${Math.min(100, Math.max(0, auto.percent))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="min-w-0 flex-1 truncate text-[10px] text-slate-400">
                            {auto.message || 'Cancelled'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onRetryAuto(group.id)
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-slate-700"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            Retry
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : fallbackOutputPath ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2 min-w-0">
                    <span className="text-[11px] font-semibold text-emerald-400">Video ready</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onShowInFolder(fallbackOutputPath)
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-slate-700"
                    >
                      <FolderOpen className="h-3 w-3" />
                      Show in Folder
                    </button>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
