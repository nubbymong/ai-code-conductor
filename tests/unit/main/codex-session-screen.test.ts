// [host] WP2 PR 4, P4.1 (row 51): the submit primitive's driver
// (src/main/providers/codex/session-screen.ts): main's own headless pane of a
// Codex session, fed the session's raw output, kept at the real pane's size,
// one submission at a time per run, and nothing typed into a run that ended.
// A real @xterm/headless pane; a fake Codex that echoes what it is sent.
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: vi.fn(() => ({})) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))

const screen = await import('../../../src/main/providers/codex/session-screen')
const { TAKE_BACK_KEY, TAKE_BACK_JOIN_KEY, TURN_ENTER, PASTE_START, PASTE_END } = await import('../../../src/main/providers/codex/composer-submit')
// The PTY manager hands the pane the Watchdog's CSI clamp (the package imports
// no watchdog module), so the tests do too.
const { clampAnsiChunk } = await import('../../../src/main/watchdog/watchdog-manager')

const P = '\u203a'
const DOT = '\u00b7'
const EM = '\u2014'
const CLEAR = '\x1b[2J\x1b[H'
const DIM = (s: string): string => `\x1b[2m${s}\x1b[22m`
const FOOTER = `  gpt-5.5 medium ${DOT} C:\\dev\\demo`
const draw = (composer: string): string => CLEAR + ['  Tip: New Build faster with Codex.', '', composer, '', FOOTER].join('\r\n')
const READY = draw(`${P} ${DIM('Ask Codex to do anything')}`)
const MARKER = `Review #3 ${EM} 5 notes ${DOT} canvas_review R3`
const SID = 'scrn1111scrn1111scrn1111'

/** A fake Codex run: it echoes typed text into its composer, submits on
 *  Enter (an empty composer then), clears on Ctrl+U. */
function fakeCodex(sessionId: string, opts: { cols?: number; rows?: number } = {}) {
  const sent: string[] = []
  const submitted: string[] = []
  let current = true
  let composer = ''
  const redraw = (): void => screen.feedCodexScreen(sessionId, composer ? draw(`${P} ${composer}`) : READY)
  screen.openCodexScreen(sessionId, {
    cols: opts.cols ?? 100,
    rows: opts.rows ?? 30,
    current: () => current,
    clamp: clampAnsiChunk,
    write: (data) => {
      sent.push(data)
      if (data === '\r') { if (composer) submitted.push(composer); composer = '' }
      else if (data === TAKE_BACK_KEY) composer = ''
      else composer += data
      setTimeout(redraw, 20)
    },
  })
  redraw()
  return { sent, submitted, end: () => { current = false } }
}

afterEach(() => {
  screen._resetCodexScreensForTest()
})

describe('the pane', () => {
  it('reads the session\'s output as its screen, through the shared reader', async () => {
    fakeCodex(SID)
    await new Promise((r) => setTimeout(r, 30))
    const lines = screen.readCodexSessionScreen(SID)!
    expect(lines.some((l) => l.text.startsWith(`${P} Ask Codex to do anything`))).toBe(true)
    expect(lines.find((l) => l.text.startsWith(P))!.typed.trim()).toBe(P)
  })

  it('a session with no pane: nothing to read, and a submission is the session gone', async () => {
    expect(screen.hasCodexScreen('none00000000none0000')).toBe(false)
    expect(screen.readCodexSessionScreen('none00000000none0000')).toBeNull()
    expect(await screen.submitCodexText('none00000000none0000', MARKER, { readyWaitMs: 1_000 })).toEqual({ delivered: false, reason: 'session-gone' })
  })

  it('keeps the real pane\'s size, and refuses a size no terminal has', () => {
    fakeCodex(SID, { cols: 100, rows: 30 })
    screen.resizeCodexScreen(SID, 60, 20)
    expect(screen.readCodexSessionScreen(SID)).toHaveLength(20)
    screen.resizeCodexScreen(SID, 60_000, 60_000)
    expect(screen.readCodexSessionScreen(SID)).toHaveLength(20)
  })

  it('a CSI with an enormous parameter is clamped before it is parsed (the Watchdog\'s F5 rule)', () => {
    fakeCodex(SID)
    const t0 = Date.now()
    screen.feedCodexScreen(SID, 'x\x1b[2147483647b')
    expect(Date.now() - t0).toBeLessThan(2_000)
  })

  it('[host] every chunk goes through the clamp the caller gave, with the pane\'s own state across chunks', () => {
    const seen: Array<{ data: string; state: { residual: string } }> = []
    screen.openCodexScreen(SID, {
      cols: 80, rows: 24, write: () => {}, current: () => true,
      clamp: (data, state) => { seen.push({ data, state }); return clampAnsiChunk(data, state) },
    })
    screen.feedCodexScreen(SID, 'one\x1b[')
    screen.feedCodexScreen(SID, '2Jtwo')
    expect(seen.map((c) => c.data)).toEqual(['one\x1b[', '2Jtwo'])
    expect(seen[0].state).toBe(seen[1].state)
  })

  it('[host] a pane is never opened without its clamp (never fed unclamped output)', () => {
    expect(() => screen.openCodexScreen(SID, { cols: 80, rows: 24, write: () => {}, current: () => true } as unknown as Parameters<typeof screen.openCodexScreen>[1])).toThrow(/clamp/)
    expect(screen.hasCodexScreen(SID)).toBe(false)
  })

  it('[host] a clamp that throws drops that chunk; it is never written unclamped', async () => {
    let calls = 0
    screen.openCodexScreen(SID, { cols: 80, rows: 24, write: () => {}, current: () => true, clamp: () => { calls++; throw new Error('boom') } })
    screen.feedCodexScreen(SID, 'VISIBLETEXT')
    await new Promise((r) => setTimeout(r, 30))
    expect(calls).toBe(1)
    expect(screen.readCodexSessionScreen(SID)!.some((l) => l.text.includes('VISIBLETEXT'))).toBe(false)
  })
})

describe('submitting through the pane', () => {
  it('delivers a marker: typed, confirmed on screen, then Enter', async () => {
    const codex = fakeCodex(SID)
    await new Promise((r) => setTimeout(r, 30))
    const r = await screen.submitCodexText(SID, MARKER, { readyWaitMs: 5_000 })
    expect(r).toEqual({ delivered: true })
    expect(codex.sent).toEqual([MARKER, '\r'])
    expect(codex.submitted).toEqual([MARKER])
  })

  it('one submission at a time per run, in order', async () => {
    const codex = fakeCodex(SID)
    await new Promise((r) => setTimeout(r, 30))
    const a = screen.submitCodexText(SID, 'first marker', { readyWaitMs: 5_000 })
    const b = screen.submitCodexText(SID, 'second marker', { readyWaitMs: 5_000 })
    expect(await a).toEqual({ delivered: true })
    expect(await b).toEqual({ delivered: true })
    expect(codex.submitted).toEqual(['first marker', 'second marker'])
    expect(codex.sent).toEqual(['first marker', '\r', 'second marker', '\r'])
  })

  it('a run that ends meanwhile gets nothing more, and reports the session gone', async () => {
    const codex = fakeCodex(SID)
    codex.end()
    const r = await screen.submitCodexText(SID, MARKER, { readyWaitMs: 5_000 })
    expect(r).toEqual({ delivered: false, reason: 'session-gone' })
    expect(codex.sent).toEqual([])
  })

  it('a respawn opens a new pane: the old run\'s waiting submission types nothing into the new one', async () => {
    const old = fakeCodex(SID)
    // The old run is busy: the submission waits for its composer.
    screen.feedCodexScreen(SID, CLEAR + ['\u2022 Working (1s \u2022 esc to interrupt)', `${P} ${DIM('Ask Codex to do anything')}`, '', FOOTER].join('\r\n'))
    const waiting = screen.submitCodexText(SID, MARKER, { readyWaitMs: 5_000 })
    await new Promise((r) => setTimeout(r, 100))
    const fresh = fakeCodex(SID)
    expect(await waiting).toEqual({ delivered: false, reason: 'session-gone' })
    expect(old.sent).toEqual([])
    expect(fresh.sent).toEqual([])
  })
})

describe('the pane is drawn before it is read (ADR-009 round 1)', () => {
  const TRUST = CLEAR + ['  Tip: New Build faster with Codex.', '', '  Do you trust the contents of this directory?', `${P} 1. Yes, continue`, '  Press enter to continue'].join('\r\n')
  const shows = (needle: string): boolean => (screen.readCodexSessionScreen(SID) ?? []).some((l) => l.text.includes(needle))

  it('[host] a chunk just fed is not on the screen the same moment, and is once the pane is settled', async () => {
    fakeCodex(SID)
    await new Promise((r) => setTimeout(r, 30))
    screen.feedCodexScreen(SID, TRUST)
    expect(shows('Do you trust')).toBe(false)
    expect(await screen.settleCodexScreen(SID)).toBe(true)
    expect(shows('Do you trust')).toBe(true)
  })

  it('[host] a session with no pane is never settled', async () => {
    expect(await screen.settleCodexScreen('none00000000none0000')).toBe(false)
  })

  it('[host] a prompt that arrived as the text was typed is read right after the write: no further key', async () => {
    const { logInfo } = await import('../../../src/main/debug-logger')
    vi.mocked(logInfo).mockClear()
    const sent: string[] = []
    screen.openCodexScreen(SID, {
      cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
      // The prompt's bytes reach main in the same moment the text is written.
      write: (data) => { sent.push(data); screen.feedCodexScreen(SID, TRUST) },
    })
    screen.feedCodexScreen(SID, READY)
    await new Promise((r) => setTimeout(r, 30))
    const r = await screen.submitCodexText(SID, MARKER, { readyWaitMs: 5_000 })
    expect(r).toEqual({ delivered: false, reason: 'prompt-on-screen', typed: true })
    expect(sent).toEqual([MARKER])
    expect(vi.mocked(logInfo).mock.calls.map((c) => String(c[0]))).toContain(`[codex-submit] ${SID}: a prompt came up as the text was typed; no further key sent`)
  })
})

describe('the clipboard paste\'s log line', () => {
  // Codex attaches what its clipboard read finds, a picture or a copied
  // image file, and this rule cannot tell which: its line says what came of
  // "the clipboard's image" and never that a picture was pasted (the paste
  // module's own line says what the clipboard held). Red on 82c146fd: "the
  // clipboard picture pasted", for a copied file too.
  it('a press in the terminal: what came of the clipboard\'s image, and no claim of a picture', async () => {
    const { logInfo } = await import('../../../src/main/debug-logger')
    vi.mocked(logInfo).mockClear()
    let composer = ''
    screen.openCodexScreen(SID, {
      cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
      // Codex's paste key, one write, attaches what its clipboard read finds.
      write: (data) => {
        if (data === '\u001bv') composer += '[Image #1] '
        setTimeout(() => screen.feedCodexScreen(SID, composer ? draw(`${P} ${composer}`) : READY), 20)
      },
    })
    screen.feedCodexScreen(SID, READY)
    await new Promise((r) => setTimeout(r, 30))
    expect(await screen.submitCodexClipboard(SID, '\u001bv', null, { readyWaitMs: 5_000, placeholderWaitMs: 5_000 })).toEqual({ outcome: 'placeholder' })
    const lines = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith(`[codex-paste] ${SID}:`))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(new RegExp(`^\\[codex-paste\\] ${SID}: the clipboard's image pasted \\(a press in the terminal: nothing more typed\\); the rule read `))
    expect(lines[0]).not.toMatch(/picture/)
  })

  // Snap's press: what came of it is the one line under the paste tag; the line that times the typing has its own.
  it('a press with a sentence: the first and only line under the paste tag is what came of it', async () => {
    const { logInfo } = await import('../../../src/main/debug-logger')
    vi.mocked(logInfo).mockClear()
    let composer = ''
    screen.openCodexScreen(SID, {
      cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
      write: (data) => {
        if (data === '\u001bv') composer += '[Image #1] '
        else if (data === TURN_ENTER) composer = ''
        else if (data.startsWith(TAKE_BACK_JOIN_KEY)) composer = composer.slice(0, -1) + data.slice(1).replace(PASTE_START, '').replace(PASTE_END, '')
        else composer += data
        setTimeout(() => screen.feedCodexScreen(SID, composer ? draw(`${P} ${composer}`) : READY), 20)
      },
    })
    screen.feedCodexScreen(SID, READY)
    await new Promise((r) => setTimeout(r, 30))
    expect(await screen.submitCodexClipboard(SID, '\u001bv', 'please view it', { readyWaitMs: 5_000, placeholderWaitMs: 5_000 })).toEqual({ outcome: 'sent' })
    const lines = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.includes(SID))
    expect(lines.filter((l) => l.startsWith('[codex-paste]'))).toEqual([expect.stringContaining(`${SID}: the clipboard's image pasted and sent; `)])
    expect(lines.filter((l) => l.startsWith(`[codex-typed] ${SID}: typed, the "/" first: `))).toHaveLength(1)
  })
})

// CXSB (2.1.3-beta.35, Part 3): Codex's sandbox screens read from the run's
// own screen (the pane here; the holder's on a held or remote run), told to
// the session's sink as a change of state, never typed into; a run that ends
// ends its state.
describe('CXSB: the sandbox screens of a run', () => {
  const rowsOf = (lines: Array<{ text: string }>): string => CLEAR + lines.map((l) => l.text).join('\r\n')
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const AFTER = screen.SANDBOX_READ_DELAY_MS + 400

  function run(sessionId: string, opts: { mxc?: boolean } = {}) {
    const sent: string[] = []
    screen.openCodexScreen(sessionId, { cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk, write: (d) => { sent.push(d) } })
    const told: Array<{ kind: string; since: number } | null> = []
    screen.onCodexSandboxScreen(sessionId, (id, state) => { expect(id).toBe(sessionId); told.push(state) }, opts)
    return { sent, told, draw: (lines: Array<{ text: string }>) => screen.feedCodexScreen(sessionId, rowsOf(lines)) }
  }

  it('its setup under way, then the composer back: the state, then none; nothing typed', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID)
    const before = Date.now()
    r.draw(S.SANDBOX_SETUP_RUNNING)
    await wait(AFTER)
    expect(r.told).toHaveLength(1)
    expect(r.told[0]!.kind).toBe('setup-running')
    expect(r.told[0]!.since).toBeGreaterThanOrEqual(before)
    expect(screen.codexSandboxStateOf(SID)?.kind).toBe('setup-running')
    // The spinner's redraws name nothing; the watch reads on while the state stands, and tells nothing new.
    screen.feedCodexScreen(SID, '\x1b[12;1H\u25e6')
    await wait(AFTER)
    expect(r.told).toHaveLength(1)
    r.draw(S.READY)
    await wait(AFTER)
    expect(r.told).toEqual([r.told[0], null])
    expect(r.sent).toEqual([])
  }, 10_000)

  it('its failure: blocked, and told; the run\'s end ends it', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID)
    r.draw(S.SANDBOX_SETUP_FAILED)
    await wait(AFTER)
    expect(r.told.map((s) => s?.kind ?? null)).toEqual(['setup-failed'])
    screen.closeCodexScreen(SID)
    expect(r.told.map((s) => s?.kind ?? null)).toEqual(['setup-failed', null])
    expect(r.sent).toEqual([])
  }, 10_000)

  it('output that never names the sandbox is not read again; a session with no sink is not watched', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID)
    r.draw(S.READY)
    await wait(AFTER)
    expect(r.told).toEqual([])
    screen.onCodexSandboxScreen(SID, null)
    r.draw(S.SANDBOX_SETUP_MENU)
    await wait(AFTER)
    expect(r.told).toEqual([])
    expect(screen.codexSandboxStateOf(SID)).toBeNull()
  }, 10_000)

  it('a run on another machine: read from its holder\'s screen, told to its opener\'s port', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const RID = 'sbxremote1111sbxremote11'
    let rows = S.SANDBOX_SETUP_MENU
    let reads = 0
    const told: Array<unknown> = []
    screen.openCodexScreen(RID, {
      cols: 100, rows: 30, current: () => true, clamp: (d) => d, write: () => { throw new Error('nothing is typed') },
      remote: {
        read: async () => { reads++; return { cols: 100, rows: rows.length, cut: false, title: '', lines: rows.map((l) => ({ text: l.text, typed: l.typed })) } },
        models: () => null,
        sandbox: (s) => { told.push(s) },
      },
    })
    screen.feedCodexScreen(RID, 'Set up the Codex agent sandbox')
    await wait(AFTER)
    expect(told).toEqual([{ kind: 'setup-menu', since: expect.any(Number) }])
    expect(reads).toBe(1)
    rows = S.READY
    screen.feedCodexScreen(RID, 'x')
    await wait(AFTER)
    expect(told).toEqual([{ kind: 'setup-menu', since: expect.any(Number) }, null])
    screen.closeCodexScreen(RID)
  }, 10_000)

  // Review MAJOR (fix round): strict MXC shows no screen when it cannot run a
  // command; Codex prints its words with the command instead. The run's
  // state from then on, for the rest of the run, with Codex's words for the
  // log; the screen is not read again for it.
  it('a command Codex could not run in MXC: its state, with its words, for the rest of the run', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID, { mxc: true })
    r.draw(S.MXC_COMMAND_REFUSED)
    await wait(AFTER)
    expect(r.told).toHaveLength(1)
    expect(r.told[0]).toMatchObject({ kind: 'mxc-unavailable' })
    expect((r.told[0] as { detail?: string }).detail).toMatch(/native MXC is unavailable/)
    // The composer back, the transcript scrolled on: the state stands, and is not read again.
    r.draw(S.READY)
    await wait(AFTER)
    expect(r.told).toHaveLength(1)
    expect(screen.codexSandboxStateOf(SID)?.kind).toBe('mxc-unavailable')
    expect(r.sent).toEqual([])
    screen.closeCodexScreen(SID)
    expect(r.told.at(-1)).toBeNull()
  }, 10_000)

  it('a reply that names MXC without Codex\'s refusal is no state', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID, { mxc: true })
    r.draw(S.MXC_NAMED_IN_REPLY)
    await wait(AFTER)
    expect(r.told).toEqual([])
  }, 10_000)

  // Review round 2 (MINOR): Codex's MXC words are read only on a run whose
  // launch was given MXC. A launch given another sandbox (or a take-over,
  // which carries no record of its launch's sandbox, or a run on another
  // machine, never given MXC) that shows them, in a command's output or as
  // Codex's own row, gets no state, and its watch still reads a sandbox
  // screen after them.
  it('a launch not given MXC: Codex\'s words are no state, and a setup screen after them is still read', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID)
    r.draw(S.MXC_COMMAND_REFUSED_EXEC)
    await wait(AFTER)
    expect(r.told).toEqual([])
    expect(screen.codexSandboxStateOf(SID)).toBeNull()
    r.draw(S.SANDBOX_SETUP_FAILED)
    await wait(AFTER)
    expect(r.told.map((t) => t?.kind ?? null)).toEqual(['setup-failed'])
  }, 10_000)

  it('MXC given: the failed command\'s error row as Codex\'s source builds it is read; this repo\'s own code in a command\'s output is not', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID, { mxc: true })
    r.draw(S.MXC_WORDS_IN_OWN_CODE)
    await wait(AFTER)
    expect(r.told).toEqual([])
    r.draw(S.MXC_COMMAND_REFUSED_EXEC)
    await wait(AFTER)
    expect(r.told).toHaveLength(1)
    expect(r.told[0]).toMatchObject({ kind: 'mxc-unavailable', detail: expect.stringContaining('UnsupportedOperation("native MXC is unavailable') })
  }, 10_000)

  // Review round 3 (NIT): the same row as Codex wraps it in a narrower pane,
  // inside its words, is read on the run, its words whole for the log.
  it('MXC given: the failed command\'s error row wrapped onto two rows is read, its words whole', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const r = run(SID, { mxc: true })
    r.draw(S.MXC_COMMAND_REFUSED_WRAPPED)
    await wait(AFTER)
    expect(r.told).toHaveLength(1)
    expect(r.told[0]).toMatchObject({ kind: 'mxc-unavailable', detail: '\u2514 execution error: UnsupportedOperation("native MXC is unavailable on this executor")' })
  }, 10_000)

  // Review NIT (fix round): a run's sink is the run's: it goes when the run
  // ends, and a new run of the session starts with none.
  it('the sink goes with its run: a new run of the session tells it nothing', async () => {
    const S = await import('../renderer/codex-composer-screens')
    const first = run(SID)
    screen.closeCodexScreen(SID)
    screen.openCodexScreen(SID, { cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk, write: () => {} })
    screen.feedCodexScreen(SID, CLEAR + S.SANDBOX_SETUP_FAILED.map((l) => l.text).join('\r\n'))
    await wait(AFTER)
    expect(first.told).toEqual([])
    expect(screen.codexSandboxStateOf(SID)).toBeNull()
  }, 10_000)
})

// CXSB (2.1.3-beta.35, Part 3): the sink a launch gives (lifecycle.ts
// codexSandboxSink): the state to the tab's own window on the status path,
// and the note the next launch's choice reads.
describe('CXSB: the sink of a launch', () => {
  const EXE = process.platform === 'win32' ? 'C:\\tools\\codex.exe' : '/tools/codex'
  const HOME = process.platform === 'win32' ? 'C:\\acct-sink' : '/acct-sink'

  it('sends the state to its window alone, and notes a failure of the sandbox the launch was given', async () => {
    const { codexSandboxSink } = await import('../../../src/main/providers/codex/lifecycle')
    const d = await import('../../../src/main/providers/codex/discovery')
    const sends: Array<[string, unknown]> = []
    let destroyed = false
    const win = { isDestroyed: () => destroyed, webContents: { send: (ch: string, payload: unknown) => { sends.push([ch, payload]) } } }

    // MXC given: its reading becomes not available.
    d.noteCodexProven({ state: 'found', executable: EXE, version: '0.170.0', compatibility: 'supported', checkedAt: 0 })
    d.noteCodexMxcReading(EXE, '0.170.0', { available: true, denyRead: true, build: null })
    const sink1 = codexSandboxSink(win as never, { home: HOME, choice: 'mxc', executable: EXE, version: '0.170.0' })
    sink1('sink1', { kind: 'setup-menu', since: 5 })
    expect(sends).toEqual([['statusline:update', { sessionId: 'sink1', sandboxState: { kind: 'setup-menu', since: 5 } }]])
    expect(d.codexMxcReadingFor(EXE, '0.170.0')).toMatchObject({ available: false, denyRead: false, source: 'session' })

    // The non-admin sandbox given: nothing noted.
    d.noteCodexMxcReading(EXE, '0.170.0', { available: true, denyRead: true, build: null })
    const sink2 = codexSandboxSink(win as never, { home: HOME, choice: 'unelevated', executable: EXE, version: '0.170.0' })
    sink2('sink2', { kind: 'setup-running', since: 6 })
    expect(d.codexMxcReadingFor(EXE, '0.170.0')).toMatchObject({ available: true })
    expect(d.codexElevatedFailedHolds(HOME, null)).toBe(false)

    // A state that goes: sent as null; a window that is gone: nothing sent.
    sink2('sink2', null)
    expect(sends.at(-1)).toEqual(['statusline:update', { sessionId: 'sink2', sandboxState: null }])
    destroyed = true
    sink2('sink2', { kind: 'setup-failed', since: 7 })
    expect(sends).toHaveLength(3)
    d.forgetCodexMxcReadings()
    d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' })
  })

  it('the administrator sandbox given: its failure is noted for the account\'s folder', async () => {
    const { codexSandboxSink } = await import('../../../src/main/providers/codex/lifecycle')
    const d = await import('../../../src/main/providers/codex/discovery')
    const sink = codexSandboxSink({ isDestroyed: () => false, webContents: { send: () => {} } } as never, { home: HOME + '-elev', choice: 'elevated', executable: 'codex', version: null })
    expect(d.codexElevatedFailedHolds(HOME + '-elev', null)).toBe(false)
    sink('sink3', { kind: 'setup-failed', since: 1 })
    // The folder holds no marker here: its stamp (none) is the one the note was taken at.
    expect(d.codexElevatedFailedHolds(HOME + '-elev', null)).toBe(true)
  })

  // Review MAJOR (fix round): Codex's refusal to run a command in MXC marks
  // the machine's reading not available, from a session (kept over a check
  // that passes), with Codex's words in the log and never on the tab.
  it('MXC given, a command refused: the reading is not available, from the session; the tab gets the state alone', async () => {
    const { codexSandboxSink } = await import('../../../src/main/providers/codex/lifecycle')
    const d = await import('../../../src/main/providers/codex/discovery')
    const { logWarn } = await import('../../../src/main/debug-logger')
    vi.mocked(logWarn).mockClear()
    const sends: Array<[string, unknown]> = []
    d.noteCodexProven({ state: 'found', executable: EXE, version: '0.177.1', compatibility: 'too-new', checkedAt: 0 })
    d.noteCodexMxcReading(EXE, '0.177.1', { available: true, denyRead: true, build: null })
    const sink = codexSandboxSink({ isDestroyed: () => false, webContents: { send: (ch: string, p: unknown) => { sends.push([ch, p]) } } } as never, { home: HOME, choice: 'mxc', executable: EXE, version: '0.177.1' })
    const words = 'failed to prepare MXC sandbox: native MXC is unavailable on this executor'
    sink('mxc1', { kind: 'mxc-unavailable', since: 9, detail: words })
    expect(sends).toEqual([['statusline:update', { sessionId: 'mxc1', sandboxState: { kind: 'mxc-unavailable', since: 9 } }]])
    expect(d.codexMxcReadingFor(EXE, '0.177.1')).toMatchObject({ available: false, source: 'session', detail: words })
    const lines = vi.mocked(logWarn).mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[codex-sandbox] mxc1:'))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain(words)
    d.forgetCodexMxcReadings()
    d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' })
  })

  // Review round 2 (MINOR): a launch's watch reads Codex's MXC refusal on
  // its run's screen only when the launch was given MXC.
  it('a launch\'s watch: the MXC refusal read after a launch given MXC, not after one given another sandbox', async () => {
    const { watchCodexRunSandbox } = await import('../../../src/main/providers/codex/lifecycle')
    const d = await import('../../../src/main/providers/codex/discovery')
    const S = await import('../renderer/codex-composer-screens')
    const rowsOf = (lines: Array<{ text: string }>): string => CLEAR + lines.map((l) => l.text).join('\r\n')
    const sends: Array<[string, unknown]> = []
    const win = { isDestroyed: () => false, webContents: { send: (ch: string, p: unknown) => { sends.push([ch, p]) } } }
    d.noteCodexProven({ state: 'found', executable: EXE, version: '0.177.1', compatibility: 'too-new', checkedAt: 0 })
    for (const [id, choice] of [['watch-elev11watch-elev11', 'elevated'], ['watch-mxc111watch-mxc111', 'mxc']] as const) {
      screen.openCodexScreen(id, { cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk, write: () => {} })
      watchCodexRunSandbox(win as never, id, { home: HOME, choice, executable: EXE, version: '0.177.1' })
      screen.feedCodexScreen(id, rowsOf(S.MXC_COMMAND_REFUSED_EXEC))
    }
    await new Promise((r) => setTimeout(r, screen.SANDBOX_READ_DELAY_MS + 400))
    expect(sends).toEqual([['statusline:update', { sessionId: 'watch-mxc111watch-mxc111', sandboxState: { kind: 'mxc-unavailable', since: expect.any(Number) } }]])
    expect(d.codexElevatedFailedHolds(HOME, null)).toBe(false)
    d.forgetCodexMxcReadings()
    d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' })
  }, 10_000)

  // Review round 3 (NIT): a take-over binds its run with no record of the
  // sandbox its launch was given (codexTakeOver passes none), even when that
  // launch was given MXC: its setup screens still reach the tab, Codex's MXC
  // refusal is not read on its screen (an accepted gap: Codex's own rows
  // still show it, and the next launch given MXC reads it), and nothing is
  // noted for the next launch.
  it('a take-over\'s watch, with no record of its launch\'s sandbox: a setup screen reaches the tab; Codex\'s MXC refusal is not read, and nothing is noted', async () => {
    const { watchCodexRunSandbox } = await import('../../../src/main/providers/codex/lifecycle')
    const d = await import('../../../src/main/providers/codex/discovery')
    const S = await import('../renderer/codex-composer-screens')
    const rowsOf = (lines: Array<{ text: string }>): string => CLEAR + lines.map((l) => l.text).join('\r\n')
    const sends: Array<[string, unknown]> = []
    const win = { isDestroyed: () => false, webContents: { send: (ch: string, p: unknown) => { sends.push([ch, p]) } } }
    d.noteCodexProven({ state: 'found', executable: EXE, version: '0.177.1', compatibility: 'too-new', checkedAt: 0 })
    d.noteCodexMxcReading(EXE, '0.177.1', { available: true, denyRead: true, build: null })
    const id = 'watch-take11watch-take11'
    screen.openCodexScreen(id, { cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk, write: () => {} })
    watchCodexRunSandbox(win as never, id, null)
    screen.feedCodexScreen(id, rowsOf(S.MXC_COMMAND_REFUSED_EXEC))
    await new Promise((r) => setTimeout(r, screen.SANDBOX_READ_DELAY_MS + 400))
    expect(sends).toEqual([])
    expect(screen.codexSandboxStateOf(id)).toBeNull()
    screen.feedCodexScreen(id, rowsOf(S.SANDBOX_SETUP_FAILED))
    await new Promise((r) => setTimeout(r, screen.SANDBOX_READ_DELAY_MS + 400))
    expect(sends).toEqual([['statusline:update', { sessionId: id, sandboxState: { kind: 'setup-failed', since: expect.any(Number) } }]])
    expect(d.codexMxcReadingFor(EXE, '0.177.1')).toMatchObject({ available: true })
    expect(d.codexElevatedFailedHolds(HOME, null)).toBe(false)
    d.forgetCodexMxcReadings()
    d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' })
  }, 10_000)

  // Review round 2 (MINOR): an MXC refusal is acted on only for a launch
  // given MXC: for any other launch, or none (a take-over), it is neither
  // sent to the tab nor noted, nor logged.
  it('an MXC refusal after a launch not given MXC, or none: nothing sent, noted or logged', async () => {
    const { codexSandboxSink } = await import('../../../src/main/providers/codex/lifecycle')
    const d = await import('../../../src/main/providers/codex/discovery')
    const { logWarn } = await import('../../../src/main/debug-logger')
    vi.mocked(logWarn).mockClear()
    const sends: Array<[string, unknown]> = []
    const win = { isDestroyed: () => false, webContents: { send: (ch: string, p: unknown) => { sends.push([ch, p]) } } }
    d.noteCodexProven({ state: 'found', executable: EXE, version: '0.177.1', compatibility: 'too-new', checkedAt: 0 })
    d.noteCodexMxcReading(EXE, '0.177.1', { available: true, denyRead: true, build: null })
    const words = 'execution error: UnsupportedOperation("native MXC is unavailable on this executor")'
    for (const [id, launch] of [['mxc2', { home: HOME, choice: 'elevated' as const, executable: EXE, version: '0.177.1' }], ['mxc3', { home: HOME, choice: 'unelevated' as const, executable: EXE, version: '0.177.1' }], ['mxc4', null]] as const) {
      codexSandboxSink(win as never, launch)(id, { kind: 'mxc-unavailable', since: 9, detail: words })
    }
    expect(sends).toEqual([])
    expect(d.codexMxcReadingFor(EXE, '0.177.1')).toMatchObject({ available: true })
    expect(d.codexElevatedFailedHolds(HOME, null)).toBe(false)
    expect(vi.mocked(logWarn).mock.calls.filter((c) => String(c[0]).startsWith('[codex-sandbox]'))).toEqual([])
    d.forgetCodexMxcReadings()
    d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' })
  })
})

// SLSH44 (R2): a text still coming holds the run's keys for as long as Codex takes it in. A submission with a limit of
// its own (`readyBy`, the Watchdog's retry) asked behind it does not lose that time.
describe('behind a text Codex is slow to take in', () => {
  const LATE = 'carry on please and keep the change small, then run the tests'

  /** A Codex that takes one key every `ms`, all of them in the order they came. */
  function slowCodex(sessionId: string, ms: number) {
    const submitted: string[] = []
    const keys: string[] = []
    let composer = ''
    let busy = false
    let pumping = false
    const redraw = (): void => screen.feedCodexScreen(sessionId, busy
      ? CLEAR + ['\u2022 Working (1s \u2022 esc to interrupt)', `${P} ${DIM('Ask Codex to do anything')}`, '', FOOTER].join('\r\n')
      : composer ? draw(`${P} ${composer}`) : READY)
    const pump = (): void => {
      const k = keys.shift()
      if (k === undefined) { pumping = false; return }
      if (k === '\r') { if (composer) submitted.push(composer); composer = '' }
      else composer = k === TAKE_BACK_KEY ? '' : composer + k
      redraw()
      setTimeout(pump, ms)
    }
    screen.openCodexScreen(sessionId, {
      cols: 100, rows: 30, current: () => true, clamp: clampAnsiChunk,
      write: (data) => { keys.push(...data); if (!pumping) { pumping = true; setTimeout(pump, ms) } },
    })
    redraw()
    return { submitted, turn: (running: boolean) => { busy = running; redraw() } }
  }

  it('a retry asked behind it is typed once it has gone, not refused for the time it waited for the keys', async () => {
    vi.useFakeTimers()
    try {
      const codex = slowCodex(SID, 100)
      await vi.advanceTimersByTimeAsync(100)
      const first = screen.submitCodexText(SID, LATE, { readyWaitMs: 5_000 })
      const retry = screen.submitCodexText(SID, 'continue', { readyWaitMs: 5_000, readyBy: Date.now() + 5_000 })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(await first).toEqual({ delivered: true })
      expect(await retry).toEqual({ delivered: true })
      expect(codex.submitted).toEqual([LATE, 'continue'])
    } finally { vi.useRealTimers() }
  })

  it('one asked behind a text that was only waiting for its prompt keeps its own limit', async () => {
    vi.useFakeTimers()
    try {
      const codex = slowCodex(SID, 1)
      codex.turn(true)
      await vi.advanceTimersByTimeAsync(100)
      const first = screen.submitCodexText(SID, LATE, { readyWaitMs: 30_000 })
      const retry = screen.submitCodexText(SID, 'continue', { readyWaitMs: 5_000, readyBy: Date.now() + 5_000 })
      await vi.advanceTimersByTimeAsync(8_000)
      codex.turn(false)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(await first).toEqual({ delivered: true })
      expect(await retry).toEqual({ delivered: false, reason: 'busy-timeout' })
      expect(codex.submitted).toEqual([LATE])
    } finally { vi.useRealTimers() }
  })
})
