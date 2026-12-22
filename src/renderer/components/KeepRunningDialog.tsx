import React, { useEffect, useMemo, useRef, useState } from 'react'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, useDialogEscape, WINDOW_CLOSE_Z } from './ui/Dialog'
import { ProviderMark } from './sidebar/Badges'
import { TerminalMark } from './TerminalMark'
import { useContainFocus } from '../onboarding/contain-focus'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useSessionStore } from '../stores/sessionStore'
import { useActiveStore } from '../stores/activeStore'
import { useCloseTellStore } from '../stores/closeTellStore'
import { readSign, SIGN_READ_MS, type SessionSign } from '../lib/sessionSign'
import { NO_WATCH, canTell, isWorking, rowChip, stepWatch, type RowWatch, type Signs } from '../lib/closeRows'
import { CLOSE_TELL_WORDS, RESTART_WORDS } from '../lib/restartControl'
import { submitTell } from '../lib/submitTell'
import { waitingName } from '../lib/commandBroadcast'
import { TOAST_WORDS, waitingFor } from '../lib/tab-toast-words'
import { goToSession } from '../lib/goToSession'
import { MACHINE_ACTIONS } from '../../shared/machine-reason-words'
import { tabRunStamp } from './TabToast'
import { getResolvedTheme } from '../hooks/useThemeController'
import type { HostMachineRef } from '../utils/hostAccounts'
import { sshKeepsRunning, updateKeepQuestion } from '../utils/closeDialogText'
import { NOTHING_KEPT, updateKeepCountsFrom, type UpdateKeepCounts } from '../../shared/update-keep'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { TAB_WHERE_WORDS, harnessName, tabHarness, tabMachine, type ChipHarness, type WhereTab } from '../utils/tabWhere'

/**
 * 2.1.3-beta.32 (lane L15; the dialog uplift; the
 * approved "Notices and dialogs" mockup v1, its v7-nd dialog): Update and
 * restart, and Close the app, with sessions open. The mockup's words only
 * (#565: a state and 1-3 word actions, no sentence): its title (an update's
 * version on its right), one capsule of how many run and how many are kept,
 * the sessions as chips two abreast in a tray (each a card cut down to its
 * harness logo, its session's name and its machine's own name; a kept one
 * lit in the session's own colour, with the kept mark), counts by harness
 * and by machine where there are many, and Close all (apart, on the left),
 * Cancel and Keep running (focused). Under Close all every light goes off.
 *
 * QWARN40 (the owner's decision of 18 Dec 2026: "Users should be ending their
 * own sessions gracefully ... We should detect its running and warn the user
 * they should end it first"): a session that is working, or holds background
 * tasks, and that the close would end, is a full-width ROW above the chips: its
 * name and machine, its state chip (the Restart warning's words), Tell session
 * (the approved Restart v2 action: it types "Closing soon: ..." into the
 * session and does nothing else) and Go to tab. Nothing waits on Tell: agents
 * take minutes. The rows are read again every few seconds and on each change of
 * the activity store (lib/sessionSign.ts, never session.status, which nothing
 * sets to working); focus never moves by itself, and nothing proceeds by
 * itself. Close all and Keep running go on at once, rows or no rows: that is
 * "quit anyway", so there is no third button. Round 2: at an update Close all
 * ends the sessions the update would keep too, so those are rows there; each
 * button is tinted only for a working row it would end.
 * Keep running saves the sessions and goes on (what Save sessions did); Close
 * all closes them (Close sessions). A click on the dim does not close it;
 * Escape is Cancel. Its overlay and buttons keep CloseDialog's test ids
 * (close-dialog, -save, -discard, -cancel), which the real-app checks
 * (tests/e2e/remote-app-machine.spec.ts E4) press.
 */

/** A tab as the dialog reads it once, when it opens: the session store's
 *  record (its name, colour, harness and machine; utils/tabWhere.ts). */
export type KeepRunningTab = WhereTab

/** One of the footer's buttons. Its look is the stylesheet's alone (.kr-btn,
 *  the approved mockup's .btn, with its hover), so it is a plain button and
 *  not a DialogButton, whose variants write their own colours inline. */
function KeepRunningButton({ testId, className = '', ...rest }: React.ComponentPropsWithRef<'button'> & { testId: string }) {
  return <button type="button" className={`kr-btn inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors focus-ring h-7 text-xs ${className}`} data-testid={testId} {...rest} />
}

export const KEEP_RUNNING_WORDS = Object.freeze({
  update: 'Update and restart',
  close: 'Close the app',
  running: 'running',
  kept: 'kept',
  closeAll: 'Close all',
  cancel: 'Cancel',
  keepRunning: 'Keep running',
  local: TAB_WHERE_WORDS.local,
  terminal: TAB_WHERE_WORDS.terminal,
  sessions: 'Sessions',
  version: 'Version',
})

/** More chips than this: counts by harness and by machine instead. */
export const CHIPS_MAX = 8

/** A tab's session name: the one the user gave it, else its config's. */
export function tabName(t: KeepRunningTab): string {
  return t.customName?.trim() || t.label?.trim() || ''
}

/** How many of `tabs` an update now keeps running here (main's answer, as
 *  Save sessions read it); a quit keeps none here. Null while asked. */
function useKeptHere(mode: 'close' | 'update', tabs: ReadonlyArray<KeepRunningTab>): UpdateKeepCounts | null {
  const [kept, setKept] = useState<UpdateKeepCounts | null>(mode === 'update' ? null : NOTHING_KEPT)
  useEffect(() => {
    const question = updateKeepQuestion(tabs)
    const ask = window.electronAPI?.update?.sessionsKept
    if (mode !== 'update' || !ask || question.agents.length + question.terminals.length === 0) {
      setKept(NOTHING_KEPT)
      return
    }
    let live = true
    setKept(null)
    Promise.resolve()
      .then(() => ask(question))
      .then((answer) => { if (live) setKept(updateKeepCountsFrom(answer) ?? NOTHING_KEPT) }, () => { if (live) setKept(NOTHING_KEPT) })
    return () => { live = false }
  }, [mode, tabs])
  return kept
}

/** The SSH tabs their machine keeps running: a quit, an update and Close all alike leave them running there. */
function sshKeptIds(tabs: ReadonlyArray<KeepRunningTab>): Set<string> {
  return new Set(tabs.filter((t) => t.sessionType === 'ssh' && sshKeepsRunning(t)).map((t) => t.id))
}

/** Which tabs Keep running keeps: an SSH tab its machine keeps, and here, in
 *  an update, each kind whose every tab main says is kept. */
export function keptTabIds(mode: 'close' | 'update', tabs: ReadonlyArray<KeepRunningTab>, here: UpdateKeepCounts): Set<string> {
  const ids = sshKeptIds(tabs)
  if (mode === 'update') {
    const q = updateKeepQuestion(tabs)
    if (q.agents.length > 0 && here.agents >= q.agents.length) for (const id of q.agents) ids.add(id)
    if (q.terminals.length > 0 && here.terminals >= q.terminals.length) for (const id of q.terminals) ids.add(id)
  }
  return ids
}

/** The kept count: SSH tabs kept there, and those an update keeps here. */
export function keptCount(mode: 'close' | 'update', tabs: ReadonlyArray<KeepRunningTab>, here: UpdateKeepCounts): number {
  const remote = tabs.filter((t) => t.sessionType === 'ssh' && sshKeepsRunning(t)).length
  return remote + (mode === 'update' ? here.agents + here.terminals : 0)
}

/** The tabs a close can list as rows: an agent tab that runs (not Terminal only, not a sign-in or install tab, started). */
const rowable = (t: KeepRunningTab): boolean => !t.shellOnly && !t.transient && !t.neverStarted

/** One reading of every rowable tab, its process read from the session store as it is now; `prev`, the last reading
 *  (a tab whose screen does not read now keeps its last sign: lib/sessionSign.ts readSign). */
function readSigns(tabs: ReadonlyArray<KeepRunningTab>, prev: Signs): Signs {
  const live = useSessionStore.getState().sessions
  const out: Record<string, SessionSign> = {}
  for (const t of tabs) {
    if (!rowable(t)) continue
    const s = live.find((x) => x.id === t.id)
    out[t.id] = readSign({ id: t.id, provider: s?.provider ?? t.provider, neverStarted: s?.neverStarted ?? t.neverStarted, ptyExited: s?.ptyExited }, { prev: prev[t.id] })
  }
  return out
}

/** What the open tabs say now: read once before the first paint, then every SIGN_READ_MS and on each change of the
 *  activity store. A tab in `keptByBoth` (one neither button ends) is never a row. `ready` false (an update's question
 *  to main not answered): no tab is yet a row, as which of them Keep running keeps (the footer's tint) is not known. */
function useRowWatch(tabs: ReadonlyArray<KeepRunningTab>, keptByBoth: ReadonlySet<string>, ready: boolean): RowWatch {
  const eligible = useMemo(() => (id: string) => ready && !keptByBoth.has(id), [ready, keptByBoth])
  const [watch, setWatch] = useState<RowWatch>(() => stepWatch(NO_WATCH, readSigns(tabs, NO_WATCH.signs), eligible))
  // The last reading, which the next one starts from (outside the state, so a read is never made inside an updater).
  const last = useRef(watch.signs)
  useEffect(() => {
    const read = () => {
      const next = readSigns(tabs, last.current)
      last.current = next
      setWatch((prev) => stepWatch(prev, next, eligible))
    }
    read()
    const timer = setInterval(read, SIGN_READ_MS)
    const off = useActiveStore.subscribe(read)
    return () => { clearInterval(timer); off() }
  }, [tabs, eligible])
  return watch
}

/** How long after it opens the dialog still opens on the first Tell session, where its rows come late (an update
 *  waits for main's answer to which sessions it keeps). Later than that the keyboard is the user's. */
const OPEN_WINDOW_MS = 1500

export function TickMark(): React.ReactElement {
  return (
    <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M3.2 8.6l3 3 6.4-7.2" />
    </svg>
  )
}

/** A session the close would end that works or holds background tasks: its name and machine, its state chip, and
 *  Tell session and Go to tab. Tell types the closing heads-up into the session and does nothing else. `kept`: Keep
 *  running keeps it (an update's held session, which Close all ends): said in its title and label and drawn as the kept
 *  chip's mark, with no word of its own. `quiet`: Close all is pointed at or has the keyboard, so the mark fades as the
 *  chip's does (0.28 opacity): Close all ends the session. */
function SessionRow({ tab, machine, kept, quiet, sign, theme, tellRef, autoFocusTell, onGoTo }: {
  tab: KeepRunningTab
  machine: string
  kept: boolean
  quiet: boolean
  sign: SessionSign | undefined
  theme: 'dark' | 'light'
  tellRef?: React.Ref<HTMLButtonElement>
  autoFocusTell: boolean
  onGoTo: () => void
}): React.ReactElement {
  const harness = tabHarness(tab)
  const name = tabName(tab)
  const own = ownColour(tab, theme)
  const chip = rowChip(sign)
  const stamp = useSessionStore((s) => tabRunStamp(s.sessions.find((x) => x.id === tab.id)))
  const told = useCloseTellStore((s) => s.told[tab.id] === stamp)
  /** The row's words after a note that did not go. */
  const [notTold, setNotTold] = useState<string | null>(null)
  // #853: the heads-up waits for a turn to end. A dialog that is cancelled or
  // closes takes it back.
  const [waiting, setWaiting] = useState<string | null>(null)
  const takeBack = useRef<(() => void) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => { live.current = false; if (timer.current) clearTimeout(timer.current); takeBack.current?.(); takeBack.current = null }
  }, [])
  const tell = (): void => {
    // One that waits is not typed again.
    if (takeBack.current) return
    const at = stamp
    void submitTell(tab.id, CLOSE_TELL_WORDS, undefined, (drop) => {
      if (!live.current) return drop()
      takeBack.current = drop
      setNotTold(null)
      setWaiting(waitingFor(waitingName(useSessionStore.getState().sessions, [tab.id])))
    }).then((went) => {
      takeBack.current = null
      if (live.current) setWaiting(null)
      if (went === true) {
        useCloseTellStore.getState().setTold(tab.id, at)
        if (live.current) setNotTold(null)
        return
      }
      if (!live.current) return
      setNotTold(went ? TOAST_WORDS.mayBeSent : RESTART_WORDS.notTold)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => { timer.current = null; if (live.current) setNotTold(null) }, 5000)
    })
  }
  const where = [harnessName(harness), machine, ...(kept ? [KEEP_RUNNING_WORDS.kept] : [])].join(', ')
  return (
    <div
      role="listitem"
      title={name ? `${name}, ${where}` : where}
      aria-label={name ? `${name}, ${where}, ${chip.text}` : `${where}, ${chip.text}`}
      data-testid="keep-running-row"
      data-session-id={tab.id}
      className="relative flex items-center min-w-0 overflow-hidden"
      style={{
        ['--own' as string]: own,
        gap: 8,
        height: 34,
        padding: '0 5px 0 11px',
        borderRadius: 7,
        border: '1px solid color-mix(in srgb, var(--own) 42%, var(--border-strong))',
        background: 'linear-gradient(90deg, var(--own) 0, var(--own) 2.5px, transparent 3.5px) no-repeat, radial-gradient(ellipse 52% 135% at 0% 50%, color-mix(in srgb, var(--own) 23%, transparent) 0%, color-mix(in srgb, var(--own) 10%, transparent) 46%, transparent 100%) no-repeat, color-mix(in srgb, var(--text-primary) 6%, var(--surface-raised))',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,.04), 0 6px 12px -8px rgba(0,0,0,.6)',
      }}
    >
      <HarnessPill harness={harness} />
      {/* Round 2 (the check's MINOR 3): the name keeps 96 px while the machine can give way (its shrink weighs 1000
          times the name's), then shrinks below it; the parts after it never shrink, so Go to tab stays whole in the
          widest row (Not told, idle + N background tasks, Tell session, an SSH machine's name, a scroll bar, and at an
          update the kept mark's 16 px and its gap). The row's title (the name first) and label say the name and
          machine whole. */}
      <span className="truncate text-xs font-semibold" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 0, lineHeight: '18px', color: 'var(--text-primary)' }} data-testid="keep-running-row-name">{name}</span>
      <span className="truncate text-[10.5px]" style={{ flexGrow: 0, flexShrink: 1000, flexBasis: 'auto', minWidth: 0, maxWidth: 84, color: 'var(--text-secondary)' }} data-testid="keep-running-row-machine">{machine}</span>
      {kept && (
        <span role="img" aria-label={KEEP_RUNNING_WORDS.kept} className="shrink-0 grid place-items-center rounded-full" style={{ width: 16, height: 16, color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 15%, transparent)', opacity: quiet ? 0.28 : 1 }} data-testid="keep-running-row-kept">
          <LinkMark />
        </span>
      )}
      <span className="restart-chip shrink-0" data-kind="state" {...(chip.working ? { 'data-tone': 'working' } : {})} data-testid="keep-running-row-state">{chip.text}</span>
      {waiting && (
        <span className="inline-flex items-center shrink-0 text-[10.5px] font-semibold" style={{ color: 'var(--text-secondary)' }} data-testid="keep-running-row-waiting">{waiting}</span>
      )}
      {!waiting && (told || notTold) && (
        <span
          className="inline-flex items-center shrink-0 text-[10.5px] font-semibold"
          style={{ gap: 3, color: notTold ? 'var(--status-danger)' : 'var(--brand)' }}
          {...(notTold ? { 'data-bad': '' } : {})}
          data-testid="keep-running-row-told"
        >
          {!notTold && <TickMark />}
          {notTold ?? RESTART_WORDS.told}
        </span>
      )}
      {canTell(sign) && (
        <button ref={tellRef} type="button" autoFocus={autoFocusTell} className="restart-btn shrink-0" style={{ height: 24, padding: '0 9px', fontSize: 11.5 }} onClick={tell} data-testid="keep-running-row-tell">
          {told ? RESTART_WORDS.tellAgain : RESTART_WORDS.tell}
        </button>
      )}
      <button type="button" className="kr-btn kr-btn--quiet shrink-0 whitespace-nowrap" style={{ height: 24, minWidth: 0, padding: '0 9px', fontSize: 11.5 }} onClick={onGoTo} data-testid="keep-running-row-goto">
        {MACHINE_ACTIONS.goToTab}
      </button>
    </div>
  )
}

function counted<T>(items: T[], key: (t: T) => string): Array<[T, number]> {
  const m = new Map<string, [T, number]>()
  for (const t of items) {
    const k = key(t)
    const had = m.get(k)
    m.set(k, had ? [had[0], had[1] + 1] : [t, 1])
  }
  return [...m.values()]
}

const harnessKey = (h: ChipHarness): string => (h.kind === 'terminal' ? 'terminal' : h.provider)

/** The session's own colour (its identity key, else its legacy colour), the
 *  light a kept chip is lit in. */
export function ownColour(t: KeepRunningTab, theme: 'dark' | 'light'): string {
  return resolveIdentityColor(t.identityColorKey ?? bucketLegacyColorToKey(t.color ?? ''), theme)
}

export function readTheme(): 'dark' | 'light' {
  try { return getResolvedTheme() } catch { return 'dark' }
}

/** The kept mark: the link, the mockup's #i-link. */
function LinkMark({ size = 9 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
      <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </g>
    </svg>
  )
}

/** The flat dark harness pill with its logo in the harness's own colour
 *  (Services R1: no tile, no gradient); `n`: a count beside it. */
export function HarnessPill({ harness, n, quiet = false }: { harness: ChipHarness; n?: number; quiet?: boolean }): React.ReactElement {
  const name = harnessName(harness)
  const label = n === undefined ? name : `${name}, ${n}`
  const tall = n !== undefined
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex items-center shrink-0 rounded-full [&>span]:!bg-transparent"
      style={{ height: tall ? 24 : 18, padding: tall ? '0 12px 0 5px' : '0 2px', gap: 2, background: 'var(--v7-pill-dark, color-mix(in srgb, var(--surface-sunken) 86%, var(--surface-panel)))', opacity: quiet ? 0.54 : 1, transition: 'opacity 300ms cubic-bezier(0.2, 0, 0, 1)' }}
      data-harness={harnessKey(harness)}
    >
      {harness.kind === 'terminal' ? <TerminalMark size={tall ? 18 : 16} /> : <ProviderMark providerId={harness.provider} size={tall ? 18 : 16} />}
      {tall && <b className="text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{n}</b>}
    </span>
  )
}

/** One session: a card cut down to its harness, its name and its machine. */
function SessionChip({ tab, machine, kept, quiet, theme }: { tab: KeepRunningTab; machine: string; kept: boolean; quiet: boolean; theme: 'dark' | 'light' }): React.ReactElement {
  const harness = tabHarness(tab)
  const name = tabName(tab)
  const lit = kept && !quiet
  const where = [harnessName(harness), machine, ...(kept ? [KEEP_RUNNING_WORDS.kept] : [])].join(', ')
  const own = ownColour(tab, theme)
  return (
    <span
      role="listitem"
      title={where}
      aria-label={name ? `${name}, ${where}` : where}
      data-testid="keep-running-chip"
      data-kept={kept ? '' : undefined}
      data-lit={lit ? '' : undefined}
      className="relative flex items-center min-w-0"
      style={{
        ['--own' as string]: own,
        gap: 8,
        height: 30,
        padding: kept ? '0 7px 0 11px' : '0 31px 0 11px',
        borderRadius: 7,
        border: `1px solid ${lit ? 'color-mix(in srgb, var(--own) 42%, var(--border-strong))' : 'color-mix(in srgb, var(--border-strong) 34%, var(--surface-panel))'}`,
        background: lit
          ? 'linear-gradient(90deg, var(--own) 0, var(--own) 2.5px, transparent 3.5px) no-repeat, radial-gradient(ellipse 52% 135% at 0% 50%, color-mix(in srgb, var(--own) 23%, transparent) 0%, color-mix(in srgb, var(--own) 10%, transparent) 46%, transparent 100%) no-repeat, color-mix(in srgb, var(--text-primary) 6%, var(--surface-raised))'
          : 'linear-gradient(90deg, color-mix(in srgb, var(--own) 34%, transparent) 0, color-mix(in srgb, var(--own) 34%, transparent) 2.5px, transparent 3.5px) no-repeat, color-mix(in srgb, var(--surface-raised) 40%, var(--surface-panel))',
        boxShadow: lit ? 'inset 0 1px 0 rgba(255,255,255,.04), 0 6px 12px -8px rgba(0,0,0,.6)' : undefined,
        transition: 'border-color 300ms cubic-bezier(0.2, 0, 0, 1), background 300ms cubic-bezier(0.2, 0, 0, 1)',
      }}
    >
      <HarnessPill harness={harness} quiet={!lit} />
      <span className="flex-1 min-w-0 truncate text-xs font-semibold" style={{ lineHeight: '18px', color: lit ? 'var(--text-primary)' : 'color-mix(in srgb, var(--text-primary) 48%, var(--text-muted))' }} data-testid="keep-running-chip-name">{name}</span>
      <span className="shrink-0 truncate text-[10.5px]" style={{ maxWidth: 92, color: lit ? 'var(--text-secondary)' : 'color-mix(in srgb, var(--text-muted) 80%, var(--surface-panel))' }} data-testid="keep-running-chip-machine">{machine}</span>
      {kept && (
        <span role="img" aria-label={KEEP_RUNNING_WORDS.kept} className="shrink-0 grid place-items-center rounded-full" style={{ width: 16, height: 16, color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 15%, transparent)', opacity: lit ? 1 : 0.28 }} data-testid="keep-running-chip-kept">
          <LinkMark />
        </span>
      )}
    </span>
  )
}

interface KeepRunningDialogProps {
  mode: 'close' | 'update'
  /** The tabs open when it opens; it reads them once. */
  tabs: ReadonlyArray<KeepRunningTab>
  onKeepRunning: () => void
  onCloseAll: () => void
  onCancel: () => void
}

export default function KeepRunningDialog({ mode, tabs, onKeepRunning, onCloseAll, onCancel }: KeepRunningDialogProps) {
  useDialogEscape(onCancel)
  const panelRef = useRef<HTMLDivElement>(null)
  useContainFocus(panelRef, true, { topmost: true })
  useOccludesNativePanes()
  const [open] = useState(tabs)
  const [theme] = useState(readTheme)
  const here = useKeptHere(mode, open)
  const [version, setVersion] = useState<string | null>(null)
  const [closingAll, setClosingAll] = useState(false)
  // The machines' own names, as every surface reads them (hostAccountsStore).
  const machines = useHostAccountsStore((s) => s.machines)
  useEffect(() => {
    if (open.some((t) => t.sessionType === 'ssh')) void useHostAccountsStore.getState().load()
  }, [open])
  useEffect(() => {
    if (mode !== 'update') return
    let live = true
    const get = window.electronAPI?.update?.getVersion
    if (typeof get === 'function') Promise.resolve().then(() => get()).then((v) => { if (live && typeof v === 'string' && v) setVersion(v) }, () => {})
    return () => { live = false }
  }, [mode])
  const kept = useMemo(() => (here ? keptTabIds(mode, open, here) : new Set<string>()), [here, mode, open])
  // What Close all leaves running: only what its machine keeps, at a close and at an update alike. At an update main
  // lets go of nothing for Close all and ends the held sessions at once (update-handlers.ts installAndRestart), so a
  // session Keep running would keep there is still one Close all ends.
  const keptByBoth = useMemo(() => sshKeptIds(open), [open])
  const keptN = here ? keptCount(mode, open, here) : null
  const many = open.length > CHIPS_MAX
  // QWARN40: the sessions this close would end that work or hold background tasks; at an update, also those that
  // only Close all would end (round 2: the orchestrator's decision on the check's MAJOR, D3 kept for a close).
  const watch = useRowWatch(open, keptByBoth, here !== null)
  const rowTabs = open.filter((t) => watch.seen.has(t.id))
  const chipTabs = open.filter((t) => !watch.seen.has(t.id))
  // Each footer button takes the danger tint while a row it would end works: Close all ends every row; Keep running
  // keeps the rows in `kept` (at a close those are none: a row is never a tab its machine keeps).
  const closeAllEndsWork = rowTabs.some((t) => isWorking(watch.signs[t.id]))
  const keepRunningEndsWork = rowTabs.some((t) => !kept.has(t.id) && isWorking(watch.signs[t.id]))
  // Opened with a row already there (a close: the first reading is before the first paint): it opens on that row's Tell session.
  const [openedOnRowAtMount] = useState(rowTabs.length > 0)
  const handledOpening = useRef(openedOnRowAtMount)
  const openedAt = useRef(Date.now())
  const keepRef = useRef<HTMLButtonElement>(null)
  const firstTell = useRef<HTMLButtonElement>(null)
  // Rows that come late (an update's answer from main) still open on the first Tell session, if the keyboard has not been moved.
  useEffect(() => {
    if (rowTabs.length === 0 || handledOpening.current) return
    handledOpening.current = true
    if (Date.now() - openedAt.current <= OPEN_WINDOW_MS && document.activeElement === keepRef.current) firstTell.current?.focus()
  }, [rowTabs.length])
  const machineOf = (t: KeepRunningTab): string => tabMachine(t, machines as readonly HostMachineRef[])
  const title = mode === 'update' ? KEEP_RUNNING_WORDS.update : KEEP_RUNNING_WORDS.close
  return (
    <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} testId="close-dialog">
      <DialogPanel width="w-[540px]" labelledBy="keep-running-title" panelRef={panelRef}>
        <DialogHeader
          titleId="keep-running-title"
          title={title}
          plain
          right={version ? (
            <span title={KEEP_RUNNING_WORDS.version} className="inline-flex items-center shrink-0 rounded-full self-center" style={{ height: 18, padding: '0 8px', fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: 10.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'var(--brand)', background: 'color-mix(in srgb, var(--brand) 15%, transparent)' }} data-testid="keep-running-version">{version}</span>
          ) : undefined}
        />
        <DialogBody className="!pt-0">
          <div className="inline-flex items-stretch rounded-full overflow-hidden whitespace-nowrap" style={{ height: 18, gap: 1, fontSize: 10, fontWeight: 600, letterSpacing: '.01em', fontVariantNumeric: 'tabular-nums' }} data-testid="keep-running-summary">
            <span className="inline-flex items-center" style={{ gap: 4, padding: '0 9px', color: 'var(--text-secondary)', background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)' }}><b style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{open.length}</b> {KEEP_RUNNING_WORDS.running}</span>
            {keptN !== null && keptN > 0 && (
              <span className="inline-flex items-center" style={{ gap: 4, padding: '0 9px 0 8px', color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 14%, transparent)' }} data-testid="keep-running-kept">
                <LinkMark /><b style={{ fontWeight: 700 }}>{keptN}</b> {KEEP_RUNNING_WORDS.kept}
              </span>
            )}
          </div>
          <div className="mt-[11px] rounded-[10px]" style={{ padding: 4, border: '1px solid color-mix(in srgb, var(--border-strong) 72%, var(--surface-panel))', background: 'color-mix(in srgb, var(--surface-panel) 64%, var(--surface-raised))', boxShadow: 'inset 0 1px 2px rgba(0,0,0,.22)' }} data-testid="keep-running-tray">
            {rowTabs.length > 0 && (
              <div role="list" aria-label={KEEP_RUNNING_WORDS.sessions} className="flex flex-col" style={{ gap: 3, maxHeight: 4 * 34 + 3 * 3, overflowY: 'auto', marginBottom: chipTabs.length > 0 || many ? 3 : 0 }} data-testid="keep-running-rows">
                {rowTabs.map((t, i) => (
                  <SessionRow
                    key={t.id}
                    tab={t}
                    machine={machineOf(t)}
                    kept={kept.has(t.id)}
                    quiet={closingAll}
                    sign={watch.signs[t.id]}
                    theme={theme}
                    tellRef={i === 0 ? firstTell : undefined}
                    autoFocusTell={i === 0 && canTell(watch.signs[t.id]) && openedOnRowAtMount}
                    onGoTo={() => { onCancel(); goToSession(t.id) }}
                  />
                ))}
              </div>
            )}
            {many ? (
              <div role="list" aria-label={KEEP_RUNNING_WORDS.sessions} className="flex items-center flex-wrap" style={{ gap: 6, padding: '7px 8px' }} data-testid="keep-running-counts">
                {counted(open.map(tabHarness), harnessKey).map(([h, n]) => (
                  <span key={`h-${harnessKey(h)}`} role="listitem" className="inline-flex"><HarnessPill harness={h} n={n} /></span>
                ))}
                <span aria-hidden="true" style={{ width: 1, height: 14, margin: '0 5px', background: 'var(--border-strong)' }} />
                {counted(open.map(machineOf), (x) => x).map(([name, n]) => (
                  <span key={`m-${name}`} role="listitem" title={`${name}, ${n}`} className="inline-flex items-center rounded-full shrink-0" style={{ gap: 7, height: 24, padding: '0 10px', background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)' }}>
                    <span className="truncate" style={{ maxWidth: 120, fontSize: 10.5, color: 'var(--text-secondary)' }}>{name}</span>
                    <b className="tabular-nums" style={{ fontSize: 12, lineHeight: 1, fontWeight: 700, color: 'var(--text-primary)' }}>{n}</b>
                  </span>
                ))}
              </div>
            ) : chipTabs.length > 0 && (
              <div role="list" aria-label={KEEP_RUNNING_WORDS.sessions} className="grid grid-cols-2" style={{ gap: 3 }} data-testid="keep-running-chips">
                {chipTabs.map((t) => <SessionChip key={t.id} tab={t} machine={machineOf(t)} kept={kept.has(t.id)} quiet={closingAll} theme={theme} />)}
              </div>
            )}
          </div>
        </DialogBody>
        {/* 2.1.3-beta.33 (lane V1, the Fable review of the released beta.32,
            finding 22; the approved "Notices and dialogs" mockup v1, its .btn
            and .btn--go): Close all and Cancel are bordered buttons, Keep
            running an outlined one in the brand colour (styles.css
            .kr-btn); Close all takes the danger tint while it is pointed at
            or has the keyboard. */}
        <DialogFooter plain left={<KeepRunningButton data-danger={closingAll || closeAllEndsWork ? '' : undefined} onClick={onCloseAll} onMouseEnter={() => setClosingAll(true)} onMouseLeave={() => setClosingAll(false)} onFocus={() => setClosingAll(true)} onBlur={() => setClosingAll(false)} testId="close-dialog-discard">{KEEP_RUNNING_WORDS.closeAll}</KeepRunningButton>}>
          <KeepRunningButton onClick={onCancel} testId="close-dialog-cancel">{KEEP_RUNNING_WORDS.cancel}</KeepRunningButton>
          <KeepRunningButton ref={keepRef} className="kr-btn--go" data-danger={keepRunningEndsWork ? '' : undefined} onClick={onKeepRunning} testId="close-dialog-save" autoFocus={!openedOnRowAtMount}>{KEEP_RUNNING_WORDS.keepRunning}</KeepRunningButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
