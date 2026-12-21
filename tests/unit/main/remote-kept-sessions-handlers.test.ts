/**
 * The Machines page's doors for kept sessions (plan 2.1.3-beta.19 section 1.2):
 * the list (one list exec per machine listed: every added
 * machine while the switch is on; with it off, only those a left-running
 * 'helper' entry or a saved tab's mark names, so kept sessions are still
 * listed and can be ended), End of one on its card, End of a tab's own; each
 * answers only the app's window and checks what it is given; and the one list
 * at start-up (no daemon, no polling).
 *
 * PURE: ipcMain is the shared mock; the remote helper's list and end are
 * watched.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ipcMain } from 'electron'
import { IPC } from '../../../src/shared/ipc-channels'

const h = vi.hoisted(() => ({
  settings: null as Record<string, unknown> | null,
  registry: [] as unknown[],
  saved: null as unknown,
  listed: [] as Array<readonly string[] | undefined>,
  ended: [] as unknown[][],
  restarts: [] as string[],
}))

vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (name: string) => (name === 'settings' ? h.settings : name === 'configs' ? [] : null),
}))
vi.mock('../../../src/main/session-state', () => ({
  readDetachedRemotesRegistry: () => h.registry,
  peekSessionState: () => h.saved,
}))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  setRemoteHelperDeps: () => {},
  listRemoteSessions: async (dids?: readonly string[]) => { h.listed.push(dids); return (dids ?? ['f'.repeat(32)]).map((did) => ({ did, ok: true, sessions: [] })) },
  endRemoteSession: async (...a: unknown[]) => { h.ended.push(['session', ...a]); return { ok: true, message: 'Ended.' } },
  endRemoteTab: async (...a: unknown[]) => { h.ended.push(['tab', ...a]); return { ok: true, message: 'Ended.' } },
  restartRemoteProgram: (id: string, mark = true) => { h.restarts.push(mark ? id : `${id} (take back)`); return { ok: true, message: 'Restarting Claude Code on its machine.' } },
}))
vi.mock('../../../src/main/remote-helper/machines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/machines')>()),
  fileStore: () => ({ read: () => ({ v: 1, installId: 'f'.repeat(32), machines: [] }), write: () => {} }),
}))
vi.mock('../../../src/main/remote-helper/ssh-exec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/ssh-exec')>()),
  nodeSshRunner: () => ({}),
}))

const { registerRemoteMachinesHandlers, STARTUP_SESSIONS_DELAY_MS } = await import('../../../src/main/ipc/remote-machines-handlers')
const { MACHINES_NOT_APP } = await import('../../../src/main/ipc/machines-handlers')

type Handler = (event: unknown, ...args: unknown[]) => Promise<any>
const handlers = new Map<string, Handler>()
const frame = { id: 'main-frame' }
const webContents = { mainFrame: frame }
const win = { isDestroyed: () => false, webContents } as any
const appEvent = { sender: webContents, senderFrame: frame }
const stranger = { sender: webContents, senderFrame: { id: 'sub-frame' } }
const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(appEvent, ...args)

const DID_A = 'a'.repeat(32)
const DID_B = 'b'.repeat(32)
const SID = `rm${'c'.repeat(30)}`

beforeEach(() => {
  handlers.clear()
  vi.mocked(ipcMain.handle).mockReset()
  vi.mocked(ipcMain.handle).mockImplementation(((channel: string, fn: Handler) => { handlers.set(channel, fn) }) as any)
  h.settings = {}
  h.registry = []
  h.saved = null
  h.listed = []
  h.ended = []
  h.restarts = []
})
afterEach(() => { vi.useRealTimers() })

describe('the kept sessions\' list', () => {
  // 2.1.3-beta.38 (the remote cutover): every added machine, with no switch
  // (its off cases, listing only the machines a kept tab names, went with it).
  it('every added machine is listed', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    await call(IPC.MACHINES_REMOTE_SESSIONS)
    expect(h.listed).toEqual([undefined])
  })

  it('a stranger gets none, and nothing is asked', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    expect(await handlers.get(IPC.MACHINES_REMOTE_SESSIONS)!(stranger)).toEqual({ machines: [] })
    expect(h.listed).toEqual([])
  })

  it('at start-up, once, after its delay: the same list (no daemon, no polling)', async () => {
    vi.useFakeTimers()
    registerRemoteMachinesHandlers(() => win, 'win32')
    expect(h.listed).toEqual([])
    await vi.advanceTimersByTimeAsync(STARTUP_SESSIONS_DELAY_MS)
    expect(h.listed).toEqual([undefined])
    await vi.advanceTimersByTimeAsync(STARTUP_SESSIONS_DELAY_MS * 10)
    expect(h.listed).toHaveLength(1)
  })
})

describe('End', () => {
  it('on a card: the machine and the helper session id, each checked first', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    expect((await call(IPC.MACHINES_REMOTE_END_SESSION, DID_A, SID)).ok).toBe(true)
    expect(h.ended).toEqual([['session', DID_A, SID]])
    expect((await call(IPC.MACHINES_REMOTE_END_SESSION, 'nope', SID)).ok).toBe(false)
    expect((await call(IPC.MACHINES_REMOTE_END_SESSION, DID_A, 'rm-not-one')).ok).toBe(false)
    expect(h.ended).toHaveLength(1)
  })

  it('a tab\'s own: its app session id, and the machine of a session left running', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    expect((await call(IPC.MACHINES_REMOTE_END_TAB, 'kept-1', DID_A)).ok).toBe(true)
    expect((await call(IPC.MACHINES_REMOTE_END_TAB, 'kept-2')).ok).toBe(true)
    expect(h.ended).toEqual([['tab', 'kept-1', DID_A], ['tab', 'kept-2', undefined]])
    expect((await call(IPC.MACHINES_REMOTE_END_TAB, 'bad id!', DID_A)).ok).toBe(false)
    expect((await call(IPC.MACHINES_REMOTE_END_TAB, 'kept-3', 'nope')).ok).toBe(false)
    expect(h.ended).toHaveLength(2)
  })

  it('a stranger ends nothing', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    expect(await handlers.get(IPC.MACHINES_REMOTE_END_SESSION)!(stranger, DID_A, SID)).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    expect(await handlers.get(IPC.MACHINES_REMOTE_END_TAB)!(stranger, 'kept-1')).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    expect(h.ended).toEqual([])
  })
})

// Restart Claude Code (or Codex) on its machine, by the tab's app session id.
describe("a restart of a tab's CLI on its machine", () => {
  it("is its own channel, answers what main answers for a tab's app session id, and passes on nothing else", async () => {
    expect(IPC.MACHINES_REMOTE_RESTART_PROGRAM).toBe('machines:remote:restartProgram')
    registerRemoteMachinesHandlers(() => win, 'win32')
    // 2.1.3-beta.32 (plan D57): a sentence with no code crosses beside it as data, on one line.
    expect(await call(IPC.MACHINES_REMOTE_RESTART_PROGRAM, 'kept-1')).toEqual({ ok: true, message: 'Restarting Claude Code on its machine.', messageData: 'Restarting Claude Code on its machine' })
    expect(h.restarts).toEqual(['kept-1'])
    for (const bad of ['bad id!', '', 'x'.repeat(129), 7, null, undefined, { id: 'kept-1' }]) {
      expect(await call(IPC.MACHINES_REMOTE_RESTART_PROGRAM, bad)).toEqual({ ok: false, message: 'That is not a tab of this app.', messageCode: 'refused' })
    }
    expect(h.restarts).toEqual(['kept-1'])
  })

  // 2.1.3-beta.42 (PARI42 PR 4, D5): only the literal `false` takes the mark back; any other second argument is the action.
  it('takes the mark back only for the literal false', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    await call(IPC.MACHINES_REMOTE_RESTART_PROGRAM, 'kept-1', false)
    for (const other of ['false', 0, null, undefined, {}, [false], true]) await call(IPC.MACHINES_REMOTE_RESTART_PROGRAM, 'kept-1', other)
    expect(h.restarts).toEqual(['kept-1 (take back)', ...Array(7).fill('kept-1')])
    for (const bad of ['bad id!', '', 7, null]) await call(IPC.MACHINES_REMOTE_RESTART_PROGRAM, bad, false)
    expect(h.restarts.length).toBe(8)
  })

  it('a stranger restarts nothing', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    expect(await handlers.get(IPC.MACHINES_REMOTE_RESTART_PROGRAM)!(stranger, 'kept-1')).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    expect(h.restarts).toEqual([])
  })
})
