/**
 * 2.1.3-beta.40, lane SNAPEND40: what still runs once the app was ended
 * (tests/e2e/helpers/app-end.ts, which imports no Playwright). Playwright waits
 * at the worker's end for the app process's `close`, which a program that
 * outlived the app and holds its output keeps back ('Worker teardown timeout of
 * 30000ms exceeded', CI run 50143351204); the helper names that program.
 *
 * Pinned with stand-ins, and once with real processes: a Node child that starts
 * a second one on its own output and is ended alone, as an app's program is left.
 * The second ends by itself after 60 s should this test be stopped, and its
 * output is this test's pipe, never a console.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawn, type ChildProcess } from 'child_process'
import { EventEmitter } from 'events'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  CLOSE_WAIT_MS, END_LIST_LIMIT_MS, parsePosixRunning, parseWindowsRunning, readAppEnd, survivorLines, survivors, taskkillPids, watchClose,
  type EndedChild, type Running,
} from '../e2e/helpers/app-end'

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

  it('leaves room in a hook of 30 s: the close race, the tree kill, the wait and the list', () => {
    expect(5_000 + CLOSE_WAIT_MS + END_LIST_LIMIT_MS).toBeLessThanOrEqual(20_000)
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

  it('names the app itself when it still runs, though it is this test\'s own child', () => {
    expect(survivors([proc(SELF, 1, 'node', -60_000), proc(APP, SELF, 'electron.exe')], of).under.map((r) => r.name)).toEqual(['electron.exe'])
  })

  it('reads a listed parent that started after its child as another process with the old id', () => {
    const s = survivors([proc(1, 0, 'init', -900_000), proc(777, 1, 'newer.exe', 9_000), proc(1300, 777, 'orphan.exe', 4_000)], of)
    expect(s.parentGone.map((r) => r.name)).toEqual(['orphan.exe'])
  })

  it('ends on parents that name each other', () => {
    expect(survivors([{ ...proc(7, 8, 'a'), at: 0 }, { ...proc(8, 7, 'b'), at: 0 }], of).parentGone).toHaveLength(2)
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
    const { came, said } = await run(c, async () => [proc(1201, APP, 'left.exe', 5_000, 'left.exe --key secret'), proc(1400, 1, 'service.exe'), proc(1, 0, 'init', -900_000)])
    expect(came).toBe(false)
    expect(said[0]).toContain('its own process has exited (code none, signal SIGTERM)')
    expect(said[1]).toBe('[app-end]   under the app: left.exe pid 1201, parent 1000, started 2026-12-17T20:00:05.000Z: left.exe --key <x>')
    expect(said[2]).toBe('[app-end]   others started since the app was: service.exe 1400')
  })

  it('says the app itself still runs, and a list that cannot be read', async () => {
    const { came, said } = await run(new Child(), async () => { throw new Error('secret list') })
    expect(came).toBe(false)
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('has NOT exited; the process list could not be read: <x> list')
  })

  it('says when no process can be the holder', () => {
    expect(survivorLines({ under: [], parentGone: [], others: [] }, 'has exited', 5_000, scrub)).toHaveLength(2)
  })
})

describe('with real processes', () => {
  let child: ChildProcess | undefined
  let left: number | undefined
  afterEach(() => {
    for (const pid of [child?.pid, left]) if (pid) { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
  })

  it('names a program left running on the output of one that was ended, and closes once that program ends', async () => {
    const since = Date.now()
    const holder = 'setTimeout(() => {}, 60000) // app-end-holder'
    // Detached: libuv ends a Windows child that is not, with its parent.
    child = spawn(process.execPath, ['-e', `const c = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(holder)}], { detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] }); c.unref(); process.stdout.write('left ' + c.pid + ';'); setInterval(() => {}, 1000)`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const app = child
    const watch = watchClose(app)
    left = await new Promise<number>((ok) => {
      let out = ''
      app.stdout!.on('data', (b: Buffer) => { out += b.toString(); const m = /left (\d+);/.exec(out); if (m) ok(Number(m[1])) })
    })
    app.stderr!.resume()
    app.kill('SIGKILL')
    const said: string[] = []
    expect(await readAppEnd({ child: app, watch, since, ended: [], scrub: (s) => s, say: (l) => said.push(l), waitMs: 1_000 })).toBe(false)
    expect(said[0]).toContain('has exited')
    expect(said.find((l) => l.includes(`pid ${left},`))).toMatch(new RegExp(`parent ${app.pid}|its parent is gone`))
    const closed = new Promise<void>((ok) => { app.once('close', () => ok()) })
    process.kill(left, 'SIGKILL')
    await closed
  }, 60_000)
})

describe('the close helper', () => {
  const src = readFileSync(resolve(__dirname, '../e2e/helpers/electron-app.ts'), 'utf8').replace(/\r\n/g, '\n')
  const fn = src.slice(src.indexOf('export async function closeIsolatedApp'), src.indexOf('/** Best-effort recursive size'))

  it('watches before the close, reads after the tree kill, and before the data dir goes; it ends nothing the reading names', () => {
    const order = ['watchClose(child)', 'a.app.close()', 'killProcessTree(pid)', 'a.app.process().kill()', 'await readAppEnd(', 'fs.rmSync(a.dataDir'].map((s) => fn.indexOf(s))
    expect(order.every((i) => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(readFileSync(resolve(__dirname, '../e2e/helpers/app-end.ts'), 'utf8')).not.toMatch(/process\.kill|\.kill\(|Stop-Process/)
  })
})
