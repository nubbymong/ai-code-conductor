/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5;
 * D1 to D3): the status line's one Restart, on every kind of tab and for
 * every harness, and its warning.
 *
 * - The control: Restart, with its state eased in to the left of the word
 *   (the word never moves): "<up> <Name> update · Restart" while an update
 *   is waiting, "<tick> Told · Restart" once the session was told; Updating
 *   while the install step runs; Restarting until the new start's first
 *   output (RestartWord). Beside it on a tab its machine keeps through the
 *   session helper: Reconnect, the re-attach a Restart did before, under its
 *   true name; and on a tab this computer's session helper holds: Reconnect,
 *   held back while its link is up, live once it is off (HeldReconnect).
 * - Every press opens the warning (RestartWarning): "Restart session", its
 *   chips (the session's state, the update, the machine) and, in the same
 *   row, Pick a conversation (offerPick: a harness whose plain Restart opens
 *   no list, on a tab its machine does not keep; CXF38 part 2,
 *   2.1.3-beta.38, in place of the header's caret): pressed while it is on,
 *   and then the only place that says so (the head says "pick a
 *   conversation" only on a tab with no such choice). Its buttons are Tell
 *   session, Cancel, Restart. Tab stays inside it; Escape and
 *   Cancel go back to the control; a press outside closes it and leaves
 *   the keyboard where that press put it. Nothing restarts until its Restart is pressed, and
 *   nothing restarts by itself, ever. Restart is the danger colour while the
 *   session works.
 * - What Restart does is lib/restartRun.ts; the words and the rules are
 *   lib/restartControl.ts.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Session } from '../stores/sessionStore'
import { useMenuOccludesNativePanes } from '../stores/paneOcclusionStore'
import { RESTART_RAISED_STYLE, RestartWord } from './RestartWord'
import { HeldReconnect, RemoteReconnect } from './RemoteRestartControl'
import { useHeldLinkStore } from '../utils/heldLink'
import { useRestartFlowStore } from '../stores/restartFlowStore'
import { useRestartInput } from '../hooks/useRestartInput'
import { RESTART_WORDS, hasReconnect, restartFace, type WarningChip } from '../lib/restartControl'

const UP_MARK = (
  <svg className="restart-mark restart-mark--up" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M8 13V3.5M3.8 7.6L8 3.4l4.2 4.2" />
  </svg>
)
const TICK_MARK = (
  <svg className="restart-mark restart-mark--tick" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3.2 8.6l3 3 6.4-7.2" />
  </svg>
)

/** The control's look: tinted while an update waits or once told; raised
 *  while it restarts; else the muted ghost, the danger tint under the
 *  pointer. */
function controlStyle(restarting: boolean, adapt: boolean): React.CSSProperties {
  if (restarting) return RESTART_RAISED_STYLE
  if (adapt) return { background: 'color-mix(in srgb, var(--brand) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 42%, transparent)', color: 'var(--brand)' }
  return { background: 'transparent', border: '1px solid transparent', color: 'var(--text-muted)' }
}

export function RestartControl({ session, viaHelper, pillClass }: {
  session: Session
  /** The tab runs through the session helper on its machine now. */
  viaHelper: boolean
  /** The strip's control pill class. */
  pillClass: string
}) {
  const input = useRestartInput(session, viaHelper)
  const { sessionId, kind, restarting, linked, updating, ending, told, warning, update, busyNow, open } = input
  // A tab on this computer the session helper holds (main said its link).
  const heldHere = useHeldLinkStore((s) => !!s.tabs[sessionId])
  const phase = updating ? 'updating' : restarting || ending ? 'restarting' : 'idle'
  const face = restartFace(phase, update, told)
  const btnRef = useRef<HTMLButtonElement>(null)
  const close = useCallback((refocus: boolean) => {
    useRestartFlowStore.getState().closeWarning(sessionId)
    if (refocus) btnRef.current?.focus()
  }, [sessionId])

  const [hover, setHover] = useState(false)
  const base = controlStyle(restarting || ending, face.adapt)
  const style = hover && !restarting && !ending && !face.busy && !face.adapt ? { ...base, background: 'color-mix(in srgb, var(--status-danger) 14%, transparent)', color: 'var(--status-danger)' } : base

  return (
    <span className="flex items-center gap-1 shrink-0" data-strip-restart="">
      {hasReconnect(session, kind, heldHere) && (kind === 'local' ? <HeldReconnect session={session} pillClass={pillClass} /> : <RemoteReconnect session={session} pillClass={pillClass} />)}
      <button
        ref={btnRef}
        onClick={open}
        className={`${pillClass} restart-ctl`}
        style={style}
        onMouseEnter={() => { if (!busyNow()) setHover(true) }}
        onMouseLeave={() => setHover(false)}
        aria-disabled={face.busy || linked || undefined}
        aria-haspopup="dialog"
        aria-expanded={warning && !warning.at ? true : undefined}
        title={RESTART_WORDS.title}
        data-adapt={face.adapt ? '' : undefined}
        data-testid="strip-restart"
      >
        <span className="restart-state" data-on={face.state ? '' : undefined} data-testid="restart-state">
          {face.state && (
            <span className="restart-state-in">
              {face.state.mark === 'up' ? UP_MARK : TICK_MARK}
              <span>{face.state.text}</span>
              <span className="restart-sep" aria-hidden>·</span>
            </span>
          )}
        </span>
        <RestartWord key={sessionId} sessionId={sessionId} busyWord={updating ? RESTART_WORDS.updating : ending ? RESTART_WORDS.restarting : undefined} />
      </button>
      {warning && !warning.at && btnRef.current && <RestartWarning trigger={btnRef.current} {...input.warningProps(close)} />}
    </span>
  )
}

/** The warning (the mockup's .dlg): over the status line, end-aligned to the
 *  control, or beside the session card it was opened on (`beside`), portalled
 *  onto the body so no clip cuts it. */
export function RestartWarning({ trigger, beside = false, pick = false, onPick, chips, focus, canTell, told, danger, onTell, onCancel, onDismiss, onRestart }: {
  trigger: HTMLElement
  /** Opened on a session card: to its right, grown down from its top or up
   *  from its bottom, whichever half of the window it is in. */
  beside?: boolean
  /** Its Restart opens the conversation list: the choice (`onPick`) is
   *  pressed, the one place that says so. */
  pick?: boolean
  /** Given, the warning offers Pick a conversation, pressed while `pick`
   *  is on; a press turns it on or off. */
  onPick?: () => void
  chips: readonly WarningChip[]
  focus: 'tell' | 'restart'
  canTell: boolean
  told: boolean
  danger: boolean
  onTell: () => void
  /** Escape and Cancel: closed, the keyboard back on the control. */
  onCancel: () => void
  /** A press outside: closed, the keyboard left where that press put it. */
  onDismiss: () => void
  onRestart: () => void
}) {
  useMenuOccludesNativePanes(true, { onBody: true })
  const ref = useRef<HTMLDivElement>(null)
  const tellRef = useRef<HTMLButtonElement>(null)
  const restartRef = useRef<HTMLButtonElement>(null)
  const r = trigger.getBoundingClientRect()
  const style: React.CSSProperties = beside
    ? {
      position: 'fixed',
      left: Math.max(8, Math.min(r.right + 8, window.innerWidth - 368)),
      ...(r.top < window.innerHeight / 2 ? { top: Math.max(8, r.top) } : { bottom: Math.max(8, window.innerHeight - r.bottom) }),
    }
    : {
      position: 'fixed',
      right: Math.max(8, window.innerWidth - (r.right + 6)),
      bottom: Math.max(8, window.innerHeight - (r.top - 8)),
    }
  useLayoutEffect(() => {
    ;(focus === 'tell' && tellRef.current ? tellRef.current : restartRef.current)?.focus()
    // Opened once: the button it opens on does not move under the keyboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || trigger.contains(t)) return
      onDismiss()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); return }
      // Tab stays inside the warning, both ways.
      if (e.key !== 'Tab') return
      const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      if (btns.length === 0) return
      e.preventDefault()
      const at = btns.indexOf(document.activeElement as HTMLButtonElement)
      btns[(at + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [trigger, onCancel, onDismiss])
  return createPortal(
    <div ref={ref} role="dialog" aria-modal="false" aria-labelledby="restart-warning-title" className="restart-dlg" style={style} data-testid="restart-warning">
      <div className="restart-dlg-head">
        <div id="restart-warning-title" className="restart-dlg-title">{RESTART_WORDS.title}</div>
      </div>
      <div className="restart-dlg-chips" data-testid="restart-warning-chips">
        {chips.map((c, i) => (
          <span key={i} className="restart-chip" data-kind={c.kind} data-tone={c.tone} data-testid={`restart-chip-${c.kind}`}>
            {c.kind === 'update' && UP_MARK}
            {c.text}
          </span>
        ))}
        {onPick && (
          <button type="button" className="restart-chip restart-choice" aria-pressed={pick} onClick={onPick} data-testid="restart-warning-pick">
            {RESTART_WORDS.pickChoice}
          </button>
        )}
      </div>
      <div className="restart-dlg-btns">
        {canTell && (
          <button ref={tellRef} type="button" className="restart-btn" onClick={onTell} data-testid="restart-warning-tell">
            {told ? RESTART_WORDS.tellAgain : RESTART_WORDS.tell}
          </button>
        )}
        <span className="flex-1" aria-hidden />
        <button type="button" className="restart-btn" onClick={onCancel} data-testid="restart-warning-cancel">
          {RESTART_WORDS.cancel}
        </button>
        <button ref={restartRef} type="button" className="restart-btn restart-btn--go" data-danger={danger ? '' : undefined} onClick={onRestart} data-testid="restart-warning-restart">
          {RESTART_WORDS.restart}
        </button>
      </div>
    </div>,
    document.body,
  )
}
