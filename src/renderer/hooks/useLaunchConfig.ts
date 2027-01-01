import { useCallback } from 'react'
import { Session, useSessionStore } from '../stores/sessionStore'
import { useSettingsStore } from '../stores/settingsStore'
import { TerminalConfig } from '../stores/configStore'
import { generateId } from '../utils/id'
import { markSessionForResumePicker } from '../utils/resumePicker'
import { markAttachOnly } from '../utils/attachOnly'
import { markFreshConversation, startsNewConversation } from '../utils/freshConversation'
import { useClaudeOff, CLAUDE_OFF_LAUNCH_REASON, PERSISTENT_CLAUDE_OFF } from '../lib/claudeOff'
import { DEFAULT_PROVIDER_ID, providerOffMessage, providerNotSetUpMessage, refusedTabText } from '../../shared/providers'
import { unavailableAssistantMessage, unavailableAssistantOf, UNAVAILABLE_ASSISTANT_TAG } from '../../shared/providers/ids'
import { isOneAtATimeBlocked, alreadyRunningCopy } from '../../shared/multi-spawn-rule'
import { useShallow } from 'zustand/react/shallow'
import { assistantPreference } from '../onboarding/provider-choice'
import { carriedOptions, listRendererProviders, loggingOption, recordOptions, takesAccount, tryGetRendererProvider } from '../providers/core'
import { readOptions } from '../../shared/providers/options'
import { assistantName } from '../provider-names'
import { lastAccountFieldsNow } from '../stores/configAccountsStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useMachineSetupStore } from '../stores/machineSetupStore'
import { targetOf } from '../setup/finish-rows'
import { sessionMachine } from '../utils/hostAccounts'
import { sshStartRefused } from '../../shared/remote-names'

/** What the launch rule reads of a config. */
export type LaunchGateConfig = Pick<TerminalConfig, 'provider' | 'shellOnly'>

/** What the launch rule reads of the settings: each provider's saved on/off. */
export interface LaunchGateSettings {
  claudeEnabled?: boolean
  codexEnabled?: boolean
}

/**
 * True when this config cannot launch because its provider is switched off
 * (or not set up yet). Single source of truth for every launch surface (rows,
 * pinned panel, empty-state cards) AND the launch action itself.
 *
 *   - A config of an assistant that is off, or not set up (the user has not
 *     said they use it: owner decision 2026-09-26; main refuses its launch
 *     then too). A config that names none is a Claude Code one.
 *   - EXCEPT a terminal-only config: it runs a plain shell and nothing of the
 *     assistant, which is only its stored shape (see the config editor,
 *     config-editor/draft.ts), unless the assistant's package holds those too
 *     (offHoldsTerminalConfigs: Codex).
 *
 * `settings` defaults to the live store; a component passes the values it
 * subscribed to, so its render and this rule read the same thing.
 */
export function isConfigLaunchBlocked(
  config: LaunchGateConfig,
  settings: LaunchGateSettings = useSettingsStore.getState().settings,
): boolean {
  if (unavailableAssistantOf(config) !== undefined) return true
  const provider = config.provider || DEFAULT_PROVIDER_ID
  if (config.shellOnly && !tryGetRendererProvider(provider)?.offHoldsTerminalConfigs) return false
  // An assistant's on/off is read in one place (provider-choice), which every
  // other surface that would start it asks too.
  return assistantPreference(provider, settings) !== 'on'
}

/** The reason shown for a Claude config blocked because Claude Code is off
 *  (worded in claudeOff.ts, with the app's other Claude-off reasons). */
export { CLAUDE_OFF_LAUNCH_REASON }

/** Why a Terminal config on a machine cannot be made Persistent now: SSH Persistent
 *  keeps a remote Claude Code session running, which needs Claude Code on. Undefined
 *  while it can. Subscribed, so it follows the switch in Settings; the config editor
 *  reads this alone and names no harness file (WP1 R8). */
export function usePersistentHeldReason(): string | undefined {
  return useClaudeOff() ? PERSISTENT_CLAUDE_OFF : undefined
}

/** Why this config cannot launch, naming its own provider, or undefined when
 *  it can. The rule is `isConfigLaunchBlocked`; this only words it. */
export function launchBlockedReason(
  config: LaunchGateConfig,
  settings: LaunchGateSettings = useSettingsStore.getState().settings,
): string | undefined {
  if (!isConfigLaunchBlocked(config, settings)) return undefined
  const missing = unavailableAssistantOf(config)
  if (missing !== undefined) return unavailableAssistantMessage(missing)
  const provider = config.provider || DEFAULT_PROVIDER_ID
  const say = assistantPreference(provider, settings) === 'off' ? providerOffMessage : providerNotSetUpMessage
  return say(assistantName(provider), 'to launch this config')
}

/** The short tag a blocked config wears beside its name. */
export function launchBlockedTag(
  config: LaunchGateConfig,
  settings: LaunchGateSettings = useSettingsStore.getState().settings,
): string {
  if (unavailableAssistantOf(config) !== undefined) return UNAVAILABLE_ASSISTANT_TAG
  const provider = config.provider || DEFAULT_PROVIDER_ID
  const name = assistantName(provider)
  const preference = assistantPreference(provider, settings)
  // "Not set up" is only of an assistant that no value leaves unasked.
  const absent = tryGetRendererProvider(provider)?.enablement.absent
  return preference === 'off' || absent === 'on' ? `${name} off` : `${name} not set up`
}

/** Every registered assistant's saved on/off, subscribed: a launch surface
 *  re-renders the moment a switch flips in Settings. */
export function useLaunchGateSettings(): LaunchGateSettings {
  return useSettingsStore(useShallow((s) => {
    const saved = s.settings as unknown as Record<string, unknown>
    return Object.fromEntries(listRendererProviders().map((d) => [d.enablement.settingsKey, saved[d.enablement.settingsKey]])) as LaunchGateSettings
  }))
}

/** What a tab of this config reads when it opens while its provider cannot
 *  launch: main's own refusal (accounts-service launchRefusal), as the tab
 *  words it (refusedTabText). Undefined when it can launch. The Resume sessions
 *  window says it on a saved session that will reopen so. */
export function launchBlockedTabText(
  config: LaunchGateConfig,
  settings: LaunchGateSettings = useSettingsStore.getState().settings,
): string | undefined {
  if (!isConfigLaunchBlocked(config, settings)) return undefined
  const missing = unavailableAssistantOf(config)
  // Its sentence says what to do; a Restart would not start it.
  if (missing !== undefined) return `Not started. ${unavailableAssistantMessage(missing)}`
  const provider = config.provider || DEFAULT_PROVIDER_ID
  const say = assistantPreference(provider, settings) === 'off' ? providerOffMessage : providerNotSetUpMessage
  return refusedTabText({ message: say(assistantName(provider)) })
}

/** The reason shown for a Codex config blocked because Codex is off. */
export const CODEX_OFF_LAUNCH_REASON = providerOffMessage('Codex', 'to launch this config')

/** The reason shown for a Codex config blocked because Codex is not set up. */
export const CODEX_NOT_SET_UP_LAUNCH_REASON = providerNotSetUpMessage('Codex', 'to launch this config')

/**
 * Allow Multi Spawn (phase 4) — THE rule, in one place.
 *
 * A config that is not a Multi Spawn config runs ONE copy at a time: while any
 * session launched from it is live, it cannot launch again. Every launch
 * surface (the config row's hover launch, Quick Start's start button, select
 * mode's tick box) asks this exact function, and so does `useLaunchConfig`
 * itself as a backstop — so a surface that forgets the affordance still cannot
 * spawn the second copy.
 *
 * Keyed on the RUNNING STATE, not the setting alone: a non-Multi-Spawn config
 * with nothing running launches (and is selectable) perfectly normally.
 *
 * Deliberately `!== true`, so the stored field's third state (an explicit
 * `false` — "the user turned this off") blocks exactly like `undefined`. Only
 * the startup migration tells the two apart; see utils/multiSpawn.ts.
 *
 * The rule itself is shared (shared/multi-spawn-rule.ts): main asks the same
 * function at pty:spawn (main/launch-one-at-a-time.ts), so the two cannot
 * drift, and a launch this refuses on screen is one main would refuse too.
 */
export function isMultiSpawnLaunchBlocked(
  config: Pick<TerminalConfig, 'allowMultiSpawn'>,
  runningCount: number,
): boolean {
  return isOneAtATimeBlocked(config.allowMultiSpawn, runningCount)
}

/** Popover copy for a launch refused by the rule above (bold head + body). */
export function alreadyRunningLaunchCopy(label: string): { headline: string; body: string } {
  return alreadyRunningCopy(label)
}

/** Popover copy for a SELECTION refused by the same rule. */
export function cannotSelectCopy(label: string): { headline: string; body: string } {
  return {
    headline: `${label} can't be selected.`,
    body: "It's already running and isn't a Multi Spawn config — it runs one at a time.",
  }
}

/** Flat one-liner for `title` / `aria-label`, where markup is not available. */
export function flattenPopoverCopy(copy: { headline: string; body: string }): string {
  return `${copy.headline} ${copy.body}`
}

/** Live sessions launched from this config, right now. Mirrors
 *  `runningConfigCounts` (the Ask session is config-less and skipped) but reads
 *  the store directly so the launch backstop needs no props. */
function liveCountForConfig(configId: string): number {
  return liveSessionCount(useSessionStore.getState().sessions, configId)
}

/** The same count over a list of sessions, for a surface that subscribes to the store and says before a press that the config is running. */
export function liveSessionCount(sessions: readonly Pick<Session, 'kind' | 'neverStarted' | 'configId'>[], configId: string): number {
  return sessions.filter((s) => s.kind !== 'ask' && !s.neverStarted && s.configId === configId).length
}

/**
 * A Restart of a tab whose launch started nothing (Session.neverStarted) is a
 * launch of its config: that tab does not count as running, so the config may
 * have launched elsewhere since. It passes the same rule
 * (isMultiSpawnLaunchBlocked) and is refused in the same words; undefined when
 * it may restart. Any other tab is its config's running copy, which a Restart
 * only replaces.
 */
export function restartLaunchRefusal(
  session: Pick<Session, 'neverStarted' | 'configId' | 'kind'> & Partial<Pick<Session, 'provider' | 'shellOnly'>>,
  configs: ReadonlyArray<Pick<TerminalConfig, 'id' | 'label' | 'allowMultiSpawn'>>,
): string | undefined {
  const missing = unavailableAssistantOf(session)
  if (missing !== undefined) return unavailableAssistantMessage(missing)
  if (!session.neverStarted || session.kind === 'ask' || !session.configId) return undefined
  const config = configs.find((c) => c.id === session.configId)
  if (!config || !isMultiSpawnLaunchBlocked(config, liveCountForConfig(config.id))) return undefined
  return flattenPopoverCopy(alreadyRunningLaunchCopy(config.label))
}

/** Overrides for a launch. SSH Persistent: a RESUME reuses the detached remote's
 *  ORIGINAL session id and asks for the SSH reconnect flag so the tmux target
 *  `ccc-<sessionId>` matches and, on a lost remote, `--continue` resumes the
 *  conversation. Only the resume surface passes these — a plain config launch
 *  never does (it always mints a fresh id). */
export interface LaunchSessionOptions {
  /** Reuse this id instead of minting a fresh one (reattach). Safe ONLY because
   *  the old tile was removed on Leave running — never pass a live id. */
  sessionId?: string
  /** Force SSHOptions.reconnect for this spawn (via sshReachedClaudeRunning, the
   *  field TerminalView reads to compute reconnect). */
  reconnect?: boolean
  /** 2.1.3-beta.19 section 1.2: the session is kept by the session helper on
   *  this machine (a 'helper' entry's device id): the tab is marked, so its
   *  spawn attaches to it and never takes the usual SSH path. 2.1.3-beta.42
   *  (REACH41 PR 4): and it can only attach (utils/attachOnly.ts). */
  keptOn?: string
  /**
   * 2.1.3-beta.42 (REACH41 PR 5), with `keptOn`: the press may START the session's program again, on its conversation (Continue on a
   * card that reads Ended: its session is over on the machine). Without it the start can only attach (utils/attachOnly.ts). Only the
   * user's own press on an Ended card sets it.
   */
  mayLaunch?: true
  /** #852: the yes or no of full access the tab starts with (a card's, or a resume from the Logs page). */
  fullAccessGiven?: boolean
  /** The Logs page (LOGS40): the conversation this tab carries on, by the id of its newest file and the folder
   *  it ran in. Read by TerminalView at the first spawn only, as a restored tab's target is. */
  resume?: { uuid: string; cwd: string }
  /** The Logs page's "Start from this": the words a NEW conversation on the config opens with, carried as the
   *  one-shot opening text under its own flag. Empty words open nothing. */
  startFrom?: string
}

/** What a launch from the Logs page adds to a plain launch of a config: the conversation to resume, or the words to open with. */
export type LaunchOpening = Pick<LaunchSessionOptions, 'resume' | 'startFrom' | 'fullAccessGiven'>

/**
 * Build the Session object for a config launch, or `null` when the config is
 * launch-blocked (its provider off). Pure aside from `isConfigLaunchBlocked` (reads
 * settings) and id generation — extracted so both the sidebar/empty-state launch
 * and the resume/reattach path build the SAME session shape. Credentials are
 * resolved in main at PTY spawn time, never here.
 */
export function buildLaunchSession(config: TerminalConfig, opts?: LaunchSessionOptions): Session | null {
  // Backstop for any path that missed the disabled UI (group/section
  // launch-all included): a Codex config never spawns while Codex is off,
  // nor a Claude one while Claude Code is off.
  if (isConfigLaunchBlocked(config)) return null
  // 2.1.3-beta.37 (crash recovery, phase 2): a fresh start takes the account
  // the config last ran on at its place (its own record, config-accounts.ts),
  // while that account can still start a session; else the config's own, as
  // before. A reattach (a reused id) keeps the account its session has.
  const recorded = opts?.sessionId ? {} : lastAccountFieldsNow(config)
  // What the config's options give the record (each assistant's window part).
  const held = recordOptions(config.provider, config) as Partial<Session>
  const session: Session = {
    id: opts?.sessionId ?? generateId(),
    configId: config.id,
    label: config.label,
    workingDirectory: config.workingDirectory,
    model: held.model ?? '',
    color: config.color,
    status: 'idle',
    createdAt: Date.now(),
    sessionType: config.sessionType,
    shellOnly: config.shellOnly,
    terminalOptions: config.terminalOptions,
    // Partner terminal is permanent for every config type (2 Aug decision):
    // stored partnerTerminalPath/partnerElevated are no longer consumed.
    sshConfig: config.sshConfig ? {
      host: config.sshConfig.host,
      port: config.sshConfig.port,
      username: config.sshConfig.username,
      remotePath: config.sshConfig.remotePath,
      hasPassword: config.sshConfig.hasPassword,
      postCommand: config.sshConfig.postCommand,
      hasSudoPassword: config.sshConfig.hasSudoPassword,
      dockerContainer: config.sshConfig.dockerContainer,
      runtime: config.sshConfig.runtime,
      containerRef: config.sshConfig.containerRef,
      // SSH tmux enhancement (items 1/3): these MUST ride through to the
      // launched session or the spawn never sees them. Dropping `detachable`
      // here left the owner's "never silently install tmux" opt-out inert
      // (main defaulted persistence ON) and made remoteOs:'windows'
      // unreachable -- same field-by-field-rebuild drop the comment below
      // records for the indexing opt-out (adversarial review, 2026-08-18).
      detachable: config.sshConfig.detachable,
      remoteOs: config.sshConfig.remoteOs,
    } : undefined,
    legacyVersion: held.legacyVersion,
    agentIds: held.agentIds,
    machineName: config.machineName,
    effortLevel: held.effortLevel,
    permissionMode: held.permissionMode,
    extraArgs: held.extraArgs,
    disableAutoMemory: held.disableAutoMemory,
    // Launch must carry the indexing opt-out or the spawn never sees it
    // (pre-2.1.0-beta.5 bug: this path dropped it, so the toggle was inert
    // for sidebar launches). enableCodexReview is retired: there is no
    // per-config opt-in (see ClaudeOptions.enableCodexReview).
    // P3.12: the opt-out in the options of the config's own assistant.
    loggingEnabled: loggingOption(config.provider, config),
    provider: config.provider,
    profileId: recorded.profileId ?? config.profileId,
    codexOptions: held.codexOptions,
    ...carriedOptions(config.provider, config),
    // WP2: the account a session runs under rides from the config to the
    // spawn (TerminalView sends it as `providerAccountId`), for an assistant
    // that takes one: main refuses the field on any other's spawn.
    providerAccountId: takesAccount(tryGetRendererProvider(config.provider)?.configForm) ? (recorded.providerAccountId ?? config.providerAccountId) : undefined,
    githubIntegration: config.githubIntegration,
    ...(config.alwaysNewConversation === true && !config.shellOnly ? { alwaysNewConversation: true } : {}),
  }
  // SSH Persistent (Phase 3): a reattach spawns with reconnect set. TerminalView
  // computes SSHOptions.reconnect from sshReachedClaudeRunning, so pre-latching it
  // here makes the resumed spawn a reconnect — attach reattaches the live claude,
  // and if the remote session is gone the fresh-create branch adds `--continue`.
  if (opts?.reconnect) session.sshReachedClaudeRunning = true
  // #852: a tab made from a card or by Re-attach (a reconnect) with no saved yes or no starts with a yes: on Default its
  // starts then ask for Standard. Only a config that holds options of a harness whose conversations keep rights has one.
  const holdsRights = listRendererProviders().some((d) => d.conversationRights && d.options && readOptions<unknown>(config, d.id, d.options.field))
  const given = opts?.fullAccessGiven ?? (opts?.reconnect && holdsRights ? true : undefined)
  if (given !== undefined) session.fullAccessGiven = given
  if (opts?.keptOn && session.sessionType === 'ssh') {
    session.remoteVia = 'helper'
    session.remoteDid = opts.keptOn
  }
  if (opts?.resume) {
    session.resumeUuid = opts.resume.uuid
    session.resumeCwd = opts.resume.cwd
  } else if (opts?.startFrom) {
    session.askPrompt = opts.startFrom
    session.startFrom = true
  }
  return session
}

/**
 * The raw launch action: build the session, mark a fresh local session for the
 * resume picker, and add it. Returns the new session id (or '' when blocked).
 * Used by `useLaunchConfig` (plain launch, fresh id) and by the resume surface,
 * which passes the detached remote's original id + reconnect to REATTACH.
 */
export function useLaunchSessionAction(): (config: TerminalConfig, opts?: LaunchSessionOptions) => string {
  const addSession = useSessionStore((s) => s.addSession)
  return useCallback((config: TerminalConfig, opts?: LaunchSessionOptions) => {
    const session = buildLaunchSession(config, opts)
    if (!session) return ''
    // Resume-picker only for a FRESH local Claude session — never a reattach
    // (which reuses an id and is SSH, so this is inert there anyway), and never
    // one that already knows what it opens on (a conversation to resume, or words
    // to start from): a picker would stand between it and its first spawn.
    // A config that starts a new conversation each time opens no list either:
    // its start is marked as a new conversation, on either machine, once it
    // really starts (utils/freshConversation.ts).
    const choosesNothing = !session.resumeUuid && !session.askPrompt
    if (choosesNothing && startsNewConversation(session)) {
      markFreshConversation(session.id, 'when-started')
    } else if (!opts?.sessionId && !session.shellOnly && session.sessionType === 'local' && choosesNothing) {
      markSessionForResumePicker(session.id)
    }
    // 2.1.3-beta.42 (lane REACH41, PR 4): a start that brings back a session its machine keeps (a Re-attach on the Machines page, a
    // press on a left-running card: the only two that pass `keptOn`) can only attach: the spawn that follows carries `attachOnly`
    // (utils/attachOnly.ts), so a machine that no longer holds the session says so and never starts a new one in its place.
    if (opts?.keptOn && session.remoteVia === 'helper' && opts.mayLaunch !== true) markAttachOnly(session.id)
    addSession(session)
    return session.id
  }, [addSession])
}

/**
 * Shared "launch a saved config into a new active session" action. Reused by the
 * centre empty state and the sidebar so every surface takes the EXACT same path.
 * Returns the new session id, or '' when the launch is blocked (its provider off).
 *
 * SSH Persistent — a manual launch ALWAYS starts a NEW session, with a fresh id,
 * immediately. Left-running remotes in the detached registry do NOT interrupt it:
 * there is no resume prompt and no gate on this path (the launch-time dialog was
 * dropped from the design). Resume lives on its own surface, which reattaches by
 * calling `useLaunchSessionAction` with the remote's original id + reconnect —
 * a path this hook's Multi Spawn backstop deliberately does NOT sit on, because
 * a reattach re-adopts a session that already exists rather than making a copy.
 */
export function useLaunchConfig(): (config: TerminalConfig, opening?: LaunchOpening) => string {
  const launch = useLaunchSessionAction()
  return useCallback((config: TerminalConfig, opening?: LaunchOpening) => {
    if (isConfigLaunchBlocked(config)) return ''
    // Allow Multi Spawn backstop: a surface that missed the blocked affordance
    // (a group/section launch-all, a keyboard path, a stale render) still
    // cannot spawn the second copy of a one-at-a-time config.
    if (isMultiSpawnLaunchBlocked(config, liveCountForConfig(config.id))) return ''
    // 2.1.3-beta.45: a remote config whose machine is not set up asks to set it up first, and starts by itself
    // once it is. Nothing is asked before the machines were read.
    const target = targetOf(config)
    const hosts = useHostAccountsStore.getState()
    // A config the start's own door refuses is never asked to set up a machine: its start says what is wrong with it.
    if (target && config.sshConfig && hosts.loaded && hosts.available && !sessionMachine(config, hosts.machines) && !sshStartRefused(config.sshConfig)) {
      useMachineSetupStore.getState().ask(config, () => { launch(config, opening) })
      return ''
    }
    return launch(config, opening)
  }, [launch])
}
