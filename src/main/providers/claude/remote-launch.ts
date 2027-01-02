// Claude Code's launch of a session on another machine through the session
// helper there (2.1.3-beta.18 section 2). Moved here from
// core unchanged: the arguments from remote-helper/index.ts's remoteCliArgs,
// the CLI's variables from its remoteCliEnv, and the program from
// remote-helper/session.ts's remoteLaunchSpec. Core keeps the login shell's
// wrapper, the host account's variables, LANG, TERM and COLORFGBG.
//
// 2.1.3-beta.18 section 3.2: the session's own files on
// the host. settings.json carries the host user's own settings, as the usual
// SSH setup's session file does, and gives the status line (the helper's
// status mode) and the hooks: the host's own first (its user settings, then the session
// folder's project and local settings, then the checkout root's local
// settings, the files Claude Code itself reads, which core reads on the host
// first: hostReads), then the helper's hook mode for the events the app
// takes, identical entries dropped, because a --settings `hooks` key replaces
// the hooks Claude Code would otherwise apply. mcp.json gives the `conductor`
// tool server as the helper's relay, when the app serves its tools. The CLI
// is pointed at both (--settings, --mcp-config), first on its line as the
// usual SSH launch puts them. They name the helper's path, its store and the
// session id on the host: never an address, a port, a token or a path of this
// computer. The status and hook keep-lists say what of a status and of a hook
// event the app keeps.
// Pure, with no import that reaches Electron: core asks this launch under
// plain Node too (tests/live/remote-helper-device.live.ts).
//
// 2.1.3-beta.20 section 3 (Sign in on this machine): a tab whose account is
// signed in on the host in a folder of its own (`~/.aicc/accounts/<profile
// id>/`, core's) runs with that folder as the CLI's config folder
// (CLAUDE_CONFIG_DIR, `configDir`; on a Linux machine the CLI is given that
// folder by its `.claude` name, a link in it to itself, `cliConfigDir`,
// where the folder has that name), and its session file carries the host
// user's own settings made fit for an account's folder, as the folder's own
// settings file does (CLAUDE_SETTINGS, the package's settings part, which
// this computer's account homes are built from). A sign-in tab (`signIn`) runs the CLI's own
// `claude auth login` in that folder instead of a session. The package's
// remote accounts (CLAUDE_REMOTE_ACCOUNTS) name the rest: the sign-in's files
// and fields, the folder's links into `~/.claude` (the one shared-folder list,
// shared/account-folder.ts, and CLAUDE.md), and `claude auth logout`.
//
// 2.1.3-beta.21 (ADR-032): on a Linux host Claude Code reads a picture by
// running `xclip` or `wl-paste`, found by PATH, so a session's launch says it
// reads pictures through programs (`pictures: 'programs'`, lane MACP41): the
// session helper makes the two scripts in the session's bin/ folder, core puts
// that folder first on the CLI's PATH where it is there, and the picture the
// app sends with `file.put` is what the CLI's own image paste reads. A
// sign-in launch reads no picture.
//
// The key the app sends for that paste (2.1.3-beta.21, plan block 5.1; ADR-032
// row 14): Claude Code's `chat:imagePaste`, Ctrl+V on a Linux host, unless the
// keybindings file of the config folder the session's CLI uses rebinds it
// (`<configDir>/keybindings.json` for a tab on an account's own folder there,
// else `~/.claude/keybindings.json`). Core reads that file as one more host
// read (claudeKeybindingsRead, beside CLAUDE_HOST_READS), as data, and the
// launch gives the key (imagePasteKey) through the package's fixed
// chord-to-bytes table (./clipboard-paste.ts), so a host picks at most a chord
// from that table, never raw bytes. A configDir outside the home folder is not
// read: Ctrl+V, as when there is no file.
import { claudeHookKinds, concatHookMaps, helperHooksBlockFor, helperStatusCommand, hostHookLauncher, type HookLauncher } from '../../hooks/helper-hook-commands'
import { CANVAS_TOOL_PERMISSIONS, accountUserSettings, sessionSettings, settingsObjectOf } from '../../hooks/session-settings'
import { pluginFlatFiles } from '../../canvas/canvas-plugin-text'
import { HELPER_HOOK_KINDS } from '../../session-helper/protocol'
import { SHARED_DIR_NAMES, underHostHome } from '../../../shared/account-folder'
import { DEFAULT_CLI_AUTH_METHOD, isCliAuthMethod } from '../../../shared/account-web-session'
import { effortWord } from '../../../shared/effort-word'
import { isOpaqueId } from '../../../shared/providers/ids'
import { CLAUDE_MIN_MANAGED_CLI_VERSION, CLAUDE_SETTINGS } from './managed-launch'
import { claudeImagePasteKey } from './clipboard-paste'
import { claudeProjectCheckReads, claudeProjectRefusal } from './remote-project-settings'
import { remoteCliNotFoundWhere } from '../types'
import { remoteSessionNameArgs } from '../../session-name-launch'
import { remoteConfigDir } from '../remote-config-dir'
import type { PasteKey, ProviderRemoteLaunch, RemoteAccounts, RemoteAccountUsage, RemoteHelperCommands, RemoteHostField, RemoteHostFile, RemoteHostRead, RemoteLaunch, RemoteLaunchMachine, RemoteLaunchOptions, RemoteStatusLine } from '../types'
import type { CreditsInfo, UsageBucket } from '../../../shared/usage-types'
import { CLAUDE_SETUP_TOKEN } from './setup-token'

/** The Claude Code the launch starts on machine `m`: where its last Check
 *  found it. 2.1.3-beta.25 phase 2 (fix round 1): a machine's Check passes
 *  with either assistant there (a Codex-only machine runs Codex tabs), so a
 *  machine whose Check found no Claude Code is refused here, saying what
 *  mends it, as Codex's launch refuses one with no Codex (it used to be
 *  started at a guessed path, /usr/local/bin/claude, which such a Check could
 *  not pass with). Throws. 2.1.3-beta.30 (L5's hand-off 3): on a Windows
 *  machine the sentence names where its Check looked there
 *  (remoteCliNotFoundWhere). */
export function claudeRemoteProgram(m: Pick<RemoteLaunchMachine, 'claudePath' | 'flavour'>): string {
  if (typeof m.claudePath !== 'string' || m.claudePath === '') {
    throw new Error(`Claude Code was not found on its machine at its last Check (${remoteCliNotFoundWhere(m)}); install Claude Code there`)
  }
  return m.claudePath
}

/** The session's two files, by name, in its own folder on the host. */
export const REMOTE_SETTINGS_FILE = 'settings.json'
export const REMOTE_MCP_FILE = 'mcp.json'
/** The plugin's folder in the session's own (2.1.3-beta.42, PARI42 PR 6, D45): the machine's `plugin` script makes its tree there. */
export const REMOTE_PLUGIN_FOLDER = 'plugin'

/** A Claude Code conversation id (its `session_id`): a UUID, as the
 *  transcript file names it and `--resume` takes it. */
export const CLAUDE_CONVERSATION_ID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/** The hook events of a turn, by which a
 *  conversation's transcript is on the host: a prompt sent, a tool, a
 *  subagent, the turn's end. */
const CLAUDE_TURN_EVENTS: ReadonlySet<string> = new Set(['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop', 'StopFailure'])

/** The conversation one hook event of the
 *  tab names (`session_id`, which CLAUDE_HOOK_KEEP keeps), or null.
 *  Untrusted input from the host: only an id of Claude Code's own shape.
 *  Only from an event that shows its
 *  transcript is there. Claude Code names a new conversation at its
 *  SessionStart (at its start, and after a /clear) before it writes any
 *  transcript, which it does at the conversation's first message
 *  (session-resume-enrich.ts), and `--resume <id>` for one with none finds
 *  no conversation, so the CLI exits, Restart after Restart. So the id comes
 *  from an event of a turn (CLAUDE_TURN_EVENTS), or from a SessionStart that
 *  resumed one (`source` resume: `--resume` keeps the conversation's own id,
 *  and resumes only one whose transcript is there); a /clear keeps the
 *  earlier id until the first message names the new one. */
export function claudeRemoteConversation(payload: Readonly<Record<string, unknown>>): string | null {
  const id = payload.session_id
  if (typeof id !== 'string' || !CLAUDE_CONVERSATION_ID_RE.test(id)) return null
  const kind = payload.hook_event_name
  if (kind === 'SessionStart') return payload.source === 'resume' ? id : null
  return typeof kind === 'string' && CLAUDE_TURN_EVENTS.has(kind) ? id : null
}

/** The conversation a status names, once it shows the conversation has a transcript: tokens above 0, which Claude Code reports only
 *  after a turn (its `current_usage` is null before the first). The line's id was read by `claudeRemoteStatusLine` from `session_id`
 *  and is of Claude Code's own shape only; checked again here, so no other path to this function puts another shape on a line.
 *  2.1.3-beta.42 (PARI42 PR 4, D4). */
export function claudeRemoteStatusConversation(line: Readonly<RemoteStatusLine>): string | null {
  const id = line.conversationId
  if (typeof id !== 'string' || !CLAUDE_CONVERSATION_ID_RE.test(id)) return null
  const shown = (typeof line.inputTokens === 'number' && line.inputTokens > 0) || (typeof line.outputTokens === 'number' && line.outputTokens > 0)
  return shown ? id : null
}

/** The conversation one hook event says has just begun: a SessionStart at a start or a /clear (`source` startup or clear), before any
 *  transcript of it. Not a resumed one (its transcript is there), not a compaction (the same conversation goes on), and not an
 *  event of another kind. Only an id of Claude Code's own shape. 2.1.3-beta.42 (PARI42 PR 4, D4). */
export function claudeRemoteEmptyConversation(payload: Readonly<Record<string, unknown>>): string | null {
  const id = payload.session_id
  if (typeof id !== 'string' || !CLAUDE_CONVERSATION_ID_RE.test(id)) return null
  return payload.hook_event_name === 'SessionStart' && (payload.source === 'startup' || payload.source === 'clear') ? id : null
}

/** 2.1.3-beta.42 (PARI42 PR 5, D8): the notice a /login inside the session ends with: a Notification event whose kind is
 *  `auth_success` (Claude Code's own docs name it: "Authentication completes"). One value of that one field; any other kind of
 *  notification, and the same word in another event or of another shape, is not it. */
export function claudeSignInDone(event: Readonly<{ kind: string; payload: Readonly<Record<string, unknown>> }>): boolean {
  return event.kind === 'Notification' && event.payload.notification_type === 'auth_success'
}

/** Where a launch starts in the conversation.
 *  Restart and pick a conversation: `--resume` alone, Claude Code's
 *  own list of the folder's conversations. A reconnect: `--resume <id>` for
 *  the one the tab's own events and statuses named (core hands it only for the
 *  launch's own folder: resumesInItsFolder), so two tabs of one config in one
 *  folder each carry on with their own, as a local tab resumes by id. Never the
 *  newest one in the folder (2.1.3-beta.42, PARI42 PR 4, D4): with no id of
 *  Claude Code's own form known, the launch carries nothing and begins a new
 *  conversation, and core says so in the tab (remote-helper/conversation-word.ts).
 *  Any other launch: nothing (a new conversation). */
export function claudeRemoteResume(o: Pick<RemoteLaunchOptions, 'conversation' | 'reconnect' | 'pickConversation'>): string[] {
  if (o.pickConversation === true) return ['--resume']
  if (!o.reconnect) return []
  return typeof o.conversation === 'string' && CLAUDE_CONVERSATION_ID_RE.test(o.conversation) ? ['--resume', o.conversation] : []
}

/** The CLI's arguments: the config's effort, model, permission mode and extra
 *  arguments, as the usual SSH launch line gives them, the tab's name
 *  (2.1.3-beta.34, lane NS: remoteSessionNameArgs, in the form a Windows
 *  machine's launch line takes for `program`, its Claude Code, when
 *  `windowsHost`), and on a reconnect the
 *  conversation it carries on (claudeRemoteResume). Values are arguments (no
 *  shell parses them on the way). */
export function claudeRemoteArgs(o: RemoteLaunchOptions, windowsHost = false, program?: string): string[] {
  const args: string[] = []
  if (o.effortLevel) args.push('--effort', o.effortLevel)
  if (o.model) args.push('--model', o.model)
  if (o.permissionMode && o.permissionMode !== 'default') args.push('--permission-mode', o.permissionMode)
  args.push(...remoteSessionNameArgs(o.sessionName, windowsHost, program))
  args.push(...claudeRemoteResume(o))
  const extra = o.extraArgs?.trim()
  if (extra) args.push(...extra.split(/\s+/))
  return args
}

/** The CLI's own switches the config and the app's settings set, as the usual
 *  SSH launch sets them; on a host that is not Windows, the whole redraws too
 *  (CLAUDE_SYNC_OUTPUT_VAR). */
export function claudeRemoteEnv(o: RemoteLaunchOptions, windowsHost: boolean): Record<string, string> {
  const env: Record<string, string> = {}
  const settings = o.settings
  if (o.disableAutoMemory) env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  if (settings?.classicTerminalCopyPaste !== false) {
    env.CLAUDE_CODE_DISABLE_MOUSE = '1'
    env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = '1'
  }
  if (settings?.clickableQuestions !== true) env.CLAUDE_CODE_DISABLE_MOUSE_CLICKS = '1'
  if (settings?.disableBackgroundTasks !== false) env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS = '1'
  if (!windowsHost) env[CLAUDE_SYNC_OUTPUT_VAR] = CLAUDE_SYNC_OUTPUT_ON
  // 2.1.3-beta.20 section 3.1.7: the account's own folder on the host, when it is signed in there.
  // #862: under the name core gives it there, when it gives one.
  const configDir = remoteConfigDir(o)
  if (configDir) env[CLAUDE_CONFIG_VAR] = configDir
  return env
}

/** The variable that names Claude Code's config folder. */
export const CLAUDE_CONFIG_VAR = 'CLAUDE_CONFIG_DIR'

/** Set for every Claude Code the app starts in a tab whose terminal is not a Windows console: Claude Code then puts the
 *  synchronized-output marks (mode 2026) round each redraw, whether or not it knows the terminal, so the app's terminal draws
 *  a redraw whole and not piece by piece as it arrives. A Windows console sends the marks on ahead of the text they stand
 *  around, so there they would protect nothing. */
export const CLAUDE_SYNC_OUTPUT_VAR = 'CLAUDE_CODE_FORCE_SYNC_OUTPUT'
export const CLAUDE_SYNC_OUTPUT_ON = '1'

/** The variable that names the session to its hook and status commands, its tool server and the CLI's children (a local launch sets
 *  it to the tab's id, providers/claude/spawn.ts). */
export const CLAUDE_SESSION_ID_VAR = 'CLAUDE_MULTI_SESSION_ID'

/** The settings files Claude Code reads for a session, whose hooks the
 *  session's settings file carries first: the user's, then the session
 *  folder's project and local settings, then the checkout root's local
 *  settings (hooks/session-hooks-writer.ts resolveInheritedHooks reads the same
 *  four on this computer; the usual SSH setup reads them on the host). The
 *  user's own is read as Claude Code reads it, a link followed (a dotfiles
 *  link keeps its hooks); a project file only when it is no link and the host
 *  user's own, not open to others (remote-helper/scripts.ts ONE_READ). */
export const CLAUDE_HOST_READS: readonly RemoteHostRead[] = [
  { from: 'home', path: '.claude/settings.json' },
  { from: 'cwd', path: '.claude/settings.json' },
  { from: 'cwd', path: '.claude/settings.local.json' },
  { from: 'checkout', path: '.claude/settings.local.json' },
]

/** 2.1.3-beta.19 section 3: the account the host's
 *  Claude Code is signed in as, for the tab's status line and header: the
 *  one field the usual SSH status line reads on the host
 *  (statusline-gather.ts SHIM_GATHER_JS: `oauthAccount.emailAddress` of
 *  `~/.claude.json`), read through the session helper's field mode, never
 *  the file. Core reads it at every start of the tab, launch or attach. */
export const CLAUDE_ACCOUNT_FIELD: RemoteHostField = { file: '.claude.json', key: 'oauthAccount.emailAddress' }

/** 2.1.3-beta.20 section 3.1.6: the account field of a tab whose CLI runs in
 *  the account's own folder on the host: that folder's `.claude.json`, as a
 *  path under the home folder; the host's own (CLAUDE_ACCOUNT_FIELD) for one
 *  that runs on the host's own sign-in. None for a sign-in tab, or a folder
 *  that is not under the home folder the check read. */
export function claudeAccountField(o: RemoteLaunchOptions, m: RemoteLaunchMachine): RemoteHostField | null {
  if (o.signIn) return null
  if (!o.configDir) return CLAUDE_ACCOUNT_FIELD
  // 2.1.3-beta.30 (lane L8 part 2): on a Windows machine too, its folder
  // under the profile folder (the helper's field mode reads it there).
  const rel = underHostHome(m.home, o.configDir, m.flavour === 'windows')
  return rel !== null ? { file: `${rel}/${CLAUDE_ACCOUNT_FIELD.file}`, key: CLAUDE_ACCOUNT_FIELD.key } : null
}

/** Claude Code's keybindings file, in its config folder. */
export const CLAUDE_KEYBINDINGS_FILE = 'keybindings.json'
/** One name of a host read's path, as core's reads take it (remote-helper/
 *  session-files.ts hostReadProblem): a plain name, never `.` or `..`. */
const PLAIN_READ_NAME_RE = /^[A-Za-z0-9._-]{1,255}$/

/** 2.1.3-beta.21 (plan block 5.1): the host read of the keybindings file of
 *  the config folder the session's Claude Code uses: `~/.claude/` on the
 *  host's own sign-in, the account's own folder (`configDir`) as a path under
 *  the home folder for a tab on it. None for a sign-in, and none for a
 *  configDir that is not a folder of plain names under the home folder the
 *  check read (the key is then Ctrl+V, as when there is no file). */
export function claudeKeybindingsRead(o: RemoteLaunchOptions, m: RemoteLaunchMachine): RemoteHostRead | null {
  if (o.signIn) return null
  if (!o.configDir) return { from: 'home', path: `.claude/${CLAUDE_KEYBINDINGS_FILE}` }
  // 2.1.3-beta.30 (lane L8 part 2): a Windows machine's account folder too.
  const rel = underHostHome(m.home, o.configDir, m.flavour === 'windows')
  if (rel === null) return null
  const names = rel.split('/')
  if (rel === '' || rel.length > 1000 || names.length > 15 || names.some((n) => !PLAIN_READ_NAME_RE.test(n) || n === '.' || n === '..')) return null
  return { from: 'home', path: `${rel}/${CLAUDE_KEYBINDINGS_FILE}` }
}

/** The session's paste key (RemoteLaunch imagePasteKey) from what the host
 *  reads found: the keybindings file claudeKeybindingsRead names, its chord
 *  through the fixed table, read as Claude Code reads it on the machine's
 *  system: on Linux or macOS, whose default is Ctrl+V, and (2.1.3-beta.30,
 *  lane L8 part 2, step L8.3) on a Windows machine, whose default is Alt+V,
 *  as Claude Code's own on this computer's Windows (ADR-032). */
export function claudeRemotePasteKey(o: RemoteLaunchOptions, m: RemoteLaunchMachine, reads: readonly RemoteHostFile[]): PasteKey {
  const want = claudeKeybindingsRead(o, m)
  const text = want ? reads.find((r) => r.from === want.from && r.path === want.path)?.content ?? null : null
  return claudeImagePasteKey(m.flavour === 'windows' ? 'win32' : 'linux', text)
}

/** 2.1.3-beta.20 section 3: Claude Code's accounts on a host (RemoteAccounts):
 *  the machine's own sign-in is `~/.claude.json` and `~/.claude/.credentials.json`;
 *  an account folder's, its own `.claude.json` and `.credentials.json`
 *  (CLAUDE_CONFIG_DIR keeps both there). Its fields: the account
 *  (`oauthAccount.emailAddress`) and the plan, tier and expiry of its
 *  credentials, every one on the helper's field-mode list (helper/src/field.rs
 *  ALLOWED_KEYS), never a token. The folder links the shared folders and
 *  CLAUDE.md to `~/.claude`, and keeps settings.json as the sanitised copy. */
export const CLAUDE_REMOTE_ACCOUNTS: RemoteAccounts = Object.freeze({
  // 2.1.3-beta.25 plan phase 4: every folder there but a Codex account's (its registry id).
  owns: (folderName: string) => !isOpaqueId(folderName, 'account'),
  profiles: async () => (await import('../../account-profiles')).listProfiles(),
  files: {
    own: { identity: CLAUDE_ACCOUNT_FIELD.file, credentials: '.claude/.credentials.json' },
    folder: { identity: '.claude.json', credentials: '.credentials.json' },
  },
  keys: { identity: CLAUDE_ACCOUNT_FIELD.key, plan: 'claudeAiOauth.subscriptionType', tier: 'claudeAiOauth.rateLimitTier', expiresAt: 'claudeAiOauth.expiresAt' },
  links: { home: '.claude', folders: SHARED_DIR_NAMES, files: ['CLAUDE.md'] },
  configVar: CLAUDE_CONFIG_VAR,
  // #862: the folder's path has no .claude in it on a machine, and its saved results are reached through a link into ~/.claude.
  configLink: '.claude',
  firstRun: '.claude.json:hasCompletedOnboarding',
  signOut: { program: 'claude', args: ['auth', 'logout'] },
  settings: CLAUDE_SETTINGS,
})

/** The CLI's own sign-in, in the words claude-cli-auth.ts claudeAuthCommand
 *  gives a sign-in on this computer: `claude auth login --<method>`, the
 *  account's own method (2.1.3-beta.20 fix round, MINOR-5: a Claude
 *  subscription, the Anthropic Console or single sign-on; the default for
 *  one never told otherwise, and for anything that is not one of the CLI's
 *  choices), with `--email` for an address-shaped email, so the sign-in page
 *  asks for that account. */
export function claudeSignInArgs(email: string | undefined, method?: string): string[] {
  const args = ['auth', 'login', `--${isCliAuthMethod(method) ? method : DEFAULT_CLI_AUTH_METHOD}`]
  if (email && /^[^\s"'`;&|<>$()\\]+@[^\s"'`;&|<>$()\\]+$/.test(email) && email.length <= 254) args.push('--email', email)
  return args
}

/** 2.1.3-beta.19 section 3: the weekly bars and extra usage of a tab whose
 *  account field named an account this computer holds: its Claude Code
 *  account profiles (account-profiles.ts listProfiles) and the Account usage
 *  page's figure for one (usage/account-usage.ts accountUsageNow: what main
 *  holds, never a request or a token renewal). Both load
 *  when first asked, so this file still loads in plain Node. One object for
 *  every start, so one reading serves every tab on an account.
 *
 *  The tab is a session open on that account,
 *  so the Account usage page counts it In use and the background check never
 *  reads it (noteHelperTabSession), and the 5-hour and weekly windows its
 *  frames report are its live reading (recordHelperTabUsage). */
const CLAUDE_ACCOUNT_USAGE: RemoteAccountUsage = Object.freeze({
  profiles: async () => (await import('../../account-profiles')).listProfiles(),
  usage: async (profileId: string) => (await import('../../usage/account-usage')).accountUsageNow(profileId),
  // An idle account's reading main holds is Anthropic's figure for the
  // account on every machine: shown, each window past its reset with no
  // figure (No reading since reset, never 0%).
  staleReadingShown: true,
  tabSession: async (tabId: string, profileId: string | null) => { (await import('../../usage/account-usage')).noteHelperTabSession(tabId, profileId) },
  tabReading: async (tabId: string, profileId: string, buckets: UsageBucket[]) => { (await import('../../usage/account-usage')).recordHelperTabUsage(tabId, profileId, buckets) },
  // PARI42 PR 8: the copy the machine's Claude Code keeps, filed with its own time; no status of the tab's.
  tabCopy: async (tabId: string, profileId: string, reading: { buckets: UsageBucket[]; credits?: CreditsInfo; at: number }) => { (await import('../../usage/account-usage')).recordHelperTabCopy(tabId, profileId, reading) },
  // PARI42 D18: with the app's status line off the tab is sent none and holds nothing; from its first status it holds the account.
  tabStatus: async (tabId: string) => { (await import('../../usage/account-usage')).noteHelperTabStatus(tabId) },
})

/** The `hooks` of one settings file's text, keeping only array-valued events;
 *  nothing for a file not read, not JSON, or of another shape. Data only:
 *  nothing in it is run here. */
export function hooksOfSettingsText(text: string | null): Record<string, unknown[]> {
  const hooks = settingsObjectOf(text).hooks
  const out: Record<string, unknown[]> = {}
  if (hooks && typeof hooks === 'object' && !Array.isArray(hooks)) {
    for (const [event, arr] of Object.entries(hooks as Record<string, unknown>)) {
      if (Array.isArray(arr)) out[event] = arr.slice()
    }
  }
  return out
}

/** The session's settings file: the host user's own settings (the `home`
 *  read, ~/.claude/settings.json) less mcpServers (the usual SSH setup, deleted
 *  in 2.1.3-beta.40, copied them the same way), then over them the status line, the helper's status mode, and the hooks,
 *  the host's own (in `reads`' order) then the helper's hook mode for the events,
 *  identical entries dropped. Claude Code reads some keys differently
 *  by source: a top-level effortLevel in the user's own settings is a
 *  legacy effort it applies to some models only, while in a --settings file it
 *  is the session's effort (2.1.3-beta.18 fix round, item 2: without the copy
 *  a helper tab ran at the model's default effort, today's SSH tab at the
 *  user's). Throws when the helper's path or store cannot be put in a command
 *  safely: the tab then starts nothing and says why. `claudeVersion`
 *  (2.1.3-beta.40, OPT40 PR 8): the host's Claude Code version as its record
 *  says it (never a question to the host), null or absent when it does not:
 *  at HOOK_ARGS_MIN_CLAUDE or later the app's hook entries start the helper from a program
 *  and its arguments with no shell (helperHookEntry), otherwise the command
 *  string; the status line is the command string either way. `account` (2.1.3-beta.20
 *  section 3.1.7): the tab runs in an account's own folder, so the user's
 *  settings are its sanitised copy (CLAUDE_SETTINGS), as that
 *  folder's settings.json is: a --settings file must not carry back what the
 *  copy leaves out.
 *
 *  2.1.3-beta.42 (lane PARI42, PR 6; D17, D18, D44): the object is built by the one function a local session's file is
 *  (hooks/session-settings.ts sessionSettings), so the three things the app sets over the user's own settings reach both:
 *  workflows off, the app's status line (which the app's switch turns off, when the user's own stays: the helper's status mode is
 *  then not set, and the tab loses the same things a local one does: the context, the cost, the model and the 5-hour and weekly
 *  figures; its conversation comes from the hook events, which stay), and the three canvas read tools allowed without a question
 *  (only while the app serves its tools to the session; Ask Conductor's extra entry is a local session's and never goes to a
 *  machine). What differs is the status line's command and that list, handed in as values (`app`, claudeRemoteSettingsApp). */
export function claudeRemoteSettings(helper: RemoteHelperCommands, reads: readonly RemoteHostFile[], account = false, claudeVersion?: string | null, app: ClaudeRemoteSettingsApp = {}): Record<string, unknown> {
  const target = { helperPath: helper.helperPath, store: helper.store, sid: helper.sid, launcher: claudeRemoteHookLauncher(helper) }
  const statusCommand = helperStatusCommand(target)
  // The events the app takes, as buildHelperHooksBlock gives a held session on this computer.
  const own = helperHooksBlockFor(target, claudeHookKinds(HELPER_HOOK_KINDS, claudeVersion), claudeVersion)
  if (statusCommand === null || own === null) throw new Error('the session helper\'s path on the host cannot be put in a status line or hook command safely')
  // Only the settings files' hooks (2.1.3-beta.21: the keybindings read is no settings file).
  const settingsReads = reads.filter((r) => CLAUDE_HOST_READS.some((s) => s.from === r.from && s.path === r.path))
  const hooks = concatHookMaps(...settingsReads.map((r) => hooksOfSettingsText(r.content)), own)
  const home = CLAUDE_HOST_READS[0]
  const userRead = reads.find((r) => r.from === home.from && r.path === home.path)?.content ?? null
  const user = { ...(account ? accountUserSettings(CLAUDE_SETTINGS, userRead) : settingsObjectOf(userRead)) }
  delete user.mcpServers
  const sesCfg = sessionSettings(user, {
    workflowsOff: app.workflowsOff === true,
    statusLine: app.statusLine === false ? undefined : { type: 'command', command: statusCommand },
    allowTools: app.tools === true ? CANVAS_TOOL_PERMISSIONS : [],
  })
  return { ...sesCfg, hooks }
}

/** What of the app's own settings the machine's session settings take (D17, D18, D44), each as the local launch takes it. */
export interface ClaudeRemoteSettingsApp {
  /** The app's workflows switch is on (settings.disableClaudeWorkflows): the session's settings turn Claude Code's workflows off. */
  readonly workflowsOff?: boolean
  /** The app's status line is on (settings.statusLineEnabled, absent means on). False: the user's own status line stays. Absent: on. */
  readonly statusLine?: boolean
  /** The app serves its tools to the session (RemoteLaunchOptions.tools): the canvas read tools are allowed without a question. */
  readonly tools?: boolean
}

/** The app's three settings from a launch's options, as the local launch reads them from the app's saved settings
 *  (providers/claude/local-launch.ts): the workflows switch (truthy), the status line's switch (on unless it is false), and
 *  whether the app serves its tools. */
export function claudeRemoteSettingsApp(o: Pick<RemoteLaunchOptions, 'settings' | 'tools'>): ClaudeRemoteSettingsApp {
  return { workflowsOff: !!o.settings?.disableClaudeWorkflows, statusLine: o.settings?.statusLineEnabled !== false, tools: o.tools }
}

/** The Claude Code version the host's record says, for a launch from a host's own
 *  record (remote-helper/machines.ts RemoteMachineRecord `claudeVersion`: the
 *  last Check's read of its CLI), and null for one a container tab runs from
 *  (`container` is set only on that record: the Claude Code there is the
 *  container's own, which the host's read does not name). */
export function claudeRemoteHostVersion(m: RemoteLaunchMachine & { readonly claudeVersion?: string; readonly container?: unknown }): string | null {
  return m.container === undefined && typeof m.claudeVersion === 'string' ? m.claudeVersion : null
}

/** 2.1.3-beta.30 (plan step L6.3; L5's hand-off 2): what Claude Code on the
 *  host runs the session's status line and hook commands with, by the
 *  helper's path its machine's record gives (core's remoteHelperCommands): a
 *  Windows drive path through Git for Windows' bash, as Claude Code on
 *  Windows runs them and as the local Windows launch writes them
 *  (session-helper/manager.ts), so a Windows machine's helper path is taken,
 *  not refused; any other path through /bin/sh, as before. The one rule of
 *  hooks/helper-hook-commands.ts (hostHookLauncher), which the other remote
 *  launch asks too. */
export function claudeRemoteHookLauncher(helper: Pick<RemoteHelperCommands, 'helperPath'>): HookLauncher {
  return hostHookLauncher(helper.helperPath)
}

/** The session's tool config: the `conductor` server is the helper's relay
 *  (the same entry hooks/per-session-settings.ts relayConductorEntry gives a
 *  held session on this computer), so the tools' name and the tools a
 *  session is allowed are unchanged. */
export function claudeRemoteMcp(helper: RemoteHelperCommands): Record<string, unknown> {
  return { mcpServers: { conductor: { type: 'stdio', command: helper.helperPath, args: ['mcp', '--store', helper.store, '--session', helper.sid] } } }
}

/**
 * What of a status the app keeps (docs/remote/helper-protocol.md, payload
 * allow-lists, version 1, Claude Code): the model's id and name; the context
 * used, its size and percentage; the cost and duration totals and the lines
 * changed; the CLI's version; the remote CLI session id; the remote paths
 * (display text only); and, beside them, the five-hour and seven-day usage
 * figures and their resets; and (2.1.3-beta.34, lane NS) the session's name,
 * which a /rename there changes. Everything else is dropped first. The remote
 * CLI session id reaches the tab only as the conversation's key
 * (claudeRemoteStatusLine conversationId).
 */
export const CLAUDE_STATUS_KEEP: readonly string[] = [
  'model.id', 'model.display_name',
  'context_window.used_percentage', 'context_window.remaining_percentage', 'context_window.context_window_size',
  'context_window.current_usage.input_tokens', 'context_window.current_usage.output_tokens',
  'context_window.current_usage.cache_creation_input_tokens', 'context_window.current_usage.cache_read_input_tokens',
  'cost.total_cost_usd', 'cost.total_duration_ms', 'cost.total_lines_added', 'cost.total_lines_removed',
  'version', 'session_id', 'cwd', 'transcript_path', 'workspace.current_dir', 'workspace.project_dir',
  'rate_limits.five_hour.used_percentage', 'rate_limits.five_hour.resets_at',
  'rate_limits.seven_day.used_percentage', 'rate_limits.seven_day.resets_at',
  // 2.1.3-beta.34 (lane NS): the session's name, for a /rename the tab takes.
  'session_name',
  // 2.1.3-beta.42 (PARI42 PR 6, D14, D42): the effort level and the fast mode, from every status as the local line takes them.
  'effort.level', 'fast_mode',
]

/**
 * What of a hook event the app keeps (the same section): the hook's name,
 * the remote CLI session id, the notification's text and kind, the tool's
 * name; the transcript path and agent id as display text, which the canvas
 * marker queue and the background-context rule compare; the agent's kind, of
 * which the window is told only whether it is a workflow's (hook-types.ts
 * hookEventSignal), so a workflow counts as one; the effort level the status
 * strip shows; a StopFailure's error words, which the Watchdog reads;
 * a SessionStart's source; and for Needs you (#861) a call's id and the kinds
 * and ids of the background work an end lists (an agent's own end lists that
 * agent too, which its id tells apart), never what it does. Prompts, tool
 * inputs and results are dropped.
 */
export const CLAUDE_HOOK_KEEP: readonly string[] = [
  'hook_event_name', 'session_id', 'message', 'notification_type', 'tool_name',
  'transcript_path', 'agent_id', 'agent_type', 'effort.level', 'error', 'reason', 'error_type', 'source',
  'tool_use_id', 'background_tasks[].type', 'background_tasks[].id',
]

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
/** A name as display text: a string's first 128 characters (code points),
 *  so at most 256 UTF-16 units, inside the watcher's bound on a status
 *  string (session-signals/status-post.ts STATUS_STRING_MAX), which drops a longer
 *  value whole. */
const nameText = (v: unknown): string | undefined => {
  const s = str(v)
  return s === undefined ? undefined : Array.from(s).slice(0, 128).join('')
}
/** A reset time as the status line shims give it: epoch seconds made ISO, a string as it is. */
const resetsAt = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? new Date(v * 1000).toISOString() : typeof v === 'string' ? v : '')

/**
 * The tab's status line from one status, already cut to CLAUDE_STATUS_KEEP:
 * the fields the usual SSH status line shim built (deleted in 2.1.3-beta.40),
 * with the model's id beside its name as the local bridge
 * gives it, and (2.1.3-beta.34, lane NS) the session's name and the
 * conversation's id. No transcript path, no account label, no usage buckets and no
 * extra usage: a remote path is display text, never the transcript binder's;
 * the label comes from the account field read at the tab's start
 * (CLAUDE_ACCOUNT_FIELD), and the per-model weekly buckets and extra usage
 * from this computer's own usage read of that account, never from the host
 * (2.1.3-beta.19 section 3: session-signals/helper-status.ts
 * setHelperAccount). Null when the status holds nothing to show.
 */
export function claudeRemoteStatusLine(payload: Readonly<Record<string, unknown>>): RemoteStatusLine | null {
  const m = obj(payload.model)
  const cw = obj(payload.context_window)
  const u = obj(cw.current_usage)
  const cost = obj(payload.cost)
  const rl = obj(payload.rate_limits)
  const effort = obj(payload.effort)
  const input = (num(u.input_tokens) ?? 0) + (num(u.cache_creation_input_tokens) ?? 0) + (num(u.cache_read_input_tokens) ?? 0)
  const s: RemoteStatusLine = {
    model: str(m.display_name) ?? str(m.id),
    modelId: str(m.id),
    // 2.1.3-beta.42 (PARI42 PR 6, D14, D42): as the local line takes them (statusline.ts), from untrusted input: a short plain word, a boolean.
    effortLevel: effortWord(effort.level),
    fastMode: typeof payload.fast_mode === 'boolean' ? payload.fast_mode : undefined,
    contextUsedPercent: num(cw.used_percentage),
    contextRemainingPercent: num(cw.remaining_percentage),
    contextWindowSize: num(cw.context_window_size),
    inputTokens: input || undefined,
    outputTokens: num(u.output_tokens),
    costUsd: num(cost.total_cost_usd),
    totalDurationMs: num(cost.total_duration_ms),
    linesAdded: num(cost.total_lines_added),
    linesRemoved: num(cost.total_lines_removed),
    // 2.1.3-beta.34 (lane NS): the session's name as Claude Code reports it
    // (display text; the renderer cleans and cuts it before a tab takes it),
    // its first 128 characters, inside the watcher's bound on a status string.
    sessionName: nameText(payload.session_name),
    // 2.1.3-beta.34 (lane NS, review finding 1): the conversation the status
    // is from (`session_id`, Claude Code's own id shape only), which a
    // /clear or a /resume there changes. The status carries no transcript
    // path from the host (above), so it is how the renderer's name pickup
    // tells one conversation from the next (sessionNamePickup.ts): only a
    // key there, never a route (the tab's own id stays sessionId).
    conversationId: typeof payload.session_id === 'string' && CLAUDE_CONVERSATION_ID_RE.test(payload.session_id) ? payload.session_id : undefined,
  }
  const five = num(obj(rl.five_hour).used_percentage)
  if (five !== undefined) {
    s.rateLimitCurrent = Math.round(five)
    s.rateLimitCurrentResets = resetsAt(obj(rl.five_hour).resets_at)
  }
  const seven = num(obj(rl.seven_day).used_percentage)
  if (seven !== undefined) {
    s.rateLimitWeekly = Math.round(seven)
    s.rateLimitWeeklyResets = resetsAt(obj(rl.seven_day).resets_at)
  }
  for (const k of Object.keys(s) as Array<keyof RemoteStatusLine>) if (s[k] === undefined) delete s[k]
  return Object.keys(s).length > 0 ? s : null
}

/** The CLI's arguments for the session's files. 2.1.3-beta.30 (plan step
 *  L6.3): named by the session folder's own separator, `\` in a Windows
 *  machine's folder (a drive path, core's remoteHelperCommands), as Claude
 *  Code on Windows takes a path. */
function sessionFileArgs(helper: RemoteHelperCommands, tools: boolean): string[] {
  const at = (name: string): string => (/^[A-Za-z]:\\/.test(helper.folder)
    ? `${helper.folder.replace(/\\+$/, '')}\\${name}`
    : `${helper.folder.replace(/\/+$/, '')}/${name}`)
  // 2.1.3-beta.42 (PARI42 PR 6, D45): the canvas and browser skills, from the plugin's tree in the session's own folder (the
  // `plugin` script made it from the files below), while the app serves its tools: the skills drive them.
  return ['--settings', at(REMOTE_SETTINGS_FILE), ...(tools ? ['--mcp-config', at(REMOTE_MCP_FILE), '--plugin-dir', at(REMOTE_PLUGIN_FOLDER)] : [])]
}

/** 2.1.3-beta.20 section 3.1.4: a sign-in tab's launch: the CLI's own sign-in
 *  in the account's folder (its CLAUDE_CONFIG_DIR, from claudeRemoteEnv),
 *  with no session files and nothing kept of a status or hook event. Throws
 *  for a sign-in with no account folder: it would sign in the host's own. */
function claudeSignInLaunch(o: RemoteLaunchOptions, m: RemoteLaunchMachine): RemoteLaunch {
  if (!o.configDir) throw new Error('a sign-in on the host needs the account\'s own folder there')
  return { program: claudeRemoteProgram(m), args: claudeSignInArgs(o.signIn?.email, o.signIn?.method), env: claudeRemoteEnv(o, m.flavour === 'windows'), files: [], statusKeep: [], hookKeep: [] }
}

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 and D6): a
 * restart with an update waiting on another machine runs Claude Code's own
 * updater there first, `<its path> update` (its own release channel), so the
 * update is really applied, whatever Claude Code had installed by itself.
 * The path is the one its machine's last Check found, the one its tabs run;
 * no version is passed: Claude Code's updater picks its own. Refused, with
 * its state, for a machine whose Check found no Claude Code.
 */
export function claudeRemoteUpdateArgv(m: Pick<RemoteLaunchMachine, 'claudePath' | 'flavour'>): readonly string[] | { refused: string } {
  try {
    return [claudeRemoteProgram(m), 'update']
  } catch {
    return { refused: 'Not found' }
  }
}

/** 2.1.3-beta.43 (PARI42 PR 9, scope 5.6): the arguments of the run that renews the copy Claude Code saves of its limits
 *  (`cachedUsageUtilization`): `/usage` printed once, no model call, no conversation kept, no hook, tool or MCP server, and
 *  `--setting-sources` with an empty value, without which each run writes the synced skills and plugins again. Never `--bare`:
 *  it does not use the claude.ai sign-in, so it answers with no figure. */
const CLAUDE_USAGE_RUN_ARGS: readonly string[] = ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--tools', '']

export const claudeRemoteLaunch: ProviderRemoteLaunch = {
  updateArgv: (m: RemoteLaunchMachine) => claudeRemoteUpdateArgv(m),
  hostReads: (o: RemoteLaunchOptions, m: RemoteLaunchMachine) => {
    if (o.signIn) return []
    // 2.1.3-beta.21: then the keybindings file of the folder the CLI uses, for its paste key.
    const keys = claudeKeybindingsRead(o, m)
    // Then, for a tab on a chosen account, the project's settings files as Claude Code reads them there.
    return [...CLAUDE_HOST_READS, ...(keys ? [keys] : []), ...claudeProjectCheckReads(o, m)]
  },
  // Its hook events name its conversation,
  // which a reconnect resumes by id, in the folder it ran in.
  conversationOf: claudeRemoteConversation,
  // 2.1.3-beta.42 (PARI42 PR 4, D4): and its status line names it once a turn has been, so a tab whose hook events were never heard still
  // carries on by id; a SessionStart at a start or a /clear is a conversation with no turn yet.
  conversationOfStatus: claudeRemoteStatusConversation,
  resumeArgs: claudeRemoteResume,
  emptyConversationOf: claudeRemoteEmptyConversation,
  // A /login inside the session ends with its notice, and the tab takes the account the machine then names.
  signInDone: claudeSignInDone,
  resumesInItsFolder: true,
  // A switch that carried the conversation carries its
  // workflow journals to the id Claude Code goes on under there.
  companionHome: '.claude',
  // A switch keeps the account's MCP servers there too: each sign-in's own file.
  mcpServersFile: '.claude.json',
  accountField: claudeAccountField,
  // PARI42 PR 8: the account field's file is where Claude Code keeps its last /usage answer (cachedUsageUtilization).
  limitsCopyFile: (o, m) => claudeAccountField(o, m)?.file ?? null,
  // PARI42 PR 9: and renews it by itself, as the session's program, sign-in folder and variables; a sign-in tab runs none.
  limitsReading: (o, m, helper) => (o.signIn ? null : {
    program: claudeRemoteProgram(m),
    args: [...CLAUDE_USAGE_RUN_ARGS],
    env: { ...claudeRemoteEnv(o, m.flavour === 'windows'), [CLAUDE_SESSION_ID_VAR]: helper.sid },
    minimumVersion: CLAUDE_MIN_MANAGED_CLI_VERSION,
    // Its status line says which version runs there, as `version`; from untrusted input, three short numbers or nothing.
    versionOf: (status) => (typeof status.version === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(status.version) ? status.version : null),
    // The usage service this computer asks too: a rate limit it is under pauses the machine's run.
    paused: async () => {
      const { USAGE_HOST, usageHostPauses } = await import('../../usage/usage-rate-limit')
      return usageHostPauses.pausedUntil(USAGE_HOST) !== null
    },
  }),
  accountUsage: () => CLAUDE_ACCOUNT_USAGE,
  accounts: () => CLAUDE_REMOTE_ACCOUNTS,
  setupToken: CLAUDE_SETUP_TOKEN,
  // 2.1.3-beta.21: a Claude Code tab asks for a review
  // on its machine, run there.
  reviewsOnMachine: true,
  // 2.1.3-beta.42 (PARI42 PR 6, D47): Claude Code reads the app's tools again when told they may have changed (probe P20).
  listsToolsAgain: true,
  launch: (o: RemoteLaunchOptions, m: RemoteLaunchMachine & { readonly claudeVersion?: string; readonly container?: unknown }, helper: RemoteHelperCommands, reads: readonly RemoteHostFile[]): RemoteLaunch => {
    // A start whose project settings would send the account's requests elsewhere starts nothing, as on this computer.
    const refusal = claudeProjectRefusal(o, m, reads)
    if (refusal !== null) throw new Error(refusal)
    return o.signIn ? claudeSignInLaunch(o, m) : {
      program: claudeRemoteProgram(m),
      args: [...sessionFileArgs(helper, o.tools), ...claudeRemoteArgs(o, m.flavour === 'windows', claudeRemoteProgram(m))],
      // 2.1.3-beta.42 (PARI42 PR 6, D46): the session's id, as a local launch sets it: the helper's own for the tab, which its
      // hook, status and tool commands name it by.
      env: { ...claudeRemoteEnv(o, m.flavour === 'windows'), [CLAUDE_SESSION_ID_VAR]: helper.sid },
      files: [
        { name: REMOTE_SETTINGS_FILE, content: `${JSON.stringify(claudeRemoteSettings(helper, reads, !!o.configDir, claudeRemoteHostVersion(m), claudeRemoteSettingsApp(o)), null, 2)}\n` },
        ...(o.tools ? [{ name: REMOTE_MCP_FILE, content: `${JSON.stringify(claudeRemoteMcp(helper), null, 2)}\n` }, ...pluginFlatFiles('text', o.skillsOff)] : []),
      ],
      ...(o.tools ? { pluginFiles: true } : {}),
      statusKeep: CLAUDE_STATUS_KEEP,
      hookKeep: CLAUDE_HOOK_KEEP,
      // The session's transcripts, and the files beside them, by the events that name them.
      conversationFiles: { named: ['transcript_path', 'agent_transcript_path'], beside: true, format: 'claude-jsonl' },
      // Lane MACP41: how it reads a picture, for a holder that offers `picture` (every system's).
      pictures: 'programs',
      imagePasteKey: claudeRemotePasteKey(o, m, reads),
    }
  },
  statusLine: claudeRemoteStatusLine,
}
