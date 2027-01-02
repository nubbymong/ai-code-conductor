/**
 * Claude Code at rest, read from its screen: the one reading the paste spec
 * (tests/e2e/paste-unix.spec.ts), the Snap spec (tests/e2e/snap-windows.spec.ts)
 * and the update spec (tests/e2e/update-keeps-sessions.spec.ts) wait on before
 * they type into a real Claude Code. Imports no Playwright
 * and touches no file, so tests/unit/e2e-claude-ready.test.ts runs it as the
 * specs do (neither spec runs on this repo's own computers).
 *
 * Claude Code's prompt box: its top border, the prompt row, then the plain
 * bottom rule, on three rows in a row. The top border is read by the product's
 * own rule (src/shared/claude-screen.ts TOP_BORDER_ROW_RE): a plain rule, or one
 * that carries the session's name at its right end. Since 2.1.3-beta.34 (lane
 * NS) the app starts every local tab with its name (--name), and Claude Code
 * 2.1.332 draws that name in the top border ("──── Paste Claude ─"), so a read
 * of the plain rule alone never sees the prompt: the paste spec waited out its
 * whole start on both runners (run 48735509319), and the Snap spec's readiness
 * check was the same plain-rule read until it moved here. The prompt row and
 * the bottom rule are read as they were: the pointer (U+276F, or ">") then
 * nothing or a space and the row's text, and a run of eight or more rules.
 *
 * At rest adds one thing to the box: no "esc to interrupt" anywhere on the
 * screen (a turn running draws it on its status row).
 */
import { TOP_BORDER_ROW_RE } from '../../../src/shared/claude-screen'

/** The prompt row: the pointer at the row's start (two columns in at most), then nothing, or a space and the row's text. */
export const CLAUDE_PROMPT_ROW_RE = /^ {0,2}[❯>](?: .*)?$/u
/** The prompt box's bottom border: a run of eight or more U+2500 at the row's start (two columns in at most). */
export const CLAUDE_BOTTOM_RULE_RE = /^ {0,2}─{8,}/u
/** A turn running: its status row's hint. */
export const CLAUDE_TURN_RUNNING_RE = /esc to interrupt/i

/**
 * Whether the screen (its rows joined with line feeds, trailing spaces of each
 * row trimmed) shows Claude Code's prompt box: a top border (plain, or with the
 * session's name at its right end), the prompt row under it, the plain bottom
 * rule under that.
 */
export function claudePromptBox(screen: string): boolean {
  const rows = screen.split('\n')
  return rows.some((row, i) => i + 2 < rows.length && TOP_BORDER_ROW_RE.test(row) && CLAUDE_PROMPT_ROW_RE.test(rows[i + 1]) && CLAUDE_BOTTOM_RULE_RE.test(rows[i + 2]))
}

/** Claude Code's first screens and what answers each (as probe P11 answers them). */
export const CLAUDE_FIRST_SCREENS: ReadonlyArray<{ re: RegExp; keys: readonly string[] }> = [
  // 2.1.332's folder trust (probe run 46127035163): "No, exit" first and
  // highlighted, "Yes, I trust this folder" under it.
  { re: /No, exit[\s\S]*Yes, I trust this folder/, keys: ['\u001b[B', '\r'] },
  { re: /text style|Dark mode/i, keys: ['\r'] },
  { re: /use this API key/i, keys: ['\u001b[A', '\r'] },
  { re: /trust (the files in )?this folder/i, keys: ['\r'] },
  { re: /Press Enter to continue/i, keys: ['\r'] },
  // A picker not recorded yet: its own default, as Enter takes it.
  { re: /Enter to (?:confirm|select|continue)/i, keys: ['\r'] },
]

/** Whether the screen shows Claude Code's prompt box with no turn running. */
export function claudeScreenAtRest(screen: string): boolean {
  return claudePromptBox(screen) && !CLAUDE_TURN_RUNNING_RE.test(screen)
}
