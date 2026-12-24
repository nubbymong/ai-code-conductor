// A launch's command for its CLI's FIRST ready prompt (a Codex Plan mode launch's /plan: the CLI has no launch flag
// for the mode), by one rule for a launch here and one on another machine (2.1.3-beta.42, #853). It is typed through
// the session input door for it (submitFirstCommand), within FIRST_COMMAND_WAIT_MS, at the first ready, empty prompt
// only, and only while the tab is still the run it was asked for and no prompt was sent since. When it was not sent
// while the tab is still that run, the tab is told why (pty:planModeNote), so the note above its terminal says Plan
// mode is not on and the session started read-only.
// PURE: the door, the run's facts, the window and the log are handed in, so the session helper's side loads no
// Electron for it.
import { ptyPlanModeNoteChannel } from '../../shared/ipc-channels'
import { sendAfterOutput } from '../session-output'
import type { PlanModeWhy, SubmitTextResult } from '../../shared/types'

export const FIRST_COMMAND_WAIT_MS = 120_000

export interface LaunchFirstCommand {
  sessionId: string
  command: string
  /** submitFirstCommand, the session input module's door. */
  type: (sessionId: string, command: string, opts: { readyWaitMs: number; stillWanted: () => boolean; interrupted: () => void }) => Promise<SubmitTextResult>
  /** Whether the tab's terminal is still the one this launch started. */
  current: () => boolean
  /** Whether a prompt was sent since the start, where something besides the screen says so (a machine's hook events). */
  promptSent?: () => boolean
  window: { isDestroyed(): boolean; webContents: { send(channel: string, why: PlanModeWhy): void } }
  /** One line of what came of it; the caller names itself and the session. */
  log: (line: string) => void
}

/** Why it was not sent, in the words of the tab's Plan mode note. `taken`: the prompt was taken first. */
function whyNotSent(result: Extract<SubmitTextResult, { delivered: false }>, taken: boolean): PlanModeWhy {
  if (taken) return 'interrupted'
  if (result.reason === 'prompt-on-screen') return 'blocked'
  if (result.why === 'starting') return 'starting'
  if (result.reason === 'busy-timeout') return 'timeout'
  return result.reason === 'not-drawn' ? 'unreadable' : 'not-sent'
}

export function typeLaunchFirstCommand(ask: LaunchFirstCommand): void {
  const { sessionId, command, current, window, log } = ask
  let taken = false
  const sent = (): boolean => ask.promptSent?.() === true
  const tell = (why: PlanModeWhy): void => {
    if (!current() || window.isDestroyed()) return
    try { sendAfterOutput(window, sessionId, ptyPlanModeNoteChannel(sessionId), why) } catch { /* the window is going */ }
  }
  let typed: Promise<SubmitTextResult>
  try {
    typed = ask.type(sessionId, command, { readyWaitMs: FIRST_COMMAND_WAIT_MS, stillWanted: () => !sent() && current(), interrupted: () => { taken = true } })
  } catch (err) {
    typed = Promise.reject(err)
  }
  void typed.then(
    (result) => {
      log(`the launch's command for the first prompt was ${result.delivered ? 'typed and sent' : `not sent (${taken ? 'the prompt was taken first' : result.reason})`}`)
      if (!result.delivered) tell(whyNotSent(result, taken || sent()))
    },
    () => {
      log("the launch's command for the first prompt was not sent")
      tell('not-sent')
    },
  )
}
