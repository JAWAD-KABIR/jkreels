import React from 'react'
import { AlertTriangle, RefreshCw, Folder } from 'lucide-react'

interface BannerProps {
  missingBinaries: string[]
  onRescan: () => void
  isScanning?: boolean
}

export const Banner: React.FC<BannerProps> = ({ missingBinaries, onRescan, isScanning }) => {
  if (missingBinaries.length === 0) return null

  return (
    <div className="bg-gradient-to-r from-amber-950/80 via-red-950/60 to-amber-950/80 border-b border-amber-600/40 px-4 py-2.5 flex items-center justify-between text-xs text-amber-200">
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
        <div>
          <span className="font-semibold text-amber-300">Missing Local Binaries: </span>
          <span>
            Please drop <code className="bg-black/40 px-1.5 py-0.5 rounded text-amber-100 font-mono text-[11px]">{missingBinaries.join(', ')}</code> into the{' '}
            <code className="bg-black/40 px-1.5 py-0.5 rounded text-amber-100 font-mono text-[11px]">./bin</code> folder or ensure they are present in system PATH.
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={onRescan}
          disabled={isScanning}
          className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-500 text-white font-medium px-2.5 py-1 rounded text-xs transition disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${isScanning ? 'animate-spin' : ''}`} />
          <span>Rescan Binaries</span>
        </button>
      </div>
    </div>
  )
}
