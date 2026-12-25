// [host] The first-run Claude Code setup terminal (setup-handlers.ts) sends its
// output through the one output pipeline (src/main/session-output.ts; beta.33
// lane S1) like every tab's. It is not a session, so the site passes
// `observed: false`: nothing counts it and no Watchdog reads it (a count would
// leave an orphan "__cli_setup__" row on the Services page that nothing ever
// ends, since no view of that terminal reports a count). These cases fire the
// terminal's own data event, read what the window receives and what main's two
// readers (the integrity count and the Watchdog's feed) take. Only the PTY, the
// Claude Code resolution and the first-start warm-up are faked; nothing is
// started.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as os from 'node:os'
import { entriesOf, recordOutputReaders, type OutputReaders } from '../../helpers/session-output-readers'

const SETUP_SESSION = '__cli_setup__'
const RESOLVED = 'C:\\Users\\A\\.local\\bin\\claude.exe'
type FakePty = {
  onData: (cb: (data: string) => void) => void
  onExit: ReturnType<typeof vi.fn>
  write: ReturnType<typeof vi.fn>
  kill: ReturnType<typeof vi.fn>
  data: Array<(data: string) => void>
  failStart?: (error: Error, code: number) => void
}
const h = vi.hoisted(() => ({
  ptys: [] as FakePty[],
  win: null as null | { isDestroyed: () => boolean; webContents: { send: (channel: string, data?: unknown) => void } },
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  /** #870: node-pty's Windows agent with the event it tells a start that did not connect to. */
  libraryAgent: false,
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: { fromWebContents: () => h.win, getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: () => os.tmpdir() },
}))
vi.mock('node-pty', () => ({
  spawn: () => {
    const data: Array<(d: string) => void> = []
    const p = {
      data,
      onData: (cb: (d: string) => void) => { data.push(cb) },
      onExit: vi.fn(), write: vi.fn(), kill: vi.fn(),
    }
    h.ptys.push(p as unknown as FakePty)
    if (h.libraryAgent) {
      // The library's own shape: WindowsTerminal hears the agent's error first, drops it and emits 'exit' with the agent's code.
      const { createRequire } = require('module') as typeof import('module')
      const { EventEmitter2 } = createRequire(process.cwd() + '/package.json')('node-pty/lib/eventEmitter2') as { EventEmitter2: new () => { event: (l: (e: unknown) => void) => void; fire: (e: unknown) => void } }
      const errors = new EventEmitter2()
      const agent = { _onError: errors, exitCode: undefined as number | undefined }
      errors.event(() => { for (const [cb] of p.onExit.mock.calls as Array<[(e: { exitCode: number }) => void]>) cb({ exitCode: agent.exitCode! }) })
      Object.assign(p, { _agent: agent, failStart: (error: Error, code: number) => { agent.exitCode = code; agent._onError.fire(error) } })
    }
    return p
  },
}))
vi.mock('../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: RESOLVED, args: [] }) }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null }))
vi.mock('../../../src/main/update-watcher', () => ({ getInstallPath: () => '', getProjectRootPath: () => '' }))
vi.mock('../../../src/main/claude-cli-probe', () => ({ probeClaudeCli: vi.fn(), CLAUDE_WINDOWS_NAMES: ['claude.exe', 'claude.cmd', 'claude.bat'] }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/data-paths', () => ({
  getDataDirectory: () => os.tmpdir(), getResourcesDirectory: () => os.tmpdir(),
  setDataDirectory: vi.fn(), setResourcesDirectory: vi.fn(), isDataDirFromRegistry: () => true,
}))
vi.mock('../../../src/main/first-start-warmup', () => ({
  warmFirstStart: async () => ({ outcome: 'ran', exitCode: 0, timedOut: false }),
}))

// The shared test setup replaces setup-handlers with a stub; this suite drives the real one.
const real = await vi.importActual<typeof import('../../../src/main/ipc/setup-handlers')>('../../../src/main/ipc/setup-handlers')
real.registerSetupHandlers()
const spawnCliSetup = h.handlers.get('setup:spawnCliSetup')!
const killCliSetup = h.handlers.get('setup:killCliSetup')!

let sent: Array<[string, unknown]> = []
let readers: OutputReaders

beforeEach(async () => {
  // A terminal an earlier case started is ended first, so each case starts with none.
  await killCliSetup({ sender: {} })
  h.ptys.length = 0
  h.libraryAgent = false
  sent = []
  h.win = { isDestroyed: () => false, webContents: { send: (channel, data) => { sent.push([channel, data]) } } }
  readers = recordOutputReaders()
})
afterEach(async () => {
  readers.restore()
  await killCliSetup({ sender: {} })
})

/** Start the terminal and return its PTY's data listeners. */
async function started(): Promise<Array<(data: string) => void>> {
  expect(await spawnCliSetup({ sender: {} }, 100, 20)).toBe(SETUP_SESSION)
  expect(h.ptys).toHaveLength(1)
  return h.ptys[0].data
}

describe('the setup terminal\'s output (one pipeline, not an observed session)', () => {
  it('reaches the window on its own channel, once each, unchanged and in order', async () => {
    const listeners = await started()
    expect(listeners).toHaveLength(1)
    listeners[0]('\x1b[2JWelcome to Claude Code')
    listeners[0]('\r\nPaste code here: ')
    expect(sent).toEqual([
      [`pty:data:${SETUP_SESSION}`, '\x1b[2JWelcome to Claude Code'],
      [`pty:data:${SETUP_SESSION}`, '\r\nPaste code here: '],
    ])
  })

  it('is not counted and not fed to the Watchdog (observed:false)', async () => {
    const listeners = await started()
    listeners[0]('some output')
    expect(sent).toHaveLength(1)
    expect(entriesOf(readers.counted, SETUP_SESSION)).toEqual([])
    expect(entriesOf(readers.fed, SETUP_SESSION)).toEqual([])
  })

  it('says in it why its start did not connect, before its exit, and what to do (#870)', async () => {
    h.libraryAgent = true
    await started()
    h.ptys[0].failStart!(new Error('Cannot create process, error code: 267'), 267)
    expect(sent.map(([channel]) => channel)).toEqual([`pty:data:${SETUP_SESSION}`, `pty:exit:${SETUP_SESSION}`])
    expect(String(sent[0][1])).toMatch(/After \d+\.\d s the terminal did not start: Cannot create process, error code: 267\. Close the app and open it again to try again\./)
    expect(sent[1][1]).toBe(267)
  })

  it('sends nothing, and does not throw, once the window is destroyed', async () => {
    const listeners = await started()
    h.win!.isDestroyed = () => true
    expect(() => listeners[0]('late output')).not.toThrow()
    expect(sent).toEqual([])
  })

  it('sends nothing, and does not throw, when the terminal has no window', async () => {
    h.win = null
    const listeners = await started()
    expect(() => listeners[0]('output with no window')).not.toThrow()
    expect(sent).toEqual([])
  })
})

// The setup screen can be left and opened again while its terminal runs: the screen then asks for a new terminal on the
// same channel. The first one is ended with that start, and nothing of it reaches the screen after.
describe('a second start of the setup terminal', () => {
  const ORIGINAL_PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
  afterEach(() => {
    Object.defineProperty(process, 'platform', ORIGINAL_PLATFORM)
    vi.useRealTimers()
  })
  const exitOf = (p: FakePty) => p.onExit.mock.calls[0][0] as (e: { exitCode: number }) => void

  it('ends the first terminal once, and its late output and exit reach no screen', async () => {
    await started()
    const first = h.ptys[0]
    expect(await spawnCliSetup({ sender: {} }, 100, 20)).toBe(SETUP_SESSION)
    expect(h.ptys).toHaveLength(2)
    const second = h.ptys[1]
    expect(first.kill).toHaveBeenCalledTimes(1)
    expect(second.kill).not.toHaveBeenCalled()
    expect(real.countCliSetupInUse()).toBe(1)
    first.data[0]('from the first')
    exitOf(first)({ exitCode: 1 })
    expect(sent).toEqual([])
    expect(real.countCliSetupInUse()).toBe(1)
    second.data[0]('from the second')
    exitOf(second)({ exitCode: 0 })
    expect(sent).toEqual([
      [`pty:data:${SETUP_SESSION}`, 'from the second'],
      [`pty:exit:${SETUP_SESSION}`, 0],
    ])
    expect(real.countCliSetupInUse()).toBe(0)
  })

  it('on macOS and Linux types claude into the second terminal only, when both were asked for at once', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    vi.useFakeTimers()
    const both = [spawnCliSetup({ sender: {} }, 100, 20), spawnCliSetup({ sender: {} }, 100, 20)]
    expect(await Promise.all(both)).toEqual([SETUP_SESSION, SETUP_SESSION])
    expect(h.ptys).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(500)
    expect(h.ptys[0].kill).toHaveBeenCalledTimes(1)
    expect(h.ptys[0].write).not.toHaveBeenCalled()
    expect(h.ptys[1].write.mock.calls).toEqual([['claude\r']])
  })
})
