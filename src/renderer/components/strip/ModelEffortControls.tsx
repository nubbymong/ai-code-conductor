// The status strip's Model and Effort controls (2.1.3-beta.38, lane PICKM38;
// ADR-053): two controls on every harness's bar, each a menu on the one menu
// part (ui/ItemMenu.tsx), fed by one member of the harness's descriptor
// (RendererProviderDescriptor.modelControl, shared/providers/model-control.ts).
// Nothing here knows a harness: its rows, its levels, the line a pick types or
// where a pick is saved are the member's. A harness without the member shows
// neither control.
//
// Mounted once in SessionStatusStrip.tsx, keyed by the session's view
// (sessionViewKey), so nothing it holds crosses tabs. What each control shows,
// and each tick, is read from the session's record; nothing is claimed: after
// a line is typed the control shows what the harness next reports, never the
// pick.
import React, { useEffect, useRef, useState } from 'react'
import { ItemMenu, type MenuEntry, type MenuItem } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'
import { tryGetRendererProvider } from '../../providers/core'
import { DEFAULT_PROVIDER_ID } from '../../../shared/providers'
import { useRegistryStore } from '../../stores/registryStore'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { sessionServedModels } from '../../utils/accountChip'
import { registryForAccount } from '../../../shared/model-registry'
import { useSessionStore, type Session, type SessionModelControl } from '../../stores/sessionStore'
import { useSettingsStore, DEFAULT_STATUS_LINE } from '../../stores/settingsStore'
import { DEFAULT_CHOICE, type LevelChoice, type ModelApply, type ModelChoice, type ModelReading, type ModelSend, type ModelSent } from '../../../shared/providers/model-control'
import { STRIP_CONTROL_PILL_CLASS } from '../session-strip-layout'
import { PILL_STYLE, PillNote, RESTART_TO_APPLY } from './stripParts'

/** The fold of the Model menu that holds the older versions. */
export const MORE_VERSIONS = 'More versions'
/** The Effort control's hover on a model that runs no level. */
export const NOT_ON_THIS_MODEL = 'Not on this model'

/** One row of either menu: ticked when it is the one `ticked` names. */
function row(prefix: 'model' | 'effort', id: string, label: string, ticked: boolean, pick: (id: string) => void, end?: string): MenuItem {
  return { id: `${prefix}-${id}`, label, tick: ticked, run: () => pick(id), ...(end ? { end } : {}), testId: prefix === 'model' ? 'model-menu-item' : 'effort-menu-item', attrs: { value: id } }
}

/** 15 the Model menu: Default first while the choice is for the next start,
 *  then the rows that are not older, in the harness's order, then one fold,
 *  More versions, holding the older rows in the harness's order (none when
 *  there is none), open at first when the model ticked is in it. One tick:
 *  the first row in this order that is the model the record reads. */
export function modelMenu(rows: readonly ModelChoice[], now: ModelReading, pick: (id: string) => void): MenuEntry[] {
  let ticked = false
  const tick = (id: string): boolean => {
    if (ticked || now.model === null || id !== now.model) return false
    ticked = true
    return true
  }
  const top: MenuEntry[] = []
  if (now.byDefault) top.push(row('model', DEFAULT_CHOICE, MENU_WORDS.default, tick(DEFAULT_CHOICE), pick))
  for (const r of rows) if (!r.older) top.push(row('model', r.id, r.label, tick(r.id), pick, r.end))
  const older = rows.filter((r) => r.older)
  if (older.length === 0) return top
  const inFold = older.map((r) => row('model', r.id, r.label, tick(r.id), pick, r.end))
  const open = inFold.some((e) => e.tick === true)
  return [...top, { id: 'model-more', label: MORE_VERSIONS, sub: inFold, ...(open ? { open: true } : {}), testId: 'model-menu-more' }]
}

/** 42 the Effort menu: Default first while the choice is for the next start,
 *  then only the levels the model runs, lightest first; the level the record
 *  reads ticked. A level read that is none of them has a row of its own, by
 *  its name (#881: the bar never shows what the menu lacks), and a mode stands
 *  last, under a line. */
export function effortMenu(levels: readonly LevelChoice[], now: ModelReading, pick: (id: string) => void): MenuEntry[] {
  let ticked = false
  const tick = (id: string): boolean => {
    if (ticked || now.level === null || id !== now.level) return false
    ticked = true
    return true
  }
  const out: MenuEntry[] = []
  if (now.byDefault) out.push(row('effort', DEFAULT_CHOICE, MENU_WORDS.default, tick(DEFAULT_CHOICE), pick))
  for (const l of levels) if (!l.mode) out.push(row('effort', l.id, l.label, tick(l.id), pick))
  const read = now.level
  if (read && read !== DEFAULT_CHOICE && !levels.some((l) => l.id === read)) out.push(row('effort', read, read, true, () => {}))
  const modes = levels.filter((l) => l.mode)
  if (modes.length > 0) out.push({ kind: 'rule', id: 'effort-modes' }, ...modes.map((l) => ({ ...row('effort', l.id, l.label, tick(l.id), pick), ...(l.tip ? { hover: l.tip } : {}) })))
  return out
}

const isPromise = (v: ModelSent | Promise<ModelSent>): v is Promise<ModelSent> => typeof (v as Promise<ModelSent>)?.then === 'function'

/**
 * The two controls of `session`'s strip. `onNote` says why a pick was not
 * typed (the typing door's own reason, or a refusal's state), in the strip's
 * one note; null clears it. `stays`: the pick waits for the CLI's turn to end
 * (#853), and the note lasts until its answer.
 */
export function ModelEffortControls({ session, onNote }: { session: Session; onNote: (note: string | null, stays?: boolean) => void }) {
  // Written over the session's record (SessionModelControl); the provider
  // core holds it with its record left open, and this hands it that record.
  const control = tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)?.modelControl as SessionModelControl | undefined
  // 2.1.3-beta.44: the menu offers what this session's account is served.
  const served = useProviderAccountsStore((s) => sessionServedModels(session.provider ?? DEFAULT_PROVIDER_ID, session, s.snapshot))
  const registry = registryForAccount(useRegistryStore((s) => s.registry), served)
  const updateSession = useSessionStore((s) => s.updateSession)
  const showEffort = useSettingsStore((s) => (s.settings.statusLine ?? DEFAULT_STATUS_LINE).showEffort !== false)
  const [open, setOpen] = useState<'model' | 'effort' | null>(null)
  const [modelPill, setModelPill] = useState<HTMLButtonElement | null>(null)
  const [effortPill, setEffortPill] = useState<HTMLButtonElement | null>(null)
  // A choice saved for the next start: its note stays until the session's
  // view is mounted again (its Restart).
  const [saved, setSaved] = useState(false)
  // A typed line's pending Enter (a harness that presses it later): dropped
  // when this view goes, so the next run never receives it.
  const pending = useRef<(() => void) | null>(null)
  const mounted = useRef(true)
  // #853: a later pick takes over the note from one still in hand.
  const picks = useRef(0)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; pending.current?.(); pending.current = null }
  }, [])
  if (!control) return null

  const now = control.current(registry, session)
  const levels = control.levels(registry, session)
  const noLevel = levels.length === 0

  /** Hand `what` to the harness's door; `typed` runs once it was typed. */
  const send = (what: ModelSend, typed?: () => void) => {
    const pick = ++picks.current
    const latest = () => mounted.current && pick === picks.current
    const settle = (s: ModelSent) => {
      if (!mounted.current) return
      if (s.typed) { pending.current = s.cancel ?? null; typed?.() }
      if (latest()) onNote(s.typed ? null : s.reason)
    }
    // A door may say it waits before it returns: that word is kept for after.
    let returned = false
    let early: string | null = null
    const sent = control.send(session, what, (note) => { if (!returned) early = note; else if (latest()) onNote(note, true) })
    returned = true
    if (isPromise(sent)) { onNote(early, early !== null); void sent.then(settle, () => {}) } else settle(sent)
  }
  const apply = (answer: ModelApply<Partial<Session>>) => {
    switch (answer.kind) {
      case 'line': send({ kind: 'line', line: answer.line }, answer.keep ? () => updateSession(session.id, answer.keep!) : undefined); return
      case 'picker': send({ kind: 'picker' }); return
      case 'nextStart': updateSession(session.id, answer.save); setSaved(true); onNote(null); return
      case 'refused': onNote(answer.why)
    }
  }
  const press = (which: 'model' | 'effort') => {
    if (which === 'effort' && noLevel) return
    if (now.picker) { setOpen(null); send({ kind: 'picker' }); return }
    setOpen(open === which ? null : which)
  }

  const modelLabel = now.name ?? 'Model'
  const levelShown = showEffort && now.level !== null && now.level !== DEFAULT_CHOICE ? (levels.find((l) => l.id === now.level)?.label || now.level) : null
  const hover = (on: boolean, read: boolean) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.style.background = on ? 'var(--surface-overlay)' : 'var(--surface-raised)'
    e.currentTarget.style.color = on ? 'var(--text-primary)' : read ? 'var(--text-secondary)' : 'var(--text-muted)'
  }
  return (
    <>
      <button
        ref={setModelPill}
        type="button"
        onClick={() => press('model')}
        aria-haspopup="menu"
        aria-expanded={open === 'model'}
        aria-label="Model"
        title="Model"
        className={`${STRIP_CONTROL_PILL_CLASS} shrink-0`}
        style={{ ...PILL_STYLE, color: now.name ? 'var(--text-secondary)' : 'var(--text-muted)' }}
        onMouseEnter={hover(true, !!now.name)}
        onMouseLeave={hover(false, !!now.name)}
        data-testid="strip-model"
      >
        {modelLabel}
      </button>
      <button
        ref={setEffortPill}
        type="button"
        onClick={() => press('effort')}
        aria-haspopup="menu"
        aria-expanded={open === 'effort'}
        aria-disabled={noLevel ? 'true' : undefined}
        aria-label="Effort"
        title={noLevel ? NOT_ON_THIS_MODEL : 'Effort'}
        className={`${STRIP_CONTROL_PILL_CLASS} shrink-0`}
        style={{ ...PILL_STYLE, color: levelShown ? 'var(--text-secondary)' : 'var(--text-muted)', ...(noLevel ? { opacity: 0.4, cursor: 'default' } : {}) }}
        onMouseEnter={noLevel ? undefined : hover(true, !!levelShown)}
        onMouseLeave={noLevel ? undefined : hover(false, !!levelShown)}
        data-testid="strip-effort"
      >
        {levelShown ?? 'Effort'}
      </button>
      {saved && <PillNote text={RESTART_TO_APPLY} testId="strip-model-note" />}
      {open === 'model' && modelPill && (
        <ItemMenu
          label="Model"
          at={modelPill}
          testId="model-menu"
          items={modelMenu(control.models(registry, session), now, (id) => apply(control.applyModel(registry, session, id)))}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'effort' && effortPill && (
        <ItemMenu
          label="Effort"
          at={effortPill}
          testId="effort-menu"
          items={effortMenu(levels, now, (id) => apply(control.applyLevel(registry, session, id)))}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
