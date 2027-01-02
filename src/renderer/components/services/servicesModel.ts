/**
 * 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2): what the
 * Services overlay draws, worked out from what it reads. Pure: no DOM, no
 * clock (each caller passes the times it has).
 *
 * The approved mockup is Services v3 (canvas 3a630ec365a28249cda4d8c6, review
 * R3; R1 and R2 notes): a Simple view with one line per service and one card
 * per machine's session helper, and an Advanced switch that opens every item
 * and adds a column with today's freezes and the week's causes. Every state is
 * one word, every action one to three words;
 * a reason line is data (the words main or the system gave) or one of
 * D57's lines (src/shared/machine-reason-words.ts).
 */
import { SERVICE_ID, HELPER_HEALTH_RECONNECT_MS, HELPER_HEALTH_THIS_COMPUTER, VISION_BROWSER_WORD, VISION_BROWSER_HINT } from '../../../shared/service-health'
import type {
  AppUsage, HelperHealthMachine, MachineUsage, UsageFigure, HelperHealthSnapshot, ServiceHealth, ServiceId,
} from '../../../shared/service-health'
import type { HeldSession, HelperState, MachineStatus } from '../../../shared/machines'
import { machineShownName } from '../../../shared/container-rows'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import type { ReachViewState } from '../../../shared/reach-view'
import { thisComputerKind, type MachineKind } from '../../../shared/machine-kinds'
import { lastCheckLine, machineReasonText, reasonDataText } from '../../../shared/machine-reason-words'
import { sessionMachine } from '../../utils/hostAccounts'
import { parentOfPartnerPtyId, partnerPlaceOfPtyId } from '../../../shared/multi-spawn-rule'

/** How an item stands, as its pill colours it: running, on its way, needs
 *  you, or off on purpose. */
export type ItemTone = 'ok' | 'busy' | 'needs' | 'off'

export interface ItemState { tone: ItemTone; word: string }

// ── Numbers ────────────────────────────────────────────────────────────────

/** A length of time in seconds, in its two largest units: "45s", "12m",
 *  "7h 45m", "1d 15h". */
export function spanText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) {
    const m = Math.floor((s % 3600) / 60)
    return m ? `${Math.floor(s / 3600)}h ${m}m` : `${Math.floor(s / 3600)}h`
  }
  const h = Math.floor((s % 86400) / 3600)
  return h ? `${Math.floor(s / 86400)}d ${h}h` : `${Math.floor(s / 86400)}d`
}

/** A CPU number as it is written: two decimals where that reads under 1, else one. */
function cpuNumber(n: number): string {
  const two = n.toFixed(2)
  return Number(two) < 1 ? two : n.toFixed(1)
}

/** A CPU figure from a report or a read (hundredths of a percent of one processor, added up), as a share of the whole
 *  computer of `cpus` processors, as Task Manager says it: "40.0%", two decimals under 1 %. With no count of them (an
 *  earlier helper), of one processor, as it came. Never over 100 %: a count can be under what a machine really has. */
export function cpuText(hundredths: number, cpus?: number): string {
  if (!cpus) return `${(hundredths / 100).toFixed(1)}%`
  return `${cpuNumber(Math.min(100, hundredths / 100 / cpus))}%`
}

/** What a CPU figure's hover says: how many processors a share is worth ("6.4 of 16 processors"), or that the figure
 *  is of one processor. */
export function cpuTitle(hundredths: number, cpus?: number): string {
  if (!cpus) return 'of one processor'
  const used = cpuNumber(Math.min(cpus, hundredths / 10_000))
  return `${used === '0.00' ? 'under 0.01' : used} of ${cpus} ${cpus === 1 ? 'processor' : 'processors'}`
}

/** Memory in bytes: "76 MB", "1.2 GB". */
export function memText(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
  return `${Math.max(0, Math.round(mb))} MB`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number) => String(n).padStart(2, '0')

/** A time of day on this computer's clock: "14:06". */
export function clockText(ms: number): string {
  const d = new Date(ms)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

/** A length of the week's (2.1.3-beta.40): tenths under 10 s, whole seconds under a
 *  minute, minutes and seconds under an hour, then hours: "5.9s", "56s", "2m 58s", "7h". */
export function weekLengthText(ms: number): string {
  const tenths = Math.round(Math.max(0, ms) / 100) / 10
  if (tenths < 10) return `${tenths.toFixed(1)}s`
  const sec = Math.round(Math.max(0, ms) / 1000)
  if (sec < 60) return `${sec}s`
  if (sec < 3600) {
    const m = Math.floor(sec / 60)
    const r = sec % 60
    return r ? `${m}m ${r}s` : `${m}m`
  }
  return spanText(sec)
}

/** What the week's Copy starts with: one line a row (cause, times, length, New when it
 *  is, and since when for a background process), a tab between the cells, and nothing else. */
export function weekCopyText(rows: ReadonlyArray<{ cause: string; times: number; ms: number; isNew?: boolean; sinceStart?: boolean }>): string {
  return rows.map((r) => [r.cause, String(r.times), weekLengthText(r.ms), ...(r.isNew ? ['New'] : []), ...(r.sinceStart ? ['since the app started'] : [])].join('\t')).join('\n')
}

/** What the week's Copy carries after the rows: the report of each of today's freezes, newest
 *  first, a blank line between, and nothing else. */
export function freezesCopyText(freezes: ReadonlyArray<{ report: string }>): string {
  return [...freezes].reverse().map((f) => f.report).filter((r) => typeof r === 'string' && r !== '').join('\n\n')
}

/** A day and a time: "6 Dec 23:10". */
export function dateText(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${clockText(ms)}`
}

// ── A service ──────────────────────────────────────────────────────────────

/** The services that can be switched off in Settings: stopped, they are off. */
function isSwitchable(s: ServiceHealth): boolean {
  return s.id === SERVICE_ID.hooks || s.id === SERVICE_ID.tokenomics
}

/** A service's pill. A stopped hooks gateway or Tokenomics is off in Settings
 *  (Tokenomics read stopped before 2.1.3-beta.39); a stopped row that wakes
 *  on demand is asleep; the Watchdog's stopped row is idle (it watches a session
 *  only where its watching is on, so it has none to watch); any other stopped
 *  row is stopped. */
export function serviceState(s: ServiceHealth): ItemState {
  switch (s.state) {
    case 'listening': return { tone: 'ok', word: 'running' }
    case 'starting': return { tone: 'busy', word: 'starting' }
    case 'restarting': return { tone: 'busy', word: 'restarting' }
    case 'degraded': return { tone: 'needs', word: 'degraded' }
    // WAIT42 PR 4: a process that is up and says nothing (it hangs). Not down: it is still there, and Restart fixes it.
    case 'not-answering': return { tone: 'needs', word: 'not answering' }
    case 'crashed': return { tone: 'needs', word: 'down' }
    case 'stopped':
      if (s.onDemand === true) return { tone: 'off', word: 'asleep' }
      if (s.id === SERVICE_ID.watchdog) return { tone: 'off', word: 'idle' }
      return { tone: 'off', word: isSwitchable(s) ? 'off' : 'stopped' }
    default: {
      // Every state has its case: a new one fails typecheck here. A row read from an older or newer main says its own word.
      const unknown: never = s.state
      return { tone: 'busy', word: String(unknown) }
    }
  }
}

/** Whether a row can be restarted here, and, when not, why in a few words.
 *  The MCP server lives inside the app, and a hooks gateway that fell back
 *  into it is retried by a relaunch: both restart with the app. (A MCP
 *  server that is down is started again by its Relaunch: relaunchOf.) */
export function restartOf(s: ServiceHealth): { enabled: boolean; why: string | null } {
  if (s.state === 'stopped') {
    if (s.onDemand === true) return { enabled: false, why: 'Wakes on open' }
    if (s.id === SERVICE_ID.watchdog) return { enabled: false, why: 'No session to watch' }
    return { enabled: false, why: isSwitchable(s) ? 'Off in Settings' : 'Stopped' }
  }
  if (isHooksFallback(s)) return { enabled: false, why: 'Restarts with the app' }
  if (s.id === SERVICE_ID.mcp) return { enabled: false, why: 'Restarts with the app' }
  return { enabled: true, why: null }
}

/** The MCP server row's Relaunch (2.1.3-beta.34, lane ND; the approved
 *  Services v3 mockup): offered while the server is down, beside its reason.
 *  It starts that server again inside the app (main, services/mcp-relaunch),
 *  nothing else; the app keeps running. */
export function relaunchOf(s: ServiceHealth): boolean {
  return s.id === SERVICE_ID.mcp && serviceState(s).tone === 'needs'
}

/** A hooks gateway that gave up on its own process and runs inside the app. */
function isHooksFallback(s: ServiceHealth): boolean {
  return s.id === SERVICE_ID.hooks && s.host === 'in-process-fallback'
}

type Counter = 'port' | 'pid' | 'uptime' | 'inFlight' | 'restarts' | 'events' | 'trimmed' | 'throughput' | 'childStalls'
const EVERY_COUNTER: readonly Counter[] = ['pid', 'uptime', 'inFlight', 'restarts', 'events', 'trimmed', 'throughput', 'childStalls']
/** The counters each row keeps (unchanged from the panel before v3): a figure
 *  nobody counts is never shown as a real zero. The MCP server's keeper
 *  (2.1.3-beta.38) keeps the time of its last start and counts its
 *  relaunches. The Session helper row is This computer's card, whose Up is
 *  the one its holders report. The Hooks gateway row has no Trimmed since
 *  2.1.3-beta.40: nothing keeps a hook event now, so nothing is trimmed. */
const COUNTERS_KEPT: Record<ServiceId, readonly Counter[]> = {
  hooks: ['pid', 'uptime', 'inFlight', 'restarts', 'events', 'throughput', 'childStalls'],
  logging: ['pid', 'uptime', 'inFlight', 'restarts', 'events', 'trimmed', 'throughput'],
  tokenomics: ['pid', 'uptime', 'inFlight', 'restarts', 'events'],
  watchdog: ['uptime', 'inFlight', 'events'],
  mcp: ['port', 'uptime', 'restarts'],
  helper: [],
}

/** `wide`: a key as long as Measured, with a value of two digits and a unit, takes two cells of the counters' four, so its value is not cut. */
export interface Figure { k: string; v: string; title: string; hot?: boolean; wide?: boolean }

/** A row's counters for its fold: what it keeps, then the main loop's stalls
 *  (with the child's, where its child reports them), then its measured cost. */
export function serviceFigures(s: ServiceHealth, now: number, cpus?: number): Figure[] {
  const kept = Object.prototype.hasOwnProperty.call(COUNTERS_KEPT, s.id) ? COUNTERS_KEPT[s.id as ServiceId] : EVERY_COUNTER
  const own = s.host === 'in-process' || s.host === 'in-process-fallback' ? kept.filter((c) => c !== 'pid' && c !== 'childStalls') : kept
  const out: Figure[] = []
  if (own.length > 0) {
    if (own.includes('port')) out.push({ k: 'Port', v: s.port != null && s.port > 0 ? String(s.port) : '-', title: 'Port' })
    if (own.includes('pid')) out.push({ k: 'PID', v: s.pid != null ? String(s.pid) : '-', title: 'Process' })
    if (own.includes('uptime')) out.push({ k: 'Up', v: s.startedAt ? spanText((now - s.startedAt) / 1000) : '-', title: 'Uptime' })
    if (own.includes('inFlight')) out.push({ k: 'Flight', v: String(s.inFlight), title: s.id === SERVICE_ID.watchdog ? 'Sessions waiting out a retry' : 'In flight' })
    if (own.includes('restarts')) out.push({ k: 'Restarts', v: String(s.restartCount), title: 'Restarts' })
    if (own.includes('events')) out.push({ k: 'Events', v: String(s.eventsTotal), title: 'Events' })
    if (own.includes('trimmed')) out.push({ k: 'Trimmed', v: String(s.dropsTotal), title: 'Older events trimmed' })
    if (own.includes('throughput')) out.push({ k: 'Rate', v: `${s.throughputPerSec.toFixed(1)}/s`, title: 'Events a second' })
    out.push(own.includes('childStalls')
      ? { k: 'Jank', v: `${s.mainLoopStallsLastMin}/${s.childLoopStallsLastMin}`, title: 'Stalls in the last minute: app / child', hot: s.mainLoopStallsLastMin + s.childLoopStallsLastMin > 0 }
      : { k: 'Jank', v: String(s.mainLoopStallsLastMin), title: 'Stalls in the last minute: app', hot: s.mainLoopStallsLastMin > 0 })
  }
  // The MCP server row also says where Vision's browser is (2.1.3-beta.42, #787): a word, still, with no
  // tone of its own: Idle is a normal state, not a fault, and a row that is down says why in its reason.
  if (s.id === SERVICE_ID.mcp && s.browser !== undefined) {
    out.push({ k: 'Browser', v: VISION_BROWSER_WORD[s.browser], title: VISION_BROWSER_HINT[s.browser], wide: true })
  }
  const m = s.measured
  if (m) {
    const cells: Figure[] = []
    if (typeof m.cpuPercent === 'number' && Number.isFinite(m.cpuPercent)) {
      const hundredths = Math.round(m.cpuPercent * 100)
      cells.push({ k: 'CPU', v: cpuText(hundredths, cpus), title: `Measured CPU, ${cpuTitle(hundredths, cpus)}` })
    }
    if (typeof m.filesTouchedLastScan === 'number' && Number.isFinite(m.filesTouchedLastScan)) cells.push({ k: 'Files', v: String(m.filesTouchedLastScan), title: 'Files the last scan touched' })
    if (cells.length > 0 && typeof m.sampledAt === 'number' && Number.isFinite(m.sampledAt) && m.sampledAt > 0) {
      cells.push({ k: 'Measured', v: spanText((now - m.sampledAt) / 1000), title: 'Since it was measured', wide: true })
    }
    out.push(...cells)
  }
  return out
}

/** The reason a service needs you, as main gave it: one line, data. */
export function serviceReason(s: ServiceHealth): string | null {
  const t = serviceState(s)
  if (t.tone !== 'needs') return null
  // A hooks gateway that fell back (the approved Services v3 mockup's line,
  // 2.1.3-beta.34): how many times its process exited before it gave up on
  // it, the first start and each restart.
  if (isHooksFallback(s)) return hooksFallbackReason(s.restartCount)
  // WAIT42 PR 4: a silent process: when it last said anything (never a crash's last error, which is not why this row needs you).
  if (s.state === 'not-answering') return typeof s.silentSince === 'number' && Number.isFinite(s.silentSince) ? `No answer since ${clockText(s.silentSince)}` : null
  return s.lastError ? reasonDataText(s.lastError.message) : null
}

/** The fallen-back hooks gateway's reason: its process exited once, then once
 *  after each restart, until the restarts ran out. */
export function hooksFallbackReason(restarts: number): string {
  const exits = Math.max(0, Math.floor(restarts)) + 1
  return exits === 1 ? 'Exited once' : `Exited ${exits} times`
}

// ── A machine's session helper ─────────────────────────────────────────────

/** The figures a card shows from its machine's last report. */
export interface HelperFigures {
  cpu: string | null
  mem: string | null
  up: string | null
  errors: number
  /** How long ago the report was read: "12s". */
  age: string | null
  started: string | null
  history: { cpu: Array<number | null>; mem: Array<number | null> }
}

export interface HelperCardModel {
  /** HELPER_HEALTH_THIS_COMPUTER, or the machine's device id. */
  key: string
  name: string
  kind: MachineKind
  remote: boolean
  state: ItemState
  /** "Windows 11 · x86-64 · helper 0.3.0". */
  system: string
  /** The processors its CPU figures are a share of (cpuText); absent: not known. */
  cpus?: number
  /** Its sessions: those its answered holders hold, and one for each holder
   *  that gave no report (each holder holds one); with no holder link, the
   *  tabs the app has open there. */
  sessions: number
  /** Its holders' figures, from those that answered; null when none did:
   *  "No report" where a helper runs. */
  report: HelperFigures | null
  /** Of its holders, those that gave no report (a helper before 0.3.0, a
   *  silent one): the report's figures are theirs without these (Copy report
   *  says how many). */
  unreported: number
  /** A helper runs there (the app has a connection to one of its holders). */
  running: boolean
  /** The tabs its helper keeps running that no app is attached to (2.1.3-beta.40), by name: the
   *  helper on this computer, from the held sessions the card already reads. An added machine's
   *  card has no names to read, so it keeps none here. */
  keeps: string[]
  /** How many tabs it keeps (the list above holds at most KEEPS_MAX of them). */
  keepsTotal: number
  /** The machine was reachable at its last Check (an added machine only). */
  reachable: boolean
  /** A LINK WAS LOST there (2.1.3-beta.40, the title bar's session rule), worked out from the loss
   *  itself and not from this card's word: a tab gave up its link there (main's note, lostAt), no
   *  holder is linked now, no Check has ANSWERED since, and a tab of the user's has ended there.
   *  - A Check that fails after the loss is no answer (it could not reach the machine): the machine
   *    is still lost, so it keeps this true, whatever `reachable` then says.
   *  - A card that is unreachable only because its last Check failed has no loss: `reachable` stays
   *    false after any failed Check and no later link clears it, so it says nothing of a link.
   *  - A tab that is only WAITING for a link (in use, no link for over two minutes) is not a loss:
   *    nothing has given up yet, so the card says unreachable in Services and this stays false.
   *  False for This computer. */
  linkLost: boolean
  /** Why it needs you, in one line (D57's line, then its data). */
  reason: string | null
  /** The one action that may fix it, while it needs you: This computer's
   *  Start (its self-test, which brings a failed helper back; never for a
   *  helper that is not installed, which no self-test mends), a machine's
   *  Reconnect (its Check, which reaches it again). */
  action: HelperAction | null
  /** The action its menu leads with (v3 leads with the state's action for any
   *  state that is not ok): `action` while it needs you, and while it is on
   *  its way: This computer's Start as it starts, a machine's Reconnect as it
   *  reconnects. Otherwise null, and the menu leads with Check now. */
  lead: HelperAction | null
  dim: boolean
}

/** The machines' list is read every this many of the overlay's reads while
 *  it is open (about every 30 s): each of its reads checks the app's bundled
 *  helpers' files (remote-machines-handlers.ts readBuildHelpers), and what
 *  goes stale between (a tab opened or closed) the 10 s reports' links show. */
export const SERVICES_MACHINES_EVERY_READS = 3

export type HelperAction = 'start' | 'reconnect'
/** Each action as v3 writes it, and the note when it is done or not. */
export const HELPER_ACTION: Readonly<Record<HelperAction, { label: string; done: string; failed: string }>> = {
  start: { label: 'Start', done: 'Started', failed: 'Not started' },
  reconnect: { label: 'Reconnect', done: 'Reconnected', failed: 'Not reconnected' },
}

const KIND_NAME: Readonly<Record<MachineKind, string>> = {
  windows: 'Windows', macos: 'macOS', ubuntu: 'Ubuntu', rocky: 'Rocky Linux', debian: 'Debian', fedora: 'Fedora', pi: 'Raspberry Pi', linux: 'Linux', unknown: '',
}

function versionText(v: [number, number, number] | null | undefined): string | null {
  return v ? `${v[0]}.${v[1]}.${v[2]}` : null
}

/** A helper that is up and linked and has stopped reporting: its card's state (a
 *  needs-you state with no action of its own: the figures say why). */
const NOT_REPORTING: ItemState = { tone: 'needs', word: 'not reporting' }

/** A helper's figures from its report; null when none of its holders answered. */
export function figuresOf(m: HelperHealthMachine | undefined, capturedAt: number): HelperFigures | null {
  if (!m || m.answered === 0) return null
  return {
    cpu: m.cpu !== null ? cpuText(m.cpu, m.cpus) : null,
    mem: m.mem !== null ? memText(m.mem) : null,
    up: m.up !== null ? spanText(m.up) : null,
    errors: m.errors,
    age: m.readAt !== null ? spanText((capturedAt - m.readAt) / 1000) : null,
    started: m.started !== null ? dateText(m.started) : null,
    history: m.history,
  }
}

/** The name an added machine shows: the user's name for it, else its own
 *  host name, else the name it was added by (the Machines page's rule). One
 *  line, at most 64 characters; the card cuts it to its width. */
export function machineName(v: Pick<RemoteMachineView, 'label' | 'hostName' | 'customName'>): string {
  // One rule, shared with the container picker's rows (shared/container-rows.ts).
  return machineShownName(v)
}

function joinReason(parts: Array<string | null | undefined>): string | null {
  const kept = parts.map((p) => (typeof p === 'string' ? p.trim() : '')).filter((p) => p.length > 0)
  return kept.length > 0 ? kept.join(', ') : null
}

export interface HelperCardsInput {
  helpers: HelperHealthSnapshot | null
  status: MachineStatus | null
  machines: readonly RemoteMachineView[]
  /** When the panel first read each added machine (its device id) with tabs
   *  open and no link to its helper (waitStarts): a tab that has never linked
   *  counts its wait from there, not from an old Check or the app's start. */
  waitingSince?: ReadonlyMap<string, number>
  /** Each added machine's tabs still open in the app that have ended
   *  (endedTabsByMachine), by its device id: a link that was given up on
   *  leaves its tab so, and the machine reads lost while one is there. */
  endedTabs?: ReadonlyMap<string, number>
  /** 2.1.3-beta.42 (REACH41 PR 3): where main's owner of the tries stands with each machine tabs wait for (reachStatesOf), by its
   *  device id. Where it has a word for a machine the card says it: Checking while a try runs or tabs reconnect (a card has no
   *  link, so never Reconnecting), Unreachable, Needs Check. A machine it has no word for reads as before. */
  reach?: ReadonlyMap<string, ReachViewState>
  /** The registry's Session helper row: live (main pushes it at each change
   *  of the helper), so This computer's state follows it; the status adds
   *  the reason, the system and the version. */
  helperRow?: ServiceHealth
  platform?: string
}

/** This computer's helper state from its live row, where there is one; a
 *  row that is down says not installed where the status does, else failed. */
function liveHelperState(row: ServiceHealth | undefined, status: MachineStatus | null): HelperState | null {
  if (!row) return status?.helper.state ?? null
  switch (row.state) {
    case 'listening': return 'ready'
    // Stopped: the app has not made its helper yet.
    case 'stopped':
    case 'starting':
    case 'restarting': return 'starting'
    default: return status?.helper.state === 'not-installed' ? 'not-installed' : 'failed'
  }
}

/** When an added machine last answered: its last Check's answer, else the Check's time. */
function seenOf(v: RemoteMachineView): number {
  return typeof v.lastSeen === 'number' && v.lastSeen > 0 ? v.lastSeen : (v.lastCheck?.at ?? 0)
}

/** When the panel first read each machine with tabs open and no link to its
 *  helper: `prev` as it stood, carried while the machine stays so, the
 *  reading's own time (the snapshot's) where it has just become so, and gone
 *  where a link is open or no tab is. Pure: the panel keeps the result for
 *  its next read. */
export function waitStarts(prev: ReadonlyMap<string, number>, snap: HelperHealthSnapshot | null, machines: readonly RemoteMachineView[]): Map<string, number> {
  if (!snap) return new Map(prev)
  const holders = new Map(snap.machines.map((m) => [m.id, m.holders] as const))
  const out = new Map<string, number>()
  for (const v of machines) {
    if (v.inUse > 0 && (holders.get(v.did) ?? 0) === 0) out.set(v.did, prev.get(v.did) ?? snap.capturedAt)
  }
  return out
}

/** Each machine's state main's owner reports (shared/reach-view.ts), by its device id, for helperCards' `reach`. */
export function reachStatesOf(machines: ReadonlyArray<{ did: string; state: ReachViewState }>): Map<string, ReachViewState> {
  return new Map(machines.map((m) => [m.did, m.state] as const))
}

/** What endedTabsByMachine reads of a tab in the session store. */
export interface EndedTabSession {
  sessionType?: string
  ptyExited?: boolean
  neverStarted?: boolean
  remoteDid?: string
  sshConfig?: { host: string; port: number; username: string }
}

/** A tab for another machine that started: what endedTabsByMachine and isTabOn both count. */
const startedSshTab = (s: EndedTabSession): boolean => s.sessionType === 'ssh' && s.neverStarted !== true

/** Each added machine's tabs still open in the app whose process has ended
 *  (a link given up on ends its tab; so does a CLI that finished), by the
 *  machine's device id. A tab that never started is not one. */
export function endedTabsByMachine(sessions: readonly EndedTabSession[], machines: readonly RemoteMachineView[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of sessions) {
    if (!startedSshTab(s) || s.ptyExited !== true) continue
    const m = sessionMachine(s, machines)
    if (m) out.set(m.did, (out.get(m.did) ?? 0) + 1)
  }
  return out
}

/** What the app has on each machine, as both readers of the cards know it. */
export interface MachineHere {
  status: MachineStatus | null
  sessions: readonly EndedTabSession[]
  machines: readonly RemoteMachineView[]
}

/** A tab the app still has open on an added machine, ended or not; one that never started is not one. */
export function isTabOn(s: EndedTabSession, did: string, machines: readonly RemoteMachineView[]): boolean {
  return startedSshTab(s) && sessionMachine(s, machines)?.did === did
}

/** Is this machine away? The one case in which what was kept of it is drawn: a card with a link is not; one without is
 *  when it needs the user or is on its way back, or while the app still has a session there (this computer: one its
 *  helper's status names; an added machine: a tab still open there, ended or not). */
export function machineAway(c: Pick<HelperCardModel, 'key' | 'remote' | 'state' | 'running'>, here: MachineHere): boolean {
  if (c.running) return false
  if (c.state.tone === 'needs' || c.state.tone === 'busy') return true
  return c.remote ? here.sessions.some((s) => isTabOn(s, c.key, here.machines)) : (here.status?.sessions?.length ?? 0) > 0
}

/** How many of the tabs a helper keeps the card names (more are counted), how long a name is, and how
 *  many are kept at most. */
export const KEEPS_INLINE_MAX = 3
export const KEEPS_NAME_MAX = 200
export const KEEPS_MAX = 200

/** The tabs a helper keeps running that the app is not attached to (2.1.3-beta.40; the app closed and
 *  opened again, or a tab restored and not yet taken over): their names, in the order the helper lists
 *  them, and how many there are. A tab has to be there for it (`tabOpen`): a held terminal that no tab
 *  has is one a crash left, which the helper is ending and never shows again. Not a report the app runs on
 *  its own (`run`), not a partner terminal (it is the tab's), not a session the app is attached to. A name
 *  is one line of text, whole: the card draws its own ellipsis where it is too long, and only a name no one
 *  could draw is cut, at KEEPS_NAME_MAX characters. At most KEEPS_MAX names are listed; the count is of all. */
export function keptSessions(sessions: readonly HeldSession[] | null | undefined): { names: string[]; total: number } {
  const names: string[] = []
  let total = 0
  for (const s of sessions ?? []) {
    if (!s || s.run === true || s.kind === 'partner' || s.attached === true || s.tabOpen !== true) continue
    total++
    if (names.length >= KEEPS_MAX) continue
    const one = (typeof s.label === 'string' ? s.label : '').replace(/\s+/g, ' ').trim()
    const chars = [...one]
    names.push(chars.length === 0 ? 'Session' : chars.length > KEEPS_NAME_MAX ? `${chars.slice(0, KEEPS_NAME_MAX - 1).join('')}\u2026` : one)
  }
  return { names, total }
}

/** The names of the tabs a helper keeps (keptSessions). */
export function keptNames(sessions: readonly HeldSession[] | null | undefined): string[] {
  return keptSessions(sessions).names
}

/** What tabMachineKey reads of a tab in the session store. */
export interface MachineTabSession {
  id: string
  remoteDid?: string
  sshConfig?: { host: string; port: number; username: string }
}

/** The machine a tab runs on, as the helper cards key it: an added machine's
 *  device id (sessionMachine: its kept session's machine, else the machine its
 *  SSH target is), or HELPER_HEALTH_THIS_COMPUTER for a tab whose link this
 *  computer's session helper holds (`heldLinks`, by tab id: utils/heldLink.ts
 *  useHeldLinkStore.tabs, which has a tab while its link is up or off). Null
 *  for a tab on no added machine and with no held link. */
export function tabMachineKey(session: MachineTabSession, machines: readonly RemoteMachineView[], heldLinks: Readonly<Record<string, unknown>>): string | null {
  const m = sessionMachine(session, machines)
  if (m) return m.did
  return heldLinks[session.id] !== undefined ? HELPER_HEALTH_THIS_COMPUTER : null
}

/** The machines whose helper stopped reporting (2.1.3-beta.40): it holds
 *  sessions the app is linked to, none of its holders is an older helper that
 *  never offered a report, none answers now, and main had a report of it
 *  earlier this run (HelperHealthMachine.stoppedReporting). A first read that
 *  has not come is not that. */
export function silentMachines(snap: HelperHealthSnapshot | null): Set<string> {
  const out = new Set<string>()
  if (!snap) return out
  for (const m of snap.machines) {
    if (m.holders > 0 && m.holders !== m.older && m.answered === 0 && m.stoppedReporting) out.add(m.id)
  }
  return out
}

/** This computer first, then each added machine in the Machines page's order. */
export function helperCards(input: HelperCardsInput): HelperCardModel[] {
  const snap = input.helpers
  const at = snap?.capturedAt ?? 0
  const byId = new Map((snap?.machines ?? []).map((m) => [m.id, m] as const))

  // This computer.
  const local = byId.get(HELPER_HEALTH_THIS_COMPUTER)
  const status = input.status
  const kind: MachineKind = thisComputerKind(status?.system, input.platform)
  const localVersion = versionText(local?.version) ?? (status?.helper.version ? reasonDataText(status.helper.version) : null)
  const live = liveHelperState(input.helperRow, status)
  const silent = silentMachines(snap)
  const kept = keptSessions(status?.sessions)
  let localState: ItemState
  switch (live) {
    case 'ready': localState = { tone: 'ok', word: 'healthy' }; break
    case 'starting': localState = { tone: 'busy', word: 'starting' }; break
    case 'failed': localState = { tone: 'needs', word: 'failed' }; break
    case 'not-installed': localState = { tone: 'needs', word: 'not installed' }; break
    default: localState = { tone: 'busy', word: 'reading' }
  }
  // Its helper is up but none of its holders answers any more: its figures are
  // blank and its state said so (2.1.3-beta.40), never "healthy".
  if (localState.word === 'healthy' && silent.has(HELPER_HEALTH_THIS_COMPUTER)) localState = NOT_REPORTING
  // The reason: the status's code and data where the status says the same;
  // else (the row moved first) the row's own last error, as data.
  const statusSays = status?.helper.state === live
  const localReason = localState.tone === 'needs'
    ? (statusSays
      ? joinReason([
        status?.helper.detailCode ? machineReasonText(status.helper.detailCode) : null,
        status?.helper.detailData !== undefined ? reasonDataText(status.helper.detailData) : (!status?.helper.detailCode && status?.helper.detail ? reasonDataText(status.helper.detail) : null),
      ])
      : joinReason([input.helperRow?.lastError ? reasonDataText(input.helperRow.lastError.message) : null]))
    : null
  const cards: HelperCardModel[] = [{
    key: HELPER_HEALTH_THIS_COMPUTER,
    name: 'This computer',
    kind,
    remote: false,
    state: localState,
    system: [status?.system?.name ? reasonDataText(status.system.name) : KIND_NAME[kind], status?.system?.arch ? reasonDataText(status.system.arch) : null, localVersion ? `helper ${localVersion}` : null].filter((x) => !!x).join(' · '),
    ...(local?.cpus ? { cpus: local.cpus } : {}),
    sessions: local ? local.held + (local.holders - local.answered) : 0,
    report: figuresOf(local, at),
    unreported: local && local.answered > 0 ? local.holders - local.answered : 0,
    running: !!local && local.holders > 0,
    keeps: kept.names,
    keepsTotal: kept.total,
    reachable: true,
    linkLost: false,
    reason: localReason,
    // Start is the self-test, which brings a failed helper back; with no
    // helper program installed it can only end "Not started".
    action: live === 'failed' ? 'start' : null,
    lead: live === 'failed' || live === 'starting' ? 'start' : null,
    dim: false,
  }]

  for (const v of input.machines) {
    const m = byId.get(v.did)
    const holders = m?.holders ?? 0
    // When it was last known to answer: its last link, or its last Check's
    // answer. The app's own start is no sighting of it, so never this.
    const seen = Math.max(m?.linkedAt ?? 0, seenOf(v))
    const noLink = snap !== null && v.reachable && v.checked && holders === 0
    // Its tabs go through its helper and the app holds no link to any of its
    // holders now (read once the reports are): reconnecting for a while after
    // the latest of its last sighting, the reading's start and when the panel
    // first read the tabs with no link, then unreachable.
    const waiting = noLink && v.inUse > 0
    // A tab gave up its link there (main's note; none has opened since) and
    // no Check has answered after it, and that tab is still open here,
    // ended: unreachable until a link opens, a Check answers or the tab is
    // closed. A tab that is starting again (inUse) is the wait above.
    const gaveUp = noLink && !waiting && typeof m?.lostAt === 'number' && seenOf(v) <= m.lostAt && (input.endedTabs?.get(v.did) ?? 0) > 0
    const lost = waiting || gaveUp
    // The loss itself, whatever the card says: see HelperCardModel.linkLost.
    const linkLost = snap !== null && holders === 0 && typeof m?.lostAt === 'number' && seenOf(v) <= m.lostAt && (input.endedTabs?.get(v.did) ?? 0) > 0
    const waitFrom = Math.max(seen, snap?.since ?? 0, input.waitingSince?.get(v.did) ?? 0)
    const owned = input.reach?.get(v.did)
    const state: ItemState = owned === 'needs-check' ? { tone: 'needs', word: 'needs check' }
      : owned === 'unreachable' ? { tone: 'needs', word: 'unreachable' }
      : owned === 'checking' || owned === 'reconnecting' ? { tone: 'busy', word: 'checking' }
      : !v.reachable ? { tone: 'needs', word: 'unreachable' }
      : !v.checked ? { tone: 'needs', word: 'needs check' }
      : waiting ? (at - waitFrom < HELPER_HEALTH_RECONNECT_MS ? { tone: 'busy', word: 'reconnecting' } : { tone: 'needs', word: 'unreachable' })
      : gaveUp ? { tone: 'needs', word: 'unreachable' }
      : silent.has(v.did) ? NOT_REPORTING
      : { tone: 'ok', word: 'healthy' }
    const reason = state.tone === 'needs' && state !== NOT_REPORTING
      ? joinReason([
        seen > 0 ? lastCheckLine(clockText(seen)) : null,
        // A lost link has no Check reason: the last Check passed.
        !lost && v.lastCheckCode ? machineReasonText(v.lastCheckCode) : null,
        !lost && v.lastCheckData !== undefined ? reasonDataText(v.lastCheckData) : null,
      ])
      : null
    const version = versionText(m?.version) ?? (v.helperVersion ? reasonDataText(v.helperVersion) : null)
    cards.push({
      key: v.did,
      name: machineName(v),
      kind: v.kind,
      remote: true,
      state,
      system: [reasonDataText(v.os), reasonDataText(v.arch), version ? `helper ${version}` : null].filter((x) => !!x).join(' · '),
      ...(m?.cpus ? { cpus: m.cpus } : {}),
      sessions: m && holders > 0 ? m.held + (holders - m.answered) : Math.max(0, v.inUse),
      report: figuresOf(m, at),
      unreported: m && m.answered > 0 ? holders - m.answered : 0,
      running: holders > 0,
      keeps: [],
      keepsTotal: 0,
      reachable: v.reachable,
      linkLost,
      reason,
      action: state.tone === 'needs' && state !== NOT_REPORTING ? 'reconnect' : null,
      lead: (state.tone === 'needs' && state !== NOT_REPORTING) || state.word === 'reconnecting' ? 'reconnect' : null,
      dim: state.word === 'unreachable',
    })
  }
  return cards
}

/** The view the Services overlay opens in: what the user chose last
 *  (AppSettings.servicesView). A settings file from before the field, and any
 *  value but 'advanced', read Simple. */
export function servicesViewOf(v: unknown): 'simple' | 'advanced' {
  return v === 'advanced' ? 'advanced' : 'simple'
}

// ── The history chart ──────────────────────────────────────────────────────

/** The chart's drawing box, and how many samples it holds (a half hour, one a minute). */
export const SPARK_W = 120
export const SPARK_H = 16
export const SPARK_SLOTS = 30

/** A half hour of samples as two paths in a 120 by 16 box: the line through
 *  each run of samples, and the area under it. The newest is at the right
 *  edge, each sample a minute left of the next; a missing sample breaks the
 *  line. The highest sample reaches near the top. */
export function sparkPaths(values: ReadonlyArray<number | null>): { line: string; area: string } {
  const list = values.slice(-SPARK_SLOTS)
  const max = Math.max(0, ...list.filter((v): v is number => typeof v === 'number'))
  const step = SPARK_W / (SPARK_SLOTS - 1)
  const x = (i: number) => SPARK_W - (list.length - 1 - i) * step
  const y = (v: number) => (SPARK_H - 1) - (max > 0 ? (v / max) * (SPARK_H - 3) : 0)
  const f = (n: number) => String(Math.round(n * 10) / 10)
  let line = ''
  let area = ''
  let run: Array<[number, number]> = []
  const close = () => {
    if (run.length === 0) return
    line += run.map(([px, py], j) => `${j === 0 ? 'M' : 'L'}${f(px)} ${f(py)}`).join('')
    area += `M${f(run[0][0])} ${SPARK_H}${run.map(([px, py]) => `L${f(px)} ${f(py)}`).join('')}L${f(run[run.length - 1][0])} ${SPARK_H}Z`
    run = []
  }
  list.forEach((v, i) => {
    if (typeof v === 'number') run.push([x(i), y(v)])
    else close()
  })
  close()
  return { line, area }
}

// ── The items' keys ──────────────────────────────────────────────────────

/** The item key of a service and of a machine's helper. */
export const serviceKey = (id: string) => `svc:${id}`
export const helperKey = (machine: string) => `helper:${machine}`

// ── Usage, read once as the page opens (2.1.3-beta.36, lane SVB) ───────────
//
// The approved Services v2 (2.1.3-beta.43, #850): each card reads its usage once
// as the page opens, in both views, and again on Check now. A read is split into
// groups, each with its own label, CPU and memory: the app's one group (the app
// itself, then its main, window and GPU processes), a machine's two (its helper,
// then the sessions it holds, one line each). Before the answer the groups stand
// with no figure; a figure that was not read is a dash. A card's sum is cardSum's.

/** One line of a usage group: its first is the group's own (its label and
 *  total), then its parts or its sessions. */
export interface UsageRowModel {
  key: string
  kind: 'total' | 'part' | 'session'
  name: string
  tip: string
  /** A session's colour: its sidebar identity. */
  color?: string
  /** "2.3%", "-" for a figure not read, "" before the answer. */
  cpu: string
  mem: string
  /** The CPU figure's hover (cpuTitle); absent with no figure. */
  cpuTitle?: string
}

export interface UsageGroupModel {
  key: 'app' | 'helper' | 'sessions'
  label: string
  rows: UsageRowModel[]
}

/** A session a machine's read names: its sidebar name and colour, and its
 *  place in the sidebar's list (`rank`; absent: no open tab names it). */
export interface UsageName { name: string; color?: string; rank?: number }

/** Where a terminal's line stands: its tab's place in the sidebar's list
 *  (`order`, by tab id), its partner terminal right after it. Undefined where
 *  no open tab names it. */
export function terminalRank(id: string, order: ReadonlyMap<string, number>): number | undefined {
  const tab = parentOfPartnerPtyId(id) ?? id
  const at = order.get(tab)
  return at === undefined ? undefined : at * 2 + (tab === id ? 0 : 1)
}

/** The part of a tab a terminal's name is made of. */
export interface NamedTab { id: string; label: string; customName?: string }

/**
 * The name a held terminal goes by in the panel, from the id the app opened it
 * under: a tab's own terminal is its tab's name (the sidebar's), and its
 * partner terminal (multi-spawn-rule partnerPtyIdOf) that name and
 * "terminal"; this computer's partner of a tab on another machine (Command
 * buttons v1) adds where it runs, This computer. Null where no open tab has
 * that id or it has no name. The Usage lines name each terminal by it.
 */
export function terminalName<T extends NamedTab>(id: string, tabs: readonly T[]): { name: string; tab: T } | null {
  const place = partnerPlaceOfPtyId(id)
  const tab = tabs.find((x) => x.id === (parentOfPartnerPtyId(id) ?? id))
  const name = tab ? (tab.customName?.trim() || tab.label) : ''
  if (!tab || !name) return null
  return { name: place === 'here' ? `${name} terminal · This computer` : place ? `${name} terminal` : name, tab }
}

/** A figure's two cells: "" before the answer (`f` undefined), a dash where
 *  it was not read. */
export function usageCells(f: UsageFigure | null | undefined, cpus?: number): { cpu: string; mem: string; cpuTitle?: string } {
  if (f === undefined) return { cpu: '', mem: '' }
  const mem = f?.mem != null ? memText(f.mem) : '-'
  return f?.cpu != null ? { cpu: cpuText(f.cpu, cpus), mem, cpuTitle: cpuTitle(f.cpu, cpus) } : { cpu: '-', mem }
}

/** Figures added up: what was read; null where none of them was. */
export function addUsage(list: ReadonlyArray<UsageFigure | null | undefined>): UsageFigure {
  let cpu: number | null = null
  let mem: number | null = null
  for (const f of list) {
    if (f?.cpu != null) cpu = (cpu ?? 0) + f.cpu
    if (f?.mem != null) mem = (mem ?? 0) + f.mem
  }
  return { cpu, mem }
}

/** The read's time, by this computer's clock: "14:06:21". */
export function usageTimeText(ms: number): string {
  const d = new Date(ms)
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

/** A name as an id part: "this-computer", "build-box". */
export function usageSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
}

/** One list's id parts, each unique: the first of a repeated slug keeps it (the
 *  design's own id), the next ones follow it with -2, -3 (two machines named
 *  "Build Box" and "build-box" never share a DOM id or an aria-controls). */
export function uniqueSlugs(slugs: readonly string[]): string[] {
  const used = new Set<string>()
  return slugs.map((slug) => {
    let out = slug
    for (let n = 2; used.has(out); n++) out = `${slug}-${n}`
    used.add(out)
    return out
  })
}

function row(cpus: number | undefined, key: string, kind: UsageRowModel['kind'], name: string, tip: string, f: UsageFigure | null | undefined, color?: string): UsageRowModel {
  return { key, kind, name, tip, ...(color ? { color } : {}), ...usageCells(f, cpus) }
}

/** The app's read: one group, the app, its total then its three parts.
 *  `u` null: the read is under way, no figure yet. */
export function appUsageGroups(u: AppUsage | null, cpus?: number): UsageGroupModel[] {
  const at = (f: UsageFigure) => (u ? f : undefined)
  const none: UsageFigure = { cpu: null, mem: null }
  return [{
    key: 'app',
    label: 'App',
    rows: [
      row(cpus, 'total', 'total', 'App', 'The app: main, window and GPU, with its services', u ? addUsage([u.main, u.window, u.gpu]) : undefined),
      row(cpus, 'main', 'part', 'main', 'Main process, with the app services', at(u?.main ?? none)),
      row(cpus, 'window', 'part', 'window', 'Window process', at(u?.window ?? none)),
      row(cpus, 'gpu', 'part', 'GPU', 'GPU process', at(u?.gpu ?? none)),
    ],
  }]
}

/** The sessions' lines in the sidebar's order, those no open tab names last
 *  (each half in the order it came). */
function ranked(lines: Array<{ rank?: number; row: UsageRowModel }>): UsageRowModel[] {
  const at = (x: { rank?: number }) => x.rank ?? Number.MAX_SAFE_INTEGER
  return lines.sort((a, b) => at(a) - at(b)).map((x) => x.row)
}

/**
 * A machine's read: the helper (its holders' own processes), then the
 * sessions (their total, then one line each, by the name `nameOf` gives, in
 * the sidebar's order). `missing` are sessions the app has open there
 * that no holder answered for (no link): each a line of dashes. `u` null:
 * the read is under way, the two groups with no figure, and the sessions the
 * app already knows there (`known`) each a line with no figure, so the block
 * opens at its height and the answer fills it in (the design's block opens
 * with every session line in place).
 */
export function machineUsageGroups(
  u: MachineUsage | null,
  nameOf: (session: string) => UsageName | null,
  missing: readonly UsageName[] = [],
  known: readonly UsageName[] = [],
  cpus?: number,
): UsageGroupModel[] {
  const lines: Array<{ rank?: number; row: UsageRowModel }> = []
  if (u) {
    u.sessions.forEach((s, i) => {
      const n = nameOf(s.session)
      lines.push({ rank: n?.rank, row: row(cpus, `s${i}`, 'session', n?.name ?? 'Session', n?.name ?? 'Session', { cpu: s.cpu, mem: s.mem }, n?.color) })
    })
    missing.forEach((n, i) => lines.push({ rank: n.rank, row: row(cpus, `m${i}`, 'session', n.name, n.name, { cpu: null, mem: null }, n.color) }))
  } else {
    known.forEach((n, i) => lines.push({ rank: n.rank, row: row(cpus, `s${i}`, 'session', n.name, n.name, undefined, n.color) }))
  }
  const sessions = ranked(lines)
  return [
    { key: 'helper', label: 'Helper', rows: [row(cpus, 'total', 'total', 'Helper', 'The session helper process', u ? u.helper : undefined)] },
    { key: 'sessions', label: 'Sessions', rows: [row(cpus, 'total', 'total', 'Sessions', 'Sessions the helper holds', u ? addUsage(u.sessions) : undefined), ...sessions] },
  ]
}

// ── One card for each machine (2.1.3-beta.43, #850) ────────────────────────
//
// The approved Services v2: a machine's card holds all that runs there, and the
// head says how everything stands.

/** The services' word as a whole (lib/services-reading.ts worstService's reading, passed in: that file reads this one). */
export interface ServicesSaid { tone: 'green' | 'amber' | 'red' | 'grey'; word: string | null }

export interface PageStanding {
  /** How everything stands: a pill's tone and word. */
  state: ItemState
  services: number
  machines: number
  sessions: number
}

/** The services' words that need the user; the others they can say are on their way. */
const SERVICES_NEED: readonly string[] = ['down', 'degraded', 'fallback', 'not answering']

/** How the whole page stands: what needs the user first, then what is on its way; within one of the two a service before
 *  a card, then the first card on the page. "all running" only when every service and every card is well or off by
 *  choice. Null before the services are read. `services` is how many rows the page has. */
export function pageStanding(said: ServicesSaid, services: number, cards: readonly HelperCardModel[]): PageStanding | null {
  if (services === 0) return null
  const word = said.word ? said.word.toLowerCase() : null
  const needs = word !== null && SERVICES_NEED.includes(word)
  const state: ItemState = (needs ? { tone: 'needs', word } : cards.find((c) => c.state.tone === 'needs')?.state)
    ?? (word !== null && !needs ? { tone: 'busy', word } : cards.find((c) => c.state.tone === 'busy')?.state)
    // Grey with rows read: every one is switched off.
    ?? (said.tone === 'grey' ? { tone: 'off', word: 'off' } : { tone: 'ok', word: 'all running' })
  return { state, services, machines: cards.length, sessions: cards.reduce((n, c) => n + c.sessions, 0) }
}

/** What one reading of a card's figures answered: the app's own (this computer's card only) and the machine's. */
export interface CardRead {
  app: AppUsage | null
  machine: MachineUsage | null
}

/** A card's line: what the machine spends on the app's work. Null: not said (nothing read yet, or a machine with no link,
 *  whose last figures are old and the line has no time to say so). */
export interface CardSum { cpu: string | null; mem: string | null; noReport: number; cpuTitle?: string }

/** The sum of a card's blocks: the app (this computer), the helper and the sessions. What was not read is left out, and
 *  of the sessions the line counts, those the read did not answer with both figures are said beside it ("n no report"),
 *  never more than the line counts. A part missing with no such words makes its figure a dash, so no sum looks whole
 *  when it is not: the app's own (without its largest part the sum would mislead) and a running helper's. */
export function cardSum(c: Pick<HelperCardModel, 'remote' | 'running' | 'sessions' | 'cpus'>, read: CardRead | null): CardSum {
  if (!read) return { cpu: null, mem: null, noReport: 0 }
  // With no link the machine's part of the last reading is old: it stays in its blocks, under their read time.
  const machine = c.running ? read.machine : null
  const noReport = machine ? Math.max(0, c.sessions - machine.sessions.filter((s) => s.cpu !== null && s.mem !== null).length) : 0
  // A linked helper not read yet says nothing: the app alone would look like the whole of it.
  if ((c.remote || c.running) && !machine) return { cpu: null, mem: null, noReport }
  // Nothing of it read and its sessions said to have given no figure: the words say it, with no dashes beside them.
  if (c.remote && noReport > 0 && !machine!.helper.cpu && machine!.helper.mem === null && machine!.sessions.every((s) => s.cpu === null && s.mem === null)) return { cpu: null, mem: null, noReport }
  const app = c.remote ? null : addUsage([read.app?.main, read.app?.window, read.app?.gpu])
  const total = addUsage([app, machine?.helper, ...(machine?.sessions ?? [])])
  const gap = (key: 'cpu' | 'mem') => total[key] === null || (app !== null && app[key] === null) || (noReport === 0 && machine !== null && machine.helper[key] === null)
  return {
    cpu: gap('cpu') ? '-' : cpuText(total.cpu!, c.cpus),
    ...(gap('cpu') ? {} : { cpuTitle: cpuTitle(total.cpu!, c.cpus) }),
    mem: gap('mem') ? '-' : memText(total.mem!),
    noReport,
  }
}
