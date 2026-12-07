// aicc_planning #544 part 2 (2.1.3-beta.31, plan section 8, S31 to S36; lane
// L16.3): what a Claude Code session's accepted extra CLI arguments show, and
// their words. Pure, so the session dialog (its warning line, S32), the tab
// and its sidebar row (the channel mark and the tooltip lines, S31 and S36)
// and the note for saved arguments left out at a start (S34) read one place,
// and the same rule the launch applies (src/shared/extra-args.ts).
//
// Only what the rule takes is shown: a value it refuses never reaches the
// launch (the pty:spawn schema refuses it; the restore sanitizer drops a saved
// one, src/main/sanitize-restored-spawn-options.ts), so it is shown as left
// out, with the rule's own reason, and nothing it holds is shown as running.

import { CLAUDE_CHANNEL_LONG, CLAUDE_CHANNEL_RE, claudeExtraArgsProblem, type ClaudeExtraArgsContext, type ClaudeLaunchHost } from './extra-args'
import { resolveRemoteOs, type MachineSystem, type SshTargetFields } from './remote-os'

/** One channel the session loads, as typed, and whether it came by the
 *  development option (off the approved list; Claude Code asks before it
 *  loads one). */
export interface ExtraArgsChannel { readonly channel: string; readonly development: boolean }

export interface ExtraArgsMarks {
  /** The channels the session loads, in order. A tab with any shows the
   *  channel mark (S31). */
  readonly channels: readonly ExtraArgsChannel[]
  /** The tooltip lines of the tab and its sidebar row (S31, S36), one per
   *  thing shown: the channels first, then the other accepted options. */
  readonly lines: readonly string[]
  /** The session dialog's warning lines under the field (S32): an accepted
   *  option that lets something other than the user put text into the
   *  session, lets Claude Code act without asking, or does less than its
   *  name says in the app (the settings the app carries, below). */
  readonly warnings: readonly string[]
  /** S34: the saved arguments the rule refuses, so a start leaves them out,
   *  and why; null when there are none or they are taken. */
  readonly leftOut: string | null
}

const NONE: ExtraArgsMarks = { channels: [], lines: [], warnings: [], leftOut: null }

/** The words of S31's tooltip: what a channel is and what it can do. */
export const CHANNEL_TOOLTIP = 'Messages can arrive in this session that nobody typed. A channel that relays permission prompts can answer them.'
/** S32, for a channel: in the tone of the Bypass hint. */
export const CHANNEL_WARNING = 'A channel can put messages into this session that nobody typed, and one that relays permission prompts can answer them. Load only channels you trust.'
/** S32, for the development option: what Claude Code does at the start. */
export const DEVELOPMENT_CHANNEL_WARNING = '--dangerously-load-development-channels also loads channels off the approved list. Claude Code shows its own warning when the session starts and waits for you to choose to go on or to exit; the app types nothing into it.'
/** S32, for --allow-dangerously-skip-permissions, in the Bypass choice's tone
 *  and with what the plan's row names (section 3.8: plan mode before a plan
 *  is approved). */
export const BYPASS_IN_CYCLE_WARNING = 'Shift+Tab can switch this session to Bypass, which skips every permission prompt, including file writes and shell commands. With this option Claude Code can also run most edits and commands in plan mode before a plan is approved. Only use this in a folder you could throw away.'
/** S36, for --restricted: what Claude Code 2.1.332 says the mode does
 *  (its option's own description, read by the lane's census). */
export const RESTRICTED_LINE = 'Restricted: no tools that run commands or code and no web fetch unless --tools names them, file tools kept to the working folders, and Bypass refused.'
/**
 * aicc_planning #544 part 2, review fix round (MAJOR): what --restricted and
 * --setting-sources do NOT do in the app. Claude Code reads the session's
 * --settings file under both, and the app's own one carries the user's
 * settings and the hooks of the user, project and local settings files
 * (hooks/per-session-settings.ts and session-hooks-writer.ts on this
 * computer, the SSH setup and the helper's session file on a host: a
 * --settings `hooks` key replaces the hooks Claude Code would apply, so the
 * app folds them in). So those still apply, and the tab and the dialog say
 * so rather than claim the narrowing. Making the fold-in follow the launch
 * is the change that would let the two options narrow it too (lane report).
 */
export const SETTINGS_CARRIED_WARNING = 'The app copies your user settings, and the hooks of your user, project and local settings files, into the settings file it gives every session, and Claude Code still reads that file under --restricted and --setting-sources: those settings and hooks still apply in this session.'
/** S34's lead: the words come after it, the rule's reason. */
export const LEFT_OUT_LEAD = 'The saved extra CLI arguments were left out at start:'

type SettingSource = 'user' | 'project' | 'local'
const SOURCES: readonly SettingSource[] = ['user', 'project', 'local']
const listed = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

/** S36's line for the settings files Claude Code does not read itself
 *  (`notRead`) whose settings or hooks the app's own file still carries, or
 *  null for none. */
function carriedLine(notRead: ReadonlySet<SettingSource>): string | null {
  const files = SOURCES.filter((s) => notRead.has(s))
  if (!files.length) return null
  const hooks = `the hooks of your ${listed(files)} settings ${files.length > 1 ? 'files' : 'file'}`
  const what = notRead.has('user') ? `Your user settings and ${hooks}` : `${hooks.charAt(0).toUpperCase()}${hooks.slice(1)}`
  return `${what} still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.`
}

/** The tooltip lines a tab and its sidebar row add for a session's extra CLI
 *  arguments (S31, S34, S36): why a start left them out, or what they load. */
export function extraArgsTitleLines(marks: ExtraArgsMarks | null): string[] {
  if (!marks) return []
  return marks.leftOut ? [marks.leftOut] : [...marks.lines]
}

/** The small mark a tab and its sidebar row wear, and its accessible label:
 *  S34's slashed circle for arguments a start left out, S31's inbound arrow
 *  for a session that loads a channel, or none. */
export function extraArgsMark(marks: ExtraArgsMarks | null): { kind: 'left-out' | 'channel'; label: string } | null {
  if (!marks) return null
  if (marks.leftOut) return { kind: 'left-out', label: marks.leftOut }
  if (marks.channels.length) return { kind: 'channel', label: marks.lines.slice(0, 2).join(' ') }
  return null
}

/**
 * aicc_planning #544 part 2, review fix round (MINOR): the kind of machine a
 * Claude Code launch's words are read on, for the rule's path check
 * (ClaudeExtraArgsContext.host), as the launch decides it: an SSH session on
 * a Windows machine (its config says so, or it was added on the Machines
 * page as one: shared/remote-os.ts resolveRemoteOs) reads them on Windows,
 * any other SSH session on a Mac or Linux machine; a session on this computer
 * on this computer's own (`platform`, process.platform's words). `machines`
 * null: the added machines are not read yet, so an SSH session whose config
 * does not say Windows is not known (undefined), and the rule then takes a
 * drive path, as the launch's own check decides.
 */
export function claudeLaunchHostOf(ssh: SshTargetFields | null | undefined, platform: string | null | undefined, machines: readonly MachineSystem[] | null): ClaudeLaunchHost | undefined {
  if (ssh && typeof ssh === 'object') {
    if (resolveRemoteOs(ssh, machines ?? []) === 'windows') return 'windows'
    return machines === null ? undefined : 'posix'
  }
  if (!platform) return undefined
  return platform === 'win32' ? 'windows' : 'posix'
}

/** A Claude Code tab's marks (its tab and its sidebar row, S31, S34, S36),
 *  from its own record: its saved arguments, its permission mode, and the
 *  kind of machine it runs on as far as the record says (claudeLaunchHostOf
 *  without the added machines: an SSH tab whose config does not say Windows
 *  is not known). Null for none. */
export function claudeTabArgMarks(
  s: { readonly extraArgs?: unknown; readonly permissionMode?: unknown; readonly sessionType?: unknown; readonly sshConfig?: SshTargetFields | null },
  platform: string | null | undefined,
): ExtraArgsMarks | null {
  if (typeof s.extraArgs !== 'string' || s.extraArgs === '') return null
  const host = s.sessionType === 'ssh' ? (s.sshConfig ? claudeLaunchHostOf(s.sshConfig, null, null) : undefined) : claudeLaunchHostOf(null, platform, null)
  return claudeExtraArgsMarks(s.extraArgs, { permissionMode: s.permissionMode, host })
}

/**
 * What a Claude Code session's extra CLI arguments show (S31 to S36), read
 * against the launch's rule with what it knows of the launch (`ctx`: its
 * permission mode, and the kind of machine it runs on when known). Arguments
 * the rule refuses show only S34's note; ones it takes show their channels,
 * lines and warnings. Nothing for none.
 */
export function claudeExtraArgsMarks(extraArgs: unknown, ctx: ClaudeExtraArgsContext = {}): ExtraArgsMarks {
  if (typeof extraArgs !== 'string' || extraArgs.trim() === '') return NONE
  const problem = claudeExtraArgsProblem(extraArgs, ctx)
  if (problem) return { ...NONE, leftOut: `${LEFT_OUT_LEAD} ${problem}` }

  const words = extraArgs.split(' ').filter((w) => w !== '')
  const channels: ExtraArgsChannel[] = []
  const other: string[] = []
  let bypassInCycle = false
  /** The settings files Claude Code is told not to read itself. */
  const notRead = new Set<SettingSource>()
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const eq = word.indexOf('=')
    const option = eq < 0 ? word : word.slice(0, eq)
    const value = eq < 0 ? '' : word.slice(eq + 1)
    const name = option.startsWith('--') ? option.slice(2) : ''
    // The rule took these spelled exactly, so the exact spelling is matched.
    if (CLAUDE_CHANNEL_LONG.has(name)) {
      const development = name !== 'channels'
      if (eq >= 0) channels.push({ channel: value, development })
      else for (; i + 1 < words.length && CLAUDE_CHANNEL_RE.test(words[i + 1]); i++) channels.push({ channel: words[i + 1], development })
      continue
    }
    switch (option) {
      case '--agent': other.push(`Runs as the agent ${value}, whose definition can set its own tools, model and permission mode.`); break
      case '--restricted':
        other.push(RESTRICTED_LINE)
        for (const s of SOURCES) notRead.add(s)
        break
      case '--setting-sources': {
        const read = value.split(',')
        other.push(`Reads settings only from: ${read.join(', ')}.`)
        for (const s of SOURCES) if (!read.includes(s)) notRead.add(s)
        break
      }
      case '--strict-mcp-config': other.push('Strict MCP: only the app\'s MCP servers and any extra MCP config file load; the project\'s and your own do not.'); break
      case '--plugin-dir': other.push(`Plugin folder: ${value}`); break
      case '--plugin-dir-no-mcp': other.push(`Plugin folder, without its MCP servers: ${value}`); break
      case '--mcp-config': other.push(`Extra MCP config file: ${value}`); break
      case '--allow-dangerously-skip-permissions': bypassInCycle = true; other.push('Bypass is in the Shift+Tab cycle.'); break
      default: break
    }
  }
  const carried = carriedLine(notRead)
  if (carried) other.push(carried)

  const lines: string[] = []
  if (channels.length) {
    lines.push(`Channels: ${channels.map((c) => (c.development ? `${c.channel} (development)` : c.channel)).join(', ')}`)
    lines.push(CHANNEL_TOOLTIP)
  }
  lines.push(...other)
  const warnings: string[] = []
  if (channels.length) warnings.push(CHANNEL_WARNING)
  if (channels.some((c) => c.development)) warnings.push(DEVELOPMENT_CHANNEL_WARNING)
  if (bypassInCycle) warnings.push(BYPASS_IN_CYCLE_WARNING)
  if (carried) warnings.push(SETTINGS_CARRIED_WARNING)
  return { channels, lines, warnings, leftOut: null }
}
