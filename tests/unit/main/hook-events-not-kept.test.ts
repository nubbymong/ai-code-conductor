// OPT40 PR 4 (2.1.3-beta.40): nobody keeps hook events.
//
// Before: each session's last 1,000 hook events (a payload bound of ~8 KB each)
// were kept three times: by the gateway (the hooks process, or main's own for
// the fall-back), by the proxy's mirror of the child in main, and by the signals
// module's ring for a session its holder passes events for. At most 8 MB a
// session, 200 MB at 25 sessions, for one reader whose only question is "has this
// session sent any event?" (the canvas page's turn-events notice). Every event also went whole to
// the window, where the only reader wants three fields.
//
// After: nothing keeps an event. One set in the signals module answers the one
// question (hooksHeard); the window gets { sessionId, event, agentId, ts }; the
// parts of main that act on an event still get it whole, redacted and bounded.
//
// Memory is read as the plan read it: the heap after a forced collection, before
// and after 25 sessions x 2,000 events of ~8 KB (the ring's cap is 1,000, so the
// old code is full and trimming), through each of the three places that kept them.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import nodePath from 'node:path'
import v8 from 'node:v8'
import vm from 'node:vm'
import { BrowserWindow, ipcMain } from 'electron'
import type { HookEvent } from '../../../src/shared/hook-types'
import { IPC } from '../../../src/shared/ipc-channels'
import { logTrace, logWarn, logInfo } from '../../../src/main/debug-logger'
import { appKnowledgeMarkdown } from '../../../src/shared/app-knowledge'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
// The hooks master switch's handler reads the live sessions; none here.
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => [] }))

const { HooksGateway, feedEntryOf } = await import('../../../src/main/hooks/hooks-gateway')
const { HooksGatewayProxy } = await import('../../../src/main/services/hooks-gateway-proxy')
const { setGateway } = await import('../../../src/main/hooks/index')
const signals = await import('../../../src/main/session-signals/hooks')
const { startSessionSignals, onHookEvent, helperHookEvent, beginHelperHooks, endHelperHooks } = await import('../../../src/main/session-signals')
const { registerHooksHandlers } = await import('../../../src/main/ipc/hooks-handlers')

const SK = `sk-ant-api03-${'A'.repeat(48)}`
const SESSIONS = 25
const EVENTS_EACH = 2000
const MB = 1024 * 1024

/** A real collection without needing the suite launched with --expose-gc (the
 *  precedent is tests/unit/shared/canvas-snapshot-sanitize.test.ts). */
function forceGc(): () => void {
  if (typeof globalThis.gc === 'function') return globalThis.gc as () => void
  v8.setFlagsFromString('--expose-gc')
  try {
    return vm.runInNewContext('gc') as () => void
  } finally {
    v8.setFlagsFromString('--no-expose-gc')
  }
}

/** The one question of the kept events. The function is the module's own: until
 *  it exists the question has no answer, and a test that asks it fails for that. */
function heard(sessionId: string): boolean {
  const ask = (signals as unknown as { hooksHeard?: (id: string) => boolean }).hooksHeard
  if (typeof ask !== 'function') throw new Error('session-signals/hooks.ts has no hooksHeard: the one question the kept events answered has no answer yet')
  return ask(sessionId)
}

/** A hook body whose bounded payload is ~8 KB: the size a PostToolUse of a real
 *  edit reaches, each string new so nothing is shared between events. */
function bigBody(sid: string, i: number): Record<string, unknown> {
  const pad = (c: string) => `${sid}:${i}:${c}`.padEnd(1900, c)
  return {
    session_id: 'cc-session', hook_event_name: 'PostToolUse', tool_name: 'Edit',
    tool_input: { file_path: `C:\\work\\app\\src\\file${i % 40}.ts`, old_string: pad('a'), new_string: pad('b') },
    tool_response: { output: pad('c'), more: pad('d') },
  }
}

const idOf = (n: number) => `abcdef0123456789abcdef${String(n).padStart(2, '0')}`
const SID = idOf(1)
const OTHER = idOf(2)

/** What reaches the window, counted and measured, never kept (a kept event would
 *  be the thing under test). */
function windowSink() {
  const seen = { events: 0, maxBytes: 0, keys: new Set<string>(), others: [] as string[] }
  const emit = (channel: string, payload: unknown): void => {
    if (channel !== IPC.HOOKS_EVENT) { seen.others.push(channel); return }
    seen.events++
    seen.maxBytes = Math.max(seen.maxBytes, Buffer.byteLength(JSON.stringify(payload)))
    for (const k of Object.keys(payload as object)) seen.keys.add(k)
  }
  return { seen, emit }
}

let sink: ReturnType<typeof windowSink>
let gw: InstanceType<typeof HooksGateway>
let secret: string
let statusSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  signals._resetHookSignalsForTest()
  vi.mocked(ipcMain.handle).mockClear()
  Object.assign(BrowserWindow, { getAllWindows: () => [] })
  sink = windowSink()
  gw = new HooksGateway({ defaultPort: 0, emit: sink.emit, onTranscriptPath: (sid, p) => signals.transcriptPath(sid, p, 'gateway') })
  secret = gw.registerSession(SID)
  // On and listening, as the gateway is whenever a session's hooks were switched
  // to the helper (no port is bound here).
  statusSpy = vi.spyOn(gw, 'status').mockReturnValue({ enabled: true, listening: true, port: 19334 })
  setGateway(gw)
  startSessionSignals({ onTranscriptPath: () => {}, emit: sink.emit })
})
afterEach(() => { vi.restoreAllMocks() })

const quietTransport = () => ({ post: () => {}, onMessage: () => {}, kill: () => {} })

/** One hook POST through the gateway's own ingest. */
async function viaGateway(sid: string, token: string, payload: Record<string, unknown>) {
  return gw._handleRequestForTest({ remoteAddress: '127.0.0.1', url: `/hook/${sid}`, headers: { 'x-ccc-hook-token': token }, body: '', parsedBody: payload })
}

describe('the fixture is the size the plan reasons about', () => {
  it('a body bounds to an 8 KB payload, not the oversize stub', () => {
    const entry = feedEntryOf(SID, 'PostToolUse', bigBody(SID, 1))
    const bytes = Buffer.byteLength(JSON.stringify(entry.payload))
    expect(bytes).toBeGreaterThan(7000)
    expect(bytes).toBeLessThanOrEqual(8192)
  })
})

describe('memory: 25 sessions x 2,000 events of ~8 KB leave main holding under 2 MB more', () => {
  /** The suite's logger is a mock that records the arguments of every call (the
   *  gateway traces each event), and so does the status spy (the helper path reads
   *  it at each event) with each result it gave: that is the test's memory, not main's. */
  const forgetLogCalls = () => { vi.mocked(logTrace).mockClear(); vi.mocked(logWarn).mockClear(); vi.mocked(logInfo).mockClear(); statusSpy.mockClear() }
  /** `drive(n)` takes n events for each session. A short run goes first, so what
   *  a first event costs once (compiled code, a regular expression's tables) is
   *  not read as what each event keeps. */
  const measure = async (drive: (eventsEach: number) => Promise<void> | void): Promise<number> => {
    const gc = forceGc()
    await drive(100)
    forgetLogCalls()
    gc()
    const before = process.memoryUsage().heapUsed
    await drive(EVENTS_EACH)
    forgetLogCalls()
    gc()
    gc()
    return (process.memoryUsage().heapUsed - before) / MB
  }

  it("through the gateway's own ingest (the code the hooks process runs, and main's own after a fall-back)", async () => {
    const tokens = Array.from({ length: SESSIONS }, (_, n) => ({ sid: idOf(n + 10), token: gw.registerSession(idOf(n + 10)) }))
    const grown = await measure(async (each) => {
      for (let i = 0; i < each; i++) {
        for (const { sid, token } of tokens) {
          const r = await viaGateway(sid, token, bigBody(sid, i))
          if (r.status !== 200) throw new Error(`the gateway refused an event: ${r.status}`)
        }
        if (i % 200 === 0) forgetLogCalls()
      }
    })
    expect(sink.seen.events).toBe(SESSIONS * (EVENTS_EACH + 100))
    expect(grown, `main holds ${grown.toFixed(1)} MB more after ${SESSIONS * EVENTS_EACH} events`).toBeLessThan(2)
    for (const { sid } of tokens) expect(heard(sid)).toBe(true)
  }, 120_000)

  it("through the proxy's mirror of the hooks process (the second place, in main)", async () => {
    const proxy = new HooksGatewayProxy({ transport: quietTransport(), defaultPort: 19334, emit: sink.emit })
    setGateway(proxy)
    const ids = Array.from({ length: SESSIONS }, (_, n) => { const sid = idOf(n + 10); proxy.registerSession(sid); return sid })
    const grown = await measure((each) => {
      for (let i = 0; i < each; i++) {
        for (const sid of ids) proxy.handleChildMessage({ type: 'event', entry: feedEntryOf(sid, 'PostToolUse', bigBody(sid, i)) })
      }
    })
    expect(sink.seen.events).toBe(SESSIONS * (EVENTS_EACH + 100))
    expect(grown, `main holds ${grown.toFixed(1)} MB more after ${SESSIONS * EVENTS_EACH} events`).toBeLessThan(2)
    for (const sid of ids) expect(heard(sid)).toBe(true)
  }, 120_000)

  it("through the session helper's path (the third place)", async () => {
    const ids = Array.from({ length: SESSIONS }, (_, n) => idOf(n + 10))
    for (const sid of ids) beginHelperHooks(sid)
    const grown = await measure((each) => {
      for (let i = 0; i < each; i++) {
        for (const sid of ids) helperHookEvent(sid, { kind: 'PostToolUse', payload: bigBody(sid, i) })
        if (i % 200 === 0) forgetLogCalls()
      }
    })
    expect(sink.seen.events).toBe(SESSIONS * (EVENTS_EACH + 100))
    expect(grown, `main holds ${grown.toFixed(1)} MB more after ${SESSIONS * EVENTS_EACH} events`).toBeLessThan(2)
    for (const sid of ids) expect(heard(sid)).toBe(true)
  }, 120_000)
})

describe('the window gets { sessionId, event, agentId, ts } and nothing else', () => {
  const ALLOWED = new Set(['sessionId', 'event', 'agentId', 'ts'])

  it('on every path: no payload, no summary, no tool name, under 300 bytes, whatever the size of the event', async () => {
    // The gateway's ingest, a main agent's event and a subagent's.
    await viaGateway(SID, secret, bigBody(SID, 1))
    await viaGateway(SID, secret, { ...bigBody(SID, 2), agent_id: 'agent-7' })
    // The proxy's, as the hooks process forwards it.
    const proxy = new HooksGatewayProxy({ transport: quietTransport(), defaultPort: 19334, emit: sink.emit })
    proxy.handleChildMessage({ type: 'event', entry: feedEntryOf(SID, 'PostToolUse', bigBody(SID, 3)) })
    // The helper's.
    helperHookEvent(SID, { kind: 'PostToolUse', payload: bigBody(SID, 4) })
    helperHookEvent(SID, { kind: 'PostToolUse', payload: { ...bigBody(SID, 5), agent_id: 'agent-8' } })
    expect(sink.seen.events).toBe(5)
    expect([...sink.seen.keys].filter((k) => !ALLOWED.has(k)), 'the keys the window must not get').toEqual([])
    expect(sink.seen.maxBytes).toBeLessThan(300)
  })

  it('carries the three fields its readers use, and the clock', async () => {
    const got: Array<Record<string, unknown>> = []
    const base = sink.emit
    startSessionSignals({ onTranscriptPath: () => {}, emit: (c, p) => { base(c, p); if (c === IPC.HOOKS_EVENT) got.push(p as Record<string, unknown>) } })
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    helperHookEvent(SID, { kind: 'UserPromptSubmit', payload: { hook_event_name: 'UserPromptSubmit', prompt: 'go' } })
    helperHookEvent(SID, { kind: 'PreToolUse', payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_id: 'agent-9' } })
    expect(got).toEqual([
      { sessionId: SID, event: 'UserPromptSubmit', ts: 1_700_000_000_000 },
      { sessionId: SID, event: 'PreToolUse', agentId: 'agent-9', ts: 1_700_000_000_000 },
    ])
  })
})

describe('has this session sent any event: the one question (hooksHeard)', () => {
  const nowTaken = (g: { status: () => unknown }) => vi.spyOn(g as InstanceType<typeof HooksGateway>, 'status').mockReturnValue({ enabled: true, listening: true, port: 19334 })

  it('false before the first event, true after one through the gateway, false when its run ends, and a late event of that run sets nothing', async () => {
    expect(heard(SID)).toBe(false)
    expect((await viaGateway(SID, secret, bigBody(SID, 1))).status).toBe(200)
    expect(heard(SID)).toBe(true)
    expect(heard(OTHER), 'another session is not heard').toBe(false)
    gw.unregisterSession(SID)
    expect(heard(SID), "the run's end").toBe(false)
    // The run is over: its token is gone, the gateway refuses the event, nothing is set.
    expect((await viaGateway(SID, secret, bigBody(SID, 2))).status).toBe(404)
    expect(heard(SID)).toBe(false)
    // The next run of the same tab starts clean.
    const next = gw.registerSession(SID)
    expect(heard(SID)).toBe(false)
    await viaGateway(SID, next, bigBody(SID, 3))
    expect(heard(SID)).toBe(true)
  })

  it('through the proxy to the hooks process: true after an event, false when the run ends, and the event of a run that is over sets nothing', () => {
    const proxy = new HooksGatewayProxy({ transport: quietTransport(), defaultPort: 19334, emit: sink.emit })
    nowTaken(proxy)
    setGateway(proxy)
    proxy.registerSession(SID)
    const fromChild = (n: number) => proxy.handleChildMessage({ type: 'event', entry: feedEntryOf(SID, 'PreToolUse', bigBody(SID, n)) })
    expect(heard(SID)).toBe(false)
    fromChild(1)
    expect(heard(SID)).toBe(true)
    proxy.unregisterSession(SID)
    expect(heard(SID), "the run's end").toBe(false)
    // An event of that run still in flight in the child's message queue.
    fromChild(2)
    expect(heard(SID), 'a late event of a run that is over').toBe(false)
  })

  it("stays true when the hooks process falls back into main, and the fall-back's own run end clears it", async () => {
    vi.spyOn(HooksGateway.prototype, 'start').mockResolvedValue({ enabled: true, listening: true, port: 19334 })
    vi.spyOn(HooksGateway.prototype, 'status').mockReturnValue({ enabled: true, listening: true, port: 19334 })
    const proxy = new HooksGatewayProxy({ transport: quietTransport(), defaultPort: 19334, emit: sink.emit })
    setGateway(proxy)
    const token = proxy.registerSession(SID)
    proxy.handleChildMessage({ type: 'event', entry: feedEntryOf(SID, 'PreToolUse', bigBody(SID, 1)) })
    expect(heard(SID)).toBe(true)
    proxy.failOpen()
    expect(proxy.isInProcessFallback()).toBe(true)
    expect(heard(SID), 'after the fall-back').toBe(true)
    // A session the fall-back's gateway takes events of itself.
    const inProcess = (proxy as unknown as { inProcess: InstanceType<typeof HooksGateway> }).inProcess
    const other = inProcess.registerSession(OTHER)
    await inProcess._handleRequestForTest({ remoteAddress: '127.0.0.1', url: `/hook/${OTHER}`, headers: { 'x-ccc-hook-token': other }, body: '', parsedBody: bigBody(OTHER, 1) })
    expect(heard(OTHER)).toBe(true)
    void token
    proxy.unregisterSession(SID)
    expect(heard(SID), "the run's end after the fall-back").toBe(false)
    expect(heard(OTHER)).toBe(true)
  })

  it('through the session helper: true after an event, false when its run ends; none is taken while the gateway is off', () => {
    expect(heard(SID)).toBe(false)
    beginHelperHooks(SID)
    expect(heard(SID), 'begun, nothing sent yet').toBe(false)
    helperHookEvent(SID, { kind: 'Notification', payload: { hook_event_name: 'Notification' } })
    expect(heard(SID)).toBe(true)
    endHelperHooks(SID)
    expect(heard(SID)).toBe(false)
    beginHelperHooks(SID)
    // Off (a boot with the switch saved off, or a child not bound yet): the event is not taken, so it sets nothing.
    vi.spyOn(gw, 'status').mockReturnValue({ enabled: false, listening: false, port: null })
    helperHookEvent(SID, { kind: 'Notification', payload: { hook_event_name: 'Notification' } })
    expect(heard(SID)).toBe(false)
  })

  it('through the session helper: an event after the run ended, or of an id that never began, is handed on and marks nothing', () => {
    const got: string[] = []
    const off = onHookEvent((e) => { got.push(e.sessionId) })
    const send = (id: string) => helperHookEvent(id, { kind: 'PreToolUse', payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash' } })
    send(OTHER)
    expect(heard(OTHER), 'never begun').toBe(false)
    beginHelperHooks(SID)
    send(SID)
    endHelperHooks(SID)
    send(SID)
    expect(heard(SID), 'after its end').toBe(false)
    expect(got).toEqual([OTHER, SID, SID])
    // Its next run, under the same id.
    beginHelperHooks(SID)
    expect(heard(SID)).toBe(false)
    send(SID)
    expect(heard(SID)).toBe(true)
    off()
    endHelperHooks(SID)
  })

  it("a tab the gateway holds no token for (a tab on another machine) is ended by its holder's end, not by the gateway's sweep", () => {
    beginHelperHooks(OTHER)
    helperHookEvent(OTHER, { kind: 'Notification', payload: { hook_event_name: 'Notification' } }, { remote: true })
    expect(heard(OTHER)).toBe(true)
    gw.unregisterSession(OTHER) // the sweep of any ending calls it for every tab id
    expect(heard(OTHER), 'the sweep').toBe(true)
    endHelperHooks(OTHER)
    expect(heard(OTHER), "the holder's end").toBe(false)
  })

  const handlersOf = (gateway: Parameters<typeof registerHooksHandlers>[0]) => {
    registerHooksHandlers(gateway)
    const calls = vi.mocked(ipcMain.handle).mock.calls
    const find = (channel: string) => calls.find((c) => c[0] === channel)?.[1] as ((e: unknown, req: unknown) => Promise<unknown>) | undefined
    return { toggle: find(IPC.HOOKS_TOGGLE)!, ask: find((IPC as Record<string, string>).HOOKS_HEARD) }
  }

  it('the switch going off forgets every session heard, through either transport and either gateway', async () => {
    const { toggle } = handlersOf(gw)
    await viaGateway(SID, secret, bigBody(SID, 1))
    beginHelperHooks(OTHER)
    helperHookEvent(OTHER, { kind: 'Stop', payload: { hook_event_name: 'Stop' } })
    expect(heard(SID) && heard(OTHER)).toBe(true)
    await toggle(null, { enabled: false })
    expect(heard(SID)).toBe(false)
    expect(heard(OTHER)).toBe(false)

    // The proxy with its hooks process out of process.
    vi.mocked(ipcMain.handle).mockClear()
    const proxy = new HooksGatewayProxy({ transport: quietTransport(), defaultPort: 19334, emit: sink.emit })
    nowTaken(proxy)
    setGateway(proxy)
    proxy.registerSession(SID)
    const again = handlersOf(proxy)
    proxy.handleChildMessage({ type: 'event', entry: feedEntryOf(SID, 'PreToolUse', bigBody(SID, 2)) })
    expect(heard(SID)).toBe(true)
    await again.toggle(null, { enabled: false })
    expect(heard(SID)).toBe(false)
  })

  it('the renderer asks through one small channel: a boolean for a session id, false for anything else', async () => {
    const { ask } = handlersOf(gw)
    expect(typeof ask, 'a hooks:heard handler is registered').toBe('function')
    expect(await ask!(null, { sessionId: SID })).toBe(false)
    await viaGateway(SID, secret, bigBody(SID, 1))
    expect(await ask!(null, { sessionId: SID })).toBe(true)
    expect(await ask!(null, { sessionId: OTHER })).toBe(false)
    for (const bad of [undefined, null, {}, { sessionId: 7 }, { sessionId: '' }, { sessionId: 'x'.repeat(1000) }, 'abc']) expect(await ask!(null, bad)).toBe(false)
  })
})

describe('what the parts of main that act on an event still get: it whole, redacted first, on both paths', () => {
  /** The payload field each reader of main uses (attention-source: notification_type;
   *  effort-tracker: effort.level, transcript_path; channel-rules: notification_type;
   *  the Watchdog: the StopFailure's error; the second provider's start: source + transcript_path),
   *  with a secret beside it that must never arrive. */
  const CASES: Array<{ reader: string; body: Record<string, unknown>; field: (p: Record<string, unknown>) => unknown; want: unknown }> = [
    { reader: 'the attention source and the rules engine (notification_type)', body: { hook_event_name: 'Notification', notification_type: 'permission_prompt' }, field: (p) => p.notification_type, want: 'permission_prompt' },
    { reader: 'the effort tracker (effort.level)', body: { hook_event_name: 'UserPromptSubmit', effort: { level: 'high' } }, field: (p) => (p.effort as { level?: string })?.level, want: 'high' },
    { reader: "the effort tracker's session start (transcript_path)", body: { hook_event_name: 'SessionStart', transcript_path: 'C:\\Users\\someone\\.claude\\projects\\x\\abc.jsonl' }, field: (p) => p.transcript_path, want: 'C:\\Users\\someone\\.claude\\projects\\x\\abc.jsonl' },
    { reader: "the Watchdog's StopFailure (error)", body: { hook_event_name: 'StopFailure', error: 'overloaded_error' }, field: (p) => p.error, want: 'overloaded_error' },
    { reader: "the second provider's start (source and transcript_path)", body: { hook_event_name: 'SessionStart', source: 'startup', transcript_path: 'C:\\other\\rollout-1.jsonl' }, field: (p) => [p.source, p.transcript_path], want: ['startup', 'C:\\other\\rollout-1.jsonl'] },
  ]

  for (const path of ['the gateway', 'the session helper'] as const) {
    for (const c of CASES) {
      it(`${path}: ${c.reader}`, async () => {
        const seenByMain: HookEvent[] = []
        onHookEvent((e) => { seenByMain.push(e) })
        const body = { session_id: 'cc', cwd: 'C:\\work', ...c.body, secret_note: `use ${SK} for the push` }
        if (path === 'the gateway') expect((await viaGateway(SID, secret, body)).status).toBe(200)
        else helperHookEvent(SID, { kind: String(c.body.hook_event_name), payload: structuredClone(body) })
        expect(seenByMain).toHaveLength(1)
        const e = seenByMain[0]
        expect(e.event).toBe(c.body.hook_event_name)
        expect(c.field(e.payload)).toEqual(c.want)
        // The redaction is first in line: the consumers never see the secret.
        expect(JSON.stringify(e), 'a secret reached a consumer').not.toContain(SK)
      })
    }
  }

  it('a payload over the bound reaches the consumers bounded to ~8 KB, as it crosses from the hooks process', async () => {
    const seenByMain: HookEvent[] = []
    onHookEvent((e) => { seenByMain.push(e) })
    await viaGateway(SID, secret, { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_response: { output: 'z'.repeat(500_000) } })
    helperHookEvent(SID, { kind: 'PostToolUse', payload: { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_response: { output: 'z'.repeat(500_000) } } })
    expect(seenByMain).toHaveLength(2)
    for (const e of seenByMain) expect(Buffer.byteLength(JSON.stringify(e.payload))).toBeLessThanOrEqual(8192)
  })
})

describe('what the change leaves in the types, the options and the Feature Guide', () => {
  const read = (rel: string): string => fs.readFileSync(nodePath.join(process.cwd(), rel), 'utf8')

  it("the renderer's types name the event the window gets, not the whole one it no longer gets", () => {
    const types = read('src/renderer/types/electron.d.ts')
    expect(types).toContain('HookEventSignal')
    expect(types.match(/\bHookEvent\b/g) ?? [], 'the whole event is not a type the renderer can name').toEqual([])
  })

  it("a gateway cannot be made without the place the window's view of an event goes", () => {
    // The send is in a try that drops errors: a construction that forgot `emit` would send the window nothing, and say nothing. Required
    // in the type, the typecheck refuses it for every construction in src; this reads the source, as the unit tests are not typechecked.
    const src = read('src/main/hooks/hooks-gateway.ts')
    expect(src).toMatch(/^\s*emit: \(channel: string, payload: unknown\) => void$/m)
    expect(src).not.toMatch(/\bemit\?:/)
    expect(src).not.toMatch(/this\.emit\?\./)
  })

  it('the Feature Guide does not tell a user that a session keeps a hook history: nothing keeps one', () => {
    const guide = appKnowledgeMarkdown()
    expect(guide).not.toMatch(/hook history/i)
    // What is still true of a kept session's tab, said without it.
    expect(guide).toContain('when you open the tab, the same session goes on.')
  })
})
