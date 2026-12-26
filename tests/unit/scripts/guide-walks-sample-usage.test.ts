/**
 * [host] The Services walk's sample figures of the app's processes
 * (scripts/guide-walks/running/services.cjs): read by the app's own grouping
 * they are a few percent and a few hundred MB that add up, they are put where
 * the app reads its processes, and a run that did not take them fails. The
 * same run leaves the recording machine's own troubles out of what the window
 * reads of the services: asked or pushed, no stall, no freeze, no hang and
 * nothing this week.
 *
 * Nothing is started: the text the main process would run is run here with a
 * made-up Electron.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { groupAppUsage, type AppMetric } from '../../../src/main/services/app-usage'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const hook = createRequire(join(WALKS, 'record.cjs'))('./running/services.cjs') as {
  (given: { main: (body: string) => Promise<unknown> }): Promise<void>
  SHARES: Record<string, { cpu: number; mb: number }>
  sampled: (list: AppMetric[], seconds: number, shares: Record<string, { cpu: number; mb: number }>) => AppMetric[]
}
const proc = (pid: number, type: string): AppMetric => ({ pid, type, creationTime: 1, cpu: { cumulativeCPUUsage: 40 }, memory: { workingSetSize: 900_000 } })
const LIST = [proc(1, 'Browser'), proc(2, 'Tab'), proc(3, 'GPU'), proc(4, 'Utility'), proc(5, 'Tab')]
const MB = 1024 * 1024

/** What a slow recording machine would have the window read. */
const noisy = () => ({
  capturedAt: 5,
  services: [{ id: 'logging', mainLoopStallsLastMin: 2, childLoopStallsLastMin: 1, eventsTotal: 7 }],
  week: [{ cause: 'readFileSync', times: 1, ms: 900 }],
  weekTotal: { times: 1, ms: 900 },
  freezes: [{ at: 1, ms: 900, kind: 'main', report: 'r' }],
  hang: { fromMs: 1, ms: 2, drives: [], text: 't', report: 'r' },
  outOfStep: ['s1'],
})
const QUIET = { capturedAt: 5, services: [{ id: 'logging', mainLoopStallsLastMin: 0, childLoopStallsLastMin: 0, eventsTotal: 7 }], weekTotal: { times: 0, ms: 0 } }

/** The little of Electron's main process the hook reaches: the app's processes, the handler table and one window. */
function madeUpMain() {
  const pushed: unknown[][] = []
  const handlers = new Map<string, (event: unknown) => unknown>([['serviceHealth:get', async () => noisy()]])
  const contents = { send: (...args: unknown[]) => { pushed.push(args) } }
  const electron = { app: { getAppMetrics: () => LIST }, ipcMain: { _invokeHandlers: handlers }, BrowserWindow: { getAllWindows: () => [{ webContents: contents }] } }
  return { electron, handlers, contents, pushed }
}

/** Runs what the hook sends to the main process, as the inspector runs it: the body of an async function with `require`. */
async function runSent(electron: unknown): Promise<unknown> {
  let sent = ''
  await hook({ main: async (body) => { sent = body; return 'given' } })
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (require: (name: string) => unknown) => Promise<unknown>
  return new AsyncFunction('require', sent)((name) => { expect(name).toBe('electron'); return electron })
}

describe('the Services walk\'s sample figures', () => {
  it('read by the app\'s own grouping are a few percent and a few hundred MB, sums that add up', () => {
    const use = groupAppUsage(hook.sampled(LIST, 10, hook.SHARES), hook.sampled(LIST, 10.4, hook.SHARES), 400, 1)
    expect(use.main).toEqual({ cpu: 90, mem: 186 * MB })
    expect(use.window).toEqual({ cpu: 160, mem: 248 * MB })
    expect(use.gpu).toEqual({ cpu: 70, mem: 132 * MB })
  })

  it('are put where the app reads its processes, in the main process', async () => {
    const m = madeUpMain()
    await expect(runSent(m.electron)).resolves.toBe('given')
    expect(m.electron.app.getAppMetrics().map((p) => p.memory.workingSetSize)).toEqual([186 * 1024, 248 * 1024, 132 * 1024, 0, 0])
  })

  it('come with a quiet app: what the window asks for or is pushed holds no stall, no freeze and nothing this week', async () => {
    const m = madeUpMain()
    await runSent(m.electron)
    // At once, for what the window read before the figures were given.
    expect(m.pushed).toEqual([['serviceHealth:update', QUIET]])
    expect(await m.handlers.get('serviceHealth:get')!({})).toEqual(QUIET)
    m.contents.send('serviceHealth:update', noisy())
    expect(m.pushed.at(-1)).toEqual(['serviceHealth:update', QUIET])
    // Every other push goes out as it was.
    m.contents.send('pty:data:s1', 'words')
    expect(m.pushed.at(-1)).toEqual(['pty:data:s1', 'words'])
  })

  it('a main process that gives no picture of the services fails the walk', async () => {
    const m = madeUpMain()
    m.handlers.clear()
    await expect(runSent(m.electron)).resolves.toContain('serviceHealth:get')
  })

  it('that were not taken fail the walk', async () => {
    await expect(hook({ main: async () => undefined })).rejects.toThrow(/not given/)
  })
})
