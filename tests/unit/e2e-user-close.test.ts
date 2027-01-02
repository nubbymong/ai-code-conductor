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
  HIDDEN_FOR_WAIT_MIN_MS, USER_CLOSE_HANG_MS, USER_CLOSE_QUIT_MAX_MS, armHideStamp, parseHideStamp, parseStampTimes, userCloseLine, userCloseProblems, userCloseReading,
} from '../e2e/helpers/user-close'

/** A main window that says when it is hidden (and shown again), and what isVisible says then. */
function fakeWindow(visibleAtHide: boolean) {
  let onHide: (() => void) | null = null
  let onShow: (() => void) | null = null
  return {
    once: (event: string, fn: () => void) => { if (event === 'hide') onHide = fn; if (event === 'show') onShow = fn },
    isVisible: () => visibleAtHide,
    hide: () => { const f = onHide; onHide = null; f?.() },
    show: () => { const f = onShow; onShow = null; f?.() },
    armed: () => onHide !== null,
    watchingShow: () => onShow !== null,
  }
}
/** The app's 'quit' event, which fires once, at the end of the quit. */
function fakeApp() {
  let onQuit: (() => void) | null = null
  return { once: (event: string, fn: () => void) => { if (event === 'quit') onQuit = fn }, quit: () => { const f = onQuit; onQuit = null; f?.() }, armed: () => onQuit !== null }
}
const electronOf = (...windows: Array<ReturnType<typeof fakeWindow>>) => ({ BrowserWindow: { getAllWindows: () => windows } })
const electronWithApp = (app: ReturnType<typeof fakeApp>, ...windows: Array<ReturnType<typeof fakeWindow>>) => ({ app, BrowserWindow: { getAllWindows: () => windows } })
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
    for (const name of ['parseHideStamp', 'parseStampTimes', 'userCloseReading', 'HIDDEN_FOR_WAIT_MIN_MS', 'USER_CLOSE_QUIT_MAX_MS', 'USER_CLOSE_HANG_MS']) expect(src, name).not.toContain(name)
  })

  // QSTALL40 (issue 808, round 2): the press to the app's 'quit' event is the app's own part of a quit (its 5 s cap, its teardown); what comes after it is
  // Chromium's own shutdown, which the disk decides (2 of 10 probe closes lingered 2.8 and 5.4 s past the bound for no fault of the app).
  it('stamps the quit event too, into the same file, beside the hide it wrote', () => {
    const w = fakeWindow(false)
    const app = fakeApp()
    const written: Array<[string, string]> = []
    expect(armHideStamp(electronWithApp(app, w), 'C:/x/hide.json', hostWith(written))).toBe('armed')
    expect(app.armed(), 'one listener on the app\'s quit').toBe(true)
    w.hide()
    app.quit()
    expect(written.length).toBeGreaterThanOrEqual(2)
    expect(written.every(([file]) => file === 'C:/x/hide.json'), 'one file').toBe(true)
    const last = JSON.parse(written[written.length - 1][1]) as { at: number; visible: boolean; quitAt: number }
    expect(last.visible, 'the hide is still in it').toBe(false)
    expect(typeof last.at).toBe('number')
    expect(last.quitAt).toBeGreaterThanOrEqual(last.at)
  })

  it('stamps the quit when there was no hide, so a missing hide does not hide the quit', () => {
    const app = fakeApp()
    const written: Array<[string, string]> = []
    armHideStamp(electronWithApp(app, fakeWindow(false)), 'f', hostWith(written))
    app.quit()
    expect(parseStampTimes(written[written.length - 1][1]).quitAt).toEqual(expect.any(Number))
    expect(parseHideStamp(written[written.length - 1][1]), 'and no hide is read').toBeNull()
  })

  it('arms with no app given (the unit stand-ins above have none), and a quit that cannot be hooked does not throw', () => {
    expect(armHideStamp(electronOf(fakeWindow(false)), 'f', hostWith([]))).toBe('armed')
    const broken = { app: { once: () => { throw new Error('no event') } }, BrowserWindow: { getAllWindows: () => [fakeWindow(false)] } }
    expect(armHideStamp(broken, 'f', hostWith([]))).toBe('armed')
  })

  it('a window shown again after its hide is stamped: the give-back came while the app was quitting', () => {
    const w = fakeWindow(false)
    const written: Array<[string, string]> = []
    armHideStamp(electronOf(w), 'f', hostWith(written))
    expect(w.watchingShow(), 'no show is watched before the hide: a show before it is the test\'s own').toBe(false)
    w.hide()
    expect(w.watchingShow(), 'watched from the hide').toBe(true)
    expect(parseStampTimes(written[written.length - 1][1]).shownAt).toBeNull()
    w.show()
    expect(parseStampTimes(written[written.length - 1][1]).shownAt).toEqual(expect.any(Number))
    expect(parseHideStamp(written[written.length - 1][1]), 'the hide is kept').toEqual({ at: expect.any(Number), visible: false })
  })

  it('a file that cannot be written does not throw out of the quit or the show either', () => {
    const w = fakeWindow(false)
    const app = fakeApp()
    armHideStamp(electronWithApp(app, w), 'f', { getBuiltinModule: () => ({ writeFileSync: () => { throw new Error('EPERM') } }), mainModule: null })
    w.hide()
    expect(() => app.quit()).not.toThrow()
    expect(() => w.show()).not.toThrow()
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

describe('parseStampTimes', () => {
  it('reads the quit and the show the hook wrote, each null when it is not there or not a time', () => {
    expect(parseStampTimes('{"at":1,"visible":false,"quitAt":1797571718900}')).toEqual({ quitAt: 1797571718900, shownAt: null })
    expect(parseStampTimes('{"at":1,"visible":false,"shownAt":1797571714000}')).toEqual({ quitAt: null, shownAt: 1797571714000 })
    expect(parseStampTimes('{"quitAt":"x","shownAt":true}')).toEqual({ quitAt: null, shownAt: null })
    expect(parseStampTimes('{"at":1,"visible":false}')).toEqual({ quitAt: null, shownAt: null })
    expect(parseStampTimes(null)).toEqual({ quitAt: null, shownAt: null })
    expect(parseStampTimes('')).toEqual({ quitAt: null, shownAt: null })
    expect(parseStampTimes('not json')).toEqual({ quitAt: null, shownAt: null })
  })
})

describe('userCloseReading and what it is judged by', () => {
  const T = 1_797_571_000_000
  /** What a good close reads: hidden at 120 ms, the app's quit event at 5.3 s, the process ended a moment after. */
  const good = () => userCloseReading({ pressedAt: T, hide: { at: T + 120, visible: false }, exitAt: T + 5_340, quitAt: T + 5_262 })

  it('reads the press to the hide, to the quit event and to the exit, in ms', () => {
    const r = good()
    expect(r).toEqual({ hiddenMs: 120, visibleAtHide: false, hiddenForMs: 5_220, quitMs: 5_262, shownAfterHide: false, exitMs: 5_340 })
    expect(userCloseProblems(r)).toEqual([])
  })

  // QSTALL40: the bound is on the app's own part. Run 50299732429 ended 11,234 ms after the press and the probe 8,877 ms, with the quit event at
  // 5.26 s: Chromium's shutdown flush decides the rest, so a bound on the exit would be red for a cause the app does not hold (2 of 10 closes of
  // probe run 50329811473 lingered to 7.8 and 10.7 s with the quit on time).
  it('is judged by the press to the quit event: 7 s, not the exit', () => {
    expect(USER_CLOSE_QUIT_MAX_MS).toBe(7_000)
    const at = (quitMs: number, exitMs: number) => userCloseProblems(userCloseReading({ pressedAt: T, hide: { at: T + 60, visible: false }, exitAt: T + exitMs, quitAt: T + quitMs }))
    expect(at(7_000, 7_100), 'at the bound').toEqual([])
    const late = at(7_001, 7_100)
    expect(late).toHaveLength(1)
    expect(late[0]).toContain('7001 ms')
    expect(late[0]).toContain('quit')
    expect(at(5_262, 10_677), 'an exit of 10.7 s is a reading, not a fault of the app').toEqual([])
    expect(at(5_262, USER_CLOSE_HANG_MS), 'however long it was: one that came was inside the wait').toEqual([])
  })

  // Round 3: the spec waits for the end up to the ceiling and no longer, so a later end is no end. One reason says it, with the ceiling in it; a second line
  // on an end past the ceiling could never be written.
  it('a process that has not ended at the hang ceiling is the one reason for a hang, and names the ceiling (above the 5 s cap and Chromium\'s own 10 s)', () => {
    expect(USER_CLOSE_HANG_MS).toBeGreaterThanOrEqual(5_000 + 10_000 + 3_000)
    const r = userCloseReading({ pressedAt: T, hide: { at: T + 60, visible: false }, exitAt: null, quitAt: T + 5_300 })
    expect(userCloseProblems(r)).toEqual([`the process did not end by itself within ${USER_CLOSE_HANG_MS} ms of Close all`])
    expect(readFileSync(resolve(__dirname, '../e2e/helpers/user-close.ts'), 'utf8'), 'no line that cannot be reached').not.toContain('> USER_CLOSE_HANG_MS')
  })

  it('a quit event that was not read is a reason too: a bound nothing reads would pass whatever the app did', () => {
    const r = userCloseReading({ pressedAt: T, hide: { at: T + 120, visible: false }, exitAt: T + 5_340 })
    expect(r.quitMs).toBeNull()
    expect(userCloseProblems(r).join(' ')).toMatch(/quit event was not read/)
  })

  it('a window shown again after its hide is a reason: the give-back showed the window again during the quit', () => {
    const r = userCloseReading({ pressedAt: T, hide: { at: T + 120, visible: false }, exitAt: T + 5_340, quitAt: T + 5_262, shownAt: T + 5_000 })
    expect(r.shownAfterHide).toBe(true)
    expect(userCloseProblems(r).join(' ')).toMatch(/shown again/)
    expect(good().shownAfterHide).toBe(false)
  })

  it('says each reason it is not a pass: no hide read, a window still visible, a hide too late to cover the wait, no end', () => {
    expect(userCloseProblems(userCloseReading({ pressedAt: T, hide: null, exitAt: T + 5_300 })).join(' ')).toMatch(/hide was not read/)
    expect(userCloseProblems(userCloseReading({ pressedAt: T, hide: { at: T + 50, visible: true }, exitAt: T + 5_300, quitAt: T + 5_250 })).join(' ')).toMatch(/still visible/)
    const late = userCloseReading({ pressedAt: T, hide: { at: T + 4_000, visible: false }, exitAt: T + 5_300, quitAt: T + 5_250 })
    expect(userCloseProblems(late).join(' ')).toContain(`${HIDDEN_FOR_WAIT_MIN_MS} ms`)
    expect(userCloseProblems(userCloseReading({ pressedAt: T, hide: { at: T + 50, visible: false }, exitAt: null })).join(' ')).toMatch(/did not end/)
  })

  it('the wait it must cover is under the 5 s cap, so a tab that ends a little early is still a pass', () => {
    expect(HIDDEN_FOR_WAIT_MIN_MS).toBeGreaterThanOrEqual(2_000)
    expect(HIDDEN_FOR_WAIT_MIN_MS).toBeLessThan(5_000)
  })

  it('prints one line with the times, scrub-free, for a pass and for a miss', () => {
    expect(userCloseLine(good()))
      .toBe("[quit-time] the user's Close all with a tab that does not end: window hidden 120 ms after the press (isVisible false), quit event 5262 ms after it, process ended 5340 ms after it (hidden for 5220 ms of that)")
    expect(userCloseLine(userCloseReading({ pressedAt: T, hide: null, exitAt: null })))
      .toBe("[quit-time] the user's Close all with a tab that does not end: window hide not read, quit event not read, process did not end")
    expect(userCloseLine(userCloseReading({ pressedAt: T, hide: { at: T + 60, visible: false }, exitAt: T + 5_340, quitAt: T + 5_262, shownAt: T + 5_100 })))
      .toContain('window shown again after the hide')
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
    const firstClose = body.search(/closeIsolatedApp\(ctx[,)]/)
    expect(firstClose, 'the first app is closed by the e2e quit first').toBeGreaterThan(0)
    expect(firstClose).toBeLessThan(body.indexOf('launchIsolatedApp('))
  })

  // Round 3: the process may take up to Chromium's own shutdown after the app's part, and pass; the title promises what is judged.
  it('its title says what is judged, the app\'s quit event at the 5 s cap, not the process\'s end', () => {
    const title = /test\('(Close all with a tab that does not end(?:[^'\\]|\\.)*)'/.exec(spec)?.[1]
    expect(title).toContain('quit event comes at the 5 s cap')
    expect(title).not.toContain('the app ends at')
  })

  // QSTALL40: the spec hands the times the hook wrote to the reading, and waits for the exit up to the hang ceiling, not for 20 s written out.
  it('reads the quit and the show from the stamp file, and waits for the process\'s end up to the hang ceiling', () => {
    const at = spec.indexOf("test('Close all with a tab that does not end")
    const body = spec.slice(at)
    expect(body).toContain('parseStampTimes(stamp)')
    expect(body).toContain('userCloseReading({ pressedAt, hide: parseHideStamp(stamp), exitAt: end.at, ...parseStampTimes(stamp) })')
    expect(body).toContain('watch.wait(USER_CLOSE_HANG_MS)')
    expect(body).not.toContain('watch.wait(20_000)')
    expect(spec).toContain('USER_CLOSE_HANG_MS')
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
