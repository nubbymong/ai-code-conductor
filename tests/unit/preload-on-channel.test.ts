// The onChannel helper (2.1.1 refactor) replaced 48 hand-written
// ipcRenderer.on subscriptions in the preload. Nothing exercised a converted
// site (re-attack finding), so this pins the helper's contract through a real
// exposed method: it forwards ONLY the payload (never the IpcRendererEvent),
// and the disposer removes exactly the listener it added, nothing else.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { IPC, ptyDataChannel, ptyExitChannel, ptyPlanModeNoteChannel, ptyUsualPathNoteChannel } from '../../src/shared/ipc-channels'
import { REMOTE_ROUTE_NOTE_MAX } from '../../src/shared/remote-machines'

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

await import('../../src/preload/index')
const api = el.exposed.electronAPI as {
  window: { onMaximizedChanged: (cb: (maximized: boolean) => void) => () => void }
  pty: {
    onData: (sessionId: string, cb: (data: string) => void) => () => void
    onExit: (sessionId: string, cb: (exitCode: number, startMark?: string) => void) => () => void
    kill: (sessionId: string, reason?: 'restart') => void
    onHeldTerminalLost: (cb: (sessionId: string) => void) => () => void
    onPlanModeNote: (sessionId: string, cb: (why: string) => void) => () => void
    onUsualPathNote: (sessionId: string, cb: (note: string) => void) => () => void
  }
}
const CH = IPC.WINDOW_MAXIMIZED_CHANGED

/** Fire `payload` at every listener of `channel`, as main's send would (event first). */
const deliver = (channel: string, payload: unknown) => { for (const fn of el.listeners.get(channel) ?? []) fn({ sender: 'main' }, payload) }

beforeEach(() => {
  el.ipcRenderer.on.mockClear()
  el.ipcRenderer.removeListener.mockClear()
  el.listeners.clear()
})

describe('preload onChannel (pinned through window.onMaximizedChanged)', () => {
  it('subscribes the named channel and forwards ONLY the payload to the callback', () => {
    const cb = vi.fn()
    api.window.onMaximizedChanged(cb)
    expect(el.ipcRenderer.on).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(CH, expect.any(Function))
    deliver(CH, true)
    expect(cb).toHaveBeenCalledTimes(1)
    expect(cb).toHaveBeenCalledWith(true)
    // one argument -- the payload, never the IpcRendererEvent
    expect(cb.mock.calls[0]).toHaveLength(1)
    // ...and the very object main sent, not a copy of it.
    const obj = { marker: 1 }
    deliver(CH, obj)
    expect(cb.mock.calls[1][0]).toBe(obj)
  })

  // pty:exit carries two values, the code and the name of the start it ends (public issue 908): the helper hands on
  // what main sends, all of it, and never the event.
  it('hands on every value main sends, as pty.onExit needs for the code and the start\'s name', () => {
    const cb = vi.fn()
    api.window.onMaximizedChanged(cb)
    for (const fn of el.listeners.get(CH) ?? []) fn({ sender: 'main' }, 3, 'w.2')
    expect(cb.mock.calls).toEqual([[3, 'w.2']])
    const exit = vi.fn()
    const off = api.pty.onExit('sess-9', exit)
    for (const fn of el.listeners.get(ptyExitChannel('sess-9')) ?? []) fn({ sender: 'main' }, 3, 'w.2')
    for (const fn of el.listeners.get(ptyExitChannel('sess-9')) ?? []) fn({ sender: 'main' }, 0)
    expect(exit.mock.calls).toEqual([[3, 'w.2'], [0]])
    off()
    expect(el.listeners.get(ptyExitChannel('sess-9'))).toEqual([])
  })

  it('the disposer removes exactly the listener it added, and a later delivery reaches nothing', () => {
    const cb = vi.fn()
    const off = api.window.onMaximizedChanged(cb)
    const [, registered] = el.ipcRenderer.on.mock.calls[0]
    off()
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledWith(CH, registered)
    expect(el.listeners.get(CH)).toEqual([])
    deliver(CH, false)
    expect(cb).not.toHaveBeenCalled()
  })

  it('two subscribers on one channel are independent: disposing one leaves the other live', () => {
    const a = vi.fn()
    const b = vi.fn()
    const offA = api.window.onMaximizedChanged(a)
    api.window.onMaximizedChanged(b)
    // both live: one delivery reaches each of them exactly once (a helper that
    // routed everything to the most recent subscriber would pass without this)
    deliver(CH, false)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    offA()
    deliver(CH, true)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
    expect(b).toHaveBeenLastCalledWith(true)
  })
})

// Final adversarial pass on 2.1.1: the static-channel case above let three
// mutants through -- a per-session (dynamic) channel subscribed on the wrong
// channel, a disposer that unsubscribed a different channel than it subscribed,
// and a third top-level bridge key. One case each.
describe('preload bridge -- dynamic channels and the exposed surface', () => {
  it('exposes exactly two top-level keys: electronAPI and electronPlatform', () => {
    // A third key (say, the preload `process` object) would be a new renderer
    // capability with no type, no test and no review.
    expect(Object.keys(el.exposed).sort()).toEqual(['electronAPI', 'electronPlatform'])
    expect(typeof el.exposed.electronPlatform).toBe('string')
  })

  it('pty.onData subscribes the per-session DATA channel and its disposer unsubscribes that same channel', () => {
    const cb = vi.fn()
    const off = api.pty.onData('sess-7', cb)
    const data = ptyDataChannel('sess-7')
    expect(el.ipcRenderer.on).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(data, expect.any(Function))
    deliver(data, 'chunk')
    expect(cb).toHaveBeenCalledWith('chunk')
    // another session's data, and this session's exit, reach nothing here
    deliver(ptyDataChannel('sess-8'), 'other')
    deliver(ptyExitChannel('sess-7'), 0)
    expect(cb).toHaveBeenCalledTimes(1)
    const [, registered] = el.ipcRenderer.on.mock.calls[0]
    off()
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledWith(data, registered)
    expect(el.listeners.get(data)).toEqual([])
    deliver(data, 'late')
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('pty.onExit subscribes the per-session EXIT channel, not the data channel', () => {
    const cb = vi.fn()
    api.pty.onExit('sess-9', cb)
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(ptyExitChannel('sess-9'), expect.any(Function))
    deliver(ptyDataChannel('sess-9'), 'chunk')
    expect(cb).not.toHaveBeenCalled()
    deliver(ptyExitChannel('sess-9'), 3)
    expect(cb).toHaveBeenCalledWith(3)
  })

  // P3.16a round 2 (Q5), fixer 3 (F5): main takes only the exact 'restart' as
  // a Restart's kill and any other as a close, so the bridge must pass a
  // Restart's reason on, and nothing else.
  it('pty.kill sends a Restart\'s reason on pty:kill, and a close with no reason', () => {
    el.ipcRenderer.send.mockClear()
    api.pty.kill('sess-1', 'restart')
    api.pty.kill('sess-2')
    api.pty.kill('sess-3', 'close' as never)
    expect(el.ipcRenderer.send.mock.calls).toEqual([
      [IPC.PTY_KILL, 'sess-1', 'restart'],
      [IPC.PTY_KILL, 'sess-2'],
      [IPC.PTY_KILL, 'sess-3'],
    ])
  })
})

// 2.1.3-beta.24 (this check had no test):
// main says on one channel which held terminal was lost, by its id, and the
// tab starts it again. Only an id of text, 1 to 200 characters (the most
// pty-handlers' sessionIdSchema takes), reaches the renderer's callback.
describe('pty.onHeldTerminalLost -- only a terminal id reaches the callback', () => {
  it('a non-string, an empty string and a 201-character id do not; a 200-character id does, as the payload only; the disposer removes exactly its own listener', () => {
    const ch = IPC.PTY_HELD_TERMINAL_LOST
    const cb = vi.fn()
    const other = vi.fn()
    const off = api.pty.onHeldTerminalLost(cb)
    api.pty.onHeldTerminalLost(other)
    expect(el.ipcRenderer.on).toHaveBeenCalledTimes(2)
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(ch, expect.any(Function))
    for (const bad of [undefined, null, 42, true, { id: 'tab-a' }, ['tab-a'], '', 'a'.repeat(201)]) deliver(ch, bad)
    expect(cb).not.toHaveBeenCalled()
    expect(other).not.toHaveBeenCalled()
    const longest = 'a'.repeat(200)
    deliver(ch, longest)
    // One argument: the id, never the IpcRendererEvent.
    expect(cb.mock.calls).toEqual([[longest]])
    const [, registered] = el.ipcRenderer.on.mock.calls[0]
    off()
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledWith(ch, registered)
    expect(el.listeners.get(ch)).toHaveLength(1)
    deliver(ch, 'tab-a')
    expect(cb).toHaveBeenCalledTimes(1)
    expect(other.mock.calls).toEqual([[longest], ['tab-a']])
  })
})

// 2.1.3-beta.25 plan phase 3, fix round 1: main says on
// the tab's own channel why a remote Plan mode launch's /plan was not sent, and
// the note above its terminal says so. Only one of the four reasons reaches the
// renderer's callback, and only on that session's channel.
describe("pty.onPlanModeNote -- only a Plan mode reason reaches the tab's callback", () => {
  it('a reason that is not one of the four does not; each of the four does, as the payload only, on its own session only; the disposer removes exactly its own listener', () => {
    const ch = ptyPlanModeNoteChannel('sess-1')
    const cb = vi.fn()
    const other = vi.fn()
    const off = api.pty.onPlanModeNote('sess-1', cb)
    api.pty.onPlanModeNote('sess-2', other)
    expect(el.ipcRenderer.on).toHaveBeenCalledTimes(2)
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(ch, expect.any(Function))
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(ptyPlanModeNoteChannel('sess-2'), expect.any(Function))
    for (const bad of [undefined, null, 42, true, { why: 'timeout' }, ['timeout'], '', 'TIMEOUT', 'session-gone', 'busy-timeout', 'timeout ']) deliver(ch, bad)
    expect(cb).not.toHaveBeenCalled()
    for (const why of ['timeout', 'interrupted', 'blocked', 'not-sent']) deliver(ch, why)
    // One argument each: the reason, never the IpcRendererEvent.
    expect(cb.mock.calls).toEqual([['timeout'], ['interrupted'], ['blocked'], ['not-sent']])
    expect(other).not.toHaveBeenCalled()
    const [, registered] = el.ipcRenderer.on.mock.calls[0]
    off()
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledWith(ch, registered)
    deliver(ch, 'timeout')
    expect(cb).toHaveBeenCalledTimes(4)
    deliver(ptyPlanModeNoteChannel('sess-2'), 'blocked')
    expect(other.mock.calls).toEqual([['blocked']])
  })
})

// 2.1.3-beta.30: main says on the tab's own channel why its
// start took the usual SSH path while the session helper switch is on, and
// the note above its terminal says so. Only a line of text of 1 to
// REMOTE_ROUTE_NOTE_MAX characters reaches the callback, and only on
// that session's channel.
describe("pty.onUsualPathNote -- only a bounded line of text reaches the tab's callback", () => {
  it('a non-string, an empty string and one over the bound do not; a line within it does, as the payload only, on its own session only; the disposer removes exactly its own listener', () => {
    const ch = ptyUsualPathNoteChannel('sess-1')
    const cb = vi.fn()
    const other = vi.fn()
    const off = api.pty.onUsualPathNote('sess-1', cb)
    api.pty.onUsualPathNote('sess-2', other)
    expect(el.ipcRenderer.on).toHaveBeenCalledTimes(2)
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(ch, expect.any(Function))
    expect(el.ipcRenderer.on).toHaveBeenCalledWith(ptyUsualPathNoteChannel('sess-2'), expect.any(Function))
    for (const bad of [undefined, null, 42, true, { note: 'x' }, ['x'], '', 'x'.repeat(REMOTE_ROUTE_NOTE_MAX + 1)]) deliver(ch, bad)
    expect(cb).not.toHaveBeenCalled()
    const line = 'This tab took the usual SSH path, not the session helper, because its machine is not added on the Machines page.'
    const longest = 'x'.repeat(REMOTE_ROUTE_NOTE_MAX)
    deliver(ch, line)
    deliver(ch, longest)
    // One argument each: the line, never the IpcRendererEvent.
    expect(cb.mock.calls).toEqual([[line], [longest]])
    expect(other).not.toHaveBeenCalled()
    const [, registered] = el.ipcRenderer.on.mock.calls[0]
    off()
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledWith(ch, registered)
    deliver(ch, line)
    expect(cb).toHaveBeenCalledTimes(2)
    deliver(ptyUsualPathNoteChannel('sess-2'), line)
    expect(other.mock.calls).toEqual([[line]])
  })
})
