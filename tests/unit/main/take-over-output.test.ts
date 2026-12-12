/**
 * beta.33 lane S1: a Claude Code session an update kept running, taken over
 * by its restored tab (providers/claude/lifecycle.ts claudeTakeOver), is one
 * of the tab kinds whose output goes through the one output pipeline
 * (src/main/session-output.ts). Each chunk reaches the window once, is
 * counted once, fed to the Watchdog once and fed to its provider's run screen
 * once, as a local Claude Code tab's is (the take-over's run screen had not
 * been fed before); a replaced process's late output reaches none of them.
 *
 * The take-over's other bindings (its account capture, its review and canvas
 * registrations, its status line's address file) are left out: every module
 * they reach is a stub whose every export does nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { tmpdir } from 'os'

const h = vi.hoisted(() => ({
  /** A module whose every export is a function that does nothing. */
  stub: () => new Proxy({}, {
    has: (_t, key) => key !== 'then',
    get: (_t, key) => (key === 'then' ? undefined : () => undefined),
  }),
}))
vi.mock('../../../src/main/debug-logger', () => h.stub())
vi.mock('../../../src/main/canvas/canvas-worktree', () => h.stub())
vi.mock('../../../src/main/canvas/canvas-store', () => h.stub())
vi.mock('../../../src/main/hooks/per-session-settings', () => h.stub())
vi.mock('../../../src/main/claude-account-identity', () => h.stub())
vi.mock('../../../src/main/conductor-mcp-server', () => h.stub())

const { CLAUDE_LIFECYCLE } = await import('../../../src/main/providers/claude/lifecycle')
const { recordOutputReaders, entriesOf } = await import('../../helpers/session-output-readers')

const SID = 'takeover0000000000000001'

function fakeProc() {
  const listeners: Array<(d: string) => void> = []
  return {
    onData: (cb: (d: string) => void) => { listeners.push(cb); return { dispose: () => {} } },
    emit: (d: string) => { for (const cb of listeners) cb(d) },
  }
}

let readers: ReturnType<typeof recordOutputReaders> | null = null
afterEach(() => { readers?.restore(); readers = null })

describe('a Claude Code session taken over by its tab: each chunk reaches the window once, counted once, fed once (one output pipeline)', () => {
  it('the window, the integrity count, the Watchdog and its run screen each get every chunk once, in order; a replaced process\'s none', () => {
    readers = recordOutputReaders()
    const sent: Array<[string, unknown]> = []
    const win = { isDestroyed: () => false, webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } } }
    const screen: Array<[string, string]> = []
    const provider = { runScreen: { open: () => {}, feed: (sid: string, d: string) => { screen.push([sid, d]) }, resize: () => {}, close: () => {} } }
    const proc = fakeProc()
    const ptySessions = new Map<string, { ptyProcess: unknown }>([[SID, { ptyProcess: proc }]])
    const kept = { conversation: null, account: null, hookFolder: null, folder: null, at: 0 }
    CLAUDE_LIFECYCLE.takeOver(
      { win, sessionId: SID, launch: { id: 'claude', provider }, resolvedCwd: tmpdir(), cols: 80, rows: 24 } as never,
      proc as never,
      kept,
      tmpdir(),
      // S2.7: the take-over's bind makes its run part through the core's spawn door; this core keeps none. Whether the
      // process is the tab's current one is the core's current-process door (S2.7, second part), read from the same map.
      { ptySessions, spawnPartOf: () => undefined, isCurrentProcess: (sid: string, p: unknown) => ptySessions.get(sid)?.ptyProcess === p } as never,
    )
    proc.emit('the replay')
    proc.emit('more')
    expect(sent).toEqual([[`pty:data:${SID}`, 'the replay'], [`pty:data:${SID}`, 'more']])
    expect(entriesOf(readers.counted, SID)).toEqual([10, 4])
    expect(entriesOf(readers.fed, SID)).toEqual(['the replay', 'more'])
    expect(entriesOf(screen, SID)).toEqual(['the replay', 'more'])
    // A Restart replaced it: its late output reaches nothing.
    ptySessions.set(SID, { ptyProcess: fakeProc() })
    proc.emit('late')
    expect(sent).toHaveLength(2)
    expect(entriesOf(readers.counted, SID)).toHaveLength(2)
    expect(entriesOf(readers.fed, SID)).toHaveLength(2)
    expect(entriesOf(screen, SID)).toHaveLength(2)
  })
})
