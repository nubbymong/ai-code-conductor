import React, { useEffect, useMemo, useRef, useState } from 'react'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, useDialogEscape, WINDOW_CLOSE_Z } from './ui/Dialog'
import { useContainFocus } from '../onboarding/contain-focus'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useSessionStore } from '../stores/sessionStore'
import { useActiveStore } from '../stores/activeStore'
import { readSign, SIGN_READ_MS, type SessionSign } from '../lib/sessionSign'
import { NO_WATCH, canTell, isWorking, stepWatch, type RowWatch, type Signs } from '../lib/closeRows'
import { goToSession } from '../lib/goToSession'
import type { HostMachineRef } from '../utils/hostAccounts'
import { sshKeepsRunning, updateKeepQuestion } from '../utils/closeDialogText'
import { NOTHING_KEPT, updateKeepCountsFrom, type UpdateKeepCounts } from '../../shared/update-keep'
import { TAB_WHERE_WORDS, tabHarness, type WhereTab } from '../utils/tabWhere'
import { CHIP_WORDS, HarnessPill, SessionChip, SessionTray, ChipGrid, SummaryCapsule, chipMachine, harnessKey, readTheme } from './SessionChips'
import { SessionRow } from './CloseSessionRow'

/**
 * 2.1.3-beta.32 (lane L15; the dialog uplift; the
 * approved "Notices and dialogs" mockup v1, its v7-nd dialog): Update and
 * restart, and Close the app, with sessions open. The mockup's words only
 * (#565: a state and 1-3 word actions, no sentence): its title (an update's
 * version on its right), one capsule of how many run and how many are kept,
 * the sessions as chips two abreast in a tray (each a card cut down to its
 * harness logo, its session's name and its machine's own name; a kept one
 * ticked at its end: components/SessionChips.tsx), counts by harness and by
 * machine where there are many, and Close all (apart, on the left), Cancel
 * and Keep running (focused). Under Close all every tick fades.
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
/** One of the footer's buttons. Its look is the stylesheet's alone (.kr-btn,
 *  the approved mockup's .btn, with its hover), so it is a plain button and
 *  not a DialogButton, whose variants write their own colours inline. The
 *  Resume sessions window's buttons are these. */
export function KeepRunningButton({ testId, className = '', ...rest }: React.ComponentPropsWithRef<'button'> & { testId: string }) {
  return <button type="button" className={`kr-btn inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors focus-ring h-7 text-xs ${className}`} data-testid={testId} {...rest} />
}

export const KEEP_RUNNING_WORDS = Object.freeze({
  update: 'Update and restart',
  close: 'Close the app',
  running: 'running',
  kept: CHIP_WORDS.kept,
  closeAll: 'Close all',
  cancel: 'Cancel',
  keepRunning: 'Keep running',
  local: CHIP_WORDS.thisComputer,
  terminal: TAB_WHERE_WORDS.terminal,
  sessions: 'Sessions',
  version: 'Version',
})

/** More chips than this: counts by harness and by machine instead. */
export const CHIPS_MAX = 8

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

function counted<T>(items: T[], key: (t: T) => string): Array<[T, number]> {
  const m = new Map<string, [T, number]>()
  for (const t of items) {
    const k = key(t)
    const had = m.get(k)
    m.set(k, had ? [had[0], had[1] + 1] : [t, 1])
  }
  return [...m.values()]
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
  const machineOf = (t: KeepRunningTab): string => chipMachine(t, machines as readonly HostMachineRef[])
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
          <SummaryCapsule
            testId="keep-running-summary"
            parts={[
              { count: open.length, word: KEEP_RUNNING_WORDS.running },
              ...(keptN !== null && keptN > 0 ? [{ count: keptN, word: KEEP_RUNNING_WORDS.kept, kept: true, testId: 'keep-running-kept' }] : []),
            ]}
          />
          <SessionTray testId="keep-running-tray">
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
              <ChipGrid testId="keep-running-chips" label={KEEP_RUNNING_WORDS.sessions}>
                {chipTabs.map((t) => <SessionChip key={t.id} tab={t} machine={machineOf(t)} kept={kept.has(t.id)} quiet={closingAll} theme={theme} />)}
              </ChipGrid>
            )}
          </SessionTray>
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
