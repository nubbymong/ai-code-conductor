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
 *  - a direct start on Windows (providers/claude/direct-launch.ts) and the session
 *    helper's launch on another machine: an argument of their own, never
 *    read by a shell on the way (POSIX hosts), or written for the one line
 *    Windows hands the program (windowsArgument, remote-helper session.ts);
 *  - a line typed into this computer's shell (providers/claude/launch-command.ts): only
 *    a reference to the session's variable (SESSION_NAME_ENV), as Ask
 *    Conductor's question is passed, so no shell parses the name;
 *  - the session helper's launch on another machine (remoteSessionNameArgs):
 *    arguments, never a line a shell reads.
 * Windows shell lines (PowerShell's binder, cmd.exe) cannot carry every
 * character in double quotes: a `"` goes as U+201D, a `%` as U+FF05, a `!` as
 * U+FF01 unless Claude Code is an `.exe`, and the backslashes and whitespace
 * at its end are dropped
 * (sessionNameForWindowsShell). The direct start and every sh-family route
 * hand the name over exactly.
 *
 * No name for an Ask Conductor tab (its own naming is not this lane's), a
 * terminal, or a sign-in tab; nor for a launch whose user's extra arguments
 * (Advanced) name the session themselves (userNamesSession): theirs is the
 * only name it gets.
 */
import { cleanSessionName, sessionNameForWindowsShell } from '../shared/session-name'
import { logInfo } from './debug-logger'
import { startsAsExe } from './terminal-launch-line'

/** The variable a local Claude Code launch typed into the tab's shell reads
 *  the name from. App-owned: one inherited from the app's own environment is
 *  removed before every local session starts (terminal-tab.ts localShellEnv), and the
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
 * not end in a backslash, so neither reader can end it early. `program`: the
 * Claude Code that will run, also where the resume list starts it; its name
 * keeps a `!` only where that is an `.exe` (startsAsExe).
 */
export function sessionNameEnvValue(name: string, isWindows: boolean, program?: string): string | null {
  const clean = cleanSessionName(name, LAUNCH_NAME_MAX)
  if (clean === null) return null
  if (!isWindows) return clean
  const safe = sessionNameForWindowsShell(clean, startsAsExe(program))
  return safe === null ? null : `"${safe}"`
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
 * `"`, no `%`, no backslash at its end, and no `!` unless `program`, the
 * host's Claude Code, is an `.exe`), and a launch is never refused for its
 * name.
 */
export function remoteSessionNameArgs(name: string | null | undefined, windowsHost: boolean, program?: string): string[] {
  const clean = cleanSessionName(name, LAUNCH_NAME_MAX)
  if (clean === null) return []
  const value = windowsHost ? sessionNameForWindowsShell(clean, startsAsExe(program)) : clean
  return value === null ? [] : ['--name', value]
}
