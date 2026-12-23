// The one new channel, window to main (2.1.3-beta.42, WAIT42 PR 6, #825): app:ready, one boolean, whether a restore is under way.
// Main takes it from the app's own window and its main frame only; anything that is no boolean, any other sender and a word of no
// arity are dropped. It can only end the splash and choose between its two ways: the handler hands the boolean on and does nothing else.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { IPC } from '../../../src/shared/ipc-channels'
import { notAppMainFrameEvents, mainIndexSource } from '../../helpers/app-window-events'
import { doors, world } from '../../helpers/fake-splash-electron'

vi.mock('electron', async () => (await import('../../helpers/fake-splash-electron')).electronFake)
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn() }))
vi.mock('../../../src/main/window-state', () => ({
  loadWindowState: () => ({ x: 200, y: 100, width: 1400, height: 900, isMaximized: false }),
  clampToVisibleDisplay: (s: unknown) => s,
}))

import { registerAppReadyHandlers } from '../../../src/main/ipc/app-ready-handlers'

const webContents = { mainFrame: { name: 'main-frame' }, isDestroyed: () => false }
const appWindow = { webContents, isDestroyed: () => false }
const fromApp = { sender: webContents, senderFrame: webContents.mainFrame }
let words: boolean[]
const send = (event: unknown, ...args: unknown[]): void => { doors.on.get(IPC.APP_READY)!(event, ...args) }

beforeEach(() => {
  doors.reset()
  words = []
  registerAppReadyHandlers(() => appWindow as never, (w) => words.push(w))
})

describe('app:ready, as main reads it', () => {
  it('is named app:ready, and is a one-way message: no handler that answers is made for it', () => {
    expect(IPC.APP_READY).toBe('app:ready')
    expect(doors.on.has(IPC.APP_READY)).toBe(true)
    expect(doors.handle.has(IPC.APP_READY)).toBe(false)
  })

  it('hands one boolean from the app window\'s main frame on, as it is', () => {
    send(fromApp, true)
    send(fromApp, false)
    expect(words).toEqual([true, false])
  })

  it.each([['a string', 'true'], ['a number', 1], ['zero', 0], ['null', null], ['undefined', undefined], ['an object', { restoring: true }], ['an array', [true]], ['a boxed boolean', new Boolean(true)]])('drops %s', (_name, value) => {
    send(fromApp, value)
    expect(words).toEqual([])
  })

  it('drops a message with no word, or with more than one', () => {
    send(fromApp)
    send(fromApp, true, true)
    send(fromApp, true, 'extra')
    expect(words).toEqual([])
  })

  it('drops every sender that is not the app window\'s main frame: another window, a sub-frame, no frame, no sender', () => {
    for (const [name, event] of notAppMainFrameEvents(webContents)) {
      send(event, true)
      expect(words, name).toEqual([])
    }
  })

  it('drops a word when there is no app window, or it is gone', () => {
    doors.reset()
    registerAppReadyHandlers(() => null, (w) => words.push(w))
    send(fromApp, true)
    doors.reset()
    registerAppReadyHandlers(() => ({ webContents, isDestroyed: () => true }) as never, (w) => words.push(w))
    send(fromApp, true)
    expect(words).toEqual([])
  })

  it('a handler that throws answers nothing and does not take the main process down', () => {
    doors.reset()
    registerAppReadyHandlers(() => appWindow as never, () => { throw new Error('a bug in the splash') })
    expect(() => send(fromApp, true)).not.toThrow()
  })

  it('is wired in index.ts to the splash\'s reading of the word and the app\'s own window, read each time', () => {
    const src = mainIndexSource()
    expect(/registerAppReadyHandlers\(\(\) => mainWindow, splashWord\)/.test(src)).toBe(true)
  })

  it('the handler module reads the boolean and nothing else: no other channel, no window of its own to ask for', () => {
    const src = mainIndexSource()
    expect(src.match(/APP_READY/g) ?? []).toHaveLength(0)
  })
})

describe('the splash\'s reading of a word', () => {
  type Mod = typeof import('../../../src/main/splash-window')
  let mod: Mod
  const T0 = 3_000_000
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    vi.stubEnv('CCC_FORCE_SPLASH', '1')
    world.reset()
    vi.resetModules()
    mod = await import('../../../src/main/splash-window')
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

  const fadeStarted = (): boolean => world.log.some((e) => e.what === 'setOpacity' || e.what === 'destroy')

  it('takes a boolean while a splash is up, and says so', () => {
    mod.createSplashWindow()
    world.windows[0].emit('ready-to-show')
    expect(mod.splashWord(false)).toBe(true)
  })

  it('drops what is no boolean: a splash that was told "not yet" waits for its backstop, not for a word it cannot read', () => {
    mod.createSplashWindow()
    world.windows[0].emit('ready-to-show')
    for (const bad of ['true', 1, null, undefined, {}, [false]]) expect(mod.splashWord(bad), String(bad)).toBe(false)
    vi.advanceTimersByTime(14_999)
    expect(fadeStarted()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(fadeStarted()).toBe(true)
  })

  it('takes no word with no splash up (an end-to-end start, a splash that failed): nothing to end, nothing kept', () => {
    expect(mod.splashWord(true)).toBe(false)
    expect(mod.splashIsUp()).toBe(false)
  })

  it('takes no word once the hand-over has begun, nor after it is done', () => {
    mod.createSplashWindow()
    world.windows[0].emit('ready-to-show')
    mod.splashWord(false)
    vi.advanceTimersByTime(5200)
    expect(fadeStarted()).toBe(true)
    expect(mod.splashWord(true)).toBe(false)
    vi.advanceTimersByTime(5000)
    expect(mod.splashWord(true)).toBe(false)
  })
})
