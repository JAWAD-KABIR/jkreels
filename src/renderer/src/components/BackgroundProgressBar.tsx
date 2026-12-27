import React from 'react'
import { BackgroundAnalysisProgress } from '../types'

export const BackgroundProgressBar: React.FC<{
  progress: BackgroundAnalysisProgress
  onGoToScript?: () => void
}> = ({ progress, onGoToScript }) => {
  if (progress.stage === 'idle') return null

  const isDone = progress.stage === 'completed'
  const isError = progress.stage === 'error'

  return (
    <div
      className={`mb-3 rounded-xl border px-4 py-3 ${
        isError
          ? 'border-rose-500/50 bg-rose-950/40'
          : isDone
            ? 'border-emerald-500/50 bg-emerald-950/30'
            : 'border-indigo-500/40 bg-[#12182b]'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              isError ? 'bg-rose-500' : isDone ? 'bg-emerald-400' : 'bg-indigo-400 animate-pulse'
            }`}
          />
          <span className="font-semibold text-white">
            Background Engine ({progress.stepIndex}/{progress.totalSteps}):
          </span>
          <span className="text-slate-300">{progress.error || progress.message}</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono font-semibold text-indigo-300">{progress.percent}%</span>
          {isDone && onGoToScript && (
            <button
              onClick={onGoToScript}
              className="rounded-md bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
            >
              Go to Step 4: Write Viral Script →
            </button>
          )}
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full transition-all duration-300 ${
            isError ? 'bg-rose-500' : isDone ? 'bg-emerald-400' : 'bg-indigo-500'
          }`}
          style={{ width: `${progress.percent}%` }}
        />
      </div>
    </div>
  )
}
