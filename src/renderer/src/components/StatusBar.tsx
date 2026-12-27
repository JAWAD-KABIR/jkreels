import React, { useState } from 'react'
import { Cpu, CheckCircle2, XCircle, RefreshCw, FolderOpen, Layers } from 'lucide-react'
import { BinaryStatus, GpuProbeResult } from '../types'
import { AgentAccessButton } from './AgentAccessButton'

interface StatusBarProps {
  gpuInfo: GpuProbeResult | null
  binaries: BinaryStatus | null
  queueCount: number
  exportsDir: string
  onUpdateYtDlp: () => Promise<void>
}

export const StatusBar: React.FC<StatusBarProps> = ({
  gpuInfo,
  binaries,
  queueCount,
  exportsDir,
  onUpdateYtDlp
}) => {
  const [isUpdatingYtDlp, setIsUpdatingYtDlp] = useState(false)

  const handleUpdate = async () => {
    setIsUpdatingYtDlp(true)
    try {
      await onUpdateYtDlp()
    } finally {
      setIsUpdatingYtDlp(false)
    }
  }

  const handleOpenExports = () => {
    window.jkreels.settings.openFolder('exports')
  }

  const isNvenc = gpuInfo?.encoder === 'h264_nvenc'
  const isQsv = gpuInfo?.encoder === 'h264_qsv'

  return (
    <footer className="h-8 bg-[#0b0f19] border-t border-slate-800/80 px-3 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
      {/* Left: GPU & Encoder Status */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5" title={gpuInfo?.details || 'GPU Hardware Probe'}>
          <div
            className={`w-2 h-2 rounded-full ${
              isNvenc
                ? 'bg-emerald-400 shadow-sm shadow-emerald-500/50'
                : isQsv
                  ? 'bg-blue-400'
                  : 'bg-amber-400'
            }`}
          />
          <span className="font-medium text-slate-300">
            {gpuInfo ? gpuInfo.label : 'Probing GPU...'}
          </span>
          {gpuInfo && (
            <span className="text-[10px] text-slate-500 font-mono">({gpuInfo.encoder})</span>
          )}
        </div>

        <div className="h-3 w-px bg-slate-800" />

        {/* Binary status indicators */}
        <div className="flex items-center gap-3">
          {/* yt-dlp */}
          <div className="flex items-center gap-1">
            <span className="text-slate-400">yt-dlp:</span>
            {binaries?.ytdlp.found ? (
              <span className="text-emerald-400 font-mono text-[10px] flex items-center gap-0.5">
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                {binaries.ytdlp.version || 'OK'}
              </span>
            ) : (
              <span className="text-rose-400 flex items-center gap-0.5">
                <XCircle className="w-3 h-3 text-rose-400" /> Missing
              </span>
            )}
            {binaries?.ytdlp.found && (
              <button
                onClick={handleUpdate}
                disabled={isUpdatingYtDlp}
                title="Run yt-dlp -U"
                className="ml-1 p-0.5 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition disabled:opacity-50"
              >
                <RefreshCw className={`w-2.5 h-2.5 ${isUpdatingYtDlp ? 'animate-spin text-indigo-400' : ''}`} />
              </button>
            )}
          </div>

          {/* ffmpeg */}
          <div className="flex items-center gap-1">
            <span className="text-slate-400">ffmpeg:</span>
            {binaries?.ffmpeg.found ? (
              <span className="text-emerald-400 font-mono text-[10px] flex items-center gap-0.5">
                <CheckCircle2 className="w-3 h-3 text-emerald-400" /> OK
              </span>
            ) : (
              <span className="text-rose-400 flex items-center gap-0.5">
                <XCircle className="w-3 h-3 text-rose-400" /> Missing
              </span>
            )}
          </div>

          {/* ffprobe */}
          <div className="flex items-center gap-1">
            <span className="text-slate-400">ffprobe:</span>
            {binaries?.ffprobe.found ? (
              <span className="text-emerald-400 font-mono text-[10px] flex items-center gap-0.5">
                <CheckCircle2 className="w-3 h-3 text-emerald-400" /> OK
              </span>
            ) : (
              <span className="text-rose-400 flex items-center gap-0.5">
                <XCircle className="w-3 h-3 text-rose-400" /> Missing
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Agent, Queue & Exports Folder */}
      <div className="flex items-center gap-4">
        <AgentAccessButton />

        <div className="h-3 w-px bg-slate-800" />

        <div className="flex items-center gap-1.5 text-slate-300">
          <Layers className="w-3.5 h-3.5 text-indigo-400" />
          <span>
            {queueCount} {queueCount === 1 ? 'project' : 'projects'} in workspace
          </span>
        </div>

        <div className="h-3 w-px bg-slate-800" />

        <button
          onClick={handleOpenExports}
          title="Open Exports folder in Explorer"
          className="flex items-center gap-1.5 text-slate-300 hover:text-indigo-300 transition group"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-400" />
          <span className="font-mono text-[10px] truncate max-w-[200px]">{exportsDir}</span>
        </button>
      </div>
    </footer>
  )
}
