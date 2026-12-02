// Codex's launch of a session on another machine through the session helper
// there (2.1.3-beta.25 plan phase 2, aicc_planning#481), beside Claude Code's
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
//   a reconnect with none known continues the newest one there (`resume
//   --last`, as Claude Code's launch there takes `--continue`). A Restart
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
//   raises the tab's attention mark as it does here.
// - The session's one file on the host (CODEX_REMOTE_LAUNCH_FILE): the
//   helper commands its CLI runs. Nothing reads it; it is there so a Check
//   keeps the helper copy those commands name while the session is kept
//   (remote-helper/scripts.ts SWEEP_EARLIER_HELPERS keeps an earlier copy that
//   a kept session's folder names), as Claude Code's settings.json does.
// - What of a hook event the app keeps (2.1.3-beta.25 plan phase 3,
//   ./remote-status.ts): its kind, Codex's conversation id (the resume
//   above), and the turn, tool and call ids the attention mark reads, each of
//   its own shape. The status line: the hook mode, at each of Codex's hook
//   events, also reads the end of Codex's one session file for the
//   conversation and posts its numbers and labels (CODEX_STATUS_FROM_ENV,
//   helper/src/codex_status.rs), cut to CODEX_REMOTE_STATUS_KEEP. The account
//   label and image paste come with later phases of the plan.
// - No account: a Codex session runs on the machine's own Codex sign-in. Codex
//   accounts signed in on a machine, each in a folder of its own as
//   CODEX_HOME, are plan phase 4; until then a launch that names an account's
//   folder, or a sign-in, is refused rather than run on the machine's own.
//
// Pure, with no import that reaches Electron: core asks this launch under
// plain Node too (tests/live/remote-helper-device.live.ts).
import { helperHookCommandFromEnv } from '../../hooks/helper-hook-commands'
import { conductorToolGroupSwitches } from '../../conductor-tools-groups'
import { HOOK_MODE_ENV, SID_RE } from '../../session-helper/protocol'
import { codexExtraArgsProblem, codexExtraArgWords } from '../../../shared/extra-args'
import { CODEX_MIN_SUPPORTED_VERSION, classifyCodexVersion } from './cli-contract'
import { CODEX_HOOK_EVENTS, codexHookConfigArgs } from './hooks'
import { CODEX_CONVERSATION_ID_RE } from './rollout-lookup'
import { codexConductorToolFlags, codexDaemonAutoStartOffArgs, codexLeadingFlags, codexRelayEntries } from './session-flags'
import { CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_STATUS_KEEP, codexRemoteHookFields, codexRemoteStatusLine } from './remote-status'
import type { ConductorToolSwitches } from './conductor-tools'
import type { ProviderRemoteLaunch, RemoteHelperCommands, RemoteLaunch, RemoteLaunchMachine, RemoteLaunchOptions } from '../types'

export { CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_STATUS_KEEP } from './remote-status'

/** 2.1.3-beta.25 plan phase 3: the variable that has the helper's hook mode
 *  post the session's status after each event, from Codex's session file
 *  (helper/src/codex_status.rs STATUS_FROM_ENV, and its one value). */
export const CODEX_STATUS_FROM_ENV = { name: 'AICC_HELPER_STATUS_FROM', value: 'codex-session-file' } as const

/** Codex's own command that turns on its Plan mode, typed at a Plan mode
 *  launch's first ready prompt (plan phase 3). */
export const CODEX_PLAN_COMMAND = '/plan'

/** The session's one file in its own folder on the host (see the top of this file). */
export const CODEX_REMOTE_LAUNCH_FILE = 'codex-launch.json'

/** A control character anywhere (C0, DEL, C1). */
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/

/** The Codex the launch starts on machine `m`: the path its last Check
 *  found, of a version this app runs. Throws, saying why and what mends it,
 *  for a machine whose Check found none, whose Codex's version did not read,
 *  or whose Codex is older than the oldest this app runs. */
export function codexRemoteProgram(m: RemoteLaunchMachine): string {
  const found = m.codex
  if (!found || typeof found.path !== 'string' || !found.path.startsWith('/') || CONTROL_RE.test(found.path)) {
    throw new Error('Codex was not found on its machine at its last Check (not on the PATH of its login shell there); install Codex there')
  }
  if (found.version === null) throw new Error('the version of Codex on its machine did not read at its last Check')
  const compat = classifyCodexVersion(found.version)
  if (compat === 'unknown') throw new Error('the version of Codex on its machine did not read at its last Check')
  if (compat === 'too-old') throw new Error(`Codex ${found.version} on its machine is older than this app runs (${CODEX_MIN_SUPPORTED_VERSION} or later); update Codex there`)
  return found.path
}

/** The built-in tools' group switches as the app's settings hold them (an
 *  absent group is on), for a launch the app serves its tools to, by the one
 *  rule the settings read on this computer uses (conductor-tools-groups.ts). */
function toolSwitchesOf(settings: RemoteLaunchOptions['settings']): ConductorToolSwitches {
  return { conductorToolsEnabled: true, conductorTools: conductorToolGroupSwitches(settings?.conductorTools) }
}

/** Where the launch starts in the conversation: `resume` alone (Codex's own
 *  list of conversations) when the user asked to pick one, `resume <id>` for
 *  the one the tab's hook events named (an id of Codex's own shape only),
 *  `resume --last` for a reconnect with none known, nothing for a new one. */
export function codexRemoteResume(o: Pick<RemoteLaunchOptions, 'conversation' | 'reconnect' | 'pickConversation'>): string[] {
  if (o.pickConversation === true) return ['resume']
  if (typeof o.conversation === 'string' && CODEX_CONVERSATION_ID_RE.test(o.conversation)) return ['resume', o.conversation]
  return o.reconnect ? ['resume', '--last'] : []
}

/** The CLI's arguments on the host (see the top of this file for what each
 *  is and why). Throws when the config names no Codex options, its extra
 *  arguments are refused, or the helper's path cannot be put in a hook
 *  command safely. */
export function codexRemoteArgs(o: RemoteLaunchOptions, helper: RemoteHelperCommands): string[] {
  const co = o.codexOptions
  if (!co) throw new Error('a Codex session needs its config\'s Codex options')
  const flags = codexLeadingFlags(co)
  if (o.tools) {
    // The session helper's relay in place of the loopback address, its
    // credential variable and the switch on (as a held session's launch).
    flags.push(...codexRelayEntries(helper))
    const tail = codexConductorToolFlags(co.permissionsPreset, toolSwitchesOf(o.settings))
    flags.push(...tail.fixed, ...tail.presetKeys)
  }
  flags.push(...codexHookConfigArgs(codexRemoteHookCommand(helper)))
  flags.push(...codexDaemonAutoStartOffArgs(flags, co.extraArgs))
  if (co.extraArgs !== undefined) {
    const problem = codexExtraArgsProblem(co.extraArgs)
    if (problem) throw new Error(`its extra CLI arguments are refused: ${problem}`)
    flags.push(...codexExtraArgWords(co.extraArgs))
  }
  return [...codexRemoteResume(o), ...flags]
}

/** The hook mode as Codex runs it for every event: the helper by its path
 *  alone (helperHookCommandFromEnv). Throws when that path cannot be put in a
 *  hook command safely. */
export function codexRemoteHookCommand(helper: RemoteHelperCommands): string {
  const hook = helperHookCommandFromEnv(helper.helperPath, 'sh')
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
 *  session, which its hook mode reads (HOOK_MODE_ENV), and (plan phase 3)
 *  the switch that has the hook mode post the session's status from Codex's
 *  session file after each event (CODEX_STATUS_FROM_ENV). Throws for a store
 *  that is not an absolute path or a session id that breaks the helper's
 *  pattern. */
export function codexRemoteEnv(helper: RemoteHelperCommands): Record<string, string> {
  if (!helper.store.startsWith('/') || CONTROL_RE.test(helper.store) || !SID_RE.test(helper.sid)) {
    throw new Error('the session helper\'s store or session on the host cannot be named to Codex\'s hooks safely')
  }
  return { [HOOK_MODE_ENV.store]: helper.store, [HOOK_MODE_ENV.session]: helper.sid, [CODEX_STATUS_FROM_ENV.name]: CODEX_STATUS_FROM_ENV.value }
}

/** The conversation one hook event names: Codex's `session_id`, when it is a
 *  conversation id of Codex's own shape. */
export function codexRemoteConversation(payload: Readonly<Record<string, unknown>>): string | null {
  const id = payload.session_id
  return typeof id === 'string' && CODEX_CONVERSATION_ID_RE.test(id) ? id : null
}

export const codexRemoteLaunch: ProviderRemoteLaunch = {
  // Decided Q1: a Codex session has no usual SSH path, and none is built.
  helperOnly: true,
  // Codex reads its own config on the host; the app reads nothing there first.
  hostReads: () => [],
  conversationOf: codexRemoteConversation,
  // Plan phase 3: each kept hook field of its own shape, and the status line
  // from the numbers and labels the hook mode reads from Codex's session file.
  hookFields: codexRemoteHookFields,
  statusLine: (payload) => codexRemoteStatusLine(payload),
  launch: (o: RemoteLaunchOptions, m: RemoteLaunchMachine, helper: RemoteHelperCommands): RemoteLaunch => {
    // Phase 4 seam: an account's own folder there (as CODEX_HOME), and its
    // sign-in, are not built yet; never run either on the machine's own.
    if (o.signIn) throw new Error('Codex accounts do not sign in on other machines yet')
    if (o.configDir) throw new Error('Codex accounts do not run on other machines yet; a Codex session there runs on the machine\'s own Codex sign-in')
    return {
      program: codexRemoteProgram(m),
      args: codexRemoteArgs(o, helper),
      env: codexRemoteEnv(helper),
      files: [{ name: CODEX_REMOTE_LAUNCH_FILE, content: codexRemoteLaunchFile(o, helper) }],
      statusKeep: CODEX_REMOTE_STATUS_KEEP,
      hookKeep: CODEX_REMOTE_HOOK_KEEP,
      hookKinds: CODEX_HOOK_EVENTS,
      // Plan phase 3 fix round 1: Codex's composer rule types by reading the
      // holder's screen there, so the tab's connection asks for it.
      readsScreen: true,
      // Plan phase 3: a Plan mode launch starts read-only (codexLeadingFlags),
      // then Codex's own /plan is typed at its first ready prompt, by the
      // composer rule reading the holder's screen there (remote-helper/index.ts).
      ...(o.codexOptions?.permissionsPreset === 'plan' ? { firstCommand: CODEX_PLAN_COMMAND } : {}),
    }
  },
}
