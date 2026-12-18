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

describe('endSessionsForClose', () => {
  it('hides the window before the session wait starts, and answers only after the wait', async () => {
    const order: string[] = []
    const g = gate()
    const answered = vi.fn()
    const p = mod.endSessionsForClose({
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
    await expect(mod.endSessionsForClose({ hideWindow: () => { throw new Error('Object has been destroyed') }, showWindow: () => {}, gracefulExitAll: wait })).resolves.toBe(true)
    expect(wait).toHaveBeenCalledTimes(1)
  })

  it('passes a failed session wait on to the renderer (its catch allows the close), and the window is still given back', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    const failed = mod.endSessionsForClose({ hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => { throw new Error('pty gone') } })
    await expect(failed).rejects.toThrow('pty gone')
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS)
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('gives the window back when the renderer has not allowed the close GIVE_BACK_MS after the sessions ended (a hung page would otherwise leave an app nobody can see), and not before', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    const p = mod.endSessionsForClose({ hideWindow: () => {}, showWindow: show, gracefulExitAll: () => new Promise<void>((r) => setTimeout(r, 4_000)) })
    await vi.advanceTimersByTimeAsync(4_000)
    await p
    // The clock starts when the sessions have ended, not when the close began.
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS - 1)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('does not hold the process: its give-back timer is unref\'d', async () => {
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
      await mod.endSessionsForClose({ hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: async () => {} })
    } finally { globalThis.setTimeout = made }
    expect(unref).toHaveBeenCalledTimes(1)
  })
})

describe('windowHiddenForClose', () => {
  it('is false until a close hides the window, true from then, and false again once a new window is made', async () => {
    expect(mod.windowHiddenForClose()).toBe(false)
    const g = gate()
    const p = mod.endSessionsForClose({ hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: () => g.wait })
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
    const p = mod.endSessionsForClose({ hideWindow: () => { throw new Error('gone') }, showWindow: () => {}, gracefulExitAll: () => g.wait })
    await Promise.resolve()
    expect(mod.windowHiddenForClose()).toBe(true)
    g.open()
    await p
  })

  it('is false again when the window was given back: a user who can see it is not in a close', async () => {
    vi.useFakeTimers()
    await mod.endSessionsForClose({ hideWindow: () => {}, showWindow: () => {}, gracefulExitAll: async () => {} })
    expect(mod.windowHiddenForClose()).toBe(true)
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS)
    expect(mod.windowHiddenForClose()).toBe(false)
  })
})

describe('a window made while the give-back is armed', () => {
  it('is not shown by it, and is not hidden-for-close (the macOS dock reopen after the red button)', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    await mod.endSessionsForClose({ hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => {} })
    mod.windowMade()
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS * 2)
    expect(show).not.toHaveBeenCalled()
    expect(mod.windowHiddenForClose()).toBe(false)
  })

  it('a second close re-arms one give-back, not two', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    const deps = { hideWindow: () => {}, showWindow: show, gracefulExitAll: async () => {} }
    await mod.endSessionsForClose(deps)
    await mod.endSessionsForClose(deps)
    await vi.advanceTimersByTimeAsync(mod.GIVE_BACK_MS * 2)
    expect(show).toHaveBeenCalledTimes(1)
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
    expect(body).toMatch(/hideWindow: \(\) => \{[^}]*mainWindow[^}]*\.hide\(\)/)
    expect(body).toMatch(/showWindow: \(\) => \{[^}]*isDestroyed\(\)[^}]*\.show\(\)/)
    expect(body).toContain('gracefulExitAllPty(5000)')
    expect(body, 'the wait is not made in the handler itself, ahead of the hide').not.toMatch(/await gracefulExitAllPty/)
    expect(src).toMatch(/import \{ endSessionsForClose, windowHiddenForClose, windowMade \} from '\.\/close-sessions'/)
  })

  it('a window made afterwards (the macOS dock reopen) is not a window in a close', () => {
    const made = src.indexOf('closeCoordinator.onWindowCreated()')
    expect(made).toBeGreaterThan(0)
    expect(src.slice(made, made + 200)).toContain('windowMade()')
  })
})
