// The window's side of the step channel (2.1.3-beta.42, WAIT42 PR 5, #823): the preload listens from its start, keeps the
// LAST step that parsed, drops a step that does not, gives a late subscriber the one it missed, and never sends.
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { IPC } from '../../src/shared/ipc-channels'

const el = vi.hoisted(() => {
  const exposed: Record<string, any> = {}
  const listeners = new Map<string, Array<(...a: any[]) => void>>()
  const ipcRenderer = {
    on: vi.fn((ch: string, fn: (...a: any[]) => void) => { listeners.set(ch, [...(listeners.get(ch) ?? []), fn]) }),
    removeListener: vi.fn((ch: string, fn: (...a: any[]) => void) => { listeners.set(ch, (listeners.get(ch) ?? []).filter((f) => f !== fn)) }),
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

type Step = { step: string; [k: string]: unknown }
let api: { steps: { on: (cb: (s: Step) => void) => () => void; forget: () => void } }
/** Fire a payload at every listener of the channel, as main's webContents.send would (event first). */
const deliver = (payload: unknown): void => { for (const fn of el.listeners.get(IPC.APP_STEP) ?? []) fn({ sender: 'main' }, payload) }

beforeAll(async () => {
  await import('../../src/preload/index')
  api = el.exposed.electronAPI
})

describe('the app-step channel in the preload', () => {
  it('is named app:step, and the preload is listening on it from its start, before any page subscribes', () => {
    expect(IPC.APP_STEP).toBe('app:step')
    expect(el.ipcRenderer.on.mock.calls.filter((c) => c[0] === IPC.APP_STEP)).toHaveLength(1)
  })

  it('keeps the last step that parsed and hands it to a subscriber that comes later', () => {
    deliver({ step: 'sessions', closed: 1, kept: 0, total: 3 })
    deliver({ step: 'sessions', closed: 2, kept: 0, total: 3 })
    const seen: Step[] = []
    const off = api.steps.on((s) => seen.push(s))
    expect(seen).toEqual([{ step: 'sessions', closed: 2, kept: 0, total: 3 }])
    deliver({ step: 'keeping', kept: 4 })
    expect(seen.at(-1)).toEqual({ step: 'keeping', kept: 4 })
    off()
    deliver({ step: 'opening-setup' })
    expect(seen.at(-1)).toEqual({ step: 'keeping', kept: 4 })
  })

  it('drops a step that does not parse: the last good one stays, and no subscriber hears it', () => {
    deliver({ step: 'checking-release' })
    const seen: Step[] = []
    const off = api.steps.on((s) => seen.push(s))
    seen.length = 0
    for (const raw of [{ step: 'no-such-step' }, { step: 'sessions', closed: 9, kept: 0, total: 2 }, { step: 'downloading', done: -1, total: null }, 'saving', null, undefined, { step: 'opening-setup', extra: 1 }]) deliver(raw)
    expect(seen).toEqual([])
    const late: Step[] = []
    api.steps.on((s) => late.push(s))()
    expect(late).toEqual([{ step: 'checking-release' }])
    off()
  })

  it('forgets the step on request, so a later close does not open on the word of the last one', () => {
    deliver({ step: 'downloading', done: 5, total: 10 })
    api.steps.forget()
    const seen: Step[] = []
    api.steps.on((s) => seen.push(s))()
    expect(seen).toEqual([])
  })

  it('a subscriber that throws does not keep the others from hearing the step', () => {
    const a = vi.fn(() => { throw new Error('a page bug') })
    const b = vi.fn()
    const offA = api.steps.on(a)
    const offB = api.steps.on(b)
    deliver({ step: 'saving' })
    expect(b).toHaveBeenCalledWith({ step: 'saving' })
    offA()
    offB()
  })

  it('only main sends: no page-side file names the channel except to listen on it', () => {
    const root = join(__dirname, '../..')
    const preload = readFileSync(join(root, 'src/preload/index.ts'), 'utf-8')
    expect(preload).not.toMatch(/ipcRenderer\.(send|invoke|sendSync|sendToHost)\(\s*IPC\.APP_STEP/)
    expect(el.ipcRenderer.send).not.toHaveBeenCalledWith(IPC.APP_STEP, expect.anything())
    expect(el.ipcRenderer.invoke).not.toHaveBeenCalledWith(IPC.APP_STEP, expect.anything())
  })
})
