// What the app log is for (#849): a person reads one file and finds why memory
// grew, why a session was lost and why a start failed, each with one search.
// Three made-up mornings, written by the real logger through the real minute
// reading, marks, helper collector and start door; the person's steps are then
// taken over the text that reached the file.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import { EventEmitter } from 'node:events'

vi.unmock('../../../src/main/debug-logger')

const writes: string[] = []
vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs')
  return {
    ...actual,
    existsSync: () => true,
    mkdirSync: vi.fn(),
    statSync: () => ({ size: 0 }),
    openSync: () => 1,
    createWriteStream: () => ({ write: (chunk: string) => { writes.push(String(chunk)); return true }, end: vi.fn(), on: vi.fn() }),
  }
})

const { logInfo, logWarn } = await import('../../../src/main/debug-logger')
const { setLogNames, forgetLogFacts } = await import('../../../src/main/log-facts')
const { forStart } = await import('../../../src/main/log-scope')
const { createLogMinute } = await import('../../../src/main/log-minute')
const marks = await import('../../../src/main/log-marks')
const { HelperHealthCollector } = await import('../../../src/main/helper-health')

const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
afterAll(() => { for (const s of spies) s.mockRestore() })
// The stream's opening writes a line of its own.
beforeAll(() => { logInfo('[t] opened') })

const MINUTE = 60_000
const BOX = { did: 'a1'.repeat(16), name: 'Build box', user: 'dev', host: 'build.example.test', port: 22 }

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-21T09:00:00Z') })
  forgetLogFacts()
  setLogNames({ machines: () => [BOX], accounts: () => [] })
  marks._resetLogMarksForTest()
  writes.length = 0
})
afterEach(() => { vi.useRealTimers() })

/** The file as a person opens it, and one search of it. */
const file = () => writes.join('').split('\n').filter(Boolean)
const search = (word: string) => file().filter((l) => l.includes(word))
const textOf = (line: string) => line.slice(line.indexOf('] [', 1) + 2).replace(/^\[\w+\] /, '').split(' | ')[0]

describe('a slow growth: the window keeps memory each time the displays go from 3 to 1', () => {
  it('the minute lines alone name the process, the two steps and the one thing that happened at both', async () => {
    let held = 604
    const size = { width: 2560, height: 1440 }
    let displays = [1, 2, 3].map(() => ({ size, scaleFactor: 1 }))
    let agents = 0
    const power = new EventEmitter()
    marks.watchDisplays(() => displays)
    marks.watchLock(power)
    marks.noteWindowState('front')
    const proc = (pid: number, type: string, mb: number) => ({ pid, type, creationTime: 1, cpu: { cumulativeCPUUsage: 0 }, memory: { workingSetSize: mb * 1024 + 20_000, privateBytes: mb * 1024 } })
    const minute = createLogMinute({
      metrics: () => [proc(1, 'Browser', 301), proc(2, 'Tab', held), proc(3, 'GPU', 212)],
      ownPrivateKb: async () => null,
      heapBytes: () => 118 * 1_048_576,
      workers: () => undefined,
      counts: () => ({ sessions: 5, terminals: 5, agents, workflows: 0 }),
      startedAt: Date.now(),
      clock: () => 0,
    })
    minute.start()
    const pass = () => vi.advanceTimersByTimeAsync(MINUTE)
    const screens = async (n: number) => {
      const fewer = n < displays.length
      displays = displays.slice(0, 0).concat(Array.from({ length: n }, () => ({ size, scaleFactor: 1 })))
      marks.noteDisplayEvent()
      if (fewer) held += 181
      await vi.advanceTimersByTimeAsync(2_000)
    }
    await pass()
    agents = 3
    marks.noteWindowMark('paste', 2)
    await pass()
    agents = 0
    power.emit('lock-screen')
    await pass()
    await screens(1)
    await pass()
    await screens(3)
    power.emit('unlock-screen')
    await pass()
    marks.noteWindowMark('page', 'machines')
    await pass()
    await screens(1)
    await pass()
    await screens(3)
    await pass()
    minute.stop()

    // 1. only the minute lines; 2. which process grows; 3. where it steps up and stays; 4. what happened there.
    const minutes = search('[minute]').map(textOf)
    const figure = (line: string, word: string) => Number(new RegExp(`${word}=(\\d+)/`).exec(line)![1])
    for (const word of ['main', 'gpu']) expect(new Set(minutes.map((l) => figure(l, word))).size, word).toBe(1)
    const steps = minutes.filter((l, i) => i > 0 && figure(l, 'window') - figure(minutes[i - 1], 'window') > 100)
    expect(steps).toHaveLength(2)
    const happened = (line: string) => /since: ([^;]*)/.exec(line)![1].split(', ')
    for (const line of steps) expect(happened(line)).toContain('display 3 to 1')
    expect(minutes.filter((l) => happened(l).includes('display 3 to 1'))).toEqual(steps)
    expect(figure(minutes.at(-1)!, 'window') - figure(minutes[0], 'window')).toBe(362)
  })
})

describe('a lost connection: a machine\'s sessions went quiet in the night', () => {
  it('one search of the machine\'s name tells what happened, in order, and that the helper ran on', async () => {
    let closed = false
    const lost = new Map<string, number>()
    const history = { cpu: Array(30).fill(40), mem: Array(30).fill(63 * 1_048_576) }
    const reply = { t: 'health.report', re: 2, version: '0.5.0', up: 3_600, started: 1_765_190_000_000, held: 1, cpu: 40, mem: 63 * 1_048_576, errors: 0, history }
    const link = () => ({ machine: BOX.did, holder: { session: 'h1', started: 1 }, health: true, isClosed: false, readHealth: async () => ({ reply, size: JSON.stringify(reply).length }) })
    let links = [link()]
    const helpers = new HelperHealthCollector({ links: () => (closed ? [] : links), givenUp: () => lost, log: logWarn, note: logInfo })
    const pass = async (minutes: number) => {
      for (let i = 0; i < minutes; i++) { await vi.advanceTimersByTimeAsync(MINUTE); await helpers.read(false) }
    }
    await helpers.read(false)
    closed = true
    logWarn(`[remote-helper] ${BOX.did}: the link to this machine is not back yet (timed out)`)
    await pass(4)
    lost.set(BOX.did, Date.now())
    await pass(8)
    closed = false
    links = [link()]
    await pass(1)

    const story = search('machine="Build box"').map(textOf)
    expect(story.map((l) => l.replace(BOX.did, 'M'))).toEqual([
      '[helper-health] M: first report, 1 held, 0.4% CPU, 63 MB, up 1h 0m, errors 0, helper 0.5.0',
      '[remote-helper] M: the link to this machine is not back yet (timed out)',
      '[helper-health] M: link given up',
      expect.stringMatching(/^\[helper-health\] M: 13 min without a link: CPU (0\.4 ){12}0\.4, memory (63 ){12}63 MB$/),
      '[helper-health] M: 1 held, 0.4% CPU, 63 MB, up 1h 0m, errors 0, helper 0.5.0',
    ])
  })
})

describe('a failed start: the second start of a config did not run', () => {
  // The line is the one pty:spawn writes for a start that throws (log-scope.test.ts drives that door itself).
  it('one search of the config\'s name shows both starts, which failed and why', async () => {
    const TAB = 'c'.repeat(24)
    await forStart(TAB, { config: 'Nightly' }, async () => { logInfo(`[pty] ${TAB}: started`) })
    logInfo('[update] looked for a newer version')
    await forStart(TAB, { config: 'Nightly' }, async () => {
      marks.noteStartFailed(TAB, 'the start failed', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }))
    })

    const found = search('config=Nightly')
    expect(found.map((l) => [/\[(INFO|ERROR)\]/.exec(l)![1], / start=(\d+)/.exec(l)![1]])).toEqual([['INFO', '1'], ['ERROR', '2']])
    expect(found[1]).toContain('the session did not start: the start failed (ENOENT)')
    expect(found[1]).toContain(`session=${TAB.slice(0, 8)}`)
  })
})
