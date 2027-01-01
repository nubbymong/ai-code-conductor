// 2.1.3-beta.31 (RC1 candidate d; plan section 3.4, lane L7):
// holder-screen reads on every held tab. The tab that failed on 6 Dec was a
// tab the session helper held on this computer; a paste there read the
// renderer's view of the tab (session-input typingFor handed `heldScreen`
// only to a tab through the helper on another machine), and its markers did
// too. After the eight restarts of that morning the holder's screen and the
// tab's view can be drawn at different sizes: the holder's is the program's
// own, the tab's view is what was written into a terminal of another width.
//  - A paste on a local held tab reads its holder's screen, where the
//    renderer's view (Claude Code's 120-column frame wrapped in an 80-column
//    tab) and the holder disagree: the placeholder is seen and the picture
//    sent; the renderer is never asked.
//  - A canvas marker on such a tab is read on that screen too (its reader).
//  - A tab node-pty started, or a held tab whose connection reads no screen,
//    is read through the renderer, as before.
//  - A picture not seen says why: the door's result carries the why word,
//    the paste hint says it in plain words (S28), and the log line names the
//    word, the row counts and the holder's size, never screen text (A15).
// Mutant this must catch: typingFor handing no holder read to a local held
// tab (the renderer's view is read, and the paste is not seen).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { readClaudeScreenWhy, claudeWhyOfTag, claudeWhyTag } from '../../../src/shared/claude-screen'

const h = vi.hoisted(() => ({
  infos: [] as string[],
  /** The renderer's view of each tab, as its terminal holds it. */
  views: new Map<string, Array<{ text: string; typed?: string }>>(),
  /** A tab's views one per read, the last one kept (before `views`). */
  viewQueue: new Map<string, Array<Array<{ text: string; typed?: string }>>>(),
  asks: [] as Array<{ sessionId: string; mode: string }>,
  markers: [] as Array<{ sessionId: string; reader: unknown }>,
}))

vi.mock('../../../src/main/remote-helper', () => ({
  isRemoteHelperTab: () => false,
  remoteTabScreen: () => undefined,
}))
vi.mock('../../../src/main/canvas/claude-marker-typing', async () => {
  const S = await import('../../../src/shared/claude-screen')
  return {
    queueClaudeMarkerLine: vi.fn((sessionId: string, _line: string, _live: unknown, _canvasId: unknown, _enter: unknown, reader: unknown) => {
      h.markers.push({ sessionId, reader })
    }),
    // The renderer's 'read', as src/renderer/providers/claude/prompt.ts answers it
    // from the tab's view (its why after its words: claudeWhyTag).
    askClaudePrompt: vi.fn(async (sessionId: string, mode: string) => {
      h.asks.push({ sessionId, mode })
      const q = h.viewQueue.get(sessionId)
      const view = q ? (q.length > 1 ? q.shift()! : q[0]) : h.views.get(sessionId) ?? null
      const read = S.readClaudeScreenWhy(view)
      if (read.screen !== 'ready' && read.screen !== 'busy') return { requestId: 'r', ok: false, reason: `Claude Code is not at its prompt, so nothing was sent. ${S.claudeWhyTag(read.why ?? 'no-rows', read)}` }
      return { requestId: 'r', ok: true, images: S.claudeImagePlaceholders(read.text) }
    }),
  }
})
vi.mock('../../../src/main/providers', async () => {
  const { CLAUDE_RUN_SCREEN } = await import('../../../src/main/providers/claude/run-screen')
  return { getProvider: (id: string) => { if (id === 'claude') return { runScreen: CLAUDE_RUN_SCREEN }; throw new Error('no such provider in this test') } }
})
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.infos.push(m) }, logWarn: () => {}, logError: () => {} }))

const input = await import('../../../src/main/session-input')
const { fromDoor } = await import('../../../src/main/paste/door-result')

const H = String.fromCharCode(0x2500)
const POINTER = String.fromCharCode(0x276f)
const row = (text: string) => ({ text, typed: text, inverse: '', width: text.length, end: text.length })
/** A row of the renderer's view, every cell inked. */
const view = (text: string) => ({ text, typed: text })
const images = (n: number) => Array.from({ length: n }, (_, i) => `[Image #${i + 1}]`).join(' ')
/** The holder's screen: Claude Code's ready prompt at the holder's 120
 *  columns, holding `n` pictures. */
const holder = (n: number) => ({
  cols: 120, rows: 6, cut: false, title: '',
  lines: [row('Claude Code'), row(H.repeat(120)), row(`${POINTER} ${images(n)}`.trimEnd()), row(H.repeat(120)), row('  ? for shortcuts'), row('')],
})
/** The same frame in the tab's 80-column view: each 120-column border
 *  wrapped onto a second row, so a border's tail sits under the box where
 *  only the footer may be. */
const wrappedView = (n: number) => [
  view('Claude Code'), view(H.repeat(80)), view(H.repeat(40)), view(`${POINTER} ${images(n)}`.trimEnd()),
  view(H.repeat(80)), view(H.repeat(40)), view('  ? for shortcuts'), view(''),
]
/** A question up on the holder's screen: no prompt box. */
const question = { cols: 120, rows: 4, cut: false, title: '', lines: [row('Do you want to proceed?'), row(`${POINTER} 1. Yes`), row('  2. No'), row('Esc to cancel')] }

class FakeRun { readonly writes: string[] = []; write(data: string): void { this.writes.push(data) } }
/** A run the session helper holds on this computer: its terminal's own read
 *  of the holder's screen (HelperPty.screenRead), the next screen per read. */
class FakeHeldRun extends FakeRun {
  reads = 0
  constructor(private readonly screens: unknown[] | null) { super() }
  get screenRead(): (() => Promise<unknown>) | undefined {
    const q = this.screens
    if (!q) return undefined
    return async () => { this.reads++; return q.length > 1 ? q.shift() : q[0] }
  }
}
const runs = new Map<string, FakeRun>()
const ports = {
  write: (sessionId: string, data: string): void => { runs.get(sessionId)?.write(data) },
  run: (sessionId: string) => runs.get(sessionId) as never,
  tmuxWrapped: () => false,
  providerOf: () => 'claude' as const,
  isAskSession: () => false,
}
let n = 0
const tab = <R extends FakeRun>(run: R): { id: string; run: R } => { const id = `lt${++n}`; runs.set(id, run); return { id, run } }
const CTRL_V = String.fromCharCode(0x16)
const SENTENCE = 'I just pasted an image, please view it.'

beforeAll(() => { input.setSessionInputPorts(ports) })
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  h.infos = []; h.views.clear(); h.viewQueue.clear(); h.asks = []; h.markers = []
})
afterEach(() => { vi.useRealTimers() })

async function settle(result: Promise<unknown>): Promise<unknown> {
  let done = false
  let value: unknown
  void result.then((v) => { done = true; value = v })
  for (let i = 0; i < 400 && !done; i++) await vi.advanceTimersByTimeAsync(50)
  expect(done, 'the paste settled').toBe(true)
  return value
}

describe('the fixture: the tab\'s view and its holder disagree after a size change (RC1 candidate d)', () => {
  it('the 80-column view of the 120-column frame reads as no prompt, the holder\'s screen as the ready prompt', () => {
    expect(readClaudeScreenWhy(wrappedView(1))).toMatchObject({ screen: 'no-prompt', why: 'not-footer-row' })
    expect(readClaudeScreenWhy(holder(1).lines)).toMatchObject({ screen: 'ready', why: null })
  })
})

describe('a paste on a tab the session helper holds on this computer', () => {
  it('reads the placeholder on its holder\'s screen, not the renderer\'s view, and sends the picture', async () => {
    const { id, run } = tab(new FakeHeldRun([holder(0), holder(0), holder(1)]))
    h.views.set(id, wrappedView(0))
    expect(await settle(input.pasteFromClipboard(id, CTRL_V, SENTENCE))).toEqual({ outcome: 'sent' })
    expect(run.writes).toEqual([CTRL_V, ` ${SENTENCE}`, '\r'])
    expect(run.reads).toBeGreaterThanOrEqual(3)
    expect(h.asks).toEqual([])
  })

  it('a holder screen with a question up: not seen, the why carried to the hint in plain words, and logged as a word, counts and the holder\'s size', async () => {
    const { id, run } = tab(new FakeHeldRun([question]))
    const result = await settle(input.pasteFromClipboard(id, CTRL_V, SENTENCE))
    expect(result).toEqual({ outcome: 'no-placeholder', why: 'blocking-words' })
    expect(run.writes).toEqual([CTRL_V])
    const hint = fromDoor(result as never)
    expect(hint).toMatchObject({ outcome: 'not-pasted', reason: 'no-placeholder' })
    expect((hint as { note: string }).note).toMatch(/^The picture is on the clipboard, but the session did not show it\..* The app could not see it because the session was asking a question\.$/)
    const line = h.infos.find((m) => m.includes('no placeholder seen'))
    expect(line).toBe(`[clipboard-paste] ${id}: no placeholder seen on its holder's screen: blocking-words (4 rows read, 0 under the prompt box), the holder's screen 120x4`)
    for (const r of question.lines) expect(line).not.toContain(r.text)
  })

  it('a held tab whose connection reads no screen now is read through the renderer; a prompt that could not be read says nothing, and the log names why', async () => {
    const { id, run } = tab(new FakeHeldRun(null))
    h.views.set(id, wrappedView(0))
    const result = await settle(input.pasteFromClipboard(id, CTRL_V, null))
    expect(result).toEqual({ outcome: 'placeholder', unsure: true })
    expect(run.writes).toEqual([CTRL_V])
    expect(h.asks.length).toBeGreaterThan(0)
    expect(h.infos.some((m) => m === `[clipboard-paste] ${id}: no new placeholder seen on its terminal view, and it cannot be told whether the picture arrived: the prompt could not be read for part of the wait; not-footer-row (8 rows read, 2 under the prompt box)`)).toBe(true)
  })

  it('a question up on that route took the key: not seen, its why carried', async () => {
    const { id, run } = tab(new FakeHeldRun(null))
    h.views.set(id, question.lines.map((r) => view(r.text)))
    const result = await settle(input.pasteFromClipboard(id, CTRL_V, null))
    expect(result).toEqual({ outcome: 'no-placeholder', why: 'blocking-words' })
    expect(run.writes).toEqual([CTRL_V])
  })

  it('a tab node-pty started is read through the renderer, as before', async () => {
    const { id, run } = tab(new FakeRun())
    const box = (k: number) => [view(H.repeat(80)), view(`${POINTER} ${images(k)}`.trimEnd()), view(H.repeat(80))]
    h.viewQueue.set(id, [box(0), box(0), box(1)])
    expect(await settle(input.pasteFromClipboard(id, CTRL_V, null))).toEqual({ outcome: 'placeholder' })
    expect(run.writes).toEqual([CTRL_V])
    expect(h.asks.every((a) => a.sessionId === id && a.mode === 'read')).toBe(true)
  })

  it('a prompt shown with no new picture says no why: today\'s hint alone', () => {
    expect(fromDoor({ outcome: 'no-placeholder' })).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: 'The picture is on the clipboard, but the session did not show it. Press Alt+V in the session to paste it.' })
  })

  // The door's why is a plain word (provider core names no provider's module,
  // dependency-boundaries R1): only a word the hint's words list adds words.
  // Mutant this must catch: any word looked up, unknown ones included.
  it('a why word the hint\'s words do not know adds nothing', () => {
    const alone = 'The picture is on the clipboard, but the session did not show it. Press Alt+V in the session to paste it.'
    expect(fromDoor({ outcome: 'no-placeholder', why: 'made-up' })).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: alone })
    expect(fromDoor({ outcome: 'no-placeholder', why: 'toString' })).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: alone })
    expect((fromDoor({ outcome: 'no-placeholder', why: 'busy' }) as { note: string }).note).toMatch(/^The picture is on the clipboard, .* The app could not see it because .+\.$/)
  })
})

describe('a canvas marker on a tab the session helper holds on this computer', () => {
  it('is read on its holder\'s screen (the run screen\'s reader), and not on a tab node-pty started', () => {
    const held = tab(new FakeHeldRun([holder(0)]))
    void input.submitMarker(held.id, 'Review R1 · 1 note · canvas 0123456789abcdef01234567', '0123456789abcdef01234567')
    const plain = tab(new FakeRun())
    void input.submitMarker(plain.id, 'Review R1 · 1 note · canvas 0123456789abcdef01234567', '0123456789abcdef01234567')
    const byId = new Map(h.markers.map((m) => [m.sessionId, m.reader]))
    expect(byId.get(held.id)).toBeTruthy()
    expect(byId.has(plain.id)).toBe(true)
    expect(byId.get(plain.id)).toBeUndefined()
  })
})

describe('the renderer\'s answer names why, after its words (claudeWhyTag)', () => {
  it('main reads back only a known word with its counts', () => {
    const read = readClaudeScreenWhy(wrappedView(0))
    const tag = claudeWhyTag('not-footer-row', read)
    expect(tag).toBe('(why: not-footer-row (8 rows read, 2 under the prompt box))')
    expect(claudeWhyOfTag(`Claude Code is not at its prompt, so nothing was sent. ${tag}`)).toEqual({ why: 'not-footer-row', rows: 8, footerRows: 2 })
    expect(claudeWhyOfTag('Claude Code is not at its prompt, so nothing was sent. (why: made-up (8 rows read, 3 under the prompt box))')).toBeNull()
    expect(claudeWhyOfTag('Claude Code is not at its prompt, so nothing was sent.')).toBeNull()
  })
})

// 2.1.3-beta.31 (RC1; lane L7): a marker held on a held tab
// says which rule held it, as the renderer's answer does: the reading's word,
// then the why word and the row counts, read back by claudeWhyOfTag; never a
// row's text (the typing logs this reason as its "held:" line).
// Mutant this must catch: the held reader's reason without the why.
describe('a marker held on a holder\'s screen names the rule that held it', () => {
  const reader = async (rows: ReadonlyArray<{ text: string; typed: string }>) => {
    const { holderMarkerReader } = await import('../../../src/main/providers/claude/run-screen')
    const writes: string[] = []
    const typing = {
      leave: '', wholeWrites: false, live: () => true, write: (d: string) => { writes.push(d) },
      settled: async () => {}, heldScreen: async () => ({ cols: 80, rows: rows.length, cut: false, title: null, lines: rows }),
    }
    return { r: holderMarkerReader('Approved v3 · canvas 0123456789abcdef01234567', typing as never, false), writes }
  }

  // #880 with #882: the box is a question, which the note's Enter would end.
  it('auto mode\'s "Run anyway?" box over the prompt: not typed while it stands', async () => {
    const A = await import('../shared/claude-run-anyway-screens')
    const { r, writes } = await reader(A.BOX)
    expect((await r.probe())?.ok).toBe(false)
    expect((await r.type())?.ok).toBe(false)
    expect(writes).toEqual([])
    // A row under the prompt the app does not know is no reason (#880), and the box still is one.
    const under = { text: ' Zorbling gently (quux)', typed: ' Zorbling gently (quux)' }
    expect((await (await reader([...A.BOX, under])).r.type())?.ok).toBe(false)
    expect((await (await reader([...A.NO_BOX, under])).r.type())?.ok).toBe(true)
    const clear = await reader(A.NO_BOX)
    expect((await clear.r.type())?.ok).toBe(true)
    expect(clear.writes).not.toEqual([])
  })

  it('the shell under the tab (no prompt box): its word, then no-prompt-box and the counts; nothing typed', async () => {
    const S = await import('../shared/claude-screens')
    const { r, writes } = await reader(S.SHELL)
    const probe = await r.probe()
    expect(probe?.ok).toBe(false)
    expect(claudeWhyOfTag(probe?.reason)).toEqual({ why: 'no-prompt-box', rows: S.SHELL.length, footerRows: 0 })
    for (const row of S.SHELL) if (row.text.trim().length > 3) expect(probe?.reason).not.toContain(row.text.trim())
    const typed = await r.type()
    expect(claudeWhyOfTag(typed?.reason)?.why).toBe('no-prompt-box')
    expect(writes).toEqual([])
  })

  it('a running turn, and text at the prompt: each says so with its why', async () => {
    const S = await import('../shared/claude-screens')
    expect(claudeWhyOfTag((await (await reader(S.BUSY)).r.probe())?.reason)?.why).toBe('busy')
    const typedAt = await (await reader(S.TYPED)).r.probe()
    expect(typedAt?.reason?.startsWith('text at the prompt ')).toBe(true)
    expect(claudeWhyOfTag(typedAt?.reason)?.why).toBe('text-at-prompt')
  })

  it('the ready, empty prompt answers ok, with no reason', async () => {
    const S = await import('../shared/claude-screens')
    expect(await (await reader(S.READY)).r.probe()).toEqual({ requestId: 'held-screen', ok: true })
  })
})
