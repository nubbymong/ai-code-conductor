// The Machines page's bridge (2.1.3-beta.6, plan section C.1; the remote
// machines' five, 2.1.3-beta.17 A2): the channel names are pinned (a rename
// breaks the preload, the typings and the handlers together), and each preload
// method invokes exactly its own channel with the caller's argument unchanged
// and hands back what main answers. (That every IPC value is unique is pinned
// once, for all channels, in ipc-channels-channels.test.ts.)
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

beforeEach(() => { el.ipcRenderer.invoke.mockClear(); el.ipcRenderer.on.mockClear(); el.ipcRenderer.removeListener.mockClear() })

describe('Machines channel names', () => {
  it('pins each channel string', () => {
    const ipc = IPC as unknown as Record<string, string>
    expect(ipc.MACHINES_STATUS).toBe('machines:status')
    expect(ipc.MACHINES_SELF_TEST).toBe('machines:selfTest')
    expect(ipc.MACHINES_END_SESSION).toBe('machines:endSession')
    expect(ipc.MACHINES_REATTACH).toBe('machines:reattach')
    // 2.1.3-beta.17 (plan section A2): the remote machines' doors.
    expect(ipc.MACHINES_REMOTE_STATE).toBe('machines:remote:state')
    expect(ipc.MACHINES_REMOTE_PREPARE).toBe('machines:remote:prepare')
    expect(ipc.MACHINES_REMOTE_ADD).toBe('machines:remote:add')
    expect(ipc.MACHINES_REMOTE_ADD_STOP).toBe('machines:remote:add-stop')
    expect(ipc.MACHINES_REMOTE_CHECK).toBe('machines:remote:check')
    expect(ipc.MACHINES_REMOTE_REMOVE).toBe('machines:remote:remove')
  })
})

describe('Machines preload bridge', () => {
  it('each method invokes exactly its own channel with the argument unchanged', async () => {
    const cases: Array<[() => Promise<unknown>, string, unknown[]]> = [
      [() => api.machines.status(), IPC.MACHINES_STATUS, [undefined]],
      [() => api.machines.status(true), IPC.MACHINES_STATUS, [true]],
      [() => api.machines.runSelfTest(), IPC.MACHINES_SELF_TEST, []],
      [() => api.machines.endSession('held-1'), IPC.MACHINES_END_SESSION, ['held-1']],
      [() => api.machines.reattach('held-1'), IPC.MACHINES_REATTACH, ['held-1']],
      [() => api.machines.remote.state(), IPC.MACHINES_REMOTE_STATE, []],
      [() => api.machines.remote.prepare('cfg-1'), IPC.MACHINES_REMOTE_PREPARE, ['cfg-1']],
      [() => api.machines.remote.add('a'.repeat(32)), IPC.MACHINES_REMOTE_ADD, ['a'.repeat(32)]],
      [() => api.machines.remote.addStop('a'.repeat(32)), IPC.MACHINES_REMOTE_ADD_STOP, ['a'.repeat(32)]],
      [() => api.machines.remote.check('b'.repeat(32)), IPC.MACHINES_REMOTE_CHECK, ['b'.repeat(32)]],
      [() => api.machines.remote.remove('b'.repeat(32)), IPC.MACHINES_REMOTE_REMOVE, ['b'.repeat(32)]],
    ]
    for (const [run, channel, args] of cases) {
      el.ipcRenderer.invoke.mockClear()
      await run()
      expect(el.ipcRenderer.invoke).toHaveBeenCalledTimes(1)
      expect(el.ipcRenderer.invoke).toHaveBeenCalledWith(channel, ...args)
    }
  })

  it('hands back what main answers', async () => {
    const answer = { ok: false, message: 'That terminal is no longer held.' }
    el.ipcRenderer.invoke.mockResolvedValueOnce(answer)
    expect(await api.machines.endSession('x')).toBe(answer)
  })

  it('offers no push but the two of the machines\' accounts and the sign-in question: the page reads on open, on Refresh and after each action', () => {
    // 2.1.3-beta.32 (plan D55, lane L0): This computer's tools reading (asked, never pushed).
    expect(Object.keys(api.machines).sort()).toEqual(['endSession', 'reattach', 'remote', 'runSelfTest', 'status', 'tools'])
    // 2.1.3-beta.19 section 1.2: the kept sessions (asked, never pushed), End of one, End of a tab's own.
    // 2.1.3-beta.20 section 3: the machines' accounts (asked), a sign-out, and two pushes: a machine's
    // accounts after each read, and a helper tab's account notice.
    // 2.1.3-beta.26: the sign-in dialog's question (a push) and its answer.
    // A restart of a tab's CLI on its machine (asked).
    // 2.1.3-beta.32 (plan D38, D39, lane L0): Connect and rename (asked).
    // 2.1.3-beta.32 (lane L15): a tab's helper update (a push).
    // step L5.5: Browse for a key file (asked).
    // 2.1.3-beta.34 (lane MB): the Memory page's reading of a machine (asked).
    // 2.1.3-beta.39 (lane CON39): saving a container's entry under its machine (asked).
    // 2.1.3-beta.45: Stop while an Add runs (asked).
    expect(Object.keys(api.machines.remote).sort()).toEqual(['accountSignOut', 'accounts', 'accountsAdopt', 'add', 'addStop', 'check', 'connect', 'endSession', 'endTab', 'memory', 'onAccountNotice', 'onAccountsChanged', 'onHelperUpdate', 'onSignInAsk', 'pickKeyFile', 'prepare', 'remove', 'rename', 'restartProgram', 'saveContainer', 'sessions', 'signInAnswer', 'state'])
  })

  it('2.1.3-beta.32 (lane L15): a tab helper update listens on its own channel, and only a notice that reads is handed on', () => {
    const cb = vi.fn()
    api.machines.remote.onHelperUpdate(cb)
    const call = el.ipcRenderer.on.mock.calls.find((c: unknown[]) => c[0] === IPC.REMOTE_HELPER_UPDATE)
    expect(call).toBeDefined()
    const handler = call![1] as (e: unknown, d: unknown) => void
    handler({}, { sessionId: 't', state: 'updated' })
    handler({}, { sessionId: 't', state: 'not-a-state' })
    handler({}, 'x')
    expect(cb.mock.calls).toEqual([[{ sessionId: 't', state: 'updated' }]])
  })

  it('2.1.3-beta.26: the sign-in question listens on its own channel, and the answer goes to its own with what it is given', async () => {
    const ipc = IPC as unknown as Record<string, string>
    expect(ipc.REMOTE_SIGN_IN_ASK).toBe('machines:remote:signInAsk')
    expect(ipc.REMOTE_SIGN_IN_ANSWER).toBe('machines:remote:signInAnswer')
    el.ipcRenderer.on.mockClear()
    el.ipcRenderer.removeListener.mockClear()
    const off = api.machines.remote.onSignInAsk(() => {})
    expect(el.ipcRenderer.on.mock.calls.map((c: unknown[]) => c[0])).toEqual([IPC.REMOTE_SIGN_IN_ASK])
    off()
    expect(el.ipcRenderer.removeListener.mock.calls.map((c: unknown[]) => c[0])).toEqual([IPC.REMOTE_SIGN_IN_ASK])
    el.ipcRenderer.invoke.mockClear()
    el.ipcRenderer.invoke.mockResolvedValueOnce(true)
    const a = { id: 'a'.repeat(32), answer: 'typed', keep: false }
    expect(await api.machines.remote.signInAnswer(a)).toBe(true)
    expect(el.ipcRenderer.invoke).toHaveBeenCalledTimes(1)
    expect(el.ipcRenderer.invoke).toHaveBeenCalledWith(IPC.REMOTE_SIGN_IN_ANSWER, a)
    // Unchanged: the very object it was given.
    expect(el.ipcRenderer.invoke.mock.calls[0][1]).toBe(a)
  })

  it('2.1.3-beta.20: the accounts and a sign-out go to their own channels with what they are given; Remove passes its options only when given; the pushes listen on their own channels', async () => {
    el.ipcRenderer.invoke.mockResolvedValue({ machines: [] })
    await api.machines.remote.accounts()
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_ACCOUNTS)
    const req = { did: 'd'.repeat(32), profileId: 'profile-a', confirmMachineOwn: true }
    await api.machines.remote.accountSignOut(req)
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_ACCOUNT_SIGN_OUT, req)
    await api.machines.remote.remove('d'.repeat(32), { forget: true })
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_REMOVE, 'd'.repeat(32), { forget: true })
    const adopt = { did: 'd'.repeat(32), profileIds: ['profile-a'] }
    await api.machines.remote.accountsAdopt(adopt)
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_ACCOUNTS_ADOPT, adopt)
    await api.machines.remote.remove('d'.repeat(32), { forget: true })
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_REMOVE, 'd'.repeat(32), { forget: true })
    el.ipcRenderer.on.mockClear()
    const off1 = api.machines.remote.onAccountsChanged(() => {})
    const off2 = api.machines.remote.onAccountNotice(() => {})
    expect(el.ipcRenderer.on.mock.calls.map((c: unknown[]) => c[0])).toEqual([IPC.MACHINES_REMOTE_ACCOUNTS_CHANGED, IPC.REMOTE_ACCOUNT_NOTICE])
    off1()
    off2()
    expect(el.ipcRenderer.removeListener).toHaveBeenCalledTimes(2)
  })

  it('2.1.3-beta.19: the kept sessions and both Ends go to their own channels, with what they are given', async () => {
    el.ipcRenderer.invoke.mockResolvedValue({ machines: [] })
    await api.machines.remote.sessions()
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_SESSIONS)
    await api.machines.remote.endSession('d'.repeat(32), 'rm' + 'c'.repeat(30))
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_END_SESSION, 'd'.repeat(32), 'rm' + 'c'.repeat(30))
    await api.machines.remote.endTab('kept-1', 'd'.repeat(32))
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_END_TAB, 'kept-1', 'd'.repeat(32))
  })

  it('a restart of a CLI on its machine goes to its own channel, with the tab id alone', async () => {
    el.ipcRenderer.invoke.mockResolvedValue({ ok: true, message: 'Restarting Claude Code on its machine.' })
    expect(await api.machines.remote.restartProgram('kept-1')).toEqual({ ok: true, message: 'Restarting Claude Code on its machine.' })
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_RESTART_PROGRAM, 'kept-1')
    // 2.1.3-beta.42 (PARI42 PR 4, D5): the literal false takes the mark back; nothing else is passed on as a second argument.
    await api.machines.remote.restartProgram('kept-1', false)
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_RESTART_PROGRAM, 'kept-1', false)
    await (api.machines.remote.restartProgram as (id: string, mark?: unknown) => Promise<unknown>)('kept-1', 'false')
    expect(el.ipcRenderer.invoke).toHaveBeenLastCalledWith(IPC.MACHINES_REMOTE_RESTART_PROGRAM, 'kept-1')
  })
})
