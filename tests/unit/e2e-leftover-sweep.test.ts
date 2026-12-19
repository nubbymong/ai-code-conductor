/**
 * 2.1.3-beta.40, lane INPUTNET40: which programs a test's sweep ends
 * (tests/e2e/helpers/leftover-sweep.ts, which imports no Playwright and is read
 * here with stand-in process tables: no process is started).
 *
 * CI run 50511914191, job Paste e2e (ubuntu-latest), step 'Run the crash resume
 * check': all three tests passed and the step went red with 'Worker teardown
 * timeout of 30000ms exceeded'. In the third test the vision browser (pid 9848)
 * had started a program of its own, '[chrome]' (9979), with two 'cat' programs
 * under it (9983, 9984). The sweep knew a leftover by its command line only, so
 * it ended 9848 and its renderers and missed those three, which held the app's
 * output open. The rows below are the ones the end's own reading printed for
 * that test (its lines 'its parent is gone: ...'): the command lines are the
 * log's, cut after the flags the sweep reads, with its <repo>, <data> and <home>
 * for the paths. The rows of the test runner's own chain and of an earlier app
 * are made up for these tests (the log has no line for them), and say so.
 */
import { describe, expect, it } from 'vitest'
import {
  SWEEP_ROUNDS,
  identityOf,
  parseSweepRows,
  pickLeftovers,
  runSweep,
  sameProcess,
  type Identity,
  type SweepIo,
  type SweepRow,
} from '../e2e/helpers/leftover-sweep'

const DATA = '<data>'
const DIST = '<repo>/node_modules/electron/dist'
const PORT = 9322
// The specs' own test of a leftover by its command line (crash-keepers.spec.ts, paste-unix.spec.ts).
const visionBrowserOfThisPort = (args: string): boolean =>
  new RegExp(`--remote-debugging-port=${PORT}(?![0-9])`).test(args) && new RegExp(`(?:chrome|edge)-debug-${PORT}(?![0-9])`).test(args)
const ours = (args: string): boolean => args.includes(DATA) || args.includes(DIST) || visionBrowserOfThisPort(args)

const row = (pid: number, ppid: number, started: string, args: string, stat = 'S'): SweepRow => ({ pid, ppid, at: Date.parse(`2026-12-19T${started}.000Z`), stat, args })

const CHROME = '/opt/google/chrome/chrome'
const CHROME_FLAGS = '--crashpad-handler-pid=9855 --enable-crash-reporter=, --noerrdialogs --user-data-dir=/tmp/chrome-debug-9322 --change-stack-guard-on-fork=enable'
const ELECTRON_FLAGS = `--no-sandbox --disable-dev-shm-usage --user-data-dir=${DATA}/electron-userdata`

/** The rows of the third test of the crash resume check, as the end's reading printed them (run 50511914191). */
const REAL: SweepRow[] = [
  row(9051, 1, '16:39:09', `${DIST}/electron --type=utility --utility-sub-type=network.mojom.NetworkService --lang=en-US ${ELECTRON_FLAGS}`),
  row(9082, 1, '16:39:09', `${DIST}/electron --type=renderer --enable-crash-reporter=71845ff7 ${ELECTRON_FLAGS} --app-path=<repo>/out/main`),
  row(9103, 1, '16:39:09', `${DIST}/electron --type=utility --utility-sub-type=node.mojom.NodeService --lang=en-US ${ELECTRON_FLAGS}`),
  row(9104, 1, '16:39:09', `${DIST}/electron --type=utility --utility-sub-type=node.mojom.NodeService --lang=en-US ${ELECTRON_FLAGS}`),
  row(9152, 1, '16:39:10', `${DIST}/electron --type=gpu-process ${ELECTRON_FLAGS}`),
  row(9195, 1, '16:39:11', '/bin/sh -c claude auth status'),
  row(9196, 9195, '16:39:11', 'sleep 3600'),
  row(9229, 1, '16:39:11', '/bin/sh -c claude auth status'),
  row(9230, 9229, '16:39:11', 'sleep 3600'),
  row(9848, 1, '16:39:28', `${CHROME} --remote-debugging-port=9322 --remote-debugging-address=127.0.0.1 --user-data-dir=/tmp/chrome-debug-9322 --no-first-run --no-default-browser-check --headless=new --disable-gpu`),
  row(9852, 9848, '16:39:28', 'cat'),
  row(9853, 9848, '16:39:28', 'cat'),
  row(9855, 1, '16:39:28', '/opt/google/chrome/chrome_crashpad_handler --monitor-self --monitor-self-annotation=ptype=crashpad-handler --database=<home>/.config/google-chrome/Crash Reports'),
  row(9857, 1, '16:39:28', '/opt/google/chrome/chrome_crashpad_handler --no-periodic-tasks --monitor-self-annotation=ptype=crashpad-handler --database=<home>/.config/google-chrome/Crash Reports'),
  row(9863, 9848, '16:39:28', `${CHROME} --type=zygote --no-zygote-sandbox --headless=new ${CHROME_FLAGS}`),
  row(9864, 9848, '16:39:28', `${CHROME} --type=zygote --headless=new ${CHROME_FLAGS}`),
  row(9866, 9864, '16:39:28', `${CHROME} --type=zygote --headless=new ${CHROME_FLAGS}`),
  row(9889, 9863, '16:39:28', `${CHROME} --type=gpu-process --gpu-recent-crash-count=0 --headless=new ${CHROME_FLAGS}`),
  row(9891, 9848, '16:39:28', `${CHROME} --type=utility --utility-sub-type=network.mojom.NetworkService --lang=en-US --service-sandbox-type=none ${CHROME_FLAGS}`),
  row(9892, 9889, '16:39:28', `${CHROME} --type=broker`),
  row(9903, 9866, '16:39:28', `${CHROME} --type=utility --utility-sub-type=storage.mojom.StorageService --service-sandbox-type=utility ${CHROME_FLAGS}`),
  row(9928, 9866, '16:39:28', `${CHROME} --type=renderer --top-chrome-webui ${CHROME_FLAGS} --remote-debugging-port=9322 --ozone-platform=headless`),
  row(9937, 9866, '16:39:28', `${CHROME} --type=renderer ${CHROME_FLAGS} --remote-debugging-port=9322 --ozone-platform=headless`),
  row(9940, 9866, '16:39:28', `${CHROME} --type=renderer ${CHROME_FLAGS} --ntp-process --remote-debugging-port=9322 --ozone-platform=headless`),
  row(9967, 9866, '16:39:29', `${CHROME} --type=renderer ${CHROME_FLAGS} --remote-debugging-port=9322 --ozone-platform=headless`),
  row(9979, 9848, '16:39:31', '[chrome]'),
  row(9983, 9979, '16:39:31', 'cat'),
  row(9984, 9979, '16:39:31', 'cat'),
]

/** MADE UP (the log has no line for them): the test runner and what is above it, and an app from an earlier run. */
const RUNNER = 7000
const MADE_UP: SweepRow[] = [
  row(6850, 1, '16:30:00', 'bash -e /home/runner/work/_temp/step.sh'),
  row(6880, 6850, '16:30:00', 'xvfb-run -a --server-args=-screen 0 1920x1080x24 npx playwright test tests/e2e/crash-keepers.spec.ts'),
  row(6890, 6880, '16:30:01', 'node <repo>/node_modules/playwright/cli.js test tests/e2e/crash-keepers.spec.ts'),
  row(RUNNER, 6890, '16:38:50', 'node <repo>/node_modules/playwright/lib/common/process.js'),
  row(7100, RUNNER, '16:39:50', 'ps -A -ww -o pid= -o ppid= -o stat= -o lstart= -o args='),
  // A developer's own app of this checkout, running before the test's first start, its sleep, and a program it started during the test.
  row(4000, 1, '16:30:10', `${DIST}/electron --type=zygote ${ELECTRON_FLAGS}`),
  row(4001, 4000, '16:30:11', 'sleep 3600'),
  row(4100, 4000, '16:39:20', 'sleep 5'),
]
const ALL: SweepRow[] = [...MADE_UP, ...REAL]
/** What ran before the test's first start: the runner's chain and the earlier app, not the app of this test. */
const BEFORE: Identity[] = [...MADE_UP.filter((r) => r.pid !== 7100 && r.pid !== 4100), row(1, 0, '16:00:00', 'init')].map(identityOf)
const SELF = RUNNER

const OLD_RULE = [9051, 9082, 9103, 9104, 9152, 9848, 9928, 9937, 9940, 9967]
const pidsOf = (rows: readonly SweepRow[]): number[] => rows.map((r) => r.pid)

describe('parseSweepRows', () => {
  it('reads pid, parent, state, start and the whole command line of each ps line', () => {
    const text = [
      ' 9848     1 Ssl  Sat Dec 19 16:39:28 2026 /opt/google/chrome/chrome --remote-debugging-port=9322 --user-data-dir=/tmp/chrome-debug-9322',
      ' 9979  9848 S    Sat Dec  5 06:09:01 2026 [chrome]',
      '   12     2 Z    Sat Dec 19 16:39:28 2026 [kworker] <defunct>',
      'not a process line',
      '',
    ].join('\n')
    expect(parseSweepRows(text)).toEqual([
      { pid: 9848, ppid: 1, stat: 'Ssl', at: Date.parse('Sat Dec 19 16:39:28 2026'), args: '/opt/google/chrome/chrome --remote-debugging-port=9322 --user-data-dir=/tmp/chrome-debug-9322' },
      { pid: 9979, ppid: 9848, stat: 'S', at: Date.parse('Sat Dec 5 06:09:01 2026'), args: '[chrome]' },
      { pid: 12, ppid: 2, stat: 'Z', at: Date.parse('Sat Dec 19 16:39:28 2026'), args: '[kworker] <defunct>' },
    ])
  })
})

describe('sameProcess: a program is known by its pid and its start, never by its command line', () => {
  it('the same pid started in the same second, or one second apart (ps rounds a start to whole seconds), is the same program', () => {
    expect(sameProcess({ pid: 9848, at: 1_000_000 }, { pid: 9848, at: 1_000_000 })).toBe(true)
    expect(sameProcess({ pid: 9848, at: 1_000_000 }, { pid: 9848, at: 1_001_000 })).toBe(true)
  })
  it('the same pid started at another time is another program that was given the id', () => {
    expect(sameProcess({ pid: 9848, at: 1_000_000 }, { pid: 9848, at: 1_000_000 + 3_600_000 })).toBe(false)
  })
  it('another pid is another program, and a start that is not known is read by the pid alone', () => {
    expect(sameProcess({ pid: 9848, at: 1_000_000 }, { pid: 9849, at: 1_000_000 })).toBe(false)
    expect(sameProcess({ pid: 9848, at: 0 }, { pid: 9848, at: 1_000_000 })).toBe(true)
  })
})

describe('pickLeftovers: the rows of run 50511914191 (the crash resume check, third test)', () => {
  it('the sweep as it was knew these by their command line: the browser, its renderers and the app\'s own', () => {
    expect(pidsOf(REAL.filter((r) => ours(r.args)))).toEqual(OLD_RULE)
  })

  it('takes those, and every program under one of them: 9979 and its two cat programs among them', () => {
    const taken = pidsOf(pickLeftovers(ALL, { self: SELF, ours, before: BEFORE }))
    for (const pid of [9979, 9983, 9984]) expect(taken, `pid ${pid}`).toContain(pid)
    for (const pid of OLD_RULE) expect(taken, `pid ${pid}`).toContain(pid)
    expect(taken).toEqual([...OLD_RULE, 9852, 9853, 9863, 9864, 9866, 9889, 9891, 9892, 9903, 9979, 9983, 9984].sort((a, b) => ALL.findIndex((r) => r.pid === a) - ALL.findIndex((r) => r.pid === b)))
  })

  it('leaves what is neither known nor under a known one: the sh and sleep whose parent is gone, the crash reporters, the runner, the earlier app', () => {
    const taken = pidsOf(pickLeftovers(ALL, { self: SELF, ours, before: BEFORE }))
    for (const pid of [9195, 9196, 9229, 9230, 9855, 9857, ...MADE_UP.map((r) => r.pid)]) expect(taken, `pid ${pid}`).not.toContain(pid)
  })
})

describe('pickLeftovers: what is never taken', () => {
  const pick = (rows: SweepRow[], before: Identity[] = [], self = SELF) => pidsOf(pickLeftovers(rows, { self, ours, before }))

  it('the test runner itself and everything above it, even when its command line is a known one', () => {
    const rows = [
      row(10, 1, '10:00:00', `launcher ${DATA}/x`),
      row(20, 10, '10:00:01', `${DIST}/electron wrapper ${DATA}/y`),
      row(30, 20, '10:00:02', `node worker ${DATA}/z`),
      row(31, 20, '10:00:02', `sibling of the worker ${DATA}/w`),
    ]
    expect(pick(rows, [], 30)).toEqual([31])
  })

  it('pid 1 and the ones below it', () => {
    expect(pick([row(1, 0, '10:00:00', `init ${DATA}`), row(0, 0, '10:00:00', `kernel ${DATA}`), row(5, 1, '10:00:01', `x ${DATA}`)], [], 999)).toEqual([5])
  })

  it('a program that ran before the first start, and nothing under it, though it carries a known command line', () => {
    const rows = [
      row(40, 1, '09:00:00', `${DIST}/electron --type=zygote`),
      row(41, 40, '09:00:01', 'sleep 3600'),
      row(42, 40, '10:00:05', 'sleep 5'),
      row(50, 1, '10:00:10', `${DIST}/electron --type=zygote`),
      row(51, 50, '10:00:11', 'sleep 3600'),
    ]
    expect(pick(rows, [identityOf(rows[0]), identityOf(rows[1])], 999)).toEqual([50, 51])
  })

  it('a program whose pid was given to another one is not the one that ran before', () => {
    const rows = [row(40, 1, '10:00:05', `${DIST}/electron --type=zygote`)]
    expect(pick(rows, [{ pid: 40, at: Date.parse('2026-12-19T09:00:00.000Z') }], 999)).toEqual([40])
  })

  it('a zombie, which runs nothing and holds nothing', () => {
    const rows = [row(60, 1, '10:00:00', `${DIST}/electron --type=zygote`), row(61, 60, '10:00:00', '[sleep] <defunct>', 'Z'), row(62, 60, '10:00:00', 'sleep 9')]
    expect(pick(rows, [], 999)).toEqual([60, 62])
  })

  it('a child listed under a parent that started after it: the parent is another program with the id of the old one', () => {
    const rows = [row(70, 1, '10:00:10', `${DIST}/electron --type=zygote`), row(71, 70, '10:00:00', 'sleep 9')]
    expect(pick(rows, [], 999)).toEqual([70])
  })

  it('a ring in the parent ids ends, and each program is taken once', () => {
    const rows = [row(80, 81, '10:00:00', `${DIST}/electron a`), row(81, 80, '10:00:00', 'b'), row(82, 82, '10:00:00', 'self-parent'), row(83, 80, '10:00:00', 'c')]
    expect(pick(rows, [], 999)).toEqual([80, 81, 83])
    // The runner in a ring with its own parent: the walk up from it ends too.
    const ringAbove = [row(90, 91, '10:00:00', `runner ${DATA}`), row(91, 90, '10:00:00', `above ${DATA}`), row(92, 91, '10:00:00', `other ${DATA}`)]
    expect(pick(ringAbove, [], 90)).toEqual([92])
  })
})

/** A table of processes the sweep reads and signals; a signal acts as the system's does (a kill hands the program's children to pid 1). */
class Table {
  rows: SweepRow[]
  signals: Array<{ pid: number; signal: string }> = []
  /** What a program does the moment it is stopped: a start that was already on its way (a fork in flight) still lands, or the program changes. */
  onStop?: (r: SweepRow, table: Table) => void
  /** What the end of a program takes with it (a cat that reads the end of its input). */
  onKill?: (pid: number, table: Table) => void
  refuse = new Set<number>()
  constructor(rows: readonly SweepRow[]) { this.rows = rows.map((r) => ({ ...r })) }
  io: SweepIo = {
    look: () => this.rows.map((r) => ({ ...r })),
    signal: (pid, signal) => {
      this.signals.push({ pid, signal })
      const r = this.rows.find((x) => x.pid === pid)
      if (!r) throw Object.assign(new Error('no such process'), { code: 'ESRCH' })
      if (signal === 'SIGKILL' && this.refuse.has(pid)) throw Object.assign(new Error('not permitted'), { code: 'EPERM' })
      if (signal === 'SIGSTOP') { this.onStop?.(r, this); r.stat = 'T'; return }
      this.rows = this.rows.filter((x) => x.pid !== pid)
      for (const c of this.rows) if (c.ppid === pid) c.ppid = 1
      this.onKill?.(pid, this)
    },
    sleep: async () => undefined,
  }
  of = { self: SELF, ours, before: BEFORE }
  pids = (): number[] => this.rows.map((r) => r.pid)
  firstKill = (): number => this.signals.findIndex((s) => s.signal === 'SIGKILL')
}

describe('runSweep: look, stop, look again, at most three rounds, then say what is left', () => {
  it('ends the programs of the real rows, the browser\'s own start included, and leaves the rest running', async () => {
    const t = new Table(ALL)
    const out = await runSweep(t.io, t.of)
    expect(pidsOf(out.found)).toEqual(pidsOf(pickLeftovers(ALL, t.of)))
    expect(pidsOf(out.under)).toEqual([9852, 9853, 9863, 9864, 9866, 9889, 9891, 9892, 9903, 9979, 9983, 9984])
    expect(out.refused).toEqual([])
    expect(out.after).toEqual([])
    expect(t.pids()).toEqual([...MADE_UP.map((r) => r.pid), 9195, 9196, 9229, 9230, 9855, 9857])
  })

  it('stops every program before it ends any, so a parent that is ended first drops none of its children out of the list', async () => {
    const t = new Table(ALL)
    await runSweep(t.io, t.of)
    const kills = t.signals.filter((s) => s.signal === 'SIGKILL').map((s) => s.pid)
    expect(t.firstKill()).toBeGreaterThan(-1)
    expect(t.signals.slice(0, t.firstKill()).every((s) => s.signal === 'SIGSTOP')).toBe(true)
    // 9848 is listed before the programs under it, so it is ended first, and the table hands its children to pid 1 at that moment.
    expect(kills.indexOf(9848)).toBeLessThan(kills.indexOf(9979))
    expect(kills).toEqual(expect.arrayContaining([9979, 9983, 9984]))
    expect(t.pids()).not.toContain(9983)
  })

  it('sees a program started in the moment of the stop by a second look, and ends it with the rest', async () => {
    const t = new Table(ALL)
    t.onStop = (r, table) => { if (r.pid === 9848) table.rows.push(row(9990, 9848, '16:39:52', '[chrome]')) }
    const out = await runSweep(t.io, t.of)
    expect(pidsOf(out.found)).toContain(9990)
    expect(t.pids()).not.toContain(9990)
    expect(out.rounds).toBe(2)
    expect(out.after).toEqual([])
  })

  it('ends a program by its pid and start even when its command line changed between the look and the end (a start script becoming the browser)', async () => {
    const t = new Table(ALL)
    t.onStop = (r) => { if (r.pid === 9848) r.args = '/opt/google/chrome/chrome-became --headless' }
    const out = await runSweep(t.io, t.of)
    expect(t.signals).toContainEqual({ pid: 9848, signal: 'SIGKILL' })
    expect(t.pids()).not.toContain(9848)
    expect(out.after).toEqual([])
  })

  it('does not end a pid that was given to another program between the look and the end', async () => {
    const t = new Table(ALL)
    t.onStop = (r, table) => { if (r.pid === 9979) table.rows = table.rows.map((x) => (x.pid === 9979 ? row(9979, 1, '17:50:00', 'an unrelated program') : x)) }
    await runSweep(t.io, t.of)
    expect(t.signals).not.toContainEqual({ pid: 9979, signal: 'SIGKILL' })
    expect(t.pids()).toContain(9979)
  })

  it('takes no more than three rounds when each stop starts one more program, and says what it could not end', async () => {
    const t = new Table(ALL)
    let next = 20_000
    t.onStop = (r, table) => { if (r.pid === 9848 || r.pid >= 20_000) table.rows.push(row(next++, r.pid, '16:39:53', `generation ${next}`)) }
    const out = await runSweep(t.io, t.of)
    expect(SWEEP_ROUNDS).toBe(3)
    expect(out.rounds).toBe(3)
    // The 22 of the first look, then the one each of the next two looks showed.
    expect(t.signals.filter((s) => s.signal === 'SIGSTOP')).toHaveLength(22 + 2)
    // The program the third round's stop started was seen by the look before the end, and ended with the rest, though never stopped.
    expect(pidsOf(out.found)).toContain(20_002)
    expect(t.signals).toContainEqual({ pid: 20_002, signal: 'SIGKILL' })
    expect(t.signals).not.toContainEqual({ pid: 20_002, signal: 'SIGSTOP' })
    expect(out.after).toEqual([])
  })

  it('records a refusal of the system and names the program in what is left; an end of one that was already gone is no refusal', async () => {
    const t = new Table(ALL)
    t.refuse.add(9892)
    // The two cat programs read the end of their input once 9979 is ended: when they are signalled they are gone.
    t.onKill = (pid, table) => { if (pid === 9979) table.rows = table.rows.filter((x) => x.pid !== 9983 && x.pid !== 9984) }
    const out = await runSweep(t.io, t.of)
    expect(t.signals).toContainEqual({ pid: 9983, signal: 'SIGKILL' })
    expect(out.refused).toEqual(['9892 EPERM'])
    // Its parent was ended, so nothing is above it any more: it is named because it was taken.
    expect(pidsOf(out.after)).toEqual([9892])
  })

  it('does nothing when nothing is there, after one look', async () => {
    const t = new Table(MADE_UP)
    const out = await runSweep(t.io, t.of)
    expect(out).toEqual({ found: [], under: [], refused: [], after: [], rounds: 0 })
    expect(t.signals).toEqual([])
  })
})
