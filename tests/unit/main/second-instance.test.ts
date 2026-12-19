// A second launch while the app runs (the single-instance lock's
// 'second-instance' event) brings the main window forward, and never throws
// when that window is already gone: on Windows the app can outlive its window
// (a sign-in window finishing, the quit's teardown), and index.ts keeps the
// destroyed window's reference. Asking a destroyed window isMinimized() throws
// in the main process.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const logged: string[] = []
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { logged.push(a.map(String).join(' ')) },
  logError: (...a: unknown[]) => { logged.push(a.map(String).join(' ')) },
  logWarn: (...a: unknown[]) => { logged.push(a.map(String).join(' ')) },
}))

const { focusExistingWindow } = await import('../../../src/main/second-instance')

/** A main window as Electron's behaves: once destroyed, any other call throws. */
function fakeWindow(opts: { destroyed?: boolean; minimized?: boolean } = {}) {
  const calls: string[] = []
  let destroyed = opts.destroyed === true
  const guard = (name: string) => {
    calls.push(name)
    if (destroyed) throw new TypeError('Object has been destroyed')
  }
  return {
    calls,
    destroy() { destroyed = true },
    isDestroyed() { calls.push('isDestroyed'); return destroyed },
    isMinimized() { guard('isMinimized'); return opts.minimized === true },
    restore() { guard('restore') },
    focus() { guard('focus') },
  }
}

beforeEach(() => { logged.length = 0 })

describe('a second launch with the main window gone', () => {
  it('a destroyed window: no throw, nothing asked of it but whether it is destroyed, one INFO line', () => {
    const win = fakeWindow({ destroyed: true })
    expect(() => focusExistingWindow(win)).not.toThrow()
    expect(win.calls).toEqual(['isDestroyed'])
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatch(/launched again while its window is closed or closing/)
  })

  it('no window at all: no throw, one INFO line', () => {
    expect(() => focusExistingWindow(null)).not.toThrow()
    expect(() => focusExistingWindow(undefined)).not.toThrow()
    expect(logged).toHaveLength(2)
  })
})

describe('a second launch with the main window up', () => {
  it('a minimized window is restored, then focused', () => {
    const win = fakeWindow({ minimized: true })
    focusExistingWindow(win)
    expect(win.calls).toEqual(['isDestroyed', 'isMinimized', 'restore', 'focus'])
    expect(logged).toEqual([])
  })

  it('a window that is not minimized is only focused', () => {
    const win = fakeWindow()
    focusExistingWindow(win)
    expect(win.calls).toEqual(['isDestroyed', 'isMinimized', 'focus'])
  })
})

describe("index.ts hands its 'second-instance' event to focusExistingWindow", () => {
  // index.ts cannot be imported in a unit test (it boots the app): this pins
  // the listener's shape, as window-ipc-registered-once.test.ts does.
  const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
  it('the listener calls focusExistingWindow(mainWindow, ...) and asks the window nothing itself', () => {
    const at = src.indexOf("app.on('second-instance'")
    expect(at, "an app.on('second-instance') listener").toBeGreaterThan(0)
    const end = src.indexOf('\n    })', at)
    expect(end).toBeGreaterThan(at)
    const body = src.slice(at, end)
    expect(body).toContain('focusExistingWindow(mainWindow')
    expect(body).not.toMatch(/mainWindow\.(isMinimized|restore|focus|show)\(/)
    expect(src).toMatch(/import \{ focusExistingWindow \} from '\.\/second-instance'/)
    // It never makes a window mid-teardown.
    expect(body).not.toMatch(/createWindow\(/)
  })
})

describe('a second launch while the window is hidden for the user\'s close (2.1.3-beta.40, QUITTIME40)', () => {
  // The close hides the window for the up-to-5 s session wait (close-sessions.ts). focus() on a hidden window shows nothing, and the new
  // start ends on the single-instance lock: the launch would be lost. One relaunch is asked instead, which the app takes when it exits.
  const during = (over: Partial<{ closing: () => boolean; relaunch: () => void }> = {}) => ({ closing: () => true, relaunch: vi.fn(), ...over })

  it('asks for one relaunch and touches the window not at all: no restore, no focus, no show', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    const win = fakeWindow()
    const d = during()
    focus(win, d)
    expect(d.relaunch).toHaveBeenCalledTimes(1)
    expect(win.calls).toEqual([])
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatch(/relaunch/)
  })

  it('asks on each launch during the close, and never touches a window: the ask is a flag in close-sessions.ts, so any number of launches is one relaunch', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    const d = during()
    const win = fakeWindow()
    focus(win, d)
    focus(win, d)
    focus(null, d)
    expect(d.relaunch).toHaveBeenCalledTimes(3)
    expect(win.calls).toEqual([])
  })

  it('a window that is not in a close is brought forward as before, and no relaunch is asked', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    const win = fakeWindow({ minimized: true })
    const d = during({ closing: () => false })
    focus(win, d)
    expect(d.relaunch).not.toHaveBeenCalled()
    expect(win.calls).toEqual(['isDestroyed', 'isMinimized', 'restore', 'focus'])
  })

  it('a relaunch that throws does not throw out of the listener, and the window is still left alone', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    const d = during({ relaunch: vi.fn(() => { throw new Error('no') }) })
    const win = fakeWindow()
    expect(() => focus(win, d)).not.toThrow()
    expect(() => focus(win, d)).not.toThrow()
    expect(win.calls).toEqual([])
  })
})

describe('a second launch after the quit teardown ran (check of the merged tip, QUITTIME40)', () => {
  // The relaunch flag is read once, early in the synchronous quit teardown. A launch that arrives while the teardown runs, or in the will-quit hold of
  // the session helper after it, is queued until the teardown returns and so lands after that read: with the window still hidden it asked a relaunch
  // that nobody read, and the launch was lost (the log line could not be written either: the logger is closed by then). Once the teardown has run the
  // quit cannot be taken back, so the reason for a flag no longer applies: the relaunch is made at once.
  const after = (over: Partial<{ tornDown: () => boolean; relaunchNow: () => void; closing: () => boolean; relaunch: () => void }> = {}) => ({
    closing: () => true, relaunch: vi.fn(), tornDown: () => true, relaunchNow: vi.fn(), ...over,
  })

  it('makes the relaunch now, asks no flag and touches the window not at all, whether or not the window is still hidden for a close', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    for (const closing of [true, false]) {
      const win = fakeWindow({ minimized: true })
      const d = after({ closing: () => closing })
      focus(win, d)
      expect(d.relaunchNow, `closing ${closing}`).toHaveBeenCalledTimes(1)
      expect(d.relaunch, 'the flag is for a quit that can still be taken back').not.toHaveBeenCalled()
      expect(win.calls).toEqual([])
    }
  })

  it('a window that is gone, or none, is left the same way: the relaunch is still made', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    const d = after()
    focus(fakeWindow({ destroyed: true }), d)
    focus(null, d)
    expect(d.relaunchNow).toHaveBeenCalledTimes(2)
  })

  it('before the teardown it changes nothing: the flag is asked while the window is hidden for a close, and the window is brought forward otherwise', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    const hidden = after({ tornDown: () => false })
    focus(fakeWindow(), hidden)
    expect(hidden.relaunch).toHaveBeenCalledTimes(1)
    expect(hidden.relaunchNow).not.toHaveBeenCalled()
    const up = after({ tornDown: () => false, closing: () => false })
    const win = fakeWindow({ minimized: true })
    focus(win, up)
    expect(up.relaunch).not.toHaveBeenCalled()
    expect(up.relaunchNow).not.toHaveBeenCalled()
    expect(win.calls).toEqual(['isDestroyed', 'isMinimized', 'restore', 'focus'])
  })

  it('a relaunch that throws, or a read of the teardown state that throws, never throws out of the listener', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    expect(() => focus(fakeWindow(), after({ relaunchNow: vi.fn(() => { throw new Error('no') }) }))).not.toThrow()
    const win = fakeWindow()
    expect(() => focus(win, after({ tornDown: () => { throw new Error('no') }, closing: () => false }))).not.toThrow()
    expect(win.calls, 'a state that cannot be read is no teardown: the window is brought forward').toEqual(['isDestroyed', 'isMinimized', 'focus'])
  })

  it('says it in one line, with no path and no argument of the launch', async () => {
    vi.resetModules()
    const { focusExistingWindow: focus } = await import('../../../src/main/second-instance')
    focus(fakeWindow(), after())
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatch(/after its quit teardown ran/)
  })
})

describe("index.ts hands the close to the second-instance listener", () => {
  const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
  it('the listener passes whether the window is hidden for a close that ends the app, and the relaunch; it never relaunches on its own', () => {
    const at = src.indexOf("app.on('second-instance'")
    const body = src.slice(at, src.indexOf('\n    })', at))
    expect(body).toMatch(/focusExistingWindow\(mainWindow, \{/)
    expect(body).toContain('windowHiddenForClose()')
    expect(body).toContain('relaunch: () => askRelaunch()')
    expect(body, 'app.relaunch cannot be taken back: it is called at the quit (close-sessions.test.ts)').not.toContain('app.relaunch(')
    // Once the quit teardown has run the quit cannot be taken back: the launch makes the relaunch at once, through the one place that makes it.
    expect(body).toContain('tornDown: () => closeCoordinator.state().tornDown')
    expect(body).toMatch(/relaunchNow: \(\) => makeRelaunch\(/)
    // macOS keeps the app up after a window's red button: a relaunch asked there would fire at the user's next quit. Only a close that ends the app counts.
    expect(body).toMatch(/process\.platform !== 'darwin' \|\| closeCoordinator\.state\(\)\.quitRequested/)
  })
})
