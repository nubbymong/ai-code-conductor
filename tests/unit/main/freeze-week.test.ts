// 2.1.3-beta.40 (FRZ40 PR 4): the week's freezes, grouped by cause.
//
// The records had the freezes and nothing said which one kept coming back: in
// four days settings.json from one timer froze the app 13 times for 178 s, and
// it took a person reading the file to see it. main's freeze-week.ts groups
// seven days of freezes.jsonl by cause (what was in flight and where it was
// called from; the CPU's word when nothing was in flight), says which causes
// repeat (3 times or 60 s in the week) and which are new (the week before had
// none), and finds a background process that used over 5 % of a core for six
// hours in a row, fed once an hour by the minute reading. Labels are base names with ids
// masked: never a folder, an account, a machine or a session.
//
// The fixture is made up, with the shapes of one real list: 27 freezes in 8
// causes, and the stack frames are the shapes the watchdog captured on the
// installed app (a timer's `run` and `run2`, the timing wrappers in their own
// chunk, an IPC handler's wrapper, the node internals).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as W from '../../../src/main/freeze-week'
import { createLogMinute } from '../../../src/main/log-minute'
import type { FreezeRecord } from '../../../src/main/freeze-record'

const H = 3_600_000
const DAY = 24 * H
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0)
/** The build that is running, and one that ran before it (a record carries the build that wrote it, in `app`). */
const RUNNING = '2.1.3-beta.42'
const OLD = '2.1.3-beta.39'

let seq = 0
function rec(o: Partial<FreezeRecord> & { agoMs?: number }): FreezeRecord {
  const { agoMs, ...rest } = o
  const atMs = NOW - (agoMs ?? DAY) - seq++ * 1_000
  return {
    v: 1, at: new Date(atMs).toISOString(), atMs, kind: 'main', ms: 3_000, what: 'x',
    window: { unresponsive: false, unresponsiveMs: 0, longTasks: null }, poolwatch: null, app: RUNNING,
    ...rest,
  }
}
const fsOp = (call: string, file: string, ms: number, frames: string[] | undefined, agoMs?: number): FreezeRecord =>
  rec({ ms, agoMs, inFlight: [{ label: `fs.${call} of ${file}`, ms, overlapMs: ms }], stack: frames ? { frames } : { error: 'not taken' } })
const N = (n: number, f: (i: number) => FreezeRecord): FreezeRecord[] => Array.from({ length: n }, (_, i) => f(i))

// The frames as the watchdog captured them on the installed app, innermost first (names and script base
// names are real; the line numbers are made up).
const CLOCK = ['get performance (util:1)', 'clock (loop-stall-monitor-CJAbo8n4.js:94)', 'mainThreadClock (loop-stall-monitor-CJAbo8n4.js:90)']
const TIMER_TAIL = ['listOnTimeout (timers:5)', 'processTimers (timers:6)']
/** The watchdog's timer reading settings.json: `run` in one build, `run2` in another (the bundler's own number). */
const settingsFromTimer = (run: string) => [...CLOCK, '(anonymous) (index.js:812)', 'readConfig (index.js:640)', 'readWatchdogSettings (index.js:1210)', 'silenceWindowMs (index.js:1230)', `${run} (index.js:1244)`, ...TIMER_TAIL]
const rolloutRead = [...CLOCK, 'runTimedFs (index.js:223)', '(anonymous) (index.js:7)', 'readNew (index.js:1258)', '(anonymous) (index.js:1073)', ...TIMER_TAIL]
const aclFromRotation = ['ErrnoException (errors:1)', 'spawnSync (child_process:1)', 'spawnSync (child_process:2)', 'execFileSync (child_process:3)', 'func (node_init:3)', '(anonymous) (index.js:5)', 'timedStart (loop-stall-monitor-DZ1vgSJ7.js:70)', '(anonymous) (index.js:6)', 'windowsAclEntries (index.js:365)', 'runAclStepsHere (index.js:300)', 'hardenDirAclWindows (index.js:1294)', 'hardenCredentialDir (index.js:1416)', 'writeCanonicalIdentity (index.js:3859)', 'backupProfileHomeToCanonical (index.js:4178)', 'followCredentialRotation (index.js:429)']
const aclFromSessionStart = ['ErrnoException (errors:1)', 'spawnSync (child_process:1)', 'spawnSync (child_process:2)', 'execFileSync (child_process:3)', 'func (node_init:3)', '(anonymous) (index.js:5)', 'timedStart (loop-stall-monitor-DZ1vgSJ7.js:70)', '(anonymous) (index.js:6)', 'aclStatus (index.js:340)', 'runAclStepsHere (index.js:300)', 'hardenDirAclWindows (index.js:1294)', 'hardenCredentialDir (index.js:1416)', 'writeLocalSessionStatusUrl (index.js:900)', 'writeLocalSessionSettings (index.js:880)', 'spawnPtyResolved (index.js:700)', '(anonymous) (index.js:8)']
/** An IPC handler: the app's timing wrapper is the outer frame. */
const machinesState = [...CLOCK, '(anonymous) (index.js:1)', 'readConfig (index.js:640)', 'savedSettings (index.js:50)', '(anonymous) (index.js:60)', '(anonymous) (index.js:61)', 'timedHandler (index.js:41)', '(anonymous) (index.js:42)']
const helperStart = ['get hasSubscribers (diagnostics_channel:1)', 'spawn (child_process:1)', 'spawn (child_process:2)', 'execFile (child_process:3)', '(anonymous) (node_init:3)', '(anonymous) (index.js:1)', 'timedStart (loop-stall-monitor-CJAbo8n4.js:70)', '(anonymous) (index.js:2)', '(anonymous) (index.js:3)', 'execHelper (index.js:100)', 'list (index.js:90)', 'processTicksAndRejections (task_queues:1)']

/** 27 freezes in 8 causes: the shapes of the list the scope gave. */
function fixture(): FreezeRecord[] {
  return [
    // settings.json from the watchdog's timer: 13 x, 178 s (8 in one build, 5 in another: one cause)
    ...N(13, (i) => fsOp('existsSync', 'settings.json', i === 12 ? 10_000 : 14_000, settingsFromTimer(i < 8 ? 'run' : 'run2'), (1 + (i % 6)) * DAY - 5 * H)),
    // settings.json, no stack: 2 x, 56 s
    ...N(2, (i) => fsOp('existsSync', 'settings.json', 28_000, undefined, (2 + i) * DAY)),
    // the rollout reader: 4 x, 50 s, a file named by date and id
    ...N(4, (i) => fsOp('openSync', `rollout-2026-12-1${i}T10-20-30-0198aa11-2222-3333-4444-55556666777${i}.jsonl`, 12_500, rolloutRead, (1 + i) * DAY + 2 * H)),
    rec({ ms: 37_300, agoMs: 3 * DAY + H, inFlight: [{ label: 'start of git.exe', ms: 37_300, overlapMs: 37_300 }], stack: { error: 'not taken' } }),
    rec({ ms: 22_900, agoMs: 4 * DAY + H, inFlight: [{ label: 'git.exe on one folder', ms: 22_900, overlapMs: 22_900 }], stack: { frames: aclFromRotation } }),
    // an IPC call that waited on settings.json: the file is the cause, not the handler's wrapper
    rec({ ms: 22_100, agoMs: 5 * DAY + H, inFlight: [{ label: 'ipc machines:remote:state', ms: 22_100, overlapMs: 22_100 }, { label: 'fs.existsSync of settings.json', ms: 22_100, overlapMs: 22_100 }], slowest: { label: 'ipc machines:remote:state', ms: 22_100, overlapMs: 22_100 }, stack: { frames: machinesState } }),
    // nothing in flight: 4 x, 19 s
    ...N(4, (i) => rec({ ms: i === 0 ? 4_000 : 5_000, agoMs: (1 + i) * DAY + 7 * H, what: 'tick (no tracked app operation in flight)' })),
    rec({ ms: 5_900, agoMs: 6 * DAY, inFlight: [{ label: 'start of aicc-helper.exe', ms: 5_900, overlapMs: 5_900 }], stack: { frames: helperStart } }),
  ]
}
const light = (rs: FreezeRecord[]) => rs.map(W.lightOf)
/** The week as the running build reads it. */
const weekOf = (f: readonly W.WeekFreeze[], h: readonly W.HourlyProcs[], now: number, running: string = RUNNING) => W.weekOf(f, h, now, running)
/** A record written by an older build, and one from before the build was written into a record. */
const byOld = (r: FreezeRecord): FreezeRecord => ({ ...r, app: OLD })
const noApp = (r: FreezeRecord): FreezeRecord => { const { app: _a, ...rest } = r; return rest as FreezeRecord }

beforeEach(() => { seq = 0; W._resetFreezeWeekForTest() })

describe('the cause of a freeze', () => {
  it('names what was in flight and where it was called from; no stack says so; nothing in flight reads as the short form does', () => {
    expect(W.causeOf(fsOp('existsSync', 'settings.json', 9_000, settingsFromTimer('run')))).toBe('existsSync of settings.json from silenceWindowMs')
    expect(W.causeOf(fsOp('existsSync', 'settings.json', 9_000, undefined))).toBe('existsSync of settings.json, no stack')
    expect(W.causeOf(fsOp('statSync', 'tokenomics.db', 9_000, ['statSync (fs:3)', '(anonymous) (index.js:5)']))).toBe('statSync of tokenomics.db, no named caller')
    expect(W.causeOf(rec({}))).toBe('Not tracked')
    expect(W.causeOf(rec({ ms: 4_000, cpu: { mainMs: 3_500 } }))).toBe('App')
    expect(W.causeOf(rec({ ms: 4_000, cpu: { mainMs: 100, lateMs: 1_500, pcPct: 40 } }))).toBe('PC busy')
    expect(W.causeOf(rec({ ms: 4_000, cpu: { mainMs: 100, lateMs: 5, pcPct: 10 } }))).toBe('Not tracked')
    expect(W.causeOf(rec({ kind: 'window', what: 'the window (its page did not answer)' }))).toBe('Window')
  })

  it('one cause is one row across builds: the bundler\'s number on a timer\'s name does not split it, and a timer\'s own name is no caller', () => {
    const a = W.causeOf(fsOp('existsSync', 'settings.json', 9_000, settingsFromTimer('run')))
    const b = W.causeOf(fsOp('existsSync', 'settings.json', 9_000, settingsFromTimer('run2')))
    const c = W.causeOf(fsOp('existsSync', 'settings.json', 9_000, settingsFromTimer('run13')))
    expect([a, b, c]).toEqual(['existsSync of settings.json from silenceWindowMs', 'existsSync of settings.json from silenceWindowMs', 'existsSync of settings.json from silenceWindowMs'])
    // Only a number of one or two digits is the bundler's: three digits are part of the name, and read as an id (masked).
    expect(W.causeOf(fsOp('existsSync', 'settings.json', 9_000, ['readConfig (index.js:1)', 'hashSha256 (index.js:2)']))).toBe('existsSync of settings.json from hashSha#')
  })

  it('the app\'s own wrappers name no caller: the timing chunk, an IPC handler\'s wrapper, anonymous functions and getters', () => {
    // The IPC call waited on a file: the file is the cause, and the caller is the first name above the readers.
    const machines = rec({ ms: 22_100, inFlight: [{ label: 'ipc machines:remote:state', ms: 22_100, overlapMs: 22_100 }, { label: 'fs.existsSync of settings.json', ms: 22_100, overlapMs: 22_100 }], stack: { frames: machinesState } })
    expect(W.causeOf(machines)).toBe('existsSync of settings.json from savedSettings')
    // Only the IPC call in flight: it is the cause, by its channel.
    expect(W.causeOf(rec({ inFlight: [{ label: 'ipc machines:remote:state', ms: 1, overlapMs: 1 }], stack: { frames: machinesState } }))).toBe('ipc machines:remote:state from savedSettings')
    // A handler with no name of its own: no caller named, said so.
    expect(W.causeOf(rec({ inFlight: [{ label: 'ipc pty:resize', ms: 1, overlapMs: 1 }], stack: { frames: ['(anonymous) (index.js:1)', 'timedHandler (index.js:41)', '(anonymous) (index.js:42)'] } }))).toBe('ipc pty:resize, no named caller')
  })

  it('two callers of one helper are two causes: the outermost caller names it, not the helper they share', () => {
    const label = [{ label: 'git.exe on one folder', ms: 22_900, overlapMs: 22_900 }]
    expect(W.causeOf(rec({ inFlight: label, stack: { frames: aclFromRotation } }))).toBe('git.exe on one folder from followCredentialRotation')
    expect(W.causeOf(rec({ inFlight: label, stack: { frames: aclFromSessionStart } }))).toBe('git.exe on one folder from spawnPtyResolved')
    expect(W.causeOf(rec({ inFlight: [{ label: 'start of aicc-helper.exe', ms: 5_900, overlapMs: 5_900 }], stack: { frames: helperStart } }))).toBe('start of aicc-helper.exe from list')
    expect(W.causeOf(fsOp('openSync', 'rollout-2026-12-14T05-07-18-01a2f.jsonl', 4_000, rolloutRead))).toBe('openSync of rollout-#.jsonl from readNew')
  })

  it('a slowest call alone names it, without its length', () => {
    expect(W.causeOf(rec({ slowest: { label: 'ipc pty:resize', ms: 40, overlapMs: 40 } }))).toBe('ipc pty:resize, no stack')
  })

  it('ids are masked and no folder, profile, account, person or project name is kept', () => {
    const labels = [
      'fs.readdirSync of profile-mt4okz66-147e4a',
      'fs.readFileSync of C:\\Users\\Someone Real\\AppData\\Roaming\\app\\accounts.json',
      'fs.statSync of /home/someone/.config/some.person@example.com.json',
      'fs.readFileSync of 0198aa11-2222-3333-4444-555566667777.json',
      'fs.readFileSync of session-0198aa11bb.jsonl',
      'ipc session:save:4f9a2c1d7e',
      'make of 12 blanks',
      'fs.readdirSync of AcmeCorp',
      // The usage cache is named by an account's address (adoptStatusLineCaches), so is a file the user names.
      'fs.lstatSync of ccc-usage-cache-jane_doe_example_com.json',
      'fs.readFileSync of jane.smith.json',
      'fs.readFileSync of build-box-7.json',
      'fs.readFileSync of D:\\Projects\\Moonshot\\roadmap.md',
      // A sign-in file of the other harness is a file of its kind here, like any name that is not the app's own fixed list.
      'fs.readFileSync of auth.json',
      'start of my-secret-deploy.cmd',
      'start of C:\\Tools\\Acme\\acme-sync.exe',
      'start of git.exe',
      'start of reg.exe',
      // Programs the app does not start (none of them is on the list of its own), so each reads as a program.
      'start of wmic.exe',
      'start of nslookup.exe',
      'start of tasklist.exe',
      'start of getmac.exe',
      'start of attrib.exe',
    ]
    const out = labels.map((l) => W.causeOf(rec({ inFlight: [{ label: l, ms: 5_000, overlapMs: 5_000 }], stack: { frames: ['f (index.js:1)'] } })))
    expect(out).toEqual([
      'readdirSync of a folder from f',
      'readFileSync of accounts.json from f',
      'statSync of a file from f',
      'readFileSync of a json file from f',
      'readFileSync of a jsonl file from f',
      'ipc session:save:# from f',
      'make of # blanks from f',
      'readdirSync of a folder from f',
      'lstatSync of ccc-usage-cache-#.json from f',
      'readFileSync of a json file from f',
      'readFileSync of a json file from f',
      'readFileSync of a file from f',
      'readFileSync of a json file from f',
      'start of a program from f',
      'start of a program from f',
      'start of git.exe from f',
      'start of reg.exe from f',
      'start of a program from f',
      'start of a program from f',
      'start of a program from f',
      'start of a program from f',
      'start of a program from f',
    ])
    const text = out.join('|')
    for (const bad of ['profile', 'Someone', 'someone', 'example', 'Acme', 'acme', '0198', '4f9a', '\\', '/home', 'jane', 'doe', 'smith', 'build-box', 'Moonshot', 'roadmap', 'secret', 'deploy']) expect(text).not.toContain(bad)
    // The origin is a name in the app's own code, masked the same way.
    expect(W.causeOf(rec({ inFlight: [{ label: 'start of git.exe', ms: 1, overlapMs: 1 }], stack: { frames: ['run4f9a2c1d7e (index.js:1)'] } }))).toBe('start of git.exe from run#')
  })

  it('a start or a run of a program that is not the app\'s own and has no extension reads as a program, never as a folder; a file call on a bare name still reads as a folder', () => {
    expect(W.labelOf('start of nosuchprogram')).toBe('start of a program')
    expect(W.labelOf('run of C:\\Tools\\Somewhere\\nosuchprogram')).toBe('run of a program')
    expect(W.labelOf('start of nosuchprogram.exe')).toBe('start of a program')
    // A file call on a name with no dot is a folder, as before.
    expect(W.labelOf('fs.readdirSync of AcmeCorp')).toBe('readdirSync of a folder')
    expect(W.labelOf('fs.statSync of nosuchprogram')).toBe('statSync of a folder')
  })

  // A program's name may hold a space or another unusual character (Program Files has one), or an extension the list of files does not
  // know: a start or a run of it still reads as a program, never as a file. A file call keeps 'a file'.
  it('a start or a run of an unknown program whose name holds a space or an unusual character, or has an extension that is not a file kind, reads as a program', () => {
    expect(W.labelOf('start of Google Chrome')).toBe('start of a program')
    expect(W.labelOf('start of My Tool.exe')).toBe('start of a program')
    expect(W.labelOf('run of C:\\Program Files\\Acme Corp\\acme sync.exe')).toBe('run of a program')
    expect(W.labelOf('start of tool.py')).toBe('start of a program')
    expect(W.labelOf('run of acme(1)')).toBe('run of a program')
    // A file call on such a name is still a file; a start of a known kind of file keeps its kind.
    expect(W.labelOf('fs.readFileSync of My Notes.txt')).toBe('readFileSync of a file')
    expect(W.labelOf('fs.readFileSync of notes.py')).toBe('readFileSync of a file')
    expect(W.labelOf('fs.readFileSync of settings.json')).toBe('readFileSync of settings.json')
  })

  it('whoami is a program the app starts (account-profiles.ts runs whoami.exe): it is named, with or without its extension', () => {
    expect(W.labelOf('start of whoami.exe')).toBe('start of whoami.exe')
    expect(W.labelOf('run of whoami')).toBe('run of whoami')
    expect(W.labelOf('run of C:\\Windows\\System32\\whoami.exe')).toBe('run of whoami.exe')
  })
})

describe('the week', () => {
  it('27 freezes group into the 8 causes, with their times and lengths, longest first', () => {
    const recs = fixture()
    expect(recs).toHaveLength(27)
    const w = weekOf(light(recs), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times, r.ms])).toEqual([
      ['existsSync of settings.json from silenceWindowMs', 13, 178_000],
      ['existsSync of settings.json, no stack', 2, 56_000],
      ['openSync of rollout-#.jsonl from readNew', 4, 50_000],
      ['start of git.exe, no stack', 1, 37_300],
      ['git.exe on one folder from followCredentialRotation', 1, 22_900],
      ['existsSync of settings.json from savedSettings', 1, 22_100],
      ['Not tracked', 4, 19_000],
      ['start of aicc-helper.exe from list', 1, 5_900],
    ])
  })

  it('a cause is raised at 3 times or 60 s in the week: not at 2 times, not at 59.9 s', () => {
    const w = weekOf(light(fixture()), [], NOW)
    expect(w.raise).toEqual(['existsSync of settings.json from silenceWindowMs', 'openSync of rollout-#.jsonl from readNew', 'Not tracked'])
    const at = (rs: FreezeRecord[]) => weekOf(light(rs), [], NOW).raise
    expect(at(N(2, () => fsOp('readFileSync', 'configs.json', 10_000, undefined)))).toEqual([])
    expect(at(N(3, () => fsOp('readFileSync', 'configs.json', 2_000, undefined)))).toEqual(['readFileSync of configs.json, no stack'])
    expect(at([fsOp('readFileSync', 'configs.json', 59_900, undefined)])).toEqual([])
    expect(at([fsOp('readFileSync', 'configs.json', 60_000, undefined)])).toEqual(['readFileSync of configs.json, no stack'])
    // Two freezes of 30 s each reach the 60 s with only two times.
    expect(at(N(2, () => fsOp('readFileSync', 'configs.json', 30_000, undefined)))).toEqual(['readFileSync of configs.json, no stack'])
  })

  it("'Not tracked' and 'App' count as causes; 'PC busy' and a window freeze never raise", () => {
    const at = (rs: FreezeRecord[]) => weekOf(light(rs), [], NOW)
    expect(at(N(3, () => rec({ ms: 2_500 })) ).raise).toEqual(['Not tracked'])
    expect(at(N(3, () => rec({ ms: 2_500, cpu: { mainMs: 2_400 } }))).raise).toEqual(['App'])
    const busy = at(N(20, () => rec({ ms: 9_000, cpu: { mainMs: 50, lateMs: 2_000, pcPct: 95 } })))
    expect(busy.rows.map((r) => [r.cause, r.times])).toEqual([['PC busy', 20]])
    expect(busy.raise).toEqual([])
    const win = at(N(20, () => rec({ kind: 'window', ms: 9_000 })))
    expect(win.rows.map((r) => [r.cause, r.times])).toEqual([['Window', 20]])
    expect(win.raise).toEqual([])
  })

  it('only a freeze in the 7 days counts; a cause is new when the week before had none', () => {
    const recent = [fsOp('readFileSync', 'configs.json', 5_000, undefined, DAY), rec({ ms: 3_000, agoMs: 2 * DAY })]
    const before = [rec({ ms: 3_000, agoMs: 9 * DAY }), rec({ ms: 3_000, agoMs: 20 * DAY })]
    const w = weekOf(light([...recent, ...before]), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times, r.isNew === true])).toEqual([
      ['readFileSync of configs.json, no stack', 1, true],
      ['Not tracked', 1, false],
    ])
    // A freeze 8 days ago is the week before's; one 15 days ago is neither.
    expect(weekOf(light(before), [], NOW).rows).toEqual([])
  })

  it('with nothing from the week before, nothing is new (there is no baseline to be new against)', () => {
    const w = weekOf(light(fixture()), [], NOW)
    expect(w.rows.some((r) => r.isNew)).toBe(false)
    const withBase = weekOf(light([...fixture(), rec({ ms: 3_000, agoMs: 10 * DAY })]), [], NOW)
    // The record of the week before is a 'Not tracked': that cause is not new, the other 7 are.
    expect(withBase.rows.filter((r) => r.isNew).map((r) => r.cause)).not.toContain('Not tracked')
    expect(withBase.rows.filter((r) => r.isNew)).toHaveLength(7)
  })

  it('at most 8 rows: a raised cause is never cut for a longer one that is not', () => {
    const names = ['settings.json', 'configs.json', 'reviews.json', 'profiles.json', 'accounts.json', 'canvas.json', 'commands.json', 'history.jsonl', 'tokenomics.db', 'logs.db', 'registry.json', 'window-state.json']
    const many = N(12, (i) => fsOp('readFileSync', names[i], 5_000 + i * 1_000, undefined))
    // A short cause seen three times is raised.
    const small = N(3, () => fsOp('readFileSync', 'kpis.json', 1_000, undefined))
    const w = weekOf(light([...many, ...small]), [], NOW)
    expect(w.rows).toHaveLength(8)
    expect(w.rows.some((r) => r.cause === 'readFileSync of kpis.json, no stack')).toBe(true)
    expect(w.raise).toEqual(['readFileSync of kpis.json, no stack'])
    // Longest first on show.
    const ms = w.rows.map((r) => r.ms)
    expect(ms).toEqual([...ms].sort((a, b) => b - a))
  })
})

// Services v2 (#850): the page says the week in one line, Times and Length. They are the week's freezes and never the rows':
// every freeze of the seven days counts before the rows are cut to eight, and an hour of a hot process is no freeze.
describe('the week in one total', () => {
  const CALLERS = ['readAlpha', 'readBravo', 'readCharlie', 'readDelta', 'readEcho', 'readFoxtrot', 'readGolf', 'readHotel', 'readIndia', 'readJuliet', 'readKilo', 'readLima']

  it('is every freeze of the seven days, whatever the rows are cut to, and no hour of a hot process', () => {
    const freezes = CALLERS.map((name, i) => fsOp('existsSync', 'settings.json', 1_000 * (i + 1), [`${name} (index.js:1)`]))
    const old = fsOp('existsSync', 'settings.json', 50_000, ['readAlpha (index.js:1)'], 10 * DAY)
    const hot: W.HourlyProcs[] = Array.from({ length: 7 }, (_, k) => {
      const atMs = NOW - H - (6 - k) * H
      return { atMs, fromMs: atMs - H, rows: [['Utility tokenomics', 200, 150]], app: RUNNING }
    })
    const w = weekOf(light([...freezes, old]), hot, NOW)
    expect(w.total).toEqual({ times: 12, ms: 78_000 })
    expect(w.rows).toHaveLength(8)
    expect(w.rows.some((r) => r.cause === 'Utility tokenomics CPU')).toBe(true)
    expect(weekOf([], hot, NOW).total).toEqual({ times: 0, ms: 0 })
  })

  it('is not sent while the files are read, and is null when the freeze files could not be read', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const done = W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: async () => { await gate; return null } })
    expect(W.freezeWeekNow()!.total).toBeUndefined()
    release()
    await done
    expect(W.freezeWeekNow()!.total).toEqual({ times: 0, ms: 0 })
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: async () => { throw new Error('EBUSY') } })
    expect(W.freezeWeekNow()!.total).toBeNull()
  })

  // The line is on every build, so every build reads the files; only a beta raises a cause.
  it('a stable build reads the week and raises no cause', async () => {
    const f = files({ 'freezes.jsonl': lines(N(3, () => fsOp('readFileSync', 'configs.json', 30_000, undefined))) })
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: false, wallNow: () => NOW, readTail: f.readTail })
    expect(f.asked.map((a) => a.file)).toContain('freezes.jsonl')
    const week = W.freezeWeekNow()!
    expect(week.week.map((r) => [r.cause, r.times])).toEqual([['readFileSync of configs.json, no stack', 3]])
    expect(week.total).toEqual({ times: 3, ms: 90_000 })
    // A freeze that comes in now joins it.
    W.noteFreezeForWeek(rec({ ms: 6_000, agoMs: 0 }))
    expect(W.freezeWeekNow()!.total).toEqual({ times: 4, ms: 96_000 })
    // No cause of it is raised: beside eight longer causes, none of its own keeps a place.
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: false, wallNow: () => NOW, readTail: files({ 'freezes.jsonl': lines(N(3, () => fsOp('readFileSync', 'configs.json', 30_000, undefined))), 'freezes.jsonl.1': crowd() }).readTail })
    expect(raisedRows()).toEqual([])
  })
})

// #827: the mark said Slow for freezes an update had already fixed. Each record carries the build that wrote it (app); the
// row counts every build's freezes, and only the running build's can raise.
describe('only a freeze of the running build raises; the row lists them all', () => {
  const settings = (ms: number) => fsOp('existsSync', 'settings.json', ms, settingsFromTimer('run'))
  const CAUSE = 'existsSync of settings.json from silenceWindowMs'

  it('three freezes of one cause written by an older build, none by this one: the row is there with 3 times, nothing is raised', () => {
    const w = weekOf(light(N(3, () => byOld(settings(4_000)))), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times, r.ms])).toEqual([[CAUSE, 3, 12_000]])
    expect(w.raise).toEqual([])
  })

  it('three freezes of that cause by the running build raise', () => {
    const w = weekOf(light(N(3, () => settings(4_000))), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times])).toEqual([[CAUSE, 3]])
    expect(w.raise).toEqual([CAUSE])
  })

  it('two old and one new of 30 s each: the row counts all three (90 s), the raise only the one, so it is not raised', () => {
    const w = weekOf(light([byOld(settings(30_000)), byOld(settings(30_000)), settings(30_000)]), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times, r.ms])).toEqual([[CAUSE, 3, 90_000]])
    expect(w.raise).toEqual([])
  })

  it('two old and two new do not add up either: the old ones are in the row and never in the raise', () => {
    const w = weekOf(light([byOld(settings(20_000)), byOld(settings(20_000)), settings(20_000), settings(20_000)]), [], NOW)
    expect(w.rows.map((r) => [r.times, r.ms])).toEqual([[4, 80_000]])
    expect(w.raise).toEqual([])
  })

  it('61 s by the running build in one freeze raises; the same freeze by an older build does not; 59 s old and 1 s new do not', () => {
    expect(weekOf(light([settings(61_000)]), [], NOW).raise).toEqual([CAUSE])
    expect(weekOf(light([byOld(settings(61_000))]), [], NOW).raise).toEqual([])
    expect(weekOf(light([byOld(settings(59_000)), settings(1_000)]), [], NOW).raise).toEqual([])
  })

  it('a record with no app field is an older one: it counts for its row and never for the raise', () => {
    const none = N(3, () => noApp(settings(4_000)))
    expect(W.lightOf(none[0]).app).toBeUndefined()
    const w = weekOf(light(none), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.times])).toEqual([[CAUSE, 3]])
    expect(w.raise).toEqual([])
    // With the running build's own two beside them, the row has five and the raise still has two.
    expect(weekOf(light([...none, settings(4_000), settings(4_000)]), [], NOW).raise).toEqual([])
  })

  it('a cause is new by the week before whichever build wrote it, and stays new when only an older build wrote this week\'s', () => {
    const recent = byOld(fsOp('readFileSync', 'configs.json', 5_000, undefined, DAY))
    const before = rec({ ms: 3_000, agoMs: 9 * DAY })
    const w = weekOf(light([recent, before]), [], NOW)
    expect(w.rows.map((r) => [r.cause, r.isNew === true])).toEqual([['readFileSync of configs.json, no stack', true]])
  })

  it('the build the week is read for is the one given, not a fixed one', () => {
    const recs = light(N(3, () => byOld(settings(4_000))))
    expect(weekOf(recs, [], NOW, RUNNING).raise).toEqual([])
    expect(weekOf(recs, [], NOW, OLD).raise).toEqual([CAUSE])
  })

  it('more raised causes than rows: the raised are kept first, so every cause in the raise has its row, and a longer old one is cut', () => {
    const names = ['settings.json', 'configs.json', 'reviews.json', 'profiles.json', 'accounts.json', 'canvas.json', 'commands.json', 'history.jsonl', 'tokenomics.db', 'logs.db']
    const raised = names.flatMap((n) => N(3, () => fsOp('readFileSync', n, 1_000, undefined)))
    const longerOld = ['registry.json', 'window-state.json', 'kpis.json'].map((n) => byOld(fsOp('readFileSync', n, 50_000, undefined)))
    const w = weekOf(light([...raised, ...longerOld]), [], NOW)
    expect(w.rows).toHaveLength(8)
    expect(w.raise).toHaveLength(8)
    const rowCauses = new Set(w.rows.map((r) => r.cause))
    for (const c of w.raise) expect(rowCauses.has(c)).toBe(true)
    // None of the old, longer ones displaced a raised cause.
    expect(w.rows.some((r) => /registry|window-state|kpis/.test(r.cause))).toBe(false)
  })
})

describe('a background process over 5 % of a core for six hours', () => {
  /** `n` hourly lines ending `endAgo` ago: `cpu` seconds for one label each. */
  const hours = (n: number, rows: Array<[string, number, number]>, endAgo = H, skip: number[] = []): W.HourlyProcs[] =>
    Array.from({ length: n }, (_, k) => k).filter((k) => !skip.includes(k)).map((k) => {
      const atMs = NOW - endAgo - (n - 1 - k) * H
      return { atMs, fromMs: atMs - H, rows, app: RUNNING }
    })
  const raiseOf = (hs: W.HourlyProcs[]) => weekOf([], hs, NOW).raise

  it('six hours in a row raise; five do not; 4.7 % does not', () => {
    expect(raiseOf(hours(6, [['Utility tokenomics', 200, 150]]))).toEqual(['Utility tokenomics CPU'])
    expect(raiseOf(hours(5, [['Utility tokenomics', 200, 150]]))).toEqual([])
    expect(raiseOf(hours(8, [['Utility tokenomics', 170, 150]]))).toEqual([])
  })

  it('a missing hour breaks the run; two runs of five do not add up', () => {
    expect(raiseOf(hours(11, [['Utility tokenomics', 200, 150]], H, [5]))).toEqual([])
    expect(raiseOf(hours(12, [['Utility tokenomics', 200, 150]], H, [5]))).toEqual(['Utility tokenomics CPU'])
  })

  it('an hour the label is missing from, or cool in, breaks the run', () => {
    const hot = hours(3, [['Utility tokenomics', 200, 150]], 4 * H)
    const cool = hours(1, [['Utility tokenomics', 20, 150]], 3 * H)
    const after = hours(3, [['Utility tokenomics', 200, 150]], H)
    expect(raiseOf([...hot, ...cool, ...after])).toEqual([])
  })

  it('the table names it by label with the hours it was hot: Times in hours, Length their sum', () => {
    const w = weekOf([], hours(7, [['Utility tokenomics', 200, 150], ['Utility other', 10, 50]]), NOW)
    expect(w.rows).toEqual([{ cause: 'Utility tokenomics CPU', times: 7, ms: 7 * H, sinceStart: true }])
  })

  it('the window, the GPU and the main process never raise (they are listed, not raised)', () => {
    const rows: Array<[string, number, number]> = [['Browser', 900, 300], ['GPU', 900, 300], ['Tab', 900, 300]]
    const w = weekOf([], hours(12, rows), NOW)
    expect(w.raise).toEqual([])
    expect(w.rows.map((r) => r.cause).sort()).toEqual(['Browser CPU', 'GPU CPU', 'Tab CPU'])
  })

  it('a span that is not an hour is measured by its own length', () => {
    // 100 s in 30 minutes is 5.6 %: hot; six of them in a row are 3 hours, not 6.
    const half = Array.from({ length: 6 }, (_, k) => ({ atMs: NOW - H - (5 - k) * H / 2, fromMs: NOW - H - (6 - k) * H / 2, rows: [['Utility tokenomics', 100, 1]] as Array<[string, number, number]>, app: RUNNING }))
    expect(raiseOf(half)).toEqual([])
    expect(raiseOf([...half, ...hours(3, [['Utility tokenomics', 200, 1]], H + 3 * H)])).toEqual(['Utility tokenomics CPU'])
  })

  it('a line older than 7 days is not read', () => {
    expect(raiseOf(hours(6, [['Utility tokenomics', 200, 150]], 8 * DAY))).toEqual([])
  })

  // #827: only the hours the running build wrote can make the six.
  const HOT: Array<[string, number, number]> = [['Utility tokenomics', 200, 150]]
  const by = (hs: W.HourlyProcs[], app: string | undefined): W.HourlyProcs[] => hs.map((h) => { const { app: _a, ...rest } = h; return app === undefined ? rest : { ...rest, app } })

  it('six hot hours written by an older build: the row is there with 6 hours, nothing is raised', () => {
    const w = weekOf([], by(hours(6, HOT), OLD), NOW)
    expect(w.rows).toEqual([{ cause: 'Utility tokenomics CPU', times: 6, ms: 6 * H, sinceStart: true }])
    expect(w.raise).toEqual([])
  })

  it('three old hours and three new in a row: the row says 6 hours, the raise has only 3 and does not raise', () => {
    const run = hours(6, HOT)
    const mixed = [...by(run.slice(0, 3), OLD), ...run.slice(3)]
    const w = weekOf([], mixed, NOW)
    expect(w.rows).toEqual([{ cause: 'Utility tokenomics CPU', times: 6, ms: 6 * H, sinceStart: true }])
    expect(w.raise).toEqual([])
  })

  it('six new hours raise, with older ones before them or not', () => {
    expect(raiseOf(hours(6, HOT))).toEqual(['Utility tokenomics CPU'])
    const run = hours(9, HOT)
    expect(raiseOf([...by(run.slice(0, 3), OLD), ...run.slice(3)])).toEqual(['Utility tokenomics CPU'])
  })

  it('an hour with no app field is an older one: its row, never its raise', () => {
    const w = weekOf([], by(hours(6, HOT), undefined), NOW)
    expect(w.rows).toHaveLength(1)
    expect(w.raise).toEqual([])
  })
})

// ── Reading the files ────────────────────────────────────────────────────────

type Tail = { text: string; truncated: boolean } | null
function files(map: Record<string, string>) {
  const asked: Array<{ file: string; maxBytes: number }> = []
  const readTail = async (file: string, maxBytes: number): Promise<Tail> => {
    const name = file.split(/[\\/]/).pop() as string
    asked.push({ file: name, maxBytes })
    return name in map ? { text: map[name], truncated: false } : null
  }
  return { asked, readTail }
}
const lines = (rs: FreezeRecord[]) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n'
// The week's answer is the rows and the total. A raise shows in one place: which rows keep their place when the rows
// are cut to eight. These eight causes are an older build's, so the running build never raises them, and each is longer
// than any cause of a case: beside them, the rows that are left are the raised ones.
const CROWD_CALLS = ['writeFileSync', 'statSync', 'readdirSync', 'renameSync', 'copyFileSync', 'unlinkSync', 'accessSync', 'mkdirSync']
const CROWD = new Set(CROWD_CALLS.map((call) => `${call} of settings.json, no stack`))
const crowd = () => lines(CROWD_CALLS.map((call) => byOld(fsOp(call, 'settings.json', 30 * H, undefined))))
const outsideCrowd = () => W.freezeWeekNow()!.week.filter((r) => !CROWD.has(r.cause))
const raisedRows = () => outsideCrowd().map((r) => r.cause)
/** Seven hours of one hot process, as the minute reading hands them in: one entry an hour. */
const hotHours = (label: string) => { for (let k = 6; k >= 0; k--) W.noteHourlyProcs({ atMs: NOW - H - k * H, fromMs: NOW - 2 * H - k * H, rows: [[label, 200, 150]] }) }

describe('reading seven days of the files, off the main thread', () => {
  it('reads the file and its rotations, and no other; groups what it finds with the hours handed in', async () => {
    const recs = fixture()
    const f = files({
      'freezes.jsonl': lines(recs.slice(0, 10)),
      'freezes.jsonl.1': lines(recs.slice(10, 20)),
      'freezes.jsonl.2': lines(recs.slice(20)),
      // What an earlier beta left beside them: nothing reads it now.
      'freeze-counts.jsonl': '{"v":1,"procs":{"fromMs":0,"rows":[["Utility old",200,1]]}}\n',
    })
    let changed = 0
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: f.readTail, changed: () => { changed++ } })
    hotHours('Utility tokenomics')
    const s = W.freezeWeekNow()!
    // The freezes longest first, then the process; the 9 are cut to 8 by dropping the shortest that is not raised.
    expect(s.week.map((r) => r.cause)).toEqual([
      'existsSync of settings.json from silenceWindowMs',
      'existsSync of settings.json, no stack',
      'openSync of rollout-#.jsonl from readNew',
      'start of git.exe, no stack',
      'git.exe on one folder from followCredentialRotation',
      'existsSync of settings.json from savedSettings',
      'Not tracked',
      'Utility tokenomics CPU',
    ])
    // The read, and each of the seven hours.
    expect(changed).toBe(8)
    expect([...new Set(f.asked.map((a) => a.file))].sort()).toEqual(['freezes.jsonl', 'freezes.jsonl.1', 'freezes.jsonl.2', 'freezes.jsonl.3'])
    // The four that are raised, by their place in the cut.
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: files({ 'freezes.jsonl': lines(recs), 'freezes.jsonl.1': crowd() }).readTail })
    hotHours('Utility tokenomics')
    expect(raisedRows()).toEqual(['existsSync of settings.json from silenceWindowMs', 'openSync of rollout-#.jsonl from readNew', 'Not tracked', 'Utility tokenomics CPU'])
  })

  it('the file\'s records of older builds, or with no build, give rows and no raise; the running build\'s records and hours give both (#827)', async () => {
    const older = N(3, () => byOld(fsOp('readFileSync', 'configs.json', 4_000, undefined)))
    const nameless = N(3, () => noApp(fsOp('readFileSync', 'hooks.json', 4_000, undefined)))
    const notText = N(3, () => ({ ...fsOp('readFileSync', 'kpis.json', 4_000, undefined), app: 7 as unknown as string }))
    const mine = N(3, () => fsOp('readFileSync', 'reviews.json', 1_000, undefined))
    const records = lines([...older, ...nameless, ...notText, ...mine])
    const start = (map: Record<string, string>) => W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: files(map).readTail })
    await start({ 'freezes.jsonl': records })
    hotHours('Utility mine')
    expect(W.freezeWeekNow()!.week.map((r) => r.cause).sort()).toEqual([
      'readFileSync of configs.json, no stack', 'readFileSync of hooks.json, no stack', 'readFileSync of kpis.json, no stack', 'readFileSync of reviews.json, no stack',
      'Utility mine CPU',
    ].sort())
    await start({ 'freezes.jsonl': records, 'freezes.jsonl.1': crowd() })
    hotHours('Utility mine')
    expect(raisedRows().sort()).toEqual(['readFileSync of reviews.json, no stack', 'Utility mine CPU'].sort())
  })

  it('a version longer than 40 characters still matches, a record naming it whole or cut to its first 40 (the last step of boundRecord): the week compares the first 40 of both sides (#827)', async () => {
    const long = RUNNING + '-' + 'x'.repeat(60)
    const mine = [
      { ...fsOp('readFileSync', 'configs.json', 4_000, undefined), app: long },
      { ...fsOp('readFileSync', 'configs.json', 4_000, undefined), app: long.slice(0, 40) },
      { ...fsOp('readFileSync', 'configs.json', 4_000, undefined), app: long },
    ]
    const f = files({ 'freezes.jsonl': lines(mine), 'freezes.jsonl.1': crowd() })
    await W.startFreezeWeek({ logDir: () => 'LOG', version: long, raise: true, wallNow: () => NOW, readTail: f.readTail })
    expect(raisedRows()).toEqual(['readFileSync of configs.json, no stack'])
  })

  it('a live freeze counts for the raise whatever its record says: it was made by this run (#827)', async () => {
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: files({ 'freezes.jsonl': crowd() }).readTail })
    for (let i = 0; i < 3; i++) W.noteFreezeForWeek(fsOp('readFileSync', 'configs.json', 2_000, undefined))
    for (let i = 0; i < 3; i++) W.noteFreezeForWeek(noApp(fsOp('readFileSync', 'hooks.json', 2_000, undefined)))
    expect(raisedRows().sort()).toEqual(['readFileSync of configs.json, no stack', 'readFileSync of hooks.json, no stack'])
  })

  it('is bounded: each read asks for a tail of at most 4 MB, the first line of a cut tail is dropped, a broken line is skipped', async () => {
    const cutOff = fsOp('readFileSync', 'hooks.json', 5_000, undefined)
    const good = fsOp('readFileSync', 'configs.json', 5_000, undefined)
    const text = lines([cutOff]) + `{"v":1,"atMs":${NOW - H},"ms":5000,"kind":"ma\n` + 'not json at all\n' + `{"v":2,"atMs":${NOW - H},"ms":1,"kind":"main","what":"x","at":"x","window":{}}\n` + lines([good])
    const f = files({ 'freezes.jsonl': text })
    const cut = async (file: string, maxBytes: number): Promise<Tail> => { const r = await f.readTail(file, maxBytes); return r ? { ...r, truncated: true } : r }
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: cut })
    // Cut: the first line starts inside a record, so it is dropped; the broken and the foreign-version lines are skipped.
    expect(W.freezeWeekNow()!.week.map((r) => [r.cause, r.times])).toEqual([['readFileSync of configs.json, no stack', 1]])
    for (const a of f.asked) expect(a.maxBytes).toBeLessThanOrEqual(4 * 1024 * 1024)
    expect(f.asked.length).toBeGreaterThan(0)
    // Whole: the same file gives both.
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: f.readTail })
    expect(W.freezeWeekNow()!.week.map((r) => r.cause).sort()).toEqual(['readFileSync of configs.json, no stack', 'readFileSync of hooks.json, no stack'])
  })

  it('a line older than 14 days is not parsed (the prefilter reads its time alone)', async () => {
    const old = rec({ ms: 9_000, agoMs: 20 * DAY })
    const bad = JSON.stringify(old).replace('"v":1', '"v":1,"x":' + '9'.repeat(10)) // still valid JSON
    const f = files({ 'freezes.jsonl': bad + '\n' + lines([fsOp('readFileSync', 'configs.json', 5_000, undefined)]) })
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: f.readTail })
    expect(W.freezeWeekNow()!.week).toHaveLength(1)
  })

  it('the week says it was read whole only once both files were read', async () => {
    const f = files({ 'freezes.jsonl': lines([fsOp('readFileSync', 'configs.json', 5_000, undefined)]) })
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const slow = async (file: string, max: number) => { await gate; return f.readTail(file, max) }
    const done = W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: slow })
    expect(W.freezeWeekNow()!.total).toBeUndefined()
    W.noteFreezeForWeek(fsOp('readFileSync', 'kpis.json', 5_000, undefined))
    expect(W.freezeWeekNow()!.total).toBeUndefined()
    release()
    await done
    expect(W.freezeWeekNow()!.total).toEqual({ times: 2, ms: 10_000 })
    // A start begins again from nothing.
    const again = W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: async () => { throw new Error('EBUSY') } })
    await again
    expect(W.freezeWeekNow()!.total).toBeNull()
  })

  it('a freeze recorded after the start joins the week once; the file read does not count it again', async () => {
    const early = fsOp('readFileSync', 'configs.json', 5_000, undefined)
    const f = files({ 'freezes.jsonl': lines([early]) })
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: f.readTail })
    W.noteFreezeForWeek(early)
    const later = rec({ ms: 6_000, agoMs: 0 })
    W.noteFreezeForWeek(later)
    W.noteFreezeForWeek(later)
    expect(W.freezeWeekNow()!.week.map((r) => [r.cause, r.times, r.ms])).toEqual([
      ['Not tracked', 1, 6_000],
      ['readFileSync of configs.json, no stack', 1, 5_000],
    ])
  })

  it('a freeze noted before the read has finished is kept, and counted once', async () => {
    const early = fsOp('readFileSync', 'configs.json', 5_000, undefined)
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const f = files({ 'freezes.jsonl': lines([early]) })
    const slow = async (file: string, max: number) => { await gate; return f.readTail(file, max) }
    const done = W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: slow })
    W.noteFreezeForWeek(early)
    expect(W.freezeWeekNow()!.week).toHaveLength(1)
    release()
    await done
    expect(W.freezeWeekNow()!.week.map((r) => r.times)).toEqual([1])
  })

  it('a read that fails leaves the week as it was, and says nothing is wrong', async () => {
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: async () => { throw new Error('EBUSY') } })
    // Not read whole: the week says so, with no total.
    expect(W.freezeWeekNow()).toEqual({ week: [], total: null })
  })

  it('an hour of processes noted live joins the run, and tells the panel', async () => {
    let changed = 0
    await W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW, readTail: files({ 'freezes.jsonl': crowd() }).readTail, changed: () => { changed++ } })
    for (let k = 6; k >= 1; k--) W.noteHourlyProcs({ atMs: NOW - k * H + H, fromMs: NOW - k * H, rows: [['Utility tokenomics', 200, 150]] })
    expect(raisedRows()).toEqual(['Utility tokenomics CPU'])
    expect(changed).toBeGreaterThan(0)
  })
})

// The reader the app really uses (no readTail given): an open that fails is told apart from a file that is not there.
describe('the reader the app uses, when a file cannot be opened', () => {
  const failure = (code: string) => Object.assign(new Error(`${code}: simulated`), { code })
  /** A handle that holds `text`, as far as the reader asks of it (stat, read, close). */
  const handleOf = (text: string) => {
    const bytes = Buffer.from(text, 'utf8')
    return {
      stat: async () => ({ size: bytes.length }),
      read: async (buf: Buffer, off: number, len: number, pos: number) => { bytes.copy(buf, off, pos, pos + len); return { bytesRead: len } },
      close: async () => {},
    }
  }
  /** The app's own async open, answered by file name: a handle, or the error that open gives. */
  const opens = (by: (name: string) => ReturnType<typeof handleOf> | Error) =>
    vi.spyOn(fs.promises, 'open').mockImplementation((async (file: string) => {
      const r = by(file.split(/[\\/]/).pop() as string)
      if (r instanceof Error) throw r
      return r
    }) as never)
  const start = () => W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => NOW })
  afterEach(() => { vi.restoreAllMocks() })

  it.each(['EBUSY', 'EPERM', 'EACCES'])('an open that fails %s is not "the file is not there": the week is not said to be read whole', async (code) => {
    const open = opens(() => failure(code))
    await start()
    expect(open).toHaveBeenCalled()
    expect(W.freezeWeekNow()).toEqual({ week: [], total: null })
  })

  it('a file that is not there (ENOENT) is nothing to read: the week is read whole and empty', async () => {
    opens(() => failure('ENOENT'))
    await start()
    expect(W.freezeWeekNow()).toEqual({ week: [], total: { times: 0, ms: 0 } })
  })

  it('the file read and a rotation unopenable: what was read stays, and the week is not said to be read whole', async () => {
    opens((name) => name === 'freezes.jsonl' ? handleOf(lines([fsOp('readFileSync', 'configs.json', 5_000, undefined)])) : name === 'freezes.jsonl.1' ? failure('EBUSY') : failure('ENOENT'))
    await start()
    const w = W.freezeWeekNow()!
    expect(w.week.map((r) => [r.cause, r.times])).toEqual([['readFileSync of configs.json, no stack', 1]])
    expect(w.total).toBeNull()
  })

  it('the first file unopenable while its rotation is read: the rotation\'s rows stay, and the week is not said to be read whole', async () => {
    opens((name) => name === 'freezes.jsonl' ? failure('EBUSY')
      : name === 'freezes.jsonl.1' ? handleOf(lines([fsOp('readFileSync', 'configs.json', 5_000, undefined)]))
      : failure('ENOENT'))
    await start()
    const w = W.freezeWeekNow()!
    expect(w.week.map((r) => r.cause)).toEqual(['readFileSync of configs.json, no stack'])
    expect(w.total, 'a file was never read: the week is not whole').toBeNull()
  })

  it('every file read, the rotations not there: the week is read whole', async () => {
    opens((name) => name === 'freezes.jsonl' ? handleOf(lines([fsOp('readFileSync', 'configs.json', 5_000, undefined)])) : failure('ENOENT'))
    await start()
    const w = W.freezeWeekNow()!
    expect(w.week.map((r) => r.times)).toEqual([1])
    expect(w.total).toEqual({ times: 1, ms: 5_000 })
  })
})

// 2.1.3-beta.43 (#849): the minute reading hands the week one entry an hour.
describe('the minute reading feeds the week once an hour', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); W._resetFreezeWeekForTest() })

  it('seven hours of minutes give seven entries and seven pushes, and a row whose Times are hours', async () => {
    let at = NOW
    let pushes = 0
    let used = 0
    const started = W.startFreezeWeek({ logDir: () => 'LOG', version: RUNNING, raise: true, wallNow: () => at, readTail: files({ 'freezes.jsonl': crowd() }).readTail, changed: () => { pushes++ } })
    // The read gives the loop a turn between files, and the timers here are fake.
    await vi.advanceTimersByTimeAsync(0)
    await started
    const fromStart = pushes
    const entries: unknown[] = []
    const minute = createLogMinute({
      // 6 s of CPU a minute is 10 % of a core: hot every hour.
      metrics: () => [{ pid: 5, type: 'Utility', creationTime: 1, name: 'ccc-tokenomics', cpu: { cumulativeCPUUsage: (used += 6) }, memory: { workingSetSize: 150 * 1024, privateBytes: 120 * 1024 } }],
      ownPrivateKb: async () => null, heapBytes: () => 0, workers: () => undefined,
      counts: () => ({ sessions: 0, terminals: 0, agents: null, workflows: null }),
      now: () => at, clock: () => 0, startedAt: at, log: () => {}, warn: () => {},
      hour: (h) => { entries.push(h); W.noteHourlyProcs(h) },
    })
    minute.start()
    for (let i = 0; i < 7 * 60; i++) { at += 60_000; await vi.advanceTimersByTimeAsync(60_000) }
    minute.stop()
    expect(entries).toHaveLength(7)
    expect(pushes - fromStart).toBe(7)
    // Beside eight longer causes it keeps its place: it is raised.
    expect(outsideCrowd()).toEqual([{ cause: 'Utility ccc-tokenomics CPU', times: 7, ms: 7 * H, sinceStart: true }])
  })
})
