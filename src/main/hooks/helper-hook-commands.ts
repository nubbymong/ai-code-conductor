/**
 * The session helper's hook and status line commands, and the merge of hook
 * maps (moved out of session-hooks-writer.ts unchanged in 2.1.3-beta.18, plan
 * section 3.2, which re-exports them): pure, and with no import that reaches
 * Electron or a file of this computer, so the Claude package's remote launch
 * (providers/claude/remote-launch.ts), which core asks under plain Node too
 * (tests/live/remote-helper-device.live.ts), can build a remote session's
 * settings with them.
 */
import { HOOK_HTTP_KINDS, HOOK_HTTP_PATH, HOOK_HTTP_TOKEN_HEADER, SID_RE } from '../session-helper/protocol'
import { compareVersions } from '../../shared/version-order'

/**
 * How Claude Code starts a command hook (2.1.3-beta.8, plan section A4): on
 * Windows through Git for Windows' bash, `bin\bash.exe -c "<command>"` (ADR-030
 * probe P16, step 0, seen with Claude Code 2.1.296), and elsewhere through
 * `/bin/sh -c "<command>"`. Both read the command as a POSIX shell does. On
 * Windows without Git for Windows, Claude Code uses PowerShell instead (its
 * hooks reference; fact F10), so a `git-bash` command is written in a form
 * PowerShell reads alike where there is one (bothShellsWord).
 */
export type HookLauncher = 'git-bash' | 'sh'

/** A Windows helper path as a machine's record gives it: from a drive's root. */
const HOST_DRIVE_PATH_RE = /^[A-Za-z]:\\/

/**
 * 2.1.3-beta.30 (plan step L6.3; L5's hand-off 2): the launcher a CLI on
 * another machine runs the session's hook and status commands with, by the
 * helper's path that machine's record gives (core's remoteHelperCommands): a
 * Windows drive path takes the `git-bash` form, which PowerShell reads alike
 * where one exists (bothShellsWord), so a Windows machine's helper path is
 * taken, not refused; any other path takes /bin/sh's, as before. Claude
 * Code's remote launch and Codex's ask this one rule (lane L7 part 2b's third
 * fix round, fact F11: Codex's asked for /bin/sh's on every machine).
 */
export function hostHookLauncher(helperPath: string): HookLauncher {
  return HOST_DRIVE_PATH_RE.test(helperPath) ? 'git-bash' : 'sh'
}

/** The session helper's hook mode for one held session. */
export interface HelperHookTarget {
  /** The per-user helper copy's absolute path. */
  helperPath: string
  /** The helper's store folder. */
  store: string
  /** The holder's session id. */
  sid: string
  launcher: HookLauncher
  /** 2.1.3-beta.43 (ADR-061): the address of its holder's tool events port,
   *  for a session on this computer whose two tool events go by http; absent,
   *  every kind is a command. */
  post?: HelperToolPost
}

/** The address of a holder's tool events port, as hook.listen answered it. */
export interface HelperToolPost {
  port: number
  token: string
}

/** A control character anywhere. */
const HOOK_CONTROL_RE = /[\x00-\x1f\x7f-\x9f]/
/** A Windows path from a drive's root (no network path, no relative path). */
const DRIVE_PATH_RE = /^[A-Za-z]:[\\/]/

/** One word for a POSIX shell: single-quoted, so nothing in it has a meaning
 *  ($, `, %, &, ^, spaces and letters outside ASCII included), and a single
 *  quote in it closed, given escaped, and opened again. */
function shellWord(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/** A character Git Bash and PowerShell each read as itself outside quotes. */
const BARE_CHAR_RE = /^[A-Za-z0-9._/:-]$/
/** A character PowerShell reads as a single quote mark: `'` and U+2018 to
 *  U+201B. Neither shell gives one a meaning inside double quotes. */
const SINGLE_QUOTE_MARK_RE = /^['\u2018-\u201b]$/
/** What the two shells cannot be given alike: a bracket (PowerShell reads a
 *  program's path with one as a wildcard pattern). A Windows user name
 *  cannot hold one, so a profile folder made for one does not either. */
const ONE_SHELL_ONLY_RE = /[[\]]/

/**
 * Lane L7 part 2b's second fix round (fact F10, run 47622189604): Claude Code
 * on Windows runs a hook or status line command in Git Bash, or in PowerShell
 * when Git for Windows is not there, and PowerShell reads a command that
 * starts with a quoted word as an expression ("hook failed", a ParserError).
 * One word both read alike: a drive path, already with forward slashes, its
 * runs of characters outside BARE_CHAR_RE single-quoted where they are. It
 * starts with the drive letter, so it never starts with a quote; neither
 * shell gives a quoted character a meaning, and each joins the parts into
 * one word. Null when the path holds what ONE_SHELL_ONLY_RE names: then the
 * Git Bash word (shellWord), as before.
 *
 * Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows account
 * name works end to end; Sean O'Brien's profile folder holds an apostrophe):
 * a quote mark PowerShell reads as a single quote (SINGLE_QUOTE_MARK_RE) is
 * given by `mark`: by default in double quotes (`"'"`), which Git Bash and
 * PowerShell each read as that one character, inside the word. What was
 * run: real Claude Code 2.1.332 on windows-x64, as an account whose profile
 * folder holds an apostrophe, took a turn with its hook and status line
 * commands in this form, through Git Bash with Git for Windows there and
 * through PowerShell with it hidden (the restart check's F10 runs, lane L7
 * part 2f's fix round, run 47684267626: SessionStart, UserPromptSubmit and
 * Stop at the app, no hook shown failed); the real-shell rows
 * (windows-scripts-real-ps.test.ts) run it in Git Bash, started with the
 * command as one argument Node quotes, and in each PowerShell.
 */
function bothShellsWord(p: string, mark: (q: string) => string = (q) => `"${q}"`): string | null {
  if (ONE_SHELL_ONLY_RE.test(p)) return null
  let word = ''
  let quoted = ''
  for (const ch of p) {
    if (SINGLE_QUOTE_MARK_RE.test(ch) || BARE_CHAR_RE.test(ch)) {
      if (quoted) { word += `'${quoted}'`; quoted = '' }
      word += SINGLE_QUOTE_MARK_RE.test(ch) ? mark(ch) : ch
      continue
    }
    quoted += ch
  }
  return quoted ? `${word}'${quoted}'` : word
}

/** The launcher paths as the command's words: for Git Bash, each in the form
 *  PowerShell reads alike when every one has it; else each as shellWord. */
function commandWords(paths: readonly string[], launcher: HookLauncher): string[] {
  const both = launcher === 'git-bash' ? paths.map((p) => bothShellsWord(p)) : []
  return both.length > 0 && both.every((w): w is string => w !== null) ? both : paths.map(shellWord)
}

/**
 * A path as the launcher takes it, or null when it cannot take it safely.
 * Git Bash: a drive path, its backslashes made forward slashes (bash reads a
 * backslash as an escape, and MSYS leaves a `C:/` argument as it is), and no
 * double quote (a Windows path cannot hold one). /bin/sh: an absolute path.
 * Neither takes a control character.
 */
function launcherPath(p: string, launcher: HookLauncher): string | null {
  if (typeof p !== 'string' || p.length === 0 || HOOK_CONTROL_RE.test(p)) return null
  if (launcher === 'git-bash') {
    if (!DRIVE_PATH_RE.test(p) || p.includes('"')) return null
    return p.replace(/\\/g, '/')
  }
  return p.startsWith('/') ? p : null
}

/**
 * The command a Claude Code session held by the session helper runs for a
 * hook event: the helper's hook mode, quoted for the launcher. Null when a
 * path cannot be given to that launcher safely, or the session id breaks its
 * pattern: then the session keeps its hooks on the hooks gateway.
 */
export function helperHookCommand(target: HelperHookTarget): string | null {
  return helperModeCommand(target, 'hook')
}

/**
 * The status line command of a Claude Code session whose status line goes
 * through the session helper (2.1.3-beta.18 section 3.2, a tab through the
 * helper on another machine): the helper's status mode, quoted for the
 * launcher as the hook mode is. Null when it cannot be given safely.
 */
export function helperStatusCommand(target: HelperHookTarget): string | null {
  return helperModeCommand(target, 'status')
}

function helperModeCommand(target: HelperHookTarget, mode: 'hook' | 'status'): string | null {
  const exe = launcherPath(target.helperPath, target.launcher)
  const store = launcherPath(target.store, target.launcher)
  // The session id: the helper's own pattern (protocol section 15).
  if (exe === null || store === null || !SID_RE.test(target.sid)) return null
  const [exeWord, storeWord] = commandWords([exe, store], target.launcher)
  return `${exeWord} ${mode} --store ${storeWord} --session ${target.sid}`
}

/**
 * 2.1.3-beta.25 phase 2: the hook mode by the helper's
 * path alone, its store and session read from the CLI's environment instead
 * (HOOK_MODE_ENV's store and session; helper/src/hook.rs parse_args_or_env),
 * so the command is the same for every session of that helper copy. A CLI
 * that asks the user to trust a hook command once and keeps that trust while
 * the command is unchanged (Codex, providers/codex/hooks.ts) then asks once,
 * not at every tab. Null when the path cannot be given to the launcher
 * safely.
 */
export function helperHookCommandFromEnv(helperPath: string, launcher: HookLauncher): string | null {
  const exe = launcherPath(helperPath, launcher)
  return exe === null ? null : `${commandWords([exe], launcher)[0]} hook`
}

/**
 * Lane L7 part 2f (the owner's rule of 6 Dec 2026): the hook mode by a
 * Windows helper's drive path alone, for PowerShell, where Codex runs a hook
 * command on Windows (providers/codex/hooks.ts): helperHookCommandFromEnv's
 * `git-bash` form, but a quote mark PowerShell reads as a single quote given
 * with PowerShell's escape (`` `' ``), not in double quotes, so the command
 * holds no double quote and Codex's carriers take it as they are (the `-c`
 * value on cmd.exe's line for its npm shim, which refuses `"` and `%`, and a
 * TOML literal string). For a path with no quote mark it is that `git-bash`
 * form, character for character. Git Bash does not read a path's escaped
 * quote mark alike; Codex does not run its hooks there. Null for a path that
 * is not a drive path, or holds a control character, a double quote or a
 * bracket.
 */
export function helperHookCommandForPowerShell(helperPath: string): string | null {
  const exe = launcherPath(helperPath, 'git-bash')
  const word = exe === null ? null : bothShellsWord(exe, (q) => `\`${q}`)
  return word === null ? null : `${word} hook`
}

/** How long Claude Code may give the hook mode, in seconds. The hook mode
 *  itself ends within 2 s; this bounds a launcher that hangs. */
export const HELPER_HOOK_TIMEOUT_SECS = 10

/**
 * 2.1.3-beta.40 (OPT40 PR 8): the oldest Claude Code a hook entry is written to
 * as a program (`command`) and a list of arguments (`args`), which Claude Code
 * starts with no shell. On Windows that takes a hook's start from four
 * processes (Git's launcher, Git's bash, the helper and its console host) to
 * two (the helper and its console host); on macOS and Linux from two to one. A
 * Claude Code before it does not know `args`: it would start the helper with no
 * mode, which ends with 1, so the session's events would be lost (a helper from
 * before 2.1.3-beta.40 ends with 2, which REFUSES every tool call), and the
 * program form is written only for a version known to be at least this one.
 *
 * The larger of two floors: 2.1.139, the first Claude Code that starts a hook
 * from `command` and `args` (its documentation), and 2.1.278, the oldest Claude
 * Code the app has proved (CLAUDE_MIN_MANAGED_CLI_VERSION,
 * providers/claude/managed-launch.ts, the oldest the real CLI is run against in
 * CI), so a version between them, which the app has not proved, gets the shell
 * form that every Claude Code starts. It is written out here because this file
 * may import nothing of the Claude package (WP1 R2 and R4 refuse that import:
 * Codex's hook path reaches this file); tests/unit/hooks/session-hooks-helper-block.test.ts
 * pins it to the larger of the two.
 */
export const HOOK_ARGS_MIN_CLAUDE = '2.1.278'

/** #861: the oldest Claude Code that has a hook event, for those newer than the
 *  app's minimum (CLAUDE_MIN_MANAGED_CLI_VERSION). An older one opens every
 *  interactive session with a warning that it ignored an unknown event, so such
 *  an event is asked only where the version is known to have it. */
export const HOOK_EVENT_MIN_CLAUDE: Readonly<Record<string, string>> = Object.freeze({ Interrupt: '2.1.335' })

/** `kinds` without those `claudeVersion` (null or absent: not known) is too old for. */
export function claudeHookKinds(kinds: readonly string[], claudeVersion?: string | null): string[] {
  return kinds.filter((kind) => {
    const min = Object.prototype.hasOwnProperty.call(HOOK_EVENT_MIN_CLAUDE, kind) ? HOOK_EVENT_MIN_CLAUDE[kind] : undefined
    return min === undefined || (typeof claudeVersion === 'string' && compareVersions(claudeVersion, min) >= 0)
  })
}

/** Whether `version` reads as a version at all: `compareVersions` takes a text
 *  that does not for older than every version, so a version is known when it
 *  compares at or above 0.0.0. */
export function isClaudeVersion(version: unknown): version is string {
  return typeof version === 'string' && compareVersions(version, '0.0.0') >= 0
}

/** Whether `version` is a Claude Code version at or above HOOK_ARGS_MIN_CLAUDE.
 *  Anything that is not a version (null, nothing, a text that does not parse, a
 *  prerelease of the floor itself) is not: the shell form is the safe answer
 *  where the version is not known. */
export function claudeStartsHookWithArgs(version: unknown): boolean {
  return typeof version === 'string' && compareVersions(version, HOOK_ARGS_MIN_CLAUDE) >= 0
}

/**
 * The hook entry (the object inside a `hooks` array's `hooks`) that runs the
 * helper's hook mode for a session held by it, for every kind of event that is
 * not posted to the holder (helperToolPostEntry): the program and its arguments
 * for a Claude Code that starts a hook with no shell (claudeStartsHookWithArgs:
 * the path, the store and the session id go in as they are, nothing is quoted:
 * no shell reads them), the command string for
 * the launcher (helperHookCommand) otherwise. `claudeVersion` is the version
 * the tab will run: null or absent when it is not known. Null when a path
 * cannot be given to the launcher safely or the session id breaks the helper's
 * pattern, in both forms: the session then keeps its hooks on the gateway.
 */
export function helperHookEntry(target: HelperHookTarget, claudeVersion?: string | null): Record<string, unknown> | null {
  if (claudeStartsHookWithArgs(claudeVersion)) {
    // The same checks the command string makes (launcherPath), on the path as given.
    if (launcherPath(target.helperPath, target.launcher) === null || launcherPath(target.store, target.launcher) === null || !SID_RE.test(target.sid)) return null
    return { type: 'command', command: target.helperPath, args: ['hook', '--store', target.store, '--session', target.sid], timeout: HELPER_HOOK_TIMEOUT_SECS }
  }
  const command = helperHookCommand(target)
  return command === null ? null : { type: 'command', command, timeout: HELPER_HOOK_TIMEOUT_SECS }
}

/** How long Claude Code may wait for the holder's answer to a tool event, in
 *  seconds. The holder answers within 2 s of taking the connection (an event
 *  that found no room is answered as its 2 s end, so a limit of 2 would give
 *  up first); this leaves room, far under the CLI's own 600. */
export const HELPER_HOOK_POST_TIMEOUT_SECS = 5

/** 2.1.3-beta.43 (ADR-061): the entry that posts a tool event to the session's
 *  holder on this computer, at the address its hook.listen answered: by number,
 *  never by a name, so it is never looked up, and on a path no build takes for
 *  the hooks gateway's. */
export function helperToolPostEntry(post: HelperToolPost): Record<string, unknown> {
  return { type: 'http', url: `http://127.0.0.1:${post.port}${HOOK_HTTP_PATH}`, headers: { [HOOK_HTTP_TOKEN_HEADER]: post.token }, timeout: HELPER_HOOK_POST_TIMEOUT_SECS }
}

/** The `hooks` block for `kinds` (session-hooks-writer.ts
 *  buildHelperHooksBlock gives it MVP_EVENTS): each runs the helper's hook mode
 *  (helperHookEntry), except that, where the target carries `post`, the two tool
 *  events are posted to the holder (helperToolPostEntry); null when an entry
 *  cannot be given safely.
 *
 *  An agent's start runs in the background (`async`, a field of command hooks
 *  alone): the agent does not wait for it, and Claude Code hardly ever draws a
 *  row for it. Its event can then be heard after the agent's own end
 *  (session-signals/hooks.ts AgentStarts). No other kind: a prompt's and a turn's end
 *  must be heard in order. Claude Code holds a hook in the background to no
 *  timeout; the hook mode ends itself. */
export function helperHooksBlockFor(target: HelperHookTarget, kinds: readonly string[], claudeVersion?: string | null): Record<string, unknown[]> | null {
  const hooks: Record<string, unknown[]> = {}
  for (const kind of kinds) {
    const entry = target.post && HOOK_HTTP_KINDS.includes(kind) ? helperToolPostEntry(target.post) : helperHookEntry(target, claudeVersion)
    if (entry === null) return null
    hooks[kind] = [{ matcher: '', hooks: [kind === 'SubagentStart' && entry.type === 'command' ? { ...entry, async: true } : entry] }]
  }
  return hooks
}

/** Concatenate per-event hook arrays across maps (source order preserved),
 *  then drop byte-identical duplicate entries within each event — a guard so
 *  a hook can never double-fire if Claude's own resolution ever also merges.
 *  The Claude package's session file for a tab through the session helper on
 *  another machine merges the host's hooks with it too (providers/claude/
 *  remote-launch.ts). */
export function concatHookMaps(...maps: Record<string, unknown[]>[]): Record<string, unknown[]> {
  const merged: Record<string, unknown[]> = {}
  for (const m of maps) {
    for (const [event, arr] of Object.entries(m)) {
      if (Array.isArray(arr)) merged[event] = (merged[event] || []).concat(arr)
    }
  }
  const out: Record<string, unknown[]> = {}
  for (const [event, arr] of Object.entries(merged)) {
    const seen = new Set<string>()
    const kept: unknown[] = []
    for (const entry of arr) {
      let key: string
      try { key = JSON.stringify(entry) } catch { key = String(entry) }
      if (seen.has(key)) continue
      seen.add(key)
      kept.push(entry)
    }
    out[event] = kept
  }
  return out
}
