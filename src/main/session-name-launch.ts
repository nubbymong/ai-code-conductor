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
 *  - a line typed into a host's shell over SSH (pty-manager.ts): a single-
 *    quoted word for the sh family, or a double-quoted value for cmd.exe.
 * Windows shell lines (PowerShell's binder, cmd.exe) cannot carry every
 * character in double quotes: a `"` goes as U+201D, a `%` as U+FF05, and a
 * trailing backslash is dropped (sessionNameForWindowsShell). The direct
 * start and every sh-family route hand the name over exactly.
 *
 * No name for an Ask Conductor tab (its own naming is not this lane's), a
 * terminal, or a sign-in tab; nor for a launch whose user's extra arguments
 * (Advanced) name the session themselves (userNamesSession): theirs is the
 * only name it gets.
 */
import { cleanSessionName, sessionNameForWindowsShell } from '../shared/session-name'
import { quoteArgForShell } from '../shared/shell-quote'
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

/**
 * The name a Claude Code launch is handed: the tab's own (pty:spawn's
 * `configLabel`, which TerminalView sets to the tab's name, else its
 * config's), cleaned (cleanSessionName). Null for an Ask Conductor tab, a
 * terminal (shell only) and a name with nothing left; and (review finding 5)
 * for a launch whose user's extra arguments name the session (userNamesSession):
 * two names would reach Claude Code, the user's last, so it would report
 * theirs, the tab's name would never match it, and neither direction would
 * sync. Theirs wins on its own, and one line says so.
 */
export function launchSessionName(o: SessionNameSource | undefined): string | null {
  if (!o || o.isAsk === true || o.shellOnly === true) return null
  const name = cleanSessionName(o.configLabel, LAUNCH_NAME_MAX)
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

/** The longest quoted name a legacy SSH line carries: a name of 100
 *  characters with a dozen apostrophes. The tmux wrapper quotes the line
 *  again and carries it twice (ssh-tmux.ts buildTmuxLaunchCommand), and the
 *  whole line must stay under the host terminal's 4096-byte line
 *  (TMUX_LAUNCH_LINE_BUDGET); each `'` costs four characters here and
 *  thirteen there. */
const SSH_QUOTED_NAME_MAX = 150

/**
 * The `--name` option on a legacy SSH launch line, typed into the host's
 * login shell (pty-manager.ts), or '' for no name. The sh family: the name in
 * single quotes (quoteArgForShell, POSIX form), where every character but `'`
 * is text and `'` is written `'\''`; the tmux wrapper single-quotes the whole
 * line again (ssh-tmux.ts singleQuote), which nests. A name whose quoted form
 * would be longer than SSH_QUOTED_NAME_MAX goes with each `'` as U+2019, so
 * the line keeps its length. A Windows host (cmd.exe): the Windows-shell form
 * in double quotes, where `& | < > ^` are text.
 */
export function sshSessionNameFlag(name: string | null, windowsHost: boolean): string {
  const clean = cleanSessionName(name, LAUNCH_NAME_MAX)
  if (clean === null) return ''
  if (!windowsHost) {
    const quoted = quoteArgForShell(clean, false)
    return `--name ${quoted.length <= SSH_QUOTED_NAME_MAX ? quoted : quoteArgForShell(clean.replace(/'/g, '\u2019'), false)}`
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
 * value with `"` or `%` and one ending in a backslash (remote-helper
 * session.ts checkWindowsLineValues), so the name goes in its Windows-shell
 * form there, and a launch is never refused for its name.
 */
export function remoteSessionNameArgs(name: string | null | undefined, windowsHost: boolean): string[] {
  const clean = cleanSessionName(name, LAUNCH_NAME_MAX)
  if (clean === null) return []
  const value = windowsHost ? sessionNameForWindowsShell(clean) : clean
  return value === null ? [] : ['--name', value]
}
