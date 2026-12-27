import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Play, RefreshCw, Search, Square } from 'lucide-react'
import { Voice } from '../types'

interface ClonedVoicesPanelProps {
  selectedVoiceId: string | null
  projectName: string | null
  reloadKey: number
  onSelect: (voice: Voice) => void
}

function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

export const ClonedVoicesPanel: React.FC<ClonedVoicesPanelProps> = ({
  selectedVoiceId,
  projectName,
  reloadKey,
  onSelect
}) => {
  const [voices, setVoices] = useState<Voice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const [previewVoiceId, setPreviewVoiceId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [previewErrorId, setPreviewErrorId] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const mountedRef = useRef(true)
  const requestIdRef = useRef(0)

  const loadClonedVoices = useCallback(async () => {
    const reqId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    try {
      const list = await window.jkreels.voice.listCloned()
      if (!mountedRef.current || requestIdRef.current !== reqId) return
      setVoices(Array.isArray(list) ? list : [])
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
    return () => {
      mountedRef.current = false
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.removeAttribute('src')
      }
    }
  }, [])

  useEffect(() => {
    void loadClonedVoices()
  }, [reloadKey, loadClonedVoices])

  const filteredVoices = useMemo(() => {
    if (voices.length <= 8) return voices
    const q = search.trim().toLowerCase()
    if (!q) return voices
    return voices.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.gender.toLowerCase().includes(q) ||
        v.accent.toLowerCase().includes(q)
    )
  }, [voices, search])

  const handleTogglePreview = (voice: Voice): void => {
    const audio = audioRef.current
    if (!audio || !voice.previewUrl) return

    if (previewVoiceId === voice.id && isPlaying) {
      audio.pause()
      audio.currentTime = 0
      setIsPlaying(false)
      return
    }

    setPreviewErrorId(null)
    setPreviewVoiceId(voice.id)
    audio.pause()
    audio.src = voice.previewUrl
    audio.currentTime = 0
    void audio.play().catch((err: unknown) => {
      // Stopped or switched before it loaded: not a real failure
      if (!mountedRef.current || (err instanceof Error && err.name === 'AbortError')) return
      setIsPlaying(false)
      setPreviewErrorId(voice.id)
    })
  }

  return (
    <div className="flex flex-col h-full min-h-0 flex-1 bg-[#0d121c] border-l border-slate-800/80 p-3.5 overflow-y-auto text-xs text-slate-100 min-w-0">
      <audio
        ref={audioRef}
        className="hidden"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false)
          if (audioRef.current) {
            audioRef.current.currentTime = 0
          }
        }}
        onError={() => {
          setIsPlaying(false)
          if (previewVoiceId) {
            setPreviewErrorId(previewVoiceId)
          }
        }}
      />

      {/* Header */}
      <div className="mb-1 flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <h3 className="truncate text-xs font-semibold text-white">My Cloned Voices</h3>
          <span className="shrink-0 rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
            {voices.length}
          </span>
        </div>
        <button
          type="button"
          title="Refresh cloned voices"
          disabled={loading}
          onClick={() => void loadClonedVoices()}
          className="shrink-0 rounded-md border border-slate-800 bg-[#121824] p-1.5 text-slate-300 hover:border-slate-700 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <p className="mb-3 truncate text-[11px] text-slate-400">
        {projectName ? `Voice for ${projectName}` : 'Voice for your next project'}
      </p>

      {/* Search (only when > 8 voices) */}
      {voices.length > 8 && (
        <div className="relative mb-2.5">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search cloned voices..."
            className="w-full rounded-lg border border-slate-800 bg-[#0a0e17] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="mb-2.5 rounded-xl border border-rose-500/50 bg-rose-950/40 p-2.5 text-[11px] text-rose-200 space-y-2 min-w-0">
          <p className="break-words whitespace-pre-wrap">{error}</p>
          <button
            type="button"
            onClick={() => void loadClonedVoices()}
            className="rounded-md border border-rose-500/50 bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30"
          >
            Retry
          </button>
        </div>
      )}

      {/* Initial Loading State */}
      {loading && voices.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#121824] p-4 text-center text-[11px] text-slate-400">
          Loading cloned voices...
        </div>
      ) : !error && voices.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-[#121824]/50 p-4 text-center text-[11px] text-slate-400 break-words">
          No cloned voices found on your AI33 account. Clone one in Step 5.
        </div>
      ) : voices.length > 0 ? (
        <div className="space-y-2 min-w-0">
          {filteredVoices.length === 0 ? (
            <div className="rounded-xl border border-slate-800/80 bg-[#121824] p-3 text-center text-[11px] text-slate-400">
              No voices match &quot;{search.trim()}&quot;.
            </div>
          ) : (
            filteredVoices.map((voice) => {
              const isSelected = selectedVoiceId === voice.id
              const rowPlaying = previewVoiceId === voice.id && isPlaying
              const metaParts = [voice.gender, voice.description].filter(Boolean)

              return (
                <div
                  key={voice.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect(voice)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      onSelect(voice)
                    }
                  }}
                  className={`rounded-xl border p-2.5 cursor-pointer transition-colors min-w-0 ${
                    isSelected
                      ? 'border-emerald-500/70 bg-emerald-950/20'
                      : 'border-slate-800/80 bg-[#121824] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        )}
                        <span
                          title={voice.name}
                          className="truncate text-xs font-semibold text-white"
                        >
                          {voice.name}
                        </span>
                      </div>
                      {metaParts.length > 0 && (
                        <p className="mt-0.5 text-[10px] text-slate-400 break-words">
                          {metaParts.join(' • ')}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {voice.previewUrl && (
                        <button
                          type="button"
                          title={rowPlaying ? 'Stop preview' : 'Play preview'}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleTogglePreview(voice)
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0a0e17] px-2 py-1 text-[10px] font-medium text-slate-200 hover:border-indigo-500/60"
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
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelect(voice)
                        }}
                        className={`rounded-md px-2 py-1 text-[10px] font-semibold ${
                          isSelected
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                        }`}
                      >
                        {isSelected ? 'Selected' : 'Select'}
                      </button>
                    </div>
                  </div>

                  {previewErrorId === voice.id && (
                    <p className="mt-1.5 text-[10px] text-rose-400">Preview not available</p>
                  )}
                </div>
              )
            })
          )}
        </div>
      ) : null}
    </div>
  )
}
