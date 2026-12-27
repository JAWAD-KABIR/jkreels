import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Music, Play, RefreshCw, Square, Trash2, Upload, VolumeX } from 'lucide-react'
import type { MusicTrack } from '../types'

interface MusicLibraryPanelProps {
  selectedPath: string | null
  projectName: string | null
  onSelect: (track: MusicTrack | null) => void
}

const MY_TRACKS_CATEGORY = 'My Tracks'

function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

function formatTrackDuration(sec?: number): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) {
    return null
  }
  const rounded = Math.round(sec)
  const mins = Math.floor(rounded / 60)
  const rem = rounded % 60
  return `${mins}:${String(rem).padStart(2, '0')}`
}

export const MusicLibraryPanel: React.FC<MusicLibraryPanelProps> = ({
  selectedPath,
  projectName,
  onSelect
}) => {
  const [tracks, setTracks] = useState<MusicTrack[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeCategory, setActiveCategory] = useState<string>('All')
  const [uploading, setUploading] = useState(false)
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)

  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [audioErrorId, setAudioErrorId] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const mountedRef = useRef(true)
  const requestIdRef = useRef(0)
  const playingTrackIdRef = useRef<string | null>(null)

  const hasProject = projectName !== null
  const normalizedSelectedPath = (selectedPath || '').trim()
  const isNoMusicSelected = normalizedSelectedPath.length === 0

  const stopPlayback = useCallback(() => {
    const audio = audioRef.current
    playingTrackIdRef.current = null
    setPlayingTrackId(null)
    setIsPlaying(false)
    if (audio) {
      audio.pause()
      audio.currentTime = 0
    }
  }, [])

  const loadTracks = useCallback(async () => {
    const reqId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    try {
      const list = await window.jkreels.music.list()
      if (!mountedRef.current || requestIdRef.current !== reqId) return
      setTracks(Array.isArray(list) ? list : [])
    } catch (err: unknown) {
      if (!mountedRef.current || requestIdRef.current !== reqId) return
      setError(cleanError(err))
    } finally {
      if (mountedRef.current && requestIdRef.current === reqId) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void loadTracks()
    return () => {
      mountedRef.current = false
      playingTrackIdRef.current = null
      const audio = audioRef.current
      if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
    }
  }, [loadTracks])

  const categories = useMemo(() => {
    const seen = new Set<string>()
    const ordered: string[] = []
    let hasMyTracks = false
    for (const track of tracks) {
      if (track.category === MY_TRACKS_CATEGORY) {
        hasMyTracks = true
        continue
      }
      if (track.category && !seen.has(track.category)) {
        seen.add(track.category)
        ordered.push(track.category)
      }
    }
    const chips = ['All', ...ordered]
    if (hasMyTracks) {
      chips.push(MY_TRACKS_CATEGORY)
    }
    return chips
  }, [tracks])

  useEffect(() => {
    if (!categories.includes(activeCategory)) {
      setActiveCategory('All')
    }
  }, [categories, activeCategory])

  const visibleTracks = useMemo(() => {
    if (activeCategory === 'All') return tracks
    return tracks.filter((t) => t.category === activeCategory)
  }, [tracks, activeCategory])

  const handleTogglePlay = (track: MusicTrack): void => {
    const audio = audioRef.current
    if (!audio) return

    if (playingTrackId === track.id && isPlaying) {
      stopPlayback()
      return
    }

    setAudioErrorId(null)
    playingTrackIdRef.current = track.id
    setPlayingTrackId(track.id)
    audio.pause()
    audio.src = `media://video?path=${encodeURIComponent(track.path)}`
    audio.currentTime = 0

    void audio.play().catch((err: unknown) => {
      if (!mountedRef.current) return
      if (err instanceof Error && err.name === 'AbortError') return
      setIsPlaying(false)
      setAudioErrorId(track.id)
    })
  }

  const handleUploadTrack = async (): Promise<void> => {
    if (uploading) return
    setUploading(true)
    setError(null)
    try {
      const added = await window.jkreels.music.add()
      if (!mountedRef.current || !added) return
      await loadTracks()
      if (!mountedRef.current) return
      setActiveCategory(MY_TRACKS_CATEGORY)
      if (hasProject) {
        onSelect(added)
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setUploading(false)
      }
    }
  }

  const handleConfirmRemove = async (track: MusicTrack): Promise<void> => {
    if (removingId) return
    setRemovingId(track.id)
    setError(null)
    try {
      const removed = await window.jkreels.music.remove(track.id)
      if (!mountedRef.current) return
      if (removed) {
        if (playingTrackId === track.id) {
          stopPlayback()
        }
        if (hasProject && normalizedSelectedPath === track.path) {
          onSelect(null)
        }
        setConfirmRemoveId(null)
        await loadTracks()
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setRemovingId(null)
      }
    }
  }

  return (
    <div className="flex flex-col min-h-0 h-full bg-[#0d121c] border-l border-t border-slate-800/80 p-3.5 text-xs text-slate-100 min-w-0">
      <audio
        ref={audioRef}
        className="hidden"
        onPlay={() => {
          if (mountedRef.current) setIsPlaying(true)
        }}
        onPause={() => {
          if (mountedRef.current) setIsPlaying(false)
        }}
        onEnded={() => {
          if (!mountedRef.current) return
          setIsPlaying(false)
          if (audioRef.current) {
            audioRef.current.currentTime = 0
          }
        }}
        onError={() => {
          if (!mountedRef.current) return
          if (!audioRef.current?.getAttribute('src')) return
          setIsPlaying(false)
          if (playingTrackIdRef.current) {
            setAudioErrorId(playingTrackIdRef.current)
          }
        }}
      />

      {/* 1. Header row */}
      <div className="mb-1 flex shrink-0 items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Music className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <h3 className="truncate text-xs font-semibold text-white">Background Music</h3>
          <span className="shrink-0 rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
            {tracks.length}
          </span>
        </div>
        <button
          type="button"
          title="Refresh music list"
          disabled={loading}
          onClick={() => void loadTracks()}
          className="shrink-0 rounded-md border border-slate-800 bg-[#121824] p-1.5 text-slate-300 hover:border-slate-700 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <p className="mb-2.5 shrink-0 truncate text-[11px] text-slate-400">
        {projectName ? `Music for ${projectName}` : 'Open a project to choose music'}
      </p>

      {/* 2. No background music row */}
      <button
        type="button"
        disabled={!hasProject}
        onClick={() => onSelect(null)}
        className={`mb-2.5 flex w-full shrink-0 items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 ${
          isNoMusicSelected
            ? 'border-emerald-500/70 bg-emerald-950/20 text-emerald-200'
            : 'border-slate-800/80 bg-[#121824] text-slate-300 hover:border-slate-700'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <VolumeX className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="truncate text-xs font-medium">No background music</span>
        </span>
        {isNoMusicSelected && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-emerald-300">
            <Check className="h-3 w-3" />
            Selected
          </span>
        )}
      </button>

      {/* 3. Category chips */}
      {categories.length > 1 && (
        <div className="mb-2.5 flex shrink-0 flex-wrap gap-1.5">
          {categories.map((cat) => {
            const isActive = activeCategory === cat
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isActive
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-slate-800 bg-[#121824] text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                {cat}
              </button>
            )
          })}
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div className="mb-2.5 shrink-0 rounded-xl border border-rose-500/50 bg-rose-950/40 p-2.5 text-[11px] text-rose-200 space-y-2 min-w-0">
          <p className="break-words whitespace-pre-wrap">{error}</p>
          <button
            type="button"
            onClick={() => void loadTracks()}
            className="rounded-md border border-rose-500/50 bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4. Scrollable track list */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5 min-w-0">
        {loading && tracks.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-[#121824] p-4 text-center text-[11px] text-slate-400">
            Loading music...
          </div>
        ) : !error && tracks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-[#121824]/50 p-4 text-center text-[11px] text-slate-400 break-words">
            No music yet. Upload your own track.
          </div>
        ) : visibleTracks.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-[#121824] p-3 text-center text-[11px] text-slate-400">
            No tracks in this category.
          </div>
        ) : (
          visibleTracks.map((track) => {
            const isSelected = normalizedSelectedPath.length > 0 && track.path === normalizedSelectedPath
            const rowPlaying = playingTrackId === track.id && isPlaying
            const formattedLen = formatTrackDuration(track.durationSec)
            const isMine = !track.builtIn
            const confirmingRemove = confirmRemoveId === track.id

            return (
              <div
                key={track.id}
                className={`rounded-xl border p-2.5 transition-colors min-w-0 ${
                  isSelected
                    ? 'border-emerald-500/70 bg-emerald-950/20'
                    : 'border-slate-800/80 bg-[#121824] hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                      <span
                        title={track.title}
                        className="truncate text-xs font-semibold text-white"
                      >
                        {track.title}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">
                      {track.category}
                      {formattedLen ? ` • ${formattedLen}` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title={rowPlaying ? 'Stop preview' : 'Play preview'}
                      onClick={() => handleTogglePlay(track)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0a0e17] px-2 py-1 text-[10px] font-medium text-slate-200 hover:border-indigo-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      {rowPlaying ? (
                        <>
                          <Square className="h-2.5 w-2.5 text-rose-400" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Play className="h-2.5 w-2.5 text-indigo-400" />
                          Play
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={!hasProject}
                      onClick={() => onSelect(track)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 ${
                        isSelected
                          ? 'border border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                          : 'bg-indigo-600 text-white hover:bg-indigo-500'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-2.5 w-2.5" />
                          Selected
                        </>
                      ) : (
                        'Select'
                      )}
                    </button>

                    {isMine && (
                      <button
                        type="button"
                        title="Remove track"
                        disabled={removingId === track.id}
                        onClick={() => setConfirmRemoveId(confirmingRemove ? null : track.id)}
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {confirmingRemove && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-2 py-1.5 text-[11px]">
                    <span className="text-rose-200">Remove this track?</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={removingId === track.id}
                        onClick={() => void handleConfirmRemove(track)}
                        className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        disabled={removingId === track.id}
                        onClick={() => setConfirmRemoveId(null)}
                        className="rounded border border-slate-700 bg-[#0a0e17] px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
                      >
                        No
                      </button>
                    </div>
                  </div>
                )}

                {audioErrorId === track.id && (
                  <p className="mt-1.5 text-[10px] text-rose-400">Can&apos;t play this file</p>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* 5. Bottom upload button */}
      <div className="mt-3 shrink-0 pt-2 border-t border-slate-800/80">
        <button
          type="button"
          disabled={uploading}
          onClick={() => void handleUploadTrack()}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-[#121824] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-indigo-500/70 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Upload className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <span>{uploading ? 'Uploading...' : 'Upload own track'}</span>
        </button>
      </div>
    </div>
  )
}
