// The vision browser an e2e app started and did not end
// (tests/e2e/helpers/vision-leftover.ts, 2.1.3-beta.40, lane SNAPD740). After
// the Snap spec's D7 crash the browser outlived the app holding its output, and
// Playwright waited for it until its 30 s worker teardown limit. Only the
// browser of that app's own start is ended: tied to it by the pid the app said
// it started, by the port and by the profile folder, never by name alone.
// Pure: the OS is a stand-in list, nothing is started or ended.
import { readFileSync } from 'fs'
import path, { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import type { Running } from '../e2e/helpers/app-end'
import {
  browserProcesses, endVisionLeftovers, leftoverBrowsers, lineKeeper, taskkillTree, visionLineKeeper, visionStarts,
  type BrowserProcess, type LeftoverDeps,
} from '../e2e/helpers/vision-leftover'

const TMP = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp'
const CHROME = '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"'
const PROFILE = `${TMP}\\chrome-debug-9322`
/** The launch line as the app logs it (vision-manager.ts launchBrowser). */
const LAUNCH = `[vision] Launching browser: ${CHROME} --remote-debugging-port=9322 --remote-debugging-address=127.0.0.1 --user-data-dir=${PROFILE} --no-first-run --no-default-browser-check --headless=new --disable-gpu --window-position=-32000,-32000`
const STARTED = (pid: number) => `[vision] The app spawned the vision browser (pid ${pid})`

/** A main browser process as the OS lists it (Node's spawn quotes nothing here: no spaces). */
const main = (pid: number, ppid: number, port = 9322, profile = PROFILE): BrowserProcess => ({
  pid, ppid,
  commandLine: `${CHROME} --remote-debugging-port=${port} --remote-debugging-address=127.0.0.1 --user-data-dir=${profile} --no-first-run --no-default-browser-check --headless=new --disable-gpu --window-position=-32000,-32000`,
})
/** A child of the browser, as D7's reading listed them (the profile quoted). */
const child = (pid: number, ppid: number, type = 'renderer'): BrowserProcess => ({
  pid, ppid,
  commandLine: `${CHROME} --type=${type} --noerrdialogs --user-data-dir="${PROFILE}" --no-pre-read-main-dll --remote-debugging-port=9322`,
})

function system(procs: BrowserProcess[], opts: { failList?: boolean; failEnd?: number[]; platform?: NodeJS.Platform } = {}) {
  const ended: number[] = []
  const said: string[] = []
  const deps: LeftoverDeps = {
    platform: opts.platform ?? 'win32',
    browsers: () => { if (opts.failList) throw new Error('timed out'); return procs },
    endTree: (pid) => { if (opts.failEnd?.includes(pid)) throw new Error('exited with status 128'); ended.push(pid) },
  }
  return { ended, said, deps, say: (line: string) => said.push(line) }
}

describe('the starts read from an app\'s own output', () => {
  it('pairs each launch line with the pid said after it: the port and the profile folder from the line', () => {
    expect(visionStarts(['[boot] x', LAUNCH, '[vision] The session helper is not in this install; the vision browser is started directly', STARTED(920)]))
      .toEqual([{ pid: 920, port: 9322, profileDir: PROFILE }])
  })

  it('a start on a port the system gives (0) is found by its profile folder, and a command line that names no port is not', () => {
    const launch = LAUNCH.replace('--remote-debugging-port=9322', '--remote-debugging-port=0')
    const starts = visionStarts([launch, STARTED(920)])
    expect(starts).toEqual([{ pid: 920, port: 0, profileDir: PROFILE }])
    expect(leftoverBrowsers(starts, [main(8044, 920, 0)]).map((p) => p.pid)).toEqual([8044])
    expect(leftoverBrowsers(starts, [main(8044, 920, 0, `${TMP}\\account-web`)])).toEqual([])
    expect(leftoverBrowsers(starts, [{ pid: 923, ppid: 920, commandLine: `${CHROME} --user-data-dir=${PROFILE}` }])).toEqual([])
    expect(visionStarts([launch.replace(' --remote-debugging-port=0', ''), STARTED(920)])).toEqual([])
  })

  it('reads the session helper\'s start as well, and a relaunch as a second start', () => {
    expect(visionStarts([LAUNCH, '[vision] The session helper started the vision browser (pid 7000)', LAUNCH.replace(/9322/g, '9323'), STARTED(7100)]))
      .toEqual([{ pid: 7000, port: 9322, profileDir: PROFILE }, { pid: 7100, port: 9323, profileDir: `${TMP}\\chrome-debug-9323` }])
  })

  it('gives no start for a launch whose spawn said no pid, nor for a pid with no launch line before it', () => {
    expect(visionStarts([LAUNCH, '[vision] Browser launch failed; vision disabled (non-fatal): spawn ENOENT'])).toEqual([])
    expect(visionStarts([STARTED(920)])).toEqual([])
  })

  it('keeps those lines from the output as it comes, a line split across chunks included, and nothing else', () => {
    const k = visionLineKeeper()
    k.add('[boot] AI Code Conductor\r\n[vision] Launching brow')
    k.add(`ser: ${CHROME} --remote-debugging-port=9322 --user-data-dir=${PROFILE}\r\n[pty] x\n`)
    k.add(STARTED(920))
    expect(k.lines()).toEqual([`[vision] Launching browser: ${CHROME} --remote-debugging-port=9322 --user-data-dir=${PROFILE}`, STARTED(920)])
  })
})

describe('which browsers are that start\'s', () => {
  const start = { pid: 920, port: 9322, profileDir: PROFILE }

  it('D7\'s reading: the main process whose parent is the pid the app started, not its children, which go with it', () => {
    const procs = [main(8044, 920), child(1564, 8044, 'crashpad-handler'), child(8836, 8044, 'gpu-process'), child(3076, 8044)]
    expect(leftoverBrowsers([start], procs).map((p) => p.pid)).toEqual([8044])
  })

  it('the started pid itself, when it is the main process', () => {
    expect(leftoverBrowsers([start], [main(920, 2028)]).map((p) => p.pid)).toEqual([920])
  })

  it('the profile folder matches whatever its case and a trailing separator', () => {
    expect(leftoverBrowsers([start], [main(920, 1, 9322, `${PROFILE.toLowerCase()}\\`)]).map((p) => p.pid)).toEqual([920])
  })

  it('never a browser of another pid, another port, another profile or another folder of that name', () => {
    const procs = [
      main(4000, 1), // the same profile and port, started by someone else
      main(920, 1, 9222), // the started pid, another port
      main(921, 920, 9322, `${TMP}\\edge-debug-9322`), // a child of the pid, another profile
      main(922, 920, 9322, `D:\\other\\chrome-debug-9322`), // the folder's name under another TEMP
      { pid: 923, ppid: 920, commandLine: `${CHROME} --remote-debugging-port=9322` }, // no profile named
    ]
    expect(leftoverBrowsers([start], procs)).toEqual([])
  })
})

describe('ending the leftover', () => {
  const lines = [LAUNCH, STARTED(920)]

  it('ends the main process with its children by its pid, and says so without the folder\'s path', () => {
    const s = system([main(8044, 920), child(3076, 8044), main(5000, 1)])
    expect(endVisionLeftovers(visionStarts(lines), s.say, s.deps)).toEqual([8044])
    expect(s.ended).toEqual([8044])
    expect(s.said).toEqual(['[e2e] the app did not end its vision browser: ended pid 8044 (handed over from the pid it started, 920; profile chrome-debug-9322, port 9322) with its children'])
    expect(s.said.join('\n')).not.toContain(TMP)
  })

  it('asks nothing when the app named no start, and nothing off Windows', () => {
    const none = system([main(8044, 920)])
    expect(endVisionLeftovers([], none.say, none.deps)).toEqual([])
    const linux = system([main(8044, 920)], { platform: 'linux' })
    expect(endVisionLeftovers(visionStarts(lines), linux.say, linux.deps)).toEqual([])
    expect([...none.ended, ...linux.ended, ...none.said, ...linux.said]).toEqual([])
  })

  it('says nothing when the browser is gone', () => {
    const s = system([main(5000, 1)])
    expect(endVisionLeftovers(visionStarts(lines), s.say, s.deps)).toEqual([])
    expect(s.said).toEqual([])
  })

  it('a list that cannot be read ends nothing and says so; an end that fails is said and does not throw', () => {
    const fail = system([main(8044, 920)], { failList: true })
    expect(endVisionLeftovers(visionStarts(lines), fail.say, fail.deps)).toEqual([])
    expect(fail.said).toEqual(['[e2e] the app did not end its vision browser, and the browsers could not be listed: timed out'])
    const stuck = system([main(8044, 920)], { failEnd: [8044] })
    expect(endVisionLeftovers(visionStarts(lines), stuck.say, stuck.deps)).toEqual([])
    expect(stuck.said[0]).toMatch(/pid 8044 .* could not be ended: exited with status 128$/)
  })
})

describe('the browsers of the list the close reads, and the time the end has', () => {
  const row = (pid: number, ppid: number, name: string, args: string): Running => ({ pid, ppid, name, at: 1, args })

  it('takes the chrome and msedge processes of the list with their command lines, and no other program', () => {
    const a = main(8044, 920)
    expect(browserProcesses([
      row(8044, 920, 'chrome.exe', a.commandLine),
      row(6000, 920, 'Msedge.exe', a.commandLine),
      row(7000, 920, 'node.exe', a.commandLine), // not a browser, whatever its command line says
      row(7100, 920, 'chrome.exe.bak', a.commandLine),
    ])).toEqual([a, { ...a, pid: 6000 }])
  })

  it('ends by pid with its children, in the time the list left of its limit', () => {
    const calls: Array<{ file: string; args: string[]; ms: number }> = []
    taskkillTree(4_500, (file, args, ms) => calls.push({ file: path.win32.basename(file), args, ms }), () => 1_000)(8044)
    expect(calls).toEqual([{ file: 'taskkill.exe', args: ['/PID', '8044', '/T', '/F'], ms: 4_500 }])
  })

  it('starts nothing when the list left no time: it says so, as an end that could not be done', () => {
    const calls: unknown[] = []
    expect(() => taskkillTree(120, (...a) => calls.push(a), () => 1_000)(8044)).toThrow(/no time was left of the list's limit/)
    expect(() => taskkillTree(-3_000, (...a) => calls.push(a), () => 1_000)(8044)).toThrow(/no time was left/)
    expect(calls).toEqual([])
    const s = system([main(8044, 920)])
    s.deps.endTree = taskkillTree(0, (...a) => calls.push(a), () => 1_000)
    expect(endVisionLeftovers(visionStarts([LAUNCH, STARTED(920)]), s.say, s.deps)).toEqual([])
    expect(s.said[0]).toMatch(/pid 8044 .* could not be ended: no time was left of the list's limit$/)
    expect(calls).toEqual([])
  })

  // The list left ONE limit for the end. Two browsers of one start (the started pid and the process it handed over to) share
  // it: the second end has what the first left, not the whole limit again, so the close keeps its 30 s hook.
  it('gives each end what is left of one deadline, set when the end begins, and keeps the floor', () => {
    let t = 1_000
    const ms: number[] = []
    const end = taskkillTree(4_500, (_f, _a, limit) => { ms.push(limit); t += 3_000 }, () => t)
    end(8044)
    end(8100)
    expect(ms).toEqual([4_500, 1_500])
    // What is left of the deadline is under the floor (300 ms): nothing is started, and it says so.
    let u = 0
    const calls: number[] = []
    const two = taskkillTree(4_500, (_f, _a, limit) => { calls.push(limit); u += 4_200 }, () => u)
    two(8044)
    expect(() => two(8100)).toThrow(/no time was left of the list's limit/)
    expect(calls).toEqual([4_500])
  })

  it('two browsers of one start end in the list\'s limit, not in twice it; the one that finds no time left is said as not ended', () => {
    let t = 0
    const asked: Array<[number, number]> = []
    const s = system([main(920, 1), main(8044, 920)])
    s.deps.endTree = taskkillTree(4_500, (_f, args, limit) => { asked.push([Number(args[1]), limit]); t += 4_200 }, () => t)
    expect(endVisionLeftovers(visionStarts([LAUNCH, STARTED(920)]), s.say, s.deps)).toEqual([920])
    expect(asked).toEqual([[920, 4_500]])
    expect(s.said[1]).toMatch(/pid 8044 .* could not be ended: no time was left of the list's limit$/)
  })
})

describe('lineKeeper: the whole lines of an app\'s output that a pattern names', () => {
  it('a line cut between two chunks is one line, one still without its end is read too, and the rest are dropped', () => {
    const keeper = lineKeeper(/^\[quit\] /)
    for (const chunk of ['[quit] hold', 'ing 1\r\nother\n[quit] all 1', ' ended']) keeper.add(chunk)
    expect(keeper.lines()).toEqual(['[quit] holding 1', '[quit] all 1 ended'])
  })
})

describe('tests/e2e/helpers/electron-app.ts: an app whose output stayed held has its own vision browser ended, from the list the close reads, before its data dir goes', () => {
  const helper = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8').replace(/\r\n/g, '\n')
  const leftover = readFileSync(resolve(__dirname, '../e2e/helpers/vision-leftover.ts'), 'utf8').replace(/\r\n/g, '\n')
  const launch = helper.slice(helper.indexOf('export async function launchIsolatedApp'), helper.indexOf('export async function closeIsolatedApp'))
  const close = helper.slice(helper.indexOf('export async function closeIsolatedApp'), helper.indexOf('function dirSizeBestEffort'))

  it('keeps each app\'s vision lines from its launch, from its own output', () => {
    expect(launch.indexOf('keepVisionLines(app)')).toBeGreaterThan(launch.indexOf("reach('launched')"))
    expect(helper).toContain("app.process().stdout?.on('data', (b: Buffer) => keeper.add(b.toString('utf8')))")
  })

  it('reads the list once, in the app-end reading, and ends the leftover from it after the kill and before the data dir is removed', () => {
    const order = ['killProcessTree(pid, ', 'await readAppEnd(', 'endLeftoverVisionBrowser(a.app, ', 'fs.rmSync(a.dataDir'].map((s) => close.indexOf(s))
    expect(order.every((i) => i >= 0), String(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // The reading is handed the kept list: no second reader of the processes in either helper.
    expect(close).toMatch(/await readAppEnd\(\{[^}]*\blist: listed\.list\b/)
    expect(leftover, 'no list of its own').not.toMatch(/Get-CimInstance|Win32_Process|powershell/i)
  })

  it('asks nothing when the app\'s output was let go: only a close that did not come ends anything', () => {
    expect(close).toMatch(/const came = await readAppEnd\(/)
    expect(close).toMatch(/if \(!came\) \{\n[^}]*endLeftoverVisionBrowser\(a\.app, listed, endTree\)/)
  })

  it('ends inside the list\'s own limit: the end has what the list left of END_LIST_LIMIT_MS, so the close keeps its 30 s hook (e2e-app-end.test.ts)', () => {
    expect(helper).toMatch(/leftMs = limitMs - \(Date\.now\(\) - began\)/)
    expect(close).toMatch(/const endTree = taskkillTree\(listed\.leftMs\)/)
    expect(helper.match(/taskkillTree\(/g), 'one deadline for every end of a close').toHaveLength(1)
  })

  it('ends on Windows only, where the browser of Linux and macOS is the other end (killProcessTree reads it before the group kill): never both on one system', () => {
    expect(leftover).toMatch(/deps\.platform !== 'win32'/)
    expect(helper).toMatch(/process\.platform === 'win32' \? \[\] : visionBrowsersUnder\(/)
  })
})
