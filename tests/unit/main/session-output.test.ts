/**
 * The one output pipeline (src/main/session-output.ts; planning #307 phase 3,
 * beta.33 lane S1): each check, each feed, the run screen's feed, the
 * options kept for deliberate differences, and the replay fixtures sent
 * through it unchanged (the same bytes, in the same order, drawing the same
 * screen).
 *
 * The integrity monitor is the app's own singleton, set here to a recorder
 * through its setter, as main's boot sets the real one; the Watchdog's feed is
 * registered here as the PTY manager registers the real one as it loads.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Terminal } from '@xterm/headless'
import { emitSessionOutput, MAIN_LINE, setSessionOutputWatchdog, type SessionOutputRoute, type SessionOutputWindow } from '../../../src/main/session-output'
import { setPtyIntegrityMonitor } from '../../../src/main/services/pty-integrity-monitor'
import { ptyDataChannel } from '../../../src/shared/ipc-channels'

/** Every call the pipeline makes, in order: count, Watchdog, screen, send. */
type Call = ['count', string, number] | ['watchdog', string, string] | ['screen', string, string] | ['send', string, unknown]
let calls: Call[] = []
let watchdogThrows = false

function windowOf(destroyed = false): SessionOutputWindow & { sent: Array<[string, unknown]> } {
  const sent: Array<[string, unknown]> = []
  return {
    sent,
    isDestroyed: () => destroyed,
    webContents: { send: (channel: string, data: unknown) => { sent.push([channel, data]); calls.push(['send', channel, data]) } },
  }
}

const screen = (throws = false) => ({
  feed: (sessionId: string, data: string) => {
    calls.push(['screen', sessionId, data])
    if (throws) throw new Error('the package failed')
  },
})

beforeEach(() => {
  calls = []
  watchdogThrows = false
  setPtyIntegrityMonitor({ recordPtyData: (id: string, n: number) => { calls.push(['count', id, n]) } } as never)
  setSessionOutputWatchdog((id, data) => {
    calls.push(['watchdog', id, data])
    if (watchdogThrows) throw new Error('the Watchdog failed')
  })
})
afterEach(() => {
  setPtyIntegrityMonitor(null)
  setSessionOutputWatchdog(null)
})

const kinds = (): string[] => calls.map((c) => c[0])

describe('emitSessionOutput: the steps every tab kind shares, in order', () => {
  it('counts, feeds the Watchdog, feeds the run screen, then sends on the session\'s own channel, once each', () => {
    const win = windowOf()
    const out = emitSessionOutput(win, 's1', 'hello', { screen: screen() })
    expect(out).toBe('hello')
    expect(calls).toEqual([
      ['count', 's1', 5],
      ['watchdog', 's1', 'hello'],
      ['screen', 's1', 'hello'],
      ['send', ptyDataChannel('s1'), 'hello'],
    ])
    expect(ptyDataChannel('s1')).toBe('pty:data:s1')
  })

  it('no route at all (a note that stands as the tab\'s process): counted, fed to the Watchdog and sent; no screen', () => {
    const win = windowOf()
    expect(emitSessionOutput(win, 'note', '[why]')).toBe('[why]')
    expect(kinds()).toEqual(['count', 'watchdog', 'send'])
  })

  it('no monitor and no Watchdog feed (main before its boot set them): still sent', () => {
    setPtyIntegrityMonitor(null)
    setSessionOutputWatchdog(null)
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', 'x')).toBe('x')
    expect(win.sent).toEqual([['pty:data:s1', 'x']])
  })
})

describe('the Watchdog\'s feed is the one registered (the PTY manager registers it as it loads)', () => {
  it('a feed registered later replaces the one before, and the setter gives the one it replaced back', () => {
    const fedB: string[] = []
    const feedB = (_id: string, data: string) => { fedB.push(data) }
    const before = setSessionOutputWatchdog(feedB)
    expect(typeof before).toBe('function')
    emitSessionOutput(windowOf(), 's1', 'x')
    expect(fedB).toEqual(['x'])
    expect(kinds()).toEqual(['count', 'send'])
    expect(setSessionOutputWatchdog(before)).toBe(feedB)
  })
})

describe('the window-alive check', () => {
  it('a destroyed window: nothing is counted, fed or sent', () => {
    const win = windowOf(true)
    expect(emitSessionOutput(win, 's1', 'late', { screen: screen() })).toBeNull()
    expect(calls).toEqual([])
  })

  it('no window at all (the setup terminal\'s sender had none): nothing', () => {
    expect(emitSessionOutput(null, 's1', 'x')).toBeNull()
    expect(emitSessionOutput(undefined, 's1', 'x')).toBeNull()
    expect(calls).toEqual([])
  })
})

describe('the still-this-session\'s-process check (route.current)', () => {
  it('a replaced process\'s late output: nothing is prepared, counted, fed or sent', () => {
    let prepared = 0
    const win = windowOf()
    const route: SessionOutputRoute = { current: () => false, prepare: (raw) => { prepared += 1; return raw }, screen: screen() }
    expect(emitSessionOutput(win, 's1', 'old', route)).toBeNull()
    expect(prepared).toBe(0)
    expect(calls).toEqual([])
  })

  it('the current process: all of it', () => {
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', 'new', { current: () => true, screen: screen() })).toBe('new')
    expect(kinds()).toEqual(['count', 'watchdog', 'screen', 'send'])
  })

  it('is asked at each chunk, not once (a Restart between two chunks)', () => {
    let live = true
    const win = windowOf()
    const route: SessionOutputRoute = { current: () => live }
    emitSessionOutput(win, 's1', 'a', route)
    live = false
    emitSessionOutput(win, 's1', 'b', route)
    expect(win.sent).toEqual([['pty:data:s1', 'a']])
  })
})

describe('the route\'s own preparation (route.prepare)', () => {
  it('what it gives back is what is counted, fed and sent, and what the call returns', () => {
    const win = windowOf()
    const out = emitSessionOutput(win, 's1', 'a<sentinel>b', { prepare: (raw) => raw.replace('<sentinel>', ''), screen: screen() })
    expect(out).toBe('ab')
    expect(calls).toEqual([['count', 's1', 2], ['watchdog', 's1', 'ab'], ['screen', 's1', 'ab'], ['send', 'pty:data:s1', 'ab']])
  })

  it('an emptied chunk with dropEmpty (an answered query and nothing else): dropped whole', () => {
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', '<query>', { prepare: () => '', dropEmpty: true, screen: screen() })).toBeNull()
    expect(calls).toEqual([])
  })

  it('an emptied chunk without it (the usual SSH path\'s sentinel strip): still counted (0 bytes) and sent, empty, as before', () => {
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', '<only sentinels>', { prepare: () => '' })).toBe('')
    expect(calls).toEqual([['count', 's1', 0], ['watchdog', 's1', ''], ['send', 'pty:data:s1', '']])
  })

  it('dropEmpty never drops a chunk with something in it', () => {
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', 'x', { dropEmpty: true })).toBe('x')
    expect(win.sent).toEqual([['pty:data:s1', 'x']])
  })
})

describe('a feed\'s throw is the feed\'s own: the chunk still reaches the window', () => {
  it('the Watchdog throws: the screen is still fed and the chunk sent', () => {
    watchdogThrows = true
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', 'x', { screen: screen() })).toBe('x')
    expect(kinds()).toEqual(['count', 'watchdog', 'screen', 'send'])
  })

  it('the run screen throws: the chunk is still sent', () => {
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', 'x', { screen: screen(true) })).toBe('x')
    expect(win.sent).toEqual([['pty:data:s1', 'x']])
  })
})

describe('observed: false (MAIN_LINE, and the setup terminal)', () => {
  it('main\'s own line: sent, never counted, never fed to the Watchdog or a screen', () => {
    const win = windowOf()
    expect(emitSessionOutput(win, 's1', '\r\n[ended]\r\n', MAIN_LINE)).toBe('\r\n[ended]\r\n')
    expect(calls).toEqual([['send', 'pty:data:s1', '\r\n[ended]\r\n']])
  })

  it('a route marked so with a screen still feeds none of it', () => {
    const win = windowOf()
    emitSessionOutput(win, '__cli_setup__', 'x', { observed: false, screen: screen() })
    expect(kinds()).toEqual(['send'])
  })

  it('still has the window check', () => {
    expect(emitSessionOutput(windowOf(true), 's1', 'x', MAIN_LINE)).toBeNull()
    expect(calls).toEqual([])
  })

  it('MAIN_LINE is frozen (one shared route nobody can change for the others)', () => {
    expect(Object.isFrozen(MAIN_LINE)).toBe(true)
  })
})

// ── The replay fixtures through the pipeline ─────────────────────────────────

const FIXTURES = resolve(__dirname, '..', '..', 'fixtures')

interface Replay { name: string; cols: number; rows: number; chunks: string[] }

/** The recorded ConPTY replays (tests/fixtures/replay): each one's writes, in order. */
function conptyReplays(): Replay[] {
  const dir = join(FIXTURES, 'replay')
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const j = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { cols: number; rows: number; before?: string; repaints?: string[]; typed?: string; text?: string }
    const chunks = [j.before, ...(j.repaints ?? []), j.typed, j.text].filter((c): c is string => typeof c === 'string' && c.length > 0)
    return { name: `replay/${f}`, cols: j.cols, rows: j.rows, chunks }
  })
}

/** The beta.32 capture run's recordings (tests/fixtures/b32-capture): each
 *  one's chunks, decoded as node-pty decodes a stream (a character split
 *  across two reads is whole in the second). */
function captureReplays(): Replay[] {
  const root = join(FIXTURES, 'b32-capture')
  const out: Replay[] = []
  for (const folder of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    for (const f of readdirSync(join(root, folder)).filter((x) => x.endsWith('.json')).sort()) {
      const j = JSON.parse(readFileSync(join(root, folder, f), 'utf8')) as { format?: string; cols?: number; rows?: number; chunks?: Array<{ hex: string }> }
      if (j.format !== 'b32-capture/1' || !Array.isArray(j.chunks) || typeof j.cols !== 'number' || typeof j.rows !== 'number') continue
      const decoder = new TextDecoder('utf-8')
      const chunks = j.chunks.map((c) => decoder.decode(Buffer.from(c.hex, 'hex'), { stream: true }))
      out.push({ name: `b32-capture/${folder}/${f}`, cols: j.cols, rows: j.rows, chunks })
    }
  }
  return out
}

async function screenOf(r: Replay, chunks: readonly unknown[]): Promise<string[]> {
  const term = new Terminal({ cols: r.cols, rows: r.rows, scrollback: 1000, allowProposedApi: true, logLevel: 'off' })
  try {
    for (const c of chunks) await new Promise<void>((res) => term.write(String(c), res))
    const buf = term.buffer.active
    const lines: string[] = []
    for (let i = 0; i < buf.length; i++) lines.push(buf.getLine(i)?.translateToString(true) ?? '')
    return [...lines, `cursor ${buf.cursorX},${buf.cursorY}`]
  } finally {
    term.dispose()
  }
}

describe('the replay fixtures, sent through the pipeline, draw the same screen', () => {
  const replays = [...conptyReplays(), ...captureReplays()]

  it('finds every fixture it is meant to read (the ConPTY replays and the capture run\'s recordings)', () => {
    expect(replays.filter((r) => r.name.startsWith('replay/')).length).toBe(3)
    expect(replays.filter((r) => r.name.startsWith('b32-capture/')).length).toBeGreaterThanOrEqual(30)
    expect(replays.every((r) => r.chunks.length > 0)).toBe(true)
  })

  it('each chunk reaches the window once, unchanged and in order, counted once and fed once; the screen is the direct write\'s', async () => {
    for (const r of replays) {
      calls = []
      const win = windowOf()
      let live = true
      const route: SessionOutputRoute = { current: () => live, screen: screen() }
      for (const c of r.chunks) emitSessionOutput(win, 'replay', c, route)
      live = false
      expect(win.sent.map(([ch]) => ch).every((ch) => ch === 'pty:data:replay'), r.name).toBe(true)
      expect(win.sent.map(([, d]) => d), r.name).toEqual(r.chunks)
      expect(calls.filter((c) => c[0] === 'count').map((c) => c[2]), r.name).toEqual(r.chunks.map((c) => c.length))
      expect(calls.filter((c) => c[0] === 'watchdog').map((c) => c[2]), r.name).toEqual(r.chunks)
      expect(calls.filter((c) => c[0] === 'screen').map((c) => c[2]), r.name).toEqual(r.chunks)
      expect(await screenOf(r, win.sent.map(([, d]) => d)), r.name).toEqual(await screenOf(r, r.chunks))
    }
  }, 120_000)
})
