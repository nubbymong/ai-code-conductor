// The app's own process ending under an e2e test (tests/e2e/helpers/app-exit.ts,
// 2.1.3-beta.40, lane SNAPD740): the Snap spec's D7 lost the app twice to an
// exit of its own (0xC0000374), and its finally's app.evaluate then hid the
// first error and the exit code behind "Target page, context or browser has
// been closed". Pure: the app's process is a stand-in object, no process starts.
import { EventEmitter } from 'events'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { appExit, appExitWithin, exitWords, setBackWhileRunning, withAppExit, type AppProcess } from '../e2e/helpers/app-exit'

/** The app's process as Playwright's app.process() shows it; `end` is Node seeing its exit. */
function proc(): AppProcess & { exitCode: number | null; signalCode: string | null; end: (code: number | null, signal?: string | null) => void } {
  const e = new EventEmitter()
  const p = {
    exitCode: null as number | null,
    signalCode: null as string | null,
    once: (ev: 'exit', l: () => void) => e.once(ev, l),
    removeListener: (ev: 'exit', l: () => void) => e.removeListener(ev, l),
    end: (code: number | null, signal: string | null = null) => {
      p.exitCode = code
      p.signalCode = signal
      e.emit('exit')
    },
  }
  return p
}

const CLOSED = 'electronApplication.evaluate: Target page, context or browser has been closed'

describe('how the app ended, in words', () => {
  it('names a Windows status code in hex with its name, as D7 saw it', () => {
    expect(exitWords({ code: 3221226356, signal: null })).toBe('code 3221226356 (0xC0000374, STATUS_HEAP_CORRUPTION), signal none')
    expect(exitWords({ code: -1073741819, signal: null })).toBe('code -1073741819 (0xC0000005, STATUS_ACCESS_VIOLATION), signal none')
    expect(exitWords({ code: 3221225477 + 1, signal: null })).toBe('code 3221225478 (0xC0000006), signal none')
  })

  it('says a small code and a signal as they are', () => {
    expect(exitWords({ code: 1, signal: null })).toBe('code 1, signal none')
    expect(exitWords({ code: null, signal: 'SIGKILL' })).toBe('code none, signal SIGKILL')
  })

  it('is null while Node has not seen the exit, and how it ended once it has', () => {
    const p = proc()
    expect(appExit(p)).toBeNull()
    expect(appExit(undefined)).toBeNull()
    p.end(3221226356)
    expect(appExit(p)).toEqual({ code: 3221226356, signal: null })
  })

  it('waits for an exit that comes within its bound, and answers null for one that does not', async () => {
    const p = proc()
    setTimeout(() => p.end(3221226356), 10)
    expect(await appExitWithin(p, 1_000)).toEqual({ code: 3221226356, signal: null })
    expect(await appExitWithin(proc(), 20)).toBeNull()
  })

  it('adds the exit to the first error, keeping the error itself', () => {
    const first = new Error('expect(received).toBe(expected)')
    const out = withAppExit(first, { code: 3221226356, signal: null })
    expect(out).toBe(first)
    expect(out.message).toBe("expect(received).toBe(expected)\nthe app's own process had exited (code 3221226356 (0xC0000374, STATUS_HEAP_CORRUPTION), signal none)")
    expect(withAppExit(out, { code: 3221226356, signal: null }).message.match(/had exited/g)).toHaveLength(1)
  })
})

describe('a set-back that needs the app runs only while the app runs', () => {
  it('D7\'s case: the press fails because the app ended, so the press\'s error is thrown with the exit code, and the set-back is never called', async () => {
    const p = proc()
    let setBacks = 0
    const run = setBackWhileRunning(p, async () => {
      p.end(3221226356)
      throw new Error(CLOSED.replace('evaluate', 'firstWindow'))
    }, async () => { setBacks++; throw new Error(CLOSED) })
    await expect(run).rejects.toThrow(/firstWindow: Target page.*\nthe app's own process had exited \(code 3221226356 \(0xC0000374, STATUS_HEAP_CORRUPTION\), signal none\)$/)
    expect(setBacks).toBe(0)
  })

  it('waits for Node to see the exit when the failure came first', async () => {
    const p = proc()
    let setBacks = 0
    const run = setBackWhileRunning(p, async () => {
      setTimeout(() => p.end(3221226356), 10)
      throw new Error('the overlay did not show')
    }, async () => { setBacks++ })
    await expect(run).rejects.toThrow(/the overlay did not show\nthe app's own process had exited/)
    expect(setBacks).toBe(0)
  })

  it('a body that fails while the app runs: the set-back runs, and the body\'s error is thrown, not the set-back\'s', async () => {
    const p = proc()
    let setBacks = 0
    const run = setBackWhileRunning({ ...p, once: () => undefined, removeListener: () => undefined }, async () => { throw new Error('expected 1 line, got 0') }, async () => { setBacks++; throw new Error('set-back failed') })
    await expect(run).rejects.toThrow(/^expected 1 line, got 0$/)
    expect(setBacks).toBe(1)
  })

  it('a body that passes: the set-back runs and its answer is the body\'s; a set-back that fails fails the test, as a finally would', async () => {
    const p = proc()
    const calls: string[] = []
    expect(await setBackWhileRunning(p, async () => { calls.push('body'); return 7 }, async () => { calls.push('set-back') })).toBe(7)
    expect(calls).toEqual(['body', 'set-back'])
    await expect(setBackWhileRunning(p, async () => 1, async () => { throw new Error('set-back failed') })).rejects.toThrow('set-back failed')
  })

  it('a body that passes and then the app has ended: says so with the exit code, and calls no set-back', async () => {
    const p = proc()
    let setBacks = 0
    const run = setBackWhileRunning(p, async () => { p.end(1); return 1 }, async () => { setBacks++ })
    await expect(run).rejects.toThrow(/body passed, and then the app's own process had ended before its set-back\nthe app's own process had exited \(code 1, signal none\)/)
    expect(setBacks).toBe(0)
  })
})

describe('tests/e2e/snap-windows.spec.ts uses it where a call after a failure needs the app', () => {
  const spec = readFileSync(resolve(__dirname, '../e2e/snap-windows.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  const between = (from: string, to: string): string => {
    const a = spec.indexOf(from)
    const b = spec.indexOf(to, a + 1)
    expect(a, from).toBeGreaterThanOrEqual(0)
    expect(b, to).toBeGreaterThan(a)
    return spec.slice(a, b)
  }

  it('D7 sets the helper path back through setBackWhileRunning, with no finally that calls the app', () => {
    const d7 = between('test(`D7 FORCED FAILURE run ${run}', "test('D8 PREVIOUS CHOSEN")
    expect(d7).toContain('await setBackWhileRunning(app.process(), async () => {')
    expect(d7).toMatch(/\}, \(\) => app\.evaluate\(\(_e, p\) => \{ process\.env\.CCC_E2E_SNAP_HELPER = p \}, HELPER\)\)/)
    expect(d7).not.toContain('finally')
  })

  it('the previous Snap\'s press throws the error of what ran while it was open, with the exit code, before it cancels an app that has ended', () => {
    const press = between('async function pressAndCancelPrevious(', '/** D8.1:')
    const ended = press.indexOf('if (failed && ended) throw withAppExit(failed.err, ended)')
    expect(ended).toBeGreaterThan(0)
    expect(ended).toBeLessThan(press.indexOf("ipcMain.emit('SCREENSHOTS:cancel')"))
  })

  it('D12\'s slowing reading sets the page back to rate 1 only while the app runs', () => {
    const slowing = between('async function readSlowing(', '/** A saved picture\'s box')
    expect(slowing).toContain('await setBackWhileRunning(ctx!.app.process(), () => pageLoopMedianMs(), () => set(1))')
    expect(slowing).not.toContain('finally { await set(1) }')
  })

  it('part one\'s close reads no page of an app that has ended, and keeps its exit as the reading', () => {
    const close = between('test.afterAll(async () => {\n    test.setTimeout(120_000)', 'writePart1LaunchEvidence()')
    expect(close).toContain("if (ended) readings.terminalAtClose = `unread: the app's own process had exited (${exitWords(ended)})`")
  })
})
