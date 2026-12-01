/**
 * 2.1.3-beta.24 (aicc_planning#473; the owner, 1 Dec 2026: "Yes they should
 * have resumed not crashed."): a tab whose terminal the session helper held
 * starts again on its own when that terminal's holder was gone as it went to
 * attach again (the app's main process stalled past the holder's away time,
 * or the holder ended). Main says so on the tab's own channel just before
 * the terminal's exit (ipc/pty-handlers.ts); the tab's view then calls
 * startAgainAfterLostTerminal from its exit.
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
 *    conversation main keeps for the tab (a Codex tab's);
 *  - a plain terminal (a Terminal only tab, a partner terminal) starts again
 *    in its folder.
 * The start itself is the tab's own Restart (hooks/useRestartSession.ts:
 * restartSessionNow, restartPartnerNow), so no process starts a second way. A
 * partner terminal that still runs is left running.
 *
 * Never a loop: a tab starts again on its own at most once a minute
 * (RESTART_GAP_MS); a second loss within it leaves the tab ended, saying so.
 * Never another tab's conversation: nothing is read but the tab's own target.
 * The new view shows one line saying what happened (takeLostTerminalStartLine).
 */
import type { Session } from '../stores/sessionStore'
import { useSessionStore } from '../stores/sessionStore'
import { restartPartnerNow, restartSessionNow } from '../hooks/useRestartSession'
import { restartPicksConversation } from './launchAccount'
import { parentOfPartnerPtyId } from '../../shared/multi-spawn-rule'

/** A tab starts again on its own at most once in this long. */
export const RESTART_GAP_MS = 60_000

/** The one line the tab shows, for each way it went. */
export const LOST_TERMINAL_LINES = {
  resumed: '[The session helper lost this session, so it was restarted and its conversation resumed.]',
  pick: '[The session helper lost this session, so it was restarted. Pick its conversation to resume it.]',
  terminal: '[The session helper lost this terminal, so it was started again in its folder.]',
  tooSoon: '[The session helper lost this terminal again within a minute, so it was not restarted. Use Restart to start it again.]',
} as const

export interface LostTerminalDeps {
  /** The tab's record in the session store; undefined once it is closed. */
  getSession: (id: string) => Session | undefined
  /** The conversation the tab was on, by its own id; null when none is known. */
  resumeTarget: (id: string) => Promise<{ uuid: string; cwd: string } | null>
  /** The tab's own Restart of its main terminal (restartSessionNow). */
  restartSession: (session: Session, overrides: Partial<Session> | undefined, options: { pickConversation: boolean; keepPartner: true }) => boolean
  /** The tab's own Restart of its partner terminal (restartPartnerNow). */
  restartPartner: (session: Session) => boolean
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
    restartPartner: (session) => restartPartnerNow(session),
    now: () => Date.now(),
  }
}

/** When each terminal (by its pty id) last started again on its own. */
const lastStart = new Map<string, number>()
/** The line each terminal's next view shows above its new start. */
const startLines = new Map<string, string>()

/** What the view whose terminal was lost does at its exit. */
export type LostTerminalOutcome =
  /** It starts again: the view ends quietly; its next view says why. */
  | { restarting: true }
  /** It stays ended: the view ends with `line`, or its usual exit line when null. */
  | { restarting: false; line: string | null }

/**
 * At the exit of a terminal (`ptyId`, a tab's or its partner's) whose holder
 * was gone: whether it starts again (the start follows at once, after the
 * exit), or the line its view ends with. A terminal with no tab left, or one
 * that started again on its own less than RESTART_GAP_MS ago, stays ended.
 */
export function startAgainAfterLostTerminal(ptyId: string, deps: LostTerminalDeps = appDeps()): LostTerminalOutcome {
  const parentId = parentOfPartnerPtyId(ptyId)
  const tab = deps.getSession(parentId ?? ptyId)
  if (!tab) return { restarting: false, line: null }
  const now = deps.now()
  const last = lastStart.get(ptyId)
  if (last !== undefined && now - last < RESTART_GAP_MS) return { restarting: false, line: LOST_TERMINAL_LINES.tooSoon }
  lastStart.set(ptyId, now)
  void startAgain(ptyId, parentId, deps)
  return { restarting: true }
}

async function startAgain(ptyId: string, parentId: string | null, deps: LostTerminalDeps): Promise<void> {
  // After the exit the view is handling now: the Restart remounts that view.
  await Promise.resolve()
  if (parentId !== null) {
    const parent = deps.getSession(parentId)
    if (!parent) return
    startLines.set(ptyId, LOST_TERMINAL_LINES.terminal)
    if (!deps.restartPartner(parent)) startLines.delete(ptyId)
    return
  }
  const session = deps.getSession(ptyId)
  if (!session) return
  const plain = session.shellOnly === true
  // A provider's tab on this computer: the conversation main knows it was on,
  // by its own id (none for a provider the transcript binder does not record).
  let target: { uuid: string; cwd: string } | null = null
  if (!plain && session.sessionType === 'local') {
    try {
      target = await deps.resumeTarget(ptyId)
    } catch {
      target = null
    }
  }
  // Closed while its conversation was read: nothing starts.
  const live = deps.getSession(ptyId)
  if (!live) return
  // None known: as its own Restart starts it (the picker, or main's own).
  const pickConversation = !plain && target === null && restartPicksConversation(live.provider)
  const line = plain ? LOST_TERMINAL_LINES.terminal : pickConversation ? LOST_TERMINAL_LINES.pick : LOST_TERMINAL_LINES.resumed
  const overrides: Partial<Session> | undefined = target ? { resumeUuid: target.uuid, resumeCwd: target.cwd } : undefined
  startLines.set(ptyId, line)
  if (!deps.restartSession(live, overrides, { pickConversation, keepPartner: true })) startLines.delete(ptyId)
}

/** The line a terminal's new view shows above its start, once; undefined
 *  when it did not start again on its own. */
export function takeLostTerminalStartLine(ptyId: string): string | undefined {
  const line = startLines.get(ptyId)
  startLines.delete(ptyId)
  return line
}

/** Test-only: forget every start. */
export function _resetLostTerminalsForTest(): void {
  lastStart.clear()
  startLines.clear()
}
