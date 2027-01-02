/**
 * The session helper's place in the app: made once, at every start, plugged into
 * the Machines page (setMachinesSource), told which tabs are saved, and ended
 * at a normal quit. index.ts calls these
 * and nothing else of the helper; update-handlers.ts calls the two for an app
 * update on Windows, and the update dialog's kept tabs (sessionsKeptThroughUpdate).
 */
import { app } from 'electron'
import { migrateConfigToProviderShape } from '../config-manager'
import { logInfo } from '../debug-logger'
import { setMachinesSource } from '../ipc/machines-handlers'
import { peekSessionState } from '../session-state'
import { getLocalSessionSettingsPath } from '../hooks/per-session-settings'
import { beginHelperHooks, endHelperHooks, helperHookEvent, helperHooksTaken } from '../session-signals/hooks'
import { getConductorMcpPort, serveToolStream } from '../conductor-mcp-server'
import { tryGetProvider } from '../providers'
import type { SessionProvider } from '../providers/types'
import { attachInboxHolder, decisionInbox, detachInboxHolder, inboxStateFromHolder, readsHookReply } from '../canvas/decision-inbox'
import { PROVIDER_IDS, type ProviderId } from '../../shared/providers/ids'
import { noKeptTabs, type UpdateKeepTabs } from '../../shared/update-keep'
import type { LocalHandover } from '../../shared/update-handover'
import type { SavedSession, SessionState } from '../../shared/types'
import { bundledHelperPath, helperRootDir } from './install'
import { noteSavedSessions } from '../session-accounts'
import { noteSavedCards } from '../remote-helper/cards-note'
import { killedEndsWait } from '../sessions/process-gone'
import { letGoAtKeptEnd } from '../sessions/release-table'
import { providerOfSession } from '../session-input'
import { SessionHelperManager, getSessionHelper, keptHookFoldersIn, keptSessionIdsIn, setSessionHelper, type ByAssistant, type HelperHookDeps, type HelperInboxDeps, type HelperToolDeps, type SessionHelperServiceState } from './manager'

let notify: (() => void) | null = null

const rootDir = (): string => helperRootDir({ isPackaged: app.isPackaged })
const bundledPath = (): string => bundledHelperPath({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() })

/**
 * 2.1.3-beta.40 (OPT40 PR 8): where a Claude Code tab's hook entries get the
 * version of Claude Code the tab will run: a function main hands over at start
 * (index.ts, which already reads that version), so this file names no harness
 * code outside its package. It answers at once from what the app has read so
 * far and never waits or probes; null is unknown, and unknown (or nothing
 * handed over) is the shell form, which every Claude Code starts. Its answer
 * goes only to the package that says the reading is of its CLI
 * (SessionProvider.versionReadByApp).
 */
let claudeVersionSource: () => string | null = () => null

export function setClaudeVersionSource(peek: () => string | null): void {
  claudeVersionSource = peek
}

/**
 * A held session's hooks through its holder, for the assistant `provider`:
 * while the hooks gateway takes hook events (the signals module's live
 * answer), its hooks are switched to the helper's hook mode, and each event the
 * holder passes on goes to the session signals module under the tab's id, of
 * the kinds its package declares (SessionProvider.heldHookKinds) only. How its
 * hooks reach the holder is the package's to say:
 *  - by a file of the session's (SessionProvider.useHelperHooks; Claude Code's
 *    per-session settings file, the one the PTY manager wrote just after the
 *    spawn call), which is switched to the hook mode;
 *  - else by its launch (ADR-030 S12: a CLI that runs one hook command for
 *    every session of this install, Codex's forwarder, whose trust Codex keys
 *    on the command's text): the declared kinds go in the launch its holder
 *    runs, with the hook mode's variables in its environment, which the
 *    forwarder runs the hook mode from; each event waits in its holder while no
 *    app takes it. A session of one whose take-over writes its hook files again
 *    (SessionProvider.rewriteSessionHooks) is still kept at an app update with
 *    its hook events on the hooks gateway (keptOnGateway).
 */
function hookDeps(provider: ProviderId, p: SessionProvider): HelperHookDeps {
  const common: HelperHookDeps = {
    taking: () => helperHooksTaken(),
    kinds: () => tryGetProvider(provider)?.heldHookKinds,
    began: (appPtyId) => beginHelperHooks(appPtyId),
    event: (appPtyId, e) => helperHookEvent(appPtyId, e),
    ended: (appPtyId) => endHelperHooks(appPtyId),
    // 2.1.3-beta.31: a provider whose CLI reads a hook's
    // reply keeps its sessions' canvas decisions with their holder.
    ...(readsHookReply(p) ? { inbox: helperInboxDeps } : {}),
  }
  if (p.useHelperHooks === undefined) return { ...common, byLaunch: true, ...(p.rewriteSessionHooks !== undefined ? { keptOnGateway: true } : {}) }
  return {
    ...common,
    // 2.1.3-beta.40 (OPT40 PR 8): the Claude Code version the app has read so
    // far (setClaudeVersionSource), at once, never waited for, null while it
    // has none: the entries are a program and its arguments only for one known
    // to be at HOOK_ARGS_MIN_CLAUDE (helper-hook-commands.ts) or later. It is
    // no other CLI's version: a package that does not say it is its own is
    // handed null.
    ...(p.versionReadByApp ? { claudeVersion: () => claudeVersionSource() } : {}),
    // 2.1.3-beta.43 (ADR-061): whether this launch's two tool events may go by
    // http is the package's answer (SessionProvider.heldToolPost), asked of
    // the settings file the switch writes.
    toolPostRefusal: (appPtyId, launch) => tryGetProvider(provider)?.heldToolPost?.refusal({ settingsPath: getLocalSessionSettingsPath(appPtyId), ...launch }) ?? Promise.resolve('its package sends no tool event by http'),
    // The switch itself is the package's: one that throws writes nothing.
    useHelperHooks: (appPtyId, target, onSwitched, claudeVersion) => {
      try {
        return tryGetProvider(provider)?.useHelperHooks?.(appPtyId, target, onSwitched, claudeVersion) ?? 'no-gateway-hooks'
      } catch (err) {
        logInfo(`[session-helper] ${appPtyId}: its hooks could not be switched (${err instanceof Error ? err.name : 'error'})`)
        return 'not-written'
      }
    },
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
 * Conductor tools' server is started. 2.1.3-beta.17 (S16 step 6): a stream
 * given back to a take-over is served with `toolsChanged` for a CLI that lists
 * its tools again on being told (probe P20: Claude Code does; Codex does not).
 */
const toolHost: Pick<HelperToolDeps, 'serve' | 'serving'> = {
  serve: (appPtyId, link, opts) => (opts ? serveToolStream(appPtyId, link, opts) : serveToolStream(appPtyId, link)),
  serving: () => getConductorMcpPort() > 0,
}

/** How the assistant's CLI is pointed at the helper's relay is its package's
 *  to say: by its launch (SessionProvider.heldToolLaunch), or by a tool file of
 *  the session's switched just after the spawn (SessionProvider.useHelperTools).
 *  A package with neither has no tools through a holder. That it lists its
 *  tools again on being told is declared once, on its package
 *  (ProviderRemoteLaunch.listsToolsAgain, 2.1.3-beta.42, PARI42 PR 6), the one
 *  word a tab on a machine asks too (remote-helper/signals.ts). */
function toolDeps(provider: ProviderId, p: SessionProvider): HelperToolDeps | undefined {
  if (p.heldToolLaunch === undefined && p.useHelperTools === undefined) return undefined
  return {
    ...toolHost,
    ...(p.heldToolLaunch !== undefined
      ? { relayLaunch: (appPtyId, launch, relay) => tryGetProvider(provider)?.heldToolLaunch?.(appPtyId, launch, relay) ?? { refused: 'no-tools' as const } }
      : {}),
    ...(p.useHelperTools !== undefined
      ? { useRelayConfig: (appPtyId, relay, onSwitched) => tryGetProvider(provider)?.useHelperTools?.(appPtyId, relay, onSwitched) ?? 'no-conductor' }
      : {}),
    get listsAgain() { return tryGetProvider(provider)?.remoteLaunch?.listsToolsAgain === true ? true : undefined },
  }
}

/** One entry an assistant, made from its registered package each time it is
 *  asked for, so a package registered later is seen: nothing where no package
 *  is registered, or the package has nothing of the kind. */
function byAssistant<T>(of: (provider: ProviderId, p: SessionProvider) => T | undefined): ByAssistant<T> {
  const out: { [assistant: string]: T | undefined } = {}
  for (const id of PROVIDER_IDS) {
    Object.defineProperty(out, id, { enumerable: true, get: () => { const p = tryGetProvider(id); return p ? of(id, p) : undefined } })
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
    // What each assistant's package declares. A session whose package
    // declares no held hook kinds keeps its hooks as they are.
    hooks: byAssistant((id, p) => (p.heldHookKinds !== undefined ? hookDeps(id, p) : undefined)),
    tools: byAssistant(toolDeps),
    // A package with run-screen rules reads its held session's screen and
    // title from the holder (2.1.3-beta.14 B2: Codex's composer rule,
    // providers/codex/session-screen.ts; 2.1.3-beta.31, plan section 3.4: a
    // held Claude Code tab's paste placeholder and canvas markers too,
    // session-input typingFor, not the renderer's view).
    screens: byAssistant((_id, p) => (p.runScreen !== undefined ? true as const : undefined)),
    // 2.1.3-beta.17 (S16 step 5): a session an update kept running is taken
    // over by its restored tab where its package can take one over, when that
    // tab is in the saved file the start restores from (launch-bindings.ts
    // takeOverKeptLaunch).
    takeOver: byAssistant((_id, p) => (p.lifecycle?.takeOver !== undefined ? true as const : undefined)),
    // 2.1.3-beta.38: null when the saved file is missing or does not read,
    // so the records decide (savedStateFromHelperRecords answers the load).
    savedTabs: savedTabIdsAtStart,
    // What a session kept for a tab asked goes with it, where the tab runs no
    // assistant by then: what one that runs asked is its own.
    keptOver: (appPtyId) => { if (providerOfSession(appPtyId) === null) letGoAtKeptEnd(appPtyId) },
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
 * At start-up the helper comes up, every time (2.1.3-beta.44: no setting saved
 * by an earlier build is read or written). A plain terminal a crash left held
 * is kept for its tab, and an agent session a crash or a quit left held is
 * ended, or kept where its tab can take it back. A session an update kept
 * running whose tab is in the saved file this start restores from is kept for
 * that tab to take over (2.1.3-beta.17, S16 step 5).
 */
export function initSessionHelper(onChange: () => void): void {
  notify = onChange
  void ensureManager().start({ atStartup: true })
}

/**
 * 2.1.3-beta.38 (RECP3 PR 3, freeze detection): a span the window's renderer
 * did not answer began (its start, Date.now()) or ended (null), as the beta.34
 * freeze tracking's watch says it (window-watch.ts setWindowSpanListener,
 * which index.ts hands this beside the watchdog's noteWindowSpan): the running
 * mark says so, for the tray (manager.ts noteWindowStall). Nothing when the
 * helper was never made this run.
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
 * the helper was never made this run. Answers how many were let go of.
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
 * The update dialog's kept tabs. Which of the tabs the renderer names (its
 * open local tabs, by kind) an app update now would keep running and show
 * again in the new version, by the update's own rule: what it lets go of, and
 * what it leaves running for the next start to keep again (the manager's
 * tabsKeptThroughUpdate). Only ids that were named go back.
 * None when the helper was never made this run. Lets go of nothing.
 */
export function sessionsKeptThroughUpdate(tabs: UpdateKeepTabs): UpdateKeepTabs {
  const m = getSessionHelper()
  if (!m) return noKeptTabs()
  const kept = m.tabsKeptThroughUpdate(new Set([...tabs.agents, ...tabs.terminals]))
  return { agents: tabs.agents.filter((id) => kept.has(id)), terminals: tabs.terminals.filter((id) => kept.has(id)) }
}

/**
 * 2.1.3-beta.42 (WAIT42 PR 5, #823): how many sessions THIS update keeps running, read before the hand-over starts so the cover says it
 * before the work: the tabs the saved file names, by the update's own rule (the manager's tabsKeptThroughUpdate, the rule the dialog's marks
 * and releaseHeldTerminalsForUpdate go by), and none for "Close sessions" (the choice passed on from the install call). None where the helper
 * was never made this run. Lets go of nothing and writes nothing.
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
 * helper was never made this run. 2.1.3-beta.38: after a crash too; a tab named `atStart` (the window's question at its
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

/** The Services row's reading; null when the helper was never made this run. */
export function sessionHelperServiceState(): SessionHelperServiceState | null {
  return getSessionHelper()?.serviceState() ?? null
}
