/**
 * Crash recovery phase 1 (2.1.3-beta.37): a hang leaves its own record. The
 * owner approved the Crash recovery plan on 12 Dec 2026 ("Approved v1 ·
 * canvas dc3c9452aad50911771eefce"); this is its part 1.1, R6, in the built
 * app (out/main, not packaged) on the Windows runner.
 *
 * The watchdog never runs in a test unless CCC_E2E_WATCHDOG=1 is set (it is
 * here, and its stack capture stays off), and only then do the test hooks
 * exist (globals in main, reached through Playwright's app.evaluate; no IPC
 * channel): hold the main thread inside a timed readFileSync, read the
 * watchdog's state, make one drive stop answering (an io worker held reading
 * a named pipe nobody writes to).
 *
 * - Main held 10 s: the hang line is in freezes.jsonl while main is still
 *   held, with the label set before the call (readFileSync of settings.json
 *   and its drive) and the op around it.
 * - The idle cost: threads, the main process's memory and processor time,
 *   the worker's own processor time and its loops' busy time, over 30 s,
 *   with one drive watched and with two (CCC_E2E_WATCH_ALSO names a folder
 *   on the runner's other drive), and with no watchdog at all.
 * - Main held, then the app killed (a crash, not a quit): the next start
 *   writes the gap line, its snapshot carries the notice, and the shown tab
 *   says it once, "Not responding N s from HH:MM.", with Copy report.
 * - A quit with a drive that does not answer: the process ends at once, and
 *   app.log says why. The quit guard's proof: before the guard, run
 *   49056518390 measured a quit with every drive answering at 0.2 s and one
 *   with an io worker held in a read as not ended 60 s on.
 *
 * 2.1.3-beta.39, lane SNAP39: what the quits keep, and where each is judged.
 * The app's promise is that a quit with a drive that does not answer ENDS
 * within 5 s. A hundred ci.yml runs (the beta.39 investigation) had 180
 * control quits across 60 Snap runs: median 205 ms, 11 above 1 s, 3 above 5 s (run 49590286151:
 * 471, 6617 and 6081 ms; b38 run 49364161138: 5691, 2881 and 1243 ms), the
 * values continuous (no fixed timeout). In 49590286151 the whole test ran
 * 30.8 s against 13.6 to 13.9 s and each launch and close cycle 5.9 s against
 * 3.4 s: the runner was slow. The quit with a stuck drive runs the same
 * teardown and ends the process at the app's 'quit' event: above 1 s in none
 * of 58 runs (the longest 640 ms), in jobs with slow controls too. So the slow
 * tail is the exit AFTER 'quit' (Electron's and Node's own shutdown), not the
 * renderer's close or the teardown, and each control's app.log was deleted
 * before anyone read it. Now every quit is read (helpers/quit-reading.ts): the
 * request to the app's 'quit' event (a hook added ahead of every other 'quit'
 * listener, so the quit guard cannot end the process before it runs), the
 * event to the end of the process, the machine's busy share (os.cpus()) over
 * the quit and over the whole launch, quit and close, and the app.log from
 * 'App quitting...' with its timestamps. One line a quit (quit-control-N,
 * quit-one-stuck) and one for its log, kept in the readings file and attached
 * to the test's report. Judged: the request to the 'quit' event under 5000 ms
 * (the part the app controls, for every control and for the stuck case), the
 * whole quit under 15000 ms (a runner-slowness ceiling, printed with its
 * reading); a quit whose event time was not read fails: it is never passed
 * unjudged. The stuck case's whole quit stays under 5000 ms too, as it was
 * before this lane: the quit guard ends that process itself, at the 'quit'
 * event, so no shutdown of Electron's is left to be slow (58 runs, the longest
 * 640 ms), and the app's promise stays checked from the request to the end.
 *
 * The same lane read two reds of this file as races of the spec, not of the
 * app (from the lines the runs kept and the code that writes them; neither
 * was reproduced). The first hang line (run 49585253244) blamed realpathSync of
 * devtools.js on D: and not readFileSync of settings.json on C:. Playwright's
 * app.evaluate reaches main through the Node inspector, which can run it as an
 * interrupt inside JavaScript main is already running, here the app's own
 * start-up inside a timed file call; the hold's file call then nested in it,
 * and a nested call keeps the outer one's label (main-thread-timing.ts
 * runTimedFs), with the hold still the only op. The hold now starts from a
 * timer turn of main (holdMain), where no file call is on the stack. The quit
 * guard's line (run 49544405308: quitMs 443, no line) is written only when the
 * log folder's drive answers at once (freeze-watchdog.ts quitGuard; the worker
 * counts a drive as not answering, or late, when a job has been in flight
 * 250 ms), and that run read the log drive busy just before the quit. The
 * stuck case now waits (at most 5 s) for the log drive to be idle, reads its
 * state, and requires the line when it was idle; when it was not, the quit is
 * still judged and the missing line is recorded with that reading. The guard
 * words its line by how many drives it counts ("a drive does not answer",
 * "2 drives do not answer", "a drive is slow to answer"), so the line is found
 * by its ending (quitGuardLines), never by one count.
 *
 * In a relaunched app each click goes through clickOrRead (launch-stall.ts):
 * a click Playwright cannot finish (Input.dispatchMouseEvent never
 * acknowledged, as in run 49615652130) is read once and made through the DOM,
 * its effect asserted, its readings kept, and the test fails (2.1.3-beta.40,
 * issue #816): the window took no input.
 *
 * Each reading is one `[hang-record]` line and is kept in
 * hang-record-readings.json under HANG_E2E_OUT (default
 * test-results/hang-record). It runs on CI as a step of the dispatched Snap
 * e2e job (ci.yml, the Windows runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { test, expect, _electron as electron, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { isolatedLaunchEnv } from './helpers/isolated-env'
import { holdOpsProblem } from './helpers/hang-ops'
import { localEvidenceScrub, scrubEvidence } from './helpers/launch-evidence'
import { clickKept, stripColour } from './helpers/launch-stall'
import {
  appLogFromQuit, armQuitStamp, cpuBusyPct, cpuTimesOf, parseQuitStamp, quitProblems, quitReading, type CpuTimes, type QuitReading,
} from './helpers/quit-reading'

const OUT = process.env.HANG_E2E_OUT ?? path.resolve(__dirname, '../../test-results/hang-record')
const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const GATE = { CCC_E2E_WATCHDOG: '1' }
const TAB = 'hang-e2e-1'
const MIN = 60_000

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[hang-record] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'hang-record-readings.json'), JSON.stringify(readings, null, 2))
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const driveOf = (p: string) => /^[A-Za-z]:/.test(p) ? `${p[0].toUpperCase()}:` : ''
const freezesFile = (dataDir: string) => path.join(dataDir, 'debug', 'freezes.jsonl')
const heartbeatFile = (dataDir: string) => path.join(dataDir, 'hang-heartbeat.json')

/** The lines of freezes.jsonl (none yet: none). */
function lines(dataDir: string): Array<Record<string, unknown>> {
  let text = ''
  try { text = fs.readFileSync(freezesFile(dataDir), 'utf8') } catch { return [] }
  return text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) } catch { return { bad: l.slice(0, 80) } } })
}

/** app.log's text (none: ''). */
function appLogText(dataDir: string): string {
  try { return fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8') } catch { return '' }
}

/** The quit guard's lines in app.log text ("[freeze] <what> at the quit: the
 *  app ends its own process"); none: none. */
function quitGuardLines(log: string): string[] {
  return log.split('\n').filter((l) => /\[freeze\] .* at the quit: the app ends its own process/.test(l))
}

/** The repo's folder, for the scrub of what is kept: a public artifact. */
const REPO_ROOT = path.resolve(__dirname, '../..')
const scrubFor = (dataDir: string) => localEvidenceScrub(dataDir, REPO_ROOT)

function heartbeat(dataDir: string): Record<string, unknown> | null {
  try { return JSON.parse(fs.readFileSync(heartbeatFile(dataDir), 'utf8')) } catch { return null }
}

async function until<T>(what: string, ms: number, get: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await get()
    if (v) return v
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`)
    await sleep(100)
  }
}

type State = { drives: Array<{ drive: string; ok: boolean; busy: boolean }>; threads: number; self: { activeMs: number; idleMs: number } | null; selfCpu: { userUs: number; systemUs: number } | null; selfHeap: number | null; io: Array<{ drive: string; elu: { activeMs: number; idleMs: number } | null }>; fromMain: unknown; stuck: number }

const hangState = (app: ElectronApplication) => app.evaluate(() => (globalThis as any).__cccHangStateForTest?.() ?? null) as Promise<State | null>
const mainUse = (app: ElectronApplication) => app.evaluate(() => ({ rss: process.memoryUsage().rss, heap: process.memoryUsage().heapUsed, cpu: process.cpuUsage() }))

/** A second app at the same data folder (a start after the first), with a
 *  user data folder of its own, as a relaunch is. */
async function launchAt(dataDir: string, tag: string, env: Record<string, string | undefined>): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: [APP_PATH, `--user-data-dir=${path.join(dataDir, `electron-userdata-${tag}`)}`],
    env: isolatedLaunchEnv(dataDir, env),
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('[data-tour="new-config"]', { timeout: 20_000 })
  return { app, page }
}

/** Kill the app's whole tree (a crash, not a quit). */
function hardKill(app: ElectronApplication | undefined): void {
  let pid: number | undefined
  try { pid = app?.process().pid } catch { return }
  if (!pid) return
  try { execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 10_000, windowsHide: true }) } catch { /* already gone */ }
}

/** Quit as the app quits (app.quit), and read it (quit-reading.ts): the request
 *  to the app's 'quit' event (a hook added ahead of every other listener, which
 *  stamps its time to a file in the data folder and to the output), the event to
 *  the end of the process, and the machine's busy share over the quit. The wait
 *  for the process's end is at most `ms`; its tree is killed after that (then
 *  quitMs is null). `ready` is awaited after the hook is armed and just before
 *  the request is timed and sent: a reading that must be the last thing before
 *  the quit (the log drive's state) is taken there. */
async function readQuit(app: ElectronApplication, dataDir: string, ms: number, ready?: () => Promise<void>): Promise<QuitReading> {
  const child = app.process()
  const stampFile = path.join(dataDir, 'quit-event.txt')
  let output = ''
  child.stdout?.on('data', (b: Buffer) => { output = (output + b.toString('utf8')).slice(-4_000) })
  const closed = new Promise<void>((resolve) => { child.once('close', () => resolve()) })
  let armed: string
  try {
    armed = await app.evaluate(armQuitStamp, stampFile)
  } catch (err) {
    // Playwright colours an error thrown in a worker; what is kept is plain.
    armed = `not armed: ${stripColour(String((err as Error)?.message ?? err)).replace(/\s+/g, ' ').slice(0, 120)}`
  }
  await ready?.()
  const cpu0 = cpuTimesOf(os.cpus())
  const t0 = Date.now()
  const ended = new Promise<number>((resolve) => {
    if (child.exitCode !== null) { resolve(t0); return }
    child.once('exit', () => resolve(Date.now()))
  })
  void app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0) }).catch(() => {})
  const exitAt = await Promise.race([ended, sleep(ms).then(() => null)])
  const cpu1 = cpuTimesOf(os.cpus())
  if (exitAt === null) hardKill(app)
  // The output's last lines come after the process's own end: its pipes close a moment later.
  else await Promise.race([closed, sleep(1_000)])
  let fileText: string | null = null
  try { fileText = fs.readFileSync(stampFile, 'utf8') } catch { /* none: the output's stamp, if it has one */ }
  return quitReading({ t0, exitAt, stamp: parseQuitStamp(fileText, output), cpu0, cpu1, armed })
}

/** What a launch, its quit and its close cost the machine, as os.cpus() read it before and after. */
type Cycle = { at: number; cpu: CpuTimes }
const cycleStart = (): Cycle => ({ at: Date.now(), cpu: cpuTimesOf(os.cpus()) })

/** app.log's text from its last 'App quitting...' on, scrubbed: read while the data folder is still there, as the scrub reads its real path. */
function quitLogTail(dataDir: string, log: string): { fromQuit: boolean; lines: string[] } {
  const scrub = scrubFor(dataDir)
  return appLogFromQuit(log, (line) => scrubEvidence(line, scrub))
}

/** One quit's readings kept: the line (quitMs, msToQuitEvent, msQuitToExit, cpuBusyPct and the launch, quit and close cycle's own time and
 *  busy share), the app.log from 'App quitting...' on its own line, both in the readings file and attached to the test's report. Called after
 *  the close, so the cycle includes it. */
async function keepQuit(key: string, reading: QuitReading, tail: { fromQuit: boolean; lines: string[] }, cycle: Cycle, extra: Record<string, unknown> = {}): Promise<void> {
  const line = { ...reading, cycleMs: Date.now() - cycle.at, cycleCpuBusyPct: cpuBusyPct(cycle.cpu, cpuTimesOf(os.cpus())), ...extra }
  record(key, line)
  record(`${key}-app-log`, tail)
  await test.info().attach(key, { body: JSON.stringify({ ...line, appLog: tail }, null, 2), contentType: 'application/json' })
}

/** Hold main's thread for `ms` inside a timed readFileSync of `file` (the test hook). The hold starts from a timer turn of main, never inside
 *  the evaluate itself: Playwright's app.evaluate can be run as a V8 interrupt inside JavaScript main is already running, such as the app's
 *  own start-up inside a timed file call (run 49585253244: realpathSync of devtools.js on D:), and the hold's call would nest in it and keep
 *  its label. From a timer turn no file call is on the stack. Settles when the hold has ended. */
const holdMain = (app: ElectronApplication, ms: number, file: string): Promise<void> => app.evaluate((_e, a) => new Promise<void>((resolve) => {
  setTimeout(() => {
    try { (globalThis as any).__cccHoldMainForTest(a.ms, a.file) } finally { resolve() }
  }, 0)
}), { ms, file })

/** One click in a relaunched app: clickKept (launch-stall.ts). A click Playwright cannot finish is read, logged and made through the DOM; its
 *  readings are kept (scrubbed) and attached to the test's report, and the test fails. `effect` fails unless the click did what it is for. */
async function click(dataDir: string, locator: Locator, label: string, effect: () => Promise<unknown>): Promise<void> {
  await clickKept(locator, label, effect, { dataDir, repoRoot: REPO_ROOT, record, attach: (name, body) => test.info().attach(name, { body, contentType: 'application/json' }) })
}

/** One Claude Code tab to restore, on the shown stand-in (tab-toast.spec.ts's). */
function seedSession(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({
    sessions: [{ id: TAB, label: 'Hang', workingDirectory: work, color: '#89b4fa', sessionType: 'local', provider: 'claude' }],
    activeSessionId: TAB,
    savedAt: Date.now(),
  }, null, 2))
}

function installStandIn(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), [
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    'if (!process.stdin.isTTY) process.exit(0)',
    "process.stdout.write('Hang record stand-in: ready' + String.fromCharCode(13, 10))",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.on('data', (c) => { if (String(c).includes(String.fromCharCode(3))) process.exit(0) })",
    "process.stdin.on('end', () => process.exit(0))",
    'setInterval(() => {}, 60000)',
    '',
  ].join('\n'))
  fs.writeFileSync(path.join(dir, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    `SET "_prog=${process.execPath}"`,
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%stand-in.js" %*', '',
  ].join('\r\n'))
  return dir
}

/** 30 s of the idle app: the main process and the watchdog's threads. */
async function idle(app: ElectronApplication, label: string): Promise<void> {
  const s0 = await hangState(app)
  const m0 = await mainUse(app)
  await sleep(30_000)
  const s1 = await hangState(app)
  const m1 = await mainUse(app)
  const perMin = (us: number) => Math.round((us / 1e6) * (MIN / 30_000) * 1000) / 1000
  const ioBusy = (s1?.io ?? []).map((w) => {
    const before = s0?.io.find((x) => x.drive === w.drive)?.elu?.activeMs ?? 0
    return { drive: w.drive, busyMsPerMin: Math.round(((w.elu?.activeMs ?? 0) - before) * 2) }
  })
  record(label, {
    drives: s1?.drives.map((d) => d.drive) ?? null,
    threads: s1?.threads ?? 0,
    mainRssMb: Math.round(m1.rss / 1024 / 1024),
    mainHeapMb: Math.round(m1.heap / 1024 / 1024 * 10) / 10,
    mainCpuSecPerMin: perMin((m1.cpu.user + m1.cpu.system) - (m0.cpu.user + m0.cpu.system)),
    workerCpuSecPerMin: s0?.selfCpu && s1?.selfCpu ? perMin((s1.selfCpu.userUs + s1.selfCpu.systemUs) - (s0.selfCpu.userUs + s0.selfCpu.systemUs)) : null,
    workerBusyMsPerMin: s0?.self && s1?.self ? Math.round((s1.self.activeMs - s0.self.activeMs) * 2) : null,
    workerHeapMb: s1?.selfHeap ? Math.round(s1.selfHeap / 1024 / 1024 * 10) / 10 : null,
    ioBusy,
  })
}

// Not serial: a red test ends its worker and the next test starts a new one
// (the start hook again), so the quit's reading, last, is taken whatever
// went before it.
test.describe('A hang leaves its own record (crash recovery phase 1)', () => {
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner (a named pipe, a cmd shim)')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({ env: () => GATE })
    const dataDir = ctx.dataDir
    // The worker has taken the last run's heartbeat (none) and written its own.
    await until('the first heartbeat', 30_000, () => heartbeat(dataDir))
    record('start', { dataDrive: driveOf(dataDir), heartbeat: heartbeat(dataDir) })
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
  })

  test('main held 10 s: the hang line is written while main is still held, with the label set before the call', async () => {
    test.setTimeout(60_000)
    const app = ctx!.app
    const dataDir = ctx!.dataDir
    const settings = path.join(dataDir, 'resources', 'CONFIG', 'settings.json')
    // The error box's wrap took on Electron's real dialog export (a wait on
    // the user is no hang), and the start said nothing of a wrap that did not.
    const wrapped = await app.evaluate(({ dialog }) => (dialog.showErrorBox as unknown as Record<symbol, unknown>)[Symbol.for('ccc.mainThreadTiming.wrapped')] === true)
    expect(wrapped, 'dialog.showErrorBox is wrapped').toBe(true)
    let startLog = ''
    try { startLog = fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8') } catch { /* none */ }
    expect(startLog).not.toContain('the error box could not be wrapped')
    const before = lines(dataDir).length
    let settled = 0
    const held = holdMain(app, 10_000, settings).then(() => { settled = Date.now() })
    const t0 = Date.now()
    const line = await until('a hang line while main is held', 9_000, () => lines(dataDir).slice(before).find((l) => l.kind === 'hang'))
    const seenAt = Date.now()
    expect(settled, 'main was still held when the line was read').toBe(0)
    await held
    record('hold-10s', { seenAfterMs: seenAt - t0, heldForMs: settled - t0, line })
    expect(line).toMatchObject({ v: 2, kind: 'hang', n: 1, call: 'readFileSync', file: 'settings.json', drive: driveOf(dataDir) })
    // The hold is the op the line blames, its innermost; a start the app's
    // own start-up was making when the evaluate landed may sit outside it
    // (helpers/hang-ops.ts, run 49079356442).
    expect(holdOpsProblem(line.ops)).toBeNull()
    // Never a stack in an e2e run. An app started from out/main reports
    // Electron's own version, not a prerelease, and a stable build is the
    // reason named first.
    expect(String(line.stack)).toMatch(/^off \((a stable build|a test run)\)$/)
    expect(seenAt - t0).toBeLessThan(6_000)
    // A base name and a drive only: no folder of the data dir.
    expect(JSON.stringify(line)).not.toMatch(/CONFIG|resources|ccc-e2e-/)
    // Main free again: the heartbeat says no stall within its next beat.
    await until('a heartbeat with no stall', 15_000, () => { const h = heartbeat(dataDir); return h && !('stall' in h) && h })
  })

  test('the idle cost: threads, memory and processor time, with one drive and with two', async () => {
    test.setTimeout(180_000)
    await idle(ctx!.app, 'idle-one-drive')
    const other = process.env.RUNNER_TEMP ?? ''
    if (!other || driveOf(other) === driveOf(ctx!.dataDir)) {
      record('idle-two-drives', { skipped: `no second drive on this runner (${driveOf(other) || 'none'})` })
      return
    }
    const also = fs.mkdtempSync(path.join(other, 'ccc-hang-also-'))
    const second = await launchIsolatedApp({ env: () => ({ ...GATE, CCC_E2E_WATCH_ALSO: also }) })
    try {
      await until('two drives watched', 30_000, async () => (await hangState(second.app))?.drives.some((d) => d.drive === driveOf(also)))
      await idle(second.app, 'idle-two-drives')
    } finally {
      await closeIsolatedApp(second)
      fs.rmSync(also, { recursive: true, force: true })
    }
  })

  test('main held, then the app killed: the next start writes the gap and says it once in the shown tab', async () => {
    test.setTimeout(300_000)
    const dataDir = ctx!.dataDir
    const app = ctx!.app
    const before = lines(dataDir).length
    const held = holdMain(app, 120_000, path.join(dataDir, 'resources', 'CONFIG', 'settings.json')).catch(() => 'ended')
    // Two hang lines (2 s, then 30 s on) and a heartbeat with the stall.
    await until('the second hang line', 45_000, () => lines(dataDir).slice(before).filter((l) => l.kind === 'hang').length >= 2)
    const hb = await until('a heartbeat with the stall', 10_000, () => { const h = heartbeat(dataDir); return h && h.stall && h })
    record('killed-heartbeat', hb)
    hardKill(app)
    await held
    seedSession(dataDir)
    const bin = installStandIn(path.join(dataDir, 'stand-in'))
    const next = await launchAt(dataDir, 'next', { ...GATE, PATH: [bin, process.env.PATH ?? ''].join(path.delimiter) })
    try {
      const gap = await until('the gap line', 30_000, () => lines(dataDir).find((l) => l.kind === 'gap'))
      record('gap', gap)
      expect(gap).toMatchObject({ v: 2, kind: 'gap', call: 'readFileSync', file: 'settings.json', drive: driveOf(dataDir) })
      expect(holdOpsProblem(gap.ops)).toBeNull()
      const hang = await until('the notice in the snapshot', 30_000, () => next.page.evaluate(async () => (await (window as any).electronAPI.serviceHealth.get())?.hang ?? null))
      record('notice', hang)
      expect(hang?.text).toMatch(/^Not responding \d+ (s|min) from \d\d:\d\d\.$/)
      expect(hang?.fromMs).toBe(gap.atMs)
      // The tab restored and shown: the toast says it once, with Copy report.
      const prompt = next.page.getByRole('dialog', { name: /Resume previous sessions/i })
      await expect(prompt).toBeVisible({ timeout: 30_000 })
      // Each click in the relaunched app goes through clickOrRead (SNAP39), its effect asserted.
      await click(dataDir, prompt.getByRole('button', { name: 'Resume' }), 'resume', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }))
      const running = next.page.locator('[data-testid="panel-tab-running"]')
      await click(dataDir, running, 'running-tab', () => expect(running).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 }))
      await expect(next.page.locator(`[data-session-id="${TAB}"]`)).toHaveCount(1, { timeout: 45_000 })
      const toast = next.page.locator('[data-testid="tab-toast"][data-open]')
      await click(dataDir, next.page.locator(`[data-session-id="${TAB}"]`), 'session-tab', () => expect(toast).toHaveCount(1, { timeout: 30_000 }))
      await expect(next.page.getByTestId('tab-toast-text')).toHaveText(hang.text)
      await expect(toast.getByRole('button', { name: 'Copy report' })).toBeVisible()
      fs.mkdirSync(OUT, { recursive: true })
      await next.page.screenshot({ path: path.join(OUT, 'hang-notice.png') })
    } finally {
      hardKill(next.app)
    }
  })

  test('without CCC_E2E_WATCHDOG=1 an e2e run starts no watchdog: no heartbeat, no hooks; its idle cost', async () => {
    test.setTimeout(120_000)
    const off = await launchIsolatedApp({ env: () => ({ CCC_E2E_WATCHDOG: undefined }) })
    try {
      const m0 = await mainUse(off.app)
      await sleep(30_000)
      const m1 = await mainUse(off.app)
      expect(fs.existsSync(heartbeatFile(off.dataDir))).toBe(false)
      expect(await off.app.evaluate(() => typeof (globalThis as any).__cccHoldMainForTest)).toBe('undefined')
      const quit = await readQuit(off.app, off.dataDir, 60_000)
      record('idle-no-watchdog', {
        quitMs: quit.quitMs,
        msToQuitEvent: quit.msToQuitEvent,
        msQuitToExit: quit.msQuitToExit,
        cpuBusyPct: quit.cpuBusyPct,
        mainRssMb: Math.round(m1.rss / 1024 / 1024),
        mainHeapMb: Math.round(m1.heap / 1024 / 1024 * 10) / 10,
        mainCpuSecPerMin: Math.round((((m1.cpu.user + m1.cpu.system) - (m0.cpu.user + m0.cpu.system)) / 1e6) * 2 * 1000) / 1000,
      })
    } finally {
      await closeIsolatedApp(off)
    }
  })

  test('a quit with a drive that does not answer: how long the app takes to end', async () => {
    test.setTimeout(180_000)
    // The control: a quit with the watchdog on and every drive answering,
    // three times (one reading was 1.6 s where another was 0.2 s). Each is
    // read (quit-reading.ts: msToQuitEvent, msQuitToExit, cpu busy %, and the
    // app.log from 'App quitting...') and kept before its app.log is deleted
    // with its data folder, and judged where the app promises it: the 'quit'
    // event within 5 s of the request, the whole quit within 15 s (see the
    // top of this file for the numbers). Each control's app.log is read after
    // its quit: with every drive answering the quit guard does nothing, so it
    // writes no line.
    const controls: QuitReading[] = []
    const guardSaid: string[][] = []
    for (let i = 0; i < 3; i++) {
      const cycle = cycleStart()
      const plain = await launchIsolatedApp({ env: () => GATE })
      let reading: QuitReading | null = null
      let tail = { fromQuit: false, lines: [] as string[] }
      try {
        await until('the first heartbeat', 30_000, () => heartbeat(plain.dataDir))
        reading = await readQuit(plain.app, plain.dataDir, 30_000)
        const log = appLogText(plain.dataDir)
        tail = quitLogTail(plain.dataDir, log)
        controls.push(reading)
        guardSaid.push(quitGuardLines(log))
      } finally {
        await closeIsolatedApp(plain)
        if (reading) await keepQuit(`quit-control-${i + 1}`, reading, tail, cycle)
      }
    }
    record('quit-all-answering', { quitMs: controls.map((c) => c.quitMs), msToQuitEvent: controls.map((c) => c.msToQuitEvent), maxMs: controls.some((c) => c.quitMs === null) ? null : Math.max(...controls.map((c) => c.quitMs as number)) })
    const problems = controls.flatMap((c, i) => quitProblems(c).map((p) => `control ${i + 1}: ${p}`))
    expect(problems, 'every control quit (every drive answering) ends by itself, its quit event within 5 s of the request, the whole quit within 15 s').toEqual([])
    expect(guardSaid, 'no control quit was ended by the quit guard: no "at the quit: the app ends its own process" line in its app.log').toEqual([[], [], []])
    const pipe = `\\\\.\\pipe\\ccc-hang-e2e-${process.pid}-${Date.now()}`
    const held: net.Socket[] = []
    const server = net.createServer((sock) => { held.push(sock) })
    await new Promise<void>((resolve) => server.listen(pipe, resolve))
    const stuckCycle = cycleStart()
    const third = await launchIsolatedApp({ env: () => GATE })
    let stuckQuit: QuitReading | null = null
    let stuckTail = { fromQuit: false, lines: [] as string[] }
    let stuckExtra: Record<string, unknown> = {}
    try {
      await until('the first heartbeat', 30_000, () => heartbeat(third.dataDir))
      await third.app.evaluate((_e, p) => (globalThis as any).__cccStickDriveForTest(p), pipe)
      // Main is free: the drive is counted as not answering (the quit guard's
      // count), never listed as a stall's failed drive or in the heartbeat.
      // The count and the drive's own state are one reading of the worker's (stuck is read with its drives).
      const state = await until('the stuck drive counted', 20_000, async () => { const s = await hangState(third.app); return s && s.stuck === 1 && s.drives.some((d) => d.drive === 'test-stuck' && !d.ok) && s })
      record('quit-one-stuck-state', { stuck: state.stuck, drives: state.drives, threads: state.threads })
      expect(state.drives.find((d) => d.drive === 'test-stuck')).toMatchObject({ ok: false, busy: true })
      // The quit guard writes its line only when the log folder's drive answers
      // at once (freeze-watchdog.ts quitGuard: the worker counts it as not
      // answering, or late, once a job has been in flight 250 ms). Run
      // 49544405308 read that drive busy just before its quit and found no line
      // (quitMs 443). So read the drive on a FRESH reading of the worker, and wait
      // until that reading finds it idle, for 5 s of polling at most: the line is
      // required only when the last read answered, listed the log drive and found
      // it idle, and the quit is judged whichever it was. When the worker's read
      // does not answer, or does not list the drive, the earlier reading stays for
      // the message and the kept reading, logDriveReadFresh is false, and the drive
      // is never called idle on it. One state ask can itself take 5 s (the worker's
      // answer is waited for that long: freeze-watchdog.ts hangStateForTest), so the
      // wait is about 10 s at the most. The wait is readQuit's `ready` step, the last
      // thing before the request, so the one gap left is a log write that starts
      // after that read and is still in flight 250 ms later at the quit event (the
      // event came 25 to 173 ms after the request in the runs read); the kept
      // reading and app.log would show it.
      const logDrive = driveOf(third.dataDir)
      let logDriveState = state.drives.find((d) => d.drive === logDrive) ?? null
      let logDriveWaitedMs = 0
      let logDriveReadFresh = false
      stuckQuit = await readQuit(third.app, third.dataDir, 60_000, async () => {
        const waitedFrom = Date.now()
        for (;;) {
          const s = await hangState(third.app)
          const fresh = s?.drives.find((d) => d.drive === logDrive) ?? null
          logDriveReadFresh = fresh !== null
          if (fresh) logDriveState = fresh
          if ((fresh?.ok && !fresh.busy) || Date.now() - waitedFrom >= 5_000) break
          await sleep(50)
        }
        logDriveWaitedMs = Date.now() - waitedFrom
      })
      const logDriveIdle = logDriveReadFresh && !!logDriveState && logDriveState.ok && !logDriveState.busy
      stuckExtra = { logDrive, logDriveBeforeQuit: logDriveState, logDriveIdleBeforeQuit: logDriveIdle, logDriveWaitedMs, logDriveReadFresh }
      const stuckLog = appLogText(third.dataDir)
      stuckTail = quitLogTail(third.dataDir, stuckLog)
      // The quit guard ends this process itself, at the quit event: its whole quit is held to the app's own 5 s, not the controls' 15 s ceiling.
      expect(quitProblems(stuckQuit, { endsItself: true }), 'the app ends by itself after a quit while a drive does not answer, its quit event and the whole quit within 5 s of the request').toEqual([])
      // The quit guard said why, in app.log, before it ended the process. Its wording follows the count of drives it saw stuck or late ("a drive
      // does not answer", "2 drives do not answer", "a drive is slow to answer"), so it is found by its ending, as the controls' lines are.
      const said = quitGuardLines(stuckLog)
      record('quit-guard-line', said.map((l) => l.replace(/^\[[^\]]*\] /, '')))
      if (logDriveIdle) expect(said, 'the log folder\'s drive was idle before the quit, so the guard said why in app.log').toHaveLength(1)
      else expect(said.length, `the log folder's drive was not read idle before the quit (fresh read: ${logDriveReadFresh}, ${JSON.stringify(logDriveState)}), so the guard writes no line, or one`).toBeLessThanOrEqual(1)
    } finally {
      for (const sock of held) sock.destroy()
      server.close()
      await closeIsolatedApp(third)
      if (stuckQuit) await keepQuit('quit-one-stuck', stuckQuit, stuckTail, stuckCycle, { endedByItself: stuckQuit.quitMs !== null, ...stuckExtra })
    }
  })
})

