/**
 * The renderer's write door, `pty:write` (plan 2.1.3-beta.17, section A2,
 * plan-review finding 6). From 2.1.3-beta.18 (plan section
 * 3.2) a long request is no longer held back on a tab through the session
 * helper: every write, that one included, reaches writePty whole and unchanged. The kill door (a close or a Restart)
 * forgets a remote tab's start after killPty. The SSH flow door answers
 * 'through-helper' for a tab through the helper (also after a start that
 * failed), so the overlay's catch-up poll does not put the 'Waiting for SSH
 * login' card back over it; any other tab answers 'connecting' (the old SSH
 * path's own flow, which answered for itself, is deleted: 2.1.3-beta.40, lane
 * LEG39, PR 6).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const on = new Map<string, (...a: unknown[]) => unknown>()
const handles = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handles.set(ch, fn) },
    on: (ch: string, fn: (...a: unknown[]) => unknown) => { on.set(ch, fn) },
  },
  BrowserWindow: class {},
}))
const writePty = vi.fn()
const order: string[] = []
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: (...a: unknown[]) => writePty(...a), resizePty: vi.fn(), killPty: (id: string) => { order.push(`killPty ${id}`) },
}))
const helperTab = vi.fn((_id: string) => false)
/** The machine that keeps a kept tab's session (2.1.3-beta.19 section 1.2), by app session id. */
const keptOn = new Map<string, string>()
// Since section 1.2 the SSH flow door asks remoteHelperFlowState (a kept tab's
// answer names its machine); stood in for here by the same rule.
vi.mock('../../../src/main/remote-helper', () => ({
  remoteHelperFlowState: (id: string) => {
    if (!helperTab(id)) return null
    const did = keptOn.get(id)
    return did ? { state: 'through-helper', kept: { did } } : { state: 'through-helper' }
  },
  forgetRemoteHelperTab: (id: string) => { order.push(`forget ${id}`) },
  // 2.1.3-beta.42 (REACH41 PR 3): the handlers set the window's push of where tabs wait; this case reads none of it.
  setRemoteReachSink: vi.fn(),
  remoteReachView: () => null,
  pressRemoteTab: () => 'gone',
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => 'pw' }))
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => [] }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const write = on.get('pty:write')!

const LONG = `${'x'.repeat(300)} (a one-line request longer than one 256-byte slice)\r`

beforeEach(() => {
  writePty.mockClear()
})

describe('pty:write and a tab through the session helper', () => {
  it('a long one-line request reaches writePty whole and unchanged, on a tab through the helper as on any other', () => {
    expect(write).toBeTypeOf('function')
    helperTab.mockImplementation(() => true)
    try {
      write({}, 'tab-remote', LONG)
      expect(writePty).toHaveBeenCalledTimes(1)
      expect(writePty).toHaveBeenCalledWith('tab-remote', LONG)
    } finally {
      helperTab.mockImplementation(() => false)
    }
  })

  it('every other write reaches writePty whole and unchanged', () => {
    write({}, 'tab-any', LONG)
    expect(writePty).toHaveBeenCalledTimes(1)
    expect(writePty).toHaveBeenCalledWith('tab-any', LONG)
    write({}, 'tab-any', 'ls\r')
    expect(writePty).toHaveBeenLastCalledWith('tab-any', 'ls\r')
  })
})

describe('pty:kill and a tab through the session helper', () => {
  it('a close or a Restart forgets the tab\'s start through the helper after killPty (a start that failed is over already, so killPty does not reach it)', () => {
    const kill = on.get('pty:kill')!
    order.length = 0
    kill({}, 'tab-remote', 'close')
    kill({}, 'tab-again', 'restart')
    expect(order).toEqual(['killPty tab-remote', 'forget tab-remote', 'killPty tab-again', 'forget tab-again'])
  })
})

describe('ssh:flow:getState and a tab through the session helper', () => {
  it('a tab through the helper answers through-helper; any other tab answers connecting', async () => {
    const getState = handles.get('ssh:flow:getState')!
    expect(getState).toBeTypeOf('function')
    try {
      helperTab.mockImplementation(() => true)
      expect(await getState({}, 'tab-remote')).toEqual({ state: 'through-helper' })
      expect(helperTab).toHaveBeenCalledWith('tab-remote')
      // A kept tab's answer names the machine that keeps it (2.1.3-beta.19 section 1.2).
      keptOn.set('tab-kept', '0123456789abcdef0123456789abcdef')
      expect(await getState({}, 'tab-kept')).toEqual({ state: 'through-helper', kept: { did: '0123456789abcdef0123456789abcdef' } })
      keptOn.clear()
      helperTab.mockImplementation(() => false)
      expect(await getState({}, 'tab-usual')).toEqual({ state: 'connecting' })
    } finally {
      helperTab.mockImplementation(() => false)
    }
  })
})
