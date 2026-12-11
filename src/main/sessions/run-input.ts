/**
 * A run's input (planning #307 phase 3, plan S2.4): the rule writePty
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
 */
import type { RunInput } from './session-directory'

export const REPEAT_WINDOW_MS = 300

function isSubmitted(data: string): boolean {
  if (data.length < 2) return false
  const last = data.charCodeAt(data.length - 1)
  return last === 13 /* \r */ || last === 10 /* \n */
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
