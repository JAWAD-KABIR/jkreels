import React, { useState } from 'react'
import {
  Palette,
  Layers,
  Sparkles,
  Sliders,
  Type,
  Eye,
  Check,
  RefreshCw,
  BoxSelect,
  FlipHorizontal,
  Wand2,
  AlertCircle
} from 'lucide-react'
import {
  CaptionStyle,
  CaptionPreset,
  CaptionAnimation,
  CaptionPosition,
  CaptionAlign,
  FONTS,
  FILTERS,
  TEMPLATES,
  TemplateDefinition,
  ProjectItem,
  BackgroundAnalysisProgress
} from '../types'
import { BackgroundProgressBar } from './BackgroundProgressBar'

interface StyleMaskPanelProps {
  project: ProjectItem | null
  onUpdateStyle: (styleUpdates: Partial<CaptionStyle>) => void
  onAutoDetectCaptions: () => Promise<void>
  isDetectingCaptions?: boolean
  progress?: BackgroundAnalysisProgress
  onGoToScript?: () => void
}

type TabType = 'captions' | 'mask' | 'color'

const PRESETS: { id: CaptionPreset; label: string }[] = [
  { id: 'bold', label: 'Bold' },
  { id: 'box', label: 'Box' },
  { id: 'neon', label: 'Neon' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'shadow', label: 'Shadow' },
  { id: 'outline', label: 'Outline' },
  { id: 'pop', label: 'Pop' },
  { id: 'classic', label: 'Classic' }
]

export const StyleMaskPanel: React.FC<StyleMaskPanelProps> = ({
  project,
  onUpdateStyle,
  onAutoDetectCaptions,
  isDetectingCaptions,
  progress,
  onGoToScript
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('captions')
  const [detectError, setDetectError] = useState<string | null>(null)

  if (!project) {
    return (
      <div className="flex flex-col h-full bg-[#0d121c] border-r border-slate-800/80 p-6 items-center justify-center text-center text-slate-500">
        <Palette className="w-8 h-8 stroke-1 text-slate-600 mb-2" />
        <p className="text-xs font-medium text-slate-400">No project selected</p>
        <p className="text-[11px] text-slate-600 mt-1">Select a video project to edit captions and styling.</p>
      </div>
    )
  }

  const style = project.style

  const handleApplyTemplate = (tmpl: TemplateDefinition) => {
    onUpdateStyle({
      template: tmpl.id,
      preset: tmpl.preset,
      font: tmpl.font,
      color: tmpl.color,
      highlight: tmpl.highlight,
      animation: tmpl.animation,
      size: tmpl.size,
      bg: tmpl.bg || style.bg,
      bgOpacity: tmpl.bgOpacity !== undefined ? tmpl.bgOpacity : style.bgOpacity
    })
  }

  const handleDetectClick = async () => {
    setDetectError(null)
    try {
      await onAutoDetectCaptions()
    } catch (err: any) {
      setDetectError(err.message || 'Auto-detection failed')
    }
  }

  const resetRemovalBox = () => {
    onUpdateStyle({
      removal: {
        on: true,
        x: 0.15,
        y: 0.7,
        w: 0.7,
        h: 0.18,
        amount: 24
      }
    })
  }

  return (
    <div className="flex flex-col h-full bg-[#0d121c] border-r border-slate-800/80 overflow-hidden">
      {progress && progress.stage !== 'idle' && (
        <div className="p-3 pb-0">
          <BackgroundProgressBar progress={progress} onGoToScript={onGoToScript} />
        </div>
      )}

      {/* Tab Navigation */}
      <div className="p-2 border-b border-slate-800/80 bg-[#101623] flex items-center gap-1 shrink-0">
        <button
          onClick={() => setActiveTab('captions')}
          className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
            activeTab === 'captions'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>Captions</span>
        </button>

        <button
          onClick={() => setActiveTab('mask')}
          className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
            activeTab === 'mask'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Mask & Blur</span>
        </button>

        <button
          onClick={() => setActiveTab('color')}
          className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
            activeTab === 'color'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          <span>Filter & Text</span>
        </button>
      </div>

      {/* Tab Contents */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs text-slate-300">
        {/* TAB 1: CAPTIONS */}
        {activeTab === 'captions' && (
          <div className="space-y-4">
            {/* Enabled Toggle */}
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#121824] border border-slate-800/80">
              <div>
                <span className="font-semibold text-slate-200 block text-xs">Captions Enabled</span>
                <span className="text-[10px] text-slate-500">Live ASS Subtitles & Preview</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={style.enabled}
                  onChange={(e) => onUpdateStyle({ enabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600" />
              </label>
            </div>

            {/* 12-Template Visual Grid */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block">
                12 One-Tap Templates
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {Object.values(TEMPLATES).map((tmpl: TemplateDefinition) => {
                  const isSelected = style.template === tmpl.id
                  return (
                    <button
                      key={tmpl.id}
                      onClick={() => handleApplyTemplate(tmpl)}
                      className={`p-2 rounded-xl border text-left flex flex-col justify-between transition ${
                        isSelected
                          ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-md shadow-indigo-600/10'
                          : 'bg-[#121824] hover:bg-[#161f2e] border-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-[11px] truncate">{tmpl.name}</span>
                        {isSelected && <Check className="w-3 h-3 text-indigo-400 shrink-0" />}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-3 h-3 rounded-full border border-white/20"
                          style={{ backgroundColor: tmpl.color }}
                        />
                        <span
                          className="w-3 h-3 rounded-full border border-white/20"
                          style={{ backgroundColor: tmpl.highlight }}
                        />
                        <span className="text-[10px] text-slate-400 font-mono">{tmpl.font}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 8 Presets */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block">
                8 Style Presets
              </label>
              <div className="grid grid-cols-4 gap-1">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => onUpdateStyle({ preset: p.id })}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border text-center transition capitalize ${
                      style.preset === p.id
                        ? 'bg-indigo-600 text-white border-indigo-500 font-semibold'
                        : 'bg-[#121824] text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Animation Selector */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block">
                Animation Mode
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(['karaoke', 'word', 'phrase'] as CaptionAnimation[]).map((anim) => (
                  <button
                    key={anim}
                    onClick={() => onUpdateStyle({ animation: anim })}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border text-center transition capitalize ${
                      style.animation === anim
                        ? 'bg-indigo-600 text-white border-indigo-500 font-semibold'
                        : 'bg-[#121824] text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {anim === 'karaoke' ? 'Karaoke (3w)' : anim === 'word' ? 'Word (1w)' : 'Phrase (5w)'}
                  </button>
                ))}
              </div>
            </div>

            {/* Font & Size */}
            <div className="space-y-2 bg-[#121824] p-3 rounded-xl border border-slate-800/80">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">Font Family</label>
                <select
                  value={style.font}
                  onChange={(e) => onUpdateStyle({ font: e.target.value })}
                  className="w-full bg-[#0a0d14] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500 font-sans"
                >
                  {(FONTS as readonly string[]).map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1 pt-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Font Size:</span>
                  <span className="font-mono text-indigo-400 font-semibold">{style.size}px</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={72}
                  value={style.size}
                  onChange={(e) => onUpdateStyle({ size: parseInt(e.target.value, 10) })}
                  className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                />
              </div>
            </div>

            {/* Colors */}
            <div className="space-y-2 bg-[#121824] p-3 rounded-xl border border-slate-800/80">
              <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block">
                Colors & Transparency
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">Text Color</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={style.color}
                      onChange={(e) => onUpdateStyle({ color: e.target.value })}
                      className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-slate-300 uppercase">
                      {style.color}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">Highlight Color</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={style.highlight}
                      onChange={(e) => onUpdateStyle({ highlight: e.target.value })}
                      className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-slate-300 uppercase">
                      {style.highlight}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">Box Background</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={style.bg || '#000000'}
                      onChange={(e) => onUpdateStyle({ bg: e.target.value })}
                      className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-slate-300 uppercase">
                      {style.bg || '#000000'}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Box Opacity:</span>
                    <span className="font-mono text-indigo-400 font-semibold">
                      {Math.round((style.bgOpacity ?? 0.65) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={style.bgOpacity ?? 0.65}
                    onChange={(e) => onUpdateStyle({ bgOpacity: parseFloat(e.target.value) })}
                    className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* Position & Alignment */}
            <div className="space-y-2 bg-[#121824] p-3 rounded-xl border border-slate-800/80">
              <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block">
                Position & Alignment
              </label>
              <div className="grid grid-cols-4 gap-1">
                {(['top', 'middle', 'bottom', 'manual'] as CaptionPosition[]).map((pos) => (
                  <button
                    key={pos}
                    onClick={() => onUpdateStyle({ position: pos })}
                    className={`py-1 px-2 rounded-lg text-[11px] font-medium border text-center transition capitalize ${
                      style.position === pos
                        ? 'bg-indigo-600 text-white border-indigo-500 font-semibold'
                        : 'bg-[#0a0d14] text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {pos === 'manual' ? 'Drag' : pos}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 pt-1">
                {(['left', 'center', 'right'] as CaptionAlign[]).map((align) => (
                  <button
                    key={align}
                    onClick={() => onUpdateStyle({ align })}
                    className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-medium border text-center transition capitalize ${
                      style.align === align
                        ? 'bg-slate-700 text-white border-slate-600 font-semibold'
                        : 'bg-[#0a0d14] text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {align}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MASK & BLUR */}
        {activeTab === 'mask' && (
          <div className="space-y-4">
            {/* 9:16 Background Blur */}
            <div className="space-y-2.5 p-3 rounded-xl bg-[#121824] border border-slate-800/80">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-semibold text-slate-200 block text-xs">
                    9:16 Background Blur
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Fills horizontal 16:9 video into 9:16 portrait
                  </span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={style.blur}
                    onChange={(e) => onUpdateStyle({ blur: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600" />
                </label>
              </div>

              {style.blur && (
                <div className="space-y-2 pt-1 border-t border-slate-800">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Blur Strength:</span>
                      <span className="font-mono text-indigo-400">{style.blurAmount || 24}px</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={60}
                      value={style.blurAmount || 24}
                      onChange={(e) => onUpdateStyle({ blurAmount: parseInt(e.target.value, 10) })}
                      className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Vertical Scale:</span>
                      <span className="font-mono text-indigo-400">
                        {((style.scale || 1) * 100).toFixed(0)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.8}
                      max={1.5}
                      step={0.02}
                      value={style.scale || 1}
                      onChange={(e) => onUpdateStyle({ scale: parseFloat(e.target.value) })}
                      className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Horizontal Mirror Flip */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#121824] border border-slate-800/80">
              <div className="flex items-center gap-2">
                <FlipHorizontal className="w-4 h-4 text-indigo-400" />
                <div>
                  <span className="font-semibold text-slate-200 block text-xs">Horizontal Mirror</span>
                  <span className="text-[10px] text-slate-500">Flip video for algorithm bypass</span>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={style.mirror || false}
                  onChange={(e) => onUpdateStyle({ mirror: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600" />
              </label>
            </div>

            {/* Top & Bottom Split Blur Masks */}
            <div className="space-y-3 p-3 rounded-xl bg-[#121824] border border-slate-800/80">
              <span className="font-semibold text-slate-200 block text-xs">
                Split Blur Masks (Top / Bottom)
              </span>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Top Mask:</span>
                  <span className="font-mono text-indigo-400">
                    {Math.round((style.maskTop || 0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.45}
                  step={0.01}
                  value={style.maskTop || 0}
                  onChange={(e) => onUpdateStyle({ maskTop: parseFloat(e.target.value) })}
                  className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Bottom Mask:</span>
                  <span className="font-mono text-indigo-400">
                    {Math.round((style.maskBottom || 0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.45}
                  step={0.01}
                  value={style.maskBottom || 0}
                  onChange={(e) => onUpdateStyle({ maskBottom: parseFloat(e.target.value) })}
                  className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Mask Blur Radius:</span>
                  <span className="font-mono text-indigo-400">{style.maskBlur || 20}px</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={50}
                  value={style.maskBlur || 20}
                  onChange={(e) => onUpdateStyle({ maskBlur: parseInt(e.target.value, 10) })}
                  className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                />
              </div>
            </div>

            {/* Burned-in Caption Removal Blur Box */}
            <div className="space-y-3 p-3 rounded-xl bg-[#121824] border border-slate-800/80">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-semibold text-slate-200 block text-xs">
                    Burned-in Caption Removal
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Blur out original burned-in watermarks/subtitles
                  </span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={style.removal?.on || false}
                    onChange={(e) =>
                      onUpdateStyle({
                        removal: {
                          ...(style.removal || {
                            x: 0.15,
                            y: 0.7,
                            w: 0.7,
                            h: 0.18,
                            amount: 24
                          }),
                          on: e.target.checked
                        }
                      })
                    }
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600" />
                </label>
              </div>

              {/* AI Detection Button */}
              <button
                onClick={handleDetectClick}
                disabled={isDetectingCaptions}
                className="w-full py-2 px-3 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-md shadow-indigo-600/20 transition disabled:opacity-50"
              >
                <Wand2 className={`w-3.5 h-3.5 ${isDetectingCaptions ? 'animate-spin' : ''}`} />
                <span>{isDetectingCaptions ? 'Scanning Frame with AI...' : 'Auto-Detect Captions (AI)'}</span>
              </button>

              {detectError && (
                <div className="p-2 rounded bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[11px] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{detectError}</span>
                </div>
              )}

              {style.removal?.on && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Removal Blur Strength:</span>
                      <span className="font-mono text-indigo-400">
                        {style.removal?.amount || 24}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={50}
                      value={style.removal?.amount || 24}
                      onChange={(e) =>
                        onUpdateStyle({
                          removal: {
                            ...style.removal!,
                            amount: parseInt(e.target.value, 10)
                          }
                        })
                      }
                      className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] text-slate-500">
                      Tip: Drag & resize box directly on the preview player!
                    </span>
                    <button
                      onClick={resetRemovalBox}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] border border-slate-700"
                    >
                      Reset Box
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: COLOR FILTERS & OVERLAY */}
        {activeTab === 'color' && (
          <div className="space-y-4">
            {/* 12 Color Filters */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block">
                  12 Visual Filters
                </label>
                <span className="font-mono text-[10px] text-indigo-400 capitalize">
                  {style.filter}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {FILTERS.map((f) => {
                  const isSelected = (style.filter || 'none') === f.id
                  return (
                    <button
                      key={f.id}
                      onClick={() => onUpdateStyle({ filter: f.id })}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border text-center transition ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-500 font-semibold shadow-sm'
                          : 'bg-[#121824] text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {f.name}
                    </button>
                  )
                })}
              </div>

              {/* Filter Strength Slider */}
              <div className="p-3 rounded-xl bg-[#121824] border border-slate-800/80 space-y-1 mt-2">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Filter Strength:</span>
                  <span className="font-mono text-indigo-400">
                    {Math.round((style.filterStrength ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={style.filterStrength ?? 1}
                  onChange={(e) => onUpdateStyle({ filterStrength: parseFloat(e.target.value) })}
                  className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                />
              </div>
            </div>

            {/* Static Text Overlay */}
            <div className="space-y-3 p-3 rounded-xl bg-[#121824] border border-slate-800/80">
              <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block">
                Static Text Overlay (Optional)
              </label>

              <textarea
                rows={3}
                value={style.overlay?.text || ''}
                onChange={(e) =>
                  onUpdateStyle({
                    overlay: {
                      ...(style.overlay || {
                        x: 0.5,
                        y: 0.15,
                        size: 28,
                        color: '#FFFFFF',
                        bg: '#000000',
                        bgOpacity: 0.6,
                        align: 'center',
                        font: 'Sora'
                      }),
                      text: e.target.value
                    }
                  })
                }
                placeholder="Add hook title or disclaimer...&#10;Line 2...&#10;Line 3..."
                className="w-full bg-[#0a0d14] border border-slate-800 rounded-lg p-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-indigo-500 font-mono resize-none"
              />

              {style.overlay?.text?.trim() && (
                <div className="space-y-2 pt-1 border-t border-slate-800 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-0.5">Font</label>
                      <select
                        value={style.overlay.font || 'Sora'}
                        onChange={(e) =>
                          onUpdateStyle({
                            overlay: { ...style.overlay!, font: e.target.value }
                          })
                        }
                        className="w-full bg-[#0a0d14] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none"
                      >
                        {(FONTS as readonly string[]).map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>Size:</span>
                        <span className="font-mono text-indigo-400">{style.overlay.size || 28}px</span>
                      </div>
                      <input
                        type="range"
                        min={16}
                        max={48}
                        value={style.overlay.size || 28}
                        onChange={(e) =>
                          onUpdateStyle({
                            overlay: { ...style.overlay!, size: parseInt(e.target.value, 10) }
                          })
                        }
                        className="w-full accent-indigo-500 h-1 bg-slate-800 rounded-lg cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={style.overlay.color || '#FFFFFF'}
                        onChange={(e) =>
                          onUpdateStyle({
                            overlay: { ...style.overlay!, color: e.target.value }
                          })
                        }
                        className="w-6 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                      />
                      <span className="text-[10px] text-slate-400">Text Color</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={style.overlay.bg || '#000000'}
                        onChange={(e) =>
                          onUpdateStyle({
                            overlay: { ...style.overlay!, bg: e.target.value }
                          })
                        }
                        className="w-6 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                      />
                      <span className="text-[10px] text-slate-400">Bg Pill</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
