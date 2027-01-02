// Codex's launch of a session on another machine through the session helper
// there (2.1.3-beta.25 plan phase 2), beside Claude Code's
// (providers/claude/remote-launch.ts). Core asks it by the tab's provider id
// (remote-helper/index.ts) and keeps ssh, routing, the login shell's `-il`
// wrapper, the host account's variables, LANG, TERM and COLORFGBG; this names
// Codex's program, arguments and variables and nothing else.
//
// - The program: where the machine's last Check found Codex, by the login
//   shell's `-il` lookup (else the exec's PATH), and only a version this app
//   runs (cli-contract.ts: older than the oldest is refused, a version that
//   did not read is refused, a newer one is warned about elsewhere and runs).
// - The arguments: the launch on this computer's (spawn.ts buildCodexSpawn)
//   less its Windows shapes (no cmd.exe line, no resume list run by node, no
//   Ask Conductor), from the same code (session-flags.ts): the model and
//   effort, the sandbox and approval policy, the `conductor` tool server as
//   the helper's relay where the app serves its tools (the entries a held
//   session on this computer takes, held-tool-launch.ts), the tool timeout
//   and the tools each preset runs without asking, the hooks, the daemon
//   switch and the user's own extra arguments. Exact resume, as here:
//   `resume <id>` first, for the conversation the tab's own hook events
//   named (core keeps it across a Restart: RemoteLaunchOptions.conversation);
//   a reconnect with none known begins a new one and says so (2.1.3-beta.42:
//   never `resume --last`, the newest one there). A Restart
//   and pick a conversation opens Codex's own list there (`resume` alone),
//   never the conversation the tab was on: the list the resume picker shows
//   here is a program of this computer's, which does not run there.
// - The hooks: Codex runs the helper's hook mode for its six events, by the
//   helper's path alone, its store and session in the CLI's environment
//   (helperHookCommandFromEnv), so the command is the same for every tab on
//   that machine and Codex's one review of a hook command (hooks.ts) holds
//   from one tab to the next. The launch names those six kinds
//   (`hookKinds`, CODEX_HOOK_EVENTS, as a held session on this computer
//   declares them), so the holder there takes them and the tab's
//   connections report them: Codex's PermissionRequest among them, which
//   raises the tab's attention mark as it does here. On a Windows machine
//   the command and the store take its drive paths, the command in the form
//   of the launcher Claude Code's launch picks there (hostHookLauncher),
//   which PowerShell, where Codex runs it, reads alike (2.1.3-beta.30, plan
//   step L6.3).
// - The session's one file on the host (CODEX_REMOTE_LAUNCH_FILE): the
//   helper commands its CLI runs. Nothing reads it; it is there so a Check
//   keeps the helper copy those commands name while the session is kept
//   (remote-helper/scripts.ts SWEEP_EARLIER_HELPERS keeps an earlier copy that
//   a kept session's folder names), as Claude Code's settings.json does.
// - What of a hook event the app keeps (2.1.3-beta.25 plan phase 3,
//   ./remote-status.ts): its kind, Codex's conversation id (the resume
//   above), and the turn, tool and call ids the attention mark reads, each of
//   its own shape. The status line: the hook mode, at each of Codex's hook
//   events, also reads Codex's one session file for the conversation (whole at
//   a session's start, a prompt and a Stop, else its last 512 KiB) and posts
//   its numbers and labels (CODEX_STATUS_FROM_ENV,
//   helper/src/codex_status.rs), cut to CODEX_REMOTE_STATUS_KEEP. The account
//   label (the field mode's read of the email claim in Codex's own sign-in
//   file there: codexAccountField), the bars of its limits by model (this
//   computer's current reading of the tab's account, else the machine's own
//   five-hour and weekly figures: codexAccountUsage) and image paste (the
//   session's data-control socket, from lane MACP41 asked by `pictures:
//   'clipboard'`, Ctrl+V) are plan phase 5's.
// - Its account (2.1.3-beta.25 plan phase 4): as Claude
//   Code's accounts on a machine since 2.1.3-beta.20. A tab whose Codex
//   account (its registry id, `providerAccountId`) is signed in on the
//   machine runs with that account's own folder there,
//   `~/.aicc/accounts/<account id>/`, as CODEX_HOME (core binds it and makes
//   the folder: remote-helper/host-accounts.ts); a config with no account
//   runs on the machine's own Codex sign-in (`~/.codex`). A sign-in tab
//   (`signIn`) runs Codex's own device sign-in in that folder instead of a
//   session (`codex login --device-auth`: a code to approve in a browser
//   anywhere), so nothing is copied between machines. The package's remote
//   accounts (CODEX_REMOTE_ACCOUNTS) name the rest: the sign-in's file and
//   the claims of it a Check reads (the email, plan and expiry of its ID
//   token, through the session helper's field mode, never a token), the
//   folder's links into `~/.codex` (its conversations, prompts, skills and
//   AGENTS.md, so a Switch Account carries a conversation), and `codex
//   logout`. The folder's config.toml is Codex's own file: a start on the
//   account composes that machine's `~/.codex/config.toml` into it
//   (`settings`, ADR-068), the account's own value always winning.
//
// Pure, with no import that reaches Electron: core asks this launch under
// plain Node too (tests/live/remote-helper-device.live.ts).
import { helperHookCommandForPowerShell, helperHookCommandFromEnv, hostHookLauncher } from '../../hooks/helper-hook-commands'
import { HOOK_MODE_ENV, SID_RE } from '../../session-helper/protocol'
import { codexExtraArgsProblem, codexExtraArgWords } from '../../../shared/extra-args'
import { remoteConfigDir } from '../remote-config-dir'
import { codexOverSshEnv } from './over-ssh-env'
import { CODEX_PLAN_COMMAND } from './permissions'
import { CODEX_MIN_SUPPORTED_VERSION, classifyCodexVersion, codexSignInEmail } from './cli-contract'
import { CODEX_HOOK_EVENTS, codexHookConfigArgs } from './hooks'
import { CODEX_CONVERSATION_ID_RE } from './rollout-lookup'
import { codexConductorToolFlags, codexDaemonAutoStartOffArgs, codexLeadingFlags, codexRelayEntries, codexResumeRights, codexWindowsSandboxChoice, type CodexWindowsSandboxFacts } from './session-flags'
import { CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_STATUS_KEEP, codexRemoteHookFields, codexRemoteStatusLine } from './remote-status'
import { CODEX_NO_CLAIM_DEADLINE_MS } from './no-reading-deadline'
import { HELPER_SIGN_IN_METHOD_KEY } from '../../../shared/helper-limits'
import { isOpaqueId } from '../../../shared/providers/ids'
import { CODEX_INSTRUCTIONS } from './settings'
import { underHostHome } from '../../../shared/account-folder'
import type { AccountUsage, UsageBucket } from '../../../shared/usage-types'
import { helperFrameMayBeFiled } from '../../usage/helper-frame-check'
import { CHECKED_WINDOW_KEYS } from '../../usage/reset-agreement'
import { allowanceOfFrame, codexCheckedWindows } from './rate-limits'
import type { TabUsageSession } from '../core'
import { codexImagePasteKey } from './clipboard-paste'
import { remoteCliNotFoundWhere } from '../types'
import { codexRemoteUpdateArgv } from './install-recipes'
import { CODEX_SETTINGS } from './settings'
import { PLUGIN_SKILLS, pluginFlatFiles, STAGED_SKILL_MARK_TEXT } from '../../canvas/canvas-plugin-text'
import type { ProviderRemoteLaunch, RemoteAccountUsage, RemoteAccounts, RemoteHelperCommands, RemoteHostField, RemoteLaunch, RemoteLaunchMachine, RemoteLaunchOptions } from '../types'

export { CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_STATUS_KEEP } from './remote-status'

/** 2.1.3-beta.25 plan phase 3: the variable that has the helper's hook mode
 *  post the session's status after each event, from Codex's session file
 *  (helper/src/codex_status.rs STATUS_FROM_ENV, and its one value). */
export const CODEX_STATUS_FROM_ENV = { name: 'AICC_HELPER_STATUS_FROM', value: 'codex-session-file' } as const

/** The session's one file in its own folder on the host (see the top of this file). */
export const CODEX_REMOTE_LAUNCH_FILE = 'codex-launch.json'

/** A control character anywhere (C0, DEL, C1). */
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/

/** The Codex the launch starts on machine `m`: the path its last Check
 *  found, of a version this app runs. Throws, saying why and what mends it,
 *  for a machine whose Check found none, whose Codex's version did not read,
 *  or whose Codex is older than the oldest this app runs. 2.1.3-beta.30
 *  (L5's hand-off 3): on a Windows machine the path is a drive path, and
 *  the sentence names where its Check looked there (remoteCliNotFoundWhere). */
export function codexRemoteProgram(m: RemoteLaunchMachine): string {
  const found = m.codex
  const absolute = (p: string): boolean => (m.flavour === 'windows' ? /^[A-Za-z]:\\/.test(p) : p.startsWith('/'))
  if (!found || typeof found.path !== 'string' || !absolute(found.path) || CONTROL_RE.test(found.path)) {
    throw new Error(`Codex was not found on its machine at its last Check (${remoteCliNotFoundWhere(m)}); install Codex there`)
  }
  if (found.version === null) throw new Error('the version of Codex on its machine did not read at its last Check')
  const compat = classifyCodexVersion(found.version)
  if (compat === 'unknown') throw new Error('the version of Codex on its machine did not read at its last Check')
  if (compat === 'too-old') throw new Error(`Codex ${found.version} on its machine is older than this app runs (${CODEX_MIN_SUPPORTED_VERSION} or later); update Codex there`)
  return found.path
}

/** Where the launch starts in the conversation: `resume` alone (Codex's own
 *  list of conversations) when the user asked to pick one, `resume <id>` for
 *  the one the tab's hook events named (an id of Codex's own shape only),
 *  nothing otherwise. Never `resume --last`, the newest one (2.1.3-beta.42,
 *  PARI42 PR 4, D4): a reconnect with none known begins a new conversation, and
 *  core says so in the tab (remote-helper/conversation-word.ts). */
export function codexRemoteResume(o: Pick<RemoteLaunchOptions, 'conversation' | 'reconnect' | 'pickConversation'>): string[] {
  if (o.pickConversation === true) return ['resume']
  if (typeof o.conversation === 'string' && CODEX_CONVERSATION_ID_RE.test(o.conversation)) return ['resume', o.conversation]
  return []
}

/** The CLI's arguments on the host (see the top of this file for what each
 *  is and why). Throws when the config names no Codex options, its extra
 *  arguments are refused, or the helper's path cannot be put in a hook
 *  command safely. */
export function codexRemoteArgs(o: RemoteLaunchOptions, helper: RemoteHelperCommands, m?: Pick<RemoteLaunchMachine, 'flavour' | 'codex'>): string[] {
  const co = o.codexOptions
  if (!co) throw new Error('a Codex session needs its config\'s Codex options')
  // CXSB (2.1.3-beta.35, Part 5.1): the Windows sandbox, by the rule a
  // launch on this computer takes, from the same function.
  const flags = codexLeadingFlags(co, { choice: codexWindowsSandboxChoice(codexRemoteSandboxFacts(m)) })
  if (o.tools) {
    // The session helper's relay in place of the loopback address, its
    // credential variable and the switch on (as a held session's launch).
    flags.push(...codexRelayEntries(helper))
    flags.push(...codexConductorToolFlags())
  }
  flags.push(...codexHookConfigArgs(codexRemoteHookCommand(helper)))
  // #852: a resumed conversation's words (codexResumeRights).
  const rights = codexResumeRights(co)
  flags.push(...codexDaemonAutoStartOffArgs([...rights, ...flags], co.extraArgs, m?.codex?.version))
  if (co.extraArgs !== undefined) {
    const problem = codexExtraArgsProblem(co.extraArgs)
    if (problem) throw new Error(`its extra CLI arguments are refused: ${problem}`)
    flags.push(...codexExtraArgWords(co.extraArgs))
  }
  const resume = codexRemoteResume(o)
  return resume.length > 0 ? [...resume, ...rights, ...flags] : flags
}

/** CXSB (2.1.3-beta.35, Part 5.1): what a Windows machine's choice is made
 *  from: its flavour and the version its last Check read, and nothing else.
 *  Core asks a launch twice and refuses one whose arguments change with what
 *  was read on the host (types.ts ProviderRemoteLaunch), so the rule's other
 *  facts (the account folder's setup marker, the machine's MXC check) can
 *  only come from the machine's Check record, which carries neither today:
 *  a Windows machine's tab takes the non-admin sandbox, which needs no setup,
 *  and an administrator setup, whose prompt no one can answer through the
 *  helper, is never started by a tab there. Off Windows: no choice. */
export function codexRemoteSandboxFacts(m: Pick<RemoteLaunchMachine, 'flavour' | 'codex'> | undefined): CodexWindowsSandboxFacts {
  return { windows: m?.flavour === 'windows', version: m?.codex?.version ?? null }
}

/** The hook mode as Codex runs it for every event: the helper by its path
 *  alone (helperHookCommandFromEnv), written for the launcher Claude Code's
 *  launch picks on the same machine (hostHookLauncher). 2.1.3-beta.30 (plan
 *  step L6.3, carried by lane L7 part 2b's third fix round; fact F11): a
 *  Windows machine's drive path takes the `git-bash` form, which PowerShell
 *  reads alike, and PowerShell is where Codex runs a hook command on Windows
 *  (hooks.ts); before, the /bin/sh form was asked for everywhere, and it
 *  takes no drive path. Lane L7 part 2f (the owner's rule of 6 Dec 2026: any
 *  legal Windows account name works end to end): on Windows the form is
 *  PowerShell's (helperHookCommandForPowerShell), so a profile folder with an
 *  apostrophe is taken, its quote mark escaped with no double quote, which
 *  the cmd.exe line of an npm shim and the TOML file both take; for any
 *  other path it is the `git-bash` form, character for character. Throws
 *  when that path cannot be put in a hook command safely, and on Windows
 *  when it holds a bracket, which PowerShell reads as a wildcard. */
export function codexRemoteHookCommand(helper: RemoteHelperCommands): string {
  const launcher = hostHookLauncher(helper.helperPath)
  const hook = launcher === 'git-bash' ? helperHookCommandForPowerShell(helper.helperPath) : helperHookCommandFromEnv(helper.helperPath, launcher)
  if (hook === null && launcher === 'git-bash' && /[[\]]/.test(helper.helperPath)) {
    throw new Error('the session helper\'s path on the host holds a bracket, which PowerShell, where Codex runs its hooks on Windows, reads as a wildcard, so it cannot be put in a hook command there')
  }
  if (hook === null) throw new Error('the session helper\'s path on the host cannot be put in a hook command safely')
  return hook
}

/** The session file's text: the hook command and, where the app serves its
 *  tools, the relay's command and arguments, as the CLI runs them. */
export function codexRemoteLaunchFile(o: Pick<RemoteLaunchOptions, 'tools'>, helper: RemoteHelperCommands): string {
  const mcp = o.tools ? { mcp: [helper.helperPath, 'mcp', '--store', helper.store, '--session', helper.sid] } : {}
  return `${JSON.stringify({ hook: codexRemoteHookCommand(helper), ...mcp }, null, 2)}\n`
}

/** The CLI's own variables: the session helper's store and the holder's
 *  session, which its hook mode reads (HOOK_MODE_ENV), (plan phase 3)
 *  the switch that has the hook mode post the session's status from Codex's
 *  session file after each event (CODEX_STATUS_FROM_ENV), and (2.1.3-beta.25
 *  phase 4) the account's own folder on the host as CODEX_HOME, for a tab on
 *  an account signed in there. Throws for a store that is not an absolute
 *  path or a session id that breaks the helper's pattern. 2.1.3-beta.30
 *  (plan step L6.3, lane L7 part 2b's third fix round): on a Windows machine
 *  (its helper's drive path: hostHookLauncher) the store is a drive path. */
export function codexRemoteEnv(helper: RemoteHelperCommands, o: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir'> = {}): Record<string, string> {
  const absolute = hostHookLauncher(helper.helperPath) === 'git-bash' ? /^[A-Za-z]:\\/.test(helper.store) : helper.store.startsWith('/')
  if (!absolute || CONTROL_RE.test(helper.store) || !SID_RE.test(helper.sid)) {
    throw new Error('the session helper\'s store or session on the host cannot be named to Codex\'s hooks safely')
  }
  return { [HOOK_MODE_ENV.store]: helper.store, [HOOK_MODE_ENV.session]: helper.sid, [CODEX_STATUS_FROM_ENV.name]: CODEX_STATUS_FROM_ENV.value, ...codexHomeEnv(o) }
}

/** The variable that names Codex's home folder. */
export const CODEX_HOME_VAR = 'CODEX_HOME'

/** 2.1.3-beta.25 phase 4: CODEX_HOME for a launch on an account's own folder
 *  on the host (`configDir`, which core makes: absolute, under the host
 *  user's home); nothing for one on the machine's own sign-in. Throws for a
 *  folder that is not an absolute path of plain characters. */
export function codexHomeEnv(o: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir'>): Record<string, string> {
  // #862: the one rule for every package; core gives Codex no other name, as it declares none.
  const dir = remoteConfigDir(o)
  if (dir === undefined) return {}
  // 2.1.3-beta.30 (lane L8 part 2): or a Windows machine's, a drive path.
  if (!(dir.startsWith('/') || /^[A-Za-z]:\\/.test(dir)) || CONTROL_RE.test(dir)) throw new Error('the account\'s folder on the host cannot be named to Codex safely')
  return { [CODEX_HOME_VAR]: dir }
}

/** Codex's own device sign-in (the words cli-runner.ts runs as its
 *  `login-device` here): a code shown in the tab, approved in a browser
 *  anywhere, so the sign-in on the machine needs no browser there. */
export const CODEX_SIGN_IN_ARGS: readonly string[] = Object.freeze(['login', '--device-auth'])

/** 2.1.3-beta.25 phase 4: a sign-in tab's launch: Codex's own device sign-in
 *  in the account's folder (its CODEX_HOME), with no session file, hook or
 *  tool, and nothing kept of a status or hook event. Throws for a sign-in
 *  with no account folder: it would sign in the machine's own. */
function codexSignInLaunch(o: RemoteLaunchOptions, m: RemoteLaunchMachine): RemoteLaunch {
  if (!o.configDir) throw new Error('a sign-in on the host needs the account\'s own folder there')
  return { program: codexRemoteProgram(m), args: [...CODEX_SIGN_IN_ARGS], env: codexHomeEnv(o), files: [], statusKeep: [], hookKeep: [] }
}

/** The name of a Codex sign-in file on another machine: the machine's own,
 *  under the host user's home, and an account folder's, in the folder. This
 *  computer never opens it: the session helper there reads three claims of
 *  its ID token through its field mode (CODEX_SIGN_IN_KEYS), never a token
 *  (tests/wp1/legacy-codex-retired.test.ts allows this one name here). */
export const CODEX_SIGN_IN_FILE = 'auth.json'

/** 2.1.3-beta.25 phase 4: the claims of a Codex sign-in a Check reads, each a
 *  key of the session helper's field mode (helper/src/claims.rs CLAIM_KEYS):
 *  the email, plan and expiry (seconds) of the ID token in `auth.json`. The
 *  helper gives back those claims only, never a token. */
export const CODEX_SIGN_IN_KEYS = Object.freeze({
  identity: 'tokens.id_token.email',
  plan: 'tokens.id_token.chatgpt_plan_type',
  expiresAt: 'tokens.id_token.exp',
})

/** 2.1.3-beta.25 phase 4: what an account's folder links into `~/.codex`:
 *  the conversations (so a Switch Account on a machine continues one), the
 *  saved prompts and skills, and the user's own AGENTS.md. Its sign-in and
 *  config.toml stay its own (the settings part composes into the latter). */
export const CODEX_SHARED_FOLDERS: readonly string[] = Object.freeze(['sessions', 'prompts', 'skills'])
export const CODEX_SHARED_FILES: readonly string[] = Object.freeze([CODEX_INSTRUCTIONS.file])

/** This computer's Codex accounts, as a machine's accounts list them: every
 *  registry account of Codex that is not archived and is not this
 *  computer's own sign-in (its ~/.codex, which no machine signs in), by its
 *  registry id, named as the app names it (its identity's name, else its
 *  label). CODEXID (2.1.3-beta.37): an account whose sign-in here named its
 *  email carries it (its label, which only that reading writes for a Codex
 *  account, when it is one clean address), so a machine's folder signed in
 *  as another email reads Other account, never this account
 *  (signInStateOf). One with none recorded is taken by its folder
 *  (folderMatch), as before. The machine's own sign-in is never taken for
 *  a Codex account, email or not (folderMatch 'folder': the same person's
 *  other ChatGPT workspace has the same email and another usage pool).
 *  Throws while the registry does not read, so a launch says so rather
 *  than "not on this computer". Fix round 2: one that starts no session
 *  here now (made inactive, or blocked until its sign-in here is
 *  confirmed) is listed `stopped`, so a tab on it starts none there
 *  either, as a launch here, Switch Account and the notice's list refuse
 *  it. */
async function codexHostProfiles(): Promise<Array<{ id: string; name?: string; accountEmail?: string; stopped?: true; settingsLeftOut?: readonly string[] }>> {
  const service = (await import('../../provider-accounts')).getAccountsService()
  const snap = service?.snapshot()
  if (!snap || snap.registry.mode !== 'ready') throw new Error('the Codex accounts of this computer did not read')
  return snap.accounts
    .filter((a) => a.providerId === CODEX_PROVIDER && a.lifecycle !== 'archived' && !a.external && isOpaqueId(a.id, 'account'))
    .map((a) => {
      const name = snap.identities.find((i) => i.id === a.identityId)?.friendlyName?.trim() || a.providerLabel?.trim()
      const accountEmail = codexSignInEmail(a.providerLabel)
      const stopped = a.lifecycle !== 'active' || a.operationalState === 'blocked'
      // The groups of the user's own settings this account has turned off, for a start on a machine (ADR-068).
      const off = (a.settingsChoices ?? []).filter((c) => !c.on).map((c) => c.id)
      return { id: a.id, ...(name ? { name } : {}), ...(accountEmail ? { accountEmail } : {}), ...(stopped ? { stopped: true as const } : {}), ...(off.length ? { settingsLeftOut: off } : {}) }
    })
}

/** 2.1.3-beta.25 plan phase 5: this computer's archived Codex accounts
 *  (RemoteAccounts.archived), each with its name as codexHostProfiles names
 *  one. Off every machine list, still on this computer (Settings, Accounts,
 *  Archived), so a tab on one says it needs attention. */
async function codexArchivedAccounts(): Promise<Array<{ id: string; name?: string }>> {
  const service = (await import('../../provider-accounts')).getAccountsService()
  const snap = service?.snapshot()
  if (!snap || snap.registry.mode !== 'ready') throw new Error('the Codex accounts of this computer did not read')
  return snap.accounts
    .filter((a) => a.providerId === CODEX_PROVIDER && a.lifecycle === 'archived' && !a.external && isOpaqueId(a.id, 'account'))
    .map((a) => {
      const name = snap.identities.find((i) => i.id === a.identityId)?.friendlyName?.trim() || a.providerLabel?.trim()
      return { id: a.id, ...(name ? { name } : {}) }
    })
}

/** Codex's provider id, as the registry names its accounts. */
const CODEX_PROVIDER = 'codex' as const

/** 2.1.3-beta.25 phase 4: Codex's accounts on a host
 *  (RemoteAccounts), as Claude Code's are (claude/remote-launch.ts
 *  CLAUDE_REMOTE_ACCOUNTS): each in its own folder under `~/.aicc/accounts/`
 *  by its registry id (`acct-...`, a shape no Claude Code profile id has:
 *  `owns`), its sign-in Codex's `auth.json` there (the machine's own:
 *  `~/.codex/auth.json`), read by the claims of its ID token. `settings`:
 *  the folder's config.toml is Codex's own file, so a start there composes
 *  the user's own of that machine into it, as on this computer. */
export const CODEX_REMOTE_ACCOUNTS: RemoteAccounts = Object.freeze({
  provider: CODEX_PROVIDER,
  owns: (folderName: string) => isOpaqueId(folderName, 'account'),
  accountOption: 'providerAccountId' as const,
  profiles: codexHostProfiles,
  archived: codexArchivedAccounts,
  files: {
    own: { identity: `.codex/${CODEX_SIGN_IN_FILE}`, credentials: `.codex/${CODEX_SIGN_IN_FILE}` },
    folder: { identity: CODEX_SIGN_IN_FILE, credentials: CODEX_SIGN_IN_FILE },
  },
  keys: CODEX_SIGN_IN_KEYS,
  expiresIn: 's' as const,
  // An account with no email recorded here (CODEXID: none until its sign-in
  // here names one) is taken by its folder.
  folderMatch: 'folder' as const,
  links: { home: '.codex', folders: CODEX_SHARED_FOLDERS, files: CODEX_SHARED_FILES },
  configVar: CODEX_HOME_VAR,
  signOut: { program: 'codex', args: ['logout'] },
  cliName: 'Codex',
  endItThere: 'in your ChatGPT account settings on chatgpt.com',
  settings: CODEX_SETTINGS,
})

/** 2.1.3-beta.25 plan phase 5 (the phase 4 leftover): the field that names
 *  the account Codex is signed in as on the machine, for the tab's status
 *  line and header: the email claim of the ID token in the `auth.json` of
 *  the folder Codex runs in (the claim read the phase 4 Check makes,
 *  CODEX_SIGN_IN_KEYS), through the helper's field mode, which reads that one
 *  claim and never a token. The account's own folder there, as a path under
 *  the home folder; the machine's own (`~/.codex/auth.json`) for a tab on
 *  the machine's own sign-in. None for a sign-in tab, or a folder that is not
 *  under the home folder the Check read. */
export function codexAccountField(o: RemoteLaunchOptions, m: RemoteLaunchMachine): RemoteHostField | null {
  if (o.signIn) return null
  if (o.configDir === undefined) return { file: CODEX_REMOTE_ACCOUNTS.files.own.identity, key: CODEX_SIGN_IN_KEYS.identity }
  // 2.1.3-beta.30 (lane L8 part 2): on a Windows machine too.
  const rel = underHostHome(m.home, o.configDir, m.flavour === 'windows')
  return rel !== null ? { file: `${rel}/${CODEX_SIGN_IN_FILE}`, key: CODEX_SIGN_IN_KEYS.identity } : null
}

/** 2.1.3-beta.42 (PARI42 PR 8, D15): the same file as the account's, by the name that gives back how Codex pays there
 *  (helper/src/claims.rs: one of two words, never anything of the sign-in). */
export function codexSignInMethodField(o: RemoteLaunchOptions, m: RemoteLaunchMachine): RemoteHostField | null {
  const field = codexAccountField(o, m)
  return field ? { file: field.file, key: HELPER_SIGN_IN_METHOD_KEY } : null
}

/** The registry account a tab runs on: the account folder its Codex runs in
 *  on the machine (core names it `~/.aicc/accounts/<account id>`), or none
 *  (the machine's own sign-in, or a sign-in tab). */
function codexTabAccount(o: RemoteLaunchOptions | undefined): string | undefined {
  if (!o || o.signIn || o.configDir === undefined) return undefined
  // A Windows machine's folder is joined by \ (2.1.3-beta.30, lane L8 part 2).
  const id = o.configDir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
  return isOpaqueId(id, 'account') ? id : undefined
}

/** How far a reading of a Codex account on this computer may be from now and
 *  still stand for the account's use now: the bound Claude Code's running
 *  session figure had once (a Claude Code
 *  account in use now reads live from its session, however old; Codex keeps
 *  this bound). */
export const CODEX_REMOTE_USAGE_CURRENT_MS = 90_000

/** 2.1.3-beta.25 plan phase 5: this computer's own usage reading of one Codex
 *  account (the accounts service's, as the Account usage page shows it),
 *  never a fresh read. A reading that is not `ok` (not signed in here,
 *  inactive, an error) draws no bar. Codex's credits are a count, not money,
 *  so no extra usage is drawn from them.
 *
 *  Fix round 1: a reading stands for the account's use now only when it is
 *  current: an open Codex session's figure on this computer (`live`), or a
 *  read of the account that the Account usage page keeps for a minute
 *  (`read`), taken at most CODEX_REMOTE_USAGE_CURRENT_MS from now. The last
 *  one seen in this computer's own history (`last-seen`) never sees the
 *  machine's sessions, so it can be days behind the account's use there: it
 *  is marked `stale`, and this source does not set staleReadingShown (Claude
 *  Code's does: its idle reading is Anthropic's figure for the account on
 *  every machine), so the strip draws none of it and keeps the machine's own
 *  five-hour and weekly bars beside its note (usage/remote-tab-usage.ts
 *  usageViewOf). */
async function codexAccountUsageRead(accountId: string): Promise<AccountUsage> {
  const none: AccountUsage = { profileId: accountId, email: null, name: '', isPrimary: false, status: 'error', buckets: [], fetchedAt: 0 }
  const service = (await import('../../provider-accounts')).getAccountsService()
  if (!service) return none
  const read = await service.readAccountUsage({ accountId }, { read: false })
  if (!read.ok || read.usage.status !== 'ok') return none
  const u = read.usage
  const at = typeof u.readingAt === 'number' && Number.isFinite(u.readingAt) ? u.readingAt : null
  const current = (u.source === 'live' || u.source === 'read') && at !== null && Math.abs(Date.now() - at) <= CODEX_REMOTE_USAGE_CURRENT_MS
  return { ...none, status: 'ok', buckets: u.buckets, fetchedAt: at ?? 0, ...(current ? {} : { stale: true }) }
}

/** One usage source per account, so one reading serves every tab on it. */
const CODEX_ACCOUNT_USAGE = new Map<string, RemoteAccountUsage>()

/**
 * 2.1.3-beta.42 (PARI42 PR 5, D36): the tabs on a machine whose session runs in an account's own folder there, each with its report
 * into the account's live figure (accounts-service.ts openTabUsage): opened at the start (tabSession), recorded at a frame
 * (tabReading), let go at the end (tabSession with none). A tab that has none open files nothing. Never a tab on the machine's own
 * sign-in: no source names an account for it.
 */
const CODEX_TAB_REPORTS = new Map<string, { accountId: string; session: TabUsageSession; /** a refused frame has been logged for this start: one line per start, as Claude Code's source says its own */ refusalLogged: boolean }>()

async function codexTabSession(tabId: string, accountId: string | null): Promise<void> {
  const earlier = CODEX_TAB_REPORTS.get(tabId)
  if (earlier) { CODEX_TAB_REPORTS.delete(tabId); earlier.session.close() }
  if (accountId === null) return
  const service = (await import('../../provider-accounts')).getAccountsService()
  const opened = await service?.openTabUsage({ accountId })
  if (!opened?.ok) return
  // A start of the tab that came while this one waited has taken its place: let this one go.
  if (CODEX_TAB_REPORTS.has(tabId)) { opened.tab.close(); return }
  CODEX_TAB_REPORTS.set(tabId, { accountId, session: opened.tab, refusalLogged: false })
}

/** The account's own two windows as this computer holds them now (the accounts service's view, never a fresh read), under the
 *  two keys the check compares by. */
async function codexHeldWindows(accountId: string): Promise<UsageBucket[] | undefined> {
  const service = (await import('../../provider-accounts')).getAccountsService()
  const read = await service?.readAccountUsage({ accountId }, { read: false })
  return read?.ok === true ? codexCheckedWindows(read.usage.buckets) : undefined
}

async function codexTabReading(tabId: string, accountId: string, buckets: UsageBucket[]): Promise<void> {
  const tab = CODEX_TAB_REPORTS.get(tabId)
  if (!tab || tab.accountId !== accountId) return
  const frame = buckets.filter((b) => b && CHECKED_WINDOW_KEYS.includes(b.key) && typeof b.percent === 'number' && Number.isFinite(b.percent))
  if (frame.length === 0) return
  const now = Date.now()
  // The time the status said its pair was read (helper-status.ts, a machine's own clock), when it did: never now then.
  const made = frame.map((b) => b.readingAt).filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
  const held = await codexHeldWindows(accountId)
  // The tab ended, or moved to another account, while the account's reading was read.
  if (CODEX_TAB_REPORTS.get(tabId) !== tab) return
  const mayFile = helperFrameMayBeFiled(tabId, frame, held, now, (why) => {
    if (tab.refusalLogged) return
    tab.refusalLogged = true
    void import('../../debug-logger').then((l) => l.logInfo(`[codex-usage] helper tab ${tabId}: a frame was not filed under its account, because ${why}. Later refusals of this start are not logged.`)).catch(() => {})
  })
  if (!mayFile) return
  const reading = allowanceOfFrame(frame, made.length > 0 ? Math.min(now, ...made) : now)
  if (reading) tab.session.record(reading)
}

/** 2.1.3-beta.25 plan phase 5: the source of a Codex session's bars of its
 *  limits by model: this computer's own current reading of the account the
 *  tab runs on (its folder there), read only while this computer lists that
 *  account. None for a tab on the machine's own sign-in, which no account of
 *  this computer names. */
export function codexAccountUsage(o?: RemoteLaunchOptions): RemoteAccountUsage | undefined {
  const account = codexTabAccount(o)
  if (!account) return undefined
  let source = CODEX_ACCOUNT_USAGE.get(account)
  if (!source) {
    // 2.1.3-beta.42 (PARI42 PR 5, D36): the tab's session is open on this account, and its frames are the account's live figure.
    source = Object.freeze({ account, profiles: codexHostProfiles, usage: codexAccountUsageRead, tabSession: codexTabSession, tabReading: codexTabReading })
    CODEX_ACCOUNT_USAGE.set(account, source)
  }
  return source
}

/** The conversation one hook event names: Codex's `session_id`, when it is a
 *  conversation id of Codex's own shape. */
export function codexRemoteConversation(payload: Readonly<Record<string, unknown>>): string | null {
  const id = payload.session_id
  return typeof id === 'string' && CODEX_CONVERSATION_ID_RE.test(id) ? id : null
}

/** Codex lists skills only from its own folder (and a project's), so a session on a machine is given the app's where a session here
 *  on this computer's sign-in has them: the app's marked folders in ~/.codex/skills, which an account's folder there links to. With
 *  the tools served: those the switches allow are placed and the app's others taken away; with Agent tools off: all taken away;
 *  with the tools not served for another reason: left as they are. */
function codexRemoteSkills(o: Pick<RemoteLaunchOptions, 'tools' | 'skillsOff'>): { files: Array<{ name: string; content: string }>; homeSkills?: RemoteLaunch['homeSkills'] } {
  const off = o.skillsOff ?? []
  if (!o.tools && off.length < PLUGIN_SKILLS.length) return { files: [] }
  const skills = o.tools ? pluginFlatFiles('text', off).filter((f) => PLUGIN_SKILLS.some(([flat]) => flat === f.name)) : []
  const files = skills.length > 0 ? [...skills, { name: 'sk-mark', content: STAGED_SKILL_MARK_TEXT }] : []
  return { files, homeSkills: { home: CODEX_REMOTE_ACCOUNTS.links.home, names: skills.map((f) => f.name) } }
}

export const codexRemoteLaunch: ProviderRemoteLaunch = {
  // Decided Q1: a Codex session has no usual SSH path, and none is built.
  helperOnly: true,
  skillsHome: CODEX_REMOTE_ACCOUNTS.links.home,
  // Codex reads its own config on the host; the app reads nothing there first.
  hostReads: () => [],
  // 2.1.3-beta.34 (Restart session v2, D4): its package manager's update on
  // the machine, told by where the program really is there.
  updateArgv: (m, version, real) => codexRemoteUpdateArgv(m.codex?.path, m.flavour, version, real),
  updateRealPathOf: (m) => m.codex?.path ?? null,
  // A Windows machine's update would need a command file's line, which
  // codexRemoteUpdateArgv does not build: never advertised there.
  updateNotOn: ['windows'],
  conversationOf: codexRemoteConversation,
  resumeArgs: codexRemoteResume,
  // Plan phase 3: each kept hook field of its own shape, and the status line
  // from the numbers and labels the hook mode reads from Codex's session file.
  hookFields: codexRemoteHookFields,
  statusLine: (payload) => codexRemoteStatusLine(payload),
  // #847: the strip's Model, Effort and mode type Codex's own lines by the version; a session kept there says its mode.
  runFacts: (m, start) => (start === 'launch' ? { cliVersion: m.codex?.version ?? null } : { rights: { unknown: true } }),
  // 2.1.3-beta.42 (PARI42 PR 6, D35): the local tail's wait, for a tab with no status line at all.
  noReadingAfterMs: CODEX_NO_CLAIM_DEADLINE_MS,
  // 2.1.3-beta.25 plan phase 4: Codex's accounts sign in on hosts, each in a folder of its own.
  accounts: () => CODEX_REMOTE_ACCOUNTS,
  // Plan phase 5: the account label (the email claim of the sign-in there) and
  // the bars of its limits by model (this computer's current reading of the
  // tab's account).
  accountField: codexAccountField,
  accountUsage: codexAccountUsage,
  signInMethodField: codexSignInMethodField,
  // 2.1.3-beta.25 plan phase 4: a Codex session asks for a Claude Code review
  // on its machine, run there (claude-review-remote.ts).
  reviewsOnMachine: true,
  launch: (o: RemoteLaunchOptions, m: RemoteLaunchMachine, helper: RemoteHelperCommands): RemoteLaunch => {
    // A sign-in tab runs Codex's own sign-in in the account's folder there.
    if (o.signIn) return codexSignInLaunch(o, m)
    const skills = codexRemoteSkills(o)
    return {
      program: codexRemoteProgram(m),
      args: codexRemoteArgs(o, helper, m),
      // On an account's own folder there, that folder is its CODEX_HOME.
      // #854: and Codex is told it is reached over the network, so what it
      // copies comes back to this computer (over-ssh-env.ts).
      env: { ...codexRemoteEnv(helper, o), ...codexOverSshEnv(m.flavour === 'windows') },
      files: [{ name: CODEX_REMOTE_LAUNCH_FILE, content: codexRemoteLaunchFile(o, helper) }, ...skills.files],
      ...(skills.homeSkills ? { homeSkills: skills.homeSkills } : {}),
      statusKeep: CODEX_REMOTE_STATUS_KEEP,
      hookKeep: CODEX_REMOTE_HOOK_KEEP,
      // The session's rollouts, and those of its sub-agents, by the id their first line gives for the session they belong to.
      conversationFiles: { named: ['transcript_path', 'agent_transcript_path'], firstLine: { type: 'session_meta', id: 'payload.parent_thread_id' }, format: 'codex-rollout' },
      hookKinds: CODEX_HOOK_EVENTS,
      // Plan phase 3 fix round 1: Codex's composer rule types by reading the
      // holder's screen there, so the tab's connection asks for it.
      readsScreen: true,
      // Plan phase 5 (ADR-032 R4): Codex reads a picture from a Wayland
      // compositor's data-control protocol, and the app's image paste presses
      // Codex's own key there, Ctrl+V. 2.1.3-beta.30 (lane L8 part 2, step
      // L8.3): on a Windows machine Codex reads it from that machine's
      // clipboard, where the holder puts it, and its key is its Windows one.
      // Lane MACP41: it reads the system's clipboard itself, and the holder
      // makes what that needs where it offers `picture`: on a Linux holder the
      // session's private data-control socket (stage 6; a holder kept from
      // before offers `wayland` and gets none from this launch: PNG only).
      pictures: 'clipboard',
      imagePasteKey: codexImagePasteKey(m.flavour === 'windows' ? 'win32' : 'linux'),
      // Plan phase 3: a Plan mode launch starts read-only (codexLeadingFlags),
      // then Codex's own /plan is typed at its first ready prompt, by the
      // composer rule reading the holder's screen there (remote-helper/index.ts).
      ...(o.codexOptions?.permissionsPreset === 'plan' ? { firstCommand: CODEX_PLAN_COMMAND } : {}),
    }
  },
}
