// The one service registry (src/main/services/service-registry.ts): one row
// per service, each on the host it really runs on, and a restart routed to
// whatever owns the row. The supervisors themselves are faked here; their own
// suites cover what each puts on its row. The merged log tail, the PTY block
// and the stall stamp are in diagnostics-merge.test.ts.
import { describe, it, expect, vi } from 'vitest'
import { createServiceRegistry, mcpServerRow } from '../../../src/main/services/service-registry'
import type { ServiceRegistrySources, SupervisedService, WatchdogService } from '../../../src/main/services/service-registry'
import { createInitialHealth, SERVICE_ID } from '../../../src/shared/service-health'
import type {
  DiagnosticsSnapshot,
  ServiceHealth,
  ServiceHost,
  ServiceLogEntry,
  ServiceState,
  WatchdogMonitorSnapshot,
} from '../../../src/shared/service-health'

const ROW_ORDER = ['hooks', 'logging', 'tokenomics', 'watchdog', 'mcp', 'helper']

function row(id: string, label: string, host: ServiceHost, state: ServiceState = 'listening'): ServiceHealth {
  return { ...createInitialHealth(id, label, host), state }
}

/** A supervisor as the registry sees one: its row, its log tail, its restart. */
function supervised(r: ServiceHealth, log: ServiceLogEntry[] = []) {
  const snap: DiagnosticsSnapshot = { capturedAt: 1, services: [r], log }
  const sup = {
    getDiagnosticsSnapshot: vi.fn(() => snap),
    manualRestart: vi.fn((id: string) => ({ ok: true, reason: `${r.id} restarted as ${id}` })),
  }
  return sup satisfies SupervisedService
}

const MON: WatchdogMonitorSnapshot = {
  activeSessions: 2, waitingSessions: 1, silentSessions: 1,
  throttle: { stallsLastMin: 0, tickMs: 5000 },
  sessions: [{ sessionId: 's1', status: 'monitoring', gaveUp: false, waitUntil: null, silent: true, idleMs: 130000 }],
}

function watchdog(r: ServiceHealth = row('watchdog', 'Watchdog', 'in-process')) {
  const wd = {
    getMonitorSnapshot: vi.fn(() => MON),
    getDiagnosticsSnapshot: vi.fn((_mon?: WatchdogMonitorSnapshot): DiagnosticsSnapshot => ({ capturedAt: 1, services: [r], log: [] })),
    manualRestart: vi.fn((id: string) => ({ ok: true, reason: `watchdog restarted as ${id}` })),
  }
  return wd satisfies WatchdogService
}

/** Nothing running at all, unless a test says otherwise. */
function sources(over: Partial<ServiceRegistrySources> = {}): ServiceRegistrySources {
  return {
    hooks: () => null,
    logging: () => null,
    tokenomics: () => null,
    watchdog: () => null,
    mcp: () => ({ running: false, port: 0 }),
    ...over,
  }
}

describe('service registry: the rows', () => {
  it('pins the row ids the supervisors and the panel match on', () => {
    expect(SERVICE_ID).toEqual({ hooks: 'hooks', logging: 'logging', tokenomics: 'tokenomics', watchdog: 'watchdog', mcp: 'mcp', helper: 'helper' })
  })

  it('lists one row per service in a fixed order, whatever is running', () => {
    const none = createServiceRegistry(sources())
    expect(none.snapshot().services.map((s) => s.id)).toEqual(ROW_ORDER)

    const all = createServiceRegistry(sources({
      hooks: () => supervised(row('hooks', 'Hooks gateway', 'utility-process')),
      logging: () => supervised(row('logging', 'Session logging', 'utility-process')),
      tokenomics: () => supervised(row('tokenomics', 'Tokenomics', 'utility-process')),
      watchdog: () => watchdog(),
      mcp: () => ({ running: true, port: 19333 }),
      helper: () => ({ state: 'ready', held: 1, lastError: null }),
    }))
    expect(all.snapshot().services.map((s) => s.id)).toEqual(ROW_ORDER)
    expect(all.snapshot().services.map((s) => s.state)).toEqual(['listening', 'listening', 'listening', 'listening', 'listening', 'listening'])
  })

  it('a service that is not there to ask still has its row, and it reads stopped', () => {
    const s = createServiceRegistry(sources()).snapshot()
    expect(s.services.map((x) => [x.id, x.label, x.state])).toEqual([
      ['hooks', 'Hooks gateway', 'stopped'],
      ['logging', 'Session logging', 'stopped'],
      ['tokenomics', 'Tokenomics', 'stopped'],
      ['watchdog', 'Watchdog', 'stopped'],
      ['mcp', 'MCP server', 'stopped'],
      ['helper', 'Session helper', 'stopped'],
    ])
  })

  it('the Tokenomics row reads stopped while its supervisor does not exist, and is its own row once it does', () => {
    let sup: SupervisedService | null = null
    const reg = createServiceRegistry(sources({ tokenomics: () => sup }))
    const before = reg.snapshot().services.find((x) => x.id === 'tokenomics')
    expect(before?.state).toBe('stopped')
    expect(before?.host).toBe('utility-process')
    // Asked on every read: a supervisor created later is seen as it is.
    sup = supervised({ ...row('tokenomics', 'Tokenomics', 'utility-process'), eventsTotal: 4200 })
    const after = reg.snapshot().services.find((x) => x.id === 'tokenomics')
    expect(after?.state).toBe('listening')
    expect(after?.eventsTotal).toBe(4200)
  })

  it('a supervisor whose snapshot does not hold its own row reads stopped, and no stray row is added', () => {
    const reg = createServiceRegistry(sources({ hooks: () => supervised(row('something-else', 'Other', 'in-process')) }))
    const s = reg.snapshot()
    expect(s.services.map((x) => x.id)).toEqual(ROW_ORDER)
    expect(s.services[0].state).toBe('stopped')
  })

  it('carries a measured block through untouched, and adds none of its own', () => {
    const measured = { cpuPercent: 1.5, filesTouchedLastScan: 340, sampledAt: 99 }
    const reg = createServiceRegistry(sources({
      tokenomics: () => supervised({ ...row('tokenomics', 'Tokenomics', 'utility-process'), measured }),
      logging: () => supervised(row('logging', 'Session logging', 'utility-process')),
    }))
    const s = reg.snapshot()
    expect(s.services.find((x) => x.id === 'tokenomics')?.measured).toEqual(measured)
    expect(s.services.filter((x) => x.id !== 'tokenomics').every((x) => x.measured === undefined)).toBe(true)
  })

  it('stamps the snapshot with the registry clock', () => {
    expect(createServiceRegistry(sources({ now: () => 4321 })).snapshot().capturedAt).toBe(4321)
  })
})

describe('service registry: host kinds', () => {
  it('a row that is not running shows the host its service runs on when it is on', () => {
    const s = createServiceRegistry(sources()).snapshot()
    expect(s.services.map((x) => [x.id, x.host])).toEqual([
      ['hooks', 'utility-process'],
      ['logging', 'utility-process'],
      ['tokenomics', 'utility-process'],
      ['watchdog', 'in-process'],
      ['mcp', 'in-process'],
      ['helper', 'helper'],
    ])
  })

  it('no row is called a fallback unless its own service says it fell back', () => {
    const off = createServiceRegistry(sources()).snapshot()
    expect(off.services.some((x) => x.host === 'in-process-fallback')).toBe(false)
    // The hooks gateway can still fall back to the main process; when its
    // supervisor says so, the row says so.
    const fellBack = createServiceRegistry(sources({
      hooks: () => supervised(row('hooks', 'Hooks gateway', 'in-process-fallback', 'degraded')),
      watchdog: () => watchdog(),
      mcp: () => ({ running: true, port: 19333 }),
    })).snapshot()
    expect(fellBack.services.filter((x) => x.host === 'in-process-fallback').map((x) => x.id)).toEqual(['hooks'])
  })

  it('only the session helper row uses the helper host, and it reads stopped while the helper was never switched on', () => {
    const s = createServiceRegistry(sources({ watchdog: () => watchdog(), mcp: () => ({ running: true, port: 1 }) })).snapshot()
    expect(s.services.filter((x) => x.host === 'helper').map((x) => [x.id, x.label, x.state])).toEqual([['helper', 'Session helper', 'stopped']])
  })

  it('the session helper row: its state, how many terminals it holds, and no restart', () => {
    let state: 'off' | 'starting' | 'ready' | 'failed' = 'starting'
    const reg = createServiceRegistry(sources({ helper: () => ({ state, held: 3, lastError: { message: 'copy did not match', ts: 7 } }) }))
    const read = () => reg.snapshot().services.find((x) => x.id === 'helper')!
    expect([read().state, read().heldSessions, read().lastError]).toEqual(['starting', 3, null])
    state = 'ready'
    expect(read().state).toBe('listening')
    state = 'failed'
    expect([read().state, read().lastError]).toEqual(['crashed', { message: 'copy did not match', ts: 7 }])
    state = 'off'
    expect(read().state).toBe('stopped')
    expect(reg.restart('helper').ok).toBe(false)
  })

  it('the Watchdog row is its manager\'s own, and its monitor snapshot is read once and rides along', () => {
    const wd = watchdog()
    const s = createServiceRegistry(sources({ watchdog: () => wd })).snapshot()
    const r = s.services.find((x) => x.id === 'watchdog')
    expect(r?.host).toBe('in-process')
    expect(r?.state).toBe('listening')
    expect(s.watchdog).toBe(MON)
    // One monitor snapshot per read, handed to the row so it is not taken twice.
    expect(wd.getMonitorSnapshot).toHaveBeenCalledTimes(1)
    expect(wd.getDiagnosticsSnapshot).toHaveBeenCalledWith(MON)
  })

  it('omits the watchdog block when the manager is absent', () => {
    expect(createServiceRegistry(sources()).snapshot().watchdog).toBeUndefined()
  })
})

describe('service registry: the MCP server row comes from the server\'s own state', () => {
  it('listening on its real port once the server is bound', () => {
    const r = mcpServerRow({ running: true, port: 19433 })
    expect([r.id, r.label, r.host, r.state, r.port]).toEqual(['mcp', 'MCP server', 'in-process', 'listening', 19433])
  })

  it('starting while the server exists but has no port yet', () => {
    const r = mcpServerRow({ running: true, port: 0 })
    expect([r.state, r.port]).toEqual(['starting', null])
  })

  it('stopped when it is not running and nothing went wrong', () => {
    const r = mcpServerRow({ running: false, port: 0 })
    expect([r.state, r.port, r.lastError]).toEqual(['stopped', null, null])
  })

  it('crashed, with the reason, when its start failed', () => {
    const r = mcpServerRow({ running: false, port: 0, startError: { message: 'listen EADDRINUSE', ts: 77 } })
    expect(r.state).toBe('crashed')
    expect(r.lastError).toEqual({ message: 'listen EADDRINUSE', ts: 77 })
  })

  it('an old start failure is not shown once the server is running', () => {
    const r = mcpServerRow({ running: true, port: 19333, startError: { message: 'listen EADDRINUSE', ts: 77 } })
    expect([r.state, r.lastError]).toEqual(['listening', null])
  })

  // 2.1.3-beta.34 lane ND: the row's Relaunch is starting it again.
  it('restarting while its Relaunch runs, whatever the last start said', () => {
    const r = mcpServerRow({ running: false, port: 0, startError: { message: 'Port 19333 is in use', ts: 77 }, relaunching: true })
    expect([r.state, r.port]).toEqual(['restarting', null])
    expect(mcpServerRow({ running: true, port: 0, relaunching: true }).state).toBe('restarting')
  })

  it('is read on every snapshot, so the row follows the server', () => {
    let state = { running: false, port: 0 }
    const reg = createServiceRegistry(sources({ mcp: () => state }))
    const mcp = () => reg.snapshot().services.find((x) => x.id === 'mcp')
    expect(mcp()?.state).toBe('stopped')
    state = { running: true, port: 19333 }
    const r = mcp()
    expect([r?.id, r?.state, r?.port]).toEqual(['mcp', 'listening', 19333])
  })

  // 2.1.3-beta.38: Up from the keeper's last start, while it runs; Restarts
  // the relaunches that worked, which the keeper counts.
  it('Up is the last start\'s time while it runs, and none while it is not; Restarts is the keeper\'s count', () => {
    const up = mcpServerRow({ running: true, port: 19333, startedAt: 4_000, restarts: 2 })
    expect([up.startedAt, up.restartCount]).toEqual([4_000, 2])
    for (const m of [{ running: false, port: 0, startedAt: 4_000, restarts: 2 }, { running: true, port: 0, startedAt: 4_000, restarts: 2 }, { running: false, port: 0, startedAt: 4_000, restarts: 2, relaunching: true }]) {
      const r = mcpServerRow(m)
      expect([r.startedAt, r.restartCount], JSON.stringify(m)).toEqual([null, 2])
    }
  })
})

// 2.1.3-beta.38: the MCP server row and the Session helper row answered an
// empty log; each now carries its owner's own (the keeper's, the helper
// manager's), merged into the one tail with the supervised rows' lines.
describe('service registry: the MCP server and Session helper rows carry their owners\' logs', () => {
  const mcpLine: ServiceLogEntry = { ts: 30, serviceId: 'mcp', level: 'info', code: 'started', message: 'on port 19333' }
  const helperLine: ServiceLogEntry = { ts: 20, serviceId: 'helper', level: 'info', code: 'helper-state', message: 'ready' }
  const hooksLine: ServiceLogEntry = { ts: 10, serviceId: 'hooks', level: 'info', code: 'bound', message: 'bound :19334 pid=1' }

  it('each line arrives in the one tail, oldest first, beside the supervised rows\' lines', () => {
    const s = createServiceRegistry(sources({
      hooks: () => supervised(row('hooks', 'Hooks gateway', 'utility-process'), [hooksLine]),
      mcp: () => ({ running: true, port: 19333, log: [mcpLine] }),
      helper: () => ({ state: 'ready', held: 0, lastError: null, log: [helperLine] }),
    })).snapshot()
    expect(s.log).toEqual([hooksLine, helperLine, mcpLine])
  })

  it('an owner with no log yet adds no line', () => {
    const s = createServiceRegistry(sources({ mcp: () => ({ running: true, port: 19333 }), helper: () => ({ state: 'off', held: 0, lastError: null }) })).snapshot()
    expect(s.log).toEqual([])
  })

  it('a source that throws reads crashed with its reason, and the other row\'s log still arrives', () => {
    const boom = (): never => { throw new Error('boom') }
    const mcpDown = createServiceRegistry(sources({ mcp: boom, helper: () => ({ state: 'ready', held: 0, lastError: null, log: [helperLine] }), now: () => 99 })).snapshot()
    expect(mcpDown.services.find((x) => x.id === 'mcp')).toMatchObject({ state: 'crashed', lastError: { message: 'row could not be read: boom', ts: 99 } })
    expect(mcpDown.services.map((x) => x.id)).toEqual(ROW_ORDER)
    expect(mcpDown.log).toEqual([helperLine])
    const helperDown = createServiceRegistry(sources({ mcp: () => ({ running: true, port: 19333, log: [mcpLine] }), helper: boom, now: () => 99 })).snapshot()
    expect(helperDown.services.find((x) => x.id === 'helper')).toMatchObject({ state: 'crashed', lastError: { message: 'row could not be read: boom', ts: 99 } })
    expect(helperDown.services.map((x) => x.id)).toEqual(ROW_ORDER)
    expect(helperDown.log).toEqual([mcpLine])
  })
})

// One source that throws must not take the snapshot down with it: the pill,
// the panel and the sleep indicator all read the one snapshot.
describe('service registry: a source that cannot be read', () => {
  const boom = (): never => { throw new Error('boom') }
  const running = (over: Partial<ServiceRegistrySources>) => createServiceRegistry(sources({
    hooks: () => supervised(row('hooks', 'Hooks gateway', 'utility-process')),
    logging: () => supervised(row('logging', 'Session logging', 'utility-process')),
    tokenomics: () => supervised(row('tokenomics', 'Tokenomics', 'utility-process')),
    watchdog: () => watchdog(),
    mcp: () => ({ running: true, port: 19333 }),
    helper: () => ({ state: 'ready', held: 0, lastError: null }),
    now: () => 4321,
    ...over,
  }))

  const cases: Array<[id: string, label: string, host: ServiceHost, over: Partial<ServiceRegistrySources>]> = [
    ['hooks', 'Hooks gateway', 'utility-process', { hooks: boom }],
    ['logging', 'Session logging', 'utility-process', { logging: () => ({ getDiagnosticsSnapshot: boom, manualRestart: () => ({ ok: true }) }) }],
    ['tokenomics', 'Tokenomics', 'utility-process', { tokenomics: boom }],
    ['watchdog', 'Watchdog', 'in-process', { watchdog: () => ({ ...watchdog(), getMonitorSnapshot: boom }) }],
    ['mcp', 'MCP server', 'in-process', { mcp: boom }],
    ['helper', 'Session helper', 'helper', { helper: boom }],
  ]
  for (const [id, label, host, over] of cases) {
    it(`${id}: its row reads an error state with the reason, and the other five rows still arrive`, () => {
      const s = running(over).snapshot()
      expect(s.services.map((x) => x.id)).toEqual(ROW_ORDER)
      const failed = s.services.find((x) => x.id === id)
      expect([failed?.label, failed?.host, failed?.state]).toEqual([label, host, 'crashed'])
      expect(failed?.lastError).toEqual({ message: 'row could not be read: boom', ts: 4321 })
      const others = s.services.filter((x) => x.id !== id)
      expect(others).toHaveLength(5)
      expect(others.map((x) => [x.state, x.lastError])).toEqual(others.map(() => ['listening', null]))
      // The Watchdog block rides on the Watchdog row: it is left out only with that row.
      expect(s.watchdog).toBe(id === 'watchdog' ? undefined : MON)
    })
  }

  it('a thrown value that is not an Error is shown as it is', () => {
    const s = running({ hooks: () => { throw 'no gateway' } }).snapshot()
    expect(s.services[0].lastError?.message).toBe('row could not be read: no gateway')
  })

  it('a row is read again on the next snapshot, so one bad read is not kept', () => {
    let bad = true
    const hooks = supervised(row('hooks', 'Hooks gateway', 'utility-process'))
    const reg = running({ hooks: () => { if (bad) throw new Error('boom'); return hooks } })
    expect(reg.snapshot().services[0].state).toBe('crashed')
    bad = false
    const r = reg.snapshot().services[0]
    expect([r.state, r.lastError]).toEqual(['listening', null])
  })

  it('a PTY source that throws leaves the PTY block out and says so in the log; every row still arrives', () => {
    const s = running({ pty: boom }).snapshot()
    expect(s.services.map((x) => [x.id, x.state])).toEqual(ROW_ORDER.map((id) => [id, 'listening']))
    expect('pty' in s).toBe(false)
    expect(s.log).toEqual([{ ts: 4321, serviceId: 'pty', level: 'error', code: 'pty-read-failed', message: 'PTY integrity could not be read: boom' }])
  })
})

describe('service registry: restart goes to whatever owns the row', () => {
  function wired() {
    const hooks = supervised(row('hooks', 'Hooks gateway', 'utility-process'))
    const logging = supervised(row('logging', 'Session logging', 'utility-process'))
    const tokenomics = supervised(row('tokenomics', 'Tokenomics', 'utility-process'))
    const wd = watchdog()
    const reg = createServiceRegistry(sources({
      hooks: () => hooks, logging: () => logging, tokenomics: () => tokenomics, watchdog: () => wd,
      mcp: () => ({ running: true, port: 19333 }),
    }))
    const owners = { hooks, logging, tokenomics, watchdog: wd }
    return { reg, owners }
  }

  for (const id of ['hooks', 'logging', 'tokenomics', 'watchdog'] as const) {
    it(`${id}: its own owner is asked, with its own id, and nobody else`, () => {
      const { reg, owners } = wired()
      expect(reg.restart(id)).toEqual({ ok: true, reason: `${id} restarted as ${id}` })
      for (const [name, owner] of Object.entries(owners)) {
        if (name === id) {
          expect(owner.manualRestart).toHaveBeenCalledTimes(1)
          expect(owner.manualRestart).toHaveBeenCalledWith(id)
        } else {
          expect(owner.manualRestart).not.toHaveBeenCalled()
        }
      }
    })

    it(`${id}: answers no-supervisor when its owner does not exist`, () => {
      const others = wired().owners
      const reg = createServiceRegistry(sources({
        hooks: () => (id === 'hooks' ? null : others.hooks),
        logging: () => (id === 'logging' ? null : others.logging),
        tokenomics: () => (id === 'tokenomics' ? null : others.tokenomics),
        watchdog: () => (id === 'watchdog' ? null : others.watchdog),
      }))
      expect(reg.restart(id)).toEqual({ ok: false, reason: 'no-supervisor' })
      // An absent owner's restart is never handed to another service.
      for (const owner of Object.values(others)) expect(owner.manualRestart).not.toHaveBeenCalled()
    })
  }

  it('returns the owner\'s own refusal as it is', () => {
    const hooks = { ...supervised(row('hooks', 'Hooks gateway', 'in-process-fallback', 'degraded')), manualRestart: vi.fn(() => ({ ok: false, reason: 'fallback' })) }
    const reg = createServiceRegistry(sources({ hooks: () => hooks }))
    expect(reg.restart('hooks')).toEqual({ ok: false, reason: 'fallback' })
  })

  it('the MCP server has no restart of its own', () => {
    const { reg, owners } = wired()
    expect(reg.restart('mcp')).toEqual({ ok: false, reason: 'not-restartable' })
    for (const owner of Object.values(owners)) expect(owner.manualRestart).not.toHaveBeenCalled()
  })

  // 2.1.3-beta.34 lane ND (the approved Services v3 mockup): its row's
  // Relaunch goes to the MCP server's own keeper, and to nobody else.
  it('the MCP server\'s Relaunch goes to its keeper alone, with the keeper\'s answer', () => {
    const hooks = supervised(row('hooks', 'Hooks gateway', 'utility-process'))
    const logging = supervised(row('logging', 'Session logging', 'utility-process'))
    const tokenomics = supervised(row('tokenomics', 'Tokenomics', 'utility-process'))
    const wd = watchdog()
    const mcpRelaunch = vi.fn(() => ({ ok: true }))
    const reg = createServiceRegistry(sources({
      hooks: () => hooks, logging: () => logging, tokenomics: () => tokenomics, watchdog: () => wd,
      mcp: () => ({ running: false, port: 0 }), mcpRelaunch,
    }))
    expect(reg.restart('mcp')).toEqual({ ok: true })
    expect(mcpRelaunch).toHaveBeenCalledTimes(1)
    for (const owner of [hooks, logging, tokenomics, wd]) expect(owner.manualRestart).not.toHaveBeenCalled()
    mcpRelaunch.mockReturnValueOnce({ ok: false, reason: 'busy' } as never)
    expect(reg.restart('mcp')).toEqual({ ok: false, reason: 'busy' })
    // Another row's restart never reaches it.
    reg.restart('hooks')
    expect(mcpRelaunch).toHaveBeenCalledTimes(2)
  })

  it('an id that is not a registered row reaches no owner', () => {
    const { reg, owners } = wired()
    for (const bad of ['pty', '', 'Hooks', 'hooks ', '__proto__', 'constructor', undefined, null, 7, {}, ['hooks']]) {
      expect(reg.restart(bad as never)).toEqual({ ok: false, reason: 'unknown-service' })
    }
    for (const owner of Object.values(owners)) expect(owner.manualRestart).not.toHaveBeenCalled()
  })
})

// 2.1.3-beta.34 (freeze tracking): today's freezes ride the same snapshot,
// on betas only (main's source gives none on a stable build).
describe('service registry: today\'s freezes', () => {
  const F = { at: 1_000, ms: 6_000, kind: 'main' as const, what: 'ipc session:save', report: 'r' }
  it('a list is carried as it is; none, an empty one or a source that throws leaves it out, and the rows still arrive', () => {
    expect(createServiceRegistry(sources({ freezes: () => [F] })).snapshot().freezes).toEqual([F])
    expect('freezes' in createServiceRegistry(sources()).snapshot()).toBe(false)
    expect('freezes' in createServiceRegistry(sources({ freezes: () => [] })).snapshot()).toBe(false)
    const thrown = createServiceRegistry(sources({ freezes: () => { throw new Error('x') } })).snapshot()
    expect('freezes' in thrown).toBe(false)
    expect(thrown.services.length).toBe(createServiceRegistry(sources()).snapshot().services.length)
  })
})

// 2.1.3-beta.40 (FRZ40 PR 4): the week's causes and what repeats ride the same
// snapshot, on betas only (main's freeze-week.ts gives none on a stable build).
describe('service registry: the week', () => {
  const row = (cause: string) => ({ cause, times: 3, ms: 9_000 })
  it('rows and raised causes are carried; an empty one, none or a source that throws leaves each out, and the rows still arrive', () => {
    const both = createServiceRegistry(sources({ week: () => ({ week: [row('a'), row('b')], raise: ['a'] }) })).snapshot()
    expect(both.week).toEqual([row('a'), row('b')])
    expect(both.raise).toEqual(['a'])
    const quiet = createServiceRegistry(sources({ week: () => ({ week: [row('a')], raise: [] }) })).snapshot()
    expect(quiet.week).toEqual([row('a')])
    expect('raise' in quiet).toBe(false)
    // Until the week's files were read whole at the start, the snapshot does not say so; after it, it does (a quiet week too).
    expect('weekRead' in both).toBe(false)
    expect('weekRead' in quiet).toBe(false)
    const whole = createServiceRegistry(sources({ week: () => ({ week: [row('a')], raise: [], read: true }) })).snapshot()
    expect(whole.weekRead).toBe(true)
    expect('raise' in whole).toBe(false)
    expect('week' in createServiceRegistry(sources()).snapshot()).toBe(false)
    expect('week' in createServiceRegistry(sources({ week: () => null })).snapshot()).toBe(false)
    expect('week' in createServiceRegistry(sources({ week: () => ({ week: [], raise: [] }) })).snapshot()).toBe(false)
    const thrown = createServiceRegistry(sources({ week: () => { throw new Error('x') } })).snapshot()
    expect('week' in thrown || 'raise' in thrown).toBe(false)
    expect(thrown.services.length).toBe(createServiceRegistry(sources()).snapshot().services.length)
  })

  it('no more than 8 rows and 8 raised causes leave, whatever the source sends', () => {
    const many = Array.from({ length: 12 }, (_, i) => row(`c${i}`))
    const snap = createServiceRegistry(sources({ week: () => ({ week: many, raise: many.map((r) => r.cause) }) })).snapshot()
    expect(snap.week).toHaveLength(8)
    expect(snap.raise).toHaveLength(8)
  })
})

// 2.1.3-beta.39 (TK1): Tokenomics sleeps while its page is closed, so a row
// with no supervisor is asleep (stopped, on demand) when it is on, and
// stopped for good when it is off.
describe('the Tokenomics row with no worker running (TK1)', () => {
  const tokenomics = (reg: ServiceRegistrySources): ServiceHealth => createServiceRegistry(reg).snapshot().services.find((x) => x.id === 'tokenomics')!

  it('on and asleep: stopped, and on demand', () => {
    const got = tokenomics(sources({ tokenomicsAsleep: () => true }))
    expect(got.state).toBe('stopped')
    expect(got.onDemand).toBe(true)
    expect(got.host).toBe('utility-process')
  })

  it('off, or not started: stopped and not on demand', () => {
    expect(tokenomics(sources({ tokenomicsAsleep: () => false })).onDemand).toBeUndefined()
    expect(tokenomics(sources()).onDemand).toBeUndefined()
  })

  it('a source that throws leaves the row stopped, not on demand, and the others there', () => {
    const reg = createServiceRegistry(sources({ tokenomicsAsleep: () => { throw new Error('boom') } })).snapshot()
    expect(reg.services.map((x) => x.id)).toEqual(ROW_ORDER)
    const got = reg.services.find((x) => x.id === 'tokenomics')!
    expect(got.state).toBe('stopped')
    expect(got.onDemand).toBeUndefined()
  })

  it('only the Tokenomics row is ever on demand when stopped', () => {
    const all = createServiceRegistry(sources({ tokenomicsAsleep: () => true })).snapshot().services
    expect(all.filter((x) => x.onDemand === true).map((x) => x.id)).toEqual(['tokenomics'])
  })

  it('a running worker\'s own row is what is shown, asleep or not', () => {
    const live = { ...row('tokenomics', 'Tokenomics', 'utility-process'), onDemand: true }
    const got = tokenomics(sources({ tokenomics: () => supervised(live), tokenomicsAsleep: () => true }))
    expect(got.state).toBe('listening')
    expect(got.onDemand).toBe(true)
  })

  it('a restart with no worker running is refused, as it was', () => {
    expect(createServiceRegistry(sources({ tokenomicsAsleep: () => true })).restart('tokenomics')).toEqual({ ok: false, reason: 'no-supervisor' })
  })
})
