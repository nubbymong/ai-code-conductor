// Extra CLI arguments: the one field both assistants' configs have (claudeOptions
// and codexOptions `extraArgs`), and the rule each assistant's launch holds it
// to. Pure, so the session dialog (which says why a value is refused and holds
// Save back), the pty:spawn schema, the restore sanitizer and the Codex launch
// builder all read the same rule (src/main/sanitize-restored-spawn-options.ts
// re-exports it for main).

export const EXTRA_ARGS_MAX = 512
export const EXTRA_ARGS_CHARSET_RE = /^[A-Za-z0-9 _\-=.\/\\:@,+]*$/

/** The guard both rules start with: text, at most EXTRA_ARGS_MAX characters,
 *  the charset (no shell or cmd.exe metacharacter), and no trailing
 *  backslash. The reason it is refused, or null. */
export function extraArgsBaseProblem(v: unknown): string | null {
  if (typeof v !== 'string') return 'they are not text'
  if (v.length > EXTRA_ARGS_MAX) return `they are longer than ${EXTRA_ARGS_MAX} characters`
  if (!EXTRA_ARGS_CHARSET_RE.test(v)) return 'they hold a character other than letters, digits, spaces and _ - = . / \\ : @ , +'
  if (v.endsWith('\\')) return 'they end in a backslash'
  return null
}

// -- A Claude Code session's extra CLI arguments ------------------------------
// They are placed on the launch line a shell reads: PowerShell on Windows
// (each word single-quoted, so PowerShell reads nothing in it,
// spawn-claude-command.ts claudeUserArgsOnLine), a POSIX shell elsewhere and
// on an SSH host, cmd.exe on a Windows SSH host. A POSIX shell drops unquoted
// backslashes, so each word is matched with its backslashes removed and in
// lower case: no other spelling of a refused option or word passes.
//
// aicc_planning #544 part 2 (2.1.3-beta.31, plan D26 to D28, lane L16): one
// row per option of Claude Code's, each with its own decision and its own
// reason, in place of the families the 2.1.1 hardening refused them by.
// Checked against Claude Code 2.1.332, the build the app pins: every option of
// its main command, shown in its help or not, and every argument it reads
// before its option parser runs (the census, tests/unit/shared/extra-args.test.ts
// CLAUDE_2_1_332_OPTIONS, walks the whole list against this table).

/** What the table does with an option.
 *  allow: taken, with its value checked (CLAUDE_ALLOWED).
 *  app-control: the app sets the same thing from a control of its own, which
 *    the reason names as the screen does.
 *  not-a-session: the session would not be a conversation in this tab.
 *  one-start: a thing to do once, which a saved config would do at every
 *    start, Restart included.
 *  internal: one Claude Code passes to a copy of itself, a helper or a
 *    program that hosts it; nobody types it.
 *  kept: refused, for a reason of its own. */
export type ClaudeArgDecision = 'allow' | 'app-control' | 'not-a-session' | 'one-start' | 'internal' | 'kept'

/** One row of the table: long option names (no leading hyphens), the one-letter
 *  form if it has one, the decision, and, for every row but an allowed one,
 *  the reason a refusal gives after the word: what the option does and, where
 *  the app has its own control for the same thing, which one. */
export interface ClaudeArgRow {
  readonly names: readonly string[]
  readonly short?: string
  readonly decision: ClaudeArgDecision
  readonly why: string
}

const RESUME_LIST = 'the app does that with the resume list a session opens with, and with Restart'
const IN_A_TERMINAL_TAB = 'in a Terminal only tab'
/** Where a row's option does run, as its reason's pointer (plan section 3.8:
 *  a "Not a session" reason says so "and names a Terminal only tab"). */
const runIt = (command: string): string => `run ${command} ${IN_A_TERMINAL_TAB}`

/** Every option the table decides, but the channel options (claudeChannelOption). */
export const CLAUDE_ARG_TABLE: readonly ClaudeArgRow[] = [
  // -- the app sets it from a control of its own -----------------------------
  { names: ['model'], decision: 'app-control', why: 'sets the model; the app sets it from Starting model' },
  { names: ['effort'], decision: 'app-control', why: 'sets the effort; the app sets it from Starting effort' },
  { names: ['permission-mode'], decision: 'app-control', why: 'sets the permission mode; the app sets it from Permission mode' },
  { names: ['dangerously-skip-permissions'], decision: 'app-control', why: 'lets Claude Code do anything without asking; the app does that from Permission mode, as Bypass' },
  { names: ['enable-auto-mode'], decision: 'app-control', why: 'turns on auto mode, the older way; the app does that from Permission mode, as Auto' },
  { names: ['resume', 'resume-session-at', 'resume-drops-turn'], short: 'r', decision: 'app-control', why: `picks the conversation the session resumes; ${RESUME_LIST}` },
  { names: ['continue'], short: 'c', decision: 'app-control', why: `continues the folder's last conversation; ${RESUME_LIST}` },
  // -- the session would not be a conversation in this tab -------------------
  { names: ['print'], short: 'p', decision: 'not-a-session', why: `answers one prompt and exits, so no conversation stays open in the tab; ${runIt('claude -p')}` },
  { names: ['input-format', 'output-format'], decision: 'not-a-session', why: `works only with --print, which answers one prompt and exits; ${runIt('claude -p with it')}` },
  { names: ['sdk-url'], decision: 'not-a-session', why: `connects the session to a program over the network in place of this tab, and works only with --print; ${runIt('claude -p with it')}` },
  { names: ['permission-prompt-tool', 'permission-prompts'], decision: 'not-a-session', why: `says who answers permission questions in a session run with --print; in the app you answer them in the tab, and ${runIt('claude -p with it')}` },
  { names: ['rewind-files'], decision: 'not-a-session', why: `puts files back as they were at an earlier message, then exits; ${runIt('claude --rewind-files')}` },
  { names: ['cloud', 'remote'], decision: 'not-a-session', why: `starts the session on Claude Code on the web, not in this tab; ${runIt('claude --remote')}` },
  { names: ['environment', 'pool'], decision: 'not-a-session', why: `starts a new cloud session on a self-hosted environment, not in this tab; ${runIt('claude --environment')}` },
  { names: ['background', 'bg'], decision: 'not-a-session', why: `runs the session in the background, without this tab; ${runIt('claude --bg')}` },
  { names: ['desktop'], decision: 'not-a-session', why: `opens the session in the Claude desktop app in place of this tab; ${runIt('claude --desktop')}` },
  { names: ['routine'], decision: 'not-a-session', why: `runs a routine in the background, not a conversation in this tab; ${runIt('claude --routine')}` },
  { names: ['init-only'], decision: 'not-a-session', why: `runs the project's Setup hooks and exits, so no conversation starts; ${runIt('claude --init-only')}` },
  { names: ['update', 'upgrade'], decision: 'not-a-session', why: `updates Claude Code in place of starting a session; ${runIt('claude update')}` },
  // -- a thing to do once, which a saved config would do at every start ------
  { names: ['fork-session'], decision: 'one-start', why: 'starts a new conversation from the one it resumes, so every start, Restart included, would fork it again' },
  { names: ['from-pr'], decision: 'one-start', why: `resumes the conversation linked to a pull request, so every start, Restart included, would go back to it; run claude --from-pr once ${IN_A_TERMINAL_TAB}` },
  { names: ['teleport'], decision: 'one-start', why: `brings a session over from Claude Code on the web, so every start, Restart included, would bring it again; run claude --teleport once ${IN_A_TERMINAL_TAB}` },
  { names: ['init', 'maintenance'], decision: 'one-start', why: `runs the project's Setup hooks before the conversation, so every start, Restart included, would run them again; run claude --init once ${IN_A_TERMINAL_TAB}` },
  // -- refused, for a reason of its own ---------------------------------------
  { names: ['settings'], decision: 'kept', why: 'replaces the settings file the app gives every session, which carries its hooks, status line and tools (Claude Code keeps only the last --settings); put settings of your own in the project\'s .claude/settings.local.json, or choose which settings files load with --setting-sources' },
  { names: ['agents'], decision: 'kept', why: 'defines agents in JSON, which this field cannot hold; put each agent in a file in the project\'s .claude/agents folder, and run one with --agent=<name>' },
  { names: ['plugin-url'], decision: 'kept', why: 'downloads a plugin from a web address at every start; download it once, and give its folder with --plugin-dir=<folder>' },
  { names: ['session-id'], decision: 'kept', why: 'sets the conversation\'s id; the app gives each session its own, which its resume and its status line follow' },
  { names: ['prefill', 'prefill-b64'], decision: 'kept', why: 'puts text in the prompt when the session starts, where the app expects an empty prompt to type into; a prompt button set to Type it only puts its text in the prompt without sending it, whenever you press it' },
  { names: ['worktree'], short: 'w', decision: 'kept', why: 'starts the session in a new git worktree, a folder other than the config\'s, and the app has no control that makes one: it runs the session, its partner terminal, its resume and its folder checks in the config\'s Working directory (Remote directory over SSH). Make the worktree first, and set its folder as the Working directory' },
  { names: ['tmux'], decision: 'kept', why: 'opens a tmux session for a new worktree, and works only with --worktree, which is refused; to keep a session running on a host, connect as SSH Persistent' },
  { names: ['bare'], decision: 'kept', why: 'starts Claude Code without hooks and without the sign-in it keeps, so the app\'s hooks and status line do not run and the session may not be signed in' },
  { names: ['safe-mode'], decision: 'kept', why: `turns off every customization, hooks and MCP servers included, and the app's hooks, status line and tools with them; run claude --safe-mode ${IN_A_TERMINAL_TAB}` },
  { names: ['managed-settings'], decision: 'kept', why: 'gives policy settings, which only a program that starts Claude Code for its own use passes' },
  { names: ['project-config-root'], decision: 'kept', why: 'reads the project\'s settings and .mcp.json from another folder; the app reads them from the config\'s Working directory (Remote directory over SSH)' },
  { names: ['client-data-url'], decision: 'kept', why: 'loads a signed configuration document from a web address, and stops the start when it cannot' },
  { names: ['messaging-socket-path'], decision: 'kept', why: 'lets another program send messages into the conversation through a socket, which nothing in the tab shows; a channel does that in the open, with --channels or --dangerously-load-development-channels' },
  { names: ['watch-artifact', 'watch-artifact-no-autoreact'], decision: 'kept', why: 'watches a Claude artifact and puts its new versions and comments into the conversation, text nobody in the session typed' },
  { names: ['dangerously'], decision: 'kept', why: 'lets Claude Code do more without asking; the app sets what it may do from Permission mode' },
  // -- passed by Claude Code to a copy of itself, a helper or its host -------
  { names: ['agent-id', 'agent-name', 'agent-type', 'agent-color', 'team-name', 'parent-session-id', 'lead-verify-key', 'inherit-permission-mode', 'plan-mode-required'], decision: 'internal', why: 'is one Claude Code passes to a teammate it starts in a team, not one to type' },
  { names: ['bg-pty-host', 'bg-spare', 'attach-serve', 'reply-on-resume', 'hold-repository-while-parked', 'agents-view-if-allowed'], decision: 'internal', why: 'is one Claude Code passes to a background session it starts itself, not one to type' },
  { names: ['deep-link', 'deep-link-origin', 'deep-link-cwd-b64', 'deep-link-repo', 'deep-link-last-fetch', 'handle-uri'], decision: 'internal', why: 'is one Claude Code passes when a link opens a session, not one to type' },
  { names: ['await', 'await-claim', 'await-initialize', 'session-mirror', 'session-began-as-copy', 'initialize-fields', 'managed-settings-in-initialize'], decision: 'internal', why: 'is one a program that drives Claude Code without a terminal passes, not one to type' },
  { names: ['session-tunnel', 'runner-declares', 'host-auth-is-org-sign-in'], decision: 'internal', why: 'is one the program that hosts a Claude Code session passes to it, not one to type' },
  { names: ['preload', 'daemon-worker', 'eval-mock-server', 'claude-in-chrome-mcp', 'chrome-native-host', 'gh-standin', 'any-host', 'hosts', 'check-against-schema', 'exec'], decision: 'internal', why: 'starts one of Claude Code\'s helper programs or commands in place of a conversation, or is one of theirs' },
  // -- taken, with its value checked (CLAUDE_ALLOWED) -------------------------
  { names: ['setting-sources'], decision: 'allow', why: '' },
  { names: ['mcp-config'], decision: 'allow', why: '' },
  { names: ['strict-mcp-config'], decision: 'allow', why: '' },
  { names: ['plugin-dir', 'plugin-dir-no-mcp'], decision: 'allow', why: '' },
  { names: ['agent'], decision: 'allow', why: '' },
  { names: ['teammate-mode'], decision: 'allow', why: '' },
  { names: ['allow-dangerously-skip-permissions'], decision: 'allow', why: '' },
  { names: ['restricted'], decision: 'allow', why: '' },
]

/** A Windows drive path (C:\... or C:/...) or a POSIX one (/..., with no
 *  backslash: a POSIX shell would drop it). Anything else is read from the
 *  folder the session starts in, which a cloned project can fill. */
const CLAUDE_FULL_PATH_RE = /^(?:[A-Za-z]:[\\/]|\/(?!.*\\))/
const CLAUDE_FULL_PATH = 'give its full path, starting with / or a drive letter, such as /home/me/mcp.json or C:\\Users\\me\\mcp.json: a relative path is read from the session\'s folder, which a cloned project can fill. A path with a space, an accent, an apostrophe or ~ cannot be given here'
/** A drive path, either slash. */
const CLAUDE_DRIVE_PATH_RE = /^[A-Za-z]:[\\/]/
/** A network path, either slash, either form (\\server\share, //server/share). */
const CLAUDE_NETWORK_PATH_RE = /^[\\/]{2}/
/**
 * A path value's check (--mcp-config, --plugin-dir, --plugin-dir-no-mcp).
 * aicc_planning #544 part 2, review fix round (MINOR): no comma (no folder or
 * file this field names needs one, and some of Claude Code's options read a
 * comma as the end of one value: --setting-sources, --debug); no network
 * path, in either form, so the two are refused alike (the file is fetched
 * from another machine at every start); and, where the rule knows the launch
 * runs on a Mac or Linux machine (`host`, ClaudeExtraArgsContext), no drive
 * path: a POSIX shell drops its backslashes and reads `C:\x` as `C:x`, and
 * `C:/x` as a folder named `C:`, both from the session's folder, which a
 * cloned project can fill. Then the full-path check.
 */
const fullPath = (what: string) => (value: string, ctx: ClaudeExtraArgsContext): string | null => {
  if (value.includes(',')) return `holds a comma, which a path given here may not hold; give the full path of ${what} with no comma in it`
  if (CLAUDE_NETWORK_PATH_RE.test(value)) return `is a network path; give the full path of ${what} on the machine the session runs on (copy it there first)`
  if (ctx.host === 'posix' && CLAUDE_DRIVE_PATH_RE.test(value)) {
    return `is a Windows drive path, and this session runs on a Mac or Linux machine, which would read it from the session's folder; give the full path of ${what} there, starting with /`
  }
  return CLAUDE_FULL_PATH_RE.test(value) ? null : `is not the full path of ${what}; ${CLAUDE_FULL_PATH}`
}

/** How an allowed option is taken: `value` checks the value after its = sign
 *  with what the rule knows of the launch (null: taken; else why not),
 *  `example` shows the shape. An option without `value` takes none. */
interface ClaudeAllowed { readonly value?: (value: string, ctx: ClaudeExtraArgsContext) => string | null; readonly example?: string }
const CLAUDE_SETTING_SOURCES = ['user', 'project', 'local'] as const
export const CLAUDE_ALLOWED: ReadonlyMap<string, ClaudeAllowed> = new Map<string, ClaudeAllowed>([
  ['setting-sources', {
    example: '--setting-sources=user,project',
    value: (v) => {
      const list = v.split(',')
      return list.every((s) => (CLAUDE_SETTING_SOURCES as readonly string[]).includes(s)) && new Set(list).size === list.length
        ? null : 'is not a list of setting sources; give one or more of user, project and local, separated by commas, each once'
    },
  }],
  ['mcp-config', { example: '--mcp-config=/home/me/mcp.json', value: fullPath('an MCP config file') }],
  ['strict-mcp-config', {}],
  ['plugin-dir', { example: '--plugin-dir=/home/me/my-plugin', value: fullPath('a plugin folder') }],
  ['plugin-dir-no-mcp', { example: '--plugin-dir-no-mcp=/home/me/my-plugin', value: fullPath('a plugin folder') }],
  ['agent', {
    example: '--agent=reviewer',
    value: (v) => (/^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(v) ? null : 'is not an agent\'s name; give the name of an agent in .claude/agents, up to 64 letters, digits, hyphens and underscores, not starting with a hyphen'),
  }],
  ['teammate-mode', {
    example: '--teammate-mode=in-process',
    value: (v) => (v === 'in-process' ? null : 'is refused: --teammate-mode takes only in-process here, as the other modes open teammates in tmux or iTerm2 panes outside this tab'),
  }],
  ['allow-dangerously-skip-permissions', {}],
  ['restricted', {}],
])

/** The row that holds a long option name, by its exact name. */
const CLAUDE_ROW_OF: ReadonlyMap<string, ClaudeArgRow> = new Map(CLAUDE_ARG_TABLE.flatMap((row) => row.names.map((n) => [n, row] as const)))
/** The row of a one-letter form (c, r, p, w), matched in lower case. */
const CLAUDE_ROW_OF_SHORT: ReadonlyMap<string, { row: ClaudeArgRow; long: string }> = new Map(
  CLAUDE_ARG_TABLE.filter((row) => row.short).map((row) => [row.short!, { row, long: row.names[0] }] as const),
)

/** How the table reads a long option name: its own row (`exact`); the row of
 *  the longest name it extends with a hyphen (`--model-x`: not an option of
 *  Claude Code's, refused with that row's reason or, for an allowed row, told
 *  to spell it exactly); or, as the start of a name in the table (`--mod`),
 *  the first refused row it starts, else the first allowed one. Null for a
 *  name the table does not touch: the user's own. */
function claudeRowOf(name: string): { row: ClaudeArgRow; how: 'exact' | 'extends' | 'start'; of: string } | null {
  const exact = CLAUDE_ROW_OF.get(name)
  if (exact) return { row: exact, how: 'exact', of: name }
  let ext: { row: ClaudeArgRow; of: string } | null = null
  for (const [n, row] of CLAUDE_ROW_OF) if (name.startsWith(`${n}-`) && (!ext || n.length > ext.of.length)) ext = { row, of: n }
  if (ext) return { ...ext, how: 'extends' }
  let start: { row: ClaudeArgRow; of: string } | null = null
  for (const [n, row] of CLAUDE_ROW_OF) {
    if (!n.startsWith(name)) continue
    if (row.decision !== 'allow') return { row, how: 'start', of: n }
    start ??= { row, of: n }
  }
  return start ? { ...start, how: 'start' } : null
}
/** Real options the matching above also catches that change none of those
 *  things: Remote Control lets the user's own account drive this same session
 *  (Claude Code turns it on by default); without these, `remote` would refuse
 *  them by their hyphen while their alias --rc passed. --chrome turns on Claude
 *  in Chrome; `chrome-native-host` would refuse it as a shortened name. */
const CLAUDE_KEPT_LONG: ReadonlySet<string> = new Set(['remote-control', 'remote-control-session-name-prefix', 'chrome'])
/** A word Claude Code would read, in the first-argument place, as one of its
 *  commands (mcp, update, doctor, ...): the list grows between versions, so
 *  the shape is refused. With a leading slash, its opening prompt would be a
 *  slash command, named by everything up to the first space (/logout,
 *  /plugin:command, /mcp__server__prompt); a path with a second slash names
 *  none. */
const CLAUDE_COMMAND_WORD_RE = /^(?:[a-z][a-z0-9-]*|\/[^/]*)$/
/** A word that starts with an address: a scheme of two or more characters and
 *  a colon (name:, name://). Claude Code takes a word in its own schemes
 *  (cc://, cc+unix://) as a connect address, which selects the server the
 *  session runs on; every scheme is refused, so one a later build adds is too.
 *  A drive letter (one letter and a colon, C:\...) is a folder and passes; an
 *  option's value after an = sign is the option's, not a word of its own, and
 *  so is a channel in the value place of a channel option (below). */
const CLAUDE_ADDRESS_WORD_RE = /^[a-z][a-z0-9+.-]+:/

// -- Channels (aicc_planning #544) --------------------------------------------
// A channel is an MCP server that pushes messages into the running session
// (Claude Code's channels, a research preview). Claude Code takes them as
//   --channels <entry...>                                (on Anthropic's allowlist)
//   --dangerously-load-development-channels <entry...>   (off it, after a prompt)
// each entry `plugin:<name>@<marketplace>` or `server:<name>` (a server in the
// session's MCP config), several entries space-separated; neither option is in
// `claude --help`. Its option parser also takes `--option=value`, which gives
// one entry and ends the list there. So a channel is taken only in the value
// place of one of these two options, spelled exactly, and only in that shape:
// each name of letters, digits, dot, underscore and hyphen, never first a dot
// or a hyphen, at most 64 characters. No shell, PowerShell or cmd.exe gives any
// of those characters a meaning, so a channel reaches Claude Code as typed, one
// argument, on every launch path. A word in that shape anywhere else is an
// address word, refused above; every other dangerously- option stays refused.

/** The two channel options, by their exact names. */
export const CLAUDE_CHANNEL_LONG: ReadonlySet<string> = new Set(['channels', 'dangerously-load-development-channels'])
/** A channel name: a plugin's, a marketplace's or an MCP server's. */
const CLAUDE_CHANNEL_NAME = '[A-Za-z0-9_][A-Za-z0-9._-]{0,63}'
/** One channel, as typed (case kept, no backslash). */
export const CLAUDE_CHANNEL_RE = new RegExp(`^(?:server:${CLAUDE_CHANNEL_NAME}|plugin:${CLAUDE_CHANNEL_NAME}@${CLAUDE_CHANNEL_NAME})$`)
const CLAUDE_CHANNEL_SHAPE = 'a channel is server:<name> or plugin:<name>@<marketplace>, each name up to 64 letters, digits, dots, underscores and hyphens, not starting with a dot or a hyphen'
/** What a channel option's near miss is told: the option is not taken in any
 *  other spelling, so say which two are. */
const CLAUDE_CHANNEL_SPELLING = 'give a channel option exactly as --channels or --dangerously-load-development-channels'
const CLAUDE_DEVELOPMENT_CHANNELS = 'dangerously-load-development-channels'
/** The development option cut short or extended (`--dangerously-load-development-channel`,
 *  `--dangerously-load`, `--dangerously-load-development-channels-x`): it is
 *  not the option, so not taken, but it is not a permission option either, so
 *  it is told the spelling, not the reason its `dangerously` row would give.
 *  Bare `--dangerously`, `--dangerously-` and every other `dangerously-`
 *  option stay with that row. */
const claudeDevelopmentChannelsNearMiss = (name: string): boolean =>
  name.startsWith(CLAUDE_DEVELOPMENT_CHANNELS) || (CLAUDE_DEVELOPMENT_CHANNELS.startsWith(name) && name.length > 'dangerously-'.length)

/** Why a channel option at `words[i]` is refused, or the index of its last
 *  value word when it is taken. `name` is the word's option name, matched
 *  (backslashes removed, lower case). Only the exact spelling is taken: a
 *  POSIX shell drops a backslash and Claude Code matches case, so another
 *  spelling would not reach Claude Code as the option the rule checked. */
function claudeChannelOption(words: readonly string[], i: number, name: string): { problem: string } | { last: number } {
  const word = words[i]
  const eq = word.indexOf('=')
  const option = eq < 0 ? word : word.slice(0, eq)
  if (option !== `--${name}`) return { problem: `"${word}": ${CLAUDE_CHANNEL_SPELLING}` }
  if (eq >= 0) {
    const value = word.slice(eq + 1)
    if (value === '') return { problem: `"${word}" needs a channel after the = sign; ${CLAUDE_CHANNEL_SHAPE}` }
    if (!CLAUDE_CHANNEL_RE.test(value)) return { problem: `"${value}" after ${option}= is not a channel; ${CLAUDE_CHANNEL_SHAPE}` }
    return { last: i }
  }
  // Its value place: every word up to the next one that starts with a hyphen
  // (as its parser reads a list), each one a channel. A word with a backslash
  // before its hyphen would end the list in a POSIX shell, which drops the
  // backslash, and join it in PowerShell, which keeps it (Claude Code would
  // read `\-d` as one more channel): it is refused, with its own reason when
  // the word is refused on its own.
  let j = i + 1
  for (; j < words.length && !words[j].startsWith('-'); j++) {
    const next = words[j]
    if (next.replace(/\\/g, '').startsWith('-')) {
      return { problem: claudeExtraArgWordsProblem(next, {}, false) ?? `"${next}" after ${option}: a backslash before a hyphen ends this list in some shells and not in others; write the next option without the backslash` }
    }
    if (!CLAUDE_CHANNEL_RE.test(next)) return { problem: `"${next}" after ${option} is not a channel; ${CLAUDE_CHANNEL_SHAPE}` }
  }
  if (j === i + 1) return { problem: `"${word}" needs at least one channel after it; ${CLAUDE_CHANNEL_SHAPE}` }
  return { last: j - 1 }
}

/** Why an allowed option's word is refused, or null when it is taken: the
 *  option spelled exactly (lower case, no backslash: Claude Code matches
 *  case, and a POSIX shell drops a backslash that PowerShell keeps), a value
 *  after an = sign for an option that takes one (so the value is the option's
 *  and no other word is), none for one that does not, and the value's own
 *  check. */
function claudeAllowedProblem(word: string, name: string, allowed: ClaudeAllowed, ctx: ClaudeExtraArgsContext): string | null {
  const eq = word.indexOf('=')
  const option = eq < 0 ? word : word.slice(0, eq)
  if (option !== `--${name}`) return `"${word}": give --${name} exactly so, in lower case and with no backslash`
  if (!allowed.value) return eq < 0 ? null : `"${word}": --${name} takes no value`
  if (eq < 0) return `"${word}" needs its value after an = sign, such as ${allowed.example}`
  const value = word.slice(eq + 1)
  const why = allowed.value(value, ctx)
  return why ? `"${value}" after --${name}= ${why}` : null
}

/** The kind of machine a launch's words are read on: `windows` (PowerShell
 *  on this computer, cmd.exe or the helper's argument list on a Windows
 *  machine) or `posix` (a Mac or Linux machine's shell, here or over SSH). */
export type ClaudeLaunchHost = 'windows' | 'posix'

/** What the rule knows of the session besides its words: its permission mode
 *  (a launch's, a config's), for --restricted, which refuses Bypass; and,
 *  when it is known, the kind of machine the launch runs on (`host`), for a
 *  path value (a drive path is a folder of the session's own on a Mac or
 *  Linux machine). Unknown: a drive path is taken, as the launch's own rule
 *  then decides (the pty:spawn schema and the restore step always know it). */
export interface ClaudeExtraArgsContext { readonly permissionMode?: unknown; readonly host?: ClaudeLaunchHost }

/** Why the words of a Claude Code session's extra CLI arguments are refused,
 *  or null: a first word that is not an option (the app's own --mcp-config
 *  comes right before the words, and Claude Code would read it as one more of
 *  the app's MCP config files); a word that starts or ends with a comma (a
 *  comma belongs inside a word, such as --allowedTools=Bash,Edit); an option
 *  the table refuses, in any spelling, with its row's reason; an allowed one
 *  whose spelling or value its check refuses, or --restricted beside Bypass; a
 *  short option that is not one letter alone; a word PowerShell would expand
 *  (a leading `@` splats a variable); a word zsh would expand (a leading `=`
 *  names a program's path); a word that starts with an address; a
 *  word Claude would read as a command. A channel option is taken with its
 *  channels (claudeChannelOption); any other spelling of one, shortened or
 *  extended, is refused. `whole` is false for one word checked on its own. */
function claudeExtraArgWordsProblem(v: string, ctx: ClaudeExtraArgsContext = {}, whole = true): string | null {
  const words = v.split(' ').filter((w) => w !== '')
  const taken = new Set<string>()
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const w = word.replace(/\\/g, '').toLowerCase()
    if (w.startsWith(',') || w.endsWith(',')) {
      return `"${word}": a word may not start or end with a comma; give a comma only inside a word, such as --allowedTools=Bash,Edit`
    }
    if (w.startsWith('--')) {
      const name = w.slice(2).split('=')[0]
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return `"${word}" is not an option name`
      if (CLAUDE_KEPT_LONG.has(name)) continue
      if (CLAUDE_CHANNEL_LONG.has(name)) {
        const channel = claudeChannelOption(words, i, name)
        if ('problem' in channel) return channel.problem
        i = channel.last
        continue
      }
      if (claudeDevelopmentChannelsNearMiss(name)) return `"${word}": ${CLAUDE_CHANNEL_SPELLING}`
      const found = claudeRowOf(name)
      if (found?.row.decision === 'allow') {
        if (found.how !== 'exact') return `"${word}": give --${found.of} exactly so; an option that only starts with it, or adds to its name, is not taken`
        const problem = claudeAllowedProblem(word, name, CLAUDE_ALLOWED.get(name)!, ctx)
        if (problem) return problem
        taken.add(name)
        continue
      }
      if (found?.how === 'start') return `"${word}" is the start of an option that ${found.row.why}`
      if (found) return `"${word}" ${found.row.why}`
      // --channels shortened or extended (`--chan`, `--channels-x`): not
      // the option, so not taken.
      if ('channels'.startsWith(name) || name.startsWith('channels-')) {
        return `"${word}": ${CLAUDE_CHANNEL_SPELLING}`
      }
    } else if (w.startsWith('-')) {
      const letters = w.slice(1)
      if (!/^[a-z]$/.test(letters)) return `"${word}": give a short option on its own, such as -d, or use its long form`
      const short = CLAUDE_ROW_OF_SHORT.get(letters)
      if (short) return `"${word}" is short for --${short.long}, which ${short.row.why}`
    } else if (w.startsWith('@')) {
      return `"${word}": PowerShell reads a word that starts with @ as a variable`
    } else if (w.startsWith('=')) {
      // aicc_planning #544 part 2, review fix round (MINOR; a fault that was
      // already there): zsh, the login shell of a Mac and of many hosts, reads
      // a word that starts with = as the full path of the command it names
      // (its EQUALS option, on by default), or stops the whole line when no
      // such command exists, so the session would not start.
      return `"${word}": a word may not start with an = sign, as zsh (a Mac's shell, and many hosts') reads =name as the path of the program name, or stops the line when there is none; give a value right after its option's = sign, such as --add-dir=docs`
    } else if (CLAUDE_ADDRESS_WORD_RE.test(w)) {
      const channel = CLAUDE_CHANNEL_RE.test(word) ? '; a channel goes right after --channels or --dangerously-load-development-channels' : ''
      return `"${word}": a word that starts with an address (such as name://) can name a server for Claude to run the session on; give an option's value after an = sign (--option=value)${channel}`
    } else if (CLAUDE_COMMAND_WORD_RE.test(w)) {
      const asPath = w.startsWith('/') ? `${word}/` : `./${word}`
      return `"${word}": Claude would read this word as one of its commands, and a word that is not a flag or a flag's value is its opening prompt; give a folder as the value of --add-dir: --add-dir=${word}, or --add-dir ${asPath}`
    }
  }
  // The first word, once every word passed on its own (each refusal above
  // says more): with a backslash before its hyphen too, as PowerShell keeps
  // it, so the word would not read as an option there.
  if (whole && words.length && !words[0].startsWith('-')) {
    return `"${words[0]}": start with an option, such as --verbose; the app's own options come right before these words, and Claude Code would read a first word that is not an option as one more of the app's MCP config files`
  }
  // --restricted refuses Bypass (Claude Code 2.1.332: "refuses
  // bypassPermissions"): with Permission mode Bypass the session would not
  // start, and beside --allow-dangerously-skip-permissions one of the two
  // does nothing.
  if (taken.has('restricted') && ctx.permissionMode === 'bypassPermissions') {
    return '"--restricted" refuses Permission mode Bypass, which this config uses, so the session would not start; choose another Permission mode, or remove --restricted'
  }
  if (taken.has('restricted') && taken.has('allow-dangerously-skip-permissions')) {
    return '"--restricted" refuses Bypass, which --allow-dangerously-skip-permissions adds to the Shift+Tab cycle; give one of the two'
  }
  return null
}

/** The rule the pty:spawn schema refines a Claude Code session's extra CLI
 *  arguments with, after its cap and charset: no trailing backslash (on SSH
 *  it continues the line), and the words' rule above. The schema checks the
 *  words against the launch's permission mode too (claudeExtraArgsProblem
 *  with its context). */
export function extraArgsRefineOk(v: string, ctx: ClaudeExtraArgsContext = {}): boolean {
  return !v.endsWith('\\') && claudeExtraArgWordsProblem(v, ctx) === null
}

/** Why a Claude Code session's extra CLI arguments are refused, or null: the
 *  base guard, then the words' rule, with what the rule knows of the session
 *  (`ctx`: its permission mode). One rule for the dialog (which says why and
 *  holds Save back), the pty:spawn schema and the restore sanitizer (which
 *  drops a saved value it refuses, so the session starts without it, and the
 *  tab says why: extra-args-marks.ts). */
export function claudeExtraArgsProblem(v: unknown, ctx: ClaudeExtraArgsContext = {}): string | null {
  const base = extraArgsBaseProblem(v)
  if (base) return base
  return claudeExtraArgWordsProblem(v as string, ctx)
}

// -- A Codex session's extra CLI arguments (P3.11, row 62) --------------------
// No shell reads a Codex launch (argv, or one verbatim cmd.exe line whose
// arguments carry no character cmd.exe gives a meaning), so each word is one
// argument, placed after every flag the app sets.

/** Long options the app sets for a Codex launch, or that change the account,
 *  provider, endpoint or config folder: refused in full, shortened (a leading
 *  part of one), or extended with a hyphen (`--model-x`). `config`, `enable`,
 *  `disable`: the app delivers its effort, MCP server and hooks through `-c`,
 *  and a `-c` key can set any other setting. `dangerously`:
 *  --dangerously-bypass-approvals-and-sandbox and
 *  --dangerously-bypass-hook-trust (the app's hooks rely on Codex's own
 *  review). `cd`, `worktree`: the app starts Codex in the configured folder,
 *  or in the resumed conversation's, and finds a new conversation by that
 *  folder; `--worktree` (0.155.1) starts it in a new one. `last`: the
 *  conversation a launch resumes is the app's. `codex-run-as`: the helper
 *  modes the CLI starts in when its first argument names one
 *  (--codex-run-as-apply-patch). The app's own flags always come first on a
 *  Codex launch; refused all the same, as Claude Code's helper modes are in
 *  the rule above. With every alias the supported CLIs give these (their tagged
 *  sources, rust-v0.153.4 and rust-v0.155.1): `yolo`
 *  (--dangerously-bypass-approvals-and-sandbox) and `not-so-yolo`
 *  (--approve-for-me).
 *  aicc_planning #544 part 2 (lane L16.7): each family says its own reason in
 *  place of the one catch-all, naming the dialog's own control where it has
 *  one; nothing became allowed. `short`: its one-letter forms, as typed (-c is
 *  --config, -C is --cd). */
type CodexRefusedFamily = { readonly names: readonly string[]; readonly short: readonly string[]; readonly why: string }
const CODEX_REFUSED_FAMILIES: readonly CodexRefusedFamily[] = [
  { names: ['model'], short: ['m'], why: 'sets the model; the app sets it from the config\'s Model' },
  {
    names: ['config', 'enable', 'disable'], short: ['c'],
    why: 'sets one of Codex\'s settings; the app gives the session its Reasoning effort, its MCP server and its hooks that way, and a setting given here could replace them',
  },
  {
    names: ['sandbox', 'ask-for-approval', 'approve-for-me', 'not-so-yolo', 'full-auto', 'yolo', 'dangerously'], short: ['s', 'a'],
    why: 'changes the sandbox, or when Codex asks before it acts; the app sets both from the config\'s Permissions',
  },
  { names: ['last'], short: [], why: 'resumes the folder\'s last conversation; the app picks the conversation a session resumes' },
  {
    names: ['cd', 'worktree'], short: ['C'],
    why: 'starts Codex in another folder; the app starts it in the config\'s Working directory, and finds its conversation by that folder',
  },
  {
    names: ['profile', 'oss', 'local-provider', 'remote'], short: ['p'],
    why: 'changes the settings profile, the model provider or the server Codex runs with; the app runs each session on the config\'s Codex account',
  },
  { names: ['codex-run-as'], short: [], why: 'starts one of Codex\'s helper programs in place of a conversation' },
]
/** Every refused long name, in one list. */
const CODEX_MANAGED_LONG: readonly string[] = CODEX_REFUSED_FAMILIES.flatMap((f) => f.names)
/** The family that refuses a long option name (backslashes removed, lower
 *  case), and how: its own name, or one it extends with a hyphen (`own`, the
 *  longest), else the first family with a name it is the start of. */
function codexRefusedFamilyOf(name: string): { family: CodexRefusedFamily; own: boolean } | null {
  let own: { family: CodexRefusedFamily; n: string } | null = null
  for (const family of CODEX_REFUSED_FAMILIES) {
    for (const n of family.names) if ((name === n || name.startsWith(`${n}-`)) && (!own || n.length > own.n.length)) own = { family, n }
  }
  if (own) return { family: own.family, own: true }
  const start = CODEX_REFUSED_FAMILIES.find((f) => f.names.some((n) => n.startsWith(name)))
  return start ? { family: start, own: false } : null
}
/** A word Codex would read, in the first-argument place, as one of its
 *  commands (login, logout, resume, mcp, exec, ...): the list differs between
 *  versions and holds names its help does not show, so the shape is refused.
 *  With a leading slash, the shape of one of its slash commands (/logout,
 *  /model, /permissions): a word that is not a flag or a flag's value is its
 *  opening prompt. */
const CODEX_COMMAND_WORD_RE = /^\/?[a-z][a-z0-9-]*$/

/** The words of a Codex session's extra CLI arguments, each one argument. */
export function codexExtraArgWords(v: string): string[] {
  return v.split(' ').filter((w) => w !== '')
}

/** Why a Codex session's extra CLI arguments are refused, or null when they
 *  pass. One rule for the dialog, the pty:spawn schema, the restore sanitizer
 *  and the launch builder. Each word is matched with its backslashes removed
 *  and in lower case, so no other spelling of a refused flag or word passes. */
export function codexExtraArgsProblem(v: unknown): string | null {
  const base = extraArgsBaseProblem(v)
  if (base) return base
  for (const word of codexExtraArgWords(v as string)) {
    const w = word.replace(/\\/g, '').toLowerCase()
    if (w.startsWith('--')) {
      const name = w.slice(2).split('=')[0]
      if (!/^[a-z0-9]/.test(name)) return `"${word}" is not an option name`
      const refused = codexRefusedFamilyOf(name)
      if (refused?.own) return `"${word}" ${refused.family.why}`
      if (refused) return `"${word}" is the start of an option that ${refused.family.why}`
    } else if (w.startsWith('-')) {
      const letters = w.slice(1)
      if (!/^[a-z]$/.test(letters)) return `"${word}": give a short option on its own, such as -i, or use its long form`
      // As typed, so -c (--config) and -C (--cd) each give their own reason.
      // A letter refused in one case is refused in the other too, as it
      // always was, saying which option it stands beside (-M is not one of
      // Codex's options; -m is).
      const letter = word.replace(/\\/g, '').slice(1)
      const own = CODEX_REFUSED_FAMILIES.find((f) => f.short.includes(letter))
      if (own) return `"${word}" ${own.why}`
      const near = CODEX_REFUSED_FAMILIES.find((f) => f.short.some((s) => s.toLowerCase() === letters))
      const nearLetter = near?.short.find((s) => s.toLowerCase() === letters)
      if (near) return `"${word}" is refused beside -${nearLetter}, which ${near.why}`
    } else if (CODEX_COMMAND_WORD_RE.test(w)) {
      const asPath = w.startsWith('/') ? `${word}/` : `./${word}`
      return `"${word}": Codex would read this word as one of its commands, and a word that is not a flag or a flag's value is its opening prompt; give a folder as the value of --add-dir: --add-dir=${word}, or --add-dir ${asPath}`
    }
  }
  return null
}

/** The refused long names, for the tests that walk them. */
export const CODEX_REFUSED_LONG: readonly string[] = CODEX_MANAGED_LONG
