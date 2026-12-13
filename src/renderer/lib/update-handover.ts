import { create } from 'zustand'
import { handoverOutcomesFrom, type HandoverOutcome, type HandoverReason, type HandoverTab } from '../../shared/update-handover'
import { REMOTE_ROUTE_STATES } from '../../shared/remote-machines'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { hasSpawned, onSpawned } from '../ptyTracker'

/**
 * 2.1.3-beta.34 (lane UH; planning #532, the approved update hand-over
 * mockup v1, frames b and c): the restore notice after an app update the
 * user chose Keep running for. Once the restore has brought the tabs back,
 * main says what came of each (update:restoreOutcomes; shared/update-handover.ts),
 * and the notice says it, only when there is something to say: a tab that
 * did not come back running. A notice for frame (b): how many tabs are back,
 * how many kept running, the SSH tabs that start when opened (each with Go
 * to it and why it was not kept), the terminals and the sessions that start
 * when opened; Dismiss and Start the rest. For frame (c), when a session the
 * update kept stopped because its session helper ended while the app was
 * closed: those first, each with Go to it, then the same lines.
 *
 * The mockup's sentences cut to states (#565: a state and 1-3 word actions),
 * every fact and action kept. It reports; it asks nothing the app does by
 * itself (the owner's rule on helper updates: the app re-attaches kept tabs
 * with no step from the user).
 */

export const HANDOVER_WORDS = Object.freeze({
  back: (n: number) => (n === 1 ? '1 tab back' : `${n} tabs back`),
  stopped: (n: number) => (n === 1 ? '1 session stopped in update' : `${n} sessions stopped in update`),
  /** 2.1.3-beta.38 (fix round 1): the same after a crash, where no update was. */
  stoppedAfterCrash: (n: number) => (n === 1 ? '1 session stopped' : `${n} sessions stopped`),
  helperEnded: 'Helper ended while app closed',
  resumes: 'Restarts with conversation',
  kept: (n: number) => `${n} kept running`,
  ssh: (n: number) => (n === 1 ? '1 SSH tab waits for a click' : `${n} SSH tabs wait for a click`),
  terminals: (n: number) => (n === 1 ? '1 terminal starts on open' : `${n} terminals start on open`),
  resume: (n: number) => (n === 1 ? '1 session resumes on open' : `${n} sessions resume on open`),
  goTo: (name: string) => `Go to ${name}`,
  dismiss: 'Dismiss',
  startRest: 'Start the rest',
})

/** Why an SSH tab was not kept, as a state; `sessionEnded` is also the
 *  restore's own probe's (its machine no longer has the session it kept).
 *  2.1.3-beta.38 (the remote cutover, ADR-046): a state a tab's route names
 *  too reads as the route's map words it (REMOTE_ROUTE_STATES): one state,
 *  one wording. */
export const HANDOVER_REASON_WORDS: Readonly<Record<HandoverReason, string>> = Object.freeze({
  notPersistent: 'Not persistent',
  notKeptThere: 'Not kept there',
  notKept: REMOTE_ROUTE_STATES.cleanUpUnread.state,
  configGone: 'Config removed',
  notChecked: REMOTE_ROUTE_STATES.notChecked.state,
  container: 'In a container',
  postConnect: 'Post-connect command',
  sudoPassword: 'Sudo password',
  passwordSignIn: 'Password sign-in',
  windowsShell: 'Windows shell',
  machineNotAdded: REMOTE_ROUTE_STATES.notAdded.state,
  noHelperBuild: REMOTE_ROUTE_STATES.noHelper.state,
  helperUpdateFailed: REMOTE_ROUTE_STATES.oldHelper.state,
  sessionEnded: 'Session ended',
})

/** What the notice reads of a tab (a sessionStore Session is one). */
export type HandoverSession = Pick<Session, 'id' | 'label' | 'customName' | 'sessionType' | 'shellOnly' | 'configId' | 'provider' | 'remoteVia' | 'neverStarted' | 'transient' | 'kind' | 'sshRemoteReattachGone'>

/** The tabs main is asked about: every restored tab, but one that started
 *  nothing before the update (Not started: nothing ran in it to keep), a
 *  transient one (never saved) and the Ask Conductor tab (the app's own). */
export function handoverTabsOf(sessions: ReadonlyArray<HandoverSession>): HandoverTab[] {
  return sessions
    .filter((s) => s.neverStarted !== true && s.transient !== true && s.kind !== 'ask')
    .map((s) => ({
      id: s.id,
      where: s.sessionType === 'ssh' ? 'ssh' as const : 'local' as const,
      terminal: s.shellOnly === true,
      ...(s.configId ? { configId: s.configId } : {}),
      ...(s.provider ? { provider: s.provider } : {}),
      ...(s.sessionType === 'ssh' && s.remoteVia === 'helper' ? { marked: true } : {}),
    }))
}

export interface HandoverRow {
  id: string
  name: string
  state: string
}

/** The notice as drawn. */
export interface HandoverNoticeModel {
  /** `warning` while a session stopped during the update (frame c). */
  tone: 'info' | 'warning'
  title: string
  /** Frame (c): the stopped sessions' one reason line. 2.1.3-beta.38 (fix
   *  round 2): each stop's reason once, in the order first met: its helper
   *  ended (helperEnded), or this start ended it by its own rule (Not kept). */
  reason?: string
  stopped: HandoverRow[]
  kept: number
  ssh: HandoverRow[]
  terminals: number
  resume: number
  /** The tabs Start the rest starts: every one the notice says starts when opened. */
  rest: string[]
}

function nameOf(s: Pick<Session, 'customName' | 'label'>): string {
  return s.customName?.trim() || s.label?.trim() || ''
}

/**
 * The notice for these outcomes, read against the tabs open now: a tab closed
 * since is left out, and an SSH tab its machine kept whose session the
 * restore's probe found gone (sshRemoteReattachGone) starts on open with
 * Session ended. A tab that has started (`started`: the one on screen, which
 * starts at once, and each one opened since, useHandoverNoticeStore.noteStarted)
 * is back and starts on no open; a session of it that stopped in the update is
 * still said. Null when there is nothing to say: every tab came back running,
 * or has been opened. `afterCrash` (2.1.3-beta.38): the restore after a run
 * that did not quit, whose stopped sessions' title names no update.
 */
export function handoverNotice(outcomes: ReadonlyArray<HandoverOutcome>, sessions: ReadonlyArray<HandoverSession>, started: ReadonlySet<string> = new Set(), afterCrash = false): HandoverNoticeModel | null {
  const open = new Map(sessions.map((s) => [s.id, s]))
  const stopped: HandoverRow[] = []
  const reasons = new Set<string>()
  const ssh: HandoverRow[] = []
  const rest: string[] = []
  let kept = 0
  let terminals = 0
  let resume = 0
  let total = 0
  for (const o of outcomes) {
    const s = open.get(o.id)
    if (!s) continue
    total++
    const now = started.has(s.id)
    if (o.outcome === 'kept') {
      kept++
    } else if (o.outcome === 'reattach' && s.sshRemoteReattachGone !== true) {
      kept++
    } else if (o.outcome === 'stopped') {
      stopped.push({ id: s.id, name: nameOf(s), state: HANDOVER_WORDS.resumes })
      reasons.add(o.reason === 'notKept' ? HANDOVER_REASON_WORDS.notKept : HANDOVER_WORDS.helperEnded)
      if (!now) rest.push(s.id)
    } else if (now) {
      // Started already: back, and nothing waits for it.
    } else if (o.outcome === 'reattach' || o.outcome === 'sshWaits') {
      ssh.push({ id: s.id, name: nameOf(s), state: HANDOVER_REASON_WORDS[o.outcome === 'sshWaits' ? o.reason : 'sessionEnded'] })
      rest.push(s.id)
    } else if (o.outcome === 'terminal') {
      terminals++
      rest.push(s.id)
    } else {
      resume++
      rest.push(s.id)
    }
  }
  if (rest.length === 0 && stopped.length === 0) return null
  const warn = stopped.length > 0
  return {
    tone: warn ? 'warning' : 'info',
    title: warn ? (afterCrash ? HANDOVER_WORDS.stoppedAfterCrash(stopped.length) : HANDOVER_WORDS.stopped(stopped.length)) : HANDOVER_WORDS.back(total),
    ...(warn ? { reason: [...reasons].join(' · ') } : {}),
    stopped,
    kept,
    ssh,
    terminals,
    resume,
    rest,
  }
}

/** Main's answer for the restore after an update, and the tabs that have
 *  started (those by the time it came, and each one after: noteStarted). */
export interface HandoverReport {
  outcomes: HandoverOutcome[]
  started: ReadonlySet<string>
  /** 2.1.3-beta.38: the restore after a crash (handoverNotice's `afterCrash`). */
  afterCrash?: true
}

interface HandoverNoticeState {
  /** Kept until dismissed: the notice is drawn from it against the tabs open
   *  now, so the restore's own probe, landing later, still moves a tab. */
  report: HandoverReport | null
  show: (report: HandoverReport) => void
  /** A tab the report names has started (a click on its row, the tab bar,
   *  Start the rest): it is back, and nothing waits for it. */
  noteStarted: (id: string) => void
  dismiss: () => void
}

export const useHandoverNoticeStore = create<HandoverNoticeState>((set) => ({
  report: null,
  show: (report) => set({ report }),
  noteStarted: (id) => set((s) => {
    const r = s.report
    if (!r || r.started.has(id) || !r.outcomes.some((o) => o.id === id)) return s
    return { report: { ...r, started: new Set(r.started).add(id) } }
  }),
  dismiss: () => set({ report: null }),
}))

// The notice reads which tabs have started live: a tab that starts after main
// answered (a Go to, the tab bar, Start the rest) drops out of the lines that
// say it waits. A tab that started stays started, also when its session ends.
onSpawned((id) => useHandoverNoticeStore.getState().noteStarted(id))

/**
 * After the restore that follows an update brought these tabs back
 * (`sessions`, as the store holds them then): ask main what came of each,
 * and put its answer up for the notice, with the tabs started by the time it
 * came (`started`, ptyTracker's hasSpawned). The notice draws only when
 * there is something to say. Never throws: an answer that does not come or
 * does not read shows nothing. `afterCrash` (2.1.3-beta.38): the restore
 * after a run that did not quit (reportCrashRestore, below).
 */
export async function reportUpdateHandover(sessions: ReadonlyArray<HandoverSession>, started: (id: string) => boolean, opts: { afterCrash?: boolean } = {}): Promise<void> {
  const tabs = handoverTabsOf(sessions)
  const ask = window.electronAPI?.update?.restoreOutcomes
  if (tabs.length === 0 || typeof ask !== 'function') return
  try {
    const answer = await ask(tabs)
    const outcomes = handoverOutcomesFrom(answer, new Set(tabs.map((t) => t.id)))
    if (outcomes.length === 0) return
    useHandoverNoticeStore.getState().show({ outcomes, started: new Set(tabs.map((t) => t.id).filter((id) => started(id))), ...(opts.afterCrash === true ? { afterCrash: true as const } : {}) })
  } catch {
    /* nothing said */
  }
}

/**
 * 2.1.3-beta.38 (fix round 1): after a crash, once a restore has landed, main
 * is asked what came of each tab now open, and the restore notice says it: a
 * session the last run held that ended before this start reads stopped,
 * under the crash's title (no update was there). Asked after the live
 * restore (RestoreAfterUpdate's `onRestored`), and after Resume when the
 * startup load named a tab stopped (App's resumeSaved). Never throws: an
 * answer that does not come shows nothing.
 */
export async function reportCrashRestore(): Promise<void> {
  try {
    await reportUpdateHandover(useSessionStore.getState().sessions, hasSpawned, { afterCrash: true })
  } catch {
    /* nothing said */
  }
}
