import { join } from 'node:path'
import { homedir } from 'node:os'
import { TokenomicsSupervisor } from './tk-supervisor'
import { forkTokenomicsWorker, appProcessMetrics } from './fork-tokenomics-worker'
import { getAllPricing, fetchModelPricing } from './tk-pricing'
import { readConfig, readConfigChecked } from '../config-manager'
import { onRegistryReload } from '../model-registry-service'
import { getDataDirectory, getResourcesDirectory } from '../data-paths'
import type { TkConfigDim, TkSessionsRoot, TkAccountKey } from './tk-types'
import { TK_SESSION_ACCOUNTS_KEPT, tkAccountKey, tkExcludedAccounts, tkSessionUuidOk } from './tk-types'
import { FIGURES_PARTS, tkSessionAccountKeyOk } from '../providers/compose-figures'
import type { ProviderId } from '../../shared/providers/ids'
import { getAccountsService } from '../provider-accounts'
import { logError, logWarn } from '../debug-logger'
import { IPC } from '../../shared/ipc-channels'

/**
 * Reserved attribution id for the Ask Conductor help session (#465). Its spend
 * is real but it is not project work, so it must not pollute the "External /
 * no config" bucket the cost views use for unrecognised spend. The help
 * session's cwd is the staged `<resources>/help` workspace, so a synthetic
 * config dim pointing there lets the ordinary cwd->config matcher file it
 * under its own labeled row. Saved-config ids are crypto-random hex
 * (shared/id.ts), so this literal can never collide with one.
 */
export const TK_HELP_CONFIG_ID = '__ask-help__'

let _sup: TokenomicsSupervisor | null = null
let _unsubReload: (() => void) | null = null
let _unsubAccounts: (() => void) | null = null

// Tokenomics is an optional service (2.1.3-beta.4). Settings holds its
// switch (`tokenomicsEnabled`, on unless it is exactly false) and the
// accounts its figures leave out (`tokenomicsExcludedAccounts`). Off, no
// supervisor exists: no worker is forked and nothing beside it runs (no
// pricing refresh for it, no registry reload listener, no account folder
// following), and getTokenomicsSupervisor() answers null. What was recorded
// stays in the database, and the worker keeps each file's progress there, so
// switching it on, at start-up or later, reads only what was written since.
//
// And it does no work while nothing wants it (2.1.3-beta.39). On is not a
// worker, it is a service that wakes when something asks, and sleeps again 60
// s after the last thing let go. Asleep there is no worker, no pricing
// refresh, no registry listener, no account folder follower and no timer, and
// the app starting or the settings being saved starts none of them. Three
// things wake it:
//
// - the page (holdTokenomics): the worker watches the transcript folders, as
//   it always did, for as long as the page is open;
// - a read (withTokenomics) and an attribution (noteTokenomicsSessionAccount):
//   a short wake, a worker opened not watching that does its one thing and is
//   let go. A hold taken meanwhile tells that same worker to watch.
//
// What was written while it slept is read from each file's saved place at the
// next watch, so opening the page catches up and nothing is lost.

/** How long a worker stays after the last hold or short wake let go. A tab
 *  switched away and back inside it costs nothing (no second worker, no
 *  second walk). */
export const TK_GRACE_MS = 60_000

/** How the app started the service (index.ts), kept so the switch can start
 *  it later. Null before that and after quit. */
let _emit: ((channel: string, payload: unknown) => void) | null = null
/** The switch as last read from the saved settings. */
let _enabled = true
/** The accounts the figures leave out, as last read. */
let _excluded: TkAccountKey[] = []
/** A read of the saved settings has given an answer since the app came up. */
let _settingsRead = false
/** The log has said the saved settings cannot be read: once, until they can. */
let _unreadableLogged = false
/** Told of every supervisor as it starts: the IPC layer forwards its pushes. */
const _startSubs = new Set<(sup: TokenomicsSupervisor) => void>()
/** Session attributions for the next supervisor: the ones a stopped one
 *  still held, and the ones made while none ran (Tokenomics switched off,
 *  or not started yet). The latest per session, the oldest dropped past the
 *  supervisor's own bound. */
const _keptSessionAccounts = new Map<string, { accountKey: TkAccountKey; transcriptPath?: string }>()
/** Page holds and short wakes in hand: the worker is stopped (after the
 *  grace) when both are none. */
let _holds = 0
let _leases = 0
/** The one timer the service ever arms: the grace before a worker with
 *  nothing holding it is stopped. */
let _graceTimer: ReturnType<typeof setTimeout> | null = null
/** Moved on at quit, so a release or a short wake that ends after it is of
 *  no account. */
let _epoch = 0
/** Each assistant's account folders last named, and as what key: kept across
 *  sleeps, so a worker is opened with them and told them only when they
 *  have changed (one walk per wake, not two). */
const _folders = new Map<ProviderId, { key: string; dirs: TkSessionsRoot[] }>()

/** The Tokenomics switch in a saved settings object: on unless it is exactly
 *  false, so settings saved before the switch existed read as on. Settings
 *  that cannot be read are not an object to ask (readSavedSettings). */
export function tokenomicsEnabledIn(settings: unknown): boolean {
  return !(settings && typeof settings === 'object' && (settings as { tokenomicsEnabled?: unknown }).tokenomicsEnabled === false)
}

/** The saved settings, or null when they cannot be read (never "none"): the
 *  rule the provider switches follow (provider-accounts.ts readSettings). No
 *  settings file yet is a fresh install and reads as empty; a file that is
 *  there but cannot be read or parsed, or holds no object, is no answer. The
 *  file is never moved aside from here. */
function readSavedSettings(): Record<string, unknown> | null {
  try {
    const r = readConfigChecked<Record<string, unknown>>('settings', { quarantineUnparseable: false, kept: true })
    if (r.outcome === 'absent') return {}
    if (r.outcome !== 'ok' || !r.value || typeof r.value !== 'object') return null
    return r.value
  } catch {
    // A reader that throws has read nothing.
    return null
  }
}

/** Whose sessions an account folder holds (usage track MP9): this computer's
 *  own sign-in is `<id>:external`, an account's folder `<id>:<accountId>`, and
 *  a folder no account owns yet is not recorded. */
export function accountSessionsRoot(id: ProviderId, r: { dir: string; accountId: string | null; external: boolean }): TkSessionsRoot {
  return { dir: r.dir, accountKey: tkAccountKey(id, r.external ? 'external' : r.accountId) }
}

/** Keep an assistant's account folders as named now, and tell a running worker. */
function nameAccountFolders(id: ProviderId, dirs: TkSessionsRoot[]): void {
  _folders.set(id, { key: JSON.stringify(dirs), dirs })
  _sup?.setAccountFolders(id, dirs)
}

/** WP2 (plan A13): each account runs in its own folder and writes its
 *  transcripts there, so the index follows those folders as accounts are
 *  added, removed or signed out, beside this computer's own. Each folder goes
 *  with its account's key (MP9). One follower for each assistant whose
 *  accounts keep folders of their own. */
function followAccountFolders(): void {
  const svc = getAccountsService()
  const stops: Array<() => void> = []
  for (const { id, owner } of FIGURES_PARTS) {
    if (owner !== 'folder') continue
    // MP9 round 1 (Q-4): the index settles its one-off attribution only once
    // it has been told the account folders, so it is told "none" when there
    // is no accounts service to ask.
    if (!svc) { nameAccountFolders(id, []); continue }
    let running = false
    let again = false
    // This follower is of the worker it was started with: once that is stopped
    // it names nothing, so a late answer never reaches the next one.
    let stopped = false
    const refresh = async (): Promise<void> => {
      if (running) { again = true; return }
      running = true
      try {
        do {
          again = false
          const roots = await svc.sessionsRoots(id)
          if (stopped) return
          // The registry not read yet: nothing is named until it is (lens B).
          if (roots === null) continue
          const dirs = roots.map((r) => accountSessionsRoot(id, r))
          if (JSON.stringify(dirs) !== _folders.get(id)?.key) nameAccountFolders(id, dirs)
        } while (again)
      } catch (err) {
        logError(`[tokenomics] ${id[0].toUpperCase()}${id.slice(1)} account folders not refreshed: ${(err as Error)?.message ?? err}`)
        // Never named yet: none for now (Q-4), so the index is not held back;
        // a later refresh names them.
        if (!stopped && !_folders.has(id)) nameAccountFolders(id, [])
      } finally {
        running = false
      }
    }
    const unsub = svc.subscribe(() => { void refresh() })
    stops.push(() => { stopped = true; unsub() })
    void refresh()
  }
  _unsubAccounts = () => { for (const stop of stops) stop() }
}

// Minimal shape of a saved config we attribute usage to. Defined locally rather
// than importing the renderer-store `TerminalConfig` (main must not import from
// the renderer; only these three fields are needed here).
interface SavedConfigRecord { id: string; label: string; workingDirectory?: string }

function loadConfigDims(): TkConfigDim[] {
  const configs = readConfig<SavedConfigRecord[]>('configs') ?? []
  const dims = configs
    .filter((c): c is SavedConfigRecord & { workingDirectory: string } => !!c.workingDirectory)
    .map((c) => ({ configId: c.id, label: c.label, workingDirectory: c.workingDirectory }))
  // Ask Conductor 'help' bucket (#465). The matcher is longest-prefix, so this
  // synthetic dim only ever claims spend from inside `<resources>/help` itself;
  // it cannot shadow a real config (and getResourcesDirectory never throws —
  // it falls back under the data directory before the user picks one). Known
  // edge, shared with every saved config: the worker's isJunkCwd runs first,
  // so a resources dir under a junk-flagged segment (temp/, windows/) sends
  // this spend to "External / no config" instead. Fails safe, never wrong.
  dims.push({ configId: TK_HELP_CONFIG_ID, label: 'Ask Conductor', workingDirectory: join(getResourcesDirectory(), 'help') })
  return dims
}

/** The app has come up: remember how to push, and read the saved settings.
 *  Nothing starts (2.1.3-beta.39): the service is asleep until the page, a
 *  read or an attribution wakes it. */
export function initTokenomics(opts: { emit: (channel: string, payload: unknown) => void }): void {
  _emit = opts.emit
  applyTokenomicsSettings()
}

/** Read the saved settings and make the service match them: called as the
 *  app comes up and each time the settings are saved. Off stops the worker
 *  and what runs beside it, at once. On starts nothing by itself: the
 *  service sleeps until something asks, except that a page that is holding
 *  it when it is switched on gets its worker now. The accounts left out
 *  apply to the next query. Does nothing to a service the app has not
 *  started yet, or has shut down. */
export function applyTokenomicsSettings(): void {
  const settings = readSavedSettings()
  if (settings !== null) {
    _settingsRead = true
    _unreadableLogged = false
    _enabled = tokenomicsEnabledIn(settings)
    _excluded = tkExcludedAccounts(settings.tokenomicsExcludedAccounts)
  } else {
    // No answer. The last values read stand, as a provider's saved switch
    // does (accounts-service savedPreference): a running worker is not
    // stopped, a stopped one is not started, and the accounts left out stay
    // left out. With nothing read yet, no answer is never a yes: it does
    // not start until a later read gives one.
    if (!_settingsRead) { _enabled = false; _excluded = [] }
    if (!_unreadableLogged) {
      _unreadableLogged = true
      logWarn(`[tokenomics] the saved settings could not be read: ${_settingsRead ? 'it stays as it was last set' : 'it is not started'} until they can be`)
    }
  }
  if (!_enabled) { stopTokenomics(); return }
  if (_holds > 0) wake(true)
}

/** True when Tokenomics is on and no worker runs: it wakes when the page, a
 *  read or an attribution asks (its row in Services reads Asleep). */
export function isTokenomicsAsleep(): boolean { return _enabled && _emit !== null && _sup === null }

/** The worker, running: start it when it is not, and when `watching` (a page
 *  holds it) make it watch. Null when Tokenomics is off or the app has not
 *  started the service. Cancels the grace: whoever called wants it. */
function wake(watching: boolean): TokenomicsSupervisor | null {
  if (!_enabled || !_emit) return null
  clearGrace()
  if (!_sup) startTokenomics(_emit, watching)
  else if (watching) _sup.setWatching()
  return _sup
}

/** Stop the worker 60 s after the last hold and short wake let go (later only
 *  when it is in the middle of a long step); none is armed while one is in
 *  hand, or when there is no worker. */
function armGrace(): void {
  if (_graceTimer || !_sup || _holds > 0 || _leases > 0) return
  const timer = setTimeout(() => {
    _graceTimer = null
    if (_holds !== 0 || _leases !== 0) return
    // TKST43: a worker in a long step is not stopped in the middle of it, nor
    // before one that follows at once, but after, when still nothing wants it
    // and no new grace runs.
    const sup = _sup
    sup?.whenBack(() => { if (sup === _sup && !_graceTimer && _holds === 0 && _leases === 0) stopTokenomics() })
  }, TK_GRACE_MS)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  _graceTimer = timer
}

function clearGrace(): void {
  if (_graceTimer) { clearTimeout(_graceTimer); _graceTimer = null }
}

/** The Tokenomics page is on screen (2.1.3-beta.39): the worker runs
 *  watching until the returned release is called, and for the grace after.
 *  A release is made once however often it is called. Taken while Tokenomics
 *  is off, it starts the worker when it is switched on. */
export function holdTokenomics(): () => void {
  _holds++
  wake(true)?.setOnScreen(true)
  const epoch = _epoch
  let released = false
  return () => {
    if (released || epoch !== _epoch) return
    released = true
    _holds--
    if (_holds === 0) _sup?.setOnScreen(false)
    armGrace()
  }
}

/** A short wake: run `fn` against a worker that is ready, starting one
 *  (opened not watching) when none runs, and let it go after. The worker
 *  stays for the grace; a page that holds it meanwhile makes it watch.
 *  Rejects when Tokenomics is off or not started. A worker that does not
 *  come up is not waited for past the query timeout: `fn` is called, and its
 *  query says so. */
export async function withTokenomics<T>(fn: (sup: TokenomicsSupervisor) => Promise<T> | T): Promise<T> {
  const epoch = _epoch
  _leases++
  try {
    const sup = wake(_holds > 0)
    if (!sup) throw new Error('tokenomics service not running')
    await sup.whenReady().catch(() => { /* fn answers for a worker that is not up */ })
    return await fn(sup)
  } finally {
    if (epoch === _epoch) { _leases--; armGrace() }
  }
}

function startTokenomics(emit: (channel: string, payload: unknown) => void, watching: boolean): void {
  if (_sup) return
  // Best-effort pricing refresh (LiteLLM 24h cache); never block startup.
  void fetchModelPricing().catch(() => {})
  const sup = new TokenomicsSupervisor({
    forkChild: forkTokenomicsWorker,
    dbPath: join(getDataDirectory(), 'tokenomics.db'),
    pricing: getAllPricing(),
    configs: loadConfigDims(),
    assistants: FIGURES_PARTS.map((p) => ({ id: p.id, dir: join(homedir(), ...p.home) })),
    // The account folders as last named (none before the first wake).
    accountFolders: [..._folders].map(([id, f]) => ({ id, dirs: f.dirs.map((d) => ({ ...d })) })),
    sessionAccounts: [..._keptSessionAccounts].map(([sessionId, k]) => [sessionId, k.accountKey, k.transcriptPath] as const),
    watching,
    emit,
    // 2.1.3-beta.4: the worker's CPU share on its Services row. Asked only
    // when the row is read, and at most once in 5 s.
    processMetrics: () => appProcessMetrics(),
  })
  // Before the fork, so a push from the very first message is forwarded.
  for (const cb of _startSubs) { try { cb(sup) } catch (err) { logError(`[tokenomics] a start listener failed: ${(err as Error)?.message ?? err}`) } }
  // Set before the fork, so the Services row pushed as the worker comes up
  // is read through the registry.
  _sup = sup
  sup.start()
  // The supervisor keeps them as its own from here.
  _keptSessionAccounts.clear()
  // Once the LiteLLM fetch settles, push refreshed pricing into the worker.
  void fetchModelPricing().then(() => { _sup?.setPricing(getAllPricing()) }).catch(() => {})
  // Registry hot-reload must reach the worker's pricing CTE (spec §4 consumer 2).
  _unsubReload = onRegistryReload(() => { _sup?.setPricing(getAllPricing()) })
  followAccountFolders()
}

/** Stop the worker and everything started beside it: Tokenomics switched
 *  off, or the worker's grace over. The database and each file's progress in
 *  it stay as they are, and so do the attributions it held and the account
 *  folders last named. */
function stopTokenomics(): void {
  clearGrace()
  const had = _sup !== null
  if (_sup) {
    _keptSessionAccounts.clear()
    for (const [sessionId, accountKey, transcriptPath] of _sup.keptSessionAccounts()) {
      _keptSessionAccounts.set(sessionId, { accountKey, ...(transcriptPath !== undefined ? { transcriptPath } : {}) })
    }
  }
  _sup?.shutdown(); _sup = null
  _unsubReload?.(); _unsubReload = null
  _unsubAccounts?.(); _unsubAccounts = null
  // The Services row read the worker through its supervisor, which is gone:
  // it is told, and reads Asleep (or Off). The app's merge rebuilds the whole
  // snapshot, so the payload carries nothing. Quitting tells nothing (the
  // window is going: shutdownTokenomics lets go of `_emit` first).
  if (had) { try { _emit?.(IPC.SERVICE_HEALTH_UPDATE, null) } catch { /* window gone */ } }
}

/** The running supervisor, or null: Tokenomics is asleep (nothing has asked
 *  for it, or it let go 60 s ago), switched off, not started yet, or shut
 *  down. Every caller copes with null; a reader that needs the index goes
 *  through withTokenomics, which wakes it. */
export function getTokenomicsSupervisor(): TokenomicsSupervisor | null { return _sup }

/** True when Tokenomics is off: the saved setting switches it off, or the
 *  saved settings have not been readable since the app came up. */
export function isTokenomicsOff(): boolean { return !_enabled }

/** A session of an assistant whose files say no account, and the account it
 *  runs under now (usage track MP10), from the transcript attribution in
 *  index.ts, with the transcript it
 *  reported (TK1). On, it is recorded at once by a short wake: one database
 *  write, so nothing turns "not recorded" after a quit or a crash. When the
 *  session's account changed, the worker first reads what was written to
 *  that transcript under the old account (tokenomics-worker.ts). Off, or
 *  before the app has started the service, it is kept for the next worker, so
 *  a session that runs and ends while Tokenomics is off is still recorded to
 *  its account when the catch-up reads it. Kept in memory for this run of the
 *  app: the latest per session, the oldest dropped past the bound; nothing is
 *  read or written for it. False only when the pair is not well formed. */
export function noteTokenomicsSessionAccount(sessionId: string, accountKey: TkAccountKey, transcriptPath?: string): boolean {
  if (!tkSessionUuidOk(sessionId) || !tkSessionAccountKeyOk(accountKey)) return false
  const sup = wake(_holds > 0)
  if (sup) { sup.setSessionAccount(sessionId, accountKey, transcriptPath); armGrace(); return true }
  _keptSessionAccounts.delete(sessionId)
  _keptSessionAccounts.set(sessionId, { accountKey, ...(typeof transcriptPath === 'string' && transcriptPath.length > 0 ? { transcriptPath } : {}) })
  if (_keptSessionAccounts.size > TK_SESSION_ACCOUNTS_KEPT) {
    const oldest = _keptSessionAccounts.keys().next()
    if (!oldest.done) _keptSessionAccounts.delete(oldest.value)
  }
  return true
}

/** The accounts whose usage the figures leave out (Settings). */
export function tokenomicsExcludedAccounts(): TkAccountKey[] { return [..._excluded] }

/** Be told of every supervisor as it starts: the one running now, at once,
 *  and each one started later (a wake, or Tokenomics switched on while the
 *  app runs).
 *  A stopped supervisor's listeners go with it. Returns an unsubscribe. */
export function onTokenomicsStart(cb: (sup: TokenomicsSupervisor) => void): () => void {
  _startSubs.add(cb)
  if (_sup) cb(_sup)
  return () => { _startSubs.delete(cb) }
}

/** Push the current saved-config dimension to the worker (call after config
 *  edits). Asleep there is no worker: the next one is opened with them read
 *  fresh. */
export function refreshTokenomicsConfigs(): void { _sup?.setConfigs(loadConfigDims()) }

/** The app is quitting: stop, and let no saved setting start it again. */
export function shutdownTokenomics(): void {
  _emit = null
  stopTokenomics()
  _epoch++
  _holds = 0
  _leases = 0
  _folders.clear()
  _keptSessionAccounts.clear()
  _settingsRead = false
  _unreadableLogged = false
}
