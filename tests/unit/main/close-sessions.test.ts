// 2.1.3-beta.40, lane QUITTIME40 (issue 801): the sessions' close behind a window that is gone from the screen.
//
// A user's quit with tabs open waited about 5 s with the window up ("Closing...", median 5.05 s over the app's own logs):
// session:gracefulExit ends every session (exit keys, then a force kill at the 5 s cap) and the window stayed on screen
// the whole time. The window is hidden first now; the wait is as long as it was, and the force kill still ends what is left.
// Pure: Electron reaches it only through the deps, so no window is made here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

type Mod = typeof import('../../../src/main/close-sessions')
let mod: Mod

beforeEach(async () => {
  vi.resetModules()
  mod = await import('../../../src/main/close-sessions')
})
afterEach(() => { vi.useRealTimers() })

/** A session wait the test ends itself. */
function gate() {
  let open!: () => void
  let fail!: (e: Error) => void
  const wait = new Promise<void>((res, rej) => { open = res; fail = rej })
  return { wait, open, fail }
}

/** The close the app has asked its window about and waits for (window-close-coordinator.ts): the first one, in every test that does not say otherwise. */
const closeRequest = (): number | null => 1

describe('endSessionsForClose', () => {
  it('hides the window before the session wait starts, and answers only after the wait', async () => {
    const order: string[] = []
    const g = gate()
    const answered = vi.fn()
    const p = mod.endSessionsForClose({
      closeRequest,
      hideWindow: () => { order.push('hide') },
      showWindow: () => { order.push('show') },
      gracefulExitAll: async () => { order.push('wait starts'); await g.wait; order.push('wait ends') },
    }).then(answered)
    await Promise.resolve()
    await Promise.resolve()
    expect(order).toEqual(['hide', 'wait starts'])
    expect(answered, 'the renderer is answered when the sessions have ended, not before').not.toHaveBeenCalled()
    g.open()
    await p
    expect(order).toEqual(['hide', 'wait starts', 'wait ends'])
    expect(answered).toHaveBeenCalledWith(true)
  })

  it('still ends the sessions when the window cannot be hidden (it is gone already)', async () => {
    const wait = vi.fn(async () => {})
    await expect(mod.endSessionsForClose({ closeRequest, hideWindow: () => { throw new Error('Object has been destroyed') }, showWindow: () => {}, gracefulExitAll: wait })).resolves.toBe(true)
    expect(wait).toHaveBeenCalledTimes(1)
  })

  it('passes a failed session wait on to the renderer (its catch allows the close), and the window is still given back', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    const failed = mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => { throw new Error('pty gone') } })
    await expect(failed).rejects.toThrow('pty gone')
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS)
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('gives the window back when the renderer has not allowed the close GIVE_BACK_MS after the sessions ended (a hung page would otherwise leave an app nobody can see), and not before', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    const p = mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: () => new Promise<void>((r) => setTimeout(r, 4_000)) })
    await vi.advanceTimersByTimeAsync(4_000)
    await p
    // The clock starts when the sessions have ended, not when the close began.
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS - 1)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('does not hold the process: every give-back timer it arms is unref\'d', async () => {
    vi.useFakeTimers()
    const unref = vi.fn()
    let armed = 0
    const made = globalThis.setTimeout
    globalThis.setTimeout = ((fn: () => void, ms?: number) => {
      armed++
      const t = made(fn, ms) as unknown as { unref?: () => unknown }
      const real = t.unref?.bind(t)
      t.unref = () => { unref(); return real?.() }
      return t
    }) as unknown as typeof setTimeout
    try {
      await mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: async () => {} })
    } finally { globalThis.setTimeout = made }
    expect(armed, 'the bound at the hide, then the one the end of the wait sets').toBe(2)
    expect(unref).toHaveBeenCalledTimes(armed)
  })
})

describe('windowHiddenForClose', () => {
  it('is false until a close hides the window, true from then, and false again once a new window is made', async () => {
    expect(mod.windowHiddenForClose()).toBe(false)
    const g = gate()
    const p = mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: () => g.wait })
    await Promise.resolve()
    expect(mod.windowHiddenForClose(), 'during the wait').toBe(true)
    g.open()
    await p
    expect(mod.windowHiddenForClose(), 'after it: the window is gone or about to go').toBe(true)
    mod.windowMade()
    expect(mod.windowHiddenForClose()).toBe(false)
  })

  it('is true from the hide on, also when hiding throws: the close is under way either way', async () => {
    const g = gate()
    const p = mod.endSessionsForClose({ closeRequest, hideWindow: () => { throw new Error('gone') }, showWindow: () => {}, gracefulExitAll: () => g.wait })
    await Promise.resolve()
    expect(mod.windowHiddenForClose()).toBe(true)
    g.open()
    await p
  })

  it('is false again when the window was given back: a user who can see it is not in a close', async () => {
    vi.useFakeTimers()
    await mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: async () => {} })
    expect(mod.windowHiddenForClose()).toBe(true)
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS)
    expect(mod.windowHiddenForClose()).toBe(false)
  })
})

describe('a window made while the give-back is armed', () => {
  it('is not shown by it, and is not hidden-for-close (the macOS dock reopen after the red button)', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    await mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => {} })
    mod.windowMade()
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS * 2)
    expect(show).not.toHaveBeenCalled()
    expect(mod.windowHiddenForClose()).toBe(false)
  })

  it('a second close re-arms one give-back, not two', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    const deps = { closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => {} }
    await mod.endSessionsForClose(deps)
    await mod.endSessionsForClose(deps)
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS * 2)
    expect(show).toHaveBeenCalledTimes(1)
  })
})

describe('a second session:gracefulExit call while a close is under way (check of the merged tip, QUITTIME40)', () => {
  // The bound is "the window is back SESSION_CAP_MS + GIVE_BACK_MS after the hide, whatever happens" (ADR-009 attack point: a page that
  // keeps calling the channel must not keep the window hidden while the app holds the single-instance lock). A second call used to arm a
  // fresh bound from ITS hide, so each call pushed the give-back later. It keeps the first hide's deadline now; a later call may only
  // move it earlier. Mutation to prove these can fail: let armGiveBack always replace the timer.
  const hung = (show: () => void) => ({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: () => new Promise<void>(() => {}) })

  it('keeps the first hide\'s deadline: a call 3 s in does not move the give-back past SESSION_CAP_MS + GIVE_BACK_MS after the first hide', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    void mod.endSessionsForClose(hung(show))
    await vi.advanceTimersByTimeAsync(3_000)
    void mod.endSessionsForClose(hung(show))
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS - 3_000 - 1)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(show, 'the first hide\'s deadline, not the second call\'s').toHaveBeenCalledTimes(1)
  })

  it('keeps it however many calls come, one every 2 s: the window is back at the first deadline', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    for (let i = 0; i < 4; i++) {
      void mod.endSessionsForClose(hung(show))
      await vi.advanceTimersByTimeAsync(2_000)
    }
    // 8 s in; the first hide's deadline is 10 s.
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS - 8_000)
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('a later call may move it earlier: its wait ends 3 s in, so the window is back GIVE_BACK_MS after that', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    void mod.endSessionsForClose(hung(show))
    await vi.advanceTimersByTimeAsync(3_000)
    void mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => {} })
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS - 1)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(show, '3 s + GIVE_BACK_MS, which is before the first deadline').toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS)
    expect(show, 'one give-back, not two').toHaveBeenCalledTimes(1)
  })

  it('a later call whose wait ends after the first deadline does not move it later', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    void mod.endSessionsForClose(hung(show))
    await vi.advanceTimersByTimeAsync(8_000)
    void mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => {} })
    // 8 s + GIVE_BACK_MS would be 13 s; the first deadline is 10 s.
    await vi.advanceTimersByTimeAsync(2_000)
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('a close asked for anew after the window was given back hides it again, with its own deadline', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    void mod.endSessionsForClose(hung(show))
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS)
    expect(show).toHaveBeenCalledTimes(1)
    void mod.endSessionsForClose({ ...hung(show), closeRequest: () => 2 })
    expect(mod.windowHiddenForClose()).toBe(true)
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS - 1)
    expect(show).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(show).toHaveBeenCalledTimes(2)
  })

  it('a window made in between starts over: the old deadline is gone', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    void mod.endSessionsForClose(hung(show))
    mod.windowMade()
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS * 2)
    expect(show).not.toHaveBeenCalled()
    void mod.endSessionsForClose(hung(show))
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS)
    expect(show).toHaveBeenCalledTimes(1)
  })
})

describe('the window is hidden only for a close the app has asked it about, and once for each', () => {
  const call = (request: number | null, hide: () => void, show: () => void, wait = vi.fn(async () => {})) =>
    mod.endSessionsForClose({ closeRequest: () => request, hideWindow: hide, showWindow: show, gracefulExitAll: wait })

  it('a call with no close outstanding ends the sessions and hides nothing, so nothing is given back either', async () => {
    vi.useFakeTimers()
    const hide = vi.fn()
    const show = vi.fn()
    const wait = vi.fn(async () => {})
    await expect(call(null, hide, show, wait)).resolves.toBe(true)
    expect(wait).toHaveBeenCalledTimes(1)
    expect(hide).not.toHaveBeenCalled()
    expect(mod.windowHiddenForClose(), 'a second launch focuses the window, as at any other time').toBe(false)
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS * 2)
    expect(show).not.toHaveBeenCalled()
  })

  it('a page that keeps calling after the give-back does not hide it again, however often', async () => {
    vi.useFakeTimers()
    const hide = vi.fn()
    const show = vi.fn()
    const wait = vi.fn(() => new Promise<void>(() => {}))
    void call(1, hide, show, wait as never)
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS)
    expect([hide.mock.calls.length, show.mock.calls.length]).toEqual([1, 1])
    for (let i = 0; i < 5; i++) {
      void call(1, hide, show, wait as never)
      expect(mod.windowHiddenForClose()).toBe(false)
      await vi.advanceTimersByTimeAsync(10_000)
    }
    expect([hide.mock.calls.length, show.mock.calls.length]).toEqual([1, 1])
    expect(wait, 'each call still ends the sessions').toHaveBeenCalledTimes(6)
  })

  it('a failed wait is passed on there too', async () => {
    await expect(call(null, vi.fn(), vi.fn(), vi.fn(async () => { throw new Error('pty gone') }))).rejects.toThrow('pty gone')
  })
})

describe('the give-back never depends on the session wait settling', () => {
  // gracefulExitPty's forced-kill timeout calls killPty() and unbindLaunchFiles() before it resolves; if either throws while a CLI never ends, the wait
  // never settles. The window must still come back: an app nobody can see, holding the single-instance lock, is the worst outcome of this change.
  it('gives the window back SESSION_CAP_MS + GIVE_BACK_MS after the hide when the wait never settles, and not before', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    void mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: () => new Promise<void>(() => {}) })
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS - 1)
    expect(show).not.toHaveBeenCalled()
    expect(mod.windowHiddenForClose()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(show).toHaveBeenCalledTimes(1)
    expect(mod.windowHiddenForClose()).toBe(false)
  })

  it('a wait that settles after the cap (a slow forced kill) does not move the give-back past SESSION_CAP_MS + GIVE_BACK_MS after the hide', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    const late = 3_000
    const p = mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: () => new Promise<void>((r) => setTimeout(r, mod.SESSION_CAP_MS + late)) })
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + late)
    await p
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS - late - 1)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(show, 'the bound is counted from the hide, not from the late end').toHaveBeenCalledTimes(1)
  })

  it('a window made while the wait runs is not shown by the bound the hide armed', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    void mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: show, gracefulExitAll: () => new Promise<void>(() => {}) })
    mod.windowMade()
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS * 2)
    expect(show).not.toHaveBeenCalled()
  })

  it('the bound the hide armed is unref\'d too: it never keeps the quitting app alive', async () => {
    vi.useFakeTimers()
    const unref = vi.fn()
    const made = globalThis.setTimeout
    globalThis.setTimeout = ((fn: () => void, ms?: number) => {
      const t = made(fn, ms) as unknown as { unref?: () => unknown }
      const real = t.unref?.bind(t)
      t.unref = () => { unref(); return real?.() }
      return t
    }) as unknown as typeof setTimeout
    try {
      void mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: () => new Promise<void>(() => {}) })
    } finally { globalThis.setTimeout = made }
    expect(unref).toHaveBeenCalledTimes(1)
  })
})

describe('a relaunch a second launch asked is the app\'s to take back', () => {
  // app.relaunch() cannot be undone once called (it starts the relauncher), so the ask is a flag and index.ts calls app.relaunch at the quit.
  it('is not wanted until asked, is wanted once asked (any number of times), and is dropped when the window is given back', async () => {
    vi.useFakeTimers()
    expect(mod.relaunchWanted()).toBe(false)
    await mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: async () => {} })
    mod.askRelaunch()
    mod.askRelaunch()
    expect(mod.relaunchWanted()).toBe(true)
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS)
    expect(mod.relaunchWanted(), 'the user can see the window again: a relaunch at their next quit would be a surprise').toBe(false)
  })

  it('is dropped when a window is made (the macOS dock reopen), and can be asked again for a later close', async () => {
    vi.useFakeTimers()
    await mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: async () => {} })
    mod.askRelaunch()
    mod.windowMade()
    expect(mod.relaunchWanted()).toBe(false)
    await mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: async () => {} })
    mod.askRelaunch()
    expect(mod.relaunchWanted()).toBe(true)
  })

  it('is dropped when the bound gives the window back with the wait never settled', async () => {
    vi.useFakeTimers()
    void mod.endSessionsForClose({ closeRequest, hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: () => new Promise<void>(() => {}) })
    mod.askRelaunch()
    await vi.advanceTimersByTimeAsync(mod.SESSION_CAP_MS + mod.GIVE_BACK_MS)
    expect(mod.relaunchWanted()).toBe(false)
  })
})

describe('relaunchOnce: the relaunch is made once however many ask for it', () => {
  it('makes it the first time and not again, and answers whether it made it now', () => {
    const make = vi.fn()
    expect(mod.relaunchOnce(make)).toBe(true)
    expect(mod.relaunchOnce(make)).toBe(false)
    expect(make).toHaveBeenCalledTimes(1)
  })

  it('a relaunch that threw was not made: it throws out to the caller, and a later ask tries again', () => {
    const make = vi.fn(() => { throw new Error('no') })
    expect(() => mod.relaunchOnce(make)).toThrow('no')
    const ok = vi.fn()
    expect(mod.relaunchOnce(ok)).toBe(true)
    expect(ok).toHaveBeenCalledTimes(1)
  })
})

describe('relaunchOptions: an AppImage relaunches the file, not the path inside its mount', () => {
  // app.relaunch() with no execPath starts process.execPath, which for an AppImage is inside the squashfs mount that is gone once the app exits (the
  // relaunch silently did not happen). $APPIMAGE is the file the AppImage runtime started (it sets it to the real file, as github-update.ts
  // prepareLinuxAppImageUpdate relies on), and it is used only when it ends in .AppImage (a wrapper could point the variable anywhere). No file call is
  // made: not a realpath (commit 309067ea0 claimed "no synchronous file call" while it passed realpathSync by reference, which the sync-fs ratchet does not
  // count; the check of the merged tip found it), and not a stat, so nothing here can wait for a drive on the main thread at the quit.
  const argv = ['/tmp/.mount_CCC/ccc', '--flag', 'value']

  it('is nothing without $APPIMAGE: the default relaunch is right for an installed app', () => {
    expect(mod.relaunchOptions({}, argv)).toBeUndefined()
    expect(mod.relaunchOptions({ APPIMAGE: '' }, argv)).toBeUndefined()
  })

  it('names $APPIMAGE itself as execPath when it ends in .AppImage, with the running app\'s own arguments and none from the second launch', () => {
    expect(mod.relaunchOptions({ APPIMAGE: '/opt/CCC-2.1.3.AppImage' }, argv)).toEqual({ execPath: '/opt/CCC-2.1.3.AppImage', args: ['--flag', 'value'] })
  })

  it('is nothing for a $APPIMAGE that does not end in .AppImage, and a symlink is not followed to find one (a wrapper could point it anywhere)', () => {
    for (const bad of ['/usr/bin/sh', '/home/u/bin/ccc', '/opt/CCC.AppImage.sh', '/opt/CCC.appimage', '/opt/CCC.AppImage/']) expect(mod.relaunchOptions({ APPIMAGE: bad }, argv), bad).toBeUndefined()
  })

  it('makes no file system call: it takes no file ports, and neither close-sessions.ts nor the quit teardown\'s relaunch names one', () => {
    expect(mod.relaunchOptions.length, 'env and argv only').toBe(2)
    // The code, not the comments that say why there is none.
    const own = readFileSync(resolve(__dirname, '../../../src/main/close-sessions.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(own).not.toMatch(/realpath|statSync|lstatSync|existsSync|readFileSync|accessSync|from '(node:)?fs'/)
    const index = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const at = index.indexOf('relaunchOptions(process.env, process.argv')
    expect(at, 'the quit\'s relaunch call').toBeGreaterThan(0)
    expect(index.slice(at, at + 120), 'no realpath handed in').not.toMatch(/realpath/)
  })
})

describe("index.ts hands the handler's body to endSessionsForClose, and a new window starts over", () => {
  // index.ts cannot be imported in a unit test (it boots the app): this pins the handler's shape.
  const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
  const at = src.indexOf("ipcMain.handle('session:gracefulExit'")

  it('the session:gracefulExit handler hides the window and ends the sessions through endSessionsForClose, with the same 5 s cap', () => {
    expect(at, 'the handler').toBeGreaterThan(0)
    const body = src.slice(at, src.indexOf('registerCliHandlers()', at))
    expect(body).toContain('endSessionsForClose(')
    expect(body, 'hidden only for a close the coordinator has outstanding').toContain('closeRequest: () => closeCoordinator.closeRequest()')
    expect(body).toMatch(/hideWindow: \(\) => \{[^}]*mainWindow[^}]*\.hide\(\)/)
    expect(body).toMatch(/showWindow: \(\) => \{[^}]*isDestroyed\(\)[^}]*\.show\(\)/)
    expect(body).toContain('gracefulExitAllPty(SESSION_CAP_MS, progress)')
    expect(body, 'the cover is told the count of each session as it ends').toContain('say: sayStep')
    expect(body, 'the wait is not made in the handler itself, ahead of the hide').not.toMatch(/await gracefulExitAllPty/)
    expect(src).toMatch(/import \{[^}]*\bendSessionsForClose\b[^}]*\bSESSION_CAP_MS\b[^}]*\} from '\.\/close-sessions'/)
  })

  it('the quit asks the relaunch a second launch left, and only then: app.relaunch is called in the quit teardown, never in the second-instance listener', () => {
    const teardown = src.indexOf('quitTeardown = () => {')
    expect(teardown, 'the quit teardown').toBeGreaterThan(0)
    const body = src.slice(teardown, src.indexOf("app.on('before-quit'", teardown))
    expect(body).toMatch(/if \(relaunchWanted\(\)\) \{[\s\S]{0,200}makeRelaunch\(/)
    // The one place app.relaunch is called, once however many ask (the quit's flag and a launch after the teardown).
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(code.match(/app\.relaunch\(/g), 'one call of app.relaunch in index.ts (the code, not the comments that name it)').toHaveLength(1)
    expect(src).toMatch(/relaunchOnce\(\(\) => app\.relaunch\(relaunchOptions\(process\.env, process\.argv\)\)\)/)
    const listener = src.slice(src.indexOf("app.on('second-instance'"), src.indexOf('\n    })', src.indexOf("app.on('second-instance'")))
    expect(listener, 'asking is a flag; Electron cannot take a relaunch back').not.toContain('app.relaunch(')
    expect(listener).toContain('relaunch: () => askRelaunch()')
  })

  it('a window made afterwards (the macOS dock reopen) is not a window in a close', () => {
    const made = src.indexOf('closeCoordinator.onWindowCreated()')
    expect(made).toBeGreaterThan(0)
    expect(src.slice(made, made + 200)).toContain('windowMade()')
  })
})

describe('the steps of a close, told to the cover before the work (2.1.3-beta.42, WAIT42 PR 5, #823)', () => {
  const quiet = { hideWindow: () => {}, showWindow: () => {} }

  it('gives the sessions\' wait a callback, and says each count it reports as a sessions step, in the order they come', async () => {
    const said: unknown[] = []
    await mod.endSessionsForClose({
      closeRequest,
      ...quiet,
      say: (step) => { said.push(step) },
      gracefulExitAll: async (progress) => {
        progress?.({ total: 1, closed: 0, kept: 2 })
        progress?.({ total: 1, closed: 1, kept: 2 })
      },
    })
    expect(said).toEqual([
      { step: 'sessions', closed: 0, kept: 2, total: 1 },
      { step: 'sessions', closed: 1, kept: 2, total: 1 },
    ])
  })

  it('says a step while the wait is still going: the word is on screen before the work it names is over', async () => {
    const order: string[] = []
    const g = gate()
    const p = mod.endSessionsForClose({
      closeRequest,
      ...quiet,
      say: () => { order.push('said') },
      gracefulExitAll: async (progress) => { progress?.({ total: 2, closed: 0, kept: 0 }); order.push('waiting'); await g.wait; order.push('ended') },
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(order).toEqual(['said', 'waiting'])
    g.open()
    await p
    expect(order).toEqual(['said', 'waiting', 'ended'])
  })

  it('says it for a close with no outstanding request too (the sessions are ended and nothing is hidden)', async () => {
    const said: unknown[] = []
    await mod.endSessionsForClose({
      closeRequest: () => null,
      ...quiet,
      say: (step) => { said.push(step) },
      gracefulExitAll: async (progress) => { progress?.({ total: 4, closed: 3, kept: 0 }) },
    })
    expect(said).toEqual([{ step: 'sessions', closed: 3, kept: 0, total: 4 }])
  })

  it('a say that throws never fails the close: the sessions still end and the renderer is still answered', async () => {
    const ended = vi.fn()
    await expect(mod.endSessionsForClose({
      closeRequest,
      ...quiet,
      say: () => { throw new Error('the window is gone') },
      gracefulExitAll: async (progress) => { progress?.({ total: 1, closed: 0, kept: 0 }); ended() },
    })).resolves.toBe(true)
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('says nothing when it is given no way to say it (the wait is as it was)', async () => {
    const wait = vi.fn(async (progress?: unknown) => { expect(typeof progress).toBe('function'); return undefined })
    await expect(mod.endSessionsForClose({ closeRequest, ...quiet, gracefulExitAll: wait })).resolves.toBe(true)
    expect(wait).toHaveBeenCalledTimes(1)
  })
})
