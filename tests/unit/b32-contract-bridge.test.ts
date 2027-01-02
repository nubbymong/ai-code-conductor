// 2.1.3-beta.32 (plan v3.2 lane L0): the contract's five new doors. Their
// channel names are pinned (a rename breaks the preload, the typings and the
// handlers lanes L2 and L5 add, together), each preload method invokes exactly
// its own channel, and only the bounded argument crosses: This computer's
// tools reading takes a refresh flag and nothing else. No handler is
// registered for them yet; nothing calls them until those lanes merge.
import { describe, it, expect, vi, beforeEach } from 'vitest'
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

beforeEach(() => { el.ipcRenderer.invoke.mockClear() })

const NEW: Record<string, string> = {
  MACHINES_REMOTE_CONNECT: 'machines:remote:connect',
  MACHINES_REMOTE_RENAME: 'machines:remote:rename',
  MACHINES_REMOTE_SAVE_CONTAINER: 'machines:remote:saveContainer',
  MACHINES_TOOLS: 'machines:tools',
  PICTURES_SUMMARY: 'pictures:summary',
  PICTURES_CLEAR: 'pictures:clear',
}

describe('beta.32 contract channels', () => {
  it('pins each new channel string, each once across the whole table', () => {
    const ipc = IPC as unknown as Record<string, string>
    for (const [key, value] of Object.entries(NEW)) {
      expect(ipc[key]).toBe(value)
      expect(Object.values(ipc).filter((v) => v === value)).toHaveLength(1)
    }
  })
})

describe('beta.32 contract preload bridge', () => {
  it('each method invokes exactly its own channel', async () => {
    const req = { host: 'machine.example', user: 'someone', port: 22, signIn: 'key' }
    const cases: Array<[() => Promise<unknown>, string, unknown[]]> = [
      [() => api.machines.remote.connect(req), IPC.MACHINES_REMOTE_CONNECT, [req]],
      [() => api.machines.remote.rename('b'.repeat(32), 'Lab box'), IPC.MACHINES_REMOTE_RENAME, ['b'.repeat(32), 'Lab box']],
      [() => api.machines.remote.rename('b'.repeat(32), ''), IPC.MACHINES_REMOTE_RENAME, ['b'.repeat(32), '']],
      [() => api.machines.tools(true), IPC.MACHINES_TOOLS, [true]],
      // 2.1.3-beta.39 (containers under machines): one container's entry, as exactly its seven fields.
      [() => api.machines.remote.saveContainer({ did: 'b'.repeat(32), name: 'maps-dev', engine: 'docker', mode: 'join', sudo: false, shell: 'bash', sudoPassword: 'x', id: 'y' }), IPC.MACHINES_REMOTE_SAVE_CONTAINER, [{ did: 'b'.repeat(32), name: 'maps-dev', engine: 'docker', mode: 'join', sudo: false, shell: 'bash' }]],
      [() => api.pictures.summary(), IPC.PICTURES_SUMMARY, []],
      [() => api.pictures.clear(), IPC.PICTURES_CLEAR, []],
    ]
    for (const [call, channel, args] of cases) {
      el.ipcRenderer.invoke.mockClear()
      el.ipcRenderer.invoke.mockResolvedValueOnce({ answer: channel })
      await expect(call()).resolves.toEqual({ answer: channel })
      expect(el.ipcRenderer.invoke).toHaveBeenCalledTimes(1)
      expect(el.ipcRenderer.invoke).toHaveBeenCalledWith(channel, ...args)
    }
  })

  it('the tools reading carries a refresh flag and nothing else: anything but true is false', async () => {
    for (const given of [undefined, false, 'true', 1, { refresh: true }, null]) {
      el.ipcRenderer.invoke.mockClear()
      await api.machines.tools(given)
      expect(el.ipcRenderer.invoke).toHaveBeenCalledWith(IPC.MACHINES_TOOLS, false)
    }
  })

  it('Connect sends the machine itself and the Add panel\'s own fields only, each only as a string', async () => {
    // 2.1.3-beta.32 step L5.5 (plan A8, A9): the Add panel's
    // key file path, the password typed there and the config it was filled
    // from cross, each only as a string; nothing else the caller adds does.
    const extra = { host: 'machine.example', user: 'someone', port: 2222, signIn: 'password', password: 'hunter2', passphrase: 'x', keyFile: 'C:/k', fromConfig: 'cfg-1', token: 't' }
    el.ipcRenderer.invoke.mockClear()
    await api.machines.remote.connect(extra)
    expect(el.ipcRenderer.invoke).toHaveBeenCalledTimes(1)
    const [channel, sent, ...rest] = el.ipcRenderer.invoke.mock.calls[0]
    expect(channel).toBe(IPC.MACHINES_REMOTE_CONNECT)
    expect(rest).toEqual([])
    expect(sent).toEqual({ host: 'machine.example', user: 'someone', port: 2222, signIn: 'password', password: 'hunter2', keyFile: 'C:/k', fromConfig: 'cfg-1' })
    expect(Object.keys(sent as object).sort()).toEqual(['fromConfig', 'host', 'keyFile', 'password', 'port', 'signIn', 'user'])
    // A field that is not a string does not cross at all; the machine's own four always do, as given.
    el.ipcRenderer.invoke.mockClear()
    await api.machines.remote.connect({ host: 'machine.example', user: 'someone', port: 22, signIn: 'key', keyFile: { toString: () => 'C:/k' }, password: 42, fromConfig: ['cfg-1'] })
    expect(el.ipcRenderer.invoke.mock.calls[0][1]).toEqual({ host: 'machine.example', user: 'someone', port: 22, signIn: 'key' })
  })

  it('Connect carries the set-up\'s own word for this address as a yes, and as nothing else', async () => {
    const base = { host: 'machine.example', user: 'someone', port: 22, signIn: 'key' as const }
    el.ipcRenderer.invoke.mockClear()
    await api.machines.remote.connect({ ...base, thisAddress: true })
    expect(el.ipcRenderer.invoke.mock.calls[0][1]).toEqual({ ...base, thisAddress: true })
    for (const given of [undefined, false, 'true', 1, { yes: true }]) {
      el.ipcRenderer.invoke.mockClear()
      await api.machines.remote.connect({ ...base, thisAddress: given as never })
      expect(el.ipcRenderer.invoke.mock.calls[0][1]).toEqual(base)
    }
  })

  it('Connect carries the name its Stop goes by, only as a string', async () => {
    const base = { host: 'machine.example', user: 'someone', port: 22, signIn: 'key' as const }
    el.ipcRenderer.invoke.mockClear()
    await api.machines.remote.connect({ ...base, stopToken: 'ab'.repeat(16) })
    expect(el.ipcRenderer.invoke.mock.calls[0][1]).toEqual({ ...base, stopToken: 'ab'.repeat(16) })
    el.ipcRenderer.invoke.mockClear()
    await api.machines.remote.connect({ ...base, stopToken: 7 as never })
    expect(el.ipcRenderer.invoke.mock.calls[0][1]).toEqual(base)
  })

  it('Browse for a key file invokes its own channel with nothing: the answer is a path or null, never the file', async () => {
    expect(IPC.MACHINES_REMOTE_PICK_KEY_FILE).toBe('machines:remote:pickKeyFile')
    el.ipcRenderer.invoke.mockClear()
    await api.machines.remote.pickKeyFile('ignored')
    expect(el.ipcRenderer.invoke).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.invoke.mock.calls[0]).toEqual([IPC.MACHINES_REMOTE_PICK_KEY_FILE])
  })

  it('the existing doors beside them are still there (additions only)', () => {
    for (const k of ['status', 'runSelfTest', 'endSession', 'reattach']) expect(typeof api.machines[k]).toBe('function')
    for (const k of ['state', 'prepare', 'add', 'check', 'remove', 'sessions', 'accounts', 'signInAnswer']) expect(typeof api.machines.remote[k]).toBe('function')
    for (const k of ['captureRectangle', 'captureWindow', 'listWindows']) expect(typeof api.screenshot[k]).toBe('function')
  })
})
