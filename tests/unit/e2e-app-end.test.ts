/**
 * 2.1.3-beta.40, lane SNAPEND40: what still runs once the app was ended
 * (tests/e2e/helpers/app-end.ts, which imports no Playwright). Playwright waits
 * at the worker's end for the app process's `close`, which a program that
 * outlived the app and holds its output keeps back ('Worker teardown timeout of
 * 30000ms exceeded', CI run 50143351204); the helper names that program.
 *
 * Pinned with stand-ins: it starts no process and writes no file. The same reading
 * with real processes is tests/unit/e2e-app-end-processes.test.ts (CI only).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  CLOSE_WAIT_MS, END_LIST_LIMIT_MS, GONE_WAIT_MS, waitAppGone, PROCESS_READ_LIMIT_MS, QUIT_FIRST_WAIT_MS, QUIT_OWN_PART_MAX_MS, treeKillMayEndRoot, QUIT_SECOND_WAIT_MS, isVisionBrowserMain, parsePosixRunning, parseWindowsRunning, noEndLines, quitApp, quitHoldLines, readAppEnd, survivorLines, survivors, taskkillPids, visionBrowsersUnder, watchClose,
  type EndedChild, type Running,
} from '../e2e/helpers/app-end'
import { quitOwnPart, quitOwnPartLine } from '../e2e/helpers/quit-reading'
import { USER_CLOSE_HANG_MS } from '../e2e/helpers/user-close'

const APP = 1000
const SELF = 50
const T0 = Date.parse('2026-12-17T20:00:00.000Z')
const proc = (pid: number, ppid: number, name: string, after = 5_000, args = `${name} --x`): Running => ({ pid, ppid, name, at: T0 + after, args })

class Child extends EventEmitter implements EndedChild {
  pid: number | undefined = APP
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  stdio: Array<{ destroyed: boolean } | null> = [null, { destroyed: false }, { destroyed: false }]
}

afterEach(() => { vi.useRealTimers() })

describe('watchClose', () => {
  it('answers true at once when the close comes, also one that came before the wait', async () => {
    const c = new Child()
    const w = watchClose(c)
    const waiting = w.wait(60_000)
    c.emit('close')
    expect(await waiting).toBe(true)
    expect(await w.wait(1)).toBe(true)
  })

  it('reads a child that closed before it was watched as closed, and one that only exited as not', async () => {
    const gone = new Child()
    gone.exitCode = 0
    gone.stdio.forEach((s) => { if (s) s.destroyed = true })
    expect(await watchClose(gone).wait(1)).toBe(true)
    const held = new Child()
    held.exitCode = 0
    expect(await watchClose(held).wait(1)).toBe(false)
  })

  it('answers false at its limit and leaves no listener', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const waiting = watchClose(c).wait(CLOSE_WAIT_MS)
    await vi.advanceTimersByTimeAsync(CLOSE_WAIT_MS)
    expect(await waiting).toBe(false)
    expect(c.listenerCount('close')).toBe(0)
  })

  it('a wait that ran out does not lose the close that comes after it: the next wait hears it, in the gap or while it waits (the close wait of quitApp, then readAppEnd\'s)', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const w = watchClose(c)
    const first = w.wait(100)
    await vi.advanceTimersByTimeAsync(100)
    expect(await first).toBe(false)
    expect(c.listenerCount('close')).toBe(0)
    // While the next wait listens.
    const second = w.wait(10_000)
    expect(c.listenerCount('close')).toBe(1)
    await vi.advanceTimersByTimeAsync(50)
    c.emit('close')
    expect(await second).toBe(true)
    // In the gap: a close nobody listened to is read from the child's state at the next wait.
    const gap = new Child()
    const g = watchClose(gap)
    const out = g.wait(100)
    await vi.advanceTimersByTimeAsync(100)
    expect(await out).toBe(false)
    gap.exitCode = 0
    gap.stdio.forEach((s) => { if (s) s.destroyed = true })
    gap.emit('close')
    expect(await g.wait(100)).toBe(true)
  })

  it('gives the list its room from the terms with the most slack: the close wait is short (healthy closes took 80 ms or less) and the list long (a full test part took it past 4 s)', () => {
    // CI run 50190705036 (windows-2025, a full test part): the list ran past 4 s; idle it took 2 s. The sum below must hold with them.
    expect(CLOSE_WAIT_MS).toBeLessThanOrEqual(2_000)
    expect(END_LIST_LIMIT_MS).toBeGreaterThanOrEqual(7_000)
  })

  it('leaves room in a hook of 30 s: the close race, the tree kill, the wait, the list and the data dir\'s retries, each at its own limit', () => {
    // Each limit is read from the code that holds it, so a change there is read here (a missing one throws, it is not taken for 0).
    const read = (file: string, from: string, re: RegExp): number[] => {
      const text = readFileSync(resolve(__dirname, '../e2e', file), 'utf8').replace(/\r\n/g, '\n')
      const at = text.indexOf(from)
      const m = at >= 0 ? re.exec(text.slice(at)) : null
      if (!m) throw new Error(`${file}: ${from}: ${re} not found`)
      return m.slice(1).map(Number)
    }
    // The close's 5 s are two waits now (QUIT_FIRST_WAIT_MS, then QUIT_SECOND_WAIT_MS: app-end.ts quitApp), and closeIsolatedApp holds no wait of its own.
    const fnText = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8').replace(/\r\n/g, '\n')
    const closeBody = fnText.slice(fnText.indexOf('export async function closeIsolatedApp'), fnText.indexOf('/** Best-effort recursive size'))
    expect(closeBody, 'a wait of its own in closeIsolatedApp would not be in the sum').not.toMatch(/setTimeout\(resolve/)
    const closeRace = QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS
    expect(closeRace, 'both waits of the quit, read (a missing one is NaN, not 0)').toBeLessThanOrEqual(5_000)
    expect(closeRace).toBeGreaterThan(0)
    const [treeKill] = read('helpers/electron-app.ts', 'function killProcessTree', /taskkill[^\n]*timeout: (\d+)/)
    const [retries, delay] = read('helpers/electron-app.ts', 'export async function closeIsolatedApp', /maxRetries: (\d+), retryDelay: (\d+)/)
    const [hook] = read('../../playwright.config.ts', 'defineConfig', /\n {2}timeout: (\d+),/)
    // The data dir's retries are counted at their options' own bound, the waits they name; they are a wait only while a program holds the folder.
    const worst = closeRace + treeKill + CLOSE_WAIT_MS + END_LIST_LIMIT_MS + retries * delay
    expect(worst).toBeLessThan(hook)
    // Linux and macOS read the process list before the group kill and have no taskkill: the read takes the place of the tree kill's term in the sum above,
    // so it holds only while the read is no longer than that term (a longer read would break the hook with the sum above still green).
    expect(PROCESS_READ_LIMIT_MS).toBeLessThanOrEqual(treeKill)
    expect(closeRace + PROCESS_READ_LIMIT_MS + CLOSE_WAIT_MS + END_LIST_LIMIT_MS + retries * delay, 'the POSIX sum, with the list read in the tree kill\'s place').toBeLessThan(hook)
  })
})

describe('the process lists', () => {
  it('reads the ids taskkill names, ended or not', () => {
    expect(taskkillPids([
      'SUCCESS: The process with PID 1200 (child process of PID 1000) has been terminated.',
      'ERROR: The process with PID 1300 (child process of PID 1200) could not be terminated.',
      'Reason: The operation attempted is not supported.', '',
    ].join('\r\n'))).toEqual([1200, 1000, 1300])
    expect(taskkillPids('')).toEqual([])
  })

  it('reads the Windows list, one process or many, and none', () => {
    expect(parseWindowsRunning('{"pid":5,"ppid":4,"name":"a.exe","at":12,"args":null}')).toEqual([{ pid: 5, ppid: 4, name: 'a.exe', at: 12, args: '' }])
    expect(parseWindowsRunning('[{"pid":5,"ppid":4,"name":"a.exe","at":12,"args":"a.exe b"},{"pid":6,"ppid":5,"name":"b.exe","at":0,"args":""}]')).toHaveLength(2)
    expect(parseWindowsRunning(' ')).toEqual([])
  })

  it('reads ps with its start time', () => {
    const rows = parsePosixRunning('   12     1 Thu Dec 17 20:00:41 2026     /opt/google/chrome/chrome --headless=new\n  300    12 Thu Dec  3 01:02:03 2026 [kworker]\nnot a line\n')
    expect(rows.map((r) => [r.pid, r.ppid, r.name, r.args])).toEqual([[12, 1, 'chrome', '/opt/google/chrome/chrome --headless=new'], [300, 12, '[kworker]', '[kworker]']])
    expect(new Date(rows[0].at).getSeconds()).toBe(41)
  })
})

describe('survivors', () => {
  const of = { appPid: APP, ended: [1200], since: T0, self: SELF }

  it('places each process by its parents: under the app, its parent gone, or another', () => {
    const rows = [
      proc(1, 0, 'init', -900_000), proc(SELF, 1, 'node', -60_000),
      proc(1201, APP, 'direct.exe'), proc(1202, 1200, 'grandchild.exe'), proc(1203, 1202, 'below.exe'),
      proc(1300, 999, 'orphan.exe'), proc(1301, 1300, 'orphans-child.exe'),
      proc(1400, 1, 'service.exe'),
      proc(1500, SELF, 'powershell.exe'), proc(1501, 1500, 'conhost.exe'),
      proc(2000, 888, 'older.exe', -10_000),
    ]
    const s = survivors(rows, of)
    expect(s.under.map((r) => r.name)).toEqual(['direct.exe', 'grandchild.exe', 'below.exe'])
    expect(s.parentGone.map((r) => r.name)).toEqual(['orphan.exe', 'orphans-child.exe'])
    expect(s.others.map((r) => r.name)).toEqual(['service.exe'])
  })

  it('keeps a process ps says started almost 2 s before the app did: on Linux its start is the boot time cut to a second plus the time since the boot, cut again', () => {
    // The app starts at .800 of a second, the program 60 ms later, on a computer that booted at .900 of one.
    const since = T0 + 800
    const boot = T0 - 5_000_000 + 900
    const started = since + 60
    const said = (Math.floor(boot / 1_000) + Math.floor((started - boot) / 1_000)) * 1_000
    expect(started - said, 'what ps is short by').toBe(1_860)
    const s = survivors([proc(1, 0, 'init', -900_000), { ...proc(1300, 1, 'orphan'), at: said }, { ...proc(1301, 1, 'earlier'), at: since - 2_001 }], { ...of, since, orphans: 1 })
    expect(s.parentGone.map((r) => r.name)).toEqual(['orphan'])
  })

  it('names the app itself when it still runs, though it is this test\'s own child', () => {
    expect(survivors([proc(SELF, 1, 'node', -60_000), proc(APP, SELF, 'electron.exe')], of).under.map((r) => r.name)).toEqual(['electron.exe'])
  })

  it('reads a listed parent that started after its child as another process with the old id', () => {
    const s = survivors([proc(1, 0, 'init', -900_000), proc(777, 1, 'newer.exe', 9_000), proc(1300, 777, 'orphan.exe', 4_000)], of)
    expect(s.parentGone.map((r) => r.name)).toEqual(['orphan.exe'])
  })

  it('reads a process handed to init (Linux and macOS) as one whose parent is gone, and only where it is told so', () => {
    const rows = [proc(1, 0, 'init', -900_000), proc(1300, 1, 'orphan')]
    expect(survivors(rows, { ...of, orphans: 1 }).parentGone.map((r) => r.name)).toEqual(['orphan'])
    expect(survivors(rows, of).others.map((r) => r.name)).toEqual(['orphan'])
  })

  it('ends on parents that name each other', () => {
    expect(survivors([{ ...proc(7, 8, 'a'), at: 0 }, { ...proc(8, 7, 'b'), at: 0 }], of).parentGone).toHaveLength(2)
  })

  it('does not take the test worker\'s own children for the app\'s, though taskkill\'s line for the app names the worker as its parent', () => {
    // taskkill /T names the children first and the root last, and the root's line names ITS parent: the worker, which is this process (CI run 50167102938).
    const ended = taskkillPids([
      'SUCCESS: The process with PID 1202 (child process of PID 1200) has been terminated.',
      'SUCCESS: The process with PID 1200 (child process of PID 1000) has been terminated.',
      `SUCCESS: The process with PID ${APP} (child process of PID ${SELF}) has been terminated.`, '',
    ].join('\r\n'))
    expect(ended).toEqual([1202, 1200, 1000, SELF])
    const rows = [
      proc(SELF, 1, 'node', -60_000),
      proc(1500, SELF, 'powershell.exe'), proc(1501, 1500, 'conhost.exe'), // the list's own reader and its console
      proc(1600, SELF, 'electron.exe'), proc(1601, 1600, 'crashpad_handler.exe'), // another app of the same worker
      proc(1203, 1202, 'left.exe'), // under the app: its parent is one taskkill named
    ]
    const s = survivors(rows, { appPid: APP, ended, since: T0, self: SELF })
    expect(s.under.map((r) => r.name)).toEqual(['left.exe'])
    expect(s.parentGone).toEqual([])
    expect(s.others).toEqual([])
  })
})

describe('the vision browser the app started in a session of its own (Linux and macOS)', () => {
  // On Linux and macOS the e2e close ends the app by its process group (process.kill(-pid)). The vision
  // browser is started `detached: true` (vision-manager.ts launchBrowser), which there is a session and a
  // group of its own, so the group kill misses it; once the app is gone it is handed to init, so it must be
  // found by its parent chain BEFORE the kill. It is the app's main browser process, named by its own flags
  // (buildBrowserLaunchArgs): a debug port and a profile folder `<chrome|edge>-debug-<port>`.
  const MAIN = '/opt/google/chrome/chrome --remote-debugging-port=9322 --remote-debugging-address=127.0.0.1 --user-data-dir=/tmp/chrome-debug-9322 --no-first-run --no-default-browser-check --headless=new --disable-gpu --window-position=-32000,-32000'
  const RENDERER = '/opt/google/chrome/chrome --type=renderer --user-data-dir=/tmp/chrome-debug-9322 --headless --lang=en-US'
  const of = { appPid: APP, since: T0, self: SELF, orphans: 1 }

  it('knows the main process by its own flags, and not its other processes, the user\'s own browser or an editor that names the folder', () => {
    expect(isVisionBrowserMain(proc(1500, APP, 'chrome', 5_000, MAIN))).toBe(true)
    expect(isVisionBrowserMain(proc(1500, APP, 'msedge', 5_000, MAIN.replace('chrome-debug', 'edge-debug')))).toBe(true)
    expect(isVisionBrowserMain(proc(1501, 1500, 'chrome', 5_000, RENDERER))).toBe(false)
    expect(isVisionBrowserMain(proc(1600, 1, 'chrome', 5_000, '/opt/google/chrome/chrome --remote-debugging-port=9222 --user-data-dir=/home/a/.config/google-chrome'))).toBe(false)
    expect(isVisionBrowserMain(proc(1601, 1, 'vim', 5_000, 'vim /tmp/chrome-debug-9322/notes'))).toBe(false)
  })

  it('finds the browser under the app (read before the kill, while its parent runs), and no other', () => {
    const rows = [
      proc(1, 0, 'init', -900_000), proc(SELF, 1, 'node', -60_000), proc(APP, SELF, 'electron'),
      proc(1500, APP, 'chrome', 5_000, MAIN), proc(1501, 1500, 'chrome', 5_000, RENDERER), // the app's own
      proc(1600, 2000, 'chrome', 5_000, MAIN), // another app's (its parent is neither the app nor ended)
      proc(1700, 1, 'chrome', 5_000, '/opt/google/chrome/chrome --remote-debugging-port=9222 --user-data-dir=/home/a/.config/google-chrome'), // the user's
      proc(2000, SELF, 'electron'),
    ]
    expect(visionBrowsersUnder(rows, of).map((r) => r.pid)).toEqual([1500])
  })

  it('finds none once the app is gone: its browser was handed to init, and is the next reading\'s, not this one\'s', () => {
    const rows = [proc(1, 0, 'init', -900_000), proc(1500, 1, 'chrome', 5_000, MAIN)]
    expect(visionBrowsersUnder(rows, of)).toEqual([])
  })
})

describe('readAppEnd', () => {
  const scrub = (s: string): string => s.replace(/secret/g, '<x>')
  const run = async (c: Child, list: () => Promise<Running[]>, waitMs = 1): Promise<{ came: boolean; said: string[] }> => {
    const said: string[] = []
    const came = await readAppEnd({ child: c, watch: watchClose(c), since: T0, ended: [], scrub, say: (l) => said.push(l), waitMs, list })
    return { came, said }
  }

  it('says nothing, and lists nothing, for an app that closed', async () => {
    const c = new Child()
    c.exitCode = 0
    c.stdio = []
    const list = vi.fn(async () => [])
    expect(await run(c, list)).toEqual({ came: true, said: [] })
    expect(list).not.toHaveBeenCalled()
  })

  it('names what still runs, scrubbed, with its parent and start, and that the app itself has exited', async () => {
    const c = new Child()
    c.signalCode = 'SIGTERM'
    const { came, said } = await run(c, async () => [proc(1201, APP, 'left.exe', 5_000, 'left.exe --key secret'), proc(1400, 700, 'service.exe'), proc(700, 0, 'services.exe', -900_000)])
    expect(came).toBe(false)
    expect(said[0]).toContain('its own process has exited (code none, signal SIGTERM)')
    expect(said[1]).toBe('[app-end]   under the app: left.exe pid 1201, parent 1000, started 2026-12-17T20:00:05.000Z: left.exe --key <x>')
    expect(said[2]).toBe('[app-end]   others started since the app was: service.exe 1400')
  })

  it('says the app itself still runs, and a list that cannot be read, with how long it ran', async () => {
    const { came, said } = await run(new Child(), async () => { await new Promise((r) => setTimeout(r, 20)); throw new Error('secret list') })
    expect(came).toBe(false)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/has NOT exited; the process list could not be read \(after (\d+) ms\): <x> list$/)
    expect(Number(/after (\d+) ms/.exec(said[0])![1]), 'the time is measured, not a constant').toBeGreaterThanOrEqual(15)
  })

  it('says no answer in N s, not a failed command, for a list that was ended for time', async () => {
    // execFile's error for a child its own timeout ended: killed, and the command line in the message (which is no reason).
    const ended = Object.assign(new Error('Command failed: C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -NoProfile -Command ...'), { killed: true, signal: 'SIGTERM', code: null })
    const { came, said } = await run(new Child(), async () => { await new Promise((r) => setTimeout(r, 20)); throw ended })
    expect(came).toBe(false)
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(`the process list gave no answer in ${END_LIST_LIMIT_MS / 1000} s (ended after `)
    expect(said[0]).toMatch(/\(ended after (\d+) ms\)$/)
    expect(said[0], 'the command that failed is not what is said').not.toContain('powershell')
  })

  it('says when no process can be the holder', () => {
    expect(survivorLines({ under: [], parentGone: [], others: [] }, 'has exited', 5_000, scrub)).toHaveLength(2)
  })
})

describe('quitApp: the close ends the app by its own quit, and says which quit did', () => {
  const begin = (c: Child, over: { first?: () => Promise<unknown>; second?: () => Promise<unknown> } = {}) => {
    const said: string[] = []
    const first = vi.fn(over.first ?? (async () => {}))
    const second = vi.fn(over.second ?? (async () => {}))
    const done = quitApp({ child: c, watch: watchClose(c), firstQuit: first, secondQuit: second, say: (l) => said.push(l) })
    return { first, second, said, done }
  }
  const ends = (c: Child, after: number): void => { setTimeout(() => { c.exitCode = 0; c.stdio.forEach((s) => { if (s) s.destroyed = true }); c.emit('close') }, after) }

  it('a first quit the app answers ends there: one quit, no second, and the time it took', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { first: async () => { ends(c, 213) } })
    await vi.advanceTimersByTimeAsync(300)
    expect(await r.done).toEqual({ how: 'first quit', ms: 213 })
    expect(r.first).toHaveBeenCalledTimes(1)
    expect(r.second).not.toHaveBeenCalled()
    expect(r.said).toEqual(['[app-end] quit: first quit, ended in 213 ms'])
  })

  it('a first quit the app holds (its close dialog, with tabs open) is followed by a second quit, inside the same 5 s, and the reading says second quit with its ms', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { second: async () => { ends(c, 354) } })
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS - 1)
    expect(r.second, 'not before the first quit had its wait').not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(r.second).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(400)
    const got = await r.done
    expect(got).toEqual({ how: 'second quit', ms: QUIT_FIRST_WAIT_MS + 354 })
    expect(got.ms).toBeLessThan(QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS)
    expect(r.said).toEqual([`[app-end] quit: the first quit was held for ${QUIT_FIRST_WAIT_MS} ms; second quit, ended in ${QUIT_FIRST_WAIT_MS + 354} ms`])
    expect(r.first.mock.invocationCallOrder[0]).toBeLessThan(r.second.mock.invocationCallOrder[0])
  })

  it('a first quit that is never answered (evaluate hangs) still gets its second quit at the same time', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { first: () => new Promise(() => {}), second: async () => { ends(c, 100) } })
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS)
    expect(r.second).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect((await r.done).how).toBe('second quit')
  })

  it('a quit nothing ends is let go at the 5 s it always had, and says the tree kill ends it', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { second: () => new Promise(() => {}) })
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS)
    const got = await r.done
    expect(got).toEqual({ how: 'no end', ms: QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS })
    expect(got.ms).toBeLessThanOrEqual(5_000)
    expect(r.said).toEqual([`[app-end] quit: no end in ${QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS} ms (the first quit was sent): the tree kill ends it`])
  })

  it('an app that already ended (a spec ended it, or it crashed) is sent no quit, and no wait is spent on it', async () => {
    vi.useFakeTimers()
    const c = new Child()
    c.exitCode = 3221226505
    const r = begin(c)
    expect(await r.done).toEqual({ how: 'already ended', ms: 0 })
    expect(r.first).not.toHaveBeenCalled()
    expect(r.second).not.toHaveBeenCalled()
    expect(r.said).toEqual(['[app-end] quit: the app had already ended (code 3221226505)'])
  })

  it('a first quit that throws because the app is gone is not followed by a second', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { first: async () => { c.exitCode = 0; throw new Error('Target closed') } })
    expect((await r.done).how).toBe('already ended')
    expect(r.second).not.toHaveBeenCalled()
  })

  it('a first quit that throws while the app still runs does not stop the second one, and a second that throws ends nothing early or loudly', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { first: async () => { throw new Error('inspector') }, second: async () => { throw new Error('closed') } })
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS)
    expect(r.second).toHaveBeenCalledTimes(1)
    const got = await r.done
    expect(got.how).toBe('no end')
    expect(r.said).toEqual([`[app-end] quit: no end in ${QUIT_SECOND_WAIT_MS} ms (the first quit threw): the tree kill ends it`])
  })

  it('says when the first quit was not answered, in a close nothing ended (the cause of a close the app held for good is read from it)', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { first: () => new Promise(() => {}), second: () => new Promise(() => {}) })
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS)
    expect((await r.done).how).toBe('no end')
    expect(r.said).toEqual([`[app-end] quit: no end in ${QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS} ms (the first quit was not answered in ${QUIT_FIRST_WAIT_MS} ms): the tree kill ends it`])
  })

  it('an app that exited, with its output still held, counts as ended by the first quit: no second quit into a process that is gone', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { first: async () => { setTimeout(() => { c.exitCode = 0 }, 50) } })
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS)
    expect((await r.done).how).toBe('first quit')
    expect(r.second).not.toHaveBeenCalled()
  })

  it('the close\'s 5 s are split 2.5 s and 2.5 s: the second quit goes at 2.5 s, where the probe (CI run 50221260618) ended all 9 closes with tabs 232-538 ms after it', async () => {
    // The 1.5 s split of the first version put the second quit 1 s earlier, and the two closes with the most tabs (8 and 4) were the ones that did not end
    // in 5 s (CI runs 50226136044 and 50231240331); the probe's second quit at 2.5 s ended those same two specs in 538 and 354 ms.
    expect(QUIT_FIRST_WAIT_MS).toBe(2_500)
    expect(QUIT_SECOND_WAIT_MS).toBe(2_500)
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { second: async () => { ends(c, 538) } })
    await vi.advanceTimersByTimeAsync(2_499)
    expect(r.second, 'not before 2.5 s').not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(r.second).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(600)
    expect(await r.done).toEqual({ how: 'second quit', ms: 2_500 + 538 })
  })

  it('leaves no timer behind, whichever way it ends', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const r = begin(c, { first: async () => { ends(c, 10) } })
    await vi.advanceTimersByTimeAsync(20)
    await r.done
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the tree kill after a graceful quit (QUITTIME40 check, issue 801)', () => {
  // A close that ended the app by its own quit (15 of 17 closes in CI run 50226136044) leaves a pid that Windows may give to another process once Node has
  // closed the handle: 'taskkill /pid X /T /F' on it ends an unrelated process tree. Before the quit was the app's own, a close with tabs was tree-killed
  // while the app was alive; now the root is ended only while it is alive.
  it('ends the root only while the app has not exited: not after an exit code, not after a signal', () => {
    const alive = new Child()
    expect(treeKillMayEndRoot(alive)).toBe(true)
    const exited = new Child()
    exited.exitCode = 0
    expect(treeKillMayEndRoot(exited)).toBe(false)
    const signalled = new Child()
    signalled.signalCode = 'SIGKILL'
    expect(treeKillMayEndRoot(signalled)).toBe(false)
    expect(treeKillMayEndRoot(undefined), 'a close that never held the child still ends the pid it read').toBe(true)
  })

  it('closeIsolatedApp asks it before the tree kill, and the tree kill ends the root only when it says so', () => {
    const text = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8').replace(/\r\n/g, '\n')
    const close = text.slice(text.indexOf('export async function closeIsolatedApp'), text.indexOf('/** Best-effort recursive size'))
    expect(close).toMatch(/killProcessTree\(pid, startedAbout\(a\.dataDir\), treeKillMayEndRoot\(child\)\)/)
    const kill = text.slice(text.indexOf('function killProcessTree'), text.indexOf('function killProcessTree') + 1500)
    expect(kill).toMatch(/const ended = mayEndRoot \? killTree\(pid\) : \[\]/)
  })
})

// One close judges the app's own part by its log and gives the process's end longer (services-sentinel-v4's first app): a first quit the test itself
// holds counted into the close's 5 s, so Chromium's own shutdown after the app's part ran them out (CI run 51395443022).
describe('a close whose app\'s own part is judged', () => {
  const ends = (c: Child, after: number): void => { setTimeout(() => { c.exitCode = 0; c.stdio.forEach((s) => { if (s) s.destroyed = true }); c.emit('close') }, after) }
  const begin = (c: Child, second: () => Promise<unknown>) => quitApp({ child: c, watch: watchClose(c), firstQuit: async () => {}, secondQuit: second, endWaitMs: USER_CLOSE_HANG_MS, say: () => {} })

  it('waits the time it is given for the process\'s end: an app that ends 6 s after its second quit was ended by it', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const done = begin(c, async () => { ends(c, 6_000) })
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS + 6_500)
    expect(await done).toEqual({ how: 'second quit', ms: QUIT_FIRST_WAIT_MS + 6_000 })
  })

  it('and lets go at that time, when nothing ends it', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const done = begin(c, () => new Promise(() => {}))
    await vi.advanceTimersByTimeAsync(QUIT_FIRST_WAIT_MS + USER_CLOSE_HANG_MS)
    expect(await done).toEqual({ how: 'no end', ms: QUIT_FIRST_WAIT_MS + USER_CLOSE_HANG_MS })
  })

  // The red run's own lines, their times as written: not in order, and the latest of them is not the last.
  const RED = [
    '[2026-12-23T17:40:01.000Z] [INFO] App quitting...',
    '[2026-12-23T17:41:47.754Z] [INFO] App quitting...',
    '[2026-12-23T17:41:48.351Z] [INFO] [quit] holding the quit for 2 killed terminal(s) to report their ends (at most 1000 ms)',
    '[2026-12-23T17:41:48.272Z] [INFO] [fs] fsyncSync held the main thread 516 ms',
    '[2026-12-23T17:41:48.881Z] [INFO] [quit] all 2 reported their ends after 530 ms (78 to 592 ms after their kills)',
    '[2026-12-23T17:41:48.428Z] [INFO] [pty] PTY exited for session two',
    '    at a line under a record, with no time of its own',
    '',
  ].join('\r\n')

  it('reads the app\'s own part from its log: the last App quitting... line to the latest line from there on, 1127 ms of the red run', () => {
    const part = quitOwnPart(RED)
    expect(part).toEqual({ from: Date.parse('2026-12-23T17:41:47.754Z'), to: Date.parse('2026-12-23T17:41:48.881Z') })
    expect(part!.to - part!.from).toBe(1127)
    expect(quitOwnPart('[2026-12-23T17:41:48.881Z] [INFO] [pty] no quit line\n')).toBeNull()
    expect(quitOwnPart('App quitting...\n'), 'a quit line with no time of its own').toBeNull()
    expect(quitOwnPart('')).toBeNull()
  })

  it('prints the app\'s own part and when its process ended after it, or that it did not by itself', () => {
    const part = quitOwnPart(RED)
    const firstQuitAt = Date.parse('2026-12-23T17:41:45.250Z')
    expect(quitOwnPartLine(part, { firstQuitAt, exitAt: Date.parse('2026-12-23T17:41:50.253Z'), how: 'second quit' }))
      .toBe('[app-end] quit: the app\'s own part took 1127 ms, from App quitting... (2504 ms after the first quit) to its last log line; its process ended 1372 ms after that line')
    expect(quitOwnPartLine(part, { firstQuitAt, exitAt: null, how: 'no end' })).toContain('; its process did not end by itself: the tree kill ended it')
    expect(quitOwnPartLine(part, { firstQuitAt, exitAt: null, how: 'second quit' })).toContain('; when its process ended was not read')
    expect(quitOwnPartLine(null, { firstQuitAt, exitAt: null, how: 'no end' })).toBe('[app-end] quit: the app\'s own part was not read: app.log has no App quitting... line with a time')
  })

  it('closeIsolatedApp gives the quit the time, and the spec asks it of its in-test close alone, holding the app\'s own part to the close\'s 5 s', () => {
    expect(QUIT_OWN_PART_MAX_MS).toBe(QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS)
    const read = (file: string): string => readFileSync(resolve(__dirname, '../e2e', file), 'utf8').replace(/\r\n/g, '\n')
    const helper = read('helpers/electron-app.ts')
    const close = helper.slice(helper.indexOf('export async function closeIsolatedApp'), helper.indexOf('/** Best-effort recursive size'))
    expect(close).toMatch(/endWaitMs: opts\.endWaitMs,/)
    expect(close).toMatch(/quitOwnPart\(/)
    const spec = read('services-sentinel-v4.spec.ts')
    expect(spec.match(/closeIsolatedApp\([^\n]*endWaitMs[^\n]*/g)).toEqual(['closeIsolatedApp(ctx, { endWaitMs: USER_CLOSE_HANG_MS })'])
    expect(spec).toMatch(/toBeLessThanOrEqual\(QUIT_OWN_PART_MAX_MS\)/)
    // Not in a hook: the longer wait would not fit the hook's 30 s.
    const after = spec.slice(spec.indexOf('test.afterAll('), spec.indexOf("test('Simple:"))
    expect(after).toContain('closeIsolatedApp(ctx)')
    expect(after).not.toContain('endWaitMs')
  })
})

describe('noEndLines: the log of the app from its quit, for a close nothing ended', () => {
  it('names the log from its \'App quitting...\' line, each line behind the same mark, and says when the line is not there (the teardown never began)', () => {
    expect(noEndLines({ fromQuit: true, lines: ['t App quitting...', 't [pty] Killing all PTYs (4 active, 0 parked on a refresh wait)'] })).toEqual([
      '[app-end] app.log from App quitting... (2 lines):',
      '[app-end]   t App quitting...',
      '[app-end]   t [pty] Killing all PTYs (4 active, 0 parked on a refresh wait)',
    ])
    expect(noEndLines({ fromQuit: false, lines: ['t last line'] })).toEqual([
      '[app-end] app.log has no App quitting... line: the quit never reached its teardown; the log\'s last line (1 lines):',
      '[app-end]   t last line',
    ])
    expect(noEndLines({ fromQuit: false, lines: [] })).toEqual(['[app-end] app.log has no App quitting... line and none was read'])
  })
})

// QSTALL40 (issue 808, round 3): the will-quit hold was taken to end because the terminals had ended, when nothing showed it had not run to its bound. So each
// close prints the app's own '[quit]' lines: how many terminals were waited for, for how long, and whether the bound was reached.
describe('quitHoldLines: what the app said of its will-quit hold, for every close', () => {
  const HOLD = '[quit] holding the quit for 2 killed terminal(s) to report their ends (at most 1000 ms)'
  const ENDED = '[quit] all 2 reported their ends after 34 ms (96 to 131 ms after their kills)'
  const BOUND = '[quit] 1 of 2 had not reported their ends after 1002 ms (96 to 96 ms after their kills)'
  const killing = (n: number) => ({ fromQuit: true, lines: ['t [INFO] App quitting...', `t [INFO] [pty] Killing all PTYs (${n} active, 0 parked on a refresh wait)`] })

  it('both lines of a close that was held, and how many terminals its teardown killed', () => {
    expect(quitHoldLines([HOLD, ENDED], killing(2))).toEqual([
      '[app-end] quit hold (2 terminals killed at the teardown): holding the quit for 2 killed terminal(s) to report their ends (at most 1000 ms)',
      '[app-end] quit hold: all 2 reported their ends after 34 ms (96 to 131 ms after their kills)',
    ])
  })

  it('one line of a close that was not held: no terminal was still to end', () => {
    expect(quitHoldLines([], killing(8))).toEqual(['[app-end] quit hold (8 terminals killed at the teardown): none, no terminal was still to end'])
    expect(quitHoldLines([], { fromQuit: true, lines: ['t App quitting...'] })).toEqual(['[app-end] quit hold: none, no terminal was still to end'])
  })

  it('a close whose quit never reached its teardown says so: nothing was read, not "none"', () => {
    expect(quitHoldLines([], { fromQuit: false, lines: ['t last line'] })).toEqual(['[app-end] quit hold: not read, the app wrote no App quitting... line'])
  })

  // The recheck's NIT: a close whose output could not be read (no keeper for the app, or no stdout to keep) reached here as [], the same as a close that
  // was held for nothing, and printed 'none, no terminal was still to end': a statement about the app that nothing supported.
  it('a close whose output could not be read says it was not read, whatever its log said, never "none"', () => {
    const line = ['[app-end] quit hold: not read, the app\'s output could not be read']
    expect(quitHoldLines(null, killing(8))).toEqual(line)
    expect(quitHoldLines(null, { fromQuit: true, lines: ['t App quitting...'] })).toEqual(line)
    expect(quitHoldLines(null, { fromQuit: false, lines: [] })).toEqual(line)
  })

  it('one that reached its bound is followed by the app\'s log from its quit, the teardown\'s steps with their times', () => {
    const log = killing(2)
    expect(quitHoldLines([HOLD, BOUND], log)).toEqual([
      '[app-end] quit hold (2 terminals killed at the teardown): holding the quit for 2 killed terminal(s) to report their ends (at most 1000 ms)',
      '[app-end] quit hold: 1 of 2 had not reported their ends after 1002 ms (96 to 96 ms after their kills)',
      ...log.lines.map((l) => `[app-end]   ${l}`),
    ])
  })

  it('one whose end was not said (the process ended inside the hold) says that too', () => {
    expect(quitHoldLines([HOLD], killing(2))[1]).toBe('[app-end] quit hold: how it ended was not said')
  })

  it('reads the words the app writes (sessions/process-gone.ts)', () => {
    const src = readFileSync(resolve(__dirname, '../../src/main/sessions/process-gone.ts'), 'utf8')
    expect(src).toContain('[quit] holding the quit for ${waited.length} killed terminal(s)')
    expect(src).toContain('had not reported their ends after')
    expect(readFileSync(resolve(__dirname, '../../src/main/pty-manager.ts'), 'utf8')).toContain('[pty] Killing all PTYs (${running.length} active,')
  })
})

describe('the close helper', () => {
  const src = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8').replace(/\r\n/g, '\n')
  const fn = src.slice(src.indexOf('export async function closeIsolatedApp'), src.indexOf('/** Best-effort recursive size'))

  it('prints the will-quit hold from the app\'s own output, and says it was not read where no keeper was made, never "none" (the recheck\'s NIT)', () => {
    expect(fn).toMatch(/quitHoldLines\(quitLines\.get\(a\.app\)\?\.lines\(\) \?\? null, log\)/)
    const keep = src.slice(src.indexOf('function keepQuitLines'), src.indexOf('/** The one process list the close reads'))
    // No stdout to read is no keeper, as a throw is: neither leaves a keeper that was never fed, whose empty list would read as a hold of none.
    expect(keep).toMatch(/if \(!stdout\) return/)
    expect(keep.indexOf('if (!stdout) return')).toBeLessThan(keep.indexOf('quitLines.set('))
  })

  it('reads the vision browsers under the app before the tree kill and ends them after it (Linux and macOS)', () => {
    const kill = src.slice(src.indexOf('function killProcessTree'), src.indexOf('/** When this app instance started'))
    // Read as patterns: a text with the call in it is read by the suite's scan for tests that end a process by a bare pid (started-processes.test.ts).
    const order = [/visionBrowsersUnder\(/, /killTree\(pid\)/, /process\.kill\(-b\.pid/].map((re) => kill.search(re))
    expect(order.every((i) => i >= 0), kill).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(kill, 'only on Linux and macOS').toMatch(/process\.platform === 'win32'/)
    expect(fn).toContain('killProcessTree(pid, ')
  })

  it('watches before the quit, quits (the first through evaluate, the second through close) before the tree kill, reads after it, and reads the log before the data dir goes; it ends nothing the reading names', () => {
    const order = ['watchClose(child)', 'quitApp(', 'a.app.evaluate(', 'a.app.close()', 'killProcessTree(pid, ', 'a.app.process().kill()', 'await readAppEnd(', 'appLogFromQuit(', 'fs.rmSync(a.dataDir'].map((s) => fn.indexOf(s))
    expect(order.every((i) => i >= 0), JSON.stringify(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(readFileSync(resolve(__dirname, '../e2e/helpers/app-end.ts'), 'utf8')).not.toMatch(/process\.kill|\.kill\(|Stop-Process/)
  })

  it('sends the first quit as evaluate: Playwright closes its inspector right after its own quit, so an evaluate cannot follow app.close()', () => {
    const at = fn.indexOf('quitApp(')
    expect(at).toBeGreaterThanOrEqual(0)
    const call = fn.slice(at, fn.indexOf('killProcessTree(pid, '))
    expect(call).toMatch(/firstQuit: \(\) => a\.app\.evaluate\(/)
    expect(call).toMatch(/secondQuit: \(\) => a\.app\.close\(\)/)
    expect(call, 'the first quit is scheduled, so evaluate answers before the quit starts').toMatch(/setTimeout\(\(\) => app\.quit\(\), 0\)/)
  })

  it('prints the log from the quit only for a close nothing ended', () => {
    expect(fn).toMatch(/quit\.how === 'no end'[^\n]*\n?[^\n]*noEndLines\(log\)/)
  })

  it('prints the app\'s [quit] lines at every close, from its own output, kept from its launch (the last one is written as the process ends: the log file may not have it)', () => {
    expect(src).toContain("const keeper = lineKeeper(QUIT_LINE)")
    const launch = src.slice(src.indexOf('export async function launchIsolatedApp'), src.indexOf('export async function closeIsolatedApp'))
    expect(launch.indexOf('keepQuitLines(app)')).toBeGreaterThan(launch.indexOf("reach('launched')"))
    const at = fn.indexOf('for (const line of quitHoldLines(')
    expect(at, 'after the log is read, which it names').toBeGreaterThan(fn.indexOf('appLogFromQuit('))
    expect(at).toBeLessThan(fn.indexOf('fs.rmSync(a.dataDir'))
    expect(fn.slice(fn.lastIndexOf('\n', at), at).trim(), 'for every close, not only one nothing ended').toBe('')
    expect(fn.slice(at, at + 160)).toContain('scrubEvidence(')
  })

  it('hands the log from the quit and the reading to the caller, and does not print the log (a line each, for every close of a run, would bury the run)', () => {
    expect(fn).toMatch(/return \{ quit, log \}/)
    expect(fn).not.toMatch(/console\.(log|warn)\([^)]*log\.lines/)
  })
})

describe('the upgrade migration spec ends its app through the close helper', () => {
  // CI job 155712805954 (Remote helper e2e, linux-x64): 23 passed, then 'Worker teardown timeout of 30000ms exceeded', and no [app-end] line of this
  // spec, because it ended its app with a close and a kill of its own. Its log names nothing that held the output.
  const src = readFileSync(resolve(__dirname, '../e2e/upgrade-migration.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  const from = (text: string, start: string, end: string): string => {
    const at = text.indexOf(start)
    const to = at >= 0 ? text.indexOf(end, at + start.length) : -1
    if (to < 0) throw new Error(`${start} ... ${end} not found`)
    return text.slice(at, to)
  }

  it('its stop() is closeIsolatedApp, its data dir kept (the second start runs on it), and it has no end of its own beside it', () => {
    expect(src).toMatch(/import \{[^}]*\bcloseIsolatedApp\b[^}]*\} from '\.\/helpers\/electron-app'/)
    const stop = from(src, 'async function stop()', '\n}\n')
    expect(stop).toMatch(/await closeIsolatedApp\(\{ app: a, dataDir \}, \{ keepDataDir: true \}\)/)
    // An end of its own: the app's tree, its group, its process, or Playwright's one quit.
    expect(src).not.toMatch(/taskkill|process\.kill\(|\.process\(\)|\.close\(\)/)
  })

  it('keeps the app\'s own lines from its launch on, so its close can say what the will-quit hold did', () => {
    const start = from(src, 'async function start(', '\n}\n')
    const at = ['await electron.launch(', 'keepAppLines(app)', 'app.on(\'console\'', 'app.firstWindow()'].map((s) => start.indexOf(s))
    expect(at.every((i) => i >= 0), JSON.stringify(at)).toBe(true)
    expect([...at].sort((x, y) => x - y)).toEqual(at)
  })

  it('leaves room in its closing hook of 60 s: the close at each of its limits, then tmux at its own', () => {
    const hook = from(src, 'test.afterAll(', '\n  })\n')
    const limit = Number(/test\.setTimeout\((\d[\d_]*)\)/.exec(hook)?.[1].replace(/_/g, ''))
    expect(limit, 'the hook\'s own limit, not raised').toBe(60_000)
    expect(hook.match(/await /g), 'one wait in it: the stop').toEqual(['await '])
    expect(hook).toContain('await stop()')
    const tmux = Number(/spawnSync\('tmux', args, \{[^}]*timeout: (\d[\d_]*)/.exec(src)?.[1].replace(/_/g, ''))
    expect(tmux).toBeGreaterThan(0)
    const tmuxRuns = (hook.match(/\btmux\(/g) ?? []).length
    expect(tmuxRuns).toBe(1)
    const helper = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8')
    const treeKill = Number(/taskkill'[^\n]*timeout: (\d+)/.exec(helper)?.[1])
    expect(treeKill).toBeGreaterThan(0)
    const quit = QUIT_FIRST_WAIT_MS + QUIT_SECOND_WAIT_MS
    // The data dir's retries are not in it: the helper keeps the folder, and the spec's own removal asks for none.
    expect(hook).not.toContain('maxRetries')
    expect(quit + PROCESS_READ_LIMIT_MS + CLOSE_WAIT_MS + END_LIST_LIMIT_MS + tmuxRuns * tmux, 'Linux and macOS').toBeLessThan(limit)
    expect(quit + treeKill + CLOSE_WAIT_MS + END_LIST_LIMIT_MS, 'Windows, which runs no tmux').toBeLessThan(limit)
  })
})

describe('the real-process test', () => {
  it('reads the process list with a limit of its own, well over the end\'s: a runner under a full test part (about 600 test files) took longer than the end\'s limit then (CI run 50190705036, windows-2025)', () => {
    // tests/unit/e2e-app-end-processes.test.ts is host-quarantined, so only its text is read here. It pins what the reading names, not how fast the list answers.
    const src = readFileSync(resolve(__dirname, 'e2e-app-end-processes.test.ts'), 'utf8')
    const own = /list: \(\) => listRunning\((\d[\d_]*)\)/.exec(src)
    expect(own, 'the real-process test hands readAppEnd its own list').not.toBeNull()
    expect(Number(own![1].replace(/_/g, ''))).toBeGreaterThanOrEqual(END_LIST_LIMIT_MS * 4)
  })
})

// A crash, for a spec that then writes the app's own files: taskkill and the group kill return before the processes are gone and their files
// released (Snap e2e, windows-2025, CI run 51605363158: the restore spec's next write of the saved sessions answered EBUSY).
describe('an app ended hard is waited for until it is gone', () => {
  const closes = (c: Child): void => { c.exitCode = 1; c.stdio.forEach((s) => { if (s) s.destroyed = true }); c.emit('close') }
  const end = (c: Child, over: Partial<Parameters<typeof waitAppGone>[0]>) =>
    waitAppGone({ child: c, watch: watchClose(c), reached: [], alive: () => false, since: T0, scrub: (s) => s, self: SELF, list: async () => [], ...over })

  it('answers once its close has come and nothing the end reached is there; this test\'s own process is not waited for', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const there = new Set([APP, 1001, SELF])
    const asked: number[] = []
    let done = false
    const waiting = end(c, { reached: [APP, 1001, SELF], alive: (id) => { asked.push(id); return there.has(id) } }).then(() => { done = true })
    there.delete(APP)
    closes(c)
    await vi.advanceTimersByTimeAsync(500)
    expect(done, 'a process of its tree is still there').toBe(false)
    there.delete(1001)
    await vi.advanceTimersByTimeAsync(500)
    expect(done).toBe(true)
    expect(asked).not.toContain(SELF)
    await waiting
  })

  it('fails at its limit and names what still runs', async () => {
    vi.useFakeTimers()
    const c = new Child()
    const waiting = end(c, { reached: [APP, 1001], alive: (id) => id === 1001, list: async () => [proc(1001, APP, 'electron.exe', 1_000, 'electron.exe --type=renderer')] })
    const failed = expect(waiting).rejects.toThrow(/not gone \d+ s after it was ended[^\n]*1001\n[^\n]*under the app: electron\.exe pid 1001[^\n]*--type=renderer/)
    closes(c)
    await vi.advanceTimersByTimeAsync(GONE_WAIT_MS + 500)
    await failed
    expect(GONE_WAIT_MS).toBeGreaterThan(0)
    expect(GONE_WAIT_MS).toBeLessThanOrEqual(10_000)
  })

  it('fails too while the app\'s output is still held, and names the process that can hold it, scrubbed', async () => {
    vi.useFakeTimers()
    const c = new Child()
    c.exitCode = 1
    const waiting = end(c, { scrub: (s) => s.replace('secret', '<gone>'), list: async () => [proc(1002, 999_999, 'sh', 1_000, 'sh secret')] })
    const failed = expect(waiting).rejects.toThrow(/output is still held[^\n]*\n[^\n]*its parent is gone: sh pid 1002[^\n]*sh <gone>/)
    await vi.advanceTimersByTimeAsync(GONE_WAIT_MS + 500)
    await failed
  })

  it('waits for the app\'s process group where the kill named no process (Linux and macOS)', async () => {
    vi.useFakeTimers()
    const c = new Child()
    let group = true
    let done = false
    const waiting = end(c, { reached: [-APP], alive: (id) => id === -APP && group }).then(() => { done = true })
    closes(c)
    await vi.advanceTimersByTimeAsync(500)
    expect(done).toBe(false)
    group = false
    await vi.advanceTimersByTimeAsync(500)
    expect(done).toBe(true)
    await waiting
  })

  it('the restore spec ends its app through the helper, awaited each time, and has no end of its own', () => {
    const read = (file: string): string => readFileSync(resolve(__dirname, '../e2e', file), 'utf8').replace(/\r\n/g, '\n')
    const spec = read('session-restore.spec.ts')
    expect(spec).toMatch(/import \{[^}]*\bendAppHard\b[^}]*\} from '\.\/helpers\/electron-app'/)
    expect(spec).not.toMatch(/taskkill['\s]|process\.kill\(|execSync|function hardKill/)
    // The first launch, each of the five cases on the shared launch, the closing hook, and the two ends of the clean-up
    // of the case with an app of its own (2.1.3-beta.44). That case's close before its reopen is not one of them: it is
    // the app's own quit, answered Close all, with the session helper left beside the app, so the programs it holds end.
    expect(spec.match(/await endAppHard\(/g)).toHaveLength(9)
    expect(spec.match(/endAppHard\(/g)).toHaveLength(9)
    expect(spec, 'the restart case keeps the session helper').not.toContain('moveAsideAppHelper')
    expect(spec, 'and closes by the app\'s own quit, ending the sessions').toContain("getByTestId('close-dialog-discard')")
    const helper = read('helpers/electron-app.ts')
    const fn = helper.slice(helper.indexOf('export async function endAppHard'), helper.indexOf('export async function closeIsolatedApp'))
    const order = ['watchClose(child)', 'killProcessTree(child.pid, since, treeKillMayEndRoot(child))', 'await waitAppGone('].map((s) => fn.indexOf(s))
    expect(order.every((i) => i >= 0), JSON.stringify(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(fn, 'on Linux and macOS the group is waited for').toContain('[-child.pid]')
  })
})
