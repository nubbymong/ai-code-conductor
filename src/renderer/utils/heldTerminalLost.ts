/**
 * 2.1.3-beta.24 (the owner, 1 Dec 2026: "Yes they should
 * have resumed not crashed."): a tab whose terminal the session helper held
 * starts again on its own when that terminal could not be attached again
 * (its holder was gone or ending, or its connection kept dropping). Main says
 * so on one channel, with the terminal's id, just before the terminal's exit
 * (ipc/pty-handlers.ts). One listener here hears it for every terminal
 * (listenForLostTerminals, set up by the first terminal view), whether or not
 * a view of that terminal is listening, decides at once (heldTerminalLost)
 * and starts the tab again; the view of the terminal reads at its exit what
 * was decided (takeLostExit).
 *
 * What starts again is what the tab's crash or power-cut restore would start:
 *  - a provider's tab resumes the conversation it was on when main knows it
 *    by the tab's own id (logsdb.getResumeTarget: main's exact bind for the
 *    tab, else the tab's durable conversation record, the record the restore
 *    takes when the saved file is behind it; today a Claude Code tab's, the
 *    only ones the transcript binder records), passed as the start's
 *    `resume`, exactly as a restored tab passes it (TerminalView
 *    startSpawn). With none known it starts as its own Restart does
 *    (restartPicksConversation): the resume picker for a provider whose
 *    Restart offers it, as a restore with no target does, else the
 *    conversation main keeps for the tab, when it keeps one (a Codex session's);
 *  - a plain terminal (a Terminal only tab, a partner terminal) starts again
 *    in its folder.
 * The start itself is the tab's own Restart (hooks/useRestartSession.ts:
 * restartSessionNow, restartPartnerNow), so no process starts a second way.
 *
 * A tab is one thing:
 *  - a partner terminal lost on its own starts again by its own view alone
 *    (restartPartnerNow: its own place's key), so the session's view and its
 *    scrollback stay, shown or not;
 *  - a session terminal that starts again leaves a partner terminal that
 *    still runs running, and its view with its output (keepPartner: only the
 *    session's own view is mounted again, sessionGeneration), and when the
 *    partner was lost too before that start, the one Restart of the tab
 *    starts both (only a tab on this computer waits for its conversation to
 *    be read: a session on another machine starts again at once, keeping both
 *    its partners, and each one that is lost starts alone after it);
 *  - the session's spawn tracker stays set from its exit to the Restart's own
 *    kill, so a view mounted in between adopts instead of starting a second
 *    time with no conversation and no account (TerminalView markExited).
 *
 * Never a loop: a terminal starts again on its own at most once a minute
 * (RESTART_GAP_MS); a second loss within it leaves it ended, saying so.
 * Never another tab's conversation: nothing is read but the tab's own target.
 * A terminal that started again says nothing (lane L15, second review round;
 * the owner's rule, no explanatory sentences, and the
 * approved mockup: until it has re-attached nothing is said, and the tab's
 * Restart reads Restarting, stores/tabLinkStore.ts). A second loss within the
 * minute is what is said (a start note went on saying it
 * was started again while the terminal said it was not): the tab's toast
 * reads Disconnected, with Reconnect, and the sentence of the loss
 * (LOST_AGAIN_NOTES, the exit's `note`) is its hover; the line in the
 * terminal says the same words (lostAgainLine, the exit's `line`).
 */
import type { Session } from '../stores/sessionStore'
import { useSessionStore } from '../stores/sessionStore'
import { restartPartnerNow, restartSessionNow } from '../hooks/useRestartSession'
import { restartPicksConversation } from './launchAccount'
import { startsNewConversation } from './freshConversation'
import { clearSpawned } from '../ptyTracker'
import { parentOfPartnerPtyId, partnerPlaceOfPtyId, partnerPtyIdOf, type PartnerPlace } from '../../shared/multi-spawn-rule'

/** A terminal starts again on its own at most once in this long. */
export const RESTART_GAP_MS = 60_000

/** What a terminal's view says when it was lost again within a minute: a
 *  provider's session, or a plain terminal (a Terminal only tab, a partner
 *  terminal). The same words go in both places: in the
 *  terminal, in brackets, as its last line (lostAgainLine), since nothing
 *  starts after it, and as the hover of the tab's Disconnected toast (a
 *  state and one word of action). */
export const LOST_AGAIN_NOTES = {
  session: 'The session helper lost this session again within a minute, so it was not restarted. Use Restart to start it again.',
  terminal: 'The session helper lost this terminal again within a minute, so it was not restarted. Use Restart to start it again.',
} as const

/** The line written in the terminal for a note of LOST_AGAIN_NOTES: the same
 *  words, in brackets, as an exit line is. */
function lostAgainLine(note: string): string {
  return `[${note}]`
}

export interface LostTerminalDeps {
  /** The tab's record in the session store; undefined once it is closed. */
  getSession: (id: string) => Session | undefined
  /** The conversation the tab was on, by its own id; null when none is known. */
  resumeTarget: (id: string) => Promise<{ uuid: string; cwd: string } | null>
  /** The tab's own Restart of its session terminal (restartSessionNow). */
  restartSession: (session: Session, overrides: Partial<Session> | undefined, options: { pickConversation: boolean; keepPartner: boolean }) => boolean
  /** The tab's own Restart of its partner terminal at `place`, alone
   *  (restartPartnerNow): the session's machine's, or this computer's of a
   *  session on another machine (Command buttons v1). */
  restartPartner: (session: Session, place: PartnerPlace) => boolean
  /** The spawn tracker's clear (ptyTracker), for a start that did not happen. */
  clearSpawned: (id: string) => void
  now: () => number
}

function appDeps(): LostTerminalDeps {
  return {
    getSession: (id) => useSessionStore.getState().getSession(id),
    resumeTarget: async (id) => {
      const api = window.electronAPI?.logsdb
      if (!api?.getResumeTarget) return null
      const t = await api.getResumeTarget(id)
      return t && typeof t.uuid === 'string' && t.uuid && typeof t.cwd === 'string' && t.cwd ? { uuid: t.uuid, cwd: t.cwd } : null
    },
    restartSession: (session, overrides, options) => restartSessionNow(session, overrides, options),
    restartPartner: (session, place) => restartPartnerNow(session, undefined, { place }),
    clearSpawned: (id) => clearSpawned(id),
    now: () => Date.now(),
  }
}

/** What a terminal's view does at the exit that follows its loss. */
export type LostExit =
  /** It starts again (or already did): the view ends quietly and keeps the
   *  spawn tracker for the Restart's own kill. */
  | { restarting: true }
  /** It stays ended: the view ends with this line, and the tab's
   *  Disconnected toast takes `note` as its hover, in the same words.
   */
  | { restarting: false; line: string; note: string }

/** When each terminal (by its pty id) last started again on its own. */
const lastStart = new Map<string, number>()
/** What each lost terminal's view does at its exit, until it is read. */
const exits = new Map<string, LostExit>()
/** A tab whose session terminal is about to start again (its conversation is
 *  being read): a partner lost meanwhile starts with it. `withPartner`: the
 *  session's machine's partner; `withHere`: this computer's partner of a
 *  session on another machine (Command buttons v1). */
interface PendingTab { withPartner: boolean; withHere: boolean }
const pendingTabs = new Map<string, PendingTab>()
let listening = false

/**
 * Hear every lost terminal, once for the app (each terminal view calls it as
 * it mounts; only the first one subscribes). Before any held terminal
 * exists: every held terminal is started by a view.
 */
export function listenForLostTerminals(pty: Pick<Window['electronAPI']['pty'], 'onHeldTerminalLost'> | undefined = window.electronAPI?.pty): void {
  if (listening || typeof pty?.onHeldTerminalLost !== 'function') return
  listening = true
  pty.onHeldTerminalLost((ptyId) => heldTerminalLost(ptyId))
}

/**
 * A terminal (`ptyId`, a tab's or its partner's) could not be attached
 * again, and its exit follows: start it again, or, for one that started
 * again on its own less than RESTART_GAP_MS ago, leave it ended saying so. A
 * terminal with no tab left is left to its view's usual exit.
 */
export function heldTerminalLost(ptyId: string, deps: LostTerminalDeps = appDeps()): void {
  const parentId = parentOfPartnerPtyId(ptyId)
  const tabId = parentId ?? ptyId
  const tab = deps.getSession(tabId)
  if (!tab) return
  const now = deps.now()
  const last = lastStart.get(ptyId)
  if (last !== undefined && now - last < RESTART_GAP_MS) {
    // In the words of the note its start showed: a partner terminal and a
    // Terminal only tab are terminals, a provider's tab is a session. The
    // note and the line say the same.
    const plain = parentId !== null || tab.shellOnly === true
    const note = plain ? LOST_AGAIN_NOTES.terminal : LOST_AGAIN_NOTES.session
    exits.set(ptyId, { restarting: false, line: lostAgainLine(note), note })
    return
  }
  lastStart.set(ptyId, now)
  exits.set(ptyId, { restarting: true })
  if (parentId !== null) {
    const place = partnerPlaceOfPtyId(ptyId) ?? 'session'
    // Its session terminal is starting again too: one Restart for the tab.
    const pending = pendingTabs.get(parentId)
    if (pending) {
      if (place === 'here') pending.withHere = true
      else pending.withPartner = true
      return
    }
    startPartnerAgain(ptyId, parentId, deps)
    return
  }
  const pending: PendingTab = { withPartner: false, withHere: false }
  pendingTabs.set(ptyId, pending)
  void startSessionAgain(ptyId, pending, deps)
}

/** The partner terminal alone, by its own view: the session's stays. */
function startPartnerAgain(ptyId: string, parentId: string, deps: LostTerminalDeps): void {
  const parent = deps.getSession(parentId)
  if (parent && deps.restartPartner(parent, partnerPlaceOfPtyId(ptyId) ?? 'session')) return
  // Not started (the tab closed): its view ends as usual.
  exits.delete(ptyId)
}

async function startSessionAgain(ptyId: string, pending: PendingTab, deps: LostTerminalDeps): Promise<void> {
  const partnerId = partnerPtyIdOf(ptyId, 'session')
  const hereId = partnerPtyIdOf(ptyId, 'here')
  const tab = deps.getSession(ptyId)
  const plain = tab?.shellOnly === true
  // A provider's tab: the conversation main knows it was on, by its own id
  // (none for a provider the transcript binder does not record).
  let target: { uuid: string; cwd: string } | null = null
  if (tab && !plain && tab.sessionType === 'local') {
    try {
      target = await deps.resumeTarget(ptyId)
    } catch {
      target = null
    }
  }
  if (pendingTabs.get(ptyId) === pending) pendingTabs.delete(ptyId)
  // Closed while its conversation was read: nothing starts.
  const live = deps.getSession(ptyId)
  if (!live) {
    exits.delete(ptyId)
    if (pending.withPartner) exits.delete(partnerId)
    if (pending.withHere) exits.delete(hereId)
    return
  }
  // None known: as its own Restart starts it (the picker, or main's own).
  // A config that starts a new conversation each time starts one here too, with no list.
  const pickConversation = !plain && target === null && !startsNewConversation(live) && restartPicksConversation(live.provider)
  const overrides: Partial<Session> | undefined = target ? { resumeUuid: target.uuid, resumeCwd: target.cwd } : undefined
  // A partner lost meanwhile is started by the same Restart (its process is
  // ended with the session's, and both views mount again); one that runs is
  // left running. This computer's partner lost meanwhile, while its
  // machine's runs on, starts alone after it, by its own view. (Only a tab on
  // this computer waits here, for its conversation to be read: a session on
  // another machine starts again at once, with the partners it has kept, so
  // this computer's shell that runs is never ended with it.)
  if (deps.restartSession(live, overrides, { pickConversation, keepPartner: !pending.withPartner })) {
    if (pending.withHere && !pending.withPartner) startPartnerAgain(hereId, ptyId, deps)
    return
  }
  // Refused (its Restart said why in the tab): nothing started, so the spawn
  // tracker kept for the Restart's kill goes, and a partner lost with it
  // starts on its own.
  exits.delete(ptyId)
  deps.clearSpawned(ptyId)
  if (pending.withPartner) startPartnerAgain(partnerId, ptyId, deps)
  if (pending.withHere) startPartnerAgain(hereId, ptyId, deps)
}

/** At a terminal's exit, held or not: what was decided for it when it was
 *  lost, once; undefined for an exit that no loss announced. */
export function takeLostExit(ptyId: string): LostExit | undefined {
  const exit = exits.get(ptyId)
  exits.delete(ptyId)
  return exit
}

/** A terminal's own start started a process: a loss decided before it is
 *  over (its exit went to no view, a pane not shown then), and must not
 *  reach the next exit. */
export function forgetLostExit(ptyId: string): void {
  exits.delete(ptyId)
}

/** Test-only: forget every start, and listen again. */
export function _resetLostTerminalsForTest(): void {
  lastStart.clear()
  exits.clear()
  pendingTabs.clear()
  listening = false
}
