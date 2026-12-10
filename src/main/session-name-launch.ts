/**
 * The tab's name on Claude Code's launch, on every transport (2.1.3-beta.34,
 * lane NS: session name sync). The app hands Claude Code the tab's name at
 * each start (`--name`): a fresh launch, a Restart, a resume, a carried
 * conversation and an account switch all start through pty:spawn with the
 * tab's name as it is then (TerminalView: its own name, else its config's),
 * so the conversation the start goes on with, under whatever id, carries the
 * name. A rename in the app is handed over at the next start; nothing is
 * typed into a running session.
 *
 * Until now no name was passed (dropped in v1.3.2, 2026-04-24): the label
 * went on the PowerShell line as text, and Windows PowerShell split a name
 * with a space, so part of it reached Claude Code as its first message. A
 * name is DATA here, on every route:
 *  - a direct start on Windows (claude-direct-launch.ts) and the session
 *    helper's launch on another machine: an argument of their own, never
 *    read by a shell on the way (POSIX hosts), or written for the one line
 *    Windows hands the program (windowsArgument, remote-helper session.ts);
 *  - a line typed into this computer's shell (spawn-claude-command.ts): only
 *    a reference to the session's variable (SESSION_NAME_ENV), as Ask
 *    Conductor's question is passed, so no shell parses the name;
 *  - a line typed into a host's shell over SSH (pty-manager.ts): one word of
 *    printable ASCII for the sh family (single quotes, and printf's octal
 *    escapes for `'` and every character past ASCII), or a double-quoted
 *    value for cmd.exe.
 * Windows shell lines (PowerShell's binder, cmd.exe) cannot carry every
 * character in double quotes: a `"` goes as U+201D, a `%` as U+FF05, and the
 * backslashes and whitespace at its end are dropped
 * (sessionNameForWindowsShell). The direct start and every sh-family route
 * hand the name over exactly (a legacy SSH line cuts a name whose ASCII word
 * would pass its bound: sshSessionNameFlag).
 *
 * No name for an Ask Conductor tab (its own naming is not this lane's), a
 * terminal, or a sign-in tab; nor for a launch whose user's extra arguments
 * (Advanced) name the session themselves (userNamesSession): theirs is the
 * only name it gets.
 */
import { cleanSessionName, sessionNameForWindowsShell } from '../shared/session-name'
import { logInfo } from './debug-logger'

/** The variable a local Claude Code launch typed into the tab's shell reads
 *  the name from. App-owned: one inherited from the app's own environment is
 *  removed before every local session starts (buildClaudeLocalSpawn), and the
 *  line names it only when the launch set it (claudeShellLine reads it off
 *  the environment the spawn got). */
export const SESSION_NAME_ENV = 'CCC_SESSION_NAME'

/** The longest name handed over: pty:spawn's bound on `configLabel`. */
const LAUNCH_NAME_MAX = 100

/** What of the spawn options decides the name. */
export interface SessionNameSource {
  configLabel?: string
  isAsk?: boolean
  shellOnly?: boolean
  /** The user's own extra arguments (Advanced), as the launch places them. */
  extraArgs?: string
}

/**
 * Whether the user's extra arguments name the session themselves: Claude
 * Code's `--name <name>`, `--name=<name>` or `-n <name>`, before a `--` (after
 * which a word is not an option). Their words are split on whitespace, as
 * every launch places them (IPC-charset-guarded, no quoting in them).
 */
export function userNamesSession(extraArgs: string | undefined): boolean {
  if (typeof extraArgs !== 'string') return false
  for (const word of extraArgs.trim().split(/\s+/)) {
    if (word === '--') return false
    if (word === '--name' || word.startsWith('--name=') || word === '-n') return true
  }
  return false
}

/** TerminalView's word for a tab with neither a name of its own nor its
 *  config's (it sends `customName || label || 'default'`), which main reads
 *  as no name, as canvas-session-link.ts canvasConfigNameForSession does. */
const NO_NAME_LABEL = 'default'

/**
 * The name a Claude Code launch is handed: the tab's own (pty:spawn's
 * `configLabel`, which TerminalView sets to the tab's name, else its
 * config's), cleaned (cleanSessionName). Null for an Ask Conductor tab, a
 * terminal (shell only), a name with nothing left and TerminalView's
 * literal `'default'` (NO_NAME_LABEL, review finding 10); and (review finding 5)
 * for a launch whose user's extra arguments name the session (userNamesSession):
 * two names would reach Claude Code, the user's last, so it would report
 * theirs, the tab's name would never match it, and neither direction would
 * sync. Theirs wins on its own, and one line says so.
 */
export function launchSessionName(o: SessionNameSource | undefined): string | null {
  if (!o || o.isAsk === true || o.shellOnly === true) return null
  const name = cleanSessionName(o.configLabel, LAUNCH_NAME_MAX)
  if (name === NO_NAME_LABEL) return null
  if (name !== null && userNamesSession(o.extraArgs)) {
    logInfo('[session-name] the extra arguments name the session (--name or -n), so the tab\'s name is not handed over at this start')
    return null
  }
  return name
}

/** The reference a launch line typed into this computer's shell carries
 *  after `--name`: braced for PowerShell, so it ends where the name ends;
 *  double-quoted for the sh family, where `"$VAR"` is one word after
 *  expansion and nothing in it is read again. */
export function sessionNameRef(isWindows: boolean): string {
  return isWindows ? '${env:CCC_SESSION_NAME}' : '"$CCC_SESSION_NAME"'
}

/**
 * The value SESSION_NAME_ENV holds for a line typed into this computer's
 * shell, or null when there is no name to hand over.
 *
 * POSIX: the clean name as it is (`"$CCC_SESSION_NAME"` is expanded after the
 * line is split into words, so quotes, `$( )`, backticks, globs and `;` are
 * text).
 *
 * Windows: the name in its Windows-shell form (sessionNameForWindowsShell)
 * inside one pair of double quotes. Windows PowerShell 5.1 (the session's
 * shell) writes a program's arguments into one command line, wrapping an
 * argument in quotes only when it holds whitespace outside quotes, and never
 * escaping a quote inside it; with this value every character is already
 * inside the value's own quotes, so the binder adds none and hands it on as
 * it is. The program then reads one argument, the name, by the C runtime's
 * rule (claude.exe, node.exe) or after cmd.exe (an npm `claude.cmd`), for
 * which `& | < > ^` inside quotes are text. The value holds no `"` and does
 * not end in a backslash, so neither reader can end it early.
 */
export function sessionNameEnvValue(name: string, isWindows: boolean): string | null {
  const clean = cleanSessionName(name, LAUNCH_NAME_MAX)
  if (clean === null) return null
  if (!isWindows) return clean
  const safe = sessionNameForWindowsShell(clean)
  return safe === null ? null : `"${safe}"`
}

/** The longest name word a legacy SSH line on a POSIX host carries, counted
 *  as the tmux wrapper carries it (each `'` as `'\''`). The wrapper quotes
 *  the line again and carries it twice (ssh-tmux.ts buildTmuxLaunchCommand),
 *  and the whole line must stay under the host terminal's 4096-byte line:
 *  the worst line without a name (every flag, the user's 512 characters of
 *  extra arguments) measured 2837 (TMUX_LAUNCH_LINE_BUDGET's note), and two
 *  words of 400 keep it under the wrapper's own budget of 3800. */
const SSH_NAME_WORD_MAX = 400

/** Printable ASCII but `'`: text inside single quotes, one byte each. */
const SSH_PLAIN_RE = /^[\x20-\x26\x28-\x7e]$/

/**
 * A name as one sh-family word of printable ASCII only. Runs of printable
 * ASCII but `'` go in single quotes, where every character is text. Every
 * `'` and every other character goes as its UTF-8 bytes, each an octal
 * escape for printf (`"$(printf \\303\\251)"`: printf's format holds only
 * backslashes and digits, so it is read as nothing but those bytes; the
 * substitution is double-quoted, and is one word). So the line typed into
 * the host's interactive shell holds no byte past 0x7f: a shell whose line
 * editor reads such a byte as a Meta key (bash's readline in the C or POSIX
 * locale, where convert-meta is on: the second byte of `ã` is M-#, which
 * comments the line out and runs it) types nothing but the line.
 */
function shAsciiWord(name: string): string {
  let word = ''
  let plain = ''
  let bytes = ''
  const flushPlain = (): void => { if (plain) { word += `'${plain}'`; plain = '' } }
  const flushBytes = (): void => { if (bytes) { word += `"$(printf ${bytes})"`; bytes = '' } }
  for (const ch of Array.from(name)) {
    if (SSH_PLAIN_RE.test(ch)) { flushBytes(); plain += ch; continue }
    flushPlain()
    for (const b of Buffer.from(ch, 'utf8')) bytes += `\\\\${b.toString(8).padStart(3, '0')}`
  }
  flushPlain()
  flushBytes()
  return word
}

/** A word's length as the tmux wrapper carries it: each `'` as `'\''`. */
const nestedLength = (word: string): number => word.length + 3 * (word.split("'").length - 1)

/**
 * The `--name` option on a legacy SSH launch line, typed into the host's
 * login shell (pty-manager.ts), or '' for no name.
 *
 * The sh family: one word of printable ASCII only (shAsciiWord), which the
 * shell reads back exactly as the name, bare and inside the tmux wrapper's
 * single quotes (ssh-tmux.ts singleQuote), which nest. A name whose word
 * would pass SSH_NAME_WORD_MAX (a long name of accented, CJK or emoji
 * characters, or of many apostrophes) is cut, a character at a time from its
 * end, until it fits: the line keeps its length and the session still starts.
 *
 * A Windows host (cmd.exe): the Windows-shell form in double quotes, where
 * `& | < > ^` are text.
 */
export function sshSessionNameFlag(name: string | null, windowsHost: boolean): string {
  const clean = cleanSessionName(name, LAUNCH_NAME_MAX)
  if (clean === null) return ''
  if (!windowsHost) {
    const points = Array.from(clean)
    for (let n = points.length; n > 0; n--) {
      const cut = n === points.length ? clean : points.slice(0, n).join('').trimEnd()
      if (!cut) continue
      const word = shAsciiWord(cut)
      if (nestedLength(word) <= SSH_NAME_WORD_MAX) return `--name ${word}`
    }
    return ''
  }
  const safe = sessionNameForWindowsShell(clean)
  return safe === null ? '' : `--name "${safe}"`
}

/**
 * The `--name` arguments of a launch through the session helper on another
 * machine (providers/claude/remote-launch.ts claudeRemoteArgs), or none. On a
 * POSIX host they reach Claude Code as arguments (the login shell's wrapper
 * takes them as its positional parameters). On a Windows host the helper's
 * launch may write them into a cmd.exe or PowerShell line, which refuses a
 * value with `"`, `%` or a control character (remote-helper session.ts
 * checkWindowsLineValues) and doubles a run of backslashes at a value's end
 * (windowsLineArgs), so the name goes in its Windows-shell form there (no
 * `"`, no `%`, no backslash at its end), and a launch is never refused for
 * its name.
 */
export function remoteSessionNameArgs(name: string | null | undefined, windowsHost: boolean): string[] {
  const clean = cleanSessionName(name, LAUNCH_NAME_MAX)
  if (clean === null) return []
  const value = windowsHost ? sessionNameForWindowsShell(clean) : clean
  return value === null ? [] : ['--name', value]
}
