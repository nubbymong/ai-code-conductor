/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D1, D4, D5): what
 * the warning's Restart (and Tell session) does.
 *
 * The restart is a real one on every kind of tab (lib/restartControl.ts
 * RestartTabKind): the harness ends where it runs and starts again on the
 * same conversation.
 * - On this computer (node-pty, or held by the local session helper), and
 *   an SSH tab on the usual path (its program ends with its link): the tab's
 *   Restart (useRestartSession restartSessionNow).
 * - An SSH tab under tmux on its machine: the tmux session there is ended
 *   first, and the restart waits until that end has finished (ssh:endRemote,
 *   its result read as every End's is), so the start that follows launches
 *   the program again (on its conversation: it had reached the program, so
 *   it continues) rather than attaching to it, and no late end can kill the
 *   new run or remove the files it just pushed. Meanwhile the control reads
 *   Restarting and takes no press. An end that did not finish restarts
 *   nothing and says Not restarted. The tab is read again after the end: one
 *   closed while it ran restarts nothing and says nothing (a start would
 *   bring the closed tab back).
 * - A tab through the session helper on its machine: main is told to end the
 *   program there at the kill (lib/remoteProgramRestart.ts
 *   restartProgramOnMachine), so the start launches it again on the tab's
 *   conversation rather than attaching to the session the machine keeps.
 *
 * With an update waiting that must be installed first, the install step runs
 * where the session runs (program-update:run: main runs the harness's own
 * updater on this computer, or on the machine through its session helper),
 * while the terminal stays live and an info toast says "Updating <Name>".
 * Only once it passed does the restart run. A failed one ends nothing: the
 * toast says "Update failed" and why in the machine's own words, with Retry
 * and a More menu ("Restart without update", "Copy line", "Dismiss").
 * Retry and "Restart without update" go at once while the session is idle,
 * and through the same warning while it works or runs background tasks
 * (the latter's warning brings no update).
 * Where the session must end before its install (a program the system keeps
 * locked while it runs), it is ended first, and started again either way.
 */
import { useSessionStore, type Session } from '../stores/sessionStore'
import { usePasteHintStore, type TabNoticeInput } from '../stores/pasteHintStore'
import { useRestartFlowStore } from '../stores/restartFlowStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { markRestarting, useTabLinkStore } from '../stores/tabLinkStore'
import { restartSessionNow } from '../hooks/useRestartSession'
import { killSessionPty } from '../ptyTracker'
import { reportSshEndResult } from '../stores/sshEndNoticeStore'
import { readSshEndRemoteResult } from '../../shared/ssh-end-result'
import { restartProgramOnMachine, type RestartOnMachineResult } from './remoteProgramRestart'
import { tabRunStamp } from '../components/TabToast'
import { RESTART_WORDS, isFarKind, tellWords, updatingWords, type RestartTabKind, type WaitingUpdate } from './restartControl'
import { NEVER_INSTALLS, UPDATE_FAILURE_WORDS, type ProgramUpdateRequest, type ProgramUpdateResult } from '../../shared/program-update'
import type { RemoteActionResult } from '../../shared/remote-machines'
import type { PromptButtonResult } from '../../shared/types'
import { submitTell, type SubmitTellDoor } from './submitTell'
import { waitingName } from './commandBroadcast'
import { TOAST_MS, TOAST_WORDS, waitingFor } from './tab-toast-words'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'

/** The Updated toast's time (the mockup's 3.2 s). */
export const UPDATED_MS = 3200
/** The giver of a restart's toasts: a newer one takes the place of one that
 *  waits (Updating gives way to Updated or Update failed). */
export const RESTART_ORIGIN = 'restart'
/** How long the run waits for the new start's first output before it stops
 *  waiting to say Updated (the link's restarting is cleared by then). */
export const RESTARTED_WAIT_MS = 180_000

/** One restart, as the warning starts it. */
export interface RestartRunInput {
  sessionId: string
  kind: RestartTabKind
  /** The update it applies, or null (a plain restart). */
  update: WaitingUpdate | null
  /** The machine's name, on a tab on another machine. */
  machine: string | null
  /** The added machine an SSH tab on the usual path runs on. */
  did?: string
  /** The session ends before its install step (this computer only). */
  endsFirst: boolean
  /** Its Restart opens the conversation picker. */
  pick?: boolean
  /** Whether the session is busy now (Retry opens the warning then). */
  busy?: () => boolean
  /** Where its install step runs (restartControl.ts installKey): a step
   *  that says it never installs there is remembered by it. */
  installKey?: string
}

export interface RestartRunDeps {
  session: (id: string) => Session | undefined
  /** The tab's run now (TabToast tabRunStamp): a notice said with it goes
   *  once the tab restarts. */
  runStamp: (id: string) => string
  install: (req: ProgramUpdateRequest) => Promise<ProgramUpdateResult>
  restartHere: (session: Session, pick: boolean) => boolean
  /** Ends the tab's tmux session on its machine; true once that has
   *  finished. */
  endTmux: (sessionId: string) => Promise<boolean>
  restartOnMachine: (session: Session, pick: boolean) => Promise<RestartOnMachineResult>
  endFirst: (sessionId: string) => void
  markRestarting: (sessionId: string) => void
  /** Reads the added machines again (main checked the machine once an
   *  install step there passed, so its CLI's version is the new one). */
  refreshMachines: () => Promise<void>
  /** Calls back once the tab's restart is over (its first output). */
  whenRestarted: (sessionId: string, done: () => void) => void
  notify: (sessionId: string, notice: TabNoticeInput) => void
  /** What `origin` raised is over (an earlier refusal, once a Restart goes through). */
  resolve: (sessionId: string, origin: string) => void
  setUpdating: (sessionId: string, on: boolean) => void
  /** The tmux end before a restart runs (the control reads Restarting). */
  setEnding: (sessionId: string, on: boolean) => void
  /** An install step said it never installs there (NEVER_INSTALLS): its
   *  update is no longer advertised there. */
  neverInstalls: (key: string) => void
  setTold: (sessionId: string, stamp: string | null) => void
  /** `asIs`: the warning's Restart applies no update. */
  openWarning: (sessionId: string, how?: { asIs?: boolean }) => void
}

/** Calls `done` once the tab is live again after its restart: its link,
 *  restarting, is gone. A start that re-attaches is not live yet; one whose
 *  link goes off did not come back, so nothing is said, then or later. */
export function whenRestartedByLink(sessionId: string, done: () => void): void {
  let off: (() => void) | null = null
  let saw = useTabLinkStore.getState().links[sessionId] === 'restarting'
  const stop = setTimeout(() => { off?.() }, RESTARTED_WAIT_MS)
  const end = () => { clearTimeout(stop); off?.() }
  off = useTabLinkStore.subscribe((s) => {
    const link = s.links[sessionId]
    if (link === 'restarting') { saw = true; return }
    if (!saw) return
    if (link === 'off') { end(); return }
    if (link !== undefined) return
    end()
    done()
  })
}

/** The End of the tab's tmux session there, awaited: main reads the target
 *  when the call arrives, ends the tmux session and removes the session's
 *  files there, and answers how it went (the End notice it may need is
 *  raised as every End's is). Done when it completed; a container whose
 *  CLI may outlive it (container-needs-sudo) still had its tmux session
 *  ended, and says so in its own notice. Sent as a Restart's End (`restart`,
 *  FL2): main marks the session's Restart before End runs, so the tab's ssh
 *  client, which exits on its own once its tmux session ends, reads as
 *  restarted there, not ended. */
async function endTmuxThere(sessionId: string): Promise<boolean> {
  const end = window.electronAPI?.ssh?.endRemote
  if (typeof end !== 'function') return false
  const r = await end({ sessionId, restart: true })
  reportSshEndResult(sessionId, r)
  const outcome = readSshEndRemoteResult(r)?.outcome
  return outcome === 'completed' || outcome === 'container-needs-sudo'
}

/** The tab on show stays: a restarted record is taken out and added again
 *  (useRestartSession remountSession), which brings its tab forward, so the
 *  Restart of another tab (a session card's) puts the shown one back. */
function keepingShownTab(sessionId: string, restart: () => boolean): boolean {
  const shown = useSessionStore.getState().activeSessionId
  const went = restart()
  if (shown && shown !== sessionId) useSessionStore.getState().setActiveSession(shown)
  return went
}

export const defaultRestartDeps: RestartRunDeps = {
  session: (id) => useSessionStore.getState().sessions.find((s) => s.id === id),
  runStamp: (id) => tabRunStamp(useSessionStore.getState().sessions.find((s) => s.id === id)),
  install: (req) => {
    const run = window.electronAPI?.programUpdate?.run
    return typeof run === 'function' ? run(req) : Promise.resolve({ ok: false, reason: UPDATE_FAILURE_WORDS.noAnswer, line: UPDATE_FAILURE_WORDS.noAnswer })
  },
  restartHere: (session, pick) => keepingShownTab(session.id, () => restartSessionNow(session, undefined, pick ? { pickConversation: true } : undefined)),
  endTmux: endTmuxThere,
  restartOnMachine: (session, pick) => restartProgramOnMachine(session, undefined, pick ? { pickConversation: true } : undefined),
  endFirst: (sessionId) => killSessionPty(sessionId, { restart: true }),
  markRestarting,
  refreshMachines: async () => {
    // The store keeps one read at a time and hands a second asker the one
    // under way, forced or not. That one may have begun before the install
    // passed: wait for it, then read the machines again.
    await useHostAccountsStore.getState().load()
    await useHostAccountsStore.getState().load({ force: true })
  },
  whenRestarted: whenRestartedByLink,
  notify: (sessionId, notice) => usePasteHintStore.getState().notify(sessionId, notice),
  resolve: (sessionId, origin) => usePasteHintStore.getState().resolve(sessionId, origin),
  setUpdating: (sessionId, on) => useRestartFlowStore.getState().setUpdating(sessionId, on),
  setEnding: (sessionId, on) => useRestartFlowStore.getState().setEnding(sessionId, on),
  neverInstalls: (key) => useRestartFlowStore.getState().setNoInstall(key),
  setTold: (sessionId, stamp) => useRestartFlowStore.getState().setTold(sessionId, stamp),
  openWarning: (sessionId, how) => useRestartFlowStore.getState().openWarning(sessionId, how),
}

/** The restart alone, by the tab's kind: `went` is true when it went. A
 *  refusal is said in the tab's toast, and nothing changed. */
async function restartNow(input: RestartRunInput, d: RestartRunDeps): Promise<boolean> {
  const session = d.session(input.sessionId)
  if (!session) return false
  const pick = input.pick === true
  if (input.kind === 'remote') {
    let r: RestartOnMachineResult
    try { r = await d.restartOnMachine(session, pick) } catch (err) { r = { ok: false, message: (err as Error).message } }
    if (!r.ok) {
      // 2.1.3-beta.40 (issue 811): said on the tab's run, so a tab that starts again takes it with it, as the
      // Updating and Update failed notices below do; without one it stayed until the user dismissed it.
      d.notify(input.sessionId, { text: RESTART_WORDS.notRestarted, tone: 'error', title: r.message, copy: r.message, ms: null, origin: RESTART_ORIGIN, run: d.runStamp(input.sessionId), ...(input.machine ? { where: input.machine } : {}) })
      return false
    }
    d.markRestarting(input.sessionId)
    return true
  }
  // The tmux session there ends first, and the restart waits until it has:
  // a late end would kill the new run, or remove the files it just pushed.
  let live: Session | undefined = session
  if (input.kind === 'ssh-tmux') {
    d.setEnding(input.sessionId, true)
    let ended = false
    try { ended = await d.endTmux(input.sessionId) } catch { ended = false }
    d.setEnding(input.sessionId, false)
    // The End takes seconds: the tab may have been closed meanwhile. Then
    // nothing starts again (a start would bring the closed tab back), and
    // nothing is said (there is no tab to say it on).
    live = d.session(input.sessionId)
    if (!live) return false
    if (!ended) {
      d.notify(input.sessionId, { text: RESTART_WORDS.notRestarted, tone: 'error', ms: 5000, origin: RESTART_ORIGIN, ...(input.machine ? { where: input.machine } : {}) })
      return false
    }
  }
  if (!d.restartHere(live, pick)) {
    d.notify(input.sessionId, { text: RESTART_WORDS.notRestarted, tone: 'error', ms: 5000, origin: RESTART_ORIGIN })
    return false
  }
  d.markRestarting(input.sessionId)
  return true
}

/**
 * The warning's Restart: the install step where one is waiting, then the
 * restart. True when the restart went.
 */
export async function runRestart(input: RestartRunInput, d: RestartRunDeps = defaultRestartDeps): Promise<boolean> {
  const id = input.sessionId
  const session = d.session(id)
  if (!session) return false
  d.setTold(id, null)
  const where = isFarKind(input.kind) && input.machine ? { where: input.machine } : {}
  const update = input.update
  let version = update?.version
  if (update?.installs) {
    d.setUpdating(id, true)
    // Said on the tab's run: the restart takes it with it (the mockup says
    // nothing while the tab restarts), as it does any older notice of its.
    d.notify(id, { text: updatingWords(update.name), tone: 'info', icon: 'up', ms: null, origin: RESTART_ORIGIN, run: d.runStamp(id), ...where })
    const ended = input.endsFirst && !isFarKind(input.kind)
    if (ended) d.endFirst(id)
    let r: ProgramUpdateResult
    try {
      r = await d.install({ sessionId: id, providerId: session.provider ?? DEFAULT_PROVIDER_ID, ...(input.did ? { did: input.did } : {}) })
    } catch (err) {
      r = { ok: false, reason: UPDATE_FAILURE_WORDS.noAnswer, line: (err as Error).message || UPDATE_FAILURE_WORDS.noAnswer }
    }
    d.setUpdating(id, false)
    if (!r.ok) {
      const machine = input.machine ?? r.machine ?? null
      // An install the app has no updater for: no Retry changes that, so the
      // update is no longer advertised there (the control reads Restart).
      if (input.installKey && NEVER_INSTALLS.includes(r.reason)) d.neverInstalls(input.installKey)
      const retry = () => {
        if (input.busy?.()) { d.openWarning(id); return }
        void runRestart(input, d)
      }
      // Restart without update: on the version that is there; at once while
      // the session is idle, through the same warning (with no update on
      // it) while it works or runs background tasks, which a restart ends.
      const asIs = () => {
        if (input.busy?.()) { d.openWarning(id, { asIs: true }); return }
        void runRestart({ ...input, update: null }, d)
      }
      // A session ended for its install starts again as it was, first, so
      // the notice below is said on the run that is up.
      if (ended) await restartNow({ ...input, pick: false }, d)
      // It stays until it is answered, or until a restart of the tab (it is
      // said on the tab's run), which takes it with it.
      d.notify(id, {
        text: RESTART_WORDS.updateFailed,
        hint: [r.reason],
        tone: 'error',
        ms: null,
        origin: RESTART_ORIGIN,
        run: d.runStamp(id),
        ...(isFarKind(input.kind) && machine ? { where: machine } : {}),
        action: { label: RESTART_WORDS.retry, run: retry },
        menu: [{ label: RESTART_WORDS.restartWithoutUpdate, run: asIs }],
        copy: r.line,
      })
      return false
    }
    version = r.version ?? version
    // On another machine main checked it once the step passed: read its
    // record again, so the control no longer says the update it applied.
    if (isFarKind(input.kind)) {
      try { await d.refreshMachines() } catch { /* the next read brings it */ }
    }
  }
  if (!(await restartNow(input, d))) return false
  // 2.1.3-beta.40 (issue 811): a Restart that went through ends an earlier refusal's notice, also when the tab's
  // run did not move (the CLI restarted on its machine, with no new generation of the tab's own). Not where an
  // update installed first: its Updating notice (same giver, raised above, on the run) replaced the refusal
  // already, and it stays until the tab's restart or the Updated word takes it.
  if (!update?.installs) d.resolve(id, RESTART_ORIGIN)
  if (update) {
    d.whenRestarted(id, () => {
      // The mockup's Updated names the version, and no machine.
      d.notify(id, { text: RESTART_WORDS.updated, hint: [version ? `${update.name} ${version}` : update.name], tone: 'ok', ms: UPDATED_MS, origin: RESTART_ORIGIN })
    })
  }
  return true
}

/** The heads-ups that wait for a turn to end, by tab: what takes each back. */
const waitingTells = new Map<string, () => void>()

/** #853: takes back the tab's heads-up where one still waits: its warning was
 *  cancelled or closed, or the restart went on without it. */
export function dropWaitingTell(sessionId: string): void {
  const drop = waitingTells.get(sessionId)
  waitingTells.delete(sessionId)
  drop?.()
}

/** Tell session: the heads-up typed into the session. True when it went
 *  (sent, or typed for the user to send). While it waits the tab says so, and
 *  a second press types nothing more (#853). While it is being typed there is
 *  nothing to take back: a warning closed then takes nothing back (#904). */
export async function tellSession(sessionId: string, updateName: string | null, stamp: string, d: Pick<RestartRunDeps, 'notify' | 'setTold'> & Partial<Pick<RestartRunDeps, 'resolve'>> = defaultRestartDeps, submit?: SubmitTellDoor): Promise<boolean> {
  if (waitingTells.has(sessionId)) return false
  let waited = false
  let dropped = false
  const went = await submitTell(sessionId, tellWords(updateName), submit, (drop) => {
    waited = true
    waitingTells.set(sessionId, drop ? () => { dropped = true; drop(); d.resolve?.(sessionId, RESTART_ORIGIN) } : () => {})
    const name = waitingName(useSessionStore.getState().sessions, [sessionId])
    d.notify(sessionId, { text: waitingFor(name), tone: 'info', ms: null, origin: RESTART_ORIGIN, run: stamp })
  })
  if (dropped) return false
  waitingTells.delete(sessionId)
  if (went === true) {
    d.setTold(sessionId, stamp)
    if (waited) d.resolve?.(sessionId, RESTART_ORIGIN)
  } else d.notify(sessionId, { text: went ? TOAST_WORDS.mayBeSent : RESTART_WORDS.notTold, tone: 'error', ms: went ? TOAST_MS.mayBeSent : 5000, origin: RESTART_ORIGIN })
  return went === true
}
