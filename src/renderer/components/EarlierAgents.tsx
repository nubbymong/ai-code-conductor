import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { EarlierAgentRow, EarlierAgentStatus } from '../../shared/types'
import { stripSpoofableText } from '../../shared/safe-text'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useOnChange } from '../stores/paneOcclusionStore'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton } from './ui/Dialog'
import { PagePortal } from './ui/PagePortal'
import { SectionLabel } from './ui/SectionLabel'

/**
 * Earlier agents (2.1.3-beta.39, nothing lost). Cloud agents is retired in
 * 2.1.3, and a user who saved agents with it keeps every one of them: this is
 * the one quiet entry, in the header of the Orchestration preview page, that
 * shows them, read-only. It is
 * there only when at least one agent was saved, and says its two words and the
 * count. It opens a dialog of the shipped parts: a row is a name, a status word
 * and a date; opening one shows its Prompt, its Output, and its Error when it
 * saved one. Copy prompt and Copy output sit on their block's label line, so
 * each is in view whenever its block's top is; a copy reads Copied for a moment.
 *
 * Display only. Nothing is started, stopped, edited or removed: the component
 * asks main for the list once (when the page is shown) and for one agent's
 * output when its row is opened (again when it is opened again, if the first
 * read failed), and has no store of its own. Names, prompts,
 * outputs and errors are shown with controls and bidi characters turned to
 * spaces, line by line (newlines stay); the buttons copy the saved text exactly.
 * No sentence anywhere: a state, and actions of one to three words.
 */

/** How long a copy reads Copied (BottomBar, SshEndNoticeDialog and TabToast read it for as long). */
const COPIED_MS = 1500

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

/**
 * One saved text: its label line (the label, with the copy button on its right when
 * the text can be copied), then the text in a block. A text that was saved but could
 * not be read shows its note, one or two words, in the block's place.
 */
function Part({ label, text, note, action }: { label: string; text?: string; note?: string; action?: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 h-7" data-testid="earlier-agent-part-head">
        <SectionLabel flush>{label}</SectionLabel>
        {action}
      </div>
      {note ? (
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{note}</div>
      ) : (
        <pre
          className="font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words select-text px-2.5 py-2 rounded-md max-h-64 overflow-auto"
          style={{ background: 'var(--surface-sunken)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
        >
          {shown(text ?? '')}
        </pre>
      )}
    </div>
  )
}

/** A copy button: its own words, Copied for a moment after a copy. A fixed least width, so the words changing moves nothing; announced politely, so a screen reader hears Copied. */
function CopyButton({ words, done, onCopy, testId }: { words: string; done: boolean; onCopy: () => void; testId: string }) {
  return (
    <DialogButton onClick={onCopy} testId={testId} className="min-w-[96px]" aria-live="polite">
      {done ? 'Copied' : words}
    </DialogButton>
  )
}

function EarlierAgentsDialog({ rows, onClose }: { rows: EarlierAgentRow[]; onClose: () => void }) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  useFocusTrap(panelRef, true, onClose)
  /** The row open, by its place in the list (one at a time). The list is read again at each show of the page, so the place may be gone from it: see open. */
  const [openAt, setOpen] = useState<number | null>(null)
  /** The row open, when its place is still in the list: none when a list that came back shorter has left it out. */
  const open = openAt !== null && openAt < rows.length ? openAt : null
  /** Each opened agent's saved output, by id; kept while the dialog is open. Absent: not read yet. null: saved, and could not be read. */
  const [outputs, setOutputs] = useState<Record<string, string | null>>({})
  const asked = useRef(new Set<string>())
  /** What was just copied: the row's place and which of the two. */
  const [copied, setCopied] = useState<string | null>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** The open row's element, brought into view when it opens. */
  const openItem = useRef<HTMLDivElement | null>(null)

  const clearCopied = useCallback(() => {
    if (copiedTimer.current !== null) { clearTimeout(copiedTimer.current); copiedTimer.current = null }
    setCopied(null)
  }, [])
  // Let go when the dialog closes or its page is hidden (the page host lets every effect go): the clock stops, and a Copied that was waiting for it reads the button's own words again.
  useEffect(() => () => { if (copiedTimer.current !== null) { clearTimeout(copiedTimer.current); copiedTimer.current = null; setCopied(null) } }, [])
  // The open row's output as it stands: absent while it is being read, then its text, or null when it could not be read. Another row's late answer is not this one's change.
  const openOutput = open === null ? undefined : outputs[rows[open].id]
  // On the row's own change and when its output settles (the block grows below the fold, with Copy output in it), not at each show of the page: a page shown again does not scroll again.
  useOnChange(() => { if (open !== null) openItem.current?.scrollIntoView?.({ block: 'nearest' }) }, [open, openOutput])

  /** Asked for only for an agent that saved an output, so an empty answer or a failure is a read that did not work: the row asks again when it is opened again. */
  const readOutput = useCallback(async (id: string) => {
    let output: string | null = null
    try {
      const answer = await window.electronAPI.cloudAgent.getOutput(id)
      if (typeof answer === 'string' && answer !== '') output = answer
    } catch {
      /* no output to show: the rest of the row still reads */
    }
    if (output === null) asked.current.delete(id)
    setOutputs((o) => ({ ...o, [id]: output }))
  }, [])

  const toggle = (index: number) => {
    clearCopied()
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
    } catch {
      /* clipboard blocked: the text stays on screen to select by hand */
      clearCopied()
      return
    }
    if (copiedTimer.current !== null) clearTimeout(copiedTimer.current)
    setCopied(which)
    copiedTimer.current = setTimeout(() => { copiedTimer.current = null; setCopied(null) }, COPIED_MS)
  }

  return (
    // Anchored to the top, so a row opening or closing grows the panel downward and moves nothing above it.
    <DialogOverlay testId="earlier-agents-overlay" style={{ alignItems: 'flex-start', paddingTop: '8vh' }}>
      <DialogPanel width="w-[640px]" labelledBy={titleId} panelRef={panelRef} testId="earlier-agents-dialog" style={{ maxHeight: 'calc(92vh - 1rem)' }}>
        <DialogHeader title="Earlier agents" titleId={titleId} />
        <DialogBody className="flex flex-col gap-0.5" testId="earlier-agents-list">
          {rows.map((row, i) => {
            const isOpen = open === i
            const output = outputs[row.id]
            const date = dateOf(row.at)
            const name = shown(row.name)
            return (
              <div key={`${row.id}:${i}`} ref={isOpen ? openItem : undefined} data-testid="earlier-agent-item">
                <button
                  type="button"
                  onClick={() => toggle(i)}
                  aria-expanded={isOpen}
                  className="w-full h-9 px-3 flex items-center gap-3 text-left rounded-md focus-ring transition-colors hover:bg-[var(--surface-overlay)]"
                  style={isOpen ? { background: 'var(--surface-overlay)' } : undefined}
                  data-testid="earlier-agent-row"
                >
                  <span className="flex-1 min-w-0 truncate text-[12.5px]" style={{ color: 'var(--text-primary)' }} title={name}>{name}</span>
                  <span className="shrink-0 w-[68px] text-right text-[11px]" style={{ color: row.status === 'failed' ? 'var(--status-danger)' : 'var(--text-muted)' }}>{STATUS_WORD[row.status] ?? STATUS_WORD.stopped}</span>
                  <span className="shrink-0 min-w-[84px] whitespace-nowrap text-right text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{date}</span>
                </button>
                {isOpen && (
                  <div className="px-3 pt-1 pb-3 flex flex-col gap-1.5" data-testid="earlier-agent-detail">
                    {row.prompt !== '' && (
                      <Part
                        label="Prompt"
                        text={row.prompt}
                        action={<CopyButton words="Copy prompt" done={copied === `${i}:prompt`} onCopy={() => void copy(row.prompt, `${i}:prompt`)} testId="earlier-agent-copy-prompt" />}
                      />
                    )}
                    {row.hasOutput && output === null ? <Part label="Output" note="Not read" /> : null}
                    {row.hasOutput && typeof output === 'string' ? (
                      <Part
                        label="Output"
                        text={output}
                        action={<CopyButton words="Copy output" done={copied === `${i}:output`} onCopy={() => void copy(output, `${i}:output`)} testId="earlier-agent-copy-output" />}
                      />
                    ) : null}
                    {row.error ? <Part label="Error" text={row.error} /> : null}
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
        className="inline-flex items-center h-7 px-2.5 rounded-md text-[12px] font-medium focus-ring transition-colors hover:bg-[var(--surface-overlay)]"
        style={{ color: 'var(--text-secondary)' }}
        data-testid="earlier-agents-open"
      >
        {/* The words and their count share a baseline; the button centres the pair. */}
        <span className="inline-flex items-baseline gap-2">
          <span>Earlier agents</span>
          <span className="text-[11px] font-normal tabular-nums" style={{ color: 'var(--text-muted)' }} data-testid="earlier-agents-count">{rows.length}</span>
        </span>
      </button>
      {/* On the page itself: the Orchestration preview's box is a size container, which would place and clip a fixed dialog and restyle its buttons. */}
      {open && <PagePortal><EarlierAgentsDialog rows={rows} onClose={close} /></PagePortal>}
    </>
  )
}
