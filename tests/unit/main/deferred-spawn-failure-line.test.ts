// The reason line of a deferred spawn that failed (writeDeferredSpawnFailureReason,
// pty-manager.ts) is main's own words: it reaches the window on the session's
// channel through the one output pipeline as MAIN_LINE (session-output.ts),
// and is never counted and never fed to the Watchdog. Kept from
// pty-ssh-io-guard.test.ts, whose other case went with the old SSH start path;
// a local session's deferred start still writes this line.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as os from 'os'
import { entriesOf, recordOutputReaders, type OutputReaders } from '../../helpers/session-output-readers'

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('no PTY is started here') } }))
vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), on: () => {}, quit: () => {}, isPackaged: false },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
  shell: { openExternal: () => {} },
}))

const { writeDeferredSpawnFailureReason } = await import('../../../src/main/pty-manager')

const sent: Array<[string, unknown]> = []
const fakeWin = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false } as never

let readers: OutputReaders
beforeEach(() => { sent.length = 0; readers = recordOutputReaders() })
afterEach(() => { readers.restore() })

describe('a deferred spawn failure\'s reason (main\'s own line)', () => {
  it('reaches the window on the session\'s channel, and is never counted or fed to the Watchdog', () => {
    const SID = 'deferredfail'.padEnd(24, '0')
    writeDeferredSpawnFailureReason(fakeWin, SID, new Error('the host control X was not applied'))
    expect(sent).toHaveLength(1)
    expect(sent[0][0]).toBe(`pty:data:${SID}`)
    expect(String(sent[0][1])).toContain('the host control X was not applied')
    expect(entriesOf(readers.counted, SID)).toEqual([])
    expect(entriesOf(readers.fed, SID)).toEqual([])
  })
})
