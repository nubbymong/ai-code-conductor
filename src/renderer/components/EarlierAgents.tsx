import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { EarlierAgentRow, EarlierAgentStatus } from '../../shared/types'
import { stripSpoofableText } from '../../shared/safe-text'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton } from './ui/Dialog'
import { SectionLabel } from './ui/SectionLabel'

/**
 * Earlier agents (2.1.3-beta.39, nothing lost). Cloud agents is retired in
 * 2.1.3, and a user who saved agents with it keeps every one of them: this is
 * the one quiet entry on the Cloud Agents page that shows them, read-only. It is
 * there only when at least one agent was saved, and says its two words and the
 * count. It opens a dialog of the shipped parts: a row is a name, a status word
 * and a date; opening one shows its Prompt, its Output, and its Error when it
 * saved one, with the buttons Copy prompt and Copy output.
 *
 * Display only. Nothing is started, stopped, edited or removed: the component
 * asks main for the list once (when the page is shown) and for one agent's
 * output when its row is opened, and has no store of its own. Names, prompts,
 * outputs and errors are shown with controls and bidi characters turned to
 * spaces, line by line (newlines stay); the buttons copy the saved text exactly.
 * No sentence anywhere: a state, and actions of one to three words.
 */

const STATUS_WORD: Record<EarlierAgentStatus, string> = {
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  stopped: 'Stopped',
}

/** The date as the Machines page writes "Last seen" (utils/machineList.ts): "14 Nov", with its year in another year. */
function dateOf(at: number): string {
  const d = new Date(at)
  if (!Number.isFinite(at) || at <= 0 || !Number.isFinite(d.getTime())) return ''
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString([], sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Saved text as it is drawn: every control and bidi character a space, line by line so the newlines stay, no line cut. */
const shown = (text: string): string =>
  text.split(/\r\n|\r|\n/).map((line) => stripSpoofableText(line, Number.MAX_SAFE_INTEGER)).join('\n')

const TICK = (
  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden data-testid="earlier-agent-copied">
    <path d="M2.5 6.5l2.4 2.4 4.6-5.3" />
  </svg>
)

/** One saved text: its label, then the text in a block. */
function Part({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <SectionLabel>{label}</SectionLabel>
      <pre
        className="font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words select-text px-2.5 py-2 rounded-md max-h-64 overflow-auto"
        style={{ background: 'var(--surface-sunken)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
      >
        {shown(text)}
      </pre>
    </div>
  )
}

function EarlierAgentsDialog({ rows, onClose }: { rows: EarlierAgentRow[]; onClose: () => void }) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  useFocusTrap(panelRef, true, onClose)
  /** The row open, by its place in the list (one at a time). */
  const [open, setOpen] = useState<number | null>(null)
  /** Each opened agent's saved output, by id; kept while the dialog is open, so a row opened again asks for nothing. */
  const [outputs, setOutputs] = useState<Record<string, string>>({})
  const asked = useRef(new Set<string>())
  /** What was just copied: the row's place and which of the two. */
  const [copied, setCopied] = useState<string | null>(null)

  const readOutput = useCallback(async (id: string) => {
    try {
      const output = await window.electronAPI.cloudAgent.getOutput(id)
      setOutputs((o) => ({ ...o, [id]: typeof output === 'string' ? output : '' }))
    } catch {
      /* no output to show: the rest of the row still reads */
    }
  }, [])

  const toggle = (index: number) => {
    setCopied(null)
    if (open === index) { setOpen(null); return }
    setOpen(index)
    const row = rows[index]
    if (row.hasOutput && !asked.current.has(row.id)) {
      asked.current.add(row.id)
      void readOutput(row.id)
    }
  }

  const copy = async (text: string, which: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(which)
    } catch {
      /* clipboard blocked: the text stays on screen to select by hand */
      setCopied(null)
    }
  }

  return (
    <DialogOverlay testId="earlier-agents-overlay">
      <DialogPanel width="w-[640px]" labelledBy={titleId} panelRef={panelRef} testId="earlier-agents-dialog">
        <DialogHeader title="Earlier agents" titleId={titleId} />
        <DialogBody className="flex flex-col gap-0.5" testId="earlier-agents-list">
          {rows.map((row, i) => {
            const isOpen = open === i
            const output = outputs[row.id]
            const date = dateOf(row.at)
            return (
              <div key={`${row.id}:${i}`}>
                <button
                  type="button"
                  onClick={() => toggle(i)}
                  aria-expanded={isOpen}
                  className="w-full h-9 px-3 flex items-center gap-3 text-left rounded-md focus-ring transition-colors hover:bg-[var(--surface-overlay)]"
                  style={isOpen ? { background: 'var(--surface-overlay)' } : undefined}
                  data-testid="earlier-agent-row"
                >
                  <span className="flex-1 min-w-0 truncate text-[12.5px]" style={{ color: 'var(--text-primary)' }}>{shown(row.name)}</span>
                  <span className="shrink-0 text-[11px]" style={{ color: row.status === 'failed' ? 'var(--status-danger)' : 'var(--text-muted)' }}>{STATUS_WORD[row.status] ?? STATUS_WORD.stopped}</span>
                  {date && <span className="shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{date}</span>}
                </button>
                {isOpen && (
                  <div className="px-3 pt-1 pb-3 flex flex-col gap-2.5" data-testid="earlier-agent-detail">
                    {row.prompt !== '' && <Part label="Prompt" text={row.prompt} />}
                    {row.hasOutput && output ? <Part label="Output" text={output} /> : null}
                    {row.error ? <Part label="Error" text={row.error} /> : null}
                    <div className="flex items-center gap-2">
                      {row.prompt !== '' && (
                        <DialogButton onClick={() => void copy(row.prompt, `${i}:prompt`)} testId="earlier-agent-copy-prompt">
                          Copy prompt{copied === `${i}:prompt` ? TICK : null}
                        </DialogButton>
                      )}
                      {row.hasOutput && output ? (
                        <DialogButton onClick={() => void copy(output, `${i}:output`)} testId="earlier-agent-copy-output">
                          Copy output{copied === `${i}:output` ? TICK : null}
                        </DialogButton>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </DialogBody>
        <DialogFooter>
          <DialogButton variant="ghost" onClick={onClose} testId="earlier-agents-close">Close</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

export default function EarlierAgents() {
  const [rows, setRows] = useState<EarlierAgentRow[]>([])
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  // A reading effect: asked for at each show of the page, so the entry is as the
  // saved list is. A list that cannot be read, or an answer that is not a list,
  // is no entry.
  useEffect(() => {
    let alive = true
    void (async () => {
      let list: unknown = []
      try { list = await window.electronAPI.cloudAgent.list() } catch { /* no entry */ }
      if (alive) setRows(Array.isArray(list) ? (list as EarlierAgentRow[]) : [])
    })()
    return () => { alive = false }
  }, [])

  if (rows.length === 0) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-baseline gap-2 h-7 px-2.5 rounded-md text-[12px] font-medium focus-ring transition-colors hover:bg-[var(--surface-overlay)]"
        style={{ color: 'var(--text-secondary)' }}
        data-testid="earlier-agents-open"
      >
        <span>Earlier agents</span>
        <span className="text-[11px] font-normal tabular-nums" style={{ color: 'var(--text-muted)' }} data-testid="earlier-agents-count">{rows.length}</span>
      </button>
      {open && <EarlierAgentsDialog rows={rows} onClose={close} />}
    </>
  )
}
