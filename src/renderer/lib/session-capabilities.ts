/**
 * One derived description of what a session CAN do, computed from the three
 * facts every session already carries (provider, sessionType, shellOnly) plus
 * whether it has a saved config. The command bar, the command dialog, the Logs
 * button and the Settings page all read THIS and nothing else.
 *
 * Why one function: until 2.1.0-beta.16 the bar's only type-awareness was a
 * single boolean, `mainPaneIsShell`. Provider and transport never reached the
 * labels, so a Codex session was told "Claude", and on every SSH session the
 * partner shell -- then a LOCAL PTY -- was described only as "the partner
 * shell", with nothing on screen saying it ran on this computer and not on the host.
 * Three axes standing behind one flag is exactly how those lies happened;
 * deriving everything here is how they stop. A future session type is added in
 * this file alone.
 *
 * #86 (2.1.1): the partner shell runs where the session runs. An SSH session's
 * partner is a plain shell on the session's own host (its own plain
 * connection, components/PartnerTerminalPane.tsx), so the two panes are on
 * the same machine on every session type.
 */
import type { Session } from '../stores/sessionStore'
import type { CommandPlace } from './command-place'

export type CommandTarget = 'claude' | 'partner'
export type AgentId = 'claude' | 'codex'
export type LogsEmptyReason = 'shell-only' | 'ssh'
// (The image line, `enter` or `composer`: how an agent took a saved image's
// typed "sentence path" line. 2.1.3-beta.21 moved it into main's provider
// tables for the path route only; it went with that route in 2.1.3-beta.22,
// ADR-032, aicc_planning#459.)

export type CapabilitySource = Pick<Session, 'provider' | 'sessionType' | 'shellOnly' | 'configId' | 'sshConfig' | 'kind'>

export interface SessionCapabilities {
  /** The agent in the MAIN pane, or null for a plain shell. */
  agent: AgentId | null
  /** "Claude" / "Codex" -- the one string every label derives from. '' for a shell. */
  agentName: string
  /** What the main pane accepts when a button types into it. */
  mainAccepts: 'prompt' | 'shell'
  /** Where the main pane's process runs. */
  mainRunsOn: 'local' | 'remote'
  /** Where the partner shell runs: where the main pane runs (#86), unless an
   *  SSH tab has no ssh block to connect with (its partner is a shell here). */
  partnerRunsOn: 'local' | 'remote'
  /** The ssh block's host (an address), for a caller that has no name for
   *  the machine (the Logs button's reason, a broadcast row). The command
   *  bar's and the dialog's words never show it: they say `machineName`. */
  remoteHost?: string
  /** Command buttons v1 (ADR-040, PR 2): the session's machine by its given
   *  name (utils/tabWhere tabMachine), when the caller has read it; absent,
   *  the words say "Session's machine". Only a session on another machine
   *  has one. */
  machineName?: string
  /** Whether the two panes are on different computers. Since #86 the partner
   *  runs where the session runs, so this is false but for an SSH tab with no
   *  ssh block (its partner is a shell here). */
  panesOnDifferentMachines: boolean
  /** Mirrors LogsPane's structural predicate: a shell has no transcript; an SSH
   *  transcript lives on the host. A local Codex session's rollout is indexed
   *  as a Claude session's transcript is (P3.12). */
  logsEmptyReason: LogsEmptyReason | null
  canIndexLogs: boolean
  /** Snap types an English prompt into the main pane -- nonsense on a shell. */
  canSendImageToAgent: boolean
  /** A session with no saved config has no "this config" to scope to. */
  hasConfig: boolean
  /** True when this is the Ask Conductor help session. */
  isAsk: boolean
  /** Where a button with this target runs. A page button has no target.
   *  `place` (Command buttons v1): a partner button that says 'here' runs in
   *  this computer's partner, so on this computer whatever the session's
   *  partner does. */
  runsOn: (target: CommandTarget, place?: CommandPlace) => 'local' | 'remote'
  /** A secret argument is injected only into LOCAL shell spawns (main sets the
   *  env var when the shell starts; the SSH branch never does, the partner of
   *  an SSH session included), and a reference typed into an agent's TUI is
   *  just text. So: a local shell target only. A partner button whose place
   *  says 'here' runs in this computer's partner of a session on another
   *  machine, a shell spawned here with no ssh block, so its secret arrives.
   *  `place` null (a place this build does not know) never does. */
  canDeliverSecret: (target: CommandTarget, place?: CommandPlace | null) => boolean
  /** Whether the main pane IS a shell (the old `mainPaneIsShell`). */
  mainPaneIsShell: boolean
}

const AGENT_NAMES: Record<AgentId, string> = { claude: 'Claude', codex: 'Codex' }

export function sessionCapabilities(session: CapabilitySource | null | undefined, machineName?: string): SessionCapabilities {
  const provider: AgentId = session?.provider === 'codex' ? 'codex' : 'claude'
  const shellOnly = !!session?.shellOnly
  const ssh = session?.sessionType === 'ssh'
  const agent: AgentId | null = shellOnly ? null : provider
  const logsEmptyReason: LogsEmptyReason | null = shellOnly ? 'shell-only' : ssh ? 'ssh' : null
  const mainRunsOn: 'local' | 'remote' = ssh ? 'remote' : 'local'
  // #86: the partner shell runs on the session's own machine, exactly as
  // PartnerTerminalPane starts it (utils/partnerShell): over SSH on the host,
  // unless the tab has no ssh block to connect with (then a shell here).
  const partnerRunsOn: 'local' | 'remote' = ssh && session?.sshConfig ? 'remote' : 'local'
  // Command buttons v1: a partner button whose place says 'here' types into
  // this computer's partner (on a session on another machine, its second
  // partner; on a session here, its one partner).
  const runsOn = (target: CommandTarget, place?: CommandPlace): 'local' | 'remote' =>
    target === 'partner' ? (place === 'here' ? 'local' : partnerRunsOn) : mainRunsOn
  return {
    agent,
    agentName: agent ? AGENT_NAMES[agent] : '',
    mainAccepts: shellOnly ? 'shell' : 'prompt',
    mainRunsOn,
    partnerRunsOn,
    remoteHost: ssh ? session?.sshConfig?.host : undefined,
    machineName: ssh && machineName?.trim() ? machineName.trim() : undefined,
    panesOnDifferentMachines: partnerRunsOn !== mainRunsOn,
    logsEmptyReason,
    canIndexLogs: logsEmptyReason === null,
    canSendImageToAgent: !shellOnly,
    hasConfig: !!session?.configId,
    isAsk: session?.kind === 'ask',
    runsOn,
    // A 'claude' target on a shell-only session IS the main shell (that is what
    // "the row the main pane is" meant); on an agent session it is the agent.
    canDeliverSecret: (target, place) => place !== null && runsOn(target, place) === 'local' && (target === 'partner' || shellOnly),
    mainPaneIsShell: shellOnly,
  }
}

/** Plain words for where a target runs, for a menu or a list. Since
 *  2.1.3-beta.31 the main pane of an agent session is "the agent",
 *  whichever harness runs there. Command buttons v1 (ADR-040, PR 2):
 *  a machine is named by its given name (`machineName`), never by its
 *  address, and this computer is This computer. */
export function describeTarget(caps: SessionCapabilities, target: CommandTarget, place?: CommandPlace): string {
  // #86: the partner runs where the session runs; over SSH, on its machine.
  if (target === 'partner') {
    if (caps.runsOn('partner', place) === 'local') return caps.mainRunsOn === 'remote' ? 'the partner on This computer' : 'the partner'
    return `the partner on ${machineOf(caps)}`
  }
  if (caps.mainPaneIsShell) return caps.mainRunsOn === 'remote' ? `this shell on ${machineOf(caps)}` : 'this shell'
  return describeAgent(caps)
}

/** The agent in the main pane, in words that name no harness (since
 *  2.1.3-beta.31): "the agent", or "the agent on <machine>" on another
 *  machine. */
export function describeAgent(caps: SessionCapabilities): string {
  return caps.mainRunsOn === 'remote' ? `the agent on ${machineOf(caps)}` : 'the agent'
}

/** The session's machine by its given name, else the words for it. */
function machineOf(caps: SessionCapabilities): string {
  return caps.machineName ?? "the session's machine"
}
