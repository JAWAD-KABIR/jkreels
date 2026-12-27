import React, { useEffect, useRef, useState } from 'react'
import { Bot, Copy, KeyRound } from 'lucide-react'
import { AgentState } from '../types'

const clean = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** Status bar switch for the local agent page (for Muse in Chrome). */
export const AgentAccessButton: React.FC = () => {
  const [state, setState] = useState<AgentState | null>(null)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const boxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    window.jkreels.agent.state().then(setState).catch(() => setState(null))
  }, [])

  useEffect(() => {
    if (!open) return
    const timer = setInterval(() => window.jkreels.agent.state().then(setState).catch(() => {}), 5000)
    const close = (e: MouseEvent): void => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => {
      clearInterval(timer)
      document.removeEventListener('mousedown', close)
    }
  }, [open])

  const run = async (fn: () => Promise<AgentState | void>, done?: string): Promise<void> => {
    setBusy(true)
    setNote(null)
    try {
      const next = await fn()
      if (next) setState(next)
      if (done) setNote(done)
    } catch (err) {
      setNote(clean(err))
    } finally {
      setBusy(false)
    }
  }

  const on = Boolean(state?.running)
  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Let a browser agent use JKReels on this computer"
        className="flex items-center gap-1.5 text-slate-300 hover:text-indigo-300 transition"
      >
        <Bot className={`w-3.5 h-3.5 ${on ? 'text-emerald-400' : 'text-slate-500'}`} />
        <span>Agent: {on ? 'On' : 'Off'}</span>
      </button>
      {open && state && (
        <div className="absolute bottom-7 right-0 z-50 w-80 rounded-xl border border-slate-700 bg-[#121824] p-3 text-[11px] text-slate-200 shadow-2xl space-y-2.5">
          <p className="font-semibold text-white">Agent access</p>
          <p className="text-slate-400">
            Opens a page on this computer only (127.0.0.1) where an agent in Chrome can paste links, start a preset and
            download the finished videos. The app must stay open.
          </p>
          <label className="flex items-center justify-between gap-2">
            <span>{on ? 'On' : 'Off'}</span>
            <input
              type="checkbox"
              checked={on}
              disabled={busy}
              onChange={(e) => void run(() => window.jkreels.agent.setEnabled(e.target.checked))}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>
          {on && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => window.jkreels.agent.copyLink(), 'Link copied. Give it to your agent.')}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" /> Copy agent link
            </button>
          )}
          <label className="flex items-center justify-between gap-2">
            <span>Videos per day (used today: {state.usedToday})</span>
            <input
              type="number"
              min={1}
              max={500}
              defaultValue={state.dailyLimit}
              onBlur={(e) => void run(() => window.jkreels.agent.setDailyLimit(Number(e.target.value)), 'Daily limit saved.')}
              className="w-16 rounded border border-slate-700 bg-[#0a0e17] px-1.5 py-0.5 text-right text-slate-100"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => window.jkreels.agent.newKey(), 'New key made. Old links stop working; copy the link again.')}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:text-white disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" /> Make a new key
          </button>
          {note && <p className="text-amber-300 break-words">{note}</p>}
        </div>
      )}
    </div>
  )
}
