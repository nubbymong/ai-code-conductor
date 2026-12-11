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
 */
import type { McpServerState, ServiceRestartResult } from './service-registry'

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
      if (why === 'relaunch') deps.logInfo?.(`[mcp] Conductor MCP server relaunched on port ${port}`)
      return true
    } catch (err) {
      deps.logError?.(`[main] Conductor MCP server ${why === 'launch' ? 'startup' : 'relaunch'} failed: ${(err as { message?: unknown } | null)?.message ?? err}`)
      startError = { message: mcpStartReason(err, port), ts: now() }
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
      if (deps.running()) return { ok: false, reason: 'running' }
      relaunching = true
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
      running: deps.running(),
      port: deps.listeningPort(),
      startError,
      relaunching,
    }),
  }
}
