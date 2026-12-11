// The update install call's bridge (2.1.3-beta.8, plan section B3): the
// choice made at the update dialog reaches main as { discarded }, with only a
// literal true kept. "Close sessions" is then the only discard; every other
// call (Save, the Update pill with no tab open, the Settings fallback) is Save,
// so main leaves running the held terminals kept after a crash.
import { describe, it, expect, vi } from 'vitest'
import { IPC } from '../../src/shared/ipc-channels'

const el = vi.hoisted(() => {
  const exposed: Record<string, any> = {}
  const ipcRenderer = {
    on: vi.fn(),
    removeListener: vi.fn(),
    invoke: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
    send: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    sendSync: vi.fn(),
  }
  return { exposed, ipcRenderer }
})
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { el.exposed[name] = api } },
  ipcRenderer: el.ipcRenderer,
}))

await import('../../src/preload/index')
const api = el.exposed.electronAPI as any

describe('update.restoreOutcomes bridge (2.1.3-beta.34, planning #532)', () => {
  it('sends the list as it is (main reads it through its parser); anything but a list goes as none', async () => {
    const tabs = [{ id: 'a1', where: 'local', terminal: false }]
    el.ipcRenderer.invoke.mockClear()
    await api.update.restoreOutcomes(tabs)
    expect(el.ipcRenderer.invoke).toHaveBeenCalledWith(IPC.UPDATE_RESTORE_OUTCOMES, tabs)
    expect(IPC.UPDATE_RESTORE_OUTCOMES).toBe('update:restoreOutcomes')
    for (const raw of [undefined, null, 'tabs', { id: 'a1' }]) {
      el.ipcRenderer.invoke.mockClear()
      await api.update.restoreOutcomes(raw)
      expect(el.ipcRenderer.invoke, JSON.stringify(raw)).toHaveBeenCalledWith(IPC.UPDATE_RESTORE_OUTCOMES, [])
    }
  })

  it('hands back what main answers', async () => {
    el.ipcRenderer.invoke.mockResolvedValueOnce([{ id: 'a1', outcome: 'kept' }])
    await expect(api.update.restoreOutcomes([])).resolves.toEqual([{ id: 'a1', outcome: 'kept' }])
  })
})

describe('update.installAndRestart bridge (section B3)', () => {
  it('sends { discarded: true } only for a discard; no choice, or anything else, goes as { discarded: false }', async () => {
    const cases: Array<[unknown[], boolean]> = [
      [[{ discarded: true }], true],
      [[], false],
      [[{}], false],
      [[{ discarded: false }], false],
      [[{ discarded: 'true' }], false],
      [[null], false],
    ]
    for (const [args, discarded] of cases) {
      el.ipcRenderer.invoke.mockClear()
      await api.update.installAndRestart(...args)
      expect(el.ipcRenderer.invoke).toHaveBeenCalledTimes(1)
      expect(el.ipcRenderer.invoke, JSON.stringify(args)).toHaveBeenCalledWith(IPC.UPDATE_INSTALL_RESTART, { discarded })
    }
  })

  it('hands back what main answers', async () => {
    el.ipcRenderer.invoke.mockResolvedValueOnce(true)
    await expect(api.update.installAndRestart()).resolves.toBe(true)
  })
})

describe('update.sessionsKept bridge (aicc_planning#514)', () => {
  it('sends only the two id lists on the typed channel, and nothing else it was given', async () => {
    el.ipcRenderer.invoke.mockClear()
    await api.update.sessionsKept({ agents: ['a1'], terminals: ['t1'], cwd: 'C:/somewhere', label: 'x' })
    expect(el.ipcRenderer.invoke).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.invoke).toHaveBeenCalledWith(IPC.UPDATE_SESSIONS_KEPT, { agents: ['a1'], terminals: ['t1'] })
    expect(IPC.UPDATE_SESSIONS_KEPT).toBe('update:sessionsKept')
  })

  it('a call with no question still goes as the two lists (main reads them as none)', async () => {
    el.ipcRenderer.invoke.mockClear()
    await api.update.sessionsKept(undefined)
    expect(el.ipcRenderer.invoke).toHaveBeenCalledWith(IPC.UPDATE_SESSIONS_KEPT, { agents: undefined, terminals: undefined })
  })

  it('hands back what main answers', async () => {
    el.ipcRenderer.invoke.mockResolvedValueOnce({ agents: 2, terminals: 1 })
    await expect(api.update.sessionsKept({ agents: [], terminals: [] })).resolves.toEqual({ agents: 2, terminals: 1 })
  })
})
