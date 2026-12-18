import { HooksGateway } from '../hooks/hooks-gateway'
import { LoopStallMonitor } from './loop-stall-monitor'
import { SERVICE_ID } from '../../shared/service-health'
import type { HooksGatewayOptions } from '../hooks/hooks-gateway'
import type { HostTransport } from './service-transport'
import type { HookEvent, HooksGatewayStatus } from '../../shared/hook-types'

export interface HooksHost {
  _gatewayHasSecret(sid: string): boolean
  /** Drive a single ingest through the real gateway. `body` defaults to a minimal
   *  PostToolUse; pass a custom body to exercise e.g. transcript_path forwarding. */
  _ingestForTest(sid: string, secret: string, body?: Record<string, unknown>): Promise<void>
}

/** The minimal gateway surface `createHooksHost` depends on. The default
 *  `createGateway` builds a real `HooksGateway`; tests inject a stub (e.g. one
 *  whose `start()` resolves to a bind failure) to exercise the bind-failed path
 *  deterministically. */
export interface HooksGatewayHostFace {
  registerSessionWithSecret(sid: string, secret: string): void
  unregisterSession(sid: string): void
  start(portOverride?: number): Promise<HooksGatewayStatus>
  stop(): Promise<void>
  metrics(): { inFlight: number; eventsTotal: number }
  hasSecret(sid: string): boolean
  /** Every event the gateway takes, whole and redacted, in the order taken. */
  subscribe(cb: (e: HookEvent) => void): () => void
  _handleRequestForTest(args: Parameters<HooksGateway['_handleRequestForTest']>[0]): Promise<{ status: number; body: string }>
}

export interface CreateHooksHostOptions {
  healthBeat?: boolean
  /** Injection seam (default builds a real HooksGateway). */
  createGateway?: (o: HooksGatewayOptions) => HooksGatewayHostFace
}

/**
 * Run the HooksGateway inside a child process, bridged to `transport`.
 * - every event the gateway takes (its subscribers) -> post the digested entry to
 *   the parent. The child has no window and keeps no event: the entry (bounded to
 *   ~8 KB) is in flight to the parent, which hands it to its consumers.
 * - control messages from parent drive register/unregister/start/stop.
 * The gateway answers every hook request at once; nothing is held open here
 * for a decision (2.1.3-beta.14 deleted the dormant permission hold and its
 * two messages).
 */
export function createHooksHost(transport: HostTransport, opts?: CreateHooksHostOptions): HooksHost {
  const createGateway = opts?.createGateway ?? ((o: HooksGatewayOptions) => new HooksGateway(o))
  const gateway = createGateway({
    // The hooks process has no window: nothing is sent from here. Each entry goes to
    // the parent through the subscription below, whole (bounded to ~8 KB).
    emit: () => {},
    // Logs v2 (Task 8): forward the lifted transcript path to main's binder. The
    // gateway lives in this child process, so the path travels over the transport
    // (like events) rather than calling the binder directly.
    onTranscriptPath: (sid, path) => {
      transport.post({ type: 'transcript-path', sid, path })
    },
  })
  gateway.subscribe((entry) => { transport.post({ type: 'event', entry }) })

  // Forward a small set of operationally-useful child events to the diagnostics
  // ring. Metadata-only (never hook bodies). `Date.now()` is fine here -- this is
  // a real child process, NOT a workflow script.
  const postLog = (level: 'info' | 'warn' | 'error', code: string, message: string) =>
    transport.post({ type: 'log', entry: { ts: Date.now(), serviceId: SERVICE_ID.hooks, level, code, message } })

  // Declared ahead of the message handler so the 'stop' case can tear them
  // down explicitly (review nit on 3bddbaa: unref alone leaves the monitor
  // ticking until process exit).
  let loopMonitor: LoopStallMonitor | null = null
  let beat: ReturnType<typeof setInterval> | null = null

  // The one-second heartbeat and the jank monitor behind the Services card's
  // live counters. They run from the moment the host is made, 'stop' ends them,
  // and 'start' brings them back (hooks turned off and on again in Settings is
  // a stop then a start to this same child). Does nothing while they run.
  const startBeat = (): void => {
    if (opts?.healthBeat === false || beat !== null) return
    // Measure THIS child's event-loop jank with the same monitor + thresholds the
    // main process uses (500ms tick, >250ms late = one stall, 60s window), so the
    // "Jank m/c" pill's child half is real rather than a hardcoded 0.
    // One monitor for the host's life, so a stall counted before a stop is
    // still inside its 60s window after the start.
    if (loopMonitor === null) loopMonitor = new LoopStallMonitor()
    const monitor = loopMonitor
    monitor.start()
    beat = setInterval(() => {
      const m = gateway.metrics()
      transport.post({
        type: 'health',
        inFlight: m.inFlight, eventsTotal: m.eventsTotal,
        stallsLastMin: monitor.stallsLastMin(),
      })
    }, 1000)
    if (typeof (beat as { unref?: () => void }).unref === 'function') (beat as { unref: () => void }).unref()
  }

  transport.onMessage((msg) => {
    switch (msg.type) {
      case 'register': gateway.registerSessionWithSecret(msg.sid, msg.secret); break
      case 'unregister': gateway.unregisterSession(msg.sid); break
      case 'start':
        startBeat()
        void gateway.start(msg.port).then((s) => {
          if (s.listening && s.port != null) {
            transport.post({ type: 'bound', port: s.port, pid: process.pid })
          } else {
            postLog('error', 'bind-failed', s.error ?? 'bind-failed')
            transport.post({ type: 'bind-failed', error: s.error ?? 'bind-failed' })
          }
        })
        break
      case 'stop':
        postLog('info', 'child-stop', 'gateway stop requested')
        loopMonitor?.stop()
        if (beat) { clearInterval(beat); beat = null }
        void gateway.stop()
        break
      default: break
    }
  })

  startBeat()

  return {
    _gatewayHasSecret: (sid) => gateway.hasSecret(sid),
    _ingestForTest: (sid, secret, body) => gateway._handleRequestForTest({
      remoteAddress: '127.0.0.1',
      url: '/hook/' + sid,
      headers: { 'x-ccc-hook-token': secret },
      body: JSON.stringify(body ?? { hook_event_name: 'PostToolUse', tool_name: 'Glob' }),
    }).then(() => undefined),
  }
}
