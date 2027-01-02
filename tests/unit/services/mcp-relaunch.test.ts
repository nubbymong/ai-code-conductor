/**
 * 2.1.3-beta.34 lane ND (the approved Services v3 mockup, canvas 3a630ec3: the
 * MCP server row, down, reads its reason, "Port 43917 is in use", with
 * Relaunch). The keeper (src/main/services/mcp-relaunch.ts) starts the
 * Conductor MCP server at launch and again from its row's Relaunch:
 *  - only that server is started again, on this build's port, through the
 *    server's own start (nothing else is asked: no app relaunch, no other
 *    service);
 *  - the reason a start failed is kept for the row, in its words;
 *  - a press while a relaunch runs, or while the server runs, starts nothing;
 *  - each change of the row is pushed to the Services view.
 *
 * 2.1.3-beta.38 (Agent tools and Services events): the keeper counts the
 * relaunches that worked and keeps the time of the last start: the row's
 * Restarts and Up. What happened to the server is a line of the app log
 * (#849): the server says its own start, the keeper a start that failed and a
 * Relaunch asked or done, and the row's state line the rest.
 */
import { describe, it, expect, vi } from 'vitest'
import { createMcpKeeper, mcpStartReason, type McpKeeperDeps } from '../../../src/main/services/mcp-relaunch'
import { createServiceRegistry, createServiceStateLog, mcpServerRow } from '../../../src/main/services/service-registry'

const inUse = (port: number) => Object.assign(new Error(`listen EADDRINUSE: address already in use 127.0.0.1:${port}`), { code: 'EADDRINUSE' })

/** A server that is down, whose next start does what `next` says. */
function rig(over: Partial<McpKeeperDeps> = {}) {
  let up = false
  let settle: { ok: () => void; fail: (e: unknown) => void } | null = null
  const order: string[] = []
  const deps = {
    port: vi.fn(() => 43917),
    start: vi.fn((port: number) => new Promise<void>((resolve, reject) => {
      order.push(`start ${port}`)
      settle = { ok: () => { up = true; resolve() }, fail: reject }
    })),
    running: vi.fn(() => up),
    listeningPort: vi.fn(() => (up ? 43917 : 0)),
    resetPort: vi.fn(() => { order.push('reset') }),
    changed: vi.fn(),
    logInfo: vi.fn(),
    logError: vi.fn(),
    now: () => 1_000,
    ...over,
  }
  const keeper = createMcpKeeper(deps)
  return { keeper, deps, order, settle: () => settle!, setUp: (v: boolean) => { up = v } }
}
const flush = () => new Promise<void>((r) => setTimeout(r, 0))

describe('the MCP server keeper: the start at launch', () => {
  it('a start that works: running on its port, no reason, the row pushed once it settles', async () => {
    const r = rig()
    const started = r.keeper.start()
    expect(r.deps.changed).not.toHaveBeenCalled()
    r.settle().ok()
    await started
    expect(r.deps.start).toHaveBeenCalledWith(43917)
    expect(r.keeper.state()).toMatchObject({ running: true, port: 43917, startError: null, relaunching: false, startedAt: 1_000, restarts: 0 })
    expect(mcpServerRow(r.keeper.state()).state).toBe('listening')
    expect(r.deps.changed).toHaveBeenCalledTimes(1)
  })

  it('a start that fails: down, with the reason in the row\'s words, and the row pushed', async () => {
    const r = rig()
    const started = r.keeper.start()
    r.settle().fail(inUse(43917))
    await started
    expect(r.keeper.state().startError).toEqual({ message: 'Port 43917 is in use', ts: 1_000 })
    const row = mcpServerRow(r.keeper.state())
    expect([row.state, row.lastError?.message]).toEqual(['crashed', 'Port 43917 is in use'])
    expect(r.deps.changed).toHaveBeenCalledTimes(1)
    expect(r.deps.logError).toHaveBeenCalledWith(expect.stringContaining('Conductor MCP server startup failed'))
  })

  it('a push that throws is logged, never thrown', async () => {
    const r = rig({ changed: vi.fn(() => { throw new Error('no window') }) })
    const started = r.keeper.start()
    r.settle().ok()
    await expect(started).resolves.toBeUndefined()
    expect(r.deps.logError).toHaveBeenCalledWith('[mcp] Services push after the MCP server start failed:', expect.any(Error))
  })
})

describe('the MCP server keeper: Relaunch', () => {
  async function down() {
    const r = rig()
    const started = r.keeper.start()
    r.settle().fail(inUse(43917))
    await started
    r.deps.changed.mockClear()
    r.deps.start.mockClear()
    r.order.length = 0
    return r
  }

  it('starts that server again on its port, after forgetting the port asked for last; restarting meanwhile', async () => {
    const r = await down()
    expect(r.keeper.relaunch()).toEqual({ ok: true })
    expect(r.order).toEqual(['reset', 'start 43917'])
    expect(r.deps.start).toHaveBeenCalledTimes(1)
    expect(r.keeper.state().relaunching).toBe(true)
    expect(mcpServerRow(r.keeper.state()).state).toBe('restarting')
    // Told at once: the row turns to restarting.
    expect(r.deps.changed).toHaveBeenCalledTimes(1)
    r.settle().ok()
    await flush()
    expect(r.keeper.state()).toMatchObject({ running: true, port: 43917, startError: null, relaunching: false, restarts: 1 })
    expect(mcpServerRow(r.keeper.state()).state).toBe('listening')
    expect(r.deps.changed).toHaveBeenCalledTimes(2)
    expect(r.deps.logInfo).toHaveBeenCalledWith('[mcp] Conductor MCP server relaunched on port 43917')
  })

  it('a second press while it relaunches starts nothing', async () => {
    const r = await down()
    expect(r.keeper.relaunch()).toEqual({ ok: true })
    expect(r.keeper.relaunch()).toEqual({ ok: false, reason: 'busy' })
    expect(r.keeper.relaunch()).toEqual({ ok: false, reason: 'busy' })
    expect(r.deps.start).toHaveBeenCalledTimes(1)
    expect(r.deps.resetPort).toHaveBeenCalledTimes(1)
    r.settle().ok()
    await flush()
    // Up now: a press starts nothing either.
    expect(r.keeper.relaunch()).toEqual({ ok: false, reason: 'running' })
    expect(r.deps.start).toHaveBeenCalledTimes(1)
  })

  it('a running server is never relaunched', async () => {
    const r = rig()
    r.setUp(true)
    expect(r.keeper.relaunch()).toEqual({ ok: false, reason: 'running' })
    expect(r.deps.start).not.toHaveBeenCalled()
    expect(r.deps.resetPort).not.toHaveBeenCalled()
    expect(r.deps.changed).not.toHaveBeenCalled()
  })

  it('a relaunch that fails again keeps the new reason, and can be pressed again', async () => {
    const r = await down()
    expect(r.keeper.relaunch()).toEqual({ ok: true })
    r.settle().fail(Object.assign(new Error('listen EACCES: permission denied'), { code: 'EACCES' }))
    await flush()
    expect(r.keeper.state()).toMatchObject({ running: false, port: 0, relaunching: false, startError: { message: 'Port 43917 is not allowed', ts: 1_000 }, restarts: 0, startedAt: null })
    expect(mcpServerRow(r.keeper.state()).lastError?.message).toBe('Port 43917 is not allowed')
    expect(r.deps.logError).toHaveBeenCalledWith(expect.stringContaining('Conductor MCP server relaunch failed'))
    expect(r.keeper.relaunch()).toEqual({ ok: true })
    expect(r.deps.start).toHaveBeenCalledTimes(2)
  })

  it('through the registry: restart("mcp") is the keeper\'s Relaunch, and nothing else is asked', async () => {
    const r = await down()
    const owner = () => ({ getDiagnosticsSnapshot: vi.fn(() => ({ capturedAt: 0, services: [], log: [] })), manualRestart: vi.fn(() => ({ ok: true })) })
    const hooks = owner(), logging = owner(), tokenomics = owner()
    const reg = createServiceRegistry({
      hooks: () => hooks as never, logging: () => logging as never, tokenomics: () => tokenomics as never, watchdog: () => null,
      mcp: () => r.keeper.state(), mcpRelaunch: () => r.keeper.relaunch(),
    })
    const mcpRow = () => reg.snapshot().services.find((x) => x.id === 'mcp')!
    expect([mcpRow().state, mcpRow().lastError?.message]).toEqual(['crashed', 'Port 43917 is in use'])
    expect(reg.restart('mcp')).toEqual({ ok: true })
    expect(mcpRow().state).toBe('restarting')
    expect(reg.restart('mcp')).toEqual({ ok: false, reason: 'busy' })
    for (const o of [hooks, logging, tokenomics]) expect(o.manualRestart).not.toHaveBeenCalled()
    expect(r.deps.start).toHaveBeenCalledTimes(1)
    r.settle().ok()
    await flush()
    expect([mcpRow().state, mcpRow().port]).toEqual(['listening', 43917])
  })
})

describe('the MCP server keeper: its restarts and its start time (2.1.3-beta.38)', () => {
  /** A rig whose clock the test moves, with every line the keeper writes. */
  function timed() {
    let clock = 5_000
    const lines: string[] = []
    const r = rig({ now: () => clock, logInfo: (line) => lines.push(line), logError: (line) => lines.push(line) })
    return { ...r, lines, at: (t: number) => { clock = t } }
  }

  it('a start that works: Up counts from it, no restart is counted, and the keeper writes no line of its own', async () => {
    const r = timed()
    const started = r.keeper.start()
    r.at(6_000)
    r.settle().ok()
    await started
    expect(r.lines).toEqual([])   // the server says its own start (conductor-mcp-server.ts)
    expect(r.keeper.state()).toMatchObject({ startedAt: 6_000, restarts: 0 })
    const row = mcpServerRow(r.keeper.state())
    expect([row.startedAt, row.restartCount]).toEqual([6_000, 0])
  })

  it('a start that fails: one line with the reason, and no start time', async () => {
    const r = timed()
    const started = r.keeper.start()
    r.settle().fail(inUse(43917))
    await started
    expect(r.lines).toEqual(['[main] Conductor MCP server startup failed: listen EADDRINUSE: address already in use 127.0.0.1:43917'])
    expect(r.keeper.state().startedAt).toBeNull()
    expect(mcpServerRow(r.keeper.state()).startedAt).toBeNull()
  })

  it('Relaunch asked, then relaunched on its port; a relaunch that worked is counted, a failed one is not; a refused press says nothing', async () => {
    const r = timed()
    const first = r.keeper.start()
    r.settle().fail(inUse(43917))
    await first
    r.lines.length = 0
    r.at(7_000)
    expect(r.keeper.relaunch()).toEqual({ ok: true })
    expect(r.keeper.relaunch()).toEqual({ ok: false, reason: 'busy' })
    r.settle().fail(inUse(43917))
    await flush()
    expect(r.keeper.state().restarts).toBe(0)
    r.at(8_000)
    expect(r.keeper.relaunch()).toEqual({ ok: true })
    r.at(9_000)
    r.settle().ok()
    await flush()
    expect(r.keeper.relaunch()).toEqual({ ok: false, reason: 'running' })
    expect(r.lines).toEqual([
      '[mcp] Conductor MCP server relaunch asked',
      '[main] Conductor MCP server relaunch failed: listen EADDRINUSE: address already in use 127.0.0.1:43917',
      '[mcp] Conductor MCP server relaunch asked',
      '[mcp] Conductor MCP server relaunched on port 43917',
    ])
    expect(r.keeper.state()).toMatchObject({ restarts: 1, startedAt: 9_000 })
    const row = mcpServerRow(r.keeper.state())
    expect([row.state, row.port, row.startedAt, row.restartCount]).toEqual(['listening', 43917, 9_000, 1])
  })

  it('a server that stops while the app runs: the next read shows it stopped, with no Up', async () => {
    const r = timed()
    const started = r.keeper.start()
    r.settle().ok()
    await started
    r.setUp(false)
    const row = mcpServerRow(r.keeper.state())
    expect([row.state, row.startedAt, row.restartCount]).toEqual(['stopped', null, 0])
    // Its line is the state line of the next push (createServiceStateLog, as index.ts wires it).
    const states: string[] = []
    const state = createServiceStateLog((line) => states.push(line))
    r.setUp(true)
    state([mcpServerRow(r.keeper.state())])
    r.setUp(false)
    state([mcpServerRow(r.keeper.state())])
    expect(states.at(-1)).toBe('[services] mcp: listening -> stopped')
  })
})

describe('the reason a start failed, in the row\'s words', () => {
  it('the port taken, the port refused, else the system\'s own words', () => {
    expect(mcpStartReason(inUse(19333), 19333)).toBe('Port 19333 is in use')
    expect(mcpStartReason(Object.assign(new Error('x'), { code: 'EACCES' }), 19433)).toBe('Port 19433 is not allowed')
    expect(mcpStartReason(new Error('something else broke'), 1)).toBe('something else broke')
    expect(mcpStartReason('plain words', 1)).toBe('plain words')
  })

  // Review finding: with no words of its own the row read "null" or
  // "[object Object]". It reads a short state instead.
  it('no words of its own: Did not start, never "null" or "[object Object]"', () => {
    for (const err of [null, undefined, {}, { message: 7 }, new Error(''), '', '   ', 42]) {
      expect(mcpStartReason(err, 1), String(err)).toBe('Did not start')
    }
  })
})

describe('the lines the app log gets for the server (#849)', () => {
  /** Every line the keeper writes, and the row's state lines as index.ts wires them (each change of the row pushed). */
  function logged() {
    const lines: string[] = []
    const state = createServiceStateLog((line) => lines.push(line))
    const holder: { keeper?: ReturnType<typeof rig>['keeper'] } = {}
    const r = rig({
      logInfo: (line) => lines.push(line),
      logError: (line) => lines.push(line),
      changed: () => state([mcpServerRow(holder.keeper!.state())]),
    })
    holder.keeper = r.keeper
    return { r, lines }
  }

  it('a restart asked for is one line, beside the state line', async () => {
    const { r, lines } = logged()
    const started = r.keeper.start()
    r.settle().fail(inUse(43917))
    await started
    lines.length = 0
    r.keeper.relaunch()
    expect(lines).toEqual(['[mcp] Conductor MCP server relaunch asked', '[services] mcp: crashed -> restarting'])
    lines.length = 0
    r.settle().ok()
    await flush()
    expect(lines).toEqual(['[mcp] Conductor MCP server relaunched on port 43917', '[services] mcp: restarting -> listening'])
  })

  it('a press that starts nothing writes nothing', async () => {
    const { r, lines } = logged()
    const started = r.keeper.start()
    r.settle().ok()
    await started
    lines.length = 0
    expect(r.keeper.relaunch()).toEqual({ ok: false, reason: 'running' })
    expect(lines).toEqual([])
  })
})
