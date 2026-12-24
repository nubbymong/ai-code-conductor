/**
 * The session helper's place in the app: made once from the saved setting,
 * plugged into the Machines page (setMachinesSource), switched by Settings,
 * told which tabs are saved, and ended at a normal quit. index.ts calls these
 * and nothing else of the helper; update-handlers.ts calls the two for an app
 * update on Windows, and the update dialog's count (sessionsKeptThroughUpdate).
 */
import { app } from 'electron'
import { migrateConfigToProviderShape, readConfig, readConfigChecked } from '../config-manager'
import { logInfo } from '../debug-logger'
import { setMachinesSource } from '../ipc/machines-handlers'
import { peekSessionState } from '../session-state'
import { getLocalSessionMcpConfigPath, getLocalSessionSettingsPath, switchMcpConfigToHelper } from '../hooks/per-session-settings'
import { switchHooksToHelper } from '../hooks/session-hooks-writer'
import { beginHelperHooks, endHelperHooks, helperHookEvent, helperHooksTaken } from '../session-signals/hooks'
import { getConductorMcpPort, serveToolStream } from '../conductor-mcp-server'
import { tryGetProvider } from '../providers'
import { attachInboxHolder, decisionInbox, detachInboxHolder, inboxStateFromHolder, readsHookReply } from '../canvas/decision-inbox'
import type { ProviderId } from '../../shared/providers/ids'
import { NOTHING_KEPT, type UpdateKeepCounts, type UpdateKeepTabs } from '../../shared/update-keep'
import type { LocalHandover } from '../../shared/update-handover'
import type { SavedSession, SessionState } from '../../shared/types'
import { bundledHelperPath, helperRootDir } from './install'
import { noteSavedSessions } from '../session-accounts'
import { noteSavedCards } from '../remote-helper/cards-note'
import { killedEndsWait } from '../sessions/process-gone'
import { SessionHelperManager, agentRecordsIn, crashMarkIn, getSessionHelper, keptHookFoldersIn, keptSessionIdsIn, removeOldCopiesWithHelperOff, setSessionHelper, type HelperHookDeps, type HelperInboxDeps, type HelperRouting, type HelperToolDeps, type SessionHelperServiceState } from './manager'

/** The settings (Settings, General, Terminal). The plain terminals' is off
 *  unless saved as true; the agent sessions' is on (2.1.3-beta.38) unless an
 *  off is saved past the one-time move (agentSessionsThroughHelperIn). */
export const PLAIN_TERMINALS_SETTING = 'plainTerminalsThroughHelper'
/** 2.1.3-beta.7: local agent sessions (each provider's CLI in a tab) too. */
export const AGENT_SESSIONS_SETTING = 'agentSessionsThroughHelper'
/** 2.1.3-beta.38: the one-time move of a saved off to the new default's on
 *  has run (the renderer's settingsStore.ts migrateAgentHelperDefaultOn sets
 *  it, with the same name). */
export const AGENT_DEFAULT_ON_GUARD = 'agentHelperDefaultOnMigrated'

const savedTrue = (settings: unknown, name: string): boolean =>
  !!settings && typeof settings === 'object' && (settings as Record<string, unknown>)[name] === true

export function plainTerminalsThroughHelperIn(settings: unknown): boolean {
  return savedTrue(settings, PLAIN_TERMINALS_SETTING)
}

/**
 * 2.1.3-beta.38 (crash recovery phase 7, moved into beta.38): on by default.
 * Off only for a saved false the one-time move has passed (its guard saved
 * true): a false without it is the old baked default or a preview's opt-out,
 * which the renderer moves to on at its next hydrate, so main reads it on
 * from the first start after the update, before that save lands. Absent,
 * anything but a boolean false, or no settings at all: on.
 */
export function agentSessionsThroughHelperIn(settings: unknown): boolean {
  if (!settings || typeof settings !== 'object') return true
  const s = settings as Record<string, unknown>
  return !(s[AGENT_SESSIONS_SETTING] === false && s[AGENT_DEFAULT_ON_GUARD] === true)
}

/** Both settings as saved; an unreadable settings file reads as their
 *  defaults (the plain terminals' off, the agent sessions' on), as the
 *  window, which hydrates the defaults, reads it. */
function routing(): HelperRouting {
  try {
    const settings = readConfig<Record<string, unknown>>('settings')
    return { plain: plainTerminalsThroughHelperIn(settings), agents: agentSessionsThroughHelperIn(settings) }
  } catch {
    return { plain: false, agents: agentSessionsThroughHelperIn(null) }
  }
}

/**
 * True only when the settings file reads with both settings off: the
 * start-up clean-up of old copies asks this, not routing(). A file that is
 * there and cannot be read (or does not parse) removes nothing. From
 * 2.1.3-beta.38 a file that is not there reads the agent sessions' default
 * (on), so a new install starts the helper and no clean-up begins. The file
 * is never moved aside here.
 */
function settingsReadAsBothOff(): boolean {
  try {
    const { value, outcome } = readConfigChecked<Record<string, unknown>>('settings', { quarantineUnparseable: false, kept: true })
    if (outcome !== 'ok' && outcome !== 'absent') return false
    return !plainTerminalsThroughHelperIn(value) && !agentSessionsThroughHelperIn(value)
  } catch {
    return false
  }
}

let notify: (() => void) | null = null

const rootDir = (): string => helperRootDir({ isPackaged: app.isPackaged })
const bundledPath = (): string => bundledHelperPath({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() })

/**
 * The start-up clean-up of old helper copies (2.1.3-beta.15, plan section B1),
 * begun by a start with both settings off: null when
 * none began. From 2.1.3-beta.19 (plan section 6.5) it
 * also removes the empty kept folder and the store holding nothing, or only
 * its lock, that a run with a setting on left. A manager made later in the
 * same run (a setting turned on) makes its copy only once this has ended (its
 * copyAfter), which alone keeps that copy in every order; the clean-up also
 * begins no removal once a manager exists (asked before its listing, once
 * after, and again before the kept and store folders). Never rejects.
 */
let oldCopiesCleanUp: Promise<void> | null = null

async function cleanUpOldCopies(): Promise<void> {
  try {
    if (!settingsReadAsBothOff()) return
    await removeOldCopiesWithHelperOff({ root: rootDir(), bundled: bundledPath(), log: (message) => logInfo(message), stop: () => getSessionHelper() !== null })
  } catch { /* nothing more is removed; the next start tries again */ }
}

/**
 * 2.1.3-beta.40 (OPT40 PR 8): where a Claude Code tab's hook entries get the
 * version of Claude Code the tab will run: a function main hands over at start
 * (index.ts, which already reads that version), so this file names no harness
 * code outside its package. It answers at once from what the app has read so
 * far and never waits or probes; null is unknown, and unknown (or nothing
 * handed over) is the shell form, which every Claude Code starts.
 */
let claudeVersionSource: () => string | null = () => null

export function setClaudeVersionSource(peek: () => string | null): void {
  claudeVersionSource = peek
}

/**
 * A held session's hooks through its holder, for `provider`: while the hooks
 * gateway takes hook events (the signals module's live answer), its hooks are
 * switched to the helper's hook mode, and each event the holder passes on
 * goes to the session signals module under the tab's id, of the kinds its
 * package declares (SessionProvider.heldHookKinds) only. `how` is how its
 * hooks reach the holder:
 *  - 'settings' (Claude Code, 2.1.3-beta.8, plan section A4): the tab's
 *    per-session settings file (the one the PTY manager wrote just after the
 *    spawn call) is switched to the hook mode.
 *  - 'launch' (2.1.3-beta.18, ADR-030 S12: a CLI that runs one hook command
 *    for every session of this install, Codex's forwarder, whose trust Codex
 *    keys on the command's text): the declared kinds go in the launch its
 *    holder runs, with the hook mode's variables in its environment, which
 *    the forwarder runs the hook mode from; each event waits in its holder
 *    while no app takes it. keptOnGateway is true because that provider's
 *    take-over writes its hook file again (Codex: providers/codex/lifecycle.ts
 *    codexTakeOver), so a session of it whose hook events stay on the hooks
 *    gateway is still kept at an app update. A provider added here with
 *    'launch' must have such a take-over, or its kept sessions lose their
 *    hook events.
 */
function hookDeps(provider: ProviderId, how: 'settings' | 'launch'): HelperHookDeps {
  const common: HelperHookDeps = {
    taking: () => helperHooksTaken(),
    kinds: () => tryGetProvider(provider)?.heldHookKinds,
    began: (appPtyId) => beginHelperHooks(appPtyId),
    event: (appPtyId, e) => helperHookEvent(appPtyId, e),
    ended: (appPtyId) => endHelperHooks(appPtyId),
    // 2.1.3-beta.31: a provider whose CLI reads a hook's
    // reply keeps its sessions' canvas decisions with their holder.
    ...(readsHookReply(tryGetProvider(provider)) ? { inbox: helperInboxDeps } : {}),
  }
  if (how === 'launch') return { ...common, byLaunch: true, keptOnGateway: true }
  return {
    ...common,
    // 2.1.3-beta.40 (OPT40 PR 8): the Claude Code version the app has read so
    // far (setClaudeVersionSource), at once, never waited for, null while it
    // has none: the entries are a program and its arguments only for one known
    // to be at HOOK_ARGS_MIN_CLAUDE (helper-hook-commands.ts) or later.
    claudeVersion: () => claudeVersionSource(),
    // 2.1.3-beta.43 (ADR-061): whether this launch's two tool events may go by
    // http is the package's answer (SessionProvider.heldToolPost), asked of
    // the settings file the switch writes.
    toolPostRefusal: (appPtyId, launch) => tryGetProvider(provider)?.heldToolPost?.refusal({ settingsPath: getLocalSessionSettingsPath(appPtyId), ...launch }) ?? Promise.resolve('its package sends no tool event by http'),
    useHelperHooks: (appPtyId, target, onSwitched, claudeVersion) => switchHooksToHelper({ settingsPath: getLocalSessionSettingsPath(appPtyId), sessionId: appPtyId, target, ...(claudeVersion !== undefined ? { claudeVersion } : {}), ...(onSwitched ? { onSwitched } : {}) }),
  }
}

/** 2.1.3-beta.31: a held session's canvas decisions through
 *  its holder go to the app's record (canvas/decision-inbox.ts). */
const helperInboxDeps: HelperInboxDeps = {
  attach: (appPtyId, port) => attachInboxHolder(appPtyId, port),
  detach: (appPtyId, port) => detachInboxHolder(appPtyId, port),
  state: (appPtyId, items, port) => inboxStateFromHolder(appPtyId, items, port),
  noReply: (appPtyId, why) => decisionInbox()?.noteRoute(appPtyId, why),
}

/**
 * A held session's Conductor tools through its holder (2.1.3-beta.11, plan
 * section B2): each tool stream its holder opens is served by the tool host
 * (conductor-mcp-server.ts serveToolStream) for the tab's session, while the
 * Conductor tools' server is started. A Claude Code session's per-session MCP
 * config file (the one the PTY manager wrote just after the spawn call) is
 * switched to the helper's relay; a Codex session's launch is given its relay
 * form by the Codex package (heldToolLaunch). 2.1.3-beta.17 (S16 step 6): a
 * stream given back to a take-over is served with `toolsChanged` for Claude
 * Code, which lists its tools again on being told (probe P20); Codex does not.
 */
const toolHost: Pick<HelperToolDeps, 'serve' | 'serving'> = {
  serve: (appPtyId, link, opts) => (opts ? serveToolStream(appPtyId, link, opts) : serveToolStream(appPtyId, link)),
  serving: () => getConductorMcpPort() > 0,
}
const helperToolDeps: Partial<Record<ProviderId, HelperToolDeps>> = {
  claude: { ...toolHost, useRelayConfig: (appPtyId, relay, onSwitched) => switchMcpConfigToHelper({ configPath: getLocalSessionMcpConfigPath(appPtyId), sessionId: appPtyId, relay, ...(onSwitched ? { onSwitched } : {}) }) },
  codex: { ...toolHost, relayLaunch: (appPtyId, launch, relay) => tryGetProvider('codex')?.heldToolLaunch?.(appPtyId, launch, relay) ?? { refused: 'no-tools' } },
}

/** Each provider's tool deps with `listsAgain` read from the provider's own package when it is asked
 *  (ProviderRemoteLaunch.listsToolsAgain), the one word a tab on a machine asks too (remote-helper/signals.ts): a CLI that lists its
 *  tools again on being told is declared once, on its package (2.1.3-beta.42, PARI42 PR 6). Read at each use, so a package registered
 *  later is seen. */
function withListsAgainOfPackage(deps: Partial<Record<ProviderId, HelperToolDeps>>): Partial<Record<ProviderId, HelperToolDeps>> {
  const out: Partial<Record<ProviderId, HelperToolDeps>> = {}
  for (const id of Object.keys(deps) as ProviderId[]) {
    const one = deps[id]
    if (one) out[id] = { ...one, get listsAgain() { return tryGetProvider(id)?.remoteLaunch?.listsToolsAgain === true ? true : undefined } }
  }
  return out
}

function ensureManager(): SessionHelperManager {
  const existing = getSessionHelper()
  if (existing) return existing
  const m = new SessionHelperManager({
    root: rootDir(),
    bundled: bundledPath(),
    log: (message) => logInfo(message),
    // Claude Code's sessions by their settings file; Codex's by their launch
    // (2.1.3-beta.18). Another provider's session keeps its hooks as they are.
    hooks: { claude: hookDeps('claude', 'settings'), codex: hookDeps('codex', 'launch') },
    tools: withListsAgainOfPackage(helperToolDeps),
    // 2.1.3-beta.14 B2: Codex's composer rule reads a held session's screen
    // and title from its holder (providers/codex/session-screen.ts).
    // 2.1.3-beta.31 (plan section 3.4): Claude Code's too: a
    // held tab's paste placeholder and canvas markers read its holder's
    // screen (session-input typingFor), not the renderer's view.
    screens: { claude: true, codex: true },
    // 2.1.3-beta.17 (S16 step 5): a Claude Code or Codex session an update
    // kept running is taken over by its restored tab, when that tab is in the
    // saved file the start restores from (launch-bindings.ts takeOverKeptLaunch).
    takeOver: { claude: true, codex: true },
    // 2.1.3-beta.38: null when the saved file is missing or does not read,
    // so the records decide (savedStateFromHelperRecords answers the load).
    savedTabs: savedTabIdsAtStart,
    ...(oldCopiesCleanUp ? { copyAfter: oldCopiesCleanUp } : {}),
    // 2.1.3-beta.37 (lane TRAY37): the helper's tray icon (Windows) watches
    // this process, and its menu opens the installed app; a dev run, which
    // runs from electron.exe, has no installed app to open.
    tray: { appPid: process.pid, open: app.isPackaged ? process.execPath : null },
  })
  m.onChange(() => notify?.())
  setSessionHelper(m)
  setMachinesSource(m)
  return m
}

/**
 * At start-up: with either setting on, the helper comes up; a plain terminal
 * a crash left held is kept for its tab, and an agent session is ended (its
 * tab resumes the conversation). Both off: nothing is made, unless the last
 * run with the helper on did not quit normally, or left an agent session
 * held (a quit that could not wait for its end) or a record of one an
 * update kept running (S16 step 4). Then the helper comes up
 * all the same, carrying nothing new, to end those agent sessions before
 * their tabs start their CLIs again (and keep a crash's plain terminals for
 * their tabs). Both off with none of those: the old helper copies an earlier
 * run left are removed (2.1.3-beta.15, cleanUpOldCopies), with the empty kept
 * folder and the store holding nothing, or only its lock, that a run with a
 * setting on left (2.1.3-beta.19).
 * With the agent sessions' setting on, a session an update kept running whose
 * tab is in the saved file this start restores from is kept for that tab to
 * take over (2.1.3-beta.17, S16 step 5).
 */
export function initSessionHelper(onChange: () => void): void {
  notify = onChange
  const { plain, agents } = routing()
  if (!plain && !agents && !crashMarkIn(rootDir()) && !agentRecordsIn(rootDir())) {
    oldCopiesCleanUp = cleanUpOldCopies()
    return
  }
  void ensureManager().start({ atStartup: true, plain, agents })
}

/** After a settings save: each switch applies to the next terminal at once. */
export function applySessionHelperSettings(): void {
  const { plain, agents } = routing()
  if (plain || agents) {
    const m = ensureManager()
    if (!m.isEnabled()) void m.start({ atStartup: false, plain, agents })
    else m.setRouting({ plain, agents })
  } else {
    // Off: the page reads the helper as off; terminals already through it
    // keep running until their tabs close.
    getSessionHelper()?.stopRouting()
  }
}

/**
 * 2.1.3-beta.38 (RECP3 PR 3, freeze detection): a span the window's renderer
 * did not answer began (its start, Date.now()) or ended (null), as the beta.34
 * freeze tracking's watch says it (window-watch.ts setWindowSpanListener,
 * which index.ts hands this beside the watchdog's noteWindowSpan): the running
 * mark says so, for the tray (manager.ts noteWindowStall). Nothing when the
 * helper was never switched on this run.
 */
export function noteSessionHelperWindow(sinceMs: number | null): void {
  getSessionHelper()?.noteWindowStall(sinceMs !== null)
}

/** The tabs the app saved (ids, names and, the account each
 *  runs on), for the Machines page. */
export function noteSessionHelperTabs(state: { sessions?: ReadonlyArray<{ id: string; label?: string; customName?: string; profileId?: unknown; providerAccountId?: unknown }> } | null | undefined): void {
  getSessionHelper()?.noteSavedTabs(Array.isArray(state?.sessions) ? state!.sessions : [])
  noteSavedSessions(state)
  // 2.1.3-beta.42 (REACH41 PR 5): the left-running cards of the same state wait on their machines' owner (remote-helper/cards-note.ts).
  noteSavedCards(state)
}

/**
 * An app update on Windows, just before every PTY is killed (update-handlers.ts):
 * the held plain and partner terminals whose tabs the next start restores are
 * let go of instead of ended, for the new version to show again, and so is a
 * held agent session whose tools go through its holder, recorded for the next
 * start (2.1.3-beta.14, S16 step 4: the manager's releaseForUpdate), whose
 * restored tab takes it over where its provider's take-over is wired
 * (2.1.3-beta.17, S16 step 5: takeOver above), else the start ends it. Those tabs
 * are read from the saved file itself, because "Close without saving" clears
 * it without a save the manager hears of; a cleared file, or one that cannot
 * be read, lets go of nothing (those tabs end as before).
 * `choice` is what the user chose at the update, passed on from the install
 * call: `discarded` only when they chose "Close sessions" on the update
 * dialog. Then the manager is told no set at all, so it lets go of nothing
 * and also ends the kept terminals no tab shows. Without it (Save, or an
 * update with no tab open, which shows no dialog) those kept terminals run
 * on. The choice is never read from the saved file: "Close sessions" with a
 * remote left running writes a file with no tab in it instead of clearing
 * it, and "Don't open" on the Resume sessions window clears it with no choice made at
 * the update (section B3). What the manager ends is waited for,
 * UPDATE_END_WAIT_MS at most, since the app exits next. Nothing is done when
 * the helper was never switched on this run. Answers how many were let go of.
 */
export async function releaseHeldTerminalsForUpdate(choice: UpdateChoice = {}): Promise<number> {
  const m = getSessionHelper()
  if (!m) return 0
  const n = m.releaseForUpdate(choice.discarded === true ? null : savedTabIds())
  let timer: NodeJS.Timeout | undefined
  await Promise.race([m.endsForUpdate(), new Promise<void>((r) => { timer = setTimeout(r, UPDATE_END_WAIT_MS) })]).finally(() => clearTimeout(timer))
  return n
}

/**
 * The update dialog's count. How many of the tabs the
 * renderer names (its open local tabs, by kind) an app update now would keep
 * running and show again in the new version, by the update's own rule: what
 * it lets go of, and what it leaves running for the next start to keep again
 * (the manager's tabsKeptThroughUpdate). Counts only.
 * None when the helper was never switched on this run. Lets go of nothing.
 */
export function sessionsKeptThroughUpdate(tabs: UpdateKeepTabs): UpdateKeepCounts {
  const m = getSessionHelper()
  if (!m) return { ...NOTHING_KEPT }
  const kept = m.tabsKeptThroughUpdate(new Set([...tabs.agents, ...tabs.terminals]))
  const count = (ids: readonly string[]) => new Set(ids.filter((id) => kept.has(id))).size
  return { agents: count(tabs.agents), terminals: count(tabs.terminals) }
}

/**
 * 2.1.3-beta.42 (WAIT42 PR 5, #823): how many sessions THIS update keeps running, read before the hand-over starts so the cover says it
 * before the work: the tabs the saved file names, by the update's own rule (the manager's tabsKeptThroughUpdate, the rule the dialog's count
 * and releaseHeldTerminalsForUpdate go by), and none for "Close sessions" (the choice passed on from the install call). None where the helper
 * was never switched on this run. Lets go of nothing and writes nothing.
 */
export function keptThroughThisUpdate(choice: UpdateChoice = {}): number {
  const m = getSessionHelper()
  if (!m || choice.discarded === true) return 0
  try { return m.tabsKeptThroughUpdate(savedTabIds()).size } catch { return 0 }
}

/**
 * 2.1.3-beta.34 (lane UH): what came of these
 * restored local tabs' sessions through the app update this start follows
 * (the manager's handoverOutcomes): kept, stopped, notKept (this start ended
 * it by its own rule), or left out when nothing kept it. None when the
 * helper was never switched on this run. 2.1.3-beta.38: after a crash too; a tab named `atStart` (the window's question at its
 * load) only after a crash, never right after an update.
 */
export function localHandoverOutcomes(tabs: ReadonlyArray<{ id: string; terminal: boolean; atStart?: boolean }>): Promise<Map<string, LocalHandover>> {
  const m = getSessionHelper()
  return m ? m.handoverOutcomes(tabs) : Promise.resolve(new Map())
}

/** What the user chose at an app update: `discarded` only for "Close sessions"
 *  on the update dialog. Nothing passed is Save. */
export interface UpdateChoice {
  discarded?: boolean
}

/** 2.1.3-beta.38: the tab ids in the saved file this start restores from;
 *  null when the file is missing (or cleared) or does not read, so the
 *  session helper's records decide which tabs come back. */
function savedTabIdsAtStart(): Set<string> | null {
  try {
    const state = peekSessionState()
    if (!state) return null
    return new Set(state.sessions.map((s) => s?.id).filter((id): id is string => typeof id === 'string'))
  } catch {
    return null
  }
}

/**
 * 2.1.3-beta.38 (crash recovery phase 3, "Sessions outlive the app"): what
 * the session load answers when the saved file is missing or does not read
 * after a run that did not quit: the tabs the session helper's records name
 * (one record for each agent session it held for a tab), each entry read by
 * the saved file's own reader (config-manager.ts migrateConfigToProviderShape,
 * as session-state.ts reads each entry), with the conversation and folder the
 * record holds as its resume target. Null when no record carries a tab, and
 * on any start but one after such a run.
 */
export function savedStateFromHelperRecords(): SessionState | null {
  const records = getSessionHelper()?.tabsFromRecords() ?? []
  const sessions: SavedSession[] = []
  for (const r of records) {
    if (!r.tab || sessions.some((s) => s.id === r.label)) continue
    let entry: SavedSession
    try { entry = migrateConfigToProviderShape(r.tab) as SavedSession } catch { continue }
    if (!entry || typeof entry !== 'object' || entry.id !== r.label) continue
    sessions.push(r.conversation && r.folder ? { ...entry, resumeUuid: r.conversation, resumeCwd: r.folder } : entry)
  }
  if (sessions.length === 0) return null
  logInfo(`[session-helper] the saved tabs file is missing or did not read, so the session load answers the ${sessions.length} tab(s) the session helper's records name`)
  return { sessions, activeSessionId: sessions[0].id, savedAt: Math.max(0, ...records.map((r) => r.at)) }
}

/**
 * 2.1.3-beta.38: the session:load step (index.ts) with the session helper's
 * records as its answer when the saved file gives none (missing or does not
 * read): savedStateFromHelperRecords. A saved file that reads is answered as
 * it is: the records never override it. Then the sessions kept for tabs the
 * answer does not bring back are ended (the manager's tabsLoaded).
 */
export function loadOrHelperRecords(load: () => Promise<SessionState | null>): () => Promise<SessionState | null> {
  return async () => {
    const state = (await load()) ?? savedStateFromHelperRecords()
    try { getSessionHelper()?.tabsLoaded(new Set((state?.sessions ?? []).map((s) => s?.id).filter((id): id is string => typeof id === 'string'))) } catch { /* the load goes on */ }
    return state
  }
}

/** The tab ids in the saved file the next start restores from: none when the
 *  file is cleared, and none when it cannot be read. */
function savedTabIds(): Set<string> {
  try {
    const ids = (peekSessionState()?.sessions ?? []).map((s) => s?.id).filter((id): id is string => typeof id === 'string')
    return new Set(ids)
  } catch {
    return new Set()
  }
}

/** How long an update waits for what releaseHeldTerminalsForUpdate sent: its ends, and its holders' answers to a let-go (B1f). A quit's own bound. */
export const UPDATE_END_WAIT_MS = 1500

/** The update's installer could not be started: what was let go of is kept
 *  for its tab, and listed on the Machines page; an agent session let go of
 *  is ended, and what it left goes. */
export function reclaimReleasedTerminals(): void {
  getSessionHelper()?.reclaim()
}

/**
 * The tabs whose per-session files the start-up sweeps leave (index.ts;
 * 2.1.3-beta.14, S16 step 4): those of the agent sessions
 * the helper keeps for the next run, by its records of sessions an update
 * kept running. Read from the helper's folder, so it answers with the helper
 * off too.
 */
export function sessionHelperKeptIds(): Set<string> {
  try {
    return keptSessionIdsIn(rootDir())
  } catch {
    return new Set()
  }
}

/** The Codex hook folders the same records name, for the sweep of left-behind
 *  hook folders to pass by (index.ts, the Codex hook preparation). */
export function sessionHelperKeptHookFolders(): string[] {
  try {
    return keptHookFoldersIn(rootDir())
  } catch {
    return []
  }
}

/** How long a quit waits for the holders to say they ended. */
export const QUIT_WAIT_MS = 1500

let quitWait: Promise<void> | null = null

/** At a normal quit, after every PTY was killed: the end messages go now. */
export function shutdownSessionHelper(): void {
  const ended = getSessionHelper()?.shutdown()
  if (!ended) return
  let timer: NodeJS.Timeout | undefined
  quitWait = Promise.race([ended, new Promise<void>((r) => { timer = setTimeout(r, QUIT_WAIT_MS) })]).finally(() => clearTimeout(timer))
}

/**
 * The app's will-quit: held once, for at most QUIT_WAIT_MS, while the holders
 * answer their ends, then the app exits. Anything still not ended (a terminal
 * that was still starting) ends by its away clock, and the next start ends it
 * too.
 *
 * 2.1.3-beta.40 (QSTALL40, issue 808): the same hold also waits, for at most
 * KILLED_END_WAIT_MS, for node-pty's exit calls of the terminals the quit
 * killed on this computer (not through the helper), so none runs while Node
 * frees its environment (process-gone.ts, killedEndsWait). With the helper off
 * that wait alone holds the quit; with neither to wait for, nothing is held and
 * the app ends as it would. The app exits when both have answered; `killed` is
 * the second wait, given only by the unit test.
 */
export function holdQuitForSessionHelper(e: { preventDefault(): void }, exit: () => void = () => app.exit(0), killed: () => Promise<void> | null = killedEndsWait): void {
  const waits: Array<Promise<void>> = []
  if (quitWait) waits.push(quitWait)
  quitWait = null
  const ends = killed()
  if (ends) waits.push(ends)
  if (waits.length === 0) return
  e.preventDefault()
  void Promise.all(waits).then(exit, exit)
}

/** The Services row's reading; null when the helper was never switched on this run. */
export function sessionHelperServiceState(): SessionHelperServiceState | null {
  return getSessionHelper()?.serviceState() ?? null
}
