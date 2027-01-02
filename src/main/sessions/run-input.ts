/**
 * A run's input (plan S2.4): the rule writePty
 * (pty-manager.ts) applies to a submitted write, over the state the run
 * carries (session-directory.ts RunInput).
 *
 * The 300 ms repeat check. A submitted write is two or more characters that
 * end in a carriage return or a line feed: a command button's line, a
 * screenshot path, a pasted line. The same one again within 300 ms of the
 * run's last is a double send (a double click, a React effect race, a
 * listener firing twice) and is suppressed: a prompt sent twice is two
 * requests, and can meet a rate limit. A keystroke, an arrow key, an escape
 * sequence or a lone Enter is never judged, so typing, terminal navigation
 * and non-Latin input pass as they are. The check is the run's: a newer run
 * of the tab starts with none.
 *
 * The user's keys (2.1.3-beta.42, #853). What the window writes into a tab is
 * counted, all but the terminal's own reports (focus, cursor position and the
 * other answers it gives a program): a rule that types for the user asks
 * whether they have pressed anything since it typed, and then types nothing
 * again on its own.
 */
import { currentRun, type RunInput } from './session-directory'

export const REPEAT_WINDOW_MS = 300

function isSubmitted(data: string): boolean {
  if (data.length < 2) return false
  const last = data.charCodeAt(data.length - 1)
  return last === 13 /* \r */ || last === 10 /* \n */
}

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
/** The reports a terminal writes by itself: focus in and out, a cursor position
 *  or status answer, device attributes, a mode, size or mouse report, and an
 *  OSC or DCS answer. Anything else is a key. */
const REPORT_RE = new RegExp(
  `^(?:${ESC}\\[(?:[IO]|\\??\\d+(?:;\\d+)*R|\\??\\d*n|[?>=][\\d;]*c|\\??[\\d;]*\\$y|\\?[\\d;]*u|\\d+(?:;\\d+)*t|<\\d+;\\d+;\\d+[Mm])`
  + `|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|${ESC}P[^${ESC}]*${ESC}\\\\)+$`,
)

/** Whether a write of the window is the terminal's own report and no key. */
export function isTerminalReport(data: string): boolean {
  return REPORT_RE.test(data)
}

/** The window wrote `data` into the tab: counted when it is a key of the user's. */
export function noteUserKeys(sessionId: string, data: string): void {
  const run = currentRun(sessionId)
  if (run && typeof data === 'string' && data !== '' && !isTerminalReport(data)) run.input.userKeys++
}

/** How many such writes the tab's run has had; 0 for a tab with no run. */
export function userKeysOf(sessionId: string): number {
  return currentRun(sessionId)?.input.userKeys ?? 0
}

/** How many ms after the same submitted write this one came, when it is a
 *  repeat to suppress. Otherwise null, and a submitted write becomes the
 *  last one (a suppressed repeat does not move the window). */
export function repeatOf(input: Pick<RunInput, 'lastSubmit'>, data: string, now: number): number | null {
  if (!isSubmitted(data)) return null
  const last = input.lastSubmit
  if (last && last.data === data && now - last.at < REPEAT_WINDOW_MS) return now - last.at
  input.lastSubmit = { data, at: now }
  return null
}
