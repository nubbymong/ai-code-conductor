/**
 * 2.1.3-beta.40, lane QUITTIME40 (issue 801, the check's user-path finding): the user's own Close all, with a tab open, in the built app
 * (tests/e2e/services-sentinel-v4.spec.ts, its last test). The e2e close ends the app by a SECOND quit, which is the user overriding their own
 * dialog: it never runs the user's Close all path (session:gracefulExit, close-sessions.ts). This is what the spec reads of that path, pinned
 * against stand-ins (tests/e2e/helpers/user-close.ts imports no Playwright): when the window was hidden, and whether it was off the screen
 * for the session wait; no file is written and no process started.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  HIDDEN_FOR_WAIT_MIN_MS, armHideStamp, parseHideStamp, userCloseLine, userCloseProblems, userCloseReading,
} from '../e2e/helpers/user-close'

/** A main window that says when it is hidden, and what isVisible says then. */
function fakeWindow(visibleAtHide: boolean) {
  let onHide: (() => void) | null = null
  return {
    once: (event: string, fn: () => void) => { if (event === 'hide') onHide = fn },
    isVisible: () => visibleAtHide,
    hide: () => { const f = onHide; onHide = null; f?.() },
    armed: () => onHide !== null,
  }
}
const electronOf = (...windows: Array<ReturnType<typeof fakeWindow>>) => ({ BrowserWindow: { getAllWindows: () => windows } })
const hostWith = (written: Array<[string, string]>) => ({
  getBuiltinModule: () => ({ writeFileSync: (p: string, t: string) => { written.push([p, t]) } }),
  mainModule: null,
})

describe('armHideStamp: runs in main, writes when the window was hidden and what isVisible said then', () => {
  it('arms one listener on the first window, and at the hide writes the time and isVisible (false: the window is off the screen)', () => {
    const w = fakeWindow(false)
    const written: Array<[string, string]> = []
    expect(armHideStamp(electronOf(w), 'C:/x/hide.json', hostWith(written))).toBe('armed')
    expect(w.armed()).toBe(true)
    expect(written).toEqual([])
    const before = Date.now()
    w.hide()
    expect(written).toHaveLength(1)
    expect(written[0][0]).toBe('C:/x/hide.json')
    const got = JSON.parse(written[0][1]) as { at: number; visible: boolean }
    expect(got.visible).toBe(false)
    expect(got.at).toBeGreaterThanOrEqual(before)
    expect(got.at).toBeLessThanOrEqual(Date.now())
  })

  it('writes isVisible true when the window still says it is visible at the hide: the spec then fails on it', () => {
    const w = fakeWindow(true)
    const written: Array<[string, string]> = []
    armHideStamp(electronOf(w), 'f', hostWith(written))
    w.hide()
    expect(JSON.parse(written[0][1]).visible).toBe(true)
  })

  it('says why it is not armed: no window, or no way to write the file', () => {
    expect(armHideStamp(electronOf(), 'f', hostWith([]))).toBe('no window')
    expect(armHideStamp(electronOf(fakeWindow(false)), 'f', { getBuiltinModule: () => { throw new Error('no') }, mainModule: null })).toBe('no fs')
  })

  it('takes the file module from process.mainModule.require when getBuiltinModule is not there', () => {
    const w = fakeWindow(false)
    const written: Array<[string, string]> = []
    const host = { mainModule: { require: () => ({ writeFileSync: (p: string, t: string) => { written.push([p, t]) } }) } }
    expect(armHideStamp(electronOf(w), 'f', host)).toBe('armed')
    w.hide()
    expect(written).toHaveLength(1)
  })

  it('a file that cannot be written does not throw out of the hide', () => {
    const w = fakeWindow(false)
    armHideStamp(electronOf(w), 'f', { getBuiltinModule: () => ({ writeFileSync: () => { throw new Error('EPERM') } }), mainModule: null })
    expect(() => w.hide()).not.toThrow()
  })

  it('is self-contained: Playwright sends its source text to main, so it names nothing from this module', () => {
    const src = armHideStamp.toString()
    for (const name of ['parseHideStamp', 'userCloseReading', 'HIDDEN_FOR_WAIT_MIN_MS']) expect(src, name).not.toContain(name)
  })
})

describe('parseHideStamp', () => {
  it('reads the file the hook wrote, and nothing else', () => {
    expect(parseHideStamp('{"at":1797571713636,"visible":false}')).toEqual({ at: 1797571713636, visible: false })
    expect(parseHideStamp('{"at":1797571713636,"visible":true}')).toEqual({ at: 1797571713636, visible: true })
    expect(parseHideStamp(null)).toBeNull()
    expect(parseHideStamp('')).toBeNull()
    expect(parseHideStamp('not json')).toBeNull()
    expect(parseHideStamp('{"at":"x","visible":false}')).toBeNull()
    expect(parseHideStamp('{"at":1797571713636}')).toBeNull()
  })
})

describe('userCloseReading and what it is judged by', () => {
  const T = 1_797_571_000_000
  it('reads the press to the hide and to the exit, in ms', () => {
    const r = userCloseReading({ pressedAt: T, hide: { at: T + 120, visible: false }, exitAt: T + 5_340 })
    expect(r).toEqual({ hiddenMs: 120, visibleAtHide: false, hiddenForMs: 5_220, exitMs: 5_340 })
    expect(userCloseProblems(r)).toEqual([])
  })

  it('says each reason it is not a pass: no hide read, a window still visible, a hide too late to cover the wait, no end', () => {
    expect(userCloseProblems(userCloseReading({ pressedAt: T, hide: null, exitAt: T + 5_300 })).join(' ')).toMatch(/hide was not read/)
    expect(userCloseProblems(userCloseReading({ pressedAt: T, hide: { at: T + 50, visible: true }, exitAt: T + 5_300 })).join(' ')).toMatch(/still visible/)
    const late = userCloseReading({ pressedAt: T, hide: { at: T + 4_000, visible: false }, exitAt: T + 5_300 })
    expect(userCloseProblems(late).join(' ')).toContain(`${HIDDEN_FOR_WAIT_MIN_MS} ms`)
    expect(userCloseProblems(userCloseReading({ pressedAt: T, hide: { at: T + 50, visible: false }, exitAt: null })).join(' ')).toMatch(/did not end/)
  })

  it('the wait it must cover is under the 5 s cap, so a tab that ends a little early is still a pass', () => {
    expect(HIDDEN_FOR_WAIT_MIN_MS).toBeGreaterThanOrEqual(2_000)
    expect(HIDDEN_FOR_WAIT_MIN_MS).toBeLessThan(5_000)
  })

  it('prints one line with the three times, scrub-free, for a pass and for a miss', () => {
    expect(userCloseLine(userCloseReading({ pressedAt: T, hide: { at: T + 120, visible: false }, exitAt: T + 5_340 })))
      .toBe("[quit-time] the user's Close all with a tab that does not end: window hidden 120 ms after the press (isVisible false), process ended 5340 ms after it (hidden for 5220 ms of that)")
    expect(userCloseLine(userCloseReading({ pressedAt: T, hide: null, exitAt: null })))
      .toBe("[quit-time] the user's Close all with a tab that does not end: window hide not read, process did not end")
  })
})

describe('the Services spec uses it', () => {
  const spec = readFileSync(resolve(__dirname, '../e2e/services-sentinel-v4.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  it('its last test closes the first app by the e2e quit, then presses Close all in a second app whose tab does not end, and reads the hide and the exit', () => {
    const at = spec.indexOf("test('Close all with a tab that does not end")
    expect(at, 'the user-path test').toBeGreaterThan(0)
    const body = spec.slice(at)
    expect(body).toContain('armHideStamp')
    expect(body).toContain("getByTestId('close-dialog-discard')")
    expect(body).toContain('userCloseProblems(')
    expect(body).toContain('userCloseLine(')
    expect(body.indexOf('closeIsolatedApp(ctx)'), 'the first app is closed by the e2e quit first').toBeGreaterThan(0)
    expect(body.indexOf('closeIsolatedApp(ctx)')).toBeLessThan(body.indexOf('launchIsolatedApp('))
  })

  // Run 50289043411 pressed Close all 2.7 s after the launch, with no tab's CLI started yet, and the app ended in 281 ms: the press
  // proved nothing. The test now waits for a held-<pid> file, which only a stand-in running in a TAB writes (e2e-services-stand-in.test.ts),
  // before it presses, and prints how many tabs held a CLI at that moment. Mutations to prove this can fail: press before the wait,
  // drop the wait, or drop the line that prints the count.
  it('presses Close all only once a tab holds the stand-in CLI: the held- poll comes after the launch, before the line that counts it and before the press', () => {
    const at = spec.indexOf("test('Close all with a tab that does not end")
    const body = spec.slice(at)
    const launch = body.indexOf('launchIsolatedApp(')
    const poll = body.indexOf("expect.poll(held, { message: 'a tab runs the stand-in that ignores its exit keys'")
    const counted = body.indexOf('[quit-time] tabs holding a CLI that ignores its exit keys when Close all is pressed')
    const press = body.indexOf("getByTestId('close-dialog-discard').click()")
    expect(launch, 'the second app').toBeGreaterThan(0)
    expect(body, 'held counts only the stand-in\'s own held- files').toContain("startsWith('held-')")
    expect(poll, 'the poll for a held CLI').toBeGreaterThan(launch)
    expect(body.slice(poll, poll + 400), 'it waits for more than none').toContain('toBeGreaterThan(0)')
    expect(counted, 'the count is printed').toBeGreaterThan(poll)
    expect(press, 'the press').toBeGreaterThan(counted)
    expect(body.slice(launch, launch + 400), 'the second app runs the stubborn stand-in').toContain('installStandIn(path.join(dataDir, \'stand-in\'), true)')
  })
})
