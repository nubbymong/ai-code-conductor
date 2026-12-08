// planning #556 (2.1.3-beta.32, lane L3, plan decisions D23 to D28): a local
// Claude Code tab on Windows starts Claude Code directly, with no PowerShell
// under the tab.
//
// Until now the tab's PTY started Windows PowerShell 5.1 and typed the launch
// line into it (spawn-claude-command.ts buildClaudeLaunchCommand); PowerShell
// stayed as Claude Code's parent for the tab's whole life, about 80 MB a tab.
// Now, for a native claude.exe named by its full path (and for the resume
// list, which starts node.exe by the full path the app found), the PTY starts
// that program itself, in the session folder, with ONE exact command line
// built here, and the environment PowerShell would have given it: the app's
// own, plus what the user's PowerShell profile changes (login-env.ts), the
// app's own names winning.
//
// It keeps PowerShell (the same line as before, byte for byte):
//  - for an npm install (claude.cmd, claude.bat, anything not an .exe: D24),
//    which Windows would run through cmd.exe anyway;
//  - when the user turned on Settings > General > Terminal > Start in
//    PowerShell (D28);
//  - when the profile's difference is not in hand (not read yet, or it could
//    not be read in 10 seconds: D27). That PowerShell runs the profile itself.
// Off Windows nothing changes (D29). claudeStartWay says which way, and why.
//
// The command line. Windows hands a program ONE string; claude.exe (and
// node.exe) split it by the C runtime's rule, which for every line written
// here is also CommandLineToArgvW's: an argument with no space, tab, newline,
// vertical tab or `"` as it is; any other in double quotes, a `"` inside
// written `\"` with the backslashes before it doubled, and the backslashes
// before the closing quote doubled (windowsArgument). No `""` is ever
// written inside quotes, which is where the two rules part. No shell reads
// the line, so `$`, `%`, `'`, `&`, `[`, `]` and the rest are text: a session
// folder or a Claude Code path with a space, an accent, an apostrophe or
// brackets needs nothing more. The program is named by its full path only,
// never through cmd.exe. node-pty (and the session helper, manager.ts
// nodePtyCommandLine) put the program's own path in front, quoted the same
// way; the whole must fit Windows' 32766 characters.
import { CLAUDE_BIN_ENV, CLAUDE_RESUME_LIST_SKIPPED_NO_NODE, FULLY_QUALIFIED_FOLDER_PATTERN, AGENTS_LAUNCHER_ROOM, agentsTooLongRefusal, pickerNodeFor, powerShellWords } from './spawn-claude-command'
import { UUID_RE } from './logging/transcript-discovery'
import { startsAsExe } from './terminal-launch-line'
import { logInfo } from './debug-logger'
import type { ProfileForLaunch, ProfileReading } from './login-env'

/** The longest command line Windows hands a program started directly. */
export const DIRECT_COMMAND_LINE_LIMIT = 32_766

/** Why a start goes through PowerShell, as the log says it (never a value). */
export const START_IN_POWERSHELL_ON = 'Start in PowerShell is on'
export const CLAUDE_NOT_NATIVE = 'Claude Code is not a native claude.exe (an npm install starts through PowerShell)'
export const CLAUDE_NOT_FULL_PATH = 'Claude Code is not named by its full path'

/** How every refusal of a direct start begins. */
const DIRECT_REFUSAL = 'Cannot start Claude Code'

/** Which way a local Claude Code start goes: directly (with the profile's
 *  reading, null when there is no profile file), or through PowerShell, and
 *  why. Never direct off Windows (no reason given there: nothing changed). */
export type ClaudeStartWay = { direct: true; reading: ProfileReading | null } | { direct: false; why: string | null }

/**
 * The way a local Claude Code start goes (D24, D27, D28). Direct only on
 * Windows, with the switch off, for a native `.exe` named by its full path,
 * and with the profile's difference in hand; `profile` is asked last, only
 * when the rest allow it (asking it may start a new reading for the next
 * start, login-env.ts profileForLaunch).
 */
export function claudeStartWay(o: { platform: NodeJS.Platform | string; claudeBin: string; startInPowerShell: boolean; profile: () => ProfileForLaunch }): ClaudeStartWay {
  if (o.platform !== 'win32') return { direct: false, why: null }
  if (o.startInPowerShell) return { direct: false, why: START_IN_POWERSHELL_ON }
  if (typeof o.claudeBin !== 'string' || !startsAsExe(o.claudeBin)) return { direct: false, why: CLAUDE_NOT_NATIVE }
  if (!new RegExp(FULLY_QUALIFIED_FOLDER_PATTERN).test(o.claudeBin)) return { direct: false, why: CLAUDE_NOT_FULL_PATH }
  const p = o.profile()
  return p.ok ? { direct: true, reading: p.reading } : { direct: false, why: p.why }
}

/**
 * One argument as the C runtime and CommandLineToArgvW both read it back to
 * exactly `arg`: as it is when it is not empty and holds no space, tab,
 * newline, vertical tab or `"`; otherwise in double quotes, each `"` written
 * `\"` with the backslashes before it doubled, and the backslashes before the
 * closing quote doubled. THROWS for a NUL, which no command line can carry.
 */
export function windowsArgument(arg: string): string {
  if (arg.includes('\0')) throw new Error(`${DIRECT_REFUSAL}: an argument holds a NUL character.`)
  if (arg !== '' && !/[ \t\n\v"]/.test(arg)) return arg
  let out = '"'
  let backslashes = 0
  for (const c of arg) {
    if (c === '\\') { backslashes++; continue }
    if (c === '"') out += `${'\\'.repeat(backslashes * 2 + 1)}"`
    else out += `${'\\'.repeat(backslashes)}${c}`
    backslashes = 0
  }
  return `${out}${'\\'.repeat(backslashes * 2)}"`
}

/** The program's path as node-pty (and the session helper) put it in front of
 *  the line: in double quotes when it holds a space or a tab. A full path
 *  never holds a `"`. */
function programOnLine(file: string): string {
  return /[ \t]/.test(file) ? `"${file}"` : file
}

/** Bare text PowerShell would hand on as written: the app's own options
 *  (`--effort high`, `--permission-mode plan`) are only ever these. */
const PLAIN_BARE_RE = /^[A-Za-z0-9_.:=\\/+-]*$/

/**
 * The app's own options (pty-manager's `extraFlags`, written for PowerShell:
 * bare words and single-quoted values) as the arguments PowerShell would have
 * handed Claude Code: each word's text, a doubled quote inside quotes being
 * one. An empty word is dropped, as Windows PowerShell 5.1 drops it. THROWS
 * for bare text PowerShell would read as more than text: such an option is
 * never written by the app, and is refused rather than guessed at.
 */
export function optionArguments(extraFlags: string): string[] {
  const out: string[] = []
  for (const w of powerShellWords(extraFlags)) {
    if (!PLAIN_BARE_RE.test(w.bare)) throw new Error(`${DIRECT_REFUSAL}: one of its options holds a character the launch does not pass on as written.`)
    if (w.text !== '') out.push(w.text)
  }
  return out
}

/** What a direct start is built from: what buildClaudeLaunchCommand takes,
 *  with the agent templates as the object and the opening question as its
 *  value (the session's CCC_ASK_PROMPT) rather than by reference. */
export interface ClaudeDirectLaunchOptions {
  /** The native claude.exe, by its full path (claudeStartWay said direct). */
  claudeBin: string
  /** The app's own options, as pty-manager writes them for PowerShell. */
  extraFlags: string
  /** The user's extra arguments, space-separated (IPC-checked), or none. */
  userArgs?: string
  /** The templates, as the one object keyed by name --agents takes, or null. */
  agents: Record<string, unknown> | null
  useResumePicker: boolean
  pickerScript: string | null
  /** An exact resume (checked again here). */
  resumeUuid?: string
  /** Ask Conductor's opening question as the session's environment holds it
   *  (askPromptEnvValue), or undefined for none. Never on a resume. */
  askQuestion?: string
  /** Named in the one log line a skipped resume list writes. */
  sessionId?: string
}

/** A direct start: the program, its arguments, the exact command line after
 *  the program (node-pty's string form), and the variables to add to the
 *  start's environment (the resume list's Claude Code). */
export interface ClaudeDirectLaunch {
  file: string
  args: string[]
  line: string
  /** What to hand node-pty (and the session helper) after the program: the
   *  line, or no arguments at all when it is empty. node-pty writes an empty
   *  line's program as it is, unquoted, which Windows would read up to its
   *  first space; with no arguments it quotes the program. */
  ptyArgs: string | string[]
  env: Record<string, string>
  /** What the start runs, for the one log line (never a path). */
  runs: 'claude' | 'resume list'
}

/**
 * The direct start of Claude Code for these options, the same routes the
 * PowerShell line has, in its order of arguments:
 *  - an exact resume: claude.exe `--resume <uuid>`, the templates, the app's
 *    options, the user's words;
 *  - the resume list, when node.exe was found to run it: node.exe, the
 *    list's script, the templates, the app's options, the user's words, with
 *    CCC_CLAUDE_BIN naming the Claude Code it starts; when it was not, the log
 *    says why (as the PowerShell line's does) and Claude Code starts itself;
 *  - otherwise claude.exe, the templates, the app's options, the user's words,
 *    then `--` and Ask Conductor's question when there is one.
 * The templates go as `--agents` and their JSON in one argument. THROWS, with
 * the reason, for a resume id that is not a uuid, an option it cannot pass
 * on as written, a NUL, and a command line longer than Windows allows (with
 * room for the list's own start of Claude Code on that route).
 */
export function buildClaudeDirectLaunch(o: ClaudeDirectLaunchOptions): ClaudeDirectLaunch {
  const agentArgs = o.agents ? ['--agents', JSON.stringify(o.agents)] : []
  const rest = [...agentArgs, ...optionArguments(o.extraFlags), ...(o.userArgs ?? '').split(' ').filter((w) => w !== '')]
  let file = o.claudeBin
  let args: string[]
  let env: Record<string, string> = {}
  let runs: ClaudeDirectLaunch['runs'] = 'claude'
  let room = 0
  if (o.resumeUuid !== undefined && o.resumeUuid !== '') {
    if (!UUID_RE.test(o.resumeUuid)) throw new Error('buildClaudeDirectLaunch: resumeUuid is not a uuid')
    args = ['--resume', o.resumeUuid, ...rest]
  } else {
    const picker = o.useResumePicker && o.pickerScript ? pickerNodeFor({ useResumePicker: true, pickerScript: o.pickerScript, platform: 'win32' }) : { node: null, skipped: null }
    if (picker.node !== null && o.pickerScript) {
      file = picker.node
      args = [o.pickerScript, ...rest]
      env = { [CLAUDE_BIN_ENV]: o.claudeBin }
      runs = 'resume list'
      room = AGENTS_LAUNCHER_ROOM
    } else {
      if (o.useResumePicker && o.pickerScript) {
        const id = typeof o.sessionId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(o.sessionId) ? ` ${o.sessionId}:` : ''
        logInfo(`[spawn-claude]${id} ${picker.skipped ?? CLAUDE_RESUME_LIST_SKIPPED_NO_NODE}`)
      }
      args = [...rest]
      if (!o.useResumePicker && o.askQuestion !== undefined && o.askQuestion !== '') args.push('--', o.askQuestion)
    }
  }
  const line = args.map(windowsArgument).join(' ')
  const length = (line === '' ? programOnLine(file).length : programOnLine(file).length + 1 + line.length) + room
  if (length > DIRECT_COMMAND_LINE_LIMIT) {
    if (o.agents) throw new Error(agentsTooLongRefusal(length, DIRECT_COMMAND_LINE_LIMIT, file))
    throw new Error(`${DIRECT_REFUSAL}: its command line would be about ${length} characters long, and Windows allows ${DIRECT_COMMAND_LINE_LIMIT} there.`)
  }
  return { file, args, line, ptyArgs: line === '' ? [] : line, env, runs }
}
