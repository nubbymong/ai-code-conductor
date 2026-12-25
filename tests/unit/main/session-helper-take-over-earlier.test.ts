/**
 * #848 with #877: a tab taken over after an app restart at another width than its holder, then scrolled up past the
 * lines the window keeps. The whole path, with the real pieces: helper-pty's take-over against the fake holder, the
 * PTY handlers' wiring of its notice, session-output's feed of main's copy, `pty:earlier`, and the reader
 * (terminal/terminalReader.ts). Both terminals are @xterm/headless. The tab's is written at the holder's size and then
 * fitted, as TerminalView does (tests/unit/renderer/terminalview-replay-at-holder-size.test.tsx).
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import { Terminal } from '@xterm/headless'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

const H = vi.hoisted(() => ({
  handle: new Map<string, (...a: unknown[]) => unknown>(),
  on: new Map<string, (...a: unknown[]) => unknown>(),
}))

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('node-pty is not used in this file') } }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((c: string, f: (...a: unknown[]) => unknown) => { H.handle.set(c, f) }),
    on: vi.fn((c: string, f: (...a: unknown[]) => unknown) => { H.on.set(c, f) }),
  },
  BrowserWindow: class {},
  app: { getPath: () => '' },
}))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(async () => ({})), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(),
  endSshRemote: vi.fn(), probeTmuxLive: vi.fn(), isSessionLiveOrStarting: () => false, spawnSession: vi.fn(async () => ({})),
}))
vi.mock('../../../src/main/ssh-program', () => ({ startSshProgramLookup: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))

import { HolderConnection, HolderError } from '../../../src/main/session-helper/connection'
import { HelperPty, type HelperPtyDriver } from '../../../src/main/session-helper/helper-pty'
import { heldSessionId } from '../../../src/main/session-helper/protocol'
import { registerPtyHandlers } from '../../../src/main/ipc/pty-handlers'
import { emitSessionOutput } from '../../../src/main/session-output'
import { releaseCopy } from '../../../src/main/session-copy'
import { createEarlierReader, type EarlierHost, type ReaderTerminal } from '../../../src/renderer/components/terminal/terminalReader'
import { ptyDataChannel, ptyEarlierChannel, ptyReplayAtHolderSizeChannel } from '../../../src/shared/ipc-channels'
import { TERMINAL_SCROLLBACK_LINES } from '../../../src/shared/terminal-scrollback'
import type { ReplayAtHolderSize } from '../../../src/shared/replay-at-holder-size'
import { FakeHolder } from './session-helper-fake-holder'

const APP = 'abcdef0123456789abcdef77'
const HOLDER = { cols: 103, rows: 27 }
const TAB = { cols: 93, rows: 27 }
const LINES = 3000

const store = mkdtempSync(join(tmpdir(), 'aicc-take-over-earlier-'))
afterAll(() => { rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }) })

/** Line `n`; every tenth is wider than the tab and narrower than its holder. */
const line = (n: number): string => (n % 10 === 0 ? `line ${n} ${'y'.repeat(88)}` : `line ${n}`)
const all = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => line(from + i))

const parsed = (t: Terminal): Promise<void> => new Promise((done) => t.write('', done))
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
async function until(what: () => boolean, name: string): Promise<void> {
  const end = performance.now() + 20_000
  while (!what()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${name}`)
    await tick()
  }
}

/** A terminal's lines, each wrapped row joined to the row before, the empty ones left out. */
function textOf(t: Terminal): string[] {
  const b = t.buffer.normal
  const out: string[] = []
  for (let i = 0; i < b.length; i++) {
    const row = b.getLine(i)!
    if (row.isWrapped && out.length > 0) out[out.length - 1] += row.translateToString(true)
    else out.push(row.translateToString(true))
  }
  return out.filter((s) => s !== '')
}

describe('a tab taken over at another width, then scrolled up past the lines it keeps (#848 with #877)', () => {
  it('its replay is drawn at once at the holder\'s size and fitted, and the earlier lines are the same text: none twice, none missing', async () => {
    const make = (scrollback: number): Terminal => new Terminal({ cols: TAB.cols, rows: TAB.rows, scrollback, allowProposedApi: true, logLevel: 'off' })
    const live = make(TERMINAL_SCROLLBACK_LINES)
    let replayAt: ReplayAtHolderSize | null = null
    let reader: ReturnType<typeof createEarlierReader> | null = null
    const writes: Array<{ cols: number; length: number }> = []

    // The window: what main sends this tab, written as TerminalView writes it.
    const webContents = {
      mainFrame: {},
      send: (channel: string, message: unknown) => {
        if (channel === ptyReplayAtHolderSizeChannel(APP)) replayAt = 'over' in (message as object) ? replayAt : message as ReplayAtHolderSize
        else if (channel === ptyEarlierChannel(APP)) reader!.message(message)
        else if (channel === ptyDataChannel(APP)) {
          const data = message as string
          const at = replayAt && replayAt.length === data.length ? replayAt : null
          replayAt = null
          if (at) {
            live.write('', () => { live.resize(at.cols, at.rows) })
            live.write(data, () => { live.resize(TAB.cols, TAB.rows) })
          } else live.write(data)
          writes.push({ cols: at ? at.cols : TAB.cols, length: data.length })
          reader?.output(data, at)
        }
      },
    }
    const win = { isDestroyed: () => false, webContents }
    registerPtyHandlers(() => win as never)
    const fromApp = { sender: webContents, senderFrame: webContents.mainFrame }

    const host: EarlierHost = {
      live: live as unknown as ReaderTerminal,
      liveParsed: () => parsed(live),
      make: (scrollback) => make(scrollback) as unknown as ReaderTerminal,
      open: () => ({ show: () => {}, remove: () => {} }),
      frame: tick,
      onScreen: () => true,
      request: (whole) => { setTimeout(() => { H.on.get('pty:earlier')!(fromApp, APP, whole) }, 0) },
      filter: (d) => d,
      aligns: false,
      row: () => true,
      now: () => Date.now(),
      yield: tick,
      released: () => Promise.resolve(),
      appearMs: 0,
      loading: () => {},
      failed: () => {},
      changed: () => {},
    }
    reader = createEarlierReader(host)

    await H.handle.get('pty:spawn')!(fromApp, APP, { cols: TAB.cols, rows: TAB.rows })

    const holder = new FakeHolder(heldSessionId(APP), APP, store)
    holder.launch = { t: 'term.launch' }
    holder.child = 'running'
    holder.ring = Buffer.from(all(1, LINES).map((s) => `${s}\r\n`).join(''), 'utf8')
    holder.caps = [...holder.caps, 'screen']
    holder.size = { ...HOLDER }
    const conns: HolderConnection[] = []
    const driver: HelperPtyDriver = {
      hold: async () => { holder.writeRecord(); return holder.record() },
      connect: async (record) => {
        const c = await HolderConnection.open({
          record,
          os: 'windows',
          openStream: async () => {
            if (holder.gone || holder.ended) throw new HolderError('io', 'no holder at that endpoint')
            return holder.connect()
          },
          replyTimeoutMs: 2000,
          pingEveryMs: 0,
          screen: true,
        })
        conns.push(c)
        return c
      },
      direct: () => ({ pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} }) as unknown as IPty,
      ending: () => {},
      attachedChanged: () => {},
      log: () => {},
      now: () => Date.now(),
    }
    const pty = new HelperPty({
      sid: holder.sid,
      label: APP,
      spec: { argv: ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'], cwd: 'C:\\Users\\someone', env: { Path: 'C:\\Windows' }, cols: TAB.cols, rows: TAB.rows },
      adopt: holder.record(),
      driver,
    })
    pty.onData((d) => { emitSessionOutput(win, APP, d) })

    try {
      await until(() => writes.length > 0, 'the replay')
      expect(writes[0]).toEqual({ cols: HOLDER.cols, length: holder.ring.length })
      // The fit: the tab's size goes to main, for the copy, and to the terminal.
      H.on.get('pty:resize')!(fromApp, APP, TAB.cols, TAB.rows)
      pty.resize(TAB.cols, TAB.rows)
      holder.output(all(LINES + 1, LINES + 20).map((s) => `${s}\r\n`).join(''))
      await until(() => writes.length > 1, 'the output after the replay')
      await parsed(live)

      const expected = all(1, LINES + 20)
      const onScreen = textOf(live)
      expect(onScreen.length).toBeLessThan(expected.length)
      expect(onScreen).toEqual(expected.slice(-onScreen.length))

      live.scrollToLine(0)
      reader.scrolled()
      await until(() => reader!.shown() !== null, 'the earlier lines')
      const shown = reader.shown() as unknown as Terminal
      await parsed(shown)
      expect(textOf(shown)).toEqual(expected)
    } finally {
      reader.dispose()
      releaseCopy(APP)
      holder.vanish()
      for (const c of conns) c.close()
      live.dispose()
    }
  }, 40_000)
})
