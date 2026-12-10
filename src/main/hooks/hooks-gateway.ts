import http from 'node:http'
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto'
import {
  DEFAULT_HOOKS_PORT,
  PORT_RETRY_COUNT,
  PORT_RETRY_OFFSET_MAX,
  RING_BUFFER_CAP,
  type RingBufferEntry,
} from './hooks-types'
import { redactHookPayload } from './hook-payload-redactor'
import { boundPayloadForFeed } from './bound-feed-payload'
import { IPC } from '../../shared/ipc-channels'
import type {
  HookEvent,
  HookEventKind,
  HooksGatewayStatus,
} from '../../shared/hook-types'
import { logTrace, logWarn, logError } from '../debug-logger'
// ONE shape filter for the transcript path, shared with the SSH sentinel source.
// Re-exported so the existing gateway tests keep importing it from here.
import { sanitiseTranscriptPath } from '../logging/transcript-discovery'
export { sanitiseTranscriptPath }

// Diagnostics (opt-in, verbose-gated): module-level in-flight counter for the
// hooks HTTP handler. Incremented on handler entry, decremented when the
// handler returns. Logged on receipt + response so a heavy parallel tool-use
// workload (ultracode) shows whether requests are piling up at the gateway.
// Metadata only -- never reflects payload contents.
let hooksInFlight = 0

// Cap the incoming HTTP body at 4 MiB. The old 256 KiB cap assumed hook
// payloads "top out around a few KB" -- false for PostToolUse on a large file
// (Claude Code includes the tool input/response, so an Edit against a ~390 KB
// file produced a body over 256 KiB and got 413'd, silently dropping that
// edit from CCC's activity feed). 4 MiB gives ~10x headroom over a single
// big-file edit while still bounding a misbehaving local client; the gateway
// is loopback-only and token-gated, so the DoS surface is already small.
const MAX_REQUEST_BODY_BYTES = 4 * 1024 * 1024

/**
 * Length-checked, constant-time token comparison.
 *
 * Same shape as `tokensMatch` in conductor-mcp-server.ts, and here for the same
 * reason: two local servers checking a per-session bearer token should not
 * disagree about how. The practical risk is low -- a loopback token with 122
 * bits of CSPRNG entropy is not realistically recoverable by timing -- but "low"
 * is an argument for consistency, not against it, and the inconsistency was
 * noted while tracing GHSA-hw7c-g5pw-w725 (#180).
 *
 * Compares fixed-size SHA-256 DIGESTS rather than the raw buffers. That removes
 * two rough edges of the length-guard-then-compare shape:
 *   - no length side-channel, and no early return on a length mismatch;
 *   - `Buffer.from(x, 'utf8')` is LOSSY for unpaired surrogates (every one becomes
 *     EF BF BD), so distinct strings could transcode to identical buffers. Not
 *     reachable here -- the secret is an ASCII `randomUUID()` -- but a comparison
 *     that is only correct because of a property of the caller is one refactor
 *     away from being wrong.
 */
export function tokensMatch(presented: string, expected: string): boolean {
  // Refuse rather than authenticate on an empty expected secret: two empty
  // inputs hash identically, so a session whose secret failed to generate would
  // otherwise accept an empty token.
  if (!presented || !expected) return false
  const a = createHash('sha256').update(presented, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}

/**
 * Bounds for the scalar fields lifted straight out of a hook body.
 *
 * `hooks-types.ts` documents a hard per-session feed ceiling: RING_BUFFER_CAP
 * entries times a ~8 KiB bounded payload. That was only true of `payload`.
 * `event`, `toolName` and the derived `summary` sat OUTSIDE `boundPayloadForFeed`,
 * so a 1 MiB body produced a 2 MB ring entry and the documented ceiling was off
 * by three orders of magnitude (#180). These are what make the ceiling real.
 *
 * A real event name is ~20 characters and a real tool name ~10, so 128 is
 * generous; the summary is a one-line label in the feed.
 */
const MAX_SCALAR_LENGTH = 128
const MAX_SUMMARY_LENGTH = 256

/** Truncate a scalar lifted from a hook body. Undefined passes through. */
function boundScalar(v: string | undefined): string | undefined {
  if (v === undefined) return undefined
  return v.length > MAX_SCALAR_LENGTH ? v.slice(0, MAX_SCALAR_LENGTH) : v
}

/** Truncate the derived feed summary. */
function boundSummary(v: string): string {
  return v.length > MAX_SUMMARY_LENGTH ? `${v.slice(0, MAX_SUMMARY_LENGTH - 1)}…` : v
}

// Cap how many request bodies may be buffering at once. The gateway is
// loopback-only and token-gated, but a buggy/hostile LOCAL process could still
// open many concurrent uploads and, at 4 MiB each, drive the hooks
// utilityProcess into memory pressure / OOM (its supervisor then restarts it,
// dropping the live feed). 32 concurrent 4 MiB bodies = ~128 MiB worst case,
// far above any real hook fan-out. Excess requests are rejected with 503 before
// a single byte is buffered.
const MAX_CONCURRENT_BUFFERING = 32

/** 2.1.3-beta.31 (planning #536): how long the gateway waits for the reply
 *  that carries a tab's canvas decisions before it answers the event with an
 *  empty `{}`, as every other event is answered. Well inside the CLI's own
 *  wait for an HTTP hook. */
export const INBOX_REPLY_WAIT_MS = 1_500

/** 2.1.3-beta.31: the reply the gateway gives the main agent's Stop or
 *  prompt of a tab whose decisions it carries: the JSON body, and the keys of
 *  the decisions in it (canvas/decision-inbox.ts replyFor). */
export interface HookReply {
  keys: string[]
  body: Record<string, unknown>
}

/**
 * 2.1.3-beta.31 (planning #536; plan section 3.4, the gateway's route): the
 * app's record of a tab's canvas decisions, asked for a reply to the main
 * agent's Stop or prompt (an event with no `agent_id`) after the request is
 * authenticated and before the event is passed on, so the typing that the
 * same Stop sets off skips what the reply carries. `written` is told once
 * whether the request's socket was still open when the reply had been
 * written: only then were the decisions handed.
 */
export interface HookReplySource {
  reply(sessionId: string, event: string, agentId: string | undefined): HookReply | null | Promise<HookReply | null>
  written(sessionId: string, keys: readonly string[], delivered: boolean): void
}

export interface HooksGatewayOptions {
  defaultPort?: number
  emit: (channel: string, payload: unknown) => void
  /**
   * Logs v2 (Task 8): the earliest + exact transcript discovery source. Claude
   * Code's hook POSTs carry `transcript_path` on every event (incl. SessionStart).
   * ingest() lifts it BEFORE redaction and invokes this with (sessionId, rawPath)
   * so the transcript binder can tail the file. Optional + injectable to keep the
   * gateway decoupled (the production wiring forwards it across the child
   * transport to main's binder).
   */
  onTranscriptPath?: (sessionId: string, path: string) => void
  /** 2.1.3-beta.31: where a reply that carries a tab's canvas decisions
   *  comes from. Absent: every event is answered `{}`, as before. */
  replies?: HookReplySource
}

interface HandleArgs {
  remoteAddress: string | undefined
  url: string | undefined
  headers: Record<string, string | string[] | undefined>
  body: string
  /**
   * Optional pre-parsed body. The live HTTP path parses the request body once
   * and threads the result through here so ingest does NOT re-parse it (the
   * body used to be JSON.parsed up to 3x per request on the single-main-thread
   * hot path). `null` means "already attempted and the body was invalid JSON".
   * Undefined (the unit-test entrypoint) falls back to parsing `body`.
   */
  parsedBody?: Record<string, unknown> | null
}

interface HandleResult {
  status: number
  body: string
}

export class HooksGateway {
  private server: http.Server | null = null
  private _status: HooksGatewayStatus = { enabled: true, listening: false, port: null }
  private defaultPort: number
  private emit: HooksGatewayOptions['emit']

  private onTranscriptPath?: (sessionId: string, path: string) => void
  private replies: HookReplySource | null
  private _eventsTotal = 0
  private _dropsTotal = 0

  private secrets = new Map<string, string>()
  private buffers = new Map<string, RingBufferEntry[]>()
  private overflowLatched = new Set<string>()
  // One-time-per-session 413 logging so oversized payloads are visible in
  // app.log (the feed gap was previously silent) without flooding when a
  // session edits the same large file repeatedly. Per-session state: cleared on
  // unregister + stop like the other latches, so a reused sid re-logs.
  private oversizeLoggedSessions = new Set<string>()
  private subscribers = new Set<(e: HookEvent) => void>()
  // Count of request bodies currently being buffered (post-auth). Enforces
  // MAX_CONCURRENT_BUFFERING so concurrent uploads can't exhaust memory.
  private bufferingCount = 0

  constructor(opts: HooksGatewayOptions) {
    this.defaultPort = opts.defaultPort ?? DEFAULT_HOOKS_PORT
    this.emit = opts.emit
    this.onTranscriptPath = opts.onTranscriptPath
    this.replies = opts.replies ?? null
  }

  /** 2.1.3-beta.31: whether this gateway can carry a tab's canvas decisions
   *  in its reply (a reply source is set). */
  answersWithReplies(): boolean {
    return this.replies !== null
  }

  /** 2.1.3-beta.31: set (or clear) where a reply that carries a tab's canvas
   *  decisions comes from. */
  setReplySource(source: HookReplySource | null): void {
    this.replies = source
  }

  subscribe(cb: (e: HookEvent) => void): () => void {
    this.subscribers.add(cb)
    return () => { this.subscribers.delete(cb) }
  }

  // Test seam: runs the post-redaction dispatch path without HTTP.
  dispatchForTest(event: HookEvent): void { this.fanOut(event) }

  private fanOut(event: HookEvent): void {
    for (const cb of [...this.subscribers]) {
      try { cb(event) } catch { /* a bad subscriber must not break ingestion */ }
    }
  }

  status(): HooksGatewayStatus {
    return { ...this._status }
  }

  async start(portOverride?: number): Promise<HooksGatewayStatus> {
    if (this.server) return this.status()
    this._status = { ...this._status, enabled: true }
    const port = await this.bindWithRetry(portOverride ?? this.defaultPort)
    if (port === null) {
      this._status = {
        enabled: false,
        listening: false,
        port: null,
        error: `bind-failed after ${PORT_RETRY_COUNT} attempts`,
      }
      return this.status()
    }
    this._status = { enabled: true, listening: true, port }
    return this.status()
  }

  async stop(): Promise<void> {
    if (!this.server) {
      this._status = { ...this._status, enabled: false, listening: false, port: null }
      this.secrets.clear()
      this.buffers.clear()
      this.overflowLatched.clear()
      return
    }
    // Flip `enabled` SYNCHRONOUSLY before awaiting socket close so any
    // in-flight request that makes it through the loopback check inside
    // _handleRequestForTest short-circuits at the `!this._status.enabled`
    // guard and returns 503. Without this, a request landing during the
    // `server.close()` await window would still pass the enabled gate and
    // hit secret validation against the cleared secrets map.
    this._status = { enabled: false, listening: false, port: null }
    const s = this.server
    this.server = null
    await new Promise<void>((resolve) => s.close(() => resolve()))
    // Clear ALL per-session state so a subsequent start() (e.g. via the
    // port-change restart) doesn't carry stale buffers/latches from the
    // previous run.
    this.secrets.clear()
    this.buffers.clear()
    this.overflowLatched.clear()
    this.oversizeLoggedSessions.clear()
  }

  registerSession(sessionId: string): string {
    const secret = randomUUID()
    this.secrets.set(sessionId, secret)
    return secret
  }

  // Used by the proxy to replay an existing (known) secret into a fail-open
  // in-process gateway, vs registerSession which mints a fresh UUID.
  registerSessionWithSecret(sessionId: string, secret: string): void {
    this.secrets.set(sessionId, secret)
  }

  hasSecret(sessionId: string): boolean {
    return this.secrets.has(sessionId)
  }

  /** beta.34 S2.1.2 (planning #307 phase 3): whether each per-session store
   *  holds `sessionId`, for the teardown ledger only. Reads; never writes. */
  storesForTest(sessionId: string): Readonly<Record<string, boolean>> {
    return { secrets: this.secrets.has(sessionId), buffers: this.buffers.has(sessionId), overflowLatched: this.overflowLatched.has(sessionId), oversizeLoggedSessions: this.oversizeLoggedSessions.has(sessionId) }
  }

  // NB: inFlight reads the module-scoped `hooksInFlight` (process-global) -- by
  // design there is exactly one gateway per process (the prod singleton, or the
  // in-process fail-open instance; the child runs in its own process with its own
  // module scope). eventsTotal/dropsTotal are per-instance. If two gateways are
  // ever instantiated in ONE process, inFlight would be shared across them.
  metrics(): { inFlight: number; eventsTotal: number; dropsTotal: number } {
    return { inFlight: hooksInFlight, eventsTotal: this._eventsTotal, dropsTotal: this._dropsTotal }
  }

  unregisterSession(sessionId: string): void {
    this.secrets.delete(sessionId)
    this.buffers.delete(sessionId)
    this.overflowLatched.delete(sessionId)
    this.oversizeLoggedSessions.delete(sessionId)
    try {
      this.emit(IPC.HOOKS_SESSION_ENDED, sessionId)
    } catch {
      /* webContents destroyed — drop silently */
    }
  }

  getBuffer(sessionId: string): RingBufferEntry[] {
    return [...(this.buffers.get(sessionId) ?? [])]
  }

  /**
   * Take over per-session feed history another gateway kept: the proxy's fail-open
   * (services/hooks-gateway-proxy.ts failOpen) hands its mirror of the child's
   * rings to the in-process gateway it starts, so getBuffer still answers what
   * came before the fail-open. Each session's entries go in front of any it
   * holds already (they are the older ones), in the order given, and the ring
   * keeps the newest RING_BUFFER_CAP. The entries are kept as the very objects
   * given, not copies: the history read orders a session's events by the order
   * they reached main, keyed by the object itself (session-signals/hooks.ts
   * hookFeedBuffer). Nothing is emitted, fanned out or counted: these events
   * were taken already.
   */
  seedBuffers(rings: ReadonlyMap<string, readonly RingBufferEntry[]>): void {
    for (const [sessionId, entries] of rings) {
      if (entries.length === 0) continue
      const ring = [...entries, ...(this.buffers.get(sessionId) ?? [])]
      if (ring.length > RING_BUFFER_CAP) ring.splice(0, ring.length - RING_BUFFER_CAP)
      this.buffers.set(sessionId, ring)
    }
  }

  private async bindWithRetry(startPort: number): Promise<number | null> {
    for (let i = 0; i < PORT_RETRY_COUNT; i++) {
      const candidate =
        i === 0
          ? startPort
          : startPort + Math.floor(Math.random() * PORT_RETRY_OFFSET_MAX) + 1
      try {
        const port = await this.bindOnce(candidate)
        return port
      } catch {
        /* try next */
      }
    }
    return null
  }

  private bindOnce(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        this.handleHttp(req, res).catch((err) => {
          // Diagnostics: a thrown handler error is a genuine fault -- log it
          // (always written) before producing the same 500 response as before.
          // Behavior is unchanged; only the log line is new.
          logError('[hooks] handler error', err)
          try {
            res.statusCode = 500
            res.end('{}')
          } catch {
            /* socket may be dead */
          }
        })
      })
      srv.once('error', (err) => reject(err))
      srv.listen(port, '127.0.0.1', () => {
        const addr = srv.address()
        this.server = srv
        srv.removeAllListeners('error')
        srv.on('error', () => {
          /* swallowed — don't crash app on a socket hiccup */
        })
        resolve(typeof addr === 'object' && addr ? addr.port : port)
      })
    })
  }

  private async handleHttp(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    // Diagnostics (opt-in, verbose-gated): capture the request shape + timing
    // for every hook POST so a heavy parallel tool-use workload can be
    // diagnosed from app.log. Metadata only -- method, request path, body size,
    // in-flight count, response status, duration. NEVER the body itself.
    const startTime = Date.now()
    hooksInFlight++
    const reqMethod = req.method ?? '?'
    const reqPath = redactHookPath(req.url)
    const reqLen = headerValue(req.headers as Record<string, string | string[] | undefined>, 'content-length') ?? '?'
    logTrace(`[hooks] req method=${reqMethod} path=${reqPath} len=${reqLen} inflight=${hooksInFlight}`)
    // Every request is answered as soon as it is read and ingested: the
    // gateway holds none open (2.1.3-beta.14 deleted the dormant permission
    // hold, aicc_planning#358). Hook the response lifecycle event so the
    // in-flight decrement + response log fire EXACTLY ONCE on every exit path
    // (a client that goes away early included) without restructuring the
    // control flow below.
    let settled = false
    const onSettled = () => {
      if (settled) return
      settled = true
      hooksInFlight--
      const dur = Date.now() - startTime
      logTrace(`[hooks] resp path=${reqPath} status=${res.statusCode} dur=${dur}ms inflight=${hooksInFlight}`)
    }
    res.once('finish', onSettled)
    res.once('close', onSettled)
    // Send Connection: close on every response so Node's fetch client
    // doesn't put the socket back into its keep-alive pool. Pool reuse
    // surfaced as "socket connection was closed unexpectedly" errors
    // on subsequent hook POSTs when Node aged the connection out
    // between calls. Hook events are low-frequency enough that the
    // per-request handshake cost is negligible.
    res.setHeader('Connection', 'close')

    // Authenticate BEFORE buffering a single byte. The token rides in the
    // `x-ccc-hook-token` header (not the body), so loopback origin + enabled +
    // known sid + token can all be verified up front. A non-loopback or
    // unauthenticated caller is rejected here and never makes the gateway buffer
    // up to 4 MiB. (Ingest runs only for authed requests below, after the body
    // is read.)
    const authFail = this.preBufferAuth({
      remoteAddress: req.socket.remoteAddress,
      url: req.url,
      headers: req.headers as Record<string, string | string[] | undefined>,
    })
    if (authFail) {
      res.statusCode = authFail.status
      res.setHeader('content-type', 'application/json')
      res.end(authFail.body)
      return
    }

    // Concurrency cap: never let too many authed bodies buffer at once (memory
    // guard). Reject early with 503 + destroy the socket; the caller (Claude's
    // hook) falls back to its own flow and the event is simply absent from the
    // feed, far better than OOMing the worker.
    if (this.bufferingCount >= MAX_CONCURRENT_BUFFERING) {
      logWarn(`[hooks] 503 too many concurrent hook bodies (>=${MAX_CONCURRENT_BUFFERING}) -- request rejected before buffering`)
      res.statusCode = 503
      res.setHeader('content-type', 'application/json')
      res.end('{}', () => { req.destroy() })
      return
    }

    // Body-size cap: stream chunks into a running total, bail with 413
    // and destroy the socket as soon as the cap is exceeded. Avoids the
    // previous unbounded buffering path that a local process could abuse.
    const chunks: Buffer[] = []
    let total = 0
    // bufferingCount is held for exactly the duration of the read so the
    // concurrency cap reflects bodies in memory right now; the finally
    // guarantees the decrement on every exit (success, 413, parse error).
    this.bufferingCount++
    try {
      try {
        for await (const c of req) {
          const buf = c as Buffer
          total += buf.length
          if (total > MAX_REQUEST_BODY_BYTES) {
            res.statusCode = 413
            res.setHeader('content-type', 'application/json')
            // Surface the gap: a 413 means CCC's feed silently misses this event.
            // Log once per session so a recurring oversized payload (e.g. repeated
            // edits to one huge file) is visible without flooding app.log.
            const sid413 = parseSidFromUrl(req.url) ?? 'unknown'
            if (!this.oversizeLoggedSessions.has(sid413)) {
              this.oversizeLoggedSessions.add(sid413)
              logWarn(`[hooks] 413 payload too large sid=${sid413} bytes>${MAX_REQUEST_BODY_BYTES} -- event dropped from feed (further 413s for this session suppressed)`)
            }
            // Destroy the socket only after the 413 body has flushed, else
            // a fast client may see a reset instead of a clean 413.
            res.end('{}', () => { req.destroy() })
            return
          }
          chunks.push(buf)
        }
      } catch {
        res.statusCode = 400
        res.setHeader('content-type', 'application/json')
        res.end('{}')
        return
      }
    } finally {
      this.bufferingCount--
    }
    const body = Buffer.concat(chunks).toString('utf-8')

    // Parse the body ONCE here and hand the result to ingest. Every tool call in
    // every session funnels through this single main-thread server, so the body
    // is never JSON.parsed twice on the hot path. `null` => invalid JSON; ingest
    // returns 400 for it.
    let parsedBody: Record<string, unknown> | null = null
    try { parsedBody = JSON.parse(body) as Record<string, unknown> } catch { /* ingest path returns 400 */ }

    // 2.1.3-beta.31 (planning #536): the main agent's Stop or prompt of a tab
    // whose canvas decisions this gateway carries is answered with them. The
    // reply is built from the app's record here, after the request was
    // authenticated and before the event is passed on below.
    const sidForReply = parseSidFromUrl(req.url)
    const reply = sidForReply && parsedBody ? await this.replyFor(sidForReply, parsedBody) : null

    // Every event, PreToolUse and PermissionRequest included, is ingested and
    // answered at once with an empty `{}` (no decision): the CLI's own prompt
    // decides every permission, and the app answers none (ADR-030's parity
    // row "Permission answers from the app").
    const result = await this._handleRequestForTest({
      remoteAddress: req.socket.remoteAddress,
      url: req.url,
      headers: req.headers as Record<string, string | string[] | undefined>,
      body,
      parsedBody,
    })

    // Diagnostics: surface the session-match outcome. A 404 here is the
    // "unmatched / stale endpoint" misroute the user already hit -- log it as a
    // genuine warning (always written) so it's visible even outside verbose
    // mode. Path only -- never the body. Matched/other outcomes are verbose.
    const sid = parseSidFromUrl(req.url)
    if (result.status === 404) {
      logWarn(`[hooks] unmatched/stale endpoint -> 404 path=${reqPath} sid=${sid ?? 'none'}`)
    } else {
      logTrace(`[hooks] matched sid=${sid ?? 'none'} status=${result.status}`)
    }

    if (reply && sidForReply) {
      // Told once: handed when the response finished writing (the socket was
      // still open then); otherwise the decisions go back, with an offer
      // counted. A request the gateway did not take (not 200) carries none.
      let told = false
      const tell = (delivered: boolean): void => {
        if (told) return
        told = true
        try { this.replies?.written(sidForReply, reply.keys, delivered) } catch { /* the record's own */ }
      }
      if (result.status !== 200 || req.socket.destroyed) {
        tell(false)
      } else {
        res.once('finish', () => tell(true))
        res.once('close', () => tell(res.writableFinished))
        res.statusCode = 200
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(reply.body))
        return
      }
    }

    res.statusCode = result.status
    res.setHeader('content-type', 'application/json')
    res.end(result.body)
  }

  /** 2.1.3-beta.31: the reply for one authenticated hook request, when it is
   *  the main agent's Stop or prompt and the record has decisions to carry;
   *  null otherwise, or when the record does not answer within
   *  INBOX_REPLY_WAIT_MS (the event is then answered `{}`). */
  private async replyFor(sid: string, parsed: Record<string, unknown>): Promise<HookReply | null> {
    const source = this.replies
    if (!source) return null
    const event = typeof parsed.hook_event_name === 'string' ? parsed.hook_event_name : typeof parsed.event === 'string' ? parsed.event : undefined
    if (event !== 'Stop' && event !== 'UserPromptSubmit') return null
    const agentId = typeof parsed.agent_id === 'string' && parsed.agent_id !== '' ? parsed.agent_id : undefined
    if (agentId !== undefined) return null
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const answer = source.reply(sid, event, agentId)
      const late = Symbol('late')
      const got = await Promise.race([
        Promise.resolve(answer),
        new Promise<typeof late>((resolve) => { timer = setTimeout(() => resolve(late), INBOX_REPLY_WAIT_MS) }),
      ])
      if (got === late) {
        // The reply came too late for this event: whatever it carries goes
        // back once it comes, with an offer counted.
        void Promise.resolve(answer).then((r) => { if (r) { try { source.written(sid, r.keys, false) } catch { /* the record's own */ } } }, () => undefined)
        logWarn(`[hooks] the reply for ${event} of ${sid} was not ready in ${INBOX_REPLY_WAIT_MS} ms; answered with no decision`)
        return null
      }
      const r = got as HookReply | null
      return r && Array.isArray(r.keys) && r.keys.length > 0 && r.body && typeof r.body === 'object' ? r : null
    } catch (err) {
      logWarn(`[hooks] the reply for ${event} of ${sid} could not be built: ${(err as Error)?.message ?? err}`)
      return null
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  /**
   * Public for unit tests only. Named with _test suffix so it doesn't
   * look like intended public API.
   */
  /**
   * Body-INDEPENDENT auth/routing gate: loopback origin, gateway enabled, a
   * known session id, and a matching `x-ccc-hook-token` header. None of this
   * needs the request body, so the live HTTP path runs it BEFORE buffering the
   * body — an unauthenticated/non-loopback caller can never make the gateway
   * buffer up to 4 MiB. Returns null when the request passes (proceed), else the
   * exact HandleResult to send back.
   */
  private preBufferAuth(args: { remoteAddress: string | undefined; url: string | undefined; headers: Record<string, string | string[] | undefined> }): HandleResult | null {
    if (!isLoopback(args.remoteAddress)) return { status: 403, body: '{}' }
    if (!this._status.enabled) return { status: 503, body: '{}' }
    const sid = parseSidFromUrl(args.url)
    if (!sid) return { status: 404, body: '{}' }
    const expected = this.secrets.get(sid)
    if (!expected) return { status: 404, body: '{}' }
    const token = headerValue(args.headers, 'x-ccc-hook-token')
    if (typeof token !== 'string' || !tokensMatch(token, expected)) return { status: 404, body: '{}' }
    return null
  }

  async _handleRequestForTest(args: HandleArgs): Promise<HandleResult> {
    const authFail = this.preBufferAuth(args)
    if (authFail) return authFail

    const sid = parseSidFromUrl(args.url)!   // preBufferAuth proved it's present

    // Reuse the body parsed once by the live HTTP path; only parse here when the
    // caller is the unit-test entrypoint (parsedBody undefined).
    let parsed: Record<string, unknown> | null | undefined = args.parsedBody
    if (parsed === undefined) {
      try {
        parsed = JSON.parse(args.body) as Record<string, unknown>
      } catch {
        return { status: 400, body: '{}' }
      }
    }
    if (parsed === null) return { status: 400, body: '{}' }

    this.ingest(sid, parsed)
    return { status: 200, body: '{}' }
  }

  private ingest(sid: string, parsed: Record<string, unknown>): void {
    // Diagnostic (verbose only): log the raw shape of every incoming hook POST
    // BEFORE the strict `event` check below drops anything. This reveals exactly
    // what Claude Code sends (e.g. `event` vs `hook_event_name`), which the unit
    // tests cannot, and is the fastest way to confirm the gateway parses CC's
    // real hook POSTs.
    logTrace(`[hooks] ingest sid=${sid} keys=[${Object.keys(parsed).join(',')}] event=${String(parsed.event)} hook_event_name=${String((parsed as Record<string, unknown>).hook_event_name)} tool_name=${String(parsed.tool_name)}`)
    // Logs v2 (Task 8): lift the transcript path BEFORE redaction. Claude Code
    // sends `transcript_path` on every hook POST (incl. SessionStart) — the
    // earliest + exact discovery source. Done here (not in the redactor walk) so
    // the redactor stays a pure value-pattern scrubber and the raw path reaches
    // the binder un-mutated. A bad subscriber must never break ingestion.
    //
    // Shape-filtered, not just `typeof`-checked (#180). This is the second source
    // path into the binder that GHSA-hw7c-g5pw-w725 fixed, and the one that never
    // got the sentinel's treatment. Containment stays at the choke point --
    // duplicating it here is how two copies drift.
    const tp = sanitiseTranscriptPath(parsed.transcript_path)
    if (tp) {
      try { this.onTranscriptPath?.(sid, tp) } catch { /* discovery sink must not break the hook path */ }
    } else if (parsed.transcript_path !== undefined) {
      // Say so: a silently dropped path looks identical to "Claude did not send
      // one", and the two have very different diagnoses. Length only -- the value
      // is remote-influenced and this runs BEFORE redaction.
      logWarn(`[hooks] dropped an unusable transcript_path sid=${sid} type=${typeof parsed.transcript_path} length=${typeof parsed.transcript_path === 'string' ? parsed.transcript_path.length : 'n/a'}`)
    }
    // Reject payloads with a missing/non-string event field rather than
    // forging an 'Unknown' sentinel: the shared HookEventKind union
    // doesn't include it, so forging would propagate a type-contract
    // violation into the renderer (where KIND_LABEL / KIND_COLOR keyed
    // lookups would miss). The redactor test's malformed-payload case
    // is the only in-tree caller that hits this; returning early means
    // it gets dropped silently, matching the spec's "strict contract"
    // posture.
    // Accept Claude Code's real `hook_event_name` as well as the spec'd `event`.
    // Without this the gateway silently drops EVERY live hook (CC sends
    // `hook_event_name`), which is why the events feed + tray appeared dead.
    const eventName = typeof parsed.hook_event_name === 'string'
      ? (parsed.hook_event_name as string)
      : typeof parsed.event === 'string' ? (parsed.event as string) : undefined
    if (eventName === undefined) return
    const entry = feedEntryOf(sid, eventName, parsed)
    this._eventsTotal++

    const buf = this.buffers.get(sid) ?? []
    buf.push(entry)
    if (buf.length > RING_BUFFER_CAP) {
      buf.splice(0, buf.length - RING_BUFFER_CAP)
      this._dropsTotal++
      if (!this.overflowLatched.has(sid)) {
        this.overflowLatched.add(sid)
        try {
          this.emit(IPC.HOOKS_DROPPED, { sessionId: sid })
        } catch {
          /* destroyed window */
        }
      }
    }
    this.buffers.set(sid, buf)

    this.fanOut(entry as HookEvent) // forward to channel subscribers (synchronous -- subscribers must not block the ingest path)

    try {
      this.emit(IPC.HOOKS_EVENT, entry as HookEvent)
    } catch {
      /* webContents destroyed — spec §Error handling says drop silently */
    }
  }
}

function isLoopback(a: string | undefined): boolean {
  return (
    a === '127.0.0.1' ||
    a === '::1' ||
    a === '::ffff:127.0.0.1'
  )
}

/** Diagnostics helper: derive a log-safe request path from the raw URL.
 *  Strips any query string (the HARD RULE forbids logging URLs with query)
 *  and caps length so a malformed/oversized URL can't bloat a log line.
 *  Returns just the path portion (e.g. `/hook/<sid>`); never the query. */
function redactHookPath(url: string | undefined): string {
  if (!url) return '?'
  const q = url.indexOf('?')
  const pathOnly = q === -1 ? url : url.slice(0, q)
  return pathOnly.length > 128 ? pathOnly.slice(0, 128) : pathOnly
}

function parseSidFromUrl(url: string | undefined): string | null {
  if (!url) return null
  // URL arrives as /hook/<sid> — possibly with trailing query from a
  // stale settings file written by a prior build.
  const m = /^\/hook\/([A-Za-z0-9_\-]+)(?:[/?].*)?$/.exec(url)
  return m ? m[1] : null
}

function headerValue(
  h: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const raw = h[name.toLowerCase()]
  if (Array.isArray(raw)) return raw[0]
  return raw
}

function buildSummary(
  event: string,
  toolName: string | undefined,
  payload: Record<string, unknown>,
): string {
  if (toolName) {
    const file =
      typeof payload.file_path === 'string'
        ? payload.file_path
        : typeof payload.filePath === 'string'
          ? payload.filePath
          : undefined
    return file ? `${toolName} ${file}` : toolName
  }
  return event
}

/**
 * The feed entry of one hook event: the event name and the tool name bounded,
 * the payload envelope chosen, the redaction (with its failure fallback), the
 * summary and the payload bounded. The gateway's ingest builds every entry
 * here, and so do the hook events a Claude Code session sends through the
 * session helper (2.1.3-beta.8, plan section A4; src/main/session-signals/
 * hooks.ts helperHookEvent): one builder, so the two transports cannot drift.
 * `eventName` is the event's own name (`hook_event_name`, or `event`).
 *
 * The agent that fired it is lifted before redaction, as the tool name is:
 * Claude Code's top-level `agent_id`, set on every event a subagent or a
 * workflow agent fires and never on the main agent's. The canvas marker
 * queue reads it to tell the main agent's turn from its agents' tool calls
 * (aicc_planning#409).
 */
export function feedEntryOf(sessionId: string, eventName: string, parsed: Record<string, unknown>): RingBufferEntry {
  const event = boundScalar(eventName) as HookEventKind
  const toolName = boundScalar(
    typeof parsed.tool_name === 'string'
      ? (parsed.tool_name as string)
      : typeof parsed.toolName === 'string'
        ? (parsed.toolName as string)
        : undefined,
  )
  const agentId = boundScalar(
    typeof parsed.agent_id === 'string' && parsed.agent_id !== '' ? (parsed.agent_id as string) : undefined,
  )
  const rawPayload =
    parsed.payload && typeof parsed.payload === 'object'
      ? (parsed.payload as Record<string, unknown>)
      : (parsed as Record<string, unknown>)

  let redacted: Record<string, unknown>
  try {
    redacted = redactHookPayload(rawPayload)
  } catch {
    redacted = { error: 'redaction-failed' }
  }

  return {
    sessionId,
    event,
    toolName,
    ...(agentId !== undefined ? { agentId } : {}),
    // Summary is built from the FULL redacted payload (so it stays accurate),
    // THEN the stored/emitted payload is bounded to ~8 KiB so feed history can't
    // grow unbounded (RING_BUFFER_CAP entries * ~8 KiB = hard memory ceiling).
    //
    // The summary itself is bounded too (#180). It is derived from the UNbounded
    // payload -- `${toolName} ${file_path}` -- so it sat OUTSIDE that ceiling: a
    // 1 MiB body produced a 1 MiB summary and a 2 MB ring entry, times
    // RING_BUFFER_CAP. Every entry is also structured-cloned across the
    // utilityProcess transport, so this was main-process serialisation cost per
    // event, not only memory.
    summary: boundSummary(buildSummary(event, toolName, redacted)),
    payload: boundPayloadForFeed(redacted),
    ts: Date.now(),
  }
}
