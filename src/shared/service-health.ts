import { VISION_IDLE_MINUTES } from './agent-tools'

export type ServiceState =
  | 'starting' | 'listening' | 'degraded' | 'restarting' | 'not-answering' | 'crashed' | 'stopped'
/** Where a service runs. Each row states its own; there is no default.
 *  - utility-process: its own child process, forked and watched by a supervisor.
 *  - in-process: inside the app's main process.
 *  - in-process-fallback: a utility-process service whose child could not be
 *    kept up, now running inside the main process instead (the hooks gateway).
 *  - helper: the per-machine session helper, a program of its own beside the
 *    app (the Session helper row). */
export type ServiceHost = 'utility-process' | 'in-process' | 'in-process-fallback' | 'helper'

/** The ids of the rows the service registry lists, in the order it lists them. */
export const SERVICE_ID = {
  hooks: 'hooks',
  logging: 'logging',
  tokenomics: 'tokenomics',
  watchdog: 'watchdog',
  mcp: 'mcp',
  helper: 'helper',
} as const
export type ServiceId = (typeof SERVICE_ID)[keyof typeof SERVICE_ID]

/** The name each row shows. Kept in one place, so a row reads the same whether
 *  its owner wrote it or the registry did (for a service that is not there). */
export const SERVICE_LABEL: Record<ServiceId, string> = {
  hooks: 'Hooks gateway',
  logging: 'Transcripts',
  tokenomics: 'Tokenomics',
  watchdog: 'Watchdog',
  mcp: 'MCP server',
  helper: 'Session helper',
}

/** What a service was measured to cost, when something measures it. Each
 *  figure is optional: a row shows only the ones it was given. */
export interface ServiceMeasured {
  /** Share of one CPU core the service used over the sample, in percent. */
  cpuPercent?: number
  /** Files the service's last scan of the disk touched. */
  filesTouchedLastScan?: number
  /** When the figures were taken (ms since the epoch). */
  sampledAt: number
}

export interface ServiceHealth {
  id: string
  label: string
  host: ServiceHost
  state: ServiceState
  port: number | null
  pid: number | null
  startedAt: number | null
  inFlight: number
  eventsTotal: number
  dropsTotal: number
  throughputPerSec: number
  restartCount: number
  lastError: { message: string; ts: number } | null
  mainLoopStallsLastMin: number
  childLoopStallsLastMin: number
  lastHeartbeatAt: number
  // Logging-service-specific, OPTIONAL so the hooks service + createInitialHealth
  // are unaffected. dbBytes = on-disk size of the log DB; lastFlushAt = ts of the
  // last worker health beat (the worker is synchronous, so a beat == a flush point).
  dbBytes?: number
  lastFlushAt?: number
  /** Measured cost, OPTIONAL: absent until something measures this service. */
  measured?: ServiceMeasured
  /** The row reads 'not-answering': when it last said anything (ms since the epoch). The Transcripts row only, and
   *  only while it is silent; the key is gone the moment the process speaks again. */
  silentSince?: number | null
  /** The session helper's row only: the terminals it holds now. */
  heldSessions?: number
  /** A service that wakes when something asks (the Tokenomics row): not
   *  running is its normal state, so a stopped or starting row is no alarm
   *  and its pill reads asleep, never stopped. */
  onDemand?: boolean
  /** The MCP server row only (2.1.3-beta.42, #787): where Vision's browser is.
   *  Idle is its normal state while nothing has needed it: a still word, not a
   *  fault. */
  browser?: VisionBrowserState
}

/** Where Vision's browser is: off with the switch, idle while nothing needs
 *  it, starting at a first call, running, held (running, started with Start
 *  browser: the idle end leaves it), or stopped from Services. */
export const VISION_BROWSER_STATES = ['idle', 'starting', 'running', 'held', 'stopped', 'off'] as const
export type VisionBrowserState = (typeof VISION_BROWSER_STATES)[number]
/** One word each, as the Services row draws it. */
export const VISION_BROWSER_WORD: Record<VisionBrowserState, string> = {
  idle: 'Idle',
  starting: 'Starting',
  running: 'Running',
  held: 'Running',
  stopped: 'Stopped',
  off: 'Off',
}
/** The hover words: what the state means, in a line. The minutes are the one
 *  number main ends the browser by, and the end waits while a session that
 *  holds a page in it is working. */
export const VISION_BROWSER_HINT: Record<VisionBrowserState, string> = {
  idle: `Starts at the first vision call; closes ${VISION_IDLE_MINUTES} minutes after the last one, later while a session using it works`,
  starting: 'Starting for a vision call',
  running: `Closes ${VISION_IDLE_MINUTES} minutes after the last vision call, later while a session using it works`,
  held: 'Started from Services; stays until Stop browser',
  stopped: 'Stopped from Services; Start browser starts it again',
  off: 'Vision is off',
}

/** The Services event log keeps the newest this many lines: a supervised
 *  row's own, the merged tail the panel reads, and the MCP server's and the
 *  session helper's. One number, so the tail is never cut shorter than a row's
 *  log or kept longer. */
export const SERVICE_LOG_CAP = 200

export interface ServiceLogEntry {
  ts: number
  serviceId: string
  level: 'info' | 'warn' | 'error'
  code: string
  message: string
}

/** Per-session watchdog monitor state surfaced to the services view (#235). */
export interface WatchdogSessionMonitor {
  sessionId: string
  status: string
  gaveUp: boolean
  waitUntil: number | null
  /** True when no PTY output has arrived for the silence window. */
  silent: boolean
  /** ms since the last PTY chunk for this session. */
  idleMs: number
  /** True when the session's pane advertises active monitors in its mode
   *  footer ("… · 2 monitors · …"). A monitor session is quiet between
   *  triggers BY DESIGN, so the sleep indicator skips it (RC8). Computed only
   *  for silent sessions — the only ones the moon consults. */
  hasMonitors?: boolean
  /** 2.1.3-beta.32 D52: true while Claude Code lists
   *  background tasks (sub-agents, workflows) under the session's prompt and
   *  the time on one of them changed, or a row appeared, within the last
   *  120 s, as the Watchdog's scans read them. Read at every scan, silent or
   *  not. The sleep indicator skips such a session, and its card's working
   *  mark holds. */
  hasSubflows?: boolean
}

/** Snapshot of the whole watchdog subsystem for the services view (#235). */
export interface WatchdogMonitorSnapshot {
  activeSessions: number
  waitingSessions: number
  silentSessions: number
  throttle: { stallsLastMin: number; tickMs: number }
  sessions: WatchdogSessionMonitor[]
}

/** One freeze of today, as the Services panel lists it and its Copy report
 *  copies it (2.1.3-beta.34 freeze tracking; main's freeze-record.ts writes each to
 *  freezes.jsonl beside app.log). */
export interface FreezeEntry {
  /** When it began (Date.now() time). */
  at: number
  /** How long it lasted. */
  ms: number
  /** 'main': the app's main process was held; 'window': the window did not answer. */
  kind: 'main' | 'window'
  /** What was in flight, as the log line names it (the hover title and the
   *  report keep it). */
  what: string
  /** What the Services list shows: the operations in flight, else the
   *  slowest that overlapped with its time, else 'Not tracked'; 'Window' for
   *  a window freeze. Data, never a sentence. */
  short: string
  /** The text "Copy report" puts on the clipboard. */
  report: string
}

/** The last run's hang, as the next start says it once (2.1.3-beta.37,
 *  crash recovery phase 1; main's hang-notice.ts noticeOf reads the heartbeat
 *  the freeze watchdog's worker left). On a stable build too. */
export interface HangNotice {
  /** When the main thread (or the window) stopped answering (Date.now() time). */
  fromMs: number
  /** How long the worker saw it last, until the app was ended. */
  ms: number
  /** The drives that did not answer during it ('F:', '\\server\share'). */
  drives: string[]
  /** The words, a state: 'Not responding 9 min from 01:54. F: did not answer.' */
  text: string
  /** The text Copy report puts on the clipboard. */
  report: string
}

/** One cause in This week (2.1.3-beta.40, FRZ40 PR 4; main's freeze-week.ts): a freeze's cause
 *  with how many times it came in the 7 days and how long it held the app, or a background
 *  process's CPU with its hours over 5 % of a core. Data: a base name or a word, never a sentence,
 *  a folder or a name of a person. */
export const WEEK_ROWS_MAX = 8

export interface WeekRow {
  /** 'readFileSync of settings.json from tick', 'Not tracked', 'Utility tokenomics CPU'. */
  cause: string
  /** How many freezes (hours, for a process). */
  times: number
  /** How long they held the app in all (the hours' length, for a process). */
  ms: number
  /** Set when the week before had none of this cause. */
  isNew?: true
}

export interface DiagnosticsSnapshot {
  capturedAt: number
  services: ServiceHealth[]
  log: ServiceLogEntry[]
  pty?: PtyIntegritySnapshot
  watchdog?: WatchdogMonitorSnapshot
  /** Today's freezes, oldest first: every build from 2.1.3-beta.40 (they were
   *  betas only), for the Services list and for Slow in the title bar. */
  freezes?: FreezeEntry[]
  /** The last run's hang, when it left one: on every build. */
  hang?: HangNotice
  /** The week's causes, longest first, at most 8 (2.1.3-beta.40): betas only. */
  week?: WeekRow[]
  /** The causes in `week` that repeat (3 times or 60 s in it) or a background process over 5 % of a
   *  core for 6 hours, counted from the running build's own freezes and hours alone (2.1.3-beta.42; `week`
   *  lists every build's): the Services part of the title bar says Slow for one whose row it has not shown. */
  raise?: string[]
  /** Set once main has read the week's files at its start: `week` and `raise` are then whole, so a
   *  cause that is not in `raise` has left it (until then they hold only what came in live). */
  weekRead?: true
}

export interface PtyIntegrityEvent {
  ts: number
  kind: 'resize' | 'desync' | 'byte-gap' | 'end'
  sessionId: string
  detail: string
}

export interface PtySessionIntegrity {
  sessionId: string
  bytesFromPty: number       // bytes main read from node-pty and sent
  bytesReceived: number      // bytes the renderer received over IPC
  bytesWritten: number       // bytes the renderer wrote to xterm
  strippedBytes: number      // bytes stripCursorSequences removed
  byteGap: number            // bytesFromPty - bytesReceived (loss signal; 0 until renderer reports)
  chunksFromPty: number
  appliedCols: number | null // last cols main applied to the PTY
  rendererCols: number | null// last cols the renderer reported
  resizeCount: number
  widthDesyncCount: number
}

export interface PtyIntegritySnapshot {
  sessions: PtySessionIntegrity[]
  totals: { activeSessions: number; bytesFromPty: number; resizes: number; desyncs: number }
  recentEvents: PtyIntegrityEvent[]
}

/** Renderer -> main per-session integrity report (throttled). */
export interface PtyIntegrityReport {
  sessionId: string
  bytesReceived: number
  bytesWritten: number
  strippedBytes: number
  cols: number
  rows: number
  resizeCount: number
  /** The TerminalView mount the counts are from: a new opaque id each time the
   *  view's terminal effect starts (its counts start from 0 there). Main
   *  restarts its byte count for the session when it changes (a re-key that
   *  does not respawn the PTY). At most 64 of [A-Za-z0-9_-]; main ignores any
   *  other value, and a report without one counts against the mount main has. */
  generation?: string
}

/** A fresh row. The caller says where the service runs, so a row never shows
 *  a host it did not state. */
export function createInitialHealth(id: string, label: string, host: ServiceHost): ServiceHealth {
  return {
    id, label, host, state: 'starting',
    port: null, pid: null, startedAt: null,
    inFlight: 0, eventsTotal: 0, dropsTotal: 0, throughputPerSec: 0,
    restartCount: 0, lastError: null,
    mainLoopStallsLastMin: 0, childLoopStallsLastMin: 0, lastHeartbeatAt: 0,
  }
}

/** A single throughput sample: the cumulative event counter at a wall-clock ts.
 *  Each supervisor keeps the LAST sample it computed throughput against. */
export interface ThroughputSample {
  eventsTotal: number
  ts: number
}

/**
 * Pure: events/sec between two successive counter samples, rounded to 1 decimal.
 *
 * Returns 0 when there is no prior sample (first beat — we cannot know a rate
 * yet), when no measurable time has elapsed (ts non-increasing — avoids div-by-0
 * and bogus spikes from same-tick beats), or when the counter went backwards
 * (a restart reset eventsTotal — clamp to 0 rather than report a negative rate).
 * An idle service whose counter does not move honestly reports 0.
 *
 * Kept PURE (no module state, no clock) so it is trivially table-tested and so
 * no main-process import leaks into this shared module.
 */
export function computeThroughput(prev: ThroughputSample | null, next: ThroughputSample): number {
  if (!prev) return 0
  const dtMs = next.ts - prev.ts
  if (dtMs <= 0) return 0
  const dEvents = next.eventsTotal - prev.eventsTotal
  if (dEvents <= 0) return 0
  const perSec = (dEvents / dtMs) * 1000
  return Math.round(perSec * 10) / 10
}

// -- the helpers' reports (2.1.3-beta.32, plan v3.3 lane L17 step L17.2) --------

/**
 * What main read of each machine's session helper, for the
 * Services overlay. A helper is one holder process per session
 * (src/shared/helper-status.ts), so a machine's figures are its holders'
 * added up: the holders the app has a connection to now, each asked on that
 * connection (src/main/helper-health.ts). Typed figures only: no name, path
 * or text from any machine. The window names each machine from its own
 * lists (the Machines page's views, and This computer's status).
 */
export const HELPER_HEALTH_THIS_COMPUTER = 'this-computer'

/** How often main asks each holder while the overlay is open, and while it
 *  is closed, at most; and how long an ask waits for its answer. */
export const HELPER_HEALTH_OPEN_EVERY_MS = 10_000
export const HELPER_HEALTH_CLOSED_EVERY_MS = 60_000
export const HELPER_HEALTH_ASK_TIMEOUT_MS = 3_000
/** The overlay reads every HELPER_HEALTH_OPEN_EVERY_MS while it is open; it
 *  counts as open this long after its last read. */
export const HELPER_HEALTH_WATCH_MS = 15_000
/** The most events the snapshot carries, newest last. */
export const HELPER_HEALTH_EVENTS_MAX = 50
/** How often the overlay reads while it is open: a little past
 *  HELPER_HEALTH_OPEN_EVERY_MS, so a read that lands a few ms early on the
 *  timer still finds each holder due (and the report at most ~10 s old),
 *  while main's bound of one ask per holder every 10 s holds exactly. Well
 *  under HELPER_HEALTH_WATCH_MS, so the overlay stays counted as open. */
export const HELPER_HEALTH_READ_EVERY_MS = HELPER_HEALTH_OPEN_EVERY_MS + 500
/** A machine whose tabs go through its helper but whose holders the app has
 *  no connection to reads "reconnecting" this long after the app last had
 *  one (or last heard from it), then "unreachable": a tab's quick tries last
 *  about 95 s (remote-helper/reach.ts REACH_SCHEDULE.quickMs). */
export const HELPER_HEALTH_RECONNECT_MS = 120_000

export interface HelperHealthMachine {
  /** HELPER_HEALTH_THIS_COMPUTER, or an added machine's device id. */
  id: string
  /** Its holders the app has a connection to now. */
  holders: number
  /** Of them, those whose last ask was answered with a report that read. */
  answered: number
  /** Of them, those that do not offer the report (a helper before 0.3.0). */
  older: number
  /** The sessions the answered holders hold (each holds one, or none while it starts or ends). */
  held: number
  /** Their CPU, added up: hundredths of a percent of one core (100 is 1 %);
   *  null where none of them gave it. */
  cpu: number | null
  /** Their resident memory, added up, in bytes; null where none gave it. */
  mem: number | null
  /** The longest uptime among them, in seconds, by its holder's own clock;
   *  null with no answer. */
  up: number | null
  /** When that holder started (ms since 1970, its machine's clock); null with no answer. */
  started: number | null
  /** `error` messages the holders sent since each one's previous report read
   *  (since it started, at its first), added up. A holder whose connection
   *  closed and opened again is the same holder: its count goes on from the
   *  report read before the close. */
  errors: number
  /** The helper's version from the newest report, [major, minor, patch];
   *  null when none read or it was not three numbers. */
  version: [number, number, number] | null
  /** When the newest report was read, by this computer's clock (ms); null with none. */
  readAt: number | null
  /** The last half hour, one entry a minute, oldest first: each the sum of
   *  the holders' samples at that place from the newest; null where none gave one. */
  history: { cpu: Array<number | null>; mem: Array<number | null> }
  /** When the app last had a connection open to one of its holders (this
   *  computer's clock, ms); null when it has had none this run. With
   *  `holders` 0, the machine's links have all gone since then. */
  linkedAt: number | null
  /** When a tab of this machine gave up its link to its holder, every try
   *  made (remote-helper/session.ts RemoteDriver.connect: the link stayed
   *  down, not a holder that was gone), if no link to the machine has opened
   *  since; null otherwise. With `holders` 0 and that tab still open, ended,
   *  the machine reads unreachable until a link opens again or a Check
   *  answers after it. */
  lostAt: number | null
}

export interface HelperHealthEvent {
  ts: number
  /** HELPER_HEALTH_THIS_COMPUTER, or an added machine's device id. */
  machine: string
  /** first-report: its holders answered for the first time this run;
   *  no-report: none answered where one did before; report-back: they answer again. */
  kind: 'first-report' | 'no-report' | 'report-back'
  /** The sessions held as of that read. */
  held: number
}

export interface HelperHealthSnapshot {
  capturedAt: number
  /** When main began reading the helpers (this computer's clock, ms): a
   *  machine whose tabs have had no link since counts its wait from here. */
  since: number
  /** This computer first, then each added machine the app has a holder
   *  connection to now, or had one to earlier this run (with `holders` 0). */
  machines: HelperHealthMachine[]
  events: HelperHealthEvent[]
}

// -- usage, read only when it is opened (2.1.3-beta.36, lane SVB) -------------

/**
 * The approved Services and Sentinel v4 (canvas 2db7e0ab91292cecba6c3577):
 * in the Services overlay's Advanced view, the App head's chevron opens the
 * app's own usage, and a machine card's chevron opens that machine's: its
 * helper and the sessions it holds. Each open is one read, made then and
 * never again until it is opened again: nothing polls. Typed figures only:
 * no name, path or command line of any process.
 *
 * A CPU figure is hundredths of a percent of one core (100 is 1 %), worked
 * out from two readings USAGE_READ_GAP_MS apart; a memory figure is bytes.
 * A figure that was not read is null, never 0.
 */
/** The two readings of one read are this far apart. */
export const USAGE_READ_GAP_MS = 400
/** A machine's read waits this long at most, for all its holders together. */
export const USAGE_READ_DEADLINE_MS = 3_000
/** The longest machine key the read takes: HELPER_HEALTH_THIS_COMPUTER or a device id. */
export const USAGE_MACHINE_KEY_MAX = 128

export interface UsageFigure {
  /** Hundredths of a percent of one core; null when not read. */
  cpu: number | null
  /** Bytes; null when not read. */
  mem: number | null
}

/** The app's own read: its main process (with the app's services and any
 *  helper process of its own), its window, and its GPU process. */
export interface AppUsage {
  /** When it was read (this computer's clock, ms). */
  at: number
  main: UsageFigure
  window: UsageFigure
  gpu: UsageFigure
}

/** One session a machine's helper holds. */
export interface MachineUsageSession {
  /** The helper's session id (its holder's record): the window names it. */
  session: string
  cpu: number | null
  mem: number | null
}

/** A machine's read: its helper (the holders' own processes, added up) and
 *  each session they hold. No machine total. */
export interface MachineUsage {
  /** HELPER_HEALTH_THIS_COMPUTER, or an added machine's device id. */
  machine: string
  /** When it was read (this computer's clock, ms). */
  at: number
  helper: UsageFigure
  /** Every holder of the machine the app has a link to, oldest link first:
   *  null figures where it gave none. */
  sessions: MachineUsageSession[]
  /** Of them, those that gave no figures: a helper before 0.4.0, or one
   *  that did not answer both readings in time. */
  unread: number
}
