// The shell a tab on this computer opens: a plain terminal, an elevated one,
// and a sign-in tab, which is a shell the app types a sign-in line into
// (local-sign-in-tab.ts). A terminal tab starts no assistant, so nothing here
// names one: the variables a tab carries, what an elevated shell keeps through
// sudo and where a sign-in tab finds its program are asked of the packages
// (SessionProvider terminalTabEnv, terminalTabKeeps, signInTabPath). A
// session's own shell starts from the same two things (localShellEnv,
// localShellArgs).
import * as os from 'os'
import { commandSecretEnvName } from '../shared/command-secret'
import { AGENTS_ENV, LEFT_OUT_ENV } from './terminal-launch-line'
import { SESSION_NAME_ENV } from './session-name-launch'
import { findOnWindowsPath, withFullyQualifiedProgramLookup } from './windows-programs'
import { launchLookupsArmed } from './launch-lookups-armed'
import { GSUDO_NOT_FOUND, GSUDO_LOOKUP_UNDER_WAY, recentGsudo, warmGsudo } from './gsudo-lookup'
import { localSessionShell, shFamilyLoginShell } from './login-shell'
import { colorFgBgValue } from './providers/host-color-scheme'

/** The environment of a shell opened on this computer for a session: the one it
 *  inherits (`source`, never changed) with the session's id, without the app's
 *  own variables that are set for one launch only, and with the terminal's
 *  light or dark scheme. */
export function localShellEnv(source: NodeJS.ProcessEnv, sessionId: string, hostColorScheme?: 'light' | 'dark'): Record<string, string> {
  const env: Record<string, string> = { ...source, CLAUDE_MULTI_SESSION_ID: sessionId } as Record<string, string>
  // The agent templates' variable is the app's own, set for one launch only
  // (from this session's templates): a value inherited from the app's
  // environment, in any spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === AGENTS_ENV) delete env[k]
  // 2.1.3-beta.34 (lane NS): the tab name's variable is the app's own too,
  // set for one launch only (session-name-launch.ts): a value inherited from
  // the app's environment, in any spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === SESSION_NAME_ENV) delete env[k]
  // The opening text's variable is the app's own too, set for one launch only
  // (by the start that has an opening text): a value inherited from the app's
  // environment, in any spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === 'CCC_ASK_PROMPT') delete env[k]
  // The names a launch line clears are the app's own too, set only for a session on an added account and for a
  // sign-in tab (terminal-launch-line.ts leftOutValue): an inherited value, in any spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === LEFT_OUT_ENV) delete env[k]

  // Tell a CLI (and any TUI) the host terminal's light/dark scheme via
  // COLORFGBG, which a CLI may read first when it detects its theme.
  // Without this, a session launched while CCC is in light mode keeps a dark
  // theme, so its user-message blocks render with dark/black backgrounds on
  // the light terminal. Format is "foreground;background" by ANSI index; the
  // background field is the one read (7 / 9-15 = light, 0-6 / 8 = dark). Set
  // for ALL session kinds (the terminal IS this theme). dark -> "15;0" matches
  // the prior implicit behaviour, so dark mode is unchanged; only theme
  // detection runs at startup, so this affects newly launched sessions, not
  // ones already running.
  if (hostColorScheme) env.COLORFGBG = colorFgBgValue(hostColorScheme)
  return env
}

/** The arguments the app's shells start with. macOS and Linux start a LOGIN
 *  shell (-l), so PATH picks up Homebrew/nvm/npm-global entries from the
 *  user's profile files. A Finder/Dock-launched app inherits launchd's
 *  minimal PATH, and a non-login zsh never sources ~/.zprofile, so without
 *  this every session hits "command not found" while the onboarding check
 *  (which already uses -l) passes. */
export function localShellArgs(platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? [] : ['-l']
}

/** What a terminal tab's shell is built from. */
export interface TerminalShellOptions {
  readonly sessionId: string
  /** The terminal runs as administrator (gsudo on Windows, sudo elsewhere). */
  readonly elevated?: boolean
  /** A tab the app opens to run one line it built (the install or update tab,
   *  terminalOptions.noCommandSecrets). On Windows its shell, and what that
   *  line starts by a bare name (npm.cmd's node), finds programs only in the
   *  folders PATH names in full (withFullyQualifiedProgramLookup). Any other
   *  terminal tab keeps the user's own lookup. */
  readonly fullyQualifiedLookup?: boolean
  /** A sign-in tab: a shell the app types a sign-in line into, so it is the
   *  shell such a line is written for, never the user's own terminal shell
   *  and never an elevated one. */
  readonly signIn?: boolean
  /** Terminal-only secret argument, resolved from the OS keychain in main.
   *  Placed in the spawn ENV (never in the command text), so it cannot land in
   *  the shell's on-disk history. */
  readonly terminalSecret?: string
  /** Secret arguments of command BUTTONS visible to this config, keyed by
   *  command id (collectCommandSecrets). Each becomes CCC_CMD_SECRET_<id>;
   *  the button types the reference. Never accepted from the renderer. */
  readonly commandSecrets?: Record<string, string>
  /** The host's light or dark scheme (COLORFGBG). */
  readonly hostColorScheme?: 'light' | 'dark'
}

/** What the packages say a terminal tab's shell needs. */
export interface TerminalShellParts {
  /** The variables every terminal tab carries (terminalTabEnvOf). */
  readonly env: Readonly<Record<string, string>>
  /** The NAME=value words an elevated shell keeps through sudo (terminalTabKeepsOf). */
  keeps(env: Readonly<Record<string, string | undefined>>): readonly string[]
  /** A sign-in tab off Windows: the PATH its program is on where the login shell cannot run the line, or null
   *  (SessionProvider.signInTabPath of the tab's assistant). */
  signInPath?(source: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | null
}

/**
 * The shell, arguments and environment of a terminal tab or a sign-in tab.
 *
 * The environment, the session shell, the elevated helper (gsudo) and, off
 * Windows, the login shell asked for its PATH all come from `source` (the env
 * the session inherits; this process's own by default); `source` itself is
 * never changed.
 */
export function buildTerminalShell(
  opts: TerminalShellOptions,
  parts: TerminalShellParts,
  source: NodeJS.ProcessEnv = process.env,
): { cmd: string; args: string[]; env: Record<string, string> } {
  const env = localShellEnv(source, opts.sessionId, opts.hostColorScheme)
  // Terminal-only secret argument. The secret goes in the ENV, and the launch
  // line references the variable rather than the value, so the plaintext never
  // reaches the shell's persistent history (PSReadLine writes every submitted
  // line to disk) or the config file. Same-user processes can still read the
  // env — that is the existing local-trust boundary, and it is strictly better
  // than a secret sitting in ConsoleHost_history.txt forever.
  if (opts.signIn !== true && opts.terminalSecret) env.CCC_ARG_SECRET = opts.terminalSecret
  // Command-button secrets, same contract, one variable per command: the
  // button types `${env:CCC_CMD_SECRET_<id>}` and the shell expands it. The id
  // was validated in main before it got here, and is checked again on the way
  // into a variable name because this is the last line of defence before the
  // environment. A sign-in tab runs the app's own line, so it gets none.
  if (opts.signIn !== true && opts.commandSecrets) {
    for (const [id, value] of Object.entries(opts.commandSecrets)) {
      const name = commandSecretEnvName(id)
      if (name && typeof value === 'string' && value) env[name] = value
    }
  }
  // What the registered packages say every terminal tab carries, so a CLI
  // started in it, by hand or by the app in a sign-in tab, is held to the same
  // protective settings as a session of it.
  Object.assign(env, parts.env)

  // POSIX: the same shell the CLI probes use (login-shell.ts), so a box the
  // probe passes is a box the launch can spawn on.
  const shell = localSessionShell(source, os.platform())
  const shellArgs = localShellArgs(os.platform())
  // The install or update tab the app opens to run its own line
  // (opts.fullyQualifiedLookup): on Windows that line's program, and what it
  // starts by a bare name (npm.cmd's node), is found only in the folders PATH
  // names in full, never in the tab's working folder nor in one named relative
  // to it (withFullyQualifiedProgramLookup). Any other terminal tab keeps the
  // user's own lookup rules.
  const tabEnv = opts.fullyQualifiedLookup && os.platform() === 'win32' ? withFullyQualifiedProgramLookup(env) : env

  if (opts.signIn === true) {
    // The app types its line into this shell. Off Windows that line is written
    // for the sh family, so the shell is a sh-family login shell whatever the
    // user's own shell is (shFamilyLoginShell). When the login shell is outside
    // that family, the PATH it builds is where the program is: the shell
    // carries that PATH and starts without -l (no login profile rebuilds it).
    if (os.platform() !== 'win32') {
      const launcher = shFamilyLoginShell(source, os.platform())
      const own = parts.signInPath?.(source, os.platform()) ?? null
      if (own !== null) return { cmd: launcher, args: [], env: { ...env, PATH: own } }
      return { cmd: launcher, args: shellArgs, env }
    }
    // Windows: the line starts the program in the tab's folder, and a command
    // shim starts further programs by a bare name (`node`): those are found
    // only in the folders PATH names in full.
    return { cmd: shell, args: shellArgs, env: withFullyQualifiedProgramLookup(env) }
  }

  if (opts.elevated) {
    // Windows: gsudo by the full path found in PATH's folders, never by name;
    // without it no elevated terminal starts.
    if (os.platform() === 'win32') {
      // 2.1.3-beta.5: the answer of the look made once, off the event loop,
      // before the launch (gsudo-lookup.ts; ipc/pty-handlers.ts holds the
      // launch for it). With none kept, PATH is not walked here from the
      // start of main on: the look is started for the next try.
      const kept = recentGsudo(source)
      if (kept === undefined && launchLookupsArmed()) {
        warmGsudo(source)
        throw new Error(GSUDO_LOOKUP_UNDER_WAY)
      }
      const gsudo = kept !== undefined ? kept : findOnWindowsPath(['gsudo.exe'], source)
      if (!gsudo) throw new Error(GSUDO_NOT_FOUND)
      return { cmd: gsudo, args: [shell, ...shellArgs], env: tabEnv }
    }
    // sudo resets the environment; the words it keeps are handed on through
    // `env NAME=value`, which sudo runs as the command.
    const keeps = parts.keeps(tabEnv)
    return { cmd: 'sudo', args: [...(keeps.length > 0 ? ['env', ...keeps] : []), shell, ...shellArgs], env: tabEnv }
  }

  return { cmd: shell, args: shellArgs, env: tabEnv }
}
