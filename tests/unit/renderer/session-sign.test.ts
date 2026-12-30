// @vitest-environment jsdom
/**
 * QWARN40 (the owner's decision of 18 Dec 2026): what the close dialog and the Restart warning say of a session, from
 * one reader (lib/sessionSign.ts), so the two never disagree.
 *
 * Finding 1 of the design: `session.status` is never 'working' in the running app (nothing in src/renderer writes it;
 * only 'idle' at creation and restart), so a warning built on it never said "working". The reader is asked of the
 * harness's descriptor, never of a provider id:
 *   working    = the turn on the screen (Claude Code's busy rule, Codex's busy rule and its title spinner) where the
 *                screen reads; output moving where it does not (no view, a batch not yet parsed); true when the Watchdog's
 *                sub-flow flag is set and the footer reads no count
 *   background = the descriptor's backgroundTasksOnScreen (Claude Code's footer count, Codex's background terminals
 *                line, #857), else 0 (a harness with no rule)
 * A Terminal only, sign-in, install or not-started tab is nothing (never listed); an ended process is `ended`.
 *
 * Mutants this must catch: a reader built on session.status; Claude Code's footer words counted on a Codex screen;
 * output moving counted while the screen reads a ready prompt; the sub-flow flag counted as working while a count is
 * read; a terminal tab read.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as S from '../shared/claude-screens'
import { stateChipWords } from '../../../src/renderer/lib/restartControl'

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { signOf, readSign, atWork } = await import('../../../src/renderer/lib/sessionSign')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
composeRendererProviders()

const DOT = String.fromCharCode(0xb7)
const POINTER = String.fromCharCode(0x276f)
const RULE = S.plain(String.fromCharCode(0x2500).repeat(100))
/** The ready prompt with `footer` drawn under its box. */
const readyWith = (...footer: string[]) => [S.plain(`${POINTER} add a hello script`), S.plain(''), RULE, S.plain(POINTER), RULE, ...footer.map(S.plain), S.plain('')]

const P = String.fromCharCode(0x203a)
const plain = (text: string) => ({ text, typed: text })
const CODEX_FOOTER = plain(`  gpt-5.5 medium ${DOT} C:\\dev\\demo`)
const codexScreen = (under: Array<{ text: string; typed: string }> = []) => [plain('  Tip: New Build faster with Codex.'), plain(''), { text: `${P} Ask Codex to do anything`, typed: P }, plain(''), CODEX_FOOTER, ...under]
const SPIN_TITLE = `${String.fromCharCode(0x280b)} work`

const claude = { provider: 'claude' as const }
const codex = { provider: 'codex' as const }
const NONE = { lines: null, title: null, moving: false }

function live(sign: ReturnType<typeof signOf>) {
  if (sign.kind !== 'live') throw new Error(`not a live sign: ${JSON.stringify(sign)}`)
  return sign
}

describe('atWork: the one rule for work a restart or a switch would end', () => {
  it('a turn at work or a background task; an idle, ended, unlisted or unread tab is not at work', () => {
    const sign = (working: boolean, background: number) => ({ kind: 'live' as const, working, background, screen: true })
    expect([sign(true, 0), sign(false, 2), sign(true, 2)].map(atWork)).toEqual([true, true, true])
    expect([sign(false, 0), { kind: 'ended' as const }, { kind: 'none' as const }, undefined].map(atWork)).toEqual([false, false, false, false])
  })
})

describe('signOf: Claude Code', () => {
  it('a turn on its screen is working, with no background task', () => {
    const s = live(signOf(claude, { ...NONE, lines: S.BUSY }))
    expect(s).toMatchObject({ working: true, background: 0, screen: true })
    expect(stateChipWords(s.working, s.background)).toBe('working')
  })

  it('the footer\'s count is the background tasks, said as the Restart warning says them', () => {
    const two = live(signOf(claude, { ...NONE, lines: readyWith('  ? for shortcuts   2 background tasks') }))
    expect(two).toMatchObject({ working: false, background: 2 })
    expect(stateChipWords(two.working, two.background)).toBe('idle + 2 background tasks')
    const one = live(signOf(claude, { ...NONE, lines: readyWith('  ? for shortcuts   1 shell') }))
    expect(stateChipWords(one.working, one.background)).toBe('idle + 1 background task')
  })

  it('a ready prompt with nothing running is idle; output moving does not make it work while the screen reads', () => {
    const s = live(signOf(claude, { ...NONE, lines: S.READY, moving: true }))
    expect(s).toMatchObject({ working: false, background: 0, screen: true })
    expect(stateChipWords(s.working, s.background)).toBe('idle')
  })

  it('a question or a picker (the prompt box is gone) is not working', () => {
    expect(live(signOf(claude, { ...NONE, lines: S.TOOL_QUESTION })).working).toBe(false)
  })

  it('working and a count together say working (the chip\'s own rule)', () => {
    const s = live(signOf(claude, { ...NONE, lines: [...S.BUSY.slice(0, -1), S.plain('  ? for shortcuts   3 background tasks')] }))
    expect(s.working).toBe(true)
    expect(stateChipWords(s.working, s.background)).toBe('working')
  })
})

describe('signOf: Codex', () => {
  it('a turn on its screen or its title spinner is working, and a count is never read', () => {
    expect(live(signOf(codex, { ...NONE, lines: codexScreen(), title: SPIN_TITLE }))).toMatchObject({ working: true, background: 0 })
    expect(live(signOf(codex, { ...NONE, lines: codexScreen([plain('  tab to queue message')]) }))).toMatchObject({ working: true, background: 0 })
    // Claude Code's footer words under Codex's composer are no count of Codex's.
    expect(live(signOf(codex, { ...NONE, lines: codexScreen([plain('  ? for shortcuts   2 background tasks')]) })).background).toBe(0)
  })

  it('a ready composer is idle, with no title or a plain one', () => {
    expect(live(signOf(codex, { ...NONE, lines: codexScreen(), title: null })).working).toBe(false)
    expect(live(signOf(codex, { ...NONE, lines: codexScreen(), title: 'work' })).working).toBe(false)
  })
})

// Round 2 (the check's NIT 9): the Codex descriptor handed its rows on with `as never`, which hid from the type checker
// that its rule took a mutable array of Codex's own rows. The rule now takes a readonly array of them, which the
// descriptor's rows are, and the call is typed (npm run typecheck reads it; this pins that no cast comes back).
describe('signOf: the Codex rule is called as typed, with no cast', () => {
  it('the descriptor hands its rows to codexTurnOnScreen with no cast', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/providers/codex/index.ts'), 'utf8')
    const line = src.split(/\r?\n/).find((l) => /^\s*turnOnScreen:/.test(l))
    expect(line, 'the descriptor gives a turn rule').toBeDefined()
    expect(line).toContain('codexTurnOnScreen(')
    expect(line).not.toMatch(/\bas\s+(never|any|unknown)\b/)
  })

  it('a frozen array of rows is read as given (the rule copies, never writes, the rows it is handed)', () => {
    const rows = Object.freeze(codexScreen([plain('  tab to queue message')]))
    expect(live(signOf(codex, { ...NONE, lines: rows })).working).toBe(true)
  })
})

describe('signOf: where the screen does not read, and what the store holds as running', () => {
  it('no screen: output moving says working, none says idle, and nothing is read of background tasks', () => {
    expect(live(signOf(claude, { ...NONE, moving: true }))).toMatchObject({ working: true, background: 0, screen: false })
    expect(live(signOf(claude, { ...NONE, moving: false }))).toMatchObject({ working: false, background: 0, screen: false })
    expect(live(signOf(codex, { ...NONE, moving: true })).working).toBe(true)
  })

  it('what the store holds as running is the background count, with the screen read or not; it is not a turn', () => {
    expect(live(signOf(claude, { ...NONE, lines: S.READY, running: 3 }))).toMatchObject({ working: false, background: 3 })
    expect(live(signOf(claude, { ...NONE, running: 1 }))).toMatchObject({ working: false, background: 1 })
    expect(live(signOf(claude, { ...NONE, lines: readyWith('  ? for shortcuts   2 background tasks'), running: 0 }))).toMatchObject({ working: false, background: 2 })
  })

  it('a session with no provider is read as the default one', () => {
    expect(live(signOf({}, { ...NONE, lines: S.BUSY })).working).toBe(true)
  })

  it('what stopped at the account\'s limit is taken off the screen\'s count, never under none, and not off what the store holds', () => {
    const lines = readyWith('  ? for shortcuts   6 background tasks')
    const background = (reads: { stopped?: number; running?: number }) => live(signOf(claude, { ...NONE, lines, ...reads })).background
    expect([{}, { stopped: 0 }, { stopped: 5 }, { stopped: 9 }, { stopped: 5, running: 3 }].map(background)).toEqual([6, 6, 1, 0, 3])
    // Shells and monitors it names stopped with nobody's account.
    const shell = { ...NONE, lines: readyWith('  ? for shortcuts   1 shell'), stopped: 5 }
    expect(live(signOf(claude, shell)).background).toBe(1)
  })

  it('a wait for agents left over the prompt is no turn on a tab silent since its account ran out', () => {
    const left = [S.plain(`${POINTER} go on`), S.plain(''), S.plain('Waiting for 2 background agents to finish'), RULE, S.plain(POINTER), RULE, S.plain('  ? for shortcuts'), S.plain('')]
    expect(live(signOf(claude, { ...NONE, lines: left })).working).toBe(true)
    expect(live(signOf(claude, { ...NONE, lines: left, silentAtLimit: true })).working).toBe(false)
    // A status row's hint still says a turn runs, on that row or another.
    const busy = [...left.slice(0, 2), S.plain('Waiting for 2 background agents to finish (esc to interrupt)'), ...left.slice(3)]
    expect(live(signOf(claude, { ...NONE, lines: busy, silentAtLimit: true })).working).toBe(true)
    expect(live(signOf(claude, { ...NONE, lines: S.BUSY, silentAtLimit: true })).working).toBe(true)
  })
})

describe('signOf: tabs that are nothing, or ended', () => {
  it('a Terminal only, transient (sign-in, install) or not-started tab is nothing, whatever its screen says', () => {
    for (const tab of [{ ...claude, shellOnly: true }, { ...claude, transient: true }, { ...claude, neverStarted: true }]) {
      expect(signOf(tab, { ...NONE, lines: S.BUSY, moving: true, running: 2 }), JSON.stringify(tab)).toEqual({ kind: 'none' })
    }
  })

  it('an ended process is ended, and says nothing else', () => {
    expect(signOf({ ...claude, ptyExited: true }, { ...NONE, lines: S.BUSY, moving: true })).toEqual({ kind: 'ended' })
  })
})

describe('readSign: the screen, the activity and what runs as the app has them', () => {
  const unregister: Array<() => void> = []
  beforeEach(() => {
    useActiveStore.setState({ activeIds: new Set(), running: {} })
    useSessionStore.setState({ sessions: [] } as never)
    useTabLinkStore.setState({ links: {} })
  })
  afterEach(() => { for (const u of unregister.splice(0)) u() })

  // Round 2 (the check's MINOR 4; design K3: "Link not up (tabLinkStore): nothing known"). A tab re-attaching to a kept
  // session, restarting, or whose link is off shows what its terminal last drew, not what its session does now: a
  // screen that showed a turn would say working for good, and Tell on it would fail. Nothing of the screen is read.
  it.each(['off', 'attaching', 'restarting'] as const)('a tab whose link is %s reads as nothing known: no screen, no count, output moving only', (state) => {
    unregister.push(registerScreenReader('lk', () => [...S.BUSY.slice(0, -1), S.plain('  ? for shortcuts   3 background tasks')]))
    expect(live(readSign({ id: 'lk', ...claude })), 'the control: the link up reads the screen').toMatchObject({ working: true, background: 3, screen: true })
    useTabLinkStore.getState().set('lk', state)
    useActiveStore.setState({ activeIds: new Set(), running: {} })
    expect(readSign({ id: 'lk', ...claude }), 'nothing of the screen is read').toEqual({ kind: 'live', working: false, background: 0, screen: false })
    useActiveStore.setState({ activeIds: new Set(['lk']) })
    expect(readSign({ id: 'lk', ...claude })).toEqual({ kind: 'live', working: true, background: 0, screen: false })
    useTabLinkStore.getState().set('lk', null)
    expect(live(readSign({ id: 'lk', ...claude }))).toMatchObject({ working: true, background: 3, screen: true })
  })

  // Round 2 (the check's NIT 7; the design: "A read of 'no screen' keeps the last sign"). A hidden tab read between a
  // batch's hand-over and its parse answers no screen; without the last sign its chip would flip to output moving
  // (working, or idle) for a moment, the footer's tint with it.
  it('a read that gets no screen keeps the last sign that read one; a link not up, or a screen back, is read as it is', () => {
    let rows: unknown = readyWith('  ? for shortcuts   2 background tasks')
    unregister.push(registerScreenReader('pv', () => rows as never))
    const first = readSign({ id: 'pv', ...claude })
    expect(first).toEqual({ kind: 'live', working: false, background: 2, screen: true })
    rows = null
    useActiveStore.setState({ activeIds: new Set(['pv']) })
    expect(readSign({ id: 'pv', ...claude }, { prev: first }), 'kept: the same sign').toBe(first)
    rows = []
    expect(readSign({ id: 'pv', ...claude }, { prev: first }), 'an empty screen is no screen too').toBe(first)
    rows = null
    // With no last sign, or one that read no screen itself, output moving says it, as before.
    const moving = readSign({ id: 'pv', ...claude })
    expect(moving).toEqual({ kind: 'live', working: true, background: 0, screen: false })
    useActiveStore.setState({ activeIds: new Set() })
    expect(readSign({ id: 'pv', ...claude }, { prev: moving })).toEqual({ kind: 'live', working: false, background: 0, screen: false })
    // A link that is not up is never covered by the last sign (MINOR 4).
    useTabLinkStore.getState().set('pv', 'attaching')
    expect(readSign({ id: 'pv', ...claude }, { prev: first })).toEqual({ kind: 'live', working: false, background: 0, screen: false })
    useTabLinkStore.getState().set('pv', null)
    // An ended process is ended, whatever the last sign.
    expect(readSign({ id: 'pv', ...claude, ptyExited: true }, { prev: first })).toEqual({ kind: 'ended' })
    // The screen back: what it reads now.
    rows = S.READY
    expect(readSign({ id: 'pv', ...claude }, { prev: first })).toEqual({ kind: 'live', working: false, background: 0, screen: true })
  })

  // Round 2 (the check's NIT 8): the Restart warning reads its tab's screen once a pass and hands the rows to both of
  // its readers (the update notice and this sign).
  it('takes the screen its caller has just read and reads none itself; the link and the last sign rules still hold', () => {
    let reads = 0
    unregister.push(registerScreenReader('given', () => { reads++; return S.READY }))
    expect(readSign({ id: 'given', ...claude }, { lines: S.BUSY })).toEqual({ kind: 'live', working: true, background: 0, screen: true })
    const prev = readSign({ id: 'given', ...claude }, { lines: readyWith('  ? for shortcuts   2 background tasks') })
    expect(prev).toEqual({ kind: 'live', working: false, background: 2, screen: true })
    expect(readSign({ id: 'given', ...claude }, { lines: null, prev }), 'given no screen: the last sign').toBe(prev)
    useTabLinkStore.getState().set('given', 'off')
    expect(readSign({ id: 'given', ...claude }, { lines: S.BUSY, prev }), 'a link not up reads nothing given either').toEqual({ kind: 'live', working: false, background: 0, screen: false })
    expect(reads, 'the reader was never asked').toBe(0)
  })

  it('another tab\'s link does not change this one\'s read', () => {
    unregister.push(registerScreenReader('mine', () => S.BUSY))
    useTabLinkStore.getState().set('theirs', 'off')
    expect(live(readSign({ id: 'mine', ...claude }))).toMatchObject({ working: true, screen: true })
  })

  it('reads the tab\'s own registered screen, and its title', () => {
    unregister.push(registerScreenReader('t1', () => codexScreen(), () => SPIN_TITLE))
    expect(live(readSign({ id: 't1', ...codex }))).toMatchObject({ working: true })
    unregister.push(registerScreenReader('t2', () => S.BUSY))
    expect(live(readSign({ id: 't2', ...claude }))).toMatchObject({ working: true })
    unregister.push(registerScreenReader('t3', () => readyWith('  ? for shortcuts   2 background tasks')))
    expect(live(readSign({ id: 't3', ...claude }))).toMatchObject({ working: false, background: 2 })
  })

  it('a tab with no screen reads from the activity store: output moving, and what runs', () => {
    expect(live(readSign({ id: 'nv', ...claude })).working).toBe(false)
    useActiveStore.setState({ activeIds: new Set(['nv']) })
    expect(live(readSign({ id: 'nv', ...claude })).working).toBe(true)
    useActiveStore.setState({ activeIds: new Set(), running: { nv: { agents: 1, shells: 0, watchers: 0 } } })
    expect(live(readSign({ id: 'nv', ...claude }))).toMatchObject({ working: false, background: 1 })
  })

  it('session.status "working" alone is NOT working (nothing in the app writes it)', () => {
    useSessionStore.setState({ sessions: [{ id: 'st', status: 'working', provider: 'claude' }] } as never)
    unregister.push(registerScreenReader('st', () => S.READY))
    expect(live(readSign({ id: 'st', ...claude, status: 'working' } as never)).working).toBe(false)
    useSessionStore.setState({ sessions: [{ id: 'st2', status: 'working', provider: 'claude' }] } as never)
    expect(live(readSign({ id: 'st2', ...claude, status: 'working' } as never)).working).toBe(false)
  })

  it('a screen reader that throws reads as no screen', () => {
    unregister.push(registerScreenReader('bad', () => { throw new Error('gone') }))
    expect(live(readSign({ id: 'bad', ...claude }))).toMatchObject({ working: false, screen: false })
  })

  it('reads a hidden tab quietly: its queued output stays queued (the poll never stops the tab\'s batching), where an ordinary read would write it', async () => {
    const { createHiddenOutputQueue } = await import('../../../src/renderer/components/terminal/hiddenOutputQueue')
    const writes: string[] = []
    const q = createHiddenOutputQueue({ write: (c) => { writes.push(c) }, isVisible: () => false })
    q.push('a')
    unregister.push(registerScreenReader('q', () => (q.prepareScreenRead().behind ? null : S.READY)))
    expect(live(readSign({ id: 'q', ...claude }))).toMatchObject({ working: false, screen: true })
    expect(writes, 'the sign read the tab as xterm has it and wrote nothing of its queue').toEqual([])
    // The control: an ordinary read of the same tab flushes the queue.
    q.prepareScreenRead()
    expect(writes).toEqual(['a'])
    q.dispose()
  })

  // Recheck 2 (MINOR 1). TerminalView registers a title reader that calls prepareScreenRead too, so the sign's title
  // read, made outside the quiet scope, wrote a hidden tab's queue and opened its 3 s live window: the dialog (a read
  // every 3 s, and on each activity change) kept every hidden agent tab from batching while it was open. The screen
  // and the title are read in ONE quiet scope.
  it('reads a hidden tab\'s title quietly too, registered the way TerminalView registers it: its queue stays queued and no live window opens', async () => {
    const { createHiddenOutputQueue } = await import('../../../src/renderer/components/terminal/hiddenOutputQueue')
    const writes: string[] = []
    const q = createHiddenOutputQueue({ write: (c) => { writes.push(c) }, isVisible: () => false })
    q.push('a')
    unregister.push(registerScreenReader(
      'qt',
      () => (q.prepareScreenRead().behind ? null : S.READY),
      () => (q.prepareScreenRead().behind ? null : 'a title'),
    ))
    expect(live(readSign({ id: 'qt', ...claude }))).toMatchObject({ working: false, screen: true })
    expect(writes, 'neither the screen read nor the title read wrote the queue').toEqual([])
    // No live window was opened either: a chunk pushed now is queued, not written at once.
    q.push('b')
    expect(writes, 'a chunk after the sign is still batched').toEqual([])
    // The control: an ordinary read (not quiet) of the same tab writes the queue.
    q.prepareScreenRead()
    expect(writes).toEqual(['ab'])
    q.dispose()
  })

  // Recheck 2 (MINOR 1, the second probe): a hidden Codex tab streaming a reply has output queued and a spinner in its
  // title, and a composer on screen with no busy row. The title read outside the quiet scope flushed the queue, found a
  // batch xterm had not parsed and answered no title: the first read said idle. In the quiet scope it says working.
  it('a hidden Codex tab with output queued and a spinner title reads working on its first read', async () => {
    const { createHiddenOutputQueue } = await import('../../../src/renderer/components/terminal/hiddenOutputQueue')
    const writes: string[] = []
    const q = createHiddenOutputQueue({ write: (c) => { writes.push(c) }, isVisible: () => false })
    q.push('streamed reply')
    unregister.push(registerScreenReader(
      'cx',
      () => (q.prepareScreenRead().behind ? null : codexScreen()),
      () => (q.prepareScreenRead().behind ? null : SPIN_TITLE),
    ))
    expect(live(readSign({ id: 'cx', ...codex })), 'on the first read').toMatchObject({ working: true, background: 0, screen: true })
    expect(writes, 'and the queue was left alone').toEqual([])
    q.dispose()
  })
})
