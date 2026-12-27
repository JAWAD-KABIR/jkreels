import React from 'react'
import { ChevronLeft, ChevronRight, Settings, Video, Sparkles, Scissors, Palette, Film } from 'lucide-react'

export type StepId = 1 | 2 | 3 | 4 | 5

interface TopStepperProps {
  currentStep: StepId
  onSelectStep: (step: StepId) => void
  onOpenSettings: () => void
}

const STEPS = [
  { id: 1 as StepId, label: '1. Links', desc: 'URL Queue', icon: Video },
  { id: 2 as StepId, label: '2. Hook & Order', desc: 'Opening & Range', icon: Scissors },
  { id: 3 as StepId, label: '3. Style & Mask', desc: 'Captions & Blur', icon: Palette },
  { id: 4 as StepId, label: '4. Viral Script', desc: 'Synced Narration', icon: Sparkles },
  { id: 5 as StepId, label: '5. Render', desc: 'Voice & NVENC', icon: Film }
]

const NAV_BUTTON =
  'flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-200 bg-slate-800/80 hover:bg-indigo-600 hover:text-white border border-slate-700 transition disabled:opacity-30 disabled:pointer-events-none'

export const TopStepper: React.FC<TopStepperProps> = ({
  currentStep,
  onSelectStep,
  onOpenSettings
}) => {
  return (
    <header className="h-14 border-b border-studio-border bg-[#0d121c] px-4 flex items-center justify-between shrink-0">
      {/* Brand logo */}
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
          <Film className="w-4 h-4 text-white" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm tracking-wide text-white">JKReels</span>
            <span className="text-[10px] uppercase font-semibold tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
              Studio
            </span>
          </div>
          <span className="text-[11px] text-slate-400 block -mt-0.5">Local 9:16 Shorts Engine</span>
        </div>
      </div>

      {/* Previous + Workflow Stepper + Next */}
      <div className="flex items-center gap-2">
      <button
        onClick={() => onSelectStep((currentStep - 1) as StepId)}
        disabled={currentStep === 1}
        className={NAV_BUTTON}
      >
        <ChevronLeft className="w-3.5 h-3.5" />
        <span>Previous</span>
      </button>
      <nav className="flex items-center gap-1 bg-[#141a27] p-1 rounded-xl border border-slate-800">
        {STEPS.map((s) => {
          const Icon = s.icon
          const isActive = currentStep === s.id
          return (
            <button
              key={s.id}
              onClick={() => onSelectStep(s.id)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
              <span>{s.label}</span>
            </button>
          )
        })}
      </nav>
      <button
        onClick={() => onSelectStep((currentStep + 1) as StepId)}
        disabled={currentStep === STEPS.length}
        className={NAV_BUTTON}
      >
        <span>Next</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-2">
        <button
          onClick={onOpenSettings}
          title="Studio Settings"
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 transition"
        >
          <Settings className="w-4 h-4 text-indigo-400" />
          <span>Settings</span>
        </button>
      </div>
    </header>
  )
}
