// The status strip's mode pill (2.1.3-beta.42, #847): what the session may do,
// and a way to change it, on the one menu part (ui/ItemMenu.tsx), fed by one
// member of the harness's descriptor (RendererProviderDescriptor.modeControl,
// shared/providers/mode-control.ts). Nothing here knows a harness: the modes,
// the reading, the line a pick types and when a pick is saved are the
// member's. A harness without the member, or with no mode for the session,
// shows no pill.
//
// Mounted once in SessionStatusStrip.tsx, keyed by the session's view. The
// pill shows what the member reads; after a line is typed it keeps the old
// mode until the session says the new one.
import React, { useEffect, useRef, useState } from 'react'
import { ItemMenu, type MenuEntry } from '../ui/ItemMenu'
import { tryGetRendererProvider } from '../../providers/core'
import { DEFAULT_PROVIDER_ID } from '../../../shared/providers'
import { useSessionStore, type Session, type SessionModeControl } from '../../stores/sessionStore'
import type { ModeApply, ModeChoice, ModeReading } from '../../../shared/providers/mode-control'
import type { ModelSend, ModelSent } from '../../../shared/providers/model-control'
import { STRIP_CONTROL_PILL_CLASS } from '../session-strip-layout'
import { PILL_STYLE, PillNote, RESTART_TO_APPLY } from './stripParts'

const isPromise = (v: ModelSent | Promise<ModelSent>): v is Promise<ModelSent> => typeof (v as Promise<ModelSent>)?.then === 'function'

/** The pill's menu: a row for each mode, the one the session runs ticked, one that asks nothing in red. */
export function modeMenu(modes: readonly ModeChoice[], now: ModeReading, pick: (id: string) => void): MenuEntry[] {
  return modes.map((m) => ({
    id: `mode-${m.id}`,
    label: m.label,
    tick: now.id === m.id,
    run: () => pick(m.id),
    hover: m.hint,
    ...(m.tone === 'danger' ? { red: true } : {}),
    testId: 'mode-menu-item',
    attrs: { value: m.id },
  }))
}

export function ModeControl({ session, onNote }: { session: Session; onNote: (note: string | null, stays?: boolean) => void }) {
  // Written over the session's record (SessionModeControl); the provider core holds it with its record left open.
  const control = tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)?.modeControl as SessionModeControl | undefined
  const updateSession = useSessionStore((s) => s.updateSession)
  const [open, setOpen] = useState(false)
  const [pill, setPill] = useState<HTMLButtonElement | null>(null)
  // A choice saved for the next start of a session that is not running: its note stays until the view is mounted again.
  const [saved, setSaved] = useState(false)
  const mounted = useRef(true)
  const picks = useRef(0)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const modes = control?.modes(session) ?? []
  if (!control || modes.length === 0) return null
  const now = control.current(session)

  /** Hand `what` to the harness's door; `typed` runs once it was typed. */
  const send = (what: ModelSend, done: (typed: boolean) => void, said?: string) => {
    const pick = ++picks.current
    const latest = () => mounted.current && pick === picks.current
    const settle = (s: ModelSent) => {
      done(s.typed)
      if (latest()) onNote(s.typed ? said ?? null : s.reason)
    }
    let returned = false
    let early: string | null = null
    const sent = control.send(session, what, (note) => { if (!returned) early = note; else if (latest()) onNote(note, true) })
    returned = true
    if (isPromise(sent)) { onNote(early, early !== null); void sent.then(settle, () => {}) } else settle(sent)
  }
  const apply = (answer: ModeApply<Partial<Session>>) => {
    switch (answer.kind) {
      case 'line': {
        updateSession(session.id, { ...answer.before, modeAsked: answer.asked })
        send({ kind: 'line', line: answer.line }, (typed) => {
          if (!typed) { updateSession(session.id, { modeAsked: undefined }); return }
          if (answer.keep) updateSession(session.id, answer.keep)
          // The second line's refusal is said; what was asked is then not on its way.
          if (answer.then !== undefined && mounted.current) send({ kind: 'line', line: answer.then }, (second) => { if (!second) updateSession(session.id, { modeAsked: undefined }) }, answer.note)
        }, answer.then === undefined ? answer.note : undefined)
        return
      }
      case 'picker': send({ kind: 'picker' }, () => {}); return
      case 'nextStart': updateSession(session.id, answer.save); setSaved(true); onNote(null); return
      case 'refused': onNote(answer.why)
    }
  }

  return (
    <>
      <button
        ref={setPill}
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Permissions"
        title={now.title}
        className={`${STRIP_CONTROL_PILL_CLASS} shrink-0`}
        style={{ ...PILL_STYLE, ...(now.tone === 'danger' ? { color: 'var(--status-danger)' } : {}) }}
        data-testid="strip-mode"
      >
        {now.label}
      </button>
      {(saved || now.restart) && <PillNote text={RESTART_TO_APPLY} testId="strip-mode-note" />}
      {open && pill && <ItemMenu label="Permissions" at={pill} testId="mode-menu" items={modeMenu(modes, now, (id) => apply(control.apply(session, id)))} onClose={() => setOpen(false)} />}
    </>
  )
}
