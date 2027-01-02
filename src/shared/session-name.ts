/**
 * A tab's name as Claude Code is handed it, and as the app reads it back
 * (2.1.3-beta.34, lane NS: session name sync). Pure, no imports: main builds
 * each launch's `--name` from it, and the renderer compares the name Claude
 * Code reports (its status line's `session_name`) with the tab's by it.
 *
 * Claude Code takes a session's name at its start (`--name`), and the user
 * can change it inside the session (`/rename`); it then draws the name in its
 * prompt box's top border and its terminal title, and reports it to its
 * status line command as `session_name` (the name set with `--name` or
 * `/rename`, else its own generated title; absent while it has neither). A
 * name is DATA on every transport: it is never typed where a shell reads it
 * as code.
 */

/** The longest name the app keeps for a tab: its own rename field's
 *  (SessionHeader.tsx and TabBar.tsx, maxLength 80). A name Claude Code
 *  reports is cut to it before the tab takes it, so the next launch's
 *  `configLabel` stays inside pty:spawn's bound (100). */
export const SESSION_NAME_MAX = 80

/** Control characters (ESC, BEL, NUL, CR, LF, TAB), line and paragraph
 *  separators, the direction controls (the embeddings and overrides, the
 *  isolates, the marks) and the byte order mark: a space each, none of which
 *  a name shows. Narrower than the Ask Conductor question's class
 *  (terminal-launch-line askPromptEnvValue), which takes every format
 *  character: a name keeps the zero-width joiner and non-joiner, which join
 *  an emoji sequence and sit inside Persian and Indic words. */
const NAME_CONTROLS_RE = /[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu

/**
 * A name as text: every control, direction and separator character a space,
 * each run of spaces one, none at either end, and at most `max` characters
 * (Unicode code points, cut at the end). Null for anything that is not a
 * string, and for a name with nothing left. Never throws.
 */
export function cleanSessionName(raw: unknown, max: number = Number.POSITIVE_INFINITY): string | null {
  if (typeof raw !== 'string') return null
  const spaced = raw.replace(NAME_CONTROLS_RE, ' ').replace(/ {2,}/g, ' ').trim()
  if (!spaced) return null
  const points = Array.from(spaced)
  const cut = points.length > max ? points.slice(0, Math.max(0, max)).join('').trimEnd() : spaced
  return cut || null
}

/**
 * A clean name as a Windows shell line may carry it inside double quotes
 * (Windows PowerShell's native-argument binder, cmd.exe, an npm launcher's
 * `%*`): a straight double quote as U+201D (it would end the quotes), a
 * percent sign as U+FF05 (cmd.exe expands `%name%` inside quotes too), an
 * exclamation mark as U+FF01, so it stays as written, unless the name goes to
 * an `.exe` (`toExe`), and no backslash or whitespace at its end (a backslash there would escape the
 * closing quote): the whole run of both is taken off at once, so taking off
 * one cannot leave the other at the end (`a\ \` is `a`). Everything else is
 * kept: inside double quotes `& | < > ^ ( ) ' $ ;` and spaces are text to
 * every reader on the way. Null when nothing is left.
 */
export function sessionNameForWindowsShell(name: string, toExe = false): string | null {
  const shown = name.replace(/"/g, '”').replace(/%/g, '％')
  const safe = (toExe ? shown : shown.replace(/!/g, '！')).replace(/[\s\\]+$/u, '')
  return safe || null
}

/** The form two names are compared in: cleaned, cut to SESSION_NAME_MAX, and
 *  in the Windows shells' form (a launch through one of them hands Claude
 *  Code that form, and it reports the name back so; an `.exe`'s keeps its
 *  exclamation marks, which are U+FF01 on both sides here). Every other route
 *  hands the name over exactly. */
function comparable(name: unknown): string | null {
  const clean = cleanSessionName(name, SESSION_NAME_MAX)
  return clean === null ? null : sessionNameForWindowsShell(clean)
}

/** Whether two names are the same name once each is in the form any
 *  transport hands Claude Code. Two names that are not names are not the
 *  same. */
export function sameSessionName(a: unknown, b: unknown): boolean {
  const x = comparable(a)
  return x !== null && x === comparable(b)
}
