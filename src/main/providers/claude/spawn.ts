import * as os from 'os'
import { z } from 'zod'
import { commandSecretEnvName } from '../../../shared/command-secret'
import { AGENTS_ENV, LEFT_OUT_ENV, askPromptEnvValue } from '../../terminal-launch-line'
import { SESSION_NAME_ENV } from '../../session-name-launch'
import { findOnWindowsPath, windowsEnvValue, withFullyQualifiedProgramLookup } from '../../windows-programs'
import { CLAUDE_LOOKUP_UNDER_WAY, CLAUDE_NOT_ON_PATH, CLAUDE_PATH_NOT_ANSWERING, CLAUDE_WINDOWS_NAMES, claudeFromPowerShellProfileForLaunch, claudeInLoginShellPathForLaunch, claudeOnWindowsPathAnswered, claudeOnWindowsPathUnanswered, claudeOnWindowsPathWalkedRecently, recentClaudeInLoginShellPath, recentClaudeOnWindows, recordClaudeOnWindows } from '../../claude-cli-probe'
import { programToRun } from '../../assistant-install-folder'
import { launchLookupsArmed } from '../../launch-lookups-armed'
import { GSUDO_NOT_FOUND, GSUDO_LOOKUP_UNDER_WAY, recentGsudo, warmGsudo } from '../../gsudo-lookup'
import { LEGACY_PIN_NOT_USED, isValidLegacyVersion } from '../../../shared/legacy-version'
import { logInfo } from '../../debug-logger'
import { localSessionShell, shFamilyLoginShell } from '../../login-shell'
import type { LegacyVersion } from '../../../shared/types'
import type { SpawnOptions } from '../types'
import { defineSpawnPart } from '../spawn-part'
import { CLAUDE_OPTIONS_PART } from './options'
import { colorFgBgValue } from '../host-color-scheme'
import { askModDirFor } from '../../ask-conductor/ask-sessions'
import { CLAUDE_SYNC_OUTPUT_ON, CLAUDE_SYNC_OUTPUT_VAR } from './remote-launch'

/** Claude Code's own part of a launch (SpawnOptions.harnessPart): the fields
 *  only it reads. The first three come from the window's request (checked
 *  below); the last three are the app's own, read from its settings by main
 *  (classic terminal copy and paste, clickable questions, background tasks),
 *  and stamped as variables on the launch. */
export interface ClaudeSpawnPart {
  legacyVersion?: LegacyVersion
  agentsConfig?: Array<{ name: string; description: string; prompt: string; model?: string; tools?: string[] }>
  disableAutoMemory?: boolean
  /** v1.5.32: when true (or undefined = default), sets CLAUDE_CODE_DISABLE_MOUSE=1
   *  in the spawn env so xterm owns the mouse (classic selection, right-click
   *  copy/paste). When false, CC's mouse mode is preserved. */
  classicTerminalCopyPaste?: boolean
  /** v2.0: CC >= 2.1.195 renders question options as CLICKABLE targets, which
   *  misfire inside xterm.js. False (or undefined = CCC default) stamps
   *  CLAUDE_CODE_DISABLE_MOUSE_CLICKS=1 so answers stay keyboard-driven (wheel
   *  scroll unaffected). True preserves CC's clickable prompts. */
  clickableQuestions?: boolean
  /** v2.0.0-beta.3: a stray Ctrl+B (or /bg) detaches the session into a Claude
   *  Code background agent and strands the conversation (a beta tester hit this
   *  twice in two days). Absent or true stamps CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1
   *  so no keystroke can background a session; false restores CC's background feature. */
  disableBackgroundTasks?: boolean
}

/** The checks of the three fields the window sends (they moved here from the
 *  spawn request's schema, which holds the fields every harness shares). The
 *  bounds are defence in depth against an oversized payload; the real control
 *  is that none of them reaches a shell as command TEXT (the launch line quotes
 *  or references them). */
const CLAUDE_WINDOW_PART = z.object({
  legacyVersion: z.object({
    enabled: z.boolean(),
    version: z.string(),
  }).refine((lv) => !lv.enabled || isValidLegacyVersion(lv.version), {
    // P0.3. Since 2.1.1-beta.3 no launch uses the version: a Claude Code
    // version pinned in an older release is not used, and the launch starts
    // the installed Claude Code. An enabled pin must still be strict semver,
    // so a malformed one is refused here rather than carried on. Disabled
    // configs may carry a stale or empty version; leave those alone.
    path: ['version'],
    message: 'legacyVersion.version must be valid semver when enabled',
  }).optional(),
  // Bounded, not charset-guarded. `prompt` and `description` are free-form
  // natural language -- a metacharacter charset here would break the feature
  // for anyone writing an ordinary English sentence, so it is the wrong control.
  //
  // The real control is that this value never reaches a shell as command TEXT:
  // it is JSON-stringified and single-quote-escaped for the launch shell, and
  // scripts/resume-picker.js re-spawns with shell:false so there is no second,
  // unescaped parse (see buildSpawnTarget there -- shell:true on Windows
  // concatenated argv into a cmd.exe command line, which made this field a
  // command-execution path). These bounds are defence in depth against an
  // oversized payload, not the injection boundary.
  agentsConfig: z.array(z.object({
    name: z.string().max(200),
    description: z.string().max(2000),
    prompt: z.string().max(100_000),
    model: z.string().max(64).optional(),
    tools: z.array(z.string().max(200)).max(200).optional(),
  })).max(200).optional(),
  disableAutoMemory: z.boolean().optional(),
})

/** What Claude Code's launch part is (SessionProvider.spawnPart). */
export const CLAUDE_SPAWN_PART = defineSpawnPart<ClaudeSpawnPart>({
  owner: 'Claude Code',
  window: CLAUDE_WINDOW_PART,
  mainKeys: ['classicTerminalCopyPaste', 'clickableQuestions', 'disableBackgroundTasks'],
  options: CLAUDE_OPTIONS_PART,
})

/** This launch's Claude Code part. A field that is not Claude Code's own is
 *  refused by name: the launch is never started on it. */
export function claudePartOf(opts: SpawnOptions): ClaudeSpawnPart {
  const parsed = CLAUDE_SPAWN_PART.parse(opts.harnessPart, 'main')
  if (!parsed.ok) throw new Error(`the launch is not Claude Code's: ${parsed.message}`)
  return parsed.part
}

/** The protective CLAUDE_CODE_* variables a launch stamps from the three
 *  settings of the part: classic terminal copy and paste (default on), clickable
 *  questions (default off), background tasks (default off). An absent setting
 *  is the default. Where this computer is not Windows, the whole redraws too
 *  (CLAUDE_SYNC_OUTPUT_VAR), whatever the settings. */
export function claudeProtectiveEnv(flags: { readonly [K in 'classicTerminalCopyPaste' | 'clickableQuestions' | 'disableBackgroundTasks']?: unknown }): Record<string, string> {
  const env: Record<string, string> = {}
  // Disable CC's mouse mode + alternate screen when classic copy/paste is
  // on (default true). Disabling mouse lets xterm own the mouse → classic text selection
  // + right-click copy/paste work the standard terminal way. Disabling the alternate screen
  // forces CC to use the inline renderer so conversation output stays in the terminal's
  // native scrollback — the mouse wheel then scrolls line-by-line through history instead
  // of sending arrow-key events (which the alt-screen fullscreen renderer would handle).
  // When the user opts out (classicTerminalCopyPaste === false), CC's mouse tracking and
  // alternate screen are restored and copy-on-select becomes active again.
  if (flags.classicTerminalCopyPaste !== false) {
    env.CLAUDE_CODE_DISABLE_MOUSE = '1'
    env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = '1'
  }
  // CC >= 2.1.195: question options render as clickable targets, which misfire
  // inside xterm.js (stray clicks answer prompts). The official opt-out is
  // CLAUDE_CODE_DISABLE_MOUSE_CLICKS (disables click/drag/hover, keeps wheel
  // scroll); older CC versions ignore the var. Off by default in CCC -- the
  // Settings toggle (clickableQuestions) opts back in per user choice.
  if (flags.clickableQuestions !== true) env.CLAUDE_CODE_DISABLE_MOUSE_CLICKS = '1'
  // CC background tasks / agents: a stray Ctrl+B (or /bg) detaches the running
  // session into a background agent and strands the conversation (a beta tester
  // lost sessions twice this way). Default-on protective: absent/true disables
  // the feature so no keystroke can background a session. Set false to restore it.
  if (flags.disableBackgroundTasks !== false) env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS = '1'
  if (os.platform() !== 'win32') env[CLAUDE_SYNC_OUTPUT_VAR] = CLAUDE_SYNC_OUTPUT_ON
  return env
}

/** What a terminal tab carries for Claude Code (SessionProvider.terminalTabEnv):
 *  the same variables a Claude Code session carries, read from the app's
 *  settings, so a `claude` the user starts by hand in any tab, or the app starts
 *  in a sign-in tab, is held to the same protective settings. */
export function claudeTerminalTabEnv(settings: Readonly<Record<string, unknown>> | null): Record<string, string> {
  // The settings go straight in: claudeProtectiveEnv holds the one copy of each default.
  return claudeProtectiveEnv(settings ?? {})
}

/** Claude Code's list of plugin folders to load for one session, read from
 *  its environment ("each loaded exactly as a --plugin-dir"). */
export const PLUGIN_DIRS_ENV = 'CLAUDE_CODE_PLUGIN_DIRS'

/**
 * 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the session's
 * plugin folders with the Ask Conductor mod's added, for an Ask Conductor
 * launch that has one (ask-sessions.ts, set by pty:spawn right before it);
 * otherwise the environment as it was. A list the user's own environment
 * already names (in any spelling) is kept, the mod's folder after it, so the
 * user's own plugins still load. Any other session is handed no mod.
 */
export function withAskModPluginDir(env: Record<string, string>, sessionId: string, platform: NodeJS.Platform = os.platform()): Record<string, string> {
  const modDir = askModDirFor(sessionId)
  if (!modDir) return env
  const key = Object.keys(env).find((k) => k.toUpperCase() === PLUGIN_DIRS_ENV)
  const own = key !== undefined ? env[key] : ''
  const out = { ...env }
  if (key !== undefined) delete out[key]
  out[PLUGIN_DIRS_ENV] = own ? `${own}${platform === 'win32' ? ';' : ':'}${modDir}` : modDir
  return out
}

// The host light/dark scheme and its COLORFGBG encoding live in
// ../host-color-scheme (shared by the local Claude env, the Codex env and the
// SSH remote launch line -- book item 34); callers import them from there.

/** What a launch says when Claude Code is in none of PATH's folders (the
 *  one message every check and start uses, claude-cli-probe.ts). */
export { CLAUDE_NOT_ON_PATH }

/** Claude Code on Windows, found IN-PROCESS in the folders PATH names
 *  (`env`), in the order every check and start asks (claude-cli-probe.ts
 *  CLAUDE_WINDOWS_NAMES: `claude.exe` in any of them, then `claude.cmd`, then
 *  `claude.bat`). The launch cannot wait, so a recent answer of the same walk
 *  (the CLI check asks every 30 s, off the event loop; a session's launch,
 *  and each other caller of resolveClaudeBinary, walks off the event loop
 *  first when no Claude Code is known, launch-walk.ts) is used as is,
 *  whether it found Claude Code or
 *  not; only with no recent walk of this PATH at all does this walk it here,
 *  and its answer is kept for the next
 *  launch. When none is there, the Claude Code the user's PowerShell profile
 *  last named (claude-cli-probe.ts claudeFromPowerShellProfileForLaunch: the
 *  answer kept from asking Windows PowerShell with that profile, which a
 *  session's PowerShell also runs, also while a PATH refresh, the one at
 *  start or a check the user asked for, has made it stale); without a
 *  current answer that question starts in the
 *  background for the next launch, and with none kept at all this one gets
 *  null. Null is never a bare name.
 *
 *  Null too, with nothing walked here and the profile not read, while the
 *  walk of this PATH off the event loop has passed its deadline with a
 *  folder still unanswered (claude-cli-probe.ts
 *  claudeOnWindowsPathUnanswered): which Claude Code PATH names first is not
 *  known then, a walk in place would wait on that same folder, and the
 *  profile's Claude Code comes only after every folder of PATH has said it
 *  holds none. resolveClaudeBinary says which of the two it was. */
export function findClaudeOnWindows(env: NodeJS.ProcessEnv = process.env, stat?: (p: string) => boolean): string | null {
  const recent = recentClaudeOnWindows(env)
  if (recent) return recent
  // A walk of this PATH less than a minute ago found none, and the profile
  // names none: that is the answer. PATH is not walked again here, on the
  // main process's own thread, where a folder on a share that does not
  // answer would hold everything. Every caller makes that walk off the
  // event loop first (launch-walk.ts): a session's launch, the path
  // the Find Claude step shows, the setup terminal and the /insights
  // terminal. So a Claude Code installed since is still seen at once.
  if (claudeOnWindowsPathWalkedRecently(env)) return null
  // The walk of this PATH off the event loop is past its deadline, a folder
  // still unanswered: no answer, and none is made here.
  if (claudeOnWindowsPathUnanswered(env)) return null
  // 2.1.3-beta.5: from the start of main on, PATH is never walked here
  // either. The walk shared by every caller, made off the event loop (one
  // stat at a time, claude-cli-probe.ts sharedClaudeWalk), is started and
  // keeps its answer for the next launch; this one has none. A launch is held
  // for that walk before it gets here (launch-walk.ts), so this is a
  // launch asked for in the moment between. Before main has started no
  // launch is asked for, and a unit test that drives one has nothing to wait
  // for: it walks in place, as before.
  if (launchLookupsArmed()) {
    void claudeOnWindowsPathAnswered(env)
    return null
  }
  const found = findOnWindowsPath(CLAUDE_WINDOWS_NAMES, env, stat, 'name')
  recordClaudeOnWindows(windowsEnvValue(env, 'PATH') ?? '', found, Date.now())
  if (found) return found
  return claudeFromPowerShellProfileForLaunch()
}

/** The Claude Code a launch runs: on Windows, the full path
 *  findClaudeOnWindows finds in `env` (or that the PowerShell profile gave),
 *  and when there is none this THROWS (CLAUDE_NOT_ON_PATH) so the launch starts nothing. It THROWS
 *  CLAUDE_PATH_NOT_ANSWERING instead when there is no answer because a
 *  folder PATH names has not answered the walk in time (also when an earlier
 *  walk, under a minute ago, found none): never the not-found
 *  message for that, and never a later folder's Claude Code. Elsewhere: for a user
 *  whose login shell is not of the sh family, the Claude Code found in the
 *  PATH that shell builds, by its full path, once the launch has that answer
 *  (claude-cli-probe.ts recentClaudeInLoginShellPath; buildClaudeLocalSpawn
 *  asks first); otherwise `claude`, which the session's login shell resolves
 *  from its own PATH.
 *
 *  A Claude Code version pinned in an older release (`legacyVersion`, still
 *  in some saved configs) is not used (2.1.1-beta.3): the launch runs the
 *  installed Claude Code, exactly as with no pin, and the log says so once,
 *  naming no path. Never a fall back to the pin, not even when no Claude Code
 *  is installed. */
export function resolveClaudeBinary(legacyVersion?: LegacyVersion, env: NodeJS.ProcessEnv = process.env): { cmd: string; args: string[] } {
  if (legacyVersion?.enabled && legacyVersion.version) logInfo(`[claude-provider] ${LEGACY_PIN_NOT_USED}`)

  if (os.platform() !== 'win32') return { cmd: recentClaudeInLoginShellPath(env, os.platform())?.claude ?? programToRun('claude'), args: [] }

  const found = findClaudeOnWindows(env)
  if (found) return { cmd: found, args: [] }
  // The walk of this PATH under way is past its deadline: which Claude Code
  // PATH names is not known now, which is not "not installed". Also with a
  // "none" under a minute old kept: a launch held for a new walk is waiting
  // to learn whether that still holds (a Claude Code installed since), and
  // that walk has not said.
  const why = claudeOnWindowsPathUnanswered(env) ? CLAUDE_PATH_NOT_ANSWERING
    : launchLookupsArmed() && !claudeOnWindowsPathWalkedRecently(env) ? CLAUDE_LOOKUP_UNDER_WAY
    : CLAUDE_NOT_ON_PATH
  logInfo(`[claude-provider] ${why}`)
  throw new Error(why)
}

/** The protective CLAUDE_CODE_* variables an elevated shell keeps (the launch
 *  stamps them for every local session kind). sudo resets the environment, so
 *  they would be dropped; they are handed on through `env NAME=value`, which
 *  sudo runs as the command. Only these five, only when set, and only a plain
 *  value: they are not secrets, and everything else the launch carries
 *  (command and terminal secrets included) stays OFF the command line, where
 *  `ps` shows it to every user. Empty when none is set (the user opted out of
 *  the three settings that set the other four), so the shell then starts as
 *  `sudo <shell> -l`; the whole redraws, which no setting turns off, go along
 *  with one of those four and never alone. */
const ELEVATED_KEPT_VARIABLES: readonly string[] = [
  'CLAUDE_CODE_DISABLE_MOUSE',
  'CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN',
  'CLAUDE_CODE_DISABLE_MOUSE_CLICKS',
  'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS',
  CLAUDE_SYNC_OUTPUT_VAR,
]
export function elevatedKeptVariables(env: Readonly<Record<string, string | undefined>>): string[] {
  const pairs = ELEVATED_KEPT_VARIABLES.flatMap((name) => {
    const value = env[name]
    return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,32}$/.test(value) ? [`${name}=${value}`] : []
  })
  return pairs.some((pair) => !pair.startsWith(`${CLAUDE_SYNC_OUTPUT_VAR}=`)) ? ['env', ...pairs] : []
}

/**
 * Build the bare shell + env for a local Claude (or shell-only) PTY spawn.
 *
 * Returns ONLY the shell binary, args, and env. The post-spawn shell-write
 * (cd + claude command + flags) is constructed and dispatched by pty-manager
 * because it depends on additional state (resume picker path, agents flag,
 * extra CLI flags) that is pty-manager's responsibility.
 *
 * The environment, the session shell, the elevated helper (gsudo) and, off
 * Windows, the login shell asked for its PATH all come from `source` (the env
 * the session inherits; this process's own by default); `source` itself is
 * never changed. The Claude Code the launch line names is resolveClaudeBinary's,
 * which takes its own env.
 */
export function buildClaudeLocalSpawn(
  opts: SpawnOptions,
  source: NodeJS.ProcessEnv = process.env,
  terminalEnv?: Readonly<Record<string, string>>,
): { cmd: string; args: string[]; env: Record<string, string> } {
  const part = claudePartOf(opts)
  const env: Record<string, string> = { ...source, CLAUDE_MULTI_SESSION_ID: opts.sessionId } as Record<string, string>
  // The agent templates' variable is the app's own, set for one launch only
  // (pty-manager, from this session's templates): a value inherited from the
  // app's environment, in any spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === AGENTS_ENV) delete env[k]
  // 2.1.3-beta.34 (lane NS): the tab name's variable is the app's own too,
  // set for one launch only (pty-manager, session-name-launch.ts): a value
  // inherited from the app's environment, in any spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === SESSION_NAME_ENV) delete env[k]
  // The opening text's variable is the app's own too, set for one launch only
  // (askPrompt, below): a value inherited from the app's environment, in any
  // spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === 'CCC_ASK_PROMPT') delete env[k]
  // The names a launch line clears are the app's own too, set only for a session on an added account and for a
  // sign-in tab (terminal-launch-line.ts leftOutValue): an inherited value, in any spelling, reaches no session.
  for (const k of Object.keys(env)) if (k.toUpperCase() === LEFT_OUT_ENV) delete env[k]

  // Tell Claude Code (and any TUI) the host terminal's light/dark scheme via
  // COLORFGBG, which Claude reads FIRST when auto-detecting its theme. Without
  // this, a session launched while CCC is in light mode keeps Claude's dark
  // theme, so its user-message blocks render with dark/black backgrounds on the
  // light terminal. Format is "foreground;background" by ANSI index; Claude reads
  // the background field (7 / 9-15 = light, 0-6 / 8 = dark). Set for ALL session
  // kinds (the terminal IS this theme). dark -> "15;0" matches the prior implicit
  // behavior, so dark mode is unchanged; only theme detection runs at startup, so
  // this affects newly launched sessions, not ones already running.
  if (opts.hostColorScheme) {
    env.COLORFGBG = colorFgBgValue(opts.hostColorScheme)
  }

  // Ask Conductor's opening question. The launch line references this variable
  // (askPromptRef) rather than carrying the text, so the shell never parses the
  // user's words and they never reach the shell's on-disk history. Set only when
  // non-empty: an empty variable would make `claude ""` start with a blank
  // prompt argument rather than no argument at all.
  //
  // askPromptEnvValue is the injection boundary, and it belongs HERE rather than
  // in the IPC schema: zod's parse result is discarded at the spawn seam, so a
  // `.transform()` there would read as a sanitiser and do nothing. A value that
  // cleans away to nothing leaves the variable unset — the launch line still
  // carries the reference and expands it to no argument, which starts an
  // ordinary session with no opening prompt. Which Claude Code starts is not
  // known here, so the launch writes the value again for it (local-launch.ts).
  if (opts.askPrompt) {
    const askValue = askPromptEnvValue(opts.askPrompt, os.platform() === 'win32')
    if (askValue) env.CCC_ASK_PROMPT = askValue
  }

  if (part.disableAutoMemory) env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'

  // Terminal-only secret argument. The secret goes in the ENV, and the launch
  // line references the variable rather than the value, so the plaintext never
  // reaches the shell's persistent history (PSReadLine writes every submitted
  // line to disk) or the config file. Same-user processes can still read the
  // env — that is the existing local-trust boundary, and it is strictly better
  // than a secret sitting in ConsoleHost_history.txt forever.
  if (opts.shellOnly && opts.signIn !== true && opts.terminalSecret) env.CCC_ARG_SECRET = opts.terminalSecret
  // Command-button secrets, same contract, one variable per command: the
  // button types `${env:CCC_CMD_SECRET_<id>}` and the shell expands it. Only a
  // SHELL spawn gets them -- typed into Claude's TUI the reference is just
  // text. The id was validated in main before it got here, and is checked
  // again on the way into a variable name because this is the last line of
  // defence before the environment. A sign-in tab runs Claude Code, so it
  // gets none either (pty:spawn sends none for one).
  if (opts.shellOnly && opts.signIn !== true && opts.commandSecrets) {
    for (const [id, value] of Object.entries(opts.commandSecrets)) {
      const name = commandSecretEnvName(id)
      if (name && typeof value === 'string' && value) env[name] = value
    }
  }

  // Protective CLAUDE_* env, stamped for EVERY local session kind — including
  // shell-only and elevated shells, which used to be exempt. The vars are inert
  // for the shell itself; they only matter if a `claude` starts inside the
  // session. And a shell-only session is exactly where one DOES start: by
  // hand in any terminal tab, and by the app in a sign-in tab (signIn, where
  // the user then signs in, when it asks or with /login). The old exemption meant that claude kept mouse tracking:
  // xterm's selection service was disabled, so right-click (which assumes "no
  // selection ⇒ paste") pasted the clipboard into the PTY — at a PowerShell
  // prompt that EXECUTES whatever was on the clipboard — and the forwarded
  // right-button report hit CC's login screen as a click.

  // A Claude session stamps them from its own part (claudeProtectiveEnv). A
  // terminal tab starts no harness, so it carries what the registered harnesses
  // say a terminal tab carries (SessionProvider.terminalTabEnv, merged by the
  // caller as `terminalEnv`), Claude Code's among them. It fails closed: a
  // shell the caller handed no answer for (the argument left out) carries
  // Claude Code's own defaults, the same as a session with no setting, so a
  // caller that forgets the argument never starts a tab with the mouse and
  // the alternate screen left to a hand-run `claude`. Only an answer given,
  // an empty one included (every setting opted out), is taken as it is.
  Object.assign(env, opts.shellOnly ? (terminalEnv ?? claudeTerminalTabEnv(null)) : claudeProtectiveEnv(part))

  // POSIX: the same shell the CLI probes use (login-shell.ts), so a box the
  // probe passes is a box the launch can spawn on. This used to hard-code
  // /bin/bash while the probes hard-coded /bin/zsh (final adversarial pass,
  // 2.1.1). A Claude session's launcher differs only when that shell is not
  // of the sh family (below).
  const shell = localSessionShell(source, os.platform())
  // POSIX: spawn a LOGIN shell (-l) so PATH picks up Homebrew/nvm/npm-global
  // entries from ~/.zprofile. A Finder/Dock-launched app inherits launchd's
  // minimal PATH, and a non-login zsh never sources ~/.zprofile, so without
  // this every session hits "command not found: claude" while the onboarding
  // check (which already uses -l, see index.ts cli:check) passes.
  const shellArgs = os.platform() === 'win32' ? [] : ['-l']

  // The install or update tab the app opens to run its own line
  // (opts.fullyQualifiedLookup): on Windows that line's program, and what it
  // starts by a bare name (npm.cmd's node), is found only in the folders PATH
  // names in full, never in the tab's working folder nor in one named relative
  // to it (withFullyQualifiedProgramLookup), as in a Claude session. Any other
  // terminal tab keeps the user's own lookup rules.
  const tabEnv = opts.shellOnly && opts.fullyQualifiedLookup && os.platform() === 'win32' ? withFullyQualifiedProgramLookup(env) : env
  // A sign-in tab (opts.signIn) is shell-only, but
  // the app types Claude Code's launch line into it (buildClaudeSignInLine):
  // it takes the Claude session's launcher below, never the user's own
  // terminal shell (off Windows that line is sh syntax) and never an
  // elevated one.
  const terminalTab = opts.shellOnly === true && opts.signIn !== true

  if (terminalTab && opts.elevated) {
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
    return { cmd: 'sudo', args: [...elevatedKeptVariables(tabEnv), shell, ...shellArgs], env: tabEnv }
  }

  if (terminalTab) {
    return { cmd: shell, args: shellArgs, env: tabEnv }
  }

  // 2.1.3-beta.34: an Ask Conductor launch on Claude Code gets its mod's
  // folder in this session's environment alone (withAskModPluginDir).
  const claudeEnv = withAskModPluginDir(env, opts.sessionId)

  // Claude session: spawn shell only; pty-manager writes the cd+claude command
  // into the shell post-spawn. Off Windows that line is written for the sh
  // family, so the launcher is a sh-family login shell whatever the user's
  // own shell is (shFamilyLoginShell); a terminal tab above keeps theirs.
  // When the user's login shell is outside the sh family, the PATH it builds
  // is where their Claude Code (and an npm install's node) lives: the launcher
  // carries that PATH and starts without -l (no login profile rebuilds it),
  // and the launch line names the Claude Code found in it
  // (resolveClaudeBinary). Without an answer from
  // that shell, or with no Claude Code in its PATH, the launcher is a login
  // shell that builds its own PATH, as for a sh-family user.
  if (os.platform() !== 'win32') {
    const launcher = shFamilyLoginShell(source, os.platform())
    const own = claudeInLoginShellPathForLaunch(source, os.platform())
    if (own?.claude) return { cmd: launcher, args: [], env: { ...claudeEnv, PATH: own.path } }
    return { cmd: launcher, args: shellArgs, env: claudeEnv }
  }
  // Windows: the launch line starts Claude Code in the project folder, and a
  // command shim (npm's claude.cmd) starts further programs by a bare name
  // (`node`). The session finds those only in the folders PATH names in full,
  // never in the project folder or one named relative to it
  // (withFullyQualifiedProgramLookup: the lookup setting in one spelling, so
  // the session's environment reads the same however it was inherited, and
  // only fully qualified PATH folders). A terminal tab above keeps the user's
  // own lookup rules, except the install or update tab. For a native
  // claude.exe, pty-manager starts Claude Code itself instead of this shell
  // (direct-launch.ts), with this environment plus what
  // the user's PowerShell profile changes (login-env.ts withProfileDifference).
  return { cmd: shell, args: shellArgs, env: withFullyQualifiedProgramLookup(claudeEnv) }
}
