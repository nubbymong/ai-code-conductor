// 2.1.3-beta.43 (OPT40 PR 5): one publisher says what the window is told about services, and
// when. It sends at once when something a person can see outside the open Services page flips
// (a service's state, a sleeping or sub-flow mark of a session, a freeze, a lost hang notice),
// and nothing else: counters, the pulses of the children and the terminals' output are read by
// the page itself while it is open (tests/unit/renderer/services-panel-reads-while-open.test.tsx).
// A second flip inside a quarter second is held to the end of it and the last state is sent.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  createServicesPublisher,
  createServiceRegistry,
  createServiceStateLog,
  SERVICES_FLIP_HOLD_MS,
} from '../../../src/main/services/service-registry'
import { createInitialHealth } from '../../../src/shared/service-health'
import type { DiagnosticsSnapshot, ServiceHealth, WatchdogSessionMonitor, FreezeEntry, HangNotice } from '../../../src/shared/service-health'
import indexSource from '../../../src/main/index.ts?raw'

const row = (id: string, over: Partial<ServiceHealth> = {}): ServiceHealth => ({ ...createInitialHealth(id, id, 'utility-process'), state: 'listening', ...over })
const session = (sessionId: string, over: Partial<WatchdogSessionMonitor> = {}): WatchdogSessionMonitor => ({
  sessionId, status: 'monitoring', gaveUp: false, waitUntil: null, silent: false, idleMs: 0, ...over,
} as WatchdogSessionMonitor)

/** A world the publisher reads: the whole picture, built fresh at each ask, counters moving. */
function world() {
  const rows: Record<string, Partial<ServiceHealth>> = { hooks: {}, logging: {}, helper: {}, mcp: {} }
  const sessions: WatchdogSessionMonitor[] = [session('a'), session('b')]
  const freezes: FreezeEntry[] = []
  const state = { raise: [] as string[], weekRead: false, hang: null as HangNotice | null, outOfStep: [] as string[], beats: 0, fail: false }
  const picture = (): DiagnosticsSnapshot => {
    if (state.fail) throw new Error('no picture')
    state.beats++
    return {
      capturedAt: Date.now(),
      services: Object.keys(rows).map((id) => row(id, { eventsTotal: state.beats, throughputPerSec: state.beats % 7, lastHeartbeatAt: Date.now(), inFlight: state.beats % 3, mainLoopStallsLastMin: state.beats % 2, ...rows[id] })),
      watchdog: { activeSessions: sessions.length, waitingSessions: 0, silentSessions: sessions.filter((s) => s.silent).length, throttle: { stallsLastMin: state.beats % 2, tickMs: 5000 + state.beats }, sessions: sessions.map((s) => ({ ...s, idleMs: state.beats * 1000 })) },
      ...(freezes.length ? { freezes: [...freezes] } : {}),
      ...(state.raise.length ? { raise: [...state.raise] } : {}),
      ...(state.weekRead ? { weekRead: true as const } : {}),
      ...(state.hang ? { hang: state.hang } : {}),
      ...(state.outOfStep.length ? { outOfStep: [...state.outOfStep] } : {}),
    }
  }
  return { rows, sessions, freezes, state, picture }
}

function build(w = world()) {
  const sent: DiagnosticsSnapshot[] = []
  const said: string[] = []
  const publisher = createServicesPublisher({
    picture: w.picture,
    send: (s) => sent.push(s),
    states: createServiceStateLog((l) => said.push(l)),
  })
  return { w, sent, said, publisher }
}

/** A first picture out, then the clock well past the hold: every flip after it is a fresh one. */
function started(w = world()) {
  const h = build(w)
  h.publisher.changed()
  vi.advanceTimersByTime(1000)
  h.sent.length = 0
  return h
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2026, 0, 2, 3, 4, 5)) })
afterEach(() => vi.useRealTimers())

describe('what the window is told about services', () => {
  it('a minute of pulses and of counters moving sends nothing after the first picture', () => {
    const h = build()
    h.publisher.changed()
    expect(h.sent).toHaveLength(1)
    for (let i = 0; i < 120; i++) { vi.advanceTimersByTime(500); h.publisher.changed() }
    expect(h.sent).toHaveLength(1)
  })

  const flips: Array<[string, (w: ReturnType<typeof world>) => void]> = [
    ['a service going down', (w) => { w.rows.logging = { state: 'crashed' } }],
    ['a service going to sleep', (w) => { w.rows.logging = { state: 'stopped', onDemand: true } }],
    ['the hooks gateway falling back into the app', (w) => { w.rows.hooks = { state: 'degraded', host: 'in-process-fallback' } }],
    ['the session helper card saying why it is down', (w) => { w.rows.helper = { state: 'crashed', lastError: { message: 'no helper', ts: 1 } } }],
    ['a session going quiet (the sleeping moon)', (w) => { w.sessions[0].silent = true }],
    ['a quiet session with monitors (no moon)', (w) => { w.sessions[0].hasMonitors = true }],
    ['sub-flows running behind a turn (the working mark)', (w) => { w.sessions[1].hasSubflows = true }],
    ['a freeze (Slow)', (w) => { w.freezes.push({ at: 10, ms: 30_000, kind: 'main', report: 'r' }) }],
    ['a cause the week raised', (w) => { w.state.raise = ['disk'] }],
    ['the week read whole', (w) => { w.state.weekRead = true }],
    ['the last run that did not answer', (w) => { w.state.hang = { fromMs: 5, text: 't', report: 'r' } as HangNotice }],
    ['a terminal out of step (its tab says so)', (w) => { w.state.outOfStep = ['aaaaaaaaaaaaaaaaaaaaaaaa'] }],
  ]

  it.each(flips)('%s is sent at once, and once', (_name, flip) => {
    const h = started()
    flip(h.w)
    h.publisher.changed()
    expect(h.sent).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    h.publisher.changed()
    vi.advanceTimersByTime(1000)
    expect(h.sent).toHaveLength(1)
  })

  it('a stopped row that only now says it sleeps is sent: the mark is a change of its own', () => {
    const w = world()
    w.rows.logging = { state: 'stopped' }
    const h = started(w)
    h.w.rows.logging = { state: 'stopped', onDemand: true }
    h.publisher.changed()
    expect(h.sent).toHaveLength(1)
  })

  it('a clock set back between two flips holds the second no longer than the hold', () => {
    const h = started()
    h.w.rows.logging = { state: 'crashed' }
    h.publisher.changed()
    expect(h.sent).toHaveLength(1)
    vi.setSystemTime(Date.now() - 3_600_000)
    h.w.rows.logging = { state: 'restarting' }
    h.publisher.changed()
    vi.advanceTimersByTime(SERVICES_FLIP_HOLD_MS)
    expect(h.sent).toHaveLength(2)
  })

  it('a flip that changes nothing a person can see (a counter, a port, a cost) is not sent', () => {
    const h = started()
    h.w.rows.mcp = { port: 12345, restartCount: 3, browser: 'idle' as never }
    h.w.rows.logging = { dbBytes: 5, lastError: { message: 'a query failed', ts: 2 } }
    h.publisher.changed()
    vi.advanceTimersByTime(1000)
    expect(h.sent).toHaveLength(0)
  })

  it('ten flips inside a quarter second give the first and the last', () => {
    const h = started()
    for (let i = 0; i < 10; i++) {
      h.w.rows.logging = { state: i % 2 === 0 ? 'crashed' : 'restarting' }
      h.publisher.changed()
      vi.advanceTimersByTime(20)
    }
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0].services.find((s) => s.id === 'logging')?.state).toBe('crashed')
    vi.advanceTimersByTime(SERVICES_FLIP_HOLD_MS)
    expect(h.sent).toHaveLength(2)
    expect(h.sent[1].services.find((s) => s.id === 'logging')?.state).toBe('restarting')
  })

  it('the last state always arrives, also when nothing pulses after it', () => {
    const h = started()
    h.w.rows.logging = { state: 'crashed' }
    h.publisher.changed()
    vi.advanceTimersByTime(30)
    h.w.rows.logging = { state: 'restarting' }
    h.publisher.changed()
    vi.advanceTimersByTime(SERVICES_FLIP_HOLD_MS - 30)
    expect(h.sent.map((s) => s.services.find((r) => r.id === 'logging')?.state)).toEqual(['crashed', 'restarting'])
    vi.advanceTimersByTime(10_000)
    expect(h.sent).toHaveLength(2)
  })

  it('a flip held back is sent even when it went back, so a window that read the page meanwhile is right', () => {
    const h = started()
    h.w.rows.logging = { state: 'crashed' }
    h.publisher.changed()
    vi.advanceTimersByTime(30)
    h.w.rows.logging = { state: 'restarting' }
    h.publisher.changed()
    h.w.rows.logging = { state: 'crashed' }
    h.publisher.changed()
    vi.advanceTimersByTime(SERVICES_FLIP_HOLD_MS)
    expect(h.sent).toHaveLength(2)
    expect(h.sent[1].services.find((r) => r.id === 'logging')?.state).toBe('crashed')
  })

  it('a picture that cannot be read, or a send that fails, stops nothing after it', () => {
    let failSend = false
    const w = world()
    const sent: DiagnosticsSnapshot[] = []
    const publisher = createServicesPublisher({ picture: w.picture, send: (s) => { if (failSend) throw new Error('window gone'); sent.push(s) } })
    w.state.fail = true
    expect(() => publisher.changed()).not.toThrow()
    w.state.fail = false
    failSend = true
    expect(() => publisher.changed()).not.toThrow()
    failSend = false
    publisher.changed()
    expect(sent).toHaveLength(1)
  })

  it('a service whose own row cannot be read leaves the others, and reads down at once', () => {
    let fail = false
    const registry = createServiceRegistry({
      hooks: () => null,
      logging: () => ({ getDiagnosticsSnapshot: () => { if (fail) throw new Error('boom'); return { capturedAt: 1, services: [row('logging')] } }, manualRestart: () => ({ ok: true }) }),
      tokenomics: () => null,
      watchdog: () => null,
      mcp: () => ({ running: true, port: 1 }),
    })
    const sent: DiagnosticsSnapshot[] = []
    const publisher = createServicesPublisher({ picture: () => registry.snapshot(), send: (s) => sent.push(s) })
    publisher.changed()
    vi.advanceTimersByTime(1000)
    fail = true
    publisher.changed()
    expect(sent).toHaveLength(2)
    expect(sent[1].services.find((s) => s.id === 'logging')?.state).toBe('crashed')
    expect(sent[1].services.find((s) => s.id === 'mcp')?.state).toBe('listening')
  })

  it('the app log says each change of state once, whichever part pushed', () => {
    const h = build()
    for (let i = 0; i < 20; i++) { h.publisher.changed(); vi.advanceTimersByTime(100) }
    expect(h.said.filter((l) => l.includes('logging'))).toEqual(['[services] logging: unknown -> listening'])
    h.w.rows.logging = { state: 'crashed' }
    for (let i = 0; i < 20; i++) h.publisher.changed()
    expect(h.said.filter((l) => l.includes('logging'))).toEqual(['[services] logging: unknown -> listening', '[services] logging: listening -> crashed'])
  })

  it('a change of state that is held back is in the app log when it happens, not when it is sent', () => {
    const h = started()
    h.w.rows.logging = { state: 'crashed' }
    h.publisher.changed()
    h.w.rows.logging = { state: 'restarting' }
    h.publisher.changed()
    expect(h.said.slice(-1)).toEqual(['[services] logging: crashed -> restarting'])
  })

  it('asked to send again (the PC woke), it sends the picture once though nothing flipped, and no more after it', () => {
    const h = started()
    h.publisher.resend()
    expect(h.sent).toHaveLength(1)
    vi.advanceTimersByTime(10_000)
    h.publisher.changed()
    vi.advanceTimersByTime(10_000)
    expect(h.sent).toHaveLength(1)
  })

  it('asked to send again while a flip is held, it goes with that flip, once', () => {
    const h = started()
    h.w.rows.logging = { state: 'crashed' }
    h.publisher.changed()
    h.w.rows.logging = { state: 'restarting' }
    h.publisher.changed()
    h.publisher.resend()
    expect(h.sent).toHaveLength(1)
    vi.advanceTimersByTime(10_000)
    expect(h.sent.map((s) => s.services.find((r) => r.id === 'logging')?.state)).toEqual(['crashed', 'restarting'])
  })

  it('has what main calls and nothing else', () => {
    expect(Object.keys(build().publisher).sort()).toEqual(['changed', 'resend'])
  })
})

describe('main pushes only through the publisher', () => {
  const flat = indexSource.replace(/\s+/g, ' ')
  // The title bar judges Slow by the clock of the last picture it had, and a window's timers may not run through a sleep.
  it('the resume of the PC sends the picture again, from the listener that notes the sleep', () => {
    expect(flat).toMatch(/powerMonitor\.on\('resume', \(\) => \{ try \{ noteSystemSleep\(\) \}(?:(?!powerMonitor).)*?servicesPublisher\.resend\(\)/)
  })

  it('every part calls pushDiagnostics, which tells the publisher, and only the publisher sends', () => {
    expect(flat.includes('const pushDiagnostics = () => servicesPublisher.changed()')).toBe(true)
    expect(indexSource.split('emitToWindow(IPC.SERVICE_HEALTH_UPDATE').length - 1).toBe(1)
  })
})
