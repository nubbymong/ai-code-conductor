/**
 * The Conductor MCP server's start, and its Relaunch (2.1.3-beta.34, lane ND;
 * the approved Services v3 mockup, canvas 3a630ec3: the MCP server row, down,
 * shows its reason, "Port 43917 is in use", with Relaunch).
 *
 * The server runs inside the main process and is started once at launch
 * (index.ts). When that start fails, its row reads down with the reason, and
 * Relaunch starts THAT SERVER again, on the same port, in the same process:
 * nothing else restarts, the app included. It is offered only while the
 * server is down; a press while one is under way, or while the server runs,
 * starts nothing.
 *
 * The keeper holds the state the row is read from (services/service-registry
 * mcpServerRow): running and its port from the server itself, the reason the
 * last start failed, and whether a relaunch is under way. Every change of
 * that state is told to the Services view (`changed`).
 *
 * 2.1.3-beta.38 (Agent tools and Services events): it also keeps the row's
 * log, in the supervised rows' shape and under their cap (a start that
 * worked, with its port; a start that failed, with the reason the row shows;
 * Relaunch asked; relaunched; stopped), the count of the relaunches that
 * worked (the row's Restarts) and the time of its last start (the row's Up).
 * The server stops only at quit, or by itself on an error once listening;
 * the keeper sees the second at its next read, and logs it once, stamped with
 * that read's time: nothing tells it when the server stopped.
 *
 * The panel draws a line as its code, then its message, so a message adds only
 * what its code does not say ("started" + "on port 19333").
 */
import { SERVICE_ID } from '../../shared/service-health'
import type { ServiceLogEntry } from '../../shared/service-health'
import type { McpServerState, ServiceRestartResult } from './service-registry'

/** The supervised rows' cap (service-supervisor.ts, log-supervisor.ts): the
 *  newest this many lines are kept. */
export const MCP_LOG_CAP = 200

export interface McpKeeperDeps {
  /** The port this build's server listens on (dev and prod differ). */
  port: () => number
  /** Starts the server on `port`; rejects with the reason it could not. */
  start: (port: number) => Promise<void>
  /** The server exists (it may not be listening yet). */
  running: () => boolean
  /** The port it listens on; 0 until it is listening. */
  listeningPort: () => number
  /** Forgets the port the last start was asked for, so a start after a
   *  failure is not taken for one already running. */
  resetPort: () => void
  /** The row's state changed: push it to the Services view. */
  changed: () => void
  /** A line for the main log. */
  logInfo?: (line: string) => void
  logError?: (line: string, err?: unknown) => void
  now?: () => number
}

export interface McpKeeper {
  /** The start at launch. Resolves either way; a failure is kept for the row. */
  start: () => Promise<void>
  /** The row's Relaunch: starts the server again when it is down. Answers at
   *  once; the start runs on, and its result reaches the row (`changed`). */
  relaunch: () => ServiceRestartResult
  /** What the MCP server row is read from. */
  state: () => McpServerState
}

/** What the row says when a start failed with no words of its own. */
const MCP_DID_NOT_START = 'Did not start'

/** Why a start failed, in the row's words: the port taken or refused, else
 *  the system's own words, else a short state (never "null" or
 *  "[object Object]"). */
export function mcpStartReason(err: unknown, port: number): string {
  const code = (err as { code?: unknown } | null)?.code
  if (code === 'EADDRINUSE') return `Port ${port} is in use`
  if (code === 'EACCES') return `Port ${port} is not allowed`
  const message = (err as { message?: unknown } | null)?.message
  if (typeof message === 'string' && message.trim() !== '') return message
  if (typeof err === 'string' && err.trim() !== '') return err
  return MCP_DID_NOT_START
}

export function createMcpKeeper(deps: McpKeeperDeps): McpKeeper {
  const now = deps.now ?? Date.now
  let startError: { message: string; ts: number } | null = null
  let relaunching = false
  /** When the last start that worked settled; null before one has. */
  let startedAt: number | null = null
  /** The relaunches that worked. */
  let restarts = 0
  /** The server was up when the keeper last looked: a read that finds it
   *  gone logs one stopped line. */
  let up = false
  /** The port of the last start that worked: a stopped line names it. */
  let lastPort = 0
  const log: ServiceLogEntry[] = []

  const note = (level: ServiceLogEntry['level'], code: string, message: string) => {
    log.push({ ts: now(), serviceId: SERVICE_ID.mcp, level, code, message })
    if (log.length > MCP_LOG_CAP) log.splice(0, log.length - MCP_LOG_CAP)
  }

  /** Whether the server runs now; one that stopped since the keeper last
   *  saw it up is logged here, once. */
  const look = (): boolean => {
    const running = deps.running()
    if (up && !running) {
      up = false
      note('warn', 'stopped', `on port ${lastPort}`)
    }
    return running
  }

  const tell = () => {
    // A push that fails has no caller to catch it: logged, never thrown.
    try { deps.changed() } catch (err) { deps.logError?.('[mcp] Services push after the MCP server start failed:', err) }
  }

  /** One start on this build's port: clears the kept reason when it is up,
   *  keeps the new one when it is not. */
  const attempt = async (why: 'launch' | 'relaunch'): Promise<boolean> => {
    const port = deps.port()
    try {
      await deps.start(port)
      startError = null
      startedAt = now()
      up = true
      lastPort = port
      if (why === 'relaunch') {
        restarts++
        deps.logInfo?.(`[mcp] Conductor MCP server relaunched on port ${port}`)
        note('info', 'relaunched', `on port ${port}`)
      } else {
        note('info', 'started', `on port ${port}`)
      }
      return true
    } catch (err) {
      deps.logError?.(`[main] Conductor MCP server ${why === 'launch' ? 'startup' : 'relaunch'} failed: ${(err as { message?: unknown } | null)?.message ?? err}`)
      startError = { message: mcpStartReason(err, port), ts: now() }
      note('error', 'start-failed', startError.message)
      return false
    }
  }

  return {
    start: async () => {
      await attempt('launch')
      tell()
    },

    relaunch: () => {
      if (relaunching) return { ok: false, reason: 'busy' }
      if (look()) return { ok: false, reason: 'running' }
      relaunching = true
      note('info', 'relaunch', 'asked')
      // The wrapper's port is set only by a start that worked; reset it, so
      // this start is not taken for one already running.
      deps.resetPort()
      tell()
      void attempt('relaunch').finally(() => {
        relaunching = false
        tell()
      })
      return { ok: true }
    },

    state: () => ({
      running: look(),
      port: deps.listeningPort(),
      startError,
      relaunching,
      startedAt,
      restarts,
      log: [...log],
    }),
  }
}
