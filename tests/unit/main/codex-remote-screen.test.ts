// 2.1.3-beta.25 plan phase 3 (aicc_planning#481): a Codex session through the
// session helper on another machine is typed into by Codex's composer rule
// reading the holder's screen there (src/main/providers/codex/session-screen.ts,
// `remote`), with the stricter check for a screen a remote machine drew:
//  1. it is read from its holder from its open: no pane, and no byte of its
//     output is ever parsed for it; a failed read is no reading;
//  2. the footer must name the tab's own model where it is known (its
//     config's, or the one its status line reported), not any model;
//  3. a command (a Plan mode launch's /plan) is confirmed as one of Codex's
//     commands (its popup under it), then Enter.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { Terminal } from '@xterm/headless'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: vi.fn(() => ({})) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))

const screen = await import('../../../src/main/providers/codex/session-screen')
const { readXtermScreen } = await import('../../../src/shared/codex-screen')
type HeldScreenRows = import('../../../src/main/providers/types').HeldScreenRows

const SID = 'remote1111remote1111rem'
const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const CLEAR = '\x1b[2J\x1b[H'
const DIM = (s: string): string => `\x1b[2m${s}\x1b[22m`
const footer = (model: string): string => `  ${model} medium ${DOT} ~/work`
const NOTE = 'Review #3: 5 notes, canvas_review R3'

async function answerOf(term: Terminal): Promise<HeldScreenRows> {
  await new Promise<void>((r) => term.write('', r))
  return { cols: term.cols, rows: term.rows, cut: false, title: '', lines: readXtermScreen(term) }
}

/** A fake Codex on another machine: its holder's screen is a headless
 *  terminal it draws into, its footer naming `model`; it echoes typed text
 *  into its composer, shows a command's popup under a typed command, submits
 *  on Enter and clears on Ctrl+U. */
function remoteCodex(sessionId: string, model: string, models: readonly string[] | null) {
  const sent: string[] = []
  const submitted: string[] = []
  let composer = ''
  let reads = 0
  const term = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  const redraw = (): void => {
    const box = composer ? `${P} ${composer}` : `${P} ${DIM('Ask Codex to do anything')}`
    const under = composer.startsWith('/') ? ['  /plan        switch to Plan mode'] : ['', footer(model)]
    term.write(CLEAR + ['  Tip: New Build faster with Codex.', '', box, ...under].join('\r\n'))
  }
  screen.openCodexScreen(sessionId, {
    cols: 100, rows: 30, current: () => true, clamp: (d) => d,
    remote: { read: async () => { reads++; return answerOf(term) }, models: () => models },
    write: (data) => {
      sent.push(data)
      if (data === '\r') { if (composer) submitted.push(composer); composer = '' }
      else if (data === String.fromCharCode(0x15)) composer = ''
      else composer += data
      setTimeout(redraw, 20)
    },
  })
  redraw()
  return { sent, submitted, reads: () => reads, dispose: () => term.dispose() }
}

afterEach(() => { screen._resetCodexScreensForTest() })

describe('a Codex session on another machine', () => {
  it('1. is read from its holder from its open: no pane, and its output is never parsed for it', async () => {
    const codex = remoteCodex(SID, 'gpt-5.5', ['gpt-5.5'])
    expect(screen.hasCodexScreen(SID)).toBe(true)
    // Read before any byte came: the holder answers.
    expect(await screen.readCodexScreenOnce(SID)).not.toBeNull()
    expect(codex.reads()).toBe(1)
    // Output fed to it opens no pane.
    screen.feedCodexScreen(SID, `${CLEAR}a remote machine drew this`)
    expect(screen.readCodexSessionScreen(SID)).toBeNull()
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([NOTE])
    codex.dispose()
  })

  it('a holder read that fails is no reading: nothing is typed', async () => {
    screen.openCodexScreen(SID, {
      cols: 100, rows: 30, current: () => true, clamp: (d) => d, write: () => { throw new Error('nothing may be typed') },
      remote: { read: () => Promise.reject(new Error('no screen')), models: () => null },
    })
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 600 })).toEqual({ delivered: false, reason: 'busy-timeout' })
  })

  it('2. the footer must name the tab\'s own model where it is known', async () => {
    const other = remoteCodex(SID, 'gpt-4o-mini', ['gpt-5.5'])
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 900 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(other.sent).toEqual([])
    other.dispose()
    const own = remoteCodex(SID, 'gpt-5.5', ['gpt-5.5'])
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    own.dispose()
    // None known yet (a Default model before its first status): any model, as on this computer.
    const unknown = remoteCodex(SID, 'gpt-4o-mini', null)
    expect(await screen.submitCodexText(SID, NOTE, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    unknown.dispose()
  })

  it('3. a command is confirmed with its popup under it, then Enter', async () => {
    const codex = remoteCodex(SID, 'gpt-5.5', ['gpt-5.5'])
    expect(await screen.submitCodexText(SID, '/plan', { readyWaitMs: 5_000, command: true })).toEqual({ delivered: true })
    expect(codex.sent).toEqual(['/plan', '\r'])
    expect(codex.submitted).toEqual(['/plan'])
    codex.dispose()
  })
})
