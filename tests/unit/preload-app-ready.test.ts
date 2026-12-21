// The window's side of app:ready (2.1.3-beta.42, WAIT42 PR 6, #825): one send of one boolean, nothing else, and nothing that
// reads the channel back. And what the preload keeps of the splash: the word that it is gone.
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { IPC } from '../../src/shared/ipc-channels'

const el = vi.hoisted(() => {
  const exposed: Record<string, any> = {}
  const listeners = new Map<string, Array<(...a: any[]) => void>>()
  const ipcRenderer = {
    on: vi.fn((ch: string, fn: (...a: any[]) => void) => { listeners.set(ch, [...(listeners.get(ch) ?? []), fn]) }),
    removeListener: vi.fn(),
    invoke: vi.fn(async () => undefined),
    send: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    sendSync: vi.fn(),
  }
  return { exposed, listeners, ipcRenderer }
})
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { el.exposed[name] = api } },
  ipcRenderer: el.ipcRenderer,
}))

let api: {
  appReady: (restoring: boolean) => void
  splash: { gone: () => boolean; onGone: (cb: () => void) => () => void }
  steps: { on: (cb: (s: { step: string }) => void) => () => void; forget: () => void }
}
const deliver = (payload: unknown): void => { for (const fn of el.listeners.get(IPC.APP_STEP) ?? []) fn({ sender: 'main' }, payload) }

beforeAll(async () => {
  await import('../../src/preload/index')
  api = el.exposed.electronAPI
})

describe('appReady in the preload', () => {
  it('sends one boolean on app:ready, as it is', () => {
    api.appReady(true)
    api.appReady(false)
    expect(el.ipcRenderer.send.mock.calls.filter((c) => c[0] === IPC.APP_READY)).toEqual([[IPC.APP_READY, true], [IPC.APP_READY, false]])
  })

  it('sends nothing that is not a boolean', () => {
    el.ipcRenderer.send.mockClear()
    for (const bad of ['true', 1, null, undefined, {}, [true]]) api.appReady(bad as never)
    expect(el.ipcRenderer.send.mock.calls.filter((c) => c[0] === IPC.APP_READY)).toEqual([])
  })

  it('never reads the channel back: it only sends on it', () => {
    const preload = readFileSync(join(__dirname, '../../src/preload/index.ts'), 'utf-8')
    expect(preload).not.toMatch(/ipcRenderer\.(on|once|invoke|sendSync)\(\s*IPC\.APP_READY/)
    expect(el.listeners.has(IPC.APP_READY)).toBe(false)
  })
})

describe('the splash is gone, in the preload', () => {
  it('is not gone until main says so, and is then gone for good (a late subscriber is told at once)', () => {
    expect(api.splash.gone()).toBe(false)
    const early = vi.fn()
    const off = api.splash.onGone(early)
    deliver({ step: 'splash-gone' })
    expect(early).toHaveBeenCalledTimes(1)
    expect(api.splash.gone()).toBe(true)
    const late = vi.fn()
    api.splash.onGone(late)()
    expect(late).toHaveBeenCalledTimes(1)
    deliver({ step: 'splash-gone' })
    expect(early, 'a word again changes nothing for a subscriber told already').toHaveBeenCalledTimes(1)
    off()
  })

  it('is no step of a close or an update: a cover opened later is not given it as its last word', async () => {
    // A preload of its own, so the word has not been said before (the latch above is set for good in the first one).
    vi.resetModules()
    el.listeners.clear()
    await import('../../src/preload/index')
    const fresh = el.exposed.electronAPI as typeof api
    expect(fresh.splash.gone()).toBe(false)
    deliver({ step: 'checking-release' })
    deliver({ step: 'splash-gone' })
    expect(fresh.splash.gone()).toBe(true)
    const seen: Array<{ step: string }> = []
    fresh.steps.on((s) => seen.push(s))()
    expect(seen).toEqual([{ step: 'checking-release' }])
    // ...and a later step of a close is the last word, as before.
    deliver({ step: 'saving' })
    const later: Array<{ step: string }> = []
    fresh.steps.on((s) => later.push(s))()
    expect(later).toEqual([{ step: 'saving' }])
    api = fresh
  })

  it('a word that is not exactly the step is not the splash being gone: a preload that took one would say it was, with no splash gone', async () => {
    // A preload of its own, so that nothing has been said before it (the latch of the others is set for good).
    vi.resetModules()
    el.listeners.clear()
    await import('../../src/preload/index')
    const fresh = el.exposed.electronAPI as typeof api
    const told = vi.fn()
    fresh.splash.onGone(told)
    for (const bad of [{ step: 'Splash-gone' }, { step: 'splash-gone ' }, { step: 'splash_gone' }, { step: 5 }, { step: null }, { name: 'splash-gone' }, 'splash-gone', ['splash-gone'], [{ step: 'splash-gone' }], null, undefined, 7]) deliver(bad)
    expect(fresh.splash.gone()).toBe(false)
    expect(told).not.toHaveBeenCalled()
    deliver({ step: 'splash-gone' })
    expect(fresh.splash.gone()).toBe(true)
    expect(told).toHaveBeenCalledTimes(1)
  })
})
