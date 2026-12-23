/**
 * The earlier lines of a terminal, asked for by the window (#848): `pty:earlier` sends main's copy
 * (src/main/session-copy.ts) to the app's window on that terminal's own channel, in parts of at most 64 KiB, all in
 * one turn, then the end. Anyone else, and an id that is no terminal of the app's, gets nothing. And the calls that
 * feed the copy: a spawn begins it, a size notes it (a nudge says it is one), a replay at its holder's size is drawn
 * there, and a gap a take-over reported is said.
 *
 * The real registerPtyHandlers on a fake ipcMain, with pty-manager, the logs, the configs and the start-up ssh lookup
 * mocked; helper-pty's notices are caught, the rest of it real; the session directory, the release table and the
 * pipeline are the real ones.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const H = vi.hoisted(() => ({
  handle: new Map<string, (...a: unknown[]) => unknown>(),
  on: new Map<string, (...a: unknown[]) => unknown>(),
  holder: undefined as undefined | ((sessionId: string, notice: unknown) => boolean),
  gap: undefined as undefined | ((sessionId: string) => void),
  logs: [] as string[],
}))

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
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { H.logs.push(a.map(String).join(' ')) },
  logWarn: (...a: unknown[]) => { H.logs.push(a.map(String).join(' ')) },
  logError: (...a: unknown[]) => { H.logs.push(a.map(String).join(' ')) },
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/session-helper/helper-pty', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/helper-pty')>()),
  setReplayAtHolderSizeNotice: (notice: (sessionId: string, notice: unknown) => boolean) => { H.holder = notice },
  setReplayGapNotice: (notice: (sessionId: string) => void) => { H.gap = notice },
}))

const sent: Array<[string, unknown]> = []
let destroyed = false
const mainFrame = {}
const webContents = { mainFrame, send: (c: string, d: unknown) => { sent.push([c, d]) } }
const win = { isDestroyed: () => destroyed, webContents }

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { killPty } = await import('../../../src/main/pty-manager')
const { emitSessionOutput } = await import('../../../src/main/session-output')
const { copyOf, releaseCopy, COPY_BLOCK_BYTES } = await import('../../../src/main/session-copy')
registerPtyHandlers(() => win as never)

const fromApp = { sender: webContents, senderFrame: mainFrame }
const ask = (id: unknown, e: unknown = fromApp, ...rest: unknown[]): void => { H.on.get('pty:earlier')!(e, id, ...rest) }
const spawn = async (id: string, options?: unknown): Promise<void> => { await H.handle.get('pty:spawn')!(fromApp, id, options) }
const resize = (id: string, ...rest: unknown[]): void => { H.on.get('pty:resize')!(fromApp, id, ...rest) }
const messages = (id: string): Array<Record<string, unknown>> => sent.filter(([c]) => c === `pty:earlier:${id}`).map(([, d]) => d as Record<string, unknown>)

let n = 0
const tab = (): string => `earlier-tab-${++n}`

beforeEach(() => { sent.length = 0; destroyed = false; H.logs.length = 0 })

describe('the window asks for a tab\'s earlier lines', () => {
  it('the copy in parts on the tab\'s own channel, then the word, all before the call returns, and before any later output', async () => {
    const id = tab()
    await spawn(id, { cols: 103, rows: 27 })
    emitSessionOutput(win, id, 'a line of output\r\n')
    emitSessionOutput(win, id, 'x'.repeat(3 * COPY_BLOCK_BYTES))
    sent.length = 0
    ask(id)
    const all = messages(id)
    expect(all.length).toBeGreaterThan(3)
    expect(all.at(-1)).toEqual({ kind: 'end', word: 'whole', alternate: false })
    for (const m of all.slice(0, -1)) {
      expect(m.kind).toBe('part')
      expect(Buffer.byteLength(m.text as string)).toBeLessThanOrEqual(COPY_BLOCK_BYTES)
      expect(m).toMatchObject({ cols: 103, rows: 27, asIs: false })
    }
    expect(all.slice(0, -1).map((m) => m.text).join('')).toBe(`a line of output\r\n${'x'.repeat(3 * COPY_BLOCK_BYTES)}`)
    // Output after the question goes on the data channel, after the copy and not in it.
    emitSessionOutput(win, id, 'later')
    expect(sent.at(-1)).toEqual([`pty:data:${id}`, 'later'])
    releaseCopy(id)
  })

  it('the first question is answered with the newest 2 MiB alone, in whole blocks; all, with true and nothing else, with the whole copy', async () => {
    const id = tab()
    await spawn(id, { cols: 103, rows: 27 })
    for (let i = 0; i < 100; i++) emitSessionOutput(win, id, `${String(i).padStart(3, '0')} ${'z'.repeat(COPY_BLOCK_BYTES - 10)}\r\n`)
    const length = (...rest: unknown[]): number => {
      sent.length = 0
      ask(id, fromApp, ...rest)
      return messages(id).slice(0, -1).reduce((n, m) => n + (m.text as string).length, 0)
    }
    const all = length(true)
    expect(all).toBe(100 * (COPY_BLOCK_BYTES - 4))
    for (const not of [[], [false], ['true'], [1], [{}]]) {
      const got = length(...not)
      expect(got, JSON.stringify(not)).toBeLessThanOrEqual(2 * 1024 * 1024)
      expect(got, JSON.stringify(not)).toBeGreaterThan(2 * 1024 * 1024 - 2 * COPY_BLOCK_BYTES)
      expect(messages(id).at(-1)).toEqual({ kind: 'end', word: 'whole', alternate: false })
    }
    releaseCopy(id)
  })

  it('a tab with a spawn and no output: the end alone', async () => {
    const id = tab()
    await spawn(id)
    ask(id)
    expect(messages(id)).toEqual([{ kind: 'end', word: 'whole', alternate: false }])
    releaseCopy(id)
  })

  it('nothing for anyone but the app\'s own window and main frame, or a window that is gone', async () => {
    const id = tab()
    await spawn(id)
    emitSessionOutput(win, id, 'SECRET-text')
    sent.length = 0
    ask(id, { sender: {}, senderFrame: mainFrame })
    ask(id, { sender: webContents, senderFrame: {} })
    ask(id, { sender: webContents, senderFrame: null })
    destroyed = true
    ask(id)
    expect(sent).toEqual([])
    releaseCopy(id)
  })

  it('nothing for an id that is no terminal of the app\'s, or not an id at all', () => {
    ask('never-spawned')
    for (const bad of ['a;b', 'a b', '', 'x'.repeat(201), 7, null, undefined, { id: 'earlier-tab-1' }]) ask(bad)
    expect(sent).toEqual([])
  })

  it('a closed tab gives nothing, and its copy is gone', async () => {
    const id = tab()
    await spawn(id)
    emitSessionOutput(win, id, 'SECRET-text')
    releaseCopy(id)
    sent.length = 0
    ask(id)
    expect(sent).toEqual([])
    expect(copyOf(id)).toBeNull()
  })

  it('the sandbox setup\'s Stop ends the run as a close does, and keeps the copy while its tab stays; any other kill but a Restart\'s lets go of it', async () => {
    const kill = (id: string, ...rest: unknown[]): void => { H.on.get('pty:kill')!(fromApp, id, ...rest) }
    for (const reason of ['stop', 'restart']) {
      const id = tab()
      await spawn(id)
      emitSessionOutput(win, id, 'kept text')
      vi.mocked(killPty).mockClear()
      kill(id, reason)
      expect(vi.mocked(killPty).mock.calls, reason).toEqual([[id, { reason: reason === 'restart' ? 'restart' : 'close' }]])
      sent.length = 0
      ask(id)
      expect(messages(id).map((m) => m.text).filter(Boolean), reason).toEqual(['kept text'])
      // The tab's close that follows lets go of it, though the run ended before.
      kill(id)
      expect(copyOf(id), `${reason}, then closed`).toBeNull()
    }
    for (const rest of [[], ['STOP'], [true], ['close']]) {
      const id = tab()
      await spawn(id)
      emitSessionOutput(win, id, 'gone text')
      kill(id, ...rest)
      expect(copyOf(id), JSON.stringify(rest)).toBeNull()
    }
  })

  it('logs nothing of the output it sends', async () => {
    const id = tab()
    await spawn(id)
    emitSessionOutput(win, id, 'SECRET-output-of-the-user')
    ask(id)
    expect(H.logs.join('\n')).not.toContain('SECRET-output')
    releaseCopy(id)
  })
})

describe('what feeds the copy', () => {
  it('a spawn begins it empty at the tab\'s size, pty-manager\'s own when it gives none, and a refused id begins none', async () => {
    const id = tab()
    await spawn(id, { cols: 93, rows: 30 })
    emitSessionOutput(win, id, 'one')
    expect(copyOf(id)!.parts[0]).toMatchObject({ cols: 93, rows: 30 })
    await spawn(id)
    expect(copyOf(id)!.parts).toEqual([])
    emitSessionOutput(win, id, 'two')
    expect(copyOf(id)!.parts[0]).toMatchObject({ cols: 120, rows: 30 })
    await expect(spawn('bad id')).rejects.toThrow()
    expect(copyOf('bad id')).toBeNull()
    releaseCopy(id)
  })

  it('a size the window sends is the next block\'s; a nudge marks the place and keeps the size; a size that is none is ignored', async () => {
    const id = tab()
    await spawn(id, { cols: 80, rows: 24 })
    resize(id, 132, 50)
    emitSessionOutput(win, id, 'a')
    resize(id, 132, 49, true)
    emitSessionOutput(win, id, 'b')
    resize(id, 'x', 50)
    resize(id, 132, 0)
    emitSessionOutput(win, id, 'c')
    expect(copyOf(id)!.parts.map((p) => [p.text, p.cols, p.rows, p.sized])).toEqual([['a', 132, 50, true], ['bc', 132, 50, true]])
    releaseCopy(id)
  })

  it('the word that an old screen is over is no size: the chunk a size was told for is still drawn at it', async () => {
    const { REPLAY_OVER } = await import('../../../src/shared/replay-at-holder-size')
    const id = tab()
    await spawn(id, { cols: 93, rows: 27 })
    expect(H.holder!(id, { cols: 103, rows: 27, length: 4 })).toBe(true)
    expect(H.holder!(id, REPLAY_OVER)).toBe(true)
    emitSessionOutput(win, id, 'held')
    expect(copyOf(id)!.parts[0]).toMatchObject({ cols: 103, rows: 27, asIs: true })
    releaseCopy(id)
  })

  it('a replay at its holder\'s size is drawn there, and a take-over\'s gap is said', async () => {
    const id = tab()
    await spawn(id, { cols: 93, rows: 27 })
    H.gap!(id)
    expect(H.holder!(id, { cols: 103, rows: 27, length: 4 })).toBe(true)
    emitSessionOutput(win, id, 'gap!')
    expect(copyOf(id)!.word).toBe('gap')
    expect(copyOf(id)!.parts[0]).toMatchObject({ cols: 103, rows: 27, asIs: true })
    releaseCopy(id)
  })
})
