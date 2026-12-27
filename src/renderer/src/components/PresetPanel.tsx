import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Play, RotateCcw, Trash2, X } from 'lucide-react'
import { AutoProgress, Preset } from '../types'

interface PresetPanelProps {
  presets: Preset[]
  projectName: string | null
  run: AutoProgress | null
  onLoad: (preset: Preset) => void
  onApply: (preset: Preset) => Promise<void>
  onDelete: (preset: Preset) => Promise<void>
  onCancel: () => void
  onRetry: () => void
}

function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

function formatHookLabel(hook: string): string {
  return hook.replace(/_/g, ' ')
}

// Remembered while switching projects, so one preset is easy to apply to several
let lastChosenId = ''

export const PresetPanel: React.FC<PresetPanelProps> = ({
  presets,
  projectName,
  run,
  onLoad,
  onApply,
  onDelete,
  onCancel,
  onRetry
}) => {
  const [selectedId, setSelectedId] = useState<string>(() => lastChosenId || (presets[0]?.id ?? ''))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadedNotice, setLoadedNotice] = useState(false)

  const mountedRef = useRef(true)
  const loadedTimerRef = useRef<number | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (loadedTimerRef.current !== null) {
        window.clearTimeout(loadedTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (presets.length === 0) {
      setSelectedId('')
      return
    }
    if (!selectedId || !presets.some((p) => p.id === selectedId)) {
      setSelectedId(presets[0].id)
    }
  }, [presets, selectedId])

  const selectedPreset = useMemo(
    () => presets.find((p) => p.id === selectedId) ?? presets[0] ?? null,
    [presets, selectedId]
  )

  const hasProject = Boolean(projectName)
  const isRunning = Boolean(
    run && run.stage !== 'done' && run.stage !== 'error' && run.stage !== 'cancelled'
  )

  const handleLoadClick = (): void => {
    if (!selectedPreset || !hasProject || pending) return
    setError(null)
    onLoad(selectedPreset)
    setLoadedNotice(true)
    if (loadedTimerRef.current !== null) {
      window.clearTimeout(loadedTimerRef.current)
    }
    loadedTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setLoadedNotice(false)
      }
      loadedTimerRef.current = null
    }, 2000)
  }

  const handleApplyClick = async (): Promise<void> => {
    if (!selectedPreset || !hasProject || pending || isRunning) return
    setPending(true)
    setError(null)
    try {
      await onApply(selectedPreset)
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setPending(false)
      }
    }
  }

  const handleDeleteClick = async (): Promise<void> => {
    if (!selectedPreset || pending) return
    if (!window.confirm(`Delete preset "${selectedPreset.name}"?`)) {
      return
    }
    setPending(true)
    setError(null)
    try {
      await onDelete(selectedPreset)
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setPending(false)
      }
    }
  }

  const summaryText = useMemo(() => {
    if (!selectedPreset) return ''
    const lengthLabel =
      selectedPreset.targetDurationSec === 0 ? 'Auto' : `${selectedPreset.targetDurationSec}s`
    const hookLabel = formatHookLabel(selectedPreset.hookType)
    const langLabel = selectedPreset.language.toUpperCase()
    const voiceLabel =
      selectedPreset.voiceName?.trim() || selectedPreset.voiceId?.trim() || "project's voice"
    const captionLabel =
      selectedPreset.style.enabled === false
        ? 'no captions'
        : selectedPreset.style.template || selectedPreset.style.preset
    const musicLabel = selectedPreset.bgmPath ? 'music: yes' : 'music: no'
    return `${lengthLabel} • ${hookLabel} • ${langLabel} • ${voiceLabel} • ${captionLabel} • ${musicLabel}`
  }, [selectedPreset])

  return (
    <div className="rounded-xl border border-slate-800 bg-[#121724] p-3 text-xs text-slate-100 space-y-2 min-w-0">
      {presets.length === 0 ? (
        <p className="text-[11px] text-slate-400 break-words">
          No presets yet. Render a video, then use Save as Preset in Step 5.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <select
              value={selectedPreset?.id ?? ''}
              disabled={pending}
              onChange={(e) => {
                setSelectedId(e.target.value)
                lastChosenId = e.target.value
                setError(null)
              }}
              aria-label="Choose preset"
              className="min-w-[120px] flex-1 rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!hasProject || !selectedPreset || pending}
              onClick={handleLoadClick}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>Load Settings</span>
            </button>

            <button
              type="button"
              disabled={!hasProject || !selectedPreset || pending || isRunning}
              onClick={() => void handleApplyClick()}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span>Apply &amp; Run in Background</span>
            </button>

            <button
              type="button"
              title={selectedPreset ? `Delete ${selectedPreset.name}` : 'Delete preset'}
              disabled={!selectedPreset || pending || !hasProject}
              onClick={() => void handleDeleteClick()}
              className="rounded-lg border border-slate-700 bg-[#0a0e17] p-1.5 text-slate-400 hover:border-rose-500/50 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {selectedPreset && (
            <div className="space-y-0.5 min-w-0">
              <p className="text-[11px] text-slate-300 break-words">{summaryText}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span className="text-slate-400">Apply &amp; Run uses AI33 credits.</span>
                {loadedNotice && (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                    <Check className="h-3 w-3" />
                    Settings loaded
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200 break-words whitespace-pre-wrap">
          {error}
        </div>
      )}

      {run && (
        <div className="border-t border-slate-800/80 pt-2 space-y-1.5 min-w-0">
          {isRunning && (
            <>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="min-w-0 flex-1 truncate text-[11px] text-indigo-200">
                  {run.message}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-[10px] text-indigo-300">
                    {Math.round(run.percent)}%
                  </span>
                  <button
                    type="button"
                    onClick={onCancel}
                    className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-200 hover:bg-rose-500/25"
                  >
                    <X className="h-2.5 w-2.5" />
                    Cancel
                  </button>
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, run.percent))}%` }}
                />
              </div>
            </>
          )}

          {run.stage === 'done' && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>Video ready</span>
            </div>
          )}

          {run.stage === 'error' && (
            <div className="space-y-1.5 min-w-0">
              <p className="text-[11px] text-rose-300 break-words whitespace-pre-wrap">
                {run.message}
              </p>
              <button
                type="button"
                disabled={!hasProject}
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded border border-indigo-500/50 bg-indigo-600/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-600/35 disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            </div>
          )}

          {run.stage === 'cancelled' && (
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="truncate text-[11px] text-slate-400">
                {run.message || 'Cancelled'}
              </span>
              <button
                type="button"
                disabled={!hasProject}
                onClick={onRetry}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
