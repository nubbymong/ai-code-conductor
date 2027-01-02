/**
 * 2.1.3-beta.40 (lane STAT40, PR 1): the preload's end of the link-retry word
 * (shared/link-retry.ts, channel pty:linkRetry).
 *
 * - pty.onLinkRetry: only a word of the shape main sends ({ sessionId, terminal
 *   a whole number from 0, word retrying | back | gaveup }) reaches the
 *   callback, as it is; an extra field is left out; the disposer removes its own
 *   listener only.
 *
 * Mutants this must catch: a word of another shape passed on; an extra field
 * passed on; the listener on another channel (the held link's).
 */
import { describe, it, expect, vi } from 'vitest'
import { IPC } from '../../src/shared/ipc-channels'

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
  pty: { onLinkRetry: (cb: (w: unknown) => void) => () => void }
}

const fire = (payload: unknown, channel: string = IPC.PTY_LINK_RETRY) => { for (const fn of el.listeners.get(channel) ?? []) fn({ sender: 'event' }, payload) }

describe('pty.onLinkRetry', () => {
  it('passes on only a word of main\'s shape, as it is, and its disposer removes its own listener only', () => {
    const cb = vi.fn()
    const other = vi.fn()
    const off = api.pty.onLinkRetry(cb)
    api.pty.onLinkRetry(other)
    fire({ sessionId: 's-1', terminal: 4, word: 'retrying' })
    expect(cb).toHaveBeenCalledWith({ sessionId: 's-1', terminal: 4, word: 'retrying' })
    const bad = [null, 's-1', { sessionId: '', terminal: 1, word: 'back' }, { sessionId: 's-1', terminal: 1, word: 'up' }, { sessionId: 's-1', terminal: -1, word: 'back' }, { sessionId: 's-1', terminal: 1.5, word: 'back' }, { sessionId: 'x'.repeat(201), terminal: 1, word: 'back' }, { sessionId: 's-1', terminal: '1', word: 'back' }]
    for (const b of bad) fire(b)
    expect(cb).toHaveBeenCalledTimes(1)
    fire({ sessionId: 's-1', terminal: 0, word: 'gaveup', extra: 'kept out' })
    expect(cb).toHaveBeenLastCalledWith({ sessionId: 's-1', terminal: 0, word: 'gaveup' })
    off()
    fire({ sessionId: 's-1', terminal: 5, word: 'back' })
    expect(cb).toHaveBeenCalledTimes(2)
    expect(other).toHaveBeenCalledTimes(3)
  })

  it('listens on pty:linkRetry only, never on the held link\'s channel', () => {
    const cb = vi.fn()
    api.pty.onLinkRetry(cb)
    fire({ sessionId: 's-1', terminal: 2, word: 'back' }, IPC.PTY_HELD_LINK)
    expect(cb).not.toHaveBeenCalled()
  })
})
