import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, Check } from 'lucide-react'

interface SavePresetButtonProps {
  existingNames: string[]
  onSave: (name: string) => Promise<void>
}

function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

function normalizeNameKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase()
}

export const SavePresetButton: React.FC<SavePresetButtonProps> = ({ existingNames, onSave }) => {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  const mountedRef = useRef(true)
  const savedTimerRef = useRef<number | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current)
      }
    }
  }, [])

  const existingSet = useMemo(
    () => new Set(existingNames.map((n) => normalizeNameKey(n))),
    [existingNames]
  )

  const normalizedInput = normalizeNameKey(name)
  const isDuplicate = normalizedInput.length > 0 && existingSet.has(normalizedInput)
  const trimmedName = name.trim()

  const handleClose = (): void => {
    if (saving) return
    setOpen(false)
    setName('')
    setError(null)
  }

  const handleSubmit = async (): Promise<void> => {
    if (saving || !trimmedName) return
    setSaving(true)
    setError(null)
    try {
      await onSave(trimmedName)
      if (!mountedRef.current) return
      setOpen(false)
      setName('')
      setSavedNotice(true)
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current)
      }
      savedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setSavedNotice(false)
        }
        savedTimerRef.current = null
      }, 2000)
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError(cleanError(err))
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false)
      }
    }
  }

  if (!open) {
    return (
      <div className="inline-flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setSavedNotice(false)
            setError(null)
            setOpen(true)
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
        >
          <Bookmark className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <span>Save as Preset</span>
        </button>
        {savedNotice && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
            <Check className="h-3.5 w-3.5" />
            Saved
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="inline-flex flex-col gap-1.5 rounded-xl border border-slate-700 bg-[#0a0e17] p-2 text-xs text-slate-100 min-w-0 max-w-full">
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        <input
          type="text"
          autoFocus
          maxLength={60}
          disabled={saving}
          value={name}
          placeholder="Preset name..."
          onChange={(e) => {
            setName(e.target.value)
            if (error) setError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void handleSubmit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              handleClose()
            }
          }}
          className="min-w-[140px] flex-1 rounded-md border border-slate-700 bg-[#121724] px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
        />
        <button
          type="button"
          disabled={saving || !trimmedName}
          onClick={() => void handleSubmit()}
          className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? 'Saving...' : isDuplicate ? 'Replace' : 'Save'}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={handleClose}
          className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
        >
          Cancel
        </button>
      </div>

      {isDuplicate && (
        <p className="text-[10px] text-amber-300 break-words">
          A preset with this name already exists and will be replaced.
        </p>
      )}

      {error && (
        <p className="text-[10px] text-rose-300 break-words whitespace-pre-wrap">{error}</p>
      )}
    </div>
  )
}
