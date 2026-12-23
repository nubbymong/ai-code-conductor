/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2): the preload's two
 * ends of Reconnect on a tab on this computer that the session helper holds
 * (shared/held-link.ts).
 *
 * - pty.onHeldLink: only a word of the shape main sends ({ sessionId, link
 *   up | off | none, terminal a whole number from 1 }) reaches the callback,
 *   as it is; the disposer removes its own listener only.
 * - pty.reconnectHeld: invokes pty:reconnectHeld with the tab's id and
 *   nothing else; an answer other than started or linked reads as gone.
 *
 * Mutants this must catch: a word of another shape passed on; an extra
 * field passed on; the press sent on another channel; an answer passed on
 * unread.
 */
import { describe, it, expect, vi } from 'vitest'
import { IPC } from '../../src/shared/ipc-channels'
import { readHeldLinkWord, readHeldReconnectAnswer } from '../../src/shared/held-link'

const el = vi.hoisted(() => {
  const exposed: Record<string, any> = {}
  const listeners = new Map<string, Array<(...a: any[]) => void>>()
  const ipcRenderer = {
    on: vi.fn((ch: string, fn: (...a: any[]) => void) => { listeners.set(ch, [...(listeners.get(ch) ?? []), fn]) }),
    removeListener: vi.fn((ch: string, fn: (...a: any[]) => void) => { listeners.set(ch, (listeners.get(ch) ?? []).filter((f) => f !== fn)) }),
    invoke: vi.fn(async (..._a: unknown[]): Promise<unknown> => undefined),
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
  pty: {
    onHeldLink: (cb: (w: unknown) => void) => () => void
    reconnectHeld: (sessionId: string) => Promise<string>
  }
}

const fire = (payload: unknown) => { for (const fn of el.listeners.get(IPC.PTY_HELD_LINK) ?? []) fn({ sender: 'event' }, payload) }

describe('pty.onHeldLink', () => {
  it('passes on only a word of main\'s shape, as it is, and its disposer removes its own listener only', () => {
    const cb = vi.fn()
    const other = vi.fn()
    const off = api.pty.onHeldLink(cb)
    api.pty.onHeldLink(other)
    fire({ sessionId: 's-1', link: 'off', terminal: 4 })
    expect(cb).toHaveBeenCalledWith({ sessionId: 's-1', link: 'off', terminal: 4 })
    for (const bad of [null, 's-1', { sessionId: '', link: 'up', terminal: 1 }, { sessionId: 's-1', link: 'down', terminal: 1 }, { sessionId: 's-1', link: 'up', terminal: 0 }, { sessionId: 's-1', link: 'up', terminal: 1.5 }, { sessionId: 'x'.repeat(201), link: 'up', terminal: 1 }]) fire(bad)
    expect(cb).toHaveBeenCalledTimes(1)
    fire({ sessionId: 's-1', link: 'none', terminal: 4, extra: 'kept out' })
    expect(cb).toHaveBeenLastCalledWith({ sessionId: 's-1', link: 'none', terminal: 4 })
    off()
    fire({ sessionId: 's-1', link: 'up', terminal: 5 })
    expect(cb).toHaveBeenCalledTimes(2)
    expect(other).toHaveBeenCalledTimes(3)
  })
})

describe('pty.reconnectHeld', () => {
  it('invokes pty:reconnectHeld with the tab\'s id alone, and reads its answer', async () => {
    el.ipcRenderer.invoke.mockResolvedValueOnce('started')
    expect(await api.pty.reconnectHeld('s-1')).toBe('started')
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.PTY_RECONNECT_HELD, 's-1')
    el.ipcRenderer.invoke.mockResolvedValueOnce('linked')
    expect(await api.pty.reconnectHeld('s-1')).toBe('linked')
    el.ipcRenderer.invoke.mockResolvedValueOnce({ answer: 'started' })
    expect(await api.pty.reconnectHeld('s-1')).toBe('gone')
  })
})

describe('the shapes (shared/held-link.ts)', () => {
  it('reads a word, and nothing else', () => {
    expect(readHeldLinkWord({ sessionId: 'a', link: 'up', terminal: 1 })).toEqual({ sessionId: 'a', link: 'up', terminal: 1 })
    expect(readHeldLinkWord({ sessionId: 'a', link: 'up', terminal: '1' })).toBeNull()
    expect(readHeldLinkWord(undefined)).toBeNull()
  })

  it('reads an answer: started, linked, ended and restart as they are, anything else gone', () => {
    expect(readHeldReconnectAnswer('started')).toBe('started')
    expect(readHeldReconnectAnswer('linked')).toBe('linked')
    expect(readHeldReconnectAnswer('ended')).toBe('ended')
    expect(readHeldReconnectAnswer('restart')).toBe('restart')
    for (const other of ['gone', 'Restart', 'ended ', '', undefined, null, 1, {}, ['restart']]) expect(readHeldReconnectAnswer(other)).toBe('gone')
  })
})
