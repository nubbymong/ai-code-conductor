/**
 * What the hooks service kept in a list of its own is a line of the app log,
 * one line an event (#849): a change of state is said by "[services] hooks:
 * a -> b" (createServiceStateLog, as index.ts wires it), and what that line
 * cannot say (a port, a reason) is one [hooks] line. The logger is the suite's
 * stand-in: every line written is one call of it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { logError, logInfo, logWarn } from '../../../src/main/debug-logger'
import { ServiceSupervisor, type ServiceSupervisorOptions } from '../../../src/main/services/service-supervisor'
import { createServiceStateLog } from '../../../src/main/services/service-registry'
import { FakeChildTransport } from '../../../src/main/services/service-transport'
import { createHooksHost } from '../../../src/main/services/hooks-host-core'
import { IPC } from '../../../src/shared/ipc-channels'

const written = (): string[] => [logInfo, logWarn, logError].flatMap((f) => vi.mocked(f).mock.calls.map((c) => c.map(String).join(' ')))
const clear = (): void => { for (const f of [logInfo, logWarn, logError]) vi.mocked(f).mockClear() }
/** The lines written that are not the state line. */
const own = (): string[] => written().filter((l) => !l.startsWith('[services] '))
const states = (): string[] => written().filter((l) => l.startsWith('[services] '))

interface Kid { t: FakeChildTransport; exit: () => void }
let kids: Kid[] = []
let sup: ServiceSupervisor
let forkThrows = false

function build(over: Partial<ServiceSupervisorOptions> = {}): void {
  const state = createServiceStateLog((line) => logInfo(line))
  sup = new ServiceSupervisor({
    forkChild: () => {
      if (forkThrows) throw new Error('spawn refused')
      let exit = (): void => {}
      const t = new FakeChildTransport()
      kids.push({ t, exit: () => exit() })
      return { transport: t, kill: () => {}, onExit: (cb) => { exit = cb } }
    },
    defaultPort: 0,
    // A supervisor says only that something changed; the picture is read, as index.ts's publisher reads it.
    emit: (channel) => { if (channel === IPC.SERVICE_HEALTH_UPDATE) state(sup.getDiagnosticsSnapshot().services) },
    ...over,
  })
  sup.start()
}
const last = (): Kid => kids[kids.length - 1]
const bound = (): void => last().t.emitToParent({ type: 'bound', port: 19430, pid: 4242 })

beforeEach(() => { vi.useFakeTimers(); kids = []; forkThrows = false; clear() })
afterEach(async () => { vi.useRealTimers(); await sup?.getProxy()?.stop() })

describe('the state line alone', () => {
  it('a start, a crash and the restart after it, and the switch off and on again, add no line of their own', async () => {
    build()
    expect(written()).toEqual(['[services] hooks: unknown -> starting'])
    bound()
    clear()
    last().exit()
    expect(written()).toEqual(['[services] hooks: listening -> crashed'])
    clear()
    vi.advanceTimersByTime(300)
    expect(written()).toEqual(['[services] hooks: crashed -> restarting'])
    bound()
    clear()
    await sup.getProxy()!.stop()
    expect(written()).toEqual(['[services] hooks: listening -> stopped'])
    clear()
    void sup.getProxy()!.start()
    expect(written()).toEqual(['[services] hooks: stopped -> starting'])
  })
})

describe('what the state line cannot say', () => {
  it('the port and process it listens on', () => {
    build()
    clear()
    bound()
    expect(own()).toEqual(['[hooks] bound :19430 pid=4242'])
  })

  it('a port it could not take, with the reason', () => {
    build()
    clear()
    last().t.emitToParent({ type: 'bind-failed', error: 'EADDRINUSE' })
    expect(own()).toEqual(['[hooks] hooks child failed to bind: EADDRINUSE'])
    expect(vi.mocked(logError)).toHaveBeenCalledTimes(1)
  })

  it('a replaced child that could not take it', () => {
    build()
    const first = last()
    first.exit()
    vi.advanceTimersByTime(300)
    clear()
    first.t.emitToParent({ type: 'bind-failed', error: 'EADDRINUSE' })
    expect(written()).toEqual(['[hooks] a replaced hooks child failed to bind: EADDRINUSE'])
  })

  it('a child that could not take it after the switch was turned off', async () => {
    build()
    await sup.getProxy()!.stop()
    clear()
    last().t.emitToParent({ type: 'bind-failed', error: 'EADDRINUSE' })
    expect(written()).toEqual(['[hooks] hooks child failed to bind while turned off: EADDRINUSE'])
  })

  it('a child that could not be forked, with the reason', () => {
    build()
    bound()
    last().exit()
    clear()
    forkThrows = true
    vi.advanceTimersByTime(300)
    expect(own()).toEqual(['[hooks] hooks child could not be forked: spawn refused'])
  })

  it('a child that exits while the switch is off', async () => {
    build()
    bound()
    await sup.getProxy()!.stop()
    clear()
    last().exit()
    expect(written()).toEqual(['[hooks] hooks child exited while turned off; not restarted'])
  })

  it('a restart asked for, the budget given back, and falling open', () => {
    build({ maxRestarts: 1, stableResetMs: 1000 })
    bound()
    clear()
    expect(sup.manualRestart('hooks')).toEqual({ ok: true })
    expect(own()).toEqual(['[hooks] manual restart requested'])
    last().exit()
    vi.advanceTimersByTime(300)
    bound()
    clear()
    vi.advanceTimersByTime(1000)
    expect(written()).toEqual(['[hooks] hooks child stable; restart budget restored'])
    last().exit()
    vi.advanceTimersByTime(300)
    clear()
    // The restart budget is spent: this exit falls open.
    last().exit()
    vi.advanceTimersByTime(5000)
    expect(own()).toEqual(['[hooks] falling open to in-process gateway'])
    expect(vi.mocked(logWarn)).toHaveBeenCalledTimes(1)
  })

  it('what its child sends, at its own level', () => {
    build()
    clear()
    last().t.emitToParent({ type: 'log', entry: { ts: 1, serviceId: 'hooks', level: 'warn', code: 'last-words', message: 'bye' } })
    expect(written()).toEqual(['[hooks] bye'])
    expect(vi.mocked(logWarn)).toHaveBeenCalledTimes(1)
  })

  it('a port the child could not take is sent once: main says it, the child does not say it too', async () => {
    const t = new FakeChildTransport()
    const gateway = {
      start: async () => ({ enabled: false, listening: false, port: null, error: 'EADDRINUSE' }),
      stop: async () => {}, subscribe: () => () => {}, registerSessionWithSecret: () => {}, unregisterSession: () => {},
      metrics: () => ({ inFlight: 0, eventsTotal: 0 }), hasSecret: () => false,
    }
    createHooksHost(t.asHostTransport(), { healthBeat: false, createGateway: () => gateway as never } as never)
    t.post({ type: 'start', port: 19430 })
    await vi.waitFor(() => { expect(t.parentMessages.some((m) => m.type === 'bind-failed')).toBe(true) }, { interval: 1 })
    expect(t.parentMessages.filter((m) => m.type === 'log')).toEqual([])
  })
})
