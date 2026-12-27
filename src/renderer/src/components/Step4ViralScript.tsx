import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Clock, Languages, Sparkles, Wand2 } from 'lucide-react'
import {
  AnalysisManifest,
  BackgroundAnalysisProgress,
  GeneratedViralScript,
  HOOK_TYPE_OPTIONS,
  HookType,
  ScriptLanguageCode,
  SUPPORTED_SCRIPT_LANGUAGES
} from '../types'
import { BackgroundProgressBar } from './BackgroundProgressBar'

interface Props {
  progress: BackgroundAnalysisProgress
  manifest: AnalysisManifest | null
  scripts: GeneratedViralScript[]
  activeScriptId: string | null
  onSelectScript: (id: string) => void
  onUpdateScriptText: (id: string, fullText: string) => void
  onGenerateScript: (
    hookType: HookType,
    language: ScriptLanguageCode,
    customStyle?: string
  ) => Promise<void>
  onEnhanceScript: (script: GeneratedViralScript, instruction?: string) => Promise<void>
  onAdaptLanguage: (
    script: GeneratedViralScript,
    targetLanguage: ScriptLanguageCode
  ) => Promise<void>
  onProceedToRender: () => void
  defaultHook?: HookType
  defaultLanguage?: ScriptLanguageCode
}

type BusyAction = 'generate' | 'enhance' | 'adapt' | null

function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

export const Step4ViralScript: React.FC<Props> = ({
  progress,
  manifest,
  scripts,
  activeScriptId,
  onSelectScript,
  onUpdateScriptText,
  onGenerateScript,
  onEnhanceScript,
  onAdaptLanguage,
  onProceedToRender,
  defaultHook,
  defaultLanguage
}) => {
  const [selectedHook, setSelectedHook] = useState<HookType>(
    () => defaultHook ?? HOOK_TYPE_OPTIONS[0]?.id ?? 'suspense'
  )
  const [customStyle, setCustomStyle] = useState('')
  const [selectedLanguage, setSelectedLanguage] = useState<ScriptLanguageCode>(
    () => defaultLanguage ?? SUPPORTED_SCRIPT_LANGUAGES[0]?.code ?? 'en'
  )
  const [rewriteInstruction, setRewriteInstruction] = useState('')
  const [adaptLanguage, setAdaptLanguage] = useState<ScriptLanguageCode>(() => {
    const startLang = defaultLanguage ?? 'en'
    const other = SUPPORTED_SCRIPT_LANGUAGES.find((l) => l.code !== startLang)
    return other ? other.code : 'es'
  })
  const [showTimestamps, setShowTimestamps] = useState(false)
  const [busyAction, setBusyAction] = useState<BusyAction>(null)
  const [error, setError] = useState<string | null>(null)

  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (defaultHook) {
      setSelectedHook(defaultHook)
    }
  }, [defaultHook])

  useEffect(() => {
    if (defaultLanguage) {
      setSelectedLanguage(defaultLanguage)
    }
  }, [defaultLanguage])

  const activeScript = useMemo(
    () => scripts.find((s) => s.id === activeScriptId) ?? scripts[scripts.length - 1] ?? null,
    [scripts, activeScriptId]
  )

  const isReady =
    manifest !== null &&
    (progress.stage === 'idle' ||
      progress.stage === 'completed' ||
      progress.stage === 'error')

  const isCustomHook = selectedHook === 'custom'
  const canGenerate =
    isReady && busyAction === null && (!isCustomHook || customStyle.trim().length > 0)
  const canEnhance = activeScript !== null && isReady && busyAction === null
  const canAdapt = activeScript !== null && isReady && busyAction === null

  const allWarnings = useMemo(() => {
    const items: string[] = []
    if (manifest?.warnings) {
      for (const w of manifest.warnings) {
        if (w.trim()) items.push(w.trim())
      }
    }
    if (activeScript?.warnings) {
      for (const w of activeScript.warnings) {
        if (w.trim()) items.push(w.trim())
      }
    }
    return items
  }, [manifest?.warnings, activeScript?.warnings])

  const liveMetrics = useMemo(() => {
    if (!activeScript) return null
    const words = countWords(activeScript.fullText)
    const langInfo = SUPPORTED_SCRIPT_LANGUAGES.find((l) => l.code === activeScript.language)
    const fallbackWps = activeScript.wordsPerSec ?? langInfo?.wordsPerSec ?? 3.3
    const estimatedSec =
      words === activeScript.totalWords
        ? activeScript.estimatedDurationSec
        : Math.round((words / fallbackWps) * 10) / 10
    return { words, estimatedSec }
  }, [activeScript])

  const handleGenerate = async (): Promise<void> => {
    if (!canGenerate) return
    setBusyAction('generate')
    setError(null)
    try {
      await onGenerateScript(
        selectedHook,
        selectedLanguage,
        isCustomHook ? customStyle.trim() : undefined
      )
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setBusyAction(null)
      }
    }
  }

  const handleEnhance = async (): Promise<void> => {
    if (!activeScript || !canEnhance) return
    setBusyAction('enhance')
    setError(null)
    try {
      const trimmed = rewriteInstruction.trim()
      await onEnhanceScript(activeScript, trimmed || undefined)
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setBusyAction(null)
      }
    }
  }

  const handleAdapt = async (): Promise<void> => {
    if (!activeScript || !canAdapt) return
    setBusyAction('adapt')
    setError(null)
    try {
      await onAdaptLanguage(activeScript, adaptLanguage)
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setBusyAction(null)
      }
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-[#0a0e17] text-xs text-slate-100 min-[1100px]:flex-row min-[1100px]:overflow-hidden">
      {/* LEFT COLUMN (~380px wide, own vertical scroll) */}
      <div className="w-full shrink-0 space-y-3 border-b border-slate-800 bg-[#0d121c] p-4 min-[1100px]:h-full min-[1100px]:w-[380px] min-[1100px]:overflow-y-auto min-[1100px]:border-b-0 min-[1100px]:border-r">
        {/* A. Hook Style */}
        <div className="rounded-xl border border-slate-800 bg-[#121824] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-white">Hook Style</h3>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-800/80 bg-[#0a0e17] px-2.5 py-1.5 text-[11px] text-slate-300">
            {manifest ? (
              <>
                <span>
                  <strong className="text-white">{manifest.clipsAnalyzedCount}</strong>{' '}
                  {manifest.clipsAnalyzedCount === 1 ? 'video' : 'videos'}
                </span>
                <span className="text-slate-600">•</span>
                <span>
                  <strong className="text-white">{manifest.finalActiveDurationSec.toFixed(1)}s</strong>{' '}
                  active
                </span>
                <span className="text-slate-600">•</span>
                <span>
                  <strong className="text-white">{manifest.keptSegments.length}</strong>{' '}
                  {manifest.keptSegments.length === 1 ? 'cut' : 'cuts'}
                </span>
              </>
            ) : (
              <span className="text-slate-400">Waiting for video analysis...</span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {HOOK_TYPE_OPTIONS.map((opt) => {
              const isSelected = selectedHook === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.description}
                  onClick={() => setSelectedHook(opt.id)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    isSelected
                      ? 'border-emerald-500/80 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-[#0a0e17] text-slate-300 hover:border-slate-600 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          {isCustomHook && (
            <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="custom-hook-style"
                  className="text-[11px] font-medium text-slate-300"
                >
                  Describe your hook style
                </label>
                <span className="text-[10px] text-slate-400">{customStyle.length}/400</span>
              </div>
              <textarea
                id="custom-hook-style"
                rows={3}
                maxLength={400}
                value={customStyle}
                onChange={(e) => setCustomStyle(e.target.value)}
                placeholder="Describe how the opening should hook viewers..."
                className="w-full resize-none rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>
          )}
        </div>

        {/* B. Write */}
        <div className="rounded-xl border border-slate-800 bg-[#121824] p-3.5 space-y-2.5">
          <h3 className="text-xs font-semibold text-white">Write</h3>
          <div>
            <label
              htmlFor="write-script-language"
              className="mb-1 block text-[11px] text-slate-400"
            >
              Language
            </label>
            <select
              id="write-script-language"
              value={selectedLanguage}
              disabled={busyAction !== null}
              onChange={(e) => setSelectedLanguage(e.target.value as ScriptLanguageCode)}
              className="w-full rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
            >
              {SUPPORTED_SCRIPT_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!canGenerate}
            onClick={() => void handleGenerate()}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>{busyAction === 'generate' ? 'Writing...' : 'Write the Viral Script'}</span>
          </button>
        </div>

        {/* C. Rewrite */}
        <div className="rounded-xl border border-slate-800 bg-[#121824] p-3.5 space-y-2.5">
          <h3 className="text-xs font-semibold text-white">Rewrite</h3>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="rewrite-instruction"
                className="text-[11px] text-slate-400"
              >
                What should change? (optional)
              </label>
              <span className="text-[10px] text-slate-500">{rewriteInstruction.length}/400</span>
            </div>
            <textarea
              id="rewrite-instruction"
              rows={3}
              maxLength={400}
              disabled={busyAction !== null}
              value={rewriteInstruction}
              onChange={(e) => setRewriteInstruction(e.target.value)}
              placeholder="e.g. make the hook shorter, more emotional ending"
              className="w-full resize-none rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
            />
          </div>
          <button
            type="button"
            disabled={!canEnhance}
            onClick={() => void handleEnhance()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/60 bg-indigo-600/20 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/35 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Wand2 className="h-3.5 w-3.5 shrink-0" />
            <span>{busyAction === 'enhance' ? 'Rewriting...' : 'Rewrite with AI'}</span>
          </button>
        </div>

        {/* D. Adapt Language */}
        <div className="rounded-xl border border-slate-800 bg-[#121824] p-3.5 space-y-2.5">
          <h3 className="text-xs font-semibold text-white">Adapt Language</h3>
          <div className="flex items-center gap-2">
            <select
              aria-label="Target language"
              value={adaptLanguage}
              disabled={busyAction !== null}
              onChange={(e) => setAdaptLanguage(e.target.value as ScriptLanguageCode)}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
            >
              {SUPPORTED_SCRIPT_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label} ({lang.nativeName})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!canAdapt}
              onClick={() => void handleAdapt()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Languages className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <span>{busyAction === 'adapt' ? 'Adapting...' : 'Adapt Language'}</span>
            </button>
          </div>
        </div>

        {/* E. Warnings & Error box */}
        {allWarnings.length > 0 && (
          <div className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Notes ({allWarnings.length})</span>
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[11px] text-amber-200/90 break-words">
              {allWarnings.map((note, idx) => (
                <li key={`${idx}_${note.slice(0, 24)}`}>{note}</li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/40 p-3 text-[11px] text-rose-200 break-words whitespace-pre-wrap">
            {error}
          </div>
        )}
      </div>

      {/* RIGHT COLUMN (fills remaining width & height) */}
      <div className="flex min-h-[460px] flex-1 flex-col gap-3 p-4 min-w-0 min-[1100px]:h-full min-[1100px]:min-h-0">
        <BackgroundProgressBar progress={progress} />

        {/* Top bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-[#121824] p-2.5">
          <div className="flex min-w-[200px] flex-1 items-center gap-2">
            <label
              htmlFor="active-script-select"
              className="shrink-0 text-[11px] font-semibold text-slate-300"
            >
              Active Script
            </label>
            <select
              id="active-script-select"
              value={activeScript?.id ?? ''}
              disabled={scripts.length === 0}
              onChange={(e) => onSelectScript(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0a0e17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
            >
              {scripts.length === 0 ? (
                <option value="">No scripts yet</option>
              ) : (
                scripts.map((s, idx) => (
                  <option key={s.id} value={s.id}>
                    {`v${idx + 1}: ${s.label} (${s.estimatedDurationSec}s • ${s.totalWords}w)`}
                  </option>
                ))
              )}
            </select>
          </div>

          <button
            type="button"
            disabled={!activeScript}
            onClick={() => setShowTimestamps((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 ${
              showTimestamps
                ? 'border-indigo-500 bg-indigo-600/25 text-indigo-200'
                : 'border-slate-700 bg-[#0a0e17] text-slate-300 hover:border-slate-600 hover:text-white'
            }`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>Show Scene Timestamps</span>
          </button>

          <button
            type="button"
            disabled={!manifest || busyAction !== null}
            onClick={onProceedToRender}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>Proceed to Render →</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 hidden" />
          </button>
        </div>

        {/* Script textarea OR Scene Timestamp cards */}
        <div className="flex flex-1 flex-col min-h-0">
          {!activeScript ? (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#0d121c] p-6 text-center text-sm text-slate-400">
              {isReady
                ? 'Choose a hook style on the left and click "Write the Viral Script" to begin.'
                : 'Waiting for background footage analysis to finish...'}
            </div>
          ) : showTimestamps ? (
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1">
              {activeScript.lines.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-[#0d121c] p-4 text-center text-xs text-slate-400">
                  No scene lines available for this script.
                </div>
              ) : (
                activeScript.lines.map((line) => (
                  <div
                    key={line.id}
                    className="rounded-xl border border-slate-800 bg-[#0d121c] p-3.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="rounded-md bg-indigo-600/20 px-2 py-0.5 font-semibold text-indigo-300">
                        {line.stage}
                      </span>
                      <div className="flex items-center gap-2 font-mono text-slate-400">
                        <span>
                          {line.virtualStartSec.toFixed(1)}s – {line.virtualEndSec.toFixed(1)}s
                        </span>
                        <span>•</span>
                        <span>{line.wordCount}w</span>
                      </div>
                    </div>
                    {line.visualCue && (
                      <p className="text-[11px] italic text-slate-400 break-words">
                        Visual: {line.visualCue}
                      </p>
                    )}
                    <p className="text-sm leading-relaxed text-slate-100 break-words">
                      {line.narration}
                    </p>
                  </div>
                ))
              )}
            </div>
          ) : (
            <textarea
              aria-label="Viral script narration"
              value={activeScript.fullText}
              onChange={(e) => onUpdateScriptText(activeScript.id, e.target.value)}
              placeholder="Your generated narration will appear here..."
              className="flex-1 min-h-0 w-full resize-none rounded-xl border border-slate-800 bg-[#0d121c] p-5 text-base leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            />
          )}
        </div>

        {/* Bottom metadata bar */}
        {activeScript && liveMetrics && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl border border-slate-800 bg-[#121824] px-3.5 py-2 text-[11px] text-slate-300">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                <span className="text-slate-400">Script Duration: </span>
                <strong className="text-white">{liveMetrics.estimatedSec}s</strong>
                <span className="text-slate-400">
                  {' '}
                  / {activeScript.finalDurationSec.toFixed(1)}s
                </span>
              </span>
              <span>
                <span className="text-slate-400">Words: </span>
                <strong className="text-white">{liveMetrics.words}</strong>
                <span className="text-slate-400"> (target {activeScript.targetWordBudget})</span>
              </span>
              <span>
                <span className="text-slate-400">Script Date: </span>
                <span className="text-slate-200">
                  {new Date(activeScript.createdAt).toLocaleString()}
                </span>
              </span>
            </div>
            <div className="truncate font-mono text-[10px] text-slate-400">
              {activeScript.providerUsed} • {activeScript.modelUsed}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
