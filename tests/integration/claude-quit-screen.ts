// What the two real-Claude-Code quit checks read off a tab's screen: the pane a
// headless terminal is fed with the CLI's output. Shared by
// claude-quit-exit-question.test.ts (one tab, ended through node-pty) and
// claude-quit-held.test.ts (tabs held by the session helper). It starts nothing.
import type { Terminal } from '@xterm/headless'

export function rowsOf(pane: Terminal): string[] {
  const buf = pane.buffer.active
  const rows: string[] = []
  for (let y = buf.baseY; y < buf.baseY + pane.rows; y++) {
    const l = buf.getLine(y)
    rows.push(l ? l.translateToString(true).replace(/\s+$/, '') : '')
  }
  return rows
}
export const settled = (pane: Terminal): Promise<void> => new Promise((r) => pane.write('', () => r()))

const READY = /(?:^|\n) {0,2}\u2500{8,} *\n {0,2}[\u276f>](?:[ \u00a0][^\n]*)?\n {0,2}\u2500{8,}/u
const BUSY = /esc to interrupt/i
export const idleAtPrompt = (screen: string): boolean => READY.test(screen) && !BUSY.test(screen)

/** What a fresh Claude Code may ask before its first prompt, and the keys that answer it. */
export const START_RULES = [
  { label: 'theme', re: /text style|Dark mode/i, keys: ['\r'] },
  { label: 'api key', re: /use this API key/i, keys: ['\u001b[A', '\r'] },
  { label: 'trust', re: /trust (the files in )?this folder/i, keys: ['\r'] },
  { label: 'enter', re: /Press Enter to continue/i, keys: ['\r'] },
]

/** Whether the pane shows Claude Code's question about background work with its first choice marked: a check made
 *  here, in the tests, on the rows of the pane. The app reads nothing of the kind and types no answer to it. */
const QUESTION_TITLE = /Background work is running/i
const QUESTION_ANSWER = /[\u276f>] *1\. *Exit and stop tasks/u
export function questionShown(rows: string[]): boolean {
  return rows.some((l) => QUESTION_TITLE.test(l)) && rows.some((l) => QUESTION_ANSWER.test(l))
}
