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
 * it ended 9848 and its renderers and left those three running (whether they
 * held the app's output was not read; ending them did not cure the next run).
 * The rows below are the ones the end's own reading printed for
 * that test (its lines 'its parent is gone: ...'): the command lines are the
 * log's, cut after the flags the sweep reads, with its <repo>, <data> and <home>
 * for the paths. The rows of the test runner's own chain and of an earlier app
 * are made up for these tests (the log has no line for them), and say so.
 *
 * CI run 50515915012 (the same step, once the sweep took what the browser
 * started): still red, and the browser's tree was gone. What survived, in each
 * of the three tests, was two '/bin/sh -c claude auth status' with a
 * 'sleep 3600' under each: the app's own sign-in check, run against the spec's
 * stand-in for claude. The test ends the app with SIGKILL, so nobody ends
 * them; their parent is pid 1; their command lines name neither the data
 * folder, Electron nor the port. They are in the PROCESS GROUP of the app
 * (Playwright starts the app as a group of its own: the group id is the app's
 * pid), which is how the sweep now knows them, whether or not the app itself
 * still runs ('starts'). The log has no group column, so the groups of the
 * rows below are the ones Playwright and the app give, and say so where they
 * are set; the app's own pid is in no line of the log either (made up).
 */
import { describe, expect, it } from 'vitest'
import {
  SWEEP_ROUNDS,
  chooseLeftovers,
  identityOf,
  parseSocketPairs,
  parseSweepRows,
  pickLeftovers,
  readPipeHolders,
  runSweep,
  sameProcess,
  startIdentity,
  type HeldStart,
  type Identity,
  type PickOf,
  type PipeIo,
  type SweepIo,
  type SweepRow,
} from '../e2e/helpers/leftover-sweep'

const DATA = '<data>'
const DIST = '<repo>/node_modules/electron/dist'
const PORT = 9322
// The specs' own test of a leftover by its command line (crash-keepers.spec.ts, paste-unix.spec.ts).
const visionBrowserOfThisPort = (args: string): boolean =>
  new RegExp(`--remote-debugging-port=(?:0|${PORT})(?![0-9])`).test(args) && new RegExp(`(?:chrome|edge)-debug-${PORT}(?![0-9])`).test(args)
const ours = (args: string): boolean => args.includes(DATA) || args.includes(DIST) || visionBrowserOfThisPort(args)

/** A row in a program group of its own (pgid = pid) unless one is given: `ps` lists the group, the log's readings do not. */
const row = (pid: number, ppid: number, started: string, args: string, stat = 'S', pgid = pid): SweepRow => ({ pid, ppid, pgid, at: Date.parse(`2026-12-19T${started}.000Z`), stat, args })

const CHROME = '/opt/google/chrome/chrome'
const CHROME_FLAGS = '--crashpad-handler-pid=9855 --enable-crash-reporter=, --noerrdialogs --user-data-dir=/tmp/chrome-debug-9322 --change-stack-guard-on-fork=enable'
const ELECTRON_FLAGS = `--no-sandbox --disable-dev-shm-usage --user-data-dir=${DATA}/electron-userdata`

/**
 * The program group of each real row. The end's reading has no group column, so these are what Playwright and the app give: the app is a group
 * of its own (its pid is the group id, and everything it starts without a group of its own, the Electron programs and the sign-in check's sh and
 * sleep, is in it); the vision browser is started detached, a group and session of its own, with what it starts in it; the crash reporters
 * detach again. The app's own pid is in no line of the log (it had ended): APP is MADE UP, below the first of its children.
 */
const APP = 9020
const IN_APP = [9051, 9082, 9103, 9104, 9152, 9195, 9196, 9229, 9230]
const IN_BROWSER = [9848, 9852, 9853, 9863, 9864, 9866, 9889, 9891, 9892, 9903, 9928, 9937, 9940, 9967, 9979, 9983, 9984]
const withGroups = (rows: SweepRow[]): SweepRow[] => rows.map((r) => ({ ...r, pgid: IN_APP.includes(r.pid) ? APP : IN_BROWSER.includes(r.pid) ? 9848 : r.pid }))
/** The app's start, as the spec notes it when the app is up: its pid, and the second it started in (made up with the pid: before its first child). */
const STARTS: Identity[] = [{ pid: APP, at: Date.parse('2026-12-19T16:39:08.000Z') }]

/** The rows of the third test of the crash resume check, as the end's reading printed them (run 50511914191). */
const REAL: SweepRow[] = withGroups([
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
])

/** MADE UP (the log has no line for them): the test runner and what is above it, and an app from an earlier run. */
const RUNNER = 7000
const MADE_UP: SweepRow[] = [
  // The runner's chain is one group (the step's shell started it); an earlier app of this checkout is a group of its own.
  row(6850, 1, '16:30:00', 'bash -e /home/runner/work/_temp/step.sh', 'S', 6850),
  row(6880, 6850, '16:30:00', 'xvfb-run -a --server-args=-screen 0 1920x1080x24 npx playwright test tests/e2e/crash-keepers.spec.ts', 'S', 6850),
  row(6890, 6880, '16:30:01', 'node <repo>/node_modules/playwright/cli.js test tests/e2e/crash-keepers.spec.ts', 'S', 6850),
  row(RUNNER, 6890, '16:38:50', 'node <repo>/node_modules/playwright/lib/common/process.js', 'S', 6850),
  row(7100, RUNNER, '16:39:50', 'ps -A -ww -o pid= -o ppid= -o pgid= -o stat= -o lstart= -o args=', 'S', 6850),
  // A developer's own app of this checkout, running before the test's first start, its sleep, and a program it started during the test.
  row(4000, 1, '16:30:10', `${DIST}/electron --type=zygote ${ELECTRON_FLAGS}`),
  row(4001, 4000, '16:30:11', 'sleep 3600', 'S', 4000),
  row(4100, 4000, '16:39:20', 'sleep 5', 'S', 4000),
]
const ALL: SweepRow[] = [...MADE_UP, ...REAL]
/** What ran before the test's first start: the runner's chain and the earlier app, not the app of this test. */
const BEFORE: Identity[] = [...MADE_UP.filter((r) => r.pid !== 7100 && r.pid !== 4100), row(1, 0, '16:00:00', 'init')].map(identityOf)
const SELF = RUNNER

const OLD_RULE = [9051, 9082, 9103, 9104, 9152, 9848, 9928, 9937, 9940, 9967]
const pidsOf = (rows: readonly SweepRow[]): number[] => rows.map((r) => r.pid)

describe('the specs\' rule for a vision browser on a command line', () => {
  it('takes the app\'s start on a port the system gave, by its profile folder, and no other folder\'s', () => {
    expect(visionBrowserOfThisPort(`/opt/google/chrome/chrome --remote-debugging-port=0 --user-data-dir=/tmp/chrome-debug-${PORT}`)).toBe(true)
    expect(visionBrowserOfThisPort(`/opt/google/chrome/chrome --remote-debugging-port=0 --user-data-dir=/tmp/account-web-profile`)).toBe(false)
    expect(visionBrowserOfThisPort(`/opt/google/chrome/chrome --remote-debugging-port=0 --user-data-dir=/tmp/chrome-debug-${PORT}0`)).toBe(false)
  })
})

describe('parseSweepRows', () => {
  it('reads pid, parent, program group, state, start and the whole command line of each ps line', () => {
    const text = [
      ' 9848     1  9848 Ssl  Sat Dec 19 16:39:28 2026 /opt/google/chrome/chrome --remote-debugging-port=9322 --user-data-dir=/tmp/chrome-debug-9322',
      ' 9979  9848  9848 S    Sat Dec  5 06:09:01 2026 [chrome]',
      ' 9195     1  9020 S    Sat Dec 19 16:39:11 2026 /bin/sh -c claude auth status',
      '   12     2     0 Z    Sat Dec 19 16:39:28 2026 [kworker] <defunct>',
      'not a process line',
      '',
    ].join('\n')
    expect(parseSweepRows(text)).toEqual([
      { pid: 9848, ppid: 1, pgid: 9848, stat: 'Ssl', at: Date.parse('Sat Dec 19 16:39:28 2026'), args: '/opt/google/chrome/chrome --remote-debugging-port=9322 --user-data-dir=/tmp/chrome-debug-9322' },
      { pid: 9979, ppid: 9848, pgid: 9848, stat: 'S', at: Date.parse('Sat Dec 5 06:09:01 2026'), args: '[chrome]' },
      { pid: 9195, ppid: 1, pgid: 9020, stat: 'S', at: Date.parse('Sat Dec 19 16:39:11 2026'), args: '/bin/sh -c claude auth status' },
      { pid: 12, ppid: 2, pgid: 0, stat: 'Z', at: Date.parse('Sat Dec 19 16:39:28 2026'), args: '[kworker] <defunct>' },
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

describe('pickLeftovers: the program group of each start of the app (run 50515915012, and the rows above)', () => {
  const taken = (starts: readonly Identity[] | undefined, rows: SweepRow[] = ALL, before: Identity[] = BEFORE) => pidsOf(chooseLeftovers(rows, { self: SELF, ours, before, starts }).taken)
  const grouped = (starts: readonly Identity[] | undefined, rows: SweepRow[] = ALL, before: Identity[] = BEFORE) => pidsOf(chooseLeftovers(rows, { self: SELF, ours, before, starts }).grouped)
  const SIGN_IN_CHECK = [9195, 9196, 9229, 9230]

  it('BEFORE: with no start noted, the two sign-in checks (sh, and the sleep under each) are left running, as the red runs left them', () => {
    expect(taken(undefined)).not.toContain(9195)
    expect(taken([])).toEqual(taken(undefined))
    expect(pidsOf(pickLeftovers(ALL, { self: SELF, ours, before: BEFORE }))).toEqual(taken(undefined))
  })

  it('AFTER: with the app\'s start noted, those four are taken though the app itself has ended (no row for it), and they are what the group added', () => {
    const before = taken(undefined)
    const after = taken(STARTS)
    expect(ALL.some((r) => r.pid === APP)).toBe(false)
    expect(after).toEqual(ALL.filter((r) => before.includes(r.pid) || SIGN_IN_CHECK.includes(r.pid)).map((r) => r.pid))
    expect(grouped(STARTS)).toEqual(SIGN_IN_CHECK)
  })

  it('does not take the crash reporters (a group of their own each), the runner, its chain, or the earlier app, whose group is not a start\'s', () => {
    const after = taken(STARTS)
    for (const pid of [9855, 9857, ...MADE_UP.map((r) => r.pid)]) expect(after, `pid ${pid}`).not.toContain(pid)
  })

  it('the browser\'s own programs are in the browser\'s group, not the app\'s: the group rule alone does not take them, the rule of what runs under a leftover still does', () => {
    const groupOnly = pidsOf(chooseLeftovers(ALL, { self: SELF, ours: () => false, before: BEFORE, starts: STARTS }).taken)
    expect(groupOnly).toEqual([9051, 9082, 9103, 9104, 9152, ...SIGN_IN_CHECK])
    // What neither the command line nor the group names, and only the rule of what runs under one finds: the two cat programs, the browser's own start, its zygotes, broker and helpers.
    const underOnly = taken(STARTS).filter((pid) => !groupOnly.includes(pid) && !ours(ALL.find((r) => r.pid === pid)!.args))
    expect(underOnly).toEqual([9852, 9853, 9863, 9864, 9866, 9889, 9891, 9892, 9903, 9979, 9983, 9984])
  })

  it('each start of a test is a group: the first app and the next one, noted one after the other', () => {
    const rows = [
      row(100, 1, '10:00:01', 'sh -c claude auth status', 'S', 90),
      row(101, 100, '10:00:01', 'sleep 3600', 'S', 90),
      row(200, 1, '10:00:30', 'sh -c claude auth status', 'S', 190),
      row(201, 1, '10:00:31', 'sleep 3600', 'S', 190),
      row(300, 1, '10:00:31', 'sleep 3600', 'S', 290),
    ]
    const first = { pid: 90, at: Date.parse('2026-12-19T10:00:00.000Z') }
    const next = { pid: 190, at: Date.parse('2026-12-19T10:00:29.000Z') }
    expect(taken([first], rows, [])).toEqual([100, 101])
    expect(taken([first, next], rows, [])).toEqual([100, 101, 200, 201])
  })

  it('never a program that started before the app did (a start of a second, from ps\'s rounding, is allowed); a start that is not known is read by the group alone', () => {
    const app = { pid: 90, at: Date.parse('2026-12-19T10:00:10.000Z') }
    const rows = [
      row(100, 1, '10:00:09', 'sleep 1', 'S', 90),
      row(101, 1, '10:00:08', 'sleep 2', 'S', 90),
      row(102, 1, '10:00:10', 'sleep 3', 'S', 90),
    ]
    expect(taken([app], rows, [])).toEqual([100, 102])
    expect(taken([{ pid: 90, at: 0 }], rows, [])).toEqual([100, 101, 102])
  })

  it('never a group id that is now another program\'s (the pid was given again), though a member of the group listed lived on', () => {
    const app = { pid: 90, at: Date.parse('2026-12-19T10:00:10.000Z') }
    const another = [row(90, 1, '12:00:00', 'another leader', 'S', 90), row(91, 90, '12:00:01', 'its child', 'S', 90)]
    expect(taken([app], another, [])).toEqual([])
    // The same app, still listed as the leader of the group: taken with its members.
    const itself = [row(90, 1, '10:00:10', 'electron', 'S', 90), row(91, 90, '10:00:11', 'sleep 5', 'S', 90)]
    expect(taken([app], itself, [])).toEqual([90, 91])
  })

  it('never the test runner\'s own group, nor the group of what is above it, even if a start names it', () => {
    expect(taken([{ pid: 6850, at: 0 }])).not.toContain(7100)
    expect(taken([{ pid: 6850, at: 0 }])).toEqual(taken(undefined))
    // The runner is in group 10 (its launcher's), whose leader is above it; its parent 15 leads group 5 with a program of its own in it.
    const rows = [
      row(10, 1, '10:00:00', 'launcher', 'S', 10),
      row(15, 10, '10:00:01', 'runner parent', 'S', 5),
      row(16, 15, '10:00:02', 'sibling of the runner, in the parent\'s group', 'S', 5),
      row(20, 15, '10:00:03', 'runner', 'S', 10),
      row(21, 20, '10:00:04', 'child of the runner', 'S', 10),
    ]
    for (const start of [10, 5]) expect(pidsOf(chooseLeftovers(rows, { self: 20, ours, before: [], starts: [{ pid: start, at: 0 }] }).taken), `group ${start}`).toEqual([])
  })

  it('never pid 1 or below as a group, a zombie, or a program that ran before the first start', () => {
    const rows = [
      row(100, 1, '10:00:01', 'init child', 'S', 1),
      row(101, 1, '10:00:01', 'kernel child', 'S', 0),
      row(102, 1, '10:00:02', '[sleep] <defunct>', 'Z', 90),
      row(103, 1, '10:00:02', 'sleep 3600', 'S', 90),
      row(104, 1, '10:00:03', 'sleep 3600', 'S', 90),
    ]
    const app = { pid: 90, at: Date.parse('2026-12-19T10:00:00.000Z') }
    expect(taken([{ pid: 1, at: 0 }, { pid: 0, at: 0 }, app], rows, [identityOf(rows[3])])).toEqual([104])
  })

  it('what a program of the group starts in a group of its own is taken as running under it, and is not listed as one of the group', () => {
    const rows = [
      row(100, 1, '10:00:01', 'sh -c claude auth status', 'S', 90),
      row(101, 100, '10:00:02', 'setsid helper', 'S', 101),
      row(102, 101, '10:00:03', 'sleep 3600', 'S', 101),
    ]
    const app = { pid: 90, at: Date.parse('2026-12-19T10:00:00.000Z') }
    const picked = chooseLeftovers(rows, { self: SELF, ours, before: [], starts: [app] })
    expect(pidsOf(picked.taken)).toEqual([100, 101, 102])
    expect(pidsOf(picked.grouped)).toEqual([100])
  })

  // The rows of the third test of run 50515915012, as the end's reading printed them, after the sweep ended the browser and what was under it.
  describe('the rows of run 50515915012, third test (what the red run left)', () => {
    const FLAGS = `--no-sandbox --disable-dev-shm-usage --user-data-dir=${DATA}/electron-userdata`
    const APP2 = 8770
    const RED: SweepRow[] = [
      row(8791, 1, '17:17:18', `${DIST}/electron --type=utility --utility-sub-type=network.mojom.NetworkService --lang=en-US ${FLAGS}`, 'S', APP2),
      row(8819, 1, '17:17:18', `${DIST}/electron --type=renderer --enable-crash-reporter=b93f5328 ${FLAGS} --app-path=<repo>/out/main`, 'S', APP2),
      row(8840, 1, '17:17:18', `${DIST}/electron --type=utility --utility-sub-type=node.mojom.NodeService --lang=en-US ${FLAGS}`, 'S', APP2),
      row(8841, 1, '17:17:18', `${DIST}/electron --type=utility --utility-sub-type=node.mojom.NodeService --lang=en-US ${FLAGS}`, 'S', APP2),
      row(8888, 1, '17:17:19', `${DIST}/electron --type=gpu-process ${FLAGS}`, 'S', APP2),
      row(8930, 1, '17:17:20', '/bin/sh -c claude auth status', 'S', APP2),
      row(8931, 8930, '17:17:20', 'sleep 3600', 'S', APP2),
      row(8966, 1, '17:17:20', '/bin/sh -c claude auth status', 'S', APP2),
      row(8967, 8966, '17:17:20', 'sleep 3600', 'S', APP2),
    ]
    const rows = [...MADE_UP, ...RED]
    const app2 = { pid: APP2, at: Date.parse('2026-12-19T17:17:17.000Z') }
    it('the sweep without the group left the four of the sign-in checks, which hold the app\'s output; with the app\'s start noted it takes them, and the Electron programs it took already', () => {
      expect(taken(undefined, rows)).toEqual([8791, 8819, 8840, 8841, 8888])
      expect(taken([app2], rows)).toEqual([8791, 8819, 8840, 8841, 8888, 8930, 8931, 8966, 8967])
      expect(grouped([app2], rows)).toEqual([8930, 8931, 8966, 8967])
    })
  })
})

describe('startIdentity: a start of the app as the spec notes it', () => {
  it('is the pid and the start the list shows for it; a pid the list does not show is noted by the pid alone', () => {
    expect(startIdentity(9020, [row(9020, 7000, '16:39:08', 'electron')])).toEqual({ pid: 9020, at: Date.parse('2026-12-19T16:39:08.000Z') })
    expect(startIdentity(9021, [row(9020, 7000, '16:39:08', 'electron')])).toEqual({ pid: 9021, at: 0 })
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
  of: PickOf = { self: SELF, ours, before: BEFORE }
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

  it('with the app\'s start noted, also ends the sign-in checks (the app itself had ended), says they were taken for their group, and leaves the rest running', async () => {
    const t = new Table(ALL)
    t.of = { ...t.of, starts: STARTS }
    const out = await runSweep(t.io, t.of)
    expect(pidsOf(out.grouped)).toEqual([9195, 9196, 9229, 9230])
    // Taken for running under another: what neither the command line nor the group names, as before.
    expect(pidsOf(out.under)).toEqual([9852, 9853, 9863, 9864, 9866, 9889, 9891, 9892, 9903, 9979, 9983, 9984])
    expect(pidsOf(out.found)).toEqual(pidsOf(ALL.filter((r) => pidsOf(pickLeftovers(ALL, { ...t.of })).includes(r.pid))))
    expect(out.refused).toEqual([])
    expect(out.after).toEqual([])
    expect(t.pids()).toEqual([...MADE_UP.map((r) => r.pid), 9855, 9857])
  })

  it('sees a program the group starts in the moment of the stop (a fork in flight) by a second look, and ends it with the rest', async () => {
    const t = new Table(ALL)
    t.of = { ...t.of, starts: STARTS }
    t.onStop = (r, table) => { if (r.pid === 9195) table.rows.push(row(9990, 9195, '16:39:52', 'sleep 3600', 'S', APP)) }
    const out = await runSweep(t.io, t.of)
    expect(pidsOf(out.found)).toContain(9990)
    expect(pidsOf(out.grouped)).toContain(9990)
    expect(t.pids()).not.toContain(9990)
    expect(out.rounds).toBe(2)
    expect(out.after).toEqual([])
  })

  it('does not end a program of the group whose pid was given to another between the look and the end', async () => {
    const t = new Table(ALL)
    t.of = { ...t.of, starts: STARTS }
    t.onStop = (r, table) => { if (r.pid === 9196) table.rows = table.rows.map((x) => (x.pid === 9196 ? row(9196, 1, '17:50:00', 'an unrelated program') : x)) }
    await runSweep(t.io, t.of)
    expect(t.signals).not.toContainEqual({ pid: 9196, signal: 'SIGKILL' })
    expect(t.pids()).toContain(9196)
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
    expect(out).toEqual({ found: [], grouped: [], under: [], refused: [], after: [], rounds: 0 })
    expect(t.signals).toEqual([])
  })
})

// ── Who holds the app's pipes (a reading for the run that is still red after the sweep) ─────────────────────────────────────────────────────────
describe('parseSocketPairs: `ss -x` lines, each socket with the one at its other end', () => {
  it('pairs both ways, and leaves out a socket with no peer (a listener) and the lines that are not unix sockets', () => {
    const text = [
      'Netid State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process',
      'u_str ESTAB  0      0      * 24593             * 24594',
      'u_str ESTAB  0      0      * 24594             * 24593',
      'u_str ESTAB  0      0      /run/dbus/system_bus_socket 22134 * 22133',
      'u_str LISTEN 0      4096   /run/systemd/private 17236 * 0',
      'u_dgr UNCONN 0      0      /run/systemd/notify 1234 * 0',
      'tcp   ESTAB  0      0      10.0.0.1:22 10.0.0.2:5555',
      '',
    ].join('\n')
    const pairs = parseSocketPairs(text)
    expect(pairs.get('24593')).toBe('24594')
    expect(pairs.get('24594')).toBe('24593')
    expect(pairs.get('22134')).toBe('22133')
    expect(pairs.has('17236')).toBe(false)
    expect(pairs.has('1234')).toBe(false)
    expect(pairs.size).toBe(4)
  })
})

describe('readPipeHolders: which programs hold the app\'s end of a pipe it was given', () => {
  const stream = (fd: number) => ({ _handle: { fd } })
  // The start as Playwright gives it: stdio 0 ignored, 1 to 4 pipes the runner holds as descriptors 21 to 24.
  const child = (over: Partial<HeldStart> = {}): HeldStart => ({
    pid: 8770, exitCode: null, signalCode: 'SIGKILL', stdio: [null, stream(21), stream(22), stream(23), stream(24)] as never,
    once: () => undefined, removeListener: () => undefined, ...over,
  })
  const RUNNER_ENDS: Record<number, string> = { 21: 'socket:[500]', 22: 'socket:[502]', 23: 'socket:[504]', 24: 'socket:[506]' }
  const SS = ['u_str ESTAB 0 0 * 500 * 501', 'u_str ESTAB 0 0 * 501 * 500', 'u_str ESTAB 0 0 * 502 * 503', 'u_str ESTAB 0 0 * 503 * 502',
    'u_str ESTAB 0 0 * 504 * 505', 'u_str ESTAB 0 0 * 505 * 504', 'u_str ESTAB 0 0 * 506 * 507', 'u_str ESTAB 0 0 * 507 * 506'].join('\n')
  // The rows of the red run's holders (run 50515915012, third test): the sign-in checks' sh and sleep, in the app's group (made up: 8770).
  const ROWS: SweepRow[] = [
    row(7000, 6890, '17:15:50', 'node <repo>/node_modules/playwright/lib/common/process.js', 'S', 6850),
    row(8930, 1, '17:17:20', '/bin/sh -c claude auth status', 'S', 8770),
    row(8931, 8930, '17:17:20', 'sleep 3600', 'S', 8770),
    row(8966, 1, '17:17:20', '/bin/sh -c claude auth status', 'S', 8770),
    row(9100, 1, '17:17:30', `/opt/google/chrome/chrome_crashpad_handler --database=${DATA}/x`, 'S', 9100),
  ]
  const io = (over: Partial<PipeIo> = {}): PipeIo => ({
    closedWithin: async () => false,
    selfLink: (fd) => RUNNER_ENDS[fd],
    sockets: () => ({ text: SS }),
    descriptors: () => [
      { pid: 7000, links: [{ fd: 21, link: 'socket:[500]' }, { fd: 22, link: 'socket:[502]' }, { fd: 23, link: 'socket:[504]' }, { fd: 24, link: 'socket:[506]' }] },
      { pid: 8930, links: [{ fd: 0, link: '/dev/null' }, { fd: 1, link: 'socket:[501]' }, { fd: 2, link: 'socket:[503]' }, { fd: 3, link: 'socket:[505]' }, { fd: 4, link: 'socket:[507]' }] },
      { pid: 8931, links: [{ fd: 3, link: 'socket:[505]' }, { fd: 4, link: 'socket:[507]' }] },
      { pid: 8966, links: [{ fd: 3, link: 'socket:[505]' }] },
      { pid: 9100, links: [{ fd: 3, link: 'socket:[999]' }] },
    ],
    rows: () => ROWS,
    self: 7000,
    ...over,
  })

  it('says nothing when the start closes within the wait, and reads no descriptor', async () => {
    let read = 0
    const out = await readPipeHolders(child(), io({ closedWithin: async () => true, descriptors: () => { read++; return [] } }))
    expect(out).toBeNull()
    expect(read).toBe(0)
  })

  it('names the programs that hold the other end of one of the pipes: pid, group, descriptors and command line', async () => {
    const out = await readPipeHolders(child(), io(), (s) => s.split(DATA).join('<data>').slice(0, 24))
    expect(out).toEqual({
      pid: 8770,
      exited: true,
      ends: [{ stdio: 1, fd: 21, link: 'socket:[500]' }, { stdio: 2, fd: 22, link: 'socket:[502]' }, { stdio: 3, fd: 23, link: 'socket:[504]' }, { stdio: 4, fd: 24, link: 'socket:[506]' }],
      others: ['socket:[501]', 'socket:[503]', 'socket:[505]', 'socket:[507]'],
      holders: [
        { pid: 8930, pgid: 8770, fds: [1, 2, 3, 4], args: '/bin/sh -c claude auth s' },
        { pid: 8931, pgid: 8770, fds: [3, 4], args: 'sleep 3600' },
        { pid: 8966, pgid: 8770, fds: [3], args: '/bin/sh -c claude auth s' },
      ],
      notes: [],
    })
  })

  it('the test runner is no holder (it has its own ends), and a program with other sockets is none', async () => {
    const out = await readPipeHolders(child(), io())
    expect(out!.holders.map((h) => h.pid)).not.toContain(7000)
    expect(out!.holders.map((h) => h.pid)).not.toContain(9100)
  })

  it('reads a pipe that has one id for both ends as that id, the runner not a holder of it', async () => {
    const out = await readPipeHolders(child(), io({
      selfLink: (fd) => `pipe:[${fd * 10}]`,
      descriptors: () => [{ pid: 7000, links: [{ fd: 21, link: 'pipe:[210]' }] }, { pid: 8931, links: [{ fd: 3, link: 'pipe:[230]' }] }],
    }))
    expect(out!.others).toEqual(['pipe:[210]', 'pipe:[220]', 'pipe:[230]', 'pipe:[240]'])
    expect(out!.holders).toEqual([{ pid: 8931, pgid: 8770, fds: [3], args: 'sleep 3600' }])
  })

  it('says why a part could not be read, and still answers: ss missing, a stream already closed', async () => {
    const out = await readPipeHolders(child({ stdio: [null, stream(21), stream(-1), undefined, { _handle: undefined }] as never }), io({ sockets: () => ({ error: 'spawnSync ss ENOENT' }) }))
    expect(out!.holders).toEqual([])
    expect(out!.notes).toEqual([
      'stdio 2: no descriptor (its stream is closed)',
      'stdio 3: no descriptor (its stream is closed)',
      'stdio 4: no descriptor (its stream is closed)',
      'ss: spawnSync ss ENOENT',
    ])
  })

  it('says when ss shows no socket paired with the runner\'s end', async () => {
    const out = await readPipeHolders(child(), io({ sockets: () => ({ text: 'u_str ESTAB 0 0 * 500 * 501\nu_str ESTAB 0 0 * 501 * 500' }) }))
    expect(out!.others).toEqual(['socket:[501]'])
    expect(out!.notes).toEqual(['stdio 2: ss shows no socket paired with socket:[502]', 'stdio 3: ss shows no socket paired with socket:[504]', 'stdio 4: ss shows no socket paired with socket:[506]'])
    expect(out!.holders.map((h) => h.pid)).toEqual([8930])
  })

  it('a start that has not exited (it still runs) is read as such', async () => {
    const out = await readPipeHolders(child({ signalCode: null }), io())
    expect(out!.exited).toBe(false)
  })
})
