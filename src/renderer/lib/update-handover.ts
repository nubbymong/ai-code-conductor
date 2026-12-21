import { create } from 'zustand'
import { handoverOutcomesFrom, type HandoverOutcome, type HandoverReason, type HandoverTab } from '../../shared/update-handover'
import { REMOTE_ROUTE_STATES } from '../../shared/remote-machines'
import { useSessionStore, type Session } from '../stores/sessionStore'

/**
 * 2.1.3-beta.34 (lane UH; the approved update hand-over
 * mockup v1, frame c), cut down in 2.1.3-beta.42 (#825): the notice after an
 * app update the user chose Keep running for, or after a crash. Once the
 * restore has brought the tabs back, main says what came of each
 * (update:restoreOutcomes; shared/update-handover.ts), and the notice says it
 * only when something ENDED: a session the update kept that stopped because its
 * session helper ended while the app was closed, or that this start ended by its
 * own rule: each with Go to it, why it stopped, and that it restarts with its
 * conversation; Dismiss. Every other tab now comes back behind the Restoring cover
 * (lib/restore-run.ts), which says in its own words what did not (No answer, a
 * session waiting for you), so the lines that said a tab waits for a click, and
 * Start the rest, are gone: nothing waits for one.
 *
 * It reports; it asks nothing the app does by itself (the owner's rule on helper
 * updates: the app re-attaches kept tabs with no step from the user).
 */

export const HANDOVER_WORDS = Object.freeze({
  stopped: (n: number) => (n === 1 ? '1 session stopped in update' : `${n} sessions stopped in update`),
  /** 2.1.3-beta.38 (fix round 1): the same after a crash, where no update was. */
  stoppedAfterCrash: (n: number) => (n === 1 ? '1 session stopped' : `${n} sessions stopped`),
  helperEnded: 'Helper ended while app closed',
  resumes: 'Restarts with conversation',
  goTo: (name: string) => `Go to ${name}`,
  dismiss: 'Dismiss',
})

/** Why an SSH tab was not kept, as a state; `sessionEnded` is the update
 *  notice's own question's (main asks the machine's owner of the tries, and
 *  its machine no longer has the session the tab kept).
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
export type HandoverSession = Pick<Session, 'id' | 'label' | 'customName' | 'sessionType' | 'shellOnly' | 'configId' | 'provider' | 'remoteVia' | 'neverStarted' | 'transient' | 'kind'>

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

/** The notice as drawn: only what ended. */
export interface HandoverNoticeModel {
  /** Always the warning tone: a session stopped during the update (frame c). */
  tone: 'warning'
  title: string
  /** The stopped sessions' one reason line. 2.1.3-beta.38 (fix
   *  round 2): each stop's reason once, in the order first met: its helper
   *  ended (helperEnded), or this start ended it by its own rule (Not kept). */
  reason: string
  stopped: HandoverRow[]
}

function nameOf(s: Pick<Session, 'customName' | 'label'>): string {
  return s.customName?.trim() || s.label?.trim() || ''
}

/**
 * The notice for these outcomes, read against the tabs open now: a tab closed
 * since is left out. Null when nothing ended: every tab came back, or is kept
 * (2.1.3-beta.42: a tab that waits for a click is no longer said here, the
 * Restoring cover says what did not come back). `afterCrash` (2.1.3-beta.38):
 * the restore after a run that did not quit, whose stopped sessions' title
 * names no update.
 */
export function handoverNotice(outcomes: ReadonlyArray<HandoverOutcome>, sessions: ReadonlyArray<HandoverSession>, afterCrash = false): HandoverNoticeModel | null {
  const open = new Map(sessions.map((s) => [s.id, s]))
  const stopped: HandoverRow[] = []
  const reasons = new Set<string>()
  for (const o of outcomes) {
    const s = open.get(o.id)
    if (!s || o.outcome !== 'stopped') continue
    stopped.push({ id: s.id, name: nameOf(s), state: HANDOVER_WORDS.resumes })
    reasons.add(o.reason === 'notKept' ? HANDOVER_REASON_WORDS.notKept : HANDOVER_WORDS.helperEnded)
  }
  if (stopped.length === 0) return null
  return {
    tone: 'warning',
    title: afterCrash ? HANDOVER_WORDS.stoppedAfterCrash(stopped.length) : HANDOVER_WORDS.stopped(stopped.length),
    reason: [...reasons].join(' · '),
    stopped,
  }
}

/** Main's answer for the restore after an update. */
export interface HandoverReport {
  outcomes: HandoverOutcome[]
  /** 2.1.3-beta.38: the restore after a crash (handoverNotice's `afterCrash`). */
  afterCrash?: true
}

interface HandoverNoticeState {
  /** Kept until dismissed: the notice is drawn from it against the tabs open now. */
  report: HandoverReport | null
  show: (report: HandoverReport) => void
  dismiss: () => void
}

export const useHandoverNoticeStore = create<HandoverNoticeState>((set) => ({
  report: null,
  show: (report) => set({ report }),
  dismiss: () => set({ report: null }),
}))

/**
 * After the restore that follows an update has brought these tabs back and the
 * run has ended (`sessions`, as the store holds them then): ask main what came
 * of each, and put its answer up for the notice. The notice draws only when
 * something ended. Never throws: an answer that does not come or
 * does not read shows nothing. `afterCrash` (2.1.3-beta.38): the restore
 * after a run that did not quit (reportCrashRestore, below).
 */
export async function reportUpdateHandover(sessions: ReadonlyArray<HandoverSession>, opts: { afterCrash?: boolean } = {}): Promise<void> {
  const tabs = handoverTabsOf(sessions)
  const ask = window.electronAPI?.update?.restoreOutcomes
  if (tabs.length === 0 || typeof ask !== 'function') return
  try {
    const answer = await ask(tabs)
    const outcomes = handoverOutcomesFrom(answer, new Set(tabs.map((t) => t.id)))
    if (outcomes.length === 0) return
    useHandoverNoticeStore.getState().show({ outcomes, ...(opts.afterCrash === true ? { afterCrash: true as const } : {}) })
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
    await reportUpdateHandover(useSessionStore.getState().sessions, { afterCrash: true })
  } catch {
    /* nothing said */
  }
}
