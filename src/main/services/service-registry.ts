/**
 * service-registry.ts: the one list of service rows.
 *
 * Every service the Services panel shows is one entry in `rows` below. An
 * entry says how its row is read and where a restart of it goes. It replaces
 * the hand merge of four sources the diagnostics handlers used to do, and the
 * restart special cases that sat beside it.
 *
 * The registry starts and forks nothing. The supervised services keep their
 * own supervisors (hooks gateway, session logging, usage index) over the one
 * Supervisor base (./supervisor.ts); the registry only asks each for its row
 * and hands it a restart. Each source is a getter asked on every read, so a
 * service that is created later, or never, is seen as it is at that moment.
 *
 * A registered service always has its row. One that is not there to ask (off
 * in Settings, not started) reads stopped, with the host it runs on when it is
 * on. One whose source throws reads crashed, with the reason, and the other
 * rows still arrive: the pill, the panel and the sleep indicator all read the
 * one snapshot, so a single bad read must not take it away from all three.
 *
 * No default export (project convention).
 */
import { createInitialHealth, SERVICE_ID, SERVICE_LABEL, SERVICE_LOG_CAP, WEEK_ROWS_MAX, type VisionBrowserState } from '../../shared/service-health'
import type {
  DiagnosticsSnapshot,
  FreezeEntry,
  HangNotice,
  PtyIntegritySnapshot,
  ServiceHealth,
  ServiceHost,
  ServiceId,
  ServiceLogEntry,
  WatchdogMonitorSnapshot,
  WeekRow,
} from '../../shared/service-health'
import { stallsLastMin as mainLoopStallsLastMin } from './loop-stall-monitor'

export type ServiceRestartResult = { ok: boolean; reason?: string }

/** What the registry asks of a supervised service: its row with its own log
 *  tail, and a restart. The hooks, logging and usage-index supervisors all
 *  answer this as they are. */
export interface SupervisedService {
  getDiagnosticsSnapshot: () => DiagnosticsSnapshot
  manualRestart: (serviceId: string) => ServiceRestartResult
}

/** The Watchdog has no supervisor and no child: it runs per session inside
 *  the main process. Its monitor snapshot also feeds the panel's own section. */
export interface WatchdogService {
  getMonitorSnapshot: () => WatchdogMonitorSnapshot
  getDiagnosticsSnapshot: (mon?: WatchdogMonitorSnapshot) => DiagnosticsSnapshot
  manualRestart: (serviceId: string) => ServiceRestartResult
}

/** The MCP server's own state, as its module reports it. */
export interface McpServerState {
  /** The HTTP server exists (it may not be listening yet). */
  running: boolean
  /** The port it listens on; 0 until it is listening. */
  port: number
  /** Why the start at launch failed, when it did. Shown only while the server
   *  is not running. */
  startError?: { message: string; ts: number } | null
  /** Its row's Relaunch is starting it again (services/mcp-relaunch.ts). */
  relaunching?: boolean
  /** 2.1.3-beta.38: when its last start that worked settled (the row's Up,
   *  while it runs); null before one has. */
  startedAt?: number | null
  /** 2.1.3-beta.38: the relaunches that worked (the row's Restarts). */
  restarts?: number
  /** 2.1.3-beta.38: the keeper's own log, oldest first. */
  log?: ServiceLogEntry[]
  /** 2.1.3-beta.42 (#787): where Vision's browser is (vision-switch.ts): Idle
   *  while nothing has needed it. Not a state of the server, so never a fault. */
  browser?: VisionBrowserState
}

/** What the session helper says of itself (src/main/session-helper/manager.ts). */
export interface SessionHelperRowState {
  state: 'off' | 'not-installed' | 'starting' | 'ready' | 'failed'
  /** The terminals it holds now. */
  held: number
  lastError: { message: string; ts: number } | null
  /** 2.1.3-beta.38: one line each time `state` changed, oldest first. */
  log?: ServiceLogEntry[]
}

export interface ServiceRegistrySources {
  hooks: () => SupervisedService | null
  logging: () => SupervisedService | null
  tokenomics: () => SupervisedService | null
  /** 2.1.3-beta.39: Tokenomics is on and no worker runs (it wakes when its
   *  page, a read or an attribution asks). Its row with no supervisor is then
   *  asleep: stopped and on demand, not an alarm. Absent or false: stopped. */
  tokenomicsAsleep?: () => boolean
  watchdog: () => WatchdogService | null
  mcp: () => McpServerState
  /** The MCP server row's Relaunch (2.1.3-beta.34): starts that server again
   *  while it is down (services/mcp-relaunch.ts). Absent: the row has no
   *  restart. */
  mcpRelaunch?: () => ServiceRestartResult
  /** The session helper; null (or absent) while it was never switched on. */
  helper?: () => SessionHelperRowState | null
  /** PTY integrity is not a service row: it is a block of its own in the
   *  snapshot, plus lines in the shared log. */
  pty?: () => { snapshot: PtyIntegritySnapshot; logs: ServiceLogEntry[] } | null
  /** Today's freezes (2.1.3-beta.34 freeze tracking): every build from
   *  2.1.3-beta.40; the snapshot has no list while there are none. */
  freezes?: () => FreezeEntry[] | null
  /** The last run's hang (2.1.3-beta.37, crash recovery phase 1): on every
   *  build; null (or absent) when it left none. */
  hang?: () => HangNotice | null
  /** The week's causes (2.1.3-beta.40, FRZ40 PR 4; freeze-week.ts): betas only;
   *  null when there are none to say or this is a stable build. */
  week?: () => { week: WeekRow[]; raise: string[]; read?: boolean } | null
  /** Injectable clock for tests. */
  now?: () => number
}

export interface ServiceRegistry {
  /** Every row, in the order the panel shows them, with the merged log tail
   *  and the PTY and Watchdog blocks. */
  snapshot: () => DiagnosticsSnapshot
  /** Restart one service by its row id, through whatever owns it. */
  restart: (serviceId: string) => ServiceRestartResult
}

interface RowReading {
  row: ServiceHealth
  log: ServiceLogEntry[]
  watchdog?: WatchdogMonitorSnapshot
}

interface ServiceRow {
  id: string
  label: string
  /** Where the service runs when it is on. Used for its stopped row; a
   *  running service states its own host. */
  host: ServiceHost
  /** The row as it is now, or null when the service is not there to ask. */
  read: () => RowReading | null
  /** Absent when the row cannot be restarted on its own. */
  restart?: () => ServiceRestartResult
  /** Whether a row with no worker is asleep, not off (2.1.3-beta.39). */
  asleep?: () => boolean
}

/** A supervisor's snapshot holds its one row and its log tail. */
function fromSnapshot(id: string, snap: DiagnosticsSnapshot): RowReading | null {
  const row = snap.services.find((s) => s.id === id)
  return row ? { row, log: snap.log } : null
}

function restartVia(id: string, get: () => { manualRestart: (serviceId: string) => ServiceRestartResult } | null): ServiceRestartResult {
  const owner = get()
  return owner ? owner.manualRestart(id) : { ok: false, reason: 'no-supervisor' }
}

/** Why a source could not be read, as one line. */
function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** The MCP server row, from the server's own state. It runs inside the main
 *  process and is started at launch, and again by its row's Relaunch while
 *  it is down. */
export function mcpServerRow(m: McpServerState): ServiceHealth {
  const row = createInitialHealth(SERVICE_ID.mcp, SERVICE_LABEL.mcp, 'in-process')
  if (m.relaunching) {
    row.state = 'restarting'
  } else if (m.running) {
    // The server object exists from the moment it is created; its port is
    // set once it is listening.
    row.state = m.port > 0 ? 'listening' : 'starting'
    row.port = m.port > 0 ? m.port : null
  } else if (m.startError) {
    row.state = 'crashed'
    row.lastError = { message: m.startError.message, ts: m.startError.ts }
  } else {
    row.state = 'stopped'
  }
  // Up only while it listens; Restarts the keeper's own count (a zero there
  // is a real one: the keeper counts every relaunch that worked).
  row.startedAt = row.state === 'listening' ? (m.startedAt ?? null) : null
  row.restartCount = m.restarts ?? 0
  if (m.browser !== undefined) row.browser = m.browser
  return row
}

/** The session helper row. It runs beside the app as a program of its own,
 *  one holder per terminal, and has no restart: the app starts it. */
export function sessionHelperRow(h: SessionHelperRowState): ServiceHealth {
  const row = createInitialHealth(SERVICE_ID.helper, SERVICE_LABEL.helper, 'helper')
  row.state = h.state === 'ready' ? 'listening' : h.state === 'starting' ? 'starting' : h.state === 'off' ? 'stopped' : 'crashed'
  row.heldSessions = h.held
  // A last error shows on a row that is not working; a working one is clean.
  if (row.state === 'crashed' && h.lastError) row.lastError = { message: h.lastError.message, ts: h.lastError.ts }
  return row
}

/** The services that changed state since `previous`, one line each, and the states now (2.1.3-beta.40).
 *  The line is the id and the two state words and nothing else: never a row's reason, host, path or
 *  port. A service seen for the first time says it came from `unknown`. A row that cannot be read
 *  is skipped. `previous` is not changed. */
export function serviceStateChanges(
  previous: ReadonlyMap<string, string>,
  services: ReadonlyArray<{ id: string; state: string }>,
): { lines: string[]; next: Map<string, string> } {
  const lines: string[] = []
  const next = new Map<string, string>()
  for (const s of services) {
    if (!s || typeof s.id !== 'string' || typeof s.state !== 'string') continue
    const from = previous.get(s.id) ?? 'unknown'
    if (from !== s.state) lines.push(`[services] ${s.id}: ${from} -> ${s.state}`)
    next.set(s.id, s.state)
  }
  return { lines, next }
}

/** The one that is kept between pushes: `write` gets each line of a change (app.log, from main's
 *  push). A writer that throws never stops the push, and a change is said once. */
export function createServiceStateLog(write: (line: string) => void): (services: ReadonlyArray<{ id: string; state: string }>) => void {
  let known: ReadonlyMap<string, string> = new Map()
  return (services) => {
    const { lines, next } = serviceStateChanges(known, services)
    known = next
    for (const line of lines) {
      try { write(line) } catch { /* the log is not the push's to stop */ }
    }
  }
}

export function createServiceRegistry(sources: ServiceRegistrySources): ServiceRegistry {
  const now = sources.now ?? (() => Date.now())

  const supervised = (id: ServiceId, get: () => SupervisedService | null): ServiceRow => ({
    id,
    label: SERVICE_LABEL[id],
    host: 'utility-process',
    read: () => {
      const sup = get()
      return sup ? fromSnapshot(id, sup.getDiagnosticsSnapshot()) : null
    },
    restart: () => restartVia(id, get),
  })

  // The list. Its order is the order of the cards in the panel.
  const rows: ServiceRow[] = [
    // The hooks gateway is forked as its own utility process
    // (fork-hooks-child.ts). With hooks off in Settings no supervisor exists.
    supervised(SERVICE_ID.hooks, sources.hooks),
    // No supervisor when session logging is off in Settings.
    supervised(SERVICE_ID.logging, sources.logging),
    // The usage index. No supervisor while it sleeps (2.1.3-beta.39), when it
    // is off in Settings, or when it was not started.
    { ...supervised(SERVICE_ID.tokenomics, sources.tokenomics), ...(sources.tokenomicsAsleep ? { asleep: sources.tokenomicsAsleep } : {}) },
    {
      id: SERVICE_ID.watchdog,
      label: SERVICE_LABEL.watchdog,
      host: 'in-process',
      read: () => {
        const wd = sources.watchdog()
        if (!wd) return null
        // One monitor snapshot per read: the row is derived from it, and the
        // pane read it carries for a silent session should run once, not twice.
        const mon = wd.getMonitorSnapshot()
        const got = fromSnapshot(SERVICE_ID.watchdog, wd.getDiagnosticsSnapshot(mon))
        return got ? { ...got, watchdog: mon } : null
      },
      restart: () => restartVia(SERVICE_ID.watchdog, sources.watchdog),
    },
    {
      id: SERVICE_ID.mcp,
      label: SERVICE_LABEL.mcp,
      host: 'in-process',
      read: () => {
        const m = sources.mcp()
        return { row: mcpServerRow(m), log: m.log ?? [] }
      },
      // The server lives inside the main process and the open sessions hold
      // connections to it, so a running one is never restarted from here.
      // While it is down, its row's Relaunch starts it again (2.1.3-beta.34):
      // that server only, on its port, in this process.
      ...(sources.mcpRelaunch ? { restart: sources.mcpRelaunch } : {}),
    },
    {
      // The session helper (2.1.3-beta.6). Off in Settings: stopped.
      id: SERVICE_ID.helper,
      label: SERVICE_LABEL.helper,
      host: 'helper',
      read: () => {
        const h = sources.helper?.() ?? null
        return h ? { row: sessionHelperRow(h), log: h.log ?? [] } : null
      },
      // No restart: each held terminal is a holder of its own, and ending
      // them would end the terminals. The app starts the helper.
    },
  ]

  const stoppedRow = (r: ServiceRow): ServiceHealth => {
    // A row that wakes on demand says so while it sleeps; a source that cannot
    // say leaves it plainly stopped.
    let asleep = false
    try { asleep = r.asleep?.() === true } catch { asleep = false }
    return { ...createInitialHealth(r.id, r.label, r.host), state: 'stopped', ...(asleep ? { onDemand: true } : {}) }
  }
  // A row whose source threw: it says so itself, and the snapshot carries on.
  const unreadableRow = (r: ServiceRow, err: unknown, ts: number): ServiceHealth => ({
    ...createInitialHealth(r.id, r.label, r.host),
    state: 'crashed',
    lastError: { message: `row could not be read: ${reasonOf(err)}`, ts },
  })

  return {
    snapshot: () => {
      const capturedAt = now()
      const services: ServiceHealth[] = []
      const log: ServiceLogEntry[] = []
      let watchdog: WatchdogMonitorSnapshot | undefined
      for (const r of rows) {
        let got: RowReading | null
        try {
          got = r.read()
        } catch (err) {
          services.push(unreadableRow(r, err, capturedAt))
          continue
        }
        services.push(got ? got.row : stoppedRow(r))
        if (!got) continue
        log.push(...got.log)
        if (got.watchdog) watchdog = got.watchdog
      }
      // The PTY block is read the same way: when it cannot be, it is left out
      // and the log says why, and the rows above still arrive.
      let pty: { snapshot: PtyIntegritySnapshot; logs: ServiceLogEntry[] } | null = null
      try {
        pty = sources.pty?.() ?? null
      } catch (err) {
        log.push({ ts: capturedAt, serviceId: 'pty', level: 'error', code: 'pty-read-failed', message: `PTY integrity could not be read: ${reasonOf(err)}` })
      }
      if (pty) log.push(...pty.logs)
      // One tail for every source: oldest first, the newest SERVICE_LOG_CAP kept.
      log.sort((a, b) => a.ts - b.ts)
      if (log.length > SERVICE_LOG_CAP) log.splice(0, log.length - SERVICE_LOG_CAP)
      // The main process's own event-loop stalls go on EVERY row: both ways
      // the snapshot leaves (the push and the GET handler) come through here.
      // A child's own stalls arrive on its row over its heartbeat.
      const mainStalls = mainLoopStallsLastMin()
      // Today's freezes: left out when there are none or they cannot be read.
      let freezes: FreezeEntry[] | null = null
      try { freezes = sources.freezes?.() ?? null } catch { freezes = null }
      // The last run's hang: on a stable build too.
      let hang: HangNotice | null = null
      try { hang = sources.hang?.() ?? null } catch { hang = null }
      // The week's causes: left out when there are none or they cannot be read.
      let week: { week: WeekRow[]; raise: string[]; read?: boolean } | null = null
      try { week = sources.week?.() ?? null } catch { week = null }
      return {
        capturedAt,
        services: services.map((s) => ({ ...s, mainLoopStallsLastMin: mainStalls })),
        log,
        ...(pty ? { pty: pty.snapshot } : {}),
        ...(watchdog ? { watchdog } : {}),
        ...(freezes && freezes.length > 0 ? { freezes } : {}),
        ...(hang ? { hang } : {}),
        ...(week && week.week.length > 0 ? { week: week.week.slice(0, WEEK_ROWS_MAX) } : {}),
        ...(week && week.raise.length > 0 ? { raise: week.raise.slice(0, WEEK_ROWS_MAX) } : {}),
        ...(week?.read === true ? { weekRead: true as const } : {}),
      }
    },

    restart: (serviceId) => {
      const r = rows.find((x) => x.id === serviceId)
      if (!r) return { ok: false, reason: 'unknown-service' }
      if (!r.restart) return { ok: false, reason: 'not-restartable' }
      return r.restart()
    },
  }
}
