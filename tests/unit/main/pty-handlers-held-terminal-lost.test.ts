/**
 * The PTY handlers give the session helper's terminals
 * the way a tab is told that its held terminal could not be attached again,
 * just before that terminal's exit: one channel, `pty:heldTerminalLost`, to
 * the app's window (the one every spawn is given), with the terminal's id,
 * which the renderer hears whether or not a view of that terminal listens
 * (renderer/utils/heldTerminalLost.ts). No window, or one already destroyed:
 * nothing is sent. That a lost tab's terminal calls it just before its exit
 * is session-helper-flow.test.ts.
 *
 * The real registerPtyHandlers on a fake ipcMain, with pty-manager, the logs,
 * the configs and the start-up ssh lookup mocked; helper-pty's setter is
 * caught, the rest of it real (as pty-handlers-replay-at-holder-size.test.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const H = vi.hoisted(() => ({
  notice: undefined as undefined | ((sessionId: string) => void),
  notHeld: undefined as undefined | ((sessionId: string, sentence: string) => void),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: class {},
  app: { getPath: () => '' },
}))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(),
  endSshRemote: vi.fn(), probeTmuxLive: vi.fn(),
}))
vi.mock('../../../src/main/ssh-program', () => ({ startSshProgramLookup: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/session-helper/helper-pty', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/helper-pty')>()),
  setHeldTerminalLostNotice: (notice: (sessionId: string) => void) => { H.notice = notice },
  setNotHeldNotice: (notice: (sessionId: string, sentence: string) => void) => { H.notHeld = notice },
}))

const send = vi.fn()
let destroyed = false
let win: unknown = { isDestroyed: () => destroyed, webContents: { send } }

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')
registerPtyHandlers(() => win as never)

beforeEach(() => {
  send.mockClear()
  destroyed = false
  win = { isDestroyed: () => destroyed, webContents: { send } }
})

describe('a held terminal that could not be attached again', () => {
  it('is told to the app\'s window on the one channel, with the terminal\'s id, a tab\'s or its partner\'s', () => {
    expect(H.notice).toBeTypeOf('function')
    H.notice!('s-1')
    H.notice!('s-1-partner')
    expect(IPC.PTY_HELD_TERMINAL_LOST).toBe('pty:heldTerminalLost')
    expect(send.mock.calls).toEqual([['pty:heldTerminalLost', 's-1'], ['pty:heldTerminalLost', 's-1-partner']])
  })

  it('no window, or one destroyed: nothing is sent, and nothing throws', () => {
    destroyed = true
    expect(() => H.notice!('s-1')).not.toThrow()
    win = null
    expect(() => H.notice!('s-1')).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('a start the session helper did not take, known only after its answer (2.1.3-beta.44)', () => {
  it('is told to the app\'s window on the tab\'s start-note channel, in the sentence a start\'s answer carries', () => {
    expect(H.notHeld).toBeTypeOf('function')
    H.notHeld!('s-1', 'Not held by the session helper. This tab runs the usual way and ends when the app closes.')
    expect(send.mock.calls).toEqual([['pty:usualPathNote:s-1', 'Not held by the session helper. This tab runs the usual way and ends when the app closes.']])
  })

  it('no window, or one destroyed: nothing is sent, and nothing throws', () => {
    destroyed = true
    expect(() => H.notHeld!('s-1', 'x')).not.toThrow()
    win = null
    expect(() => H.notHeld!('s-1', 'x')).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})
