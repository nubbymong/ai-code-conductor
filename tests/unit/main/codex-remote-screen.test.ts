// 2.1.3-beta.25 plan phase 3 (aicc_planning#481): a Codex session through the
// session helper on another machine is typed into by Codex's composer rule
// reading the holder's screen there (src/main/providers/codex/session-screen.ts,
// `remote`), with the stricter check for a screen a remote machine drew:
//  1. it is read from its holder from its open: no pane, and no byte of its
//     output is ever parsed for it; a failed read is no reading;
//  2. the footer must name the tab's own model where it is known (its
//     config's, or the one its status line reported), not any model;
//  3. a command (a Plan mode launch's /plan) is confirmed as one of Codex's
//     commands (its popup under it), then Enter;
//  4. (fix round 1) a command for the FIRST ready prompt only gives up once
//     a read shows the prompt taken first: the user's typing in the
//     composer, or a turn on screen; the title's spinner alone is waited out.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { Terminal } from '@xterm/headless'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: vi.fn(() => ({})) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))

const screen = await import('../../../src/main/providers/codex/session-screen')
const { readXtermScreen, codexFooterModels } = await import('../../../src/shared/codex-screen')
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
  // CXF38: the stricter check's models, as remote-helper tabModels gives them.
  const footerModels = models === null ? null : codexFooterModels(models, { unlisted: false })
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
    remote: { read: async () => { reads++; return answerOf(term) }, models: () => footerModels },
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

/** A screen drawn once, read from the holder with `title`: `rows` over the
 *  footer naming gpt-5.5. Nothing typed into it is drawn. */
function drawnOnce(sessionId: string, rows: string[], title = '') {
  const sent: string[] = []
  const term = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  term.write(CLEAR + [...rows, '', footer('gpt-5.5')].join(String.fromCharCode(13, 10)))
  screen.openCodexScreen(sessionId, {
    cols: 100, rows: 30, current: () => true, clamp: (d) => d, write: (data) => { sent.push(data) },
    remote: { read: async () => ({ ...(await answerOf(term)), title }), models: () => codexFooterModels(['gpt-5.5'], { unlisted: false }) },
  })
  return { sent, dispose: () => term.dispose() }
}

describe('4. a command for the first ready prompt only (fix round 1)', () => {
  it("gives up, typing nothing, once the user's typing is in the composer", async () => {
    const typing = drawnOnce(SID, [`${P} what is in this folder`])
    let taken = 0
    expect(await screen.submitCodexText(SID, '/plan', { readyWaitMs: 5_000, command: true, firstReady: { interrupted: () => { taken++ } } })).toEqual({ delivered: false, reason: 'session-gone' })
    expect(taken).toBe(1)
    expect(typing.sent).toEqual([])
    typing.dispose()
    // The control: with no first-ready rule the same screen is waited on until the wait runs out.
    const waited = drawnOnce(SID, [`${P} what is in this folder`])
    expect(await screen.submitCodexText(SID, '/plan', { readyWaitMs: 700, command: true })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(waited.sent).toEqual([])
    waited.dispose()
  })

  it('gives up once a turn runs on screen', async () => {
    const turn = drawnOnce(SID, ['  Working (3s ' + DOT + ' esc to interrupt)', '', `${P} ${DIM('Ask Codex to do anything')}`])
    let taken = 0
    expect(await screen.submitCodexText(SID, '/plan', { readyWaitMs: 5_000, command: true, firstReady: { interrupted: () => { taken++ } } })).toEqual({ delivered: false, reason: 'session-gone' })
    expect(taken).toBe(1)
    expect(turn.sent).toEqual([])
    turn.dispose()
  })

  it("waits out the title's spinner alone (Codex spins it as it starts), then types at the ready prompt", async () => {
    const spinning = drawnOnce(SID, [`${P} ${DIM('Ask Codex to do anything')}`], String.fromCharCode(0x280b) + ' codex')
    let taken = 0
    expect(await screen.submitCodexText(SID, '/plan', { readyWaitMs: 700, command: true, firstReady: { interrupted: () => { taken++ } } })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(taken).toBe(0)
    spinning.dispose()
    // The ready, empty prompt: typed, the popup confirms it, then Enter.
    const codex = remoteCodex(SID, 'gpt-5.5', ['gpt-5.5'])
    expect(await screen.submitCodexText(SID, '/plan', { readyWaitMs: 5_000, command: true, firstReady: { interrupted: () => { taken++ } } })).toEqual({ delivered: true })
    expect(taken).toBe(0)
    expect(codex.submitted).toEqual(['/plan'])
    codex.dispose()
  })
})
