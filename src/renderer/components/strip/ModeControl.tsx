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
// mode until the session says the new one. What was picked, and whether an
// answer still counts, is the member's (its record of the latest pick).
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
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const modes = control?.modes(session) ?? []
  if (!control || modes.length === 0) return null
  const now = control.current(session)

  /** What the record takes of an answer to line pick `n`, read from the record as it then is. False: a later pick stands,
   *  and nothing of this answer is said or followed. */
  const take = (answer: (rec: Session) => Partial<Session> | null): boolean => {
    const rec = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    const patch = rec ? answer(rec) : null
    if (patch) updateSession(session.id, patch)
    return patch !== null
  }
  const say: typeof onNote = (note, stays) => { if (mounted.current) onNote(note, stays) }
  /** Hand `what` to the harness's door: `answer` takes whether it was typed, `waits` that it waits for the turn. */
  const send = (what: ModelSend, answer: (s: ModelSent) => void, waits: (note: string) => void) => {
    let returned = false
    let early: string | null = null
    const sent = control.send(session, what, (note) => { if (returned) waits(note); else early = note })
    returned = true
    if (!isPromise(sent)) { answer(sent); return }
    if (early === null) say(null); else waits(early)
    void sent.then(answer, () => {})
  }
  const apply = (answer: ModeApply<Partial<Session>>) => {
    switch (answer.kind) {
      case 'line': {
        const { pick, then, note } = answer
        updateSession(session.id, answer.before)
        const waits = (n: string) => { if (take((rec) => control.waiting(rec, pick))) say(n, true) }
        const type = (line: string, next?: string) => send({ kind: 'line', line }, (s) => {
          // With no pill there to say it, the reason is kept with the pick.
          const unseen = !s.typed && !mounted.current ? s.reason ?? undefined : undefined
          if (!take((rec) => control.answered(rec, pick, s.typed, next !== undefined, unseen))) return
          if (!s.typed) { say(s.reason); return }
          // A second line follows the first where the first was typed, the tab shown or not: the pick is the session's.
          if (next !== undefined) type(next); else say(note ?? null)
        }, waits)
        type(answer.line, then)
        return
      }
      case 'picker':
        if (answer.before) updateSession(session.id, answer.before)
        send({ kind: 'picker' }, (s) => say(s.typed ? null : s.reason), (n) => say(n, true))
        return
      case 'nextStart': updateSession(session.id, answer.save); say(null); return
      case 'refused': say(answer.why)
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
      {now.restart && <PillNote text={RESTART_TO_APPLY} testId="strip-mode-note" />}
      {now.notSent && <PillNote text={now.notSent} testId="strip-mode-why" />}
      {open && pill && <ItemMenu label="Permissions" at={pill} testId="mode-menu" items={modeMenu(modes, now, (id) => apply(control.apply(session, id)))} onClose={() => setOpen(false)} />}
    </>
  )
}
