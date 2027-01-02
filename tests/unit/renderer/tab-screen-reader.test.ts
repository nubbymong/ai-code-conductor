// @vitest-environment jsdom
/**
 * 2.1.3-beta.44 (UNI44 PR 3): one reader for the screen of every open tab whose harness says something only there. A
 * Codex tab says its model, level and Plan mode on its footer, and what it keeps running on its own line above the
 * composer: both are read for a hidden tab too, off the screen the window already keeps for it.
 *  - a hidden tab says a new model within ten seconds of drawing it;
 *  - a hidden tab is read after its output came to rest, at most once in ten seconds;
 *  - nothing is read while no output came;
 *  - the tab on show is read as it prints, at most once a second (its status line calls it);
 *  - what runs, read off the screen, keeps the session working until the screen says it no more.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ScreenLine } from '../../../src/shared/codex-screen'
import type { HookEventSignal } from '../../../src/shared/hook-types'

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { useActiveStore, setupActiveListeners, teardownActiveListeners, readShownTab, CHECK_EVERY_MS, HIDDEN_READ_MS, SCREEN_REST_MS, AGENT_LOST_MS } =
  await import('../../../src/renderer/stores/activeStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useReachStore } = await import('../../../src/renderer/stores/reachStore')
const { EMPTY_REACH_VIEW } = await import('../../../src/shared/reach-view')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
composeRendererProviders()

const DOT = String.fromCharCode(0xb7)
const P = String.fromCharCode(0x203a)
const BULLET = String.fromCharCode(0x2022)

const plain = (text: string): ScreenLine => ({ text, typed: text.trimEnd(), width: 100, end: text.trimEnd().length })
const dim = (text: string): ScreenLine => ({ text, typed: '', width: 100, end: text.length })
/** A Codex screen at its prompt: the model on its footer, and the background terminals it keeps, where it names any. */
const codex = (model = 'gpt-5.5', level = 'medium', terminals = 0): ScreenLine[] => [
  plain(`${BULLET} Done.`),
  ...(terminals ? [dim(`  ${terminals} background terminal${terminals === 1 ? '' : 's'} running ${DOT} /ps to view ${DOT} /stop to close`)] : []),
  plain(''),
  { text: `${P} Ask Codex to do anything`, typed: P, width: 100, end: 26 },
  plain(`  ${model} ${level} ${DOT} C:\\dev\\demo`),
]

const tab = (id: string, provider = 'codex') => ({ id, provider, sessionType: 'local', label: id, color: '#89b4fa', status: 'idle', createdAt: 1, contextPercent: 10 })

const dataCallbacks = new Map<string, (d: string) => void>()
const hookCallbacks = new Set<(e: HookEventSignal) => void>()
const screens = new Map<string, ScreenLine[]>()
const reads = new Map<string, number>()
let unregister: Array<() => void> = []

function open(ids: string[], provider = 'codex'): void {
  useSessionStore.setState({ sessions: ids.map((id) => tab(id, provider)) as never })
  for (const id of ids) unregister.push(registerScreenReader(id, () => { reads.set(id, (reads.get(id) ?? 0) + 1); return screens.get(id) ?? null }))
  setupActiveListeners()
}
const print = (id: string, screen?: ScreenLine[]): void => {
  if (screen) screens.set(id, screen)
  dataCallbacks.get(id)!('x')
}
const footer = (id: string) => useSessionStore.getState().sessions.find((s) => s.id === id)?.codexFooter
const running = (id: string) => useActiveStore.getState().running[id]
const readsOf = (id: string): number => reads.get(id) ?? 0

beforeEach(() => {
  dataCallbacks.clear()
  hookCallbacks.clear()
  screens.clear()
  reads.clear()
  ;(window as any).electronAPI = {
    pty: { onData: vi.fn((id: string, cb: (d: string) => void) => { dataCallbacks.set(id, cb); return () => { dataCallbacks.delete(id) } }) },
    hooks: { onEvent: (cb: any) => { hookCallbacks.add(cb); return () => { hookCallbacks.delete(cb) } } },
  }
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  useTabLinkStore.setState({ links: {}, nothing: {} })
  useReachStore.setState({ view: EMPTY_REACH_VIEW })
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
})
afterEach(() => {
  teardownActiveListeners()
  for (const off of unregister.splice(0)) off()
  vi.useRealTimers()
})

describe('a hidden tab', () => {
  it('says a model changed in it within ten seconds', () => {
    open(['a'])
    print('a', codex('gpt-5.5', 'medium'))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(footer('a')).toEqual({ model: 'gpt-5.5', level: 'medium', planMode: false })
    vi.advanceTimersByTime(60_000)
    print('a', codex('gpt-6-astra', 'high'))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(footer('a')).toEqual({ model: 'gpt-6-astra', level: 'high', planMode: false })
  })

  it('says it within ten seconds whenever in the ten it was drawn', () => {
    for (const offset of [0, 500, 1000, 4000, 8600, 9000, 9500, 9999]) {
      open(['a'])
      print('a', codex('gpt-5.5', 'medium'))
      vi.advanceTimersByTime(HIDDEN_READ_MS * 2 + offset)
      print('a', codex('gpt-6-astra', 'high'))
      vi.advanceTimersByTime(HIDDEN_READ_MS)
      expect(footer('a')?.model, `drawn ${offset} ms on`).toBe('gpt-6-astra')
      teardownActiveListeners()
      for (const off of unregister.splice(0)) off()
      screens.clear()
    }
  })

  it('is not read until its output has come to rest', () => {
    open(['a'])
    for (let t = 0; t < 30_000; t += 500) { print('a', codex()); vi.advanceTimersByTime(500) }
    expect(readsOf('a')).toBe(0)
    vi.advanceTimersByTime(CHECK_EVERY_MS + SCREEN_REST_MS)
    expect(readsOf('a')).toBe(1)
    expect(footer('a')?.model).toBe('gpt-5.5')
  })

  it('is read at most once in ten seconds, and nothing while no output comes', () => {
    open(['a'])
    for (let t = 0; t < 60_000; t += 3000) { print('a', codex()); vi.advanceTimersByTime(3000) }
    expect(readsOf('a')).toBeLessThanOrEqual(6)
    expect(readsOf('a')).toBeGreaterThanOrEqual(4)
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    const after = readsOf('a')
    vi.advanceTimersByTime(600_000)
    expect(readsOf('a')).toBe(after)
  })

  it('twelve quiet tabs cost no read, and twelve busy ones at most six each, in a minute', () => {
    const quiet = Array.from({ length: 12 }, (_, i) => `q${i}`)
    const busy = Array.from({ length: 12 }, (_, i) => `b${i}`)
    open([...quiet, ...busy])
    for (let t = 0; t < 60_000; t += 3000) { for (const id of busy) print(id, codex()); vi.advanceTimersByTime(3000) }
    expect(quiet.reduce((n, id) => n + readsOf(id), 0)).toBe(0)
    for (const id of busy) expect(readsOf(id), id).toBeLessThanOrEqual(6)
    expect(busy.reduce((n, id) => n + readsOf(id), 0)).toBeGreaterThanOrEqual(48)
  })

  it('a tab whose link is off, or that ended, is not read', () => {
    open(['a', 'b'])
    useTabLinkStore.getState().set('a', 'off')
    useSessionStore.setState({ sessions: [tab('a'), { ...tab('b'), ptyExited: true }] as never })
    print('a', codex())
    print('b', codex())
    vi.advanceTimersByTime(HIDDEN_READ_MS * 3)
    expect([readsOf('a'), readsOf('b')]).toEqual([0, 0])
  })

  it('a plain terminal, whose card says nothing of what runs, is not read for it', () => {
    useSessionStore.setState({ sessions: [{ ...tab('c', 'claude'), shellOnly: true }] as never })
    unregister.push(registerScreenReader('c', () => { reads.set('c', (reads.get('c') ?? 0) + 1); return screens.get('c') ?? null }))
    setupActiveListeners()
    print('c', codex())
    vi.advanceTimersByTime(HIDDEN_READ_MS * 3)
    expect(readsOf('c')).toBe(0)
  })
})

describe('the tab on show', () => {
  it('is read as it prints, and not at all while it prints nothing', () => {
    open(['a'])
    print('a', codex())
    readShownTab('a')
    expect(footer('a')?.model).toBe('gpt-5.5')
    for (let i = 0; i < 30; i++) { readShownTab('a'); vi.advanceTimersByTime(1000) }
    expect(readsOf('a')).toBe(1)
    print('a', codex('gpt-6-astra', 'high'))
    readShownTab('a')
    expect(footer('a')?.model).toBe('gpt-6-astra')
    expect(readsOf('a')).toBe(2)
  })
})

describe('a read that got no screen loses nothing', () => {
  it('a hidden tab is tried once more ten seconds on, with no more output', () => {
    open(['a'])
    print('a')
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(footer('a')).toBeUndefined()
    screens.set('a', codex('gpt-6-astra', 'high'))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(footer('a')?.model).toBe('gpt-6-astra')
  })

  it('the tab on show is read again as its status line calls, until a screen is there', () => {
    open(['a'])
    print('a')
    readShownTab('a')
    expect(footer('a')).toBeUndefined()
    screens.set('a', codex('gpt-6-astra', 'high'))
    readShownTab('a')
    expect(footer('a')?.model).toBe('gpt-6-astra')
  })

  it.each([
    ['its link is up again', () => useTabLinkStore.getState().set('a', 'off'), () => useTabLinkStore.getState().set('a', null)],
    ['its machine is reached again', () => useReachStore.setState({ view: { ...EMPTY_REACH_VIEW, waiting: ['a'] } }), () => useReachStore.setState({ view: EMPTY_REACH_VIEW })],
  ])('a hidden tab is read once %s, with no more output', (_when, away, back) => {
    open(['a'])
    print('a', codex('gpt-5.5', 'medium', 2))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(running('a')).toEqual({ agents: 0, shells: 2, watchers: 0 })
    away()
    print('a', codex('gpt-6-astra', 'high', 0))
    vi.advanceTimersByTime(HIDDEN_READ_MS * 6)
    back()
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(footer('a')?.model).toBe('gpt-6-astra')
    expect(running('a')).toBeUndefined()
  })
})

describe('what runs, read off the screen', () => {
  it('keeps the session working while the screen names it, and no end of a turn clears it', () => {
    open(['a'])
    print('a', codex('gpt-5.5', 'medium', 2))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(running('a')).toEqual({ agents: 0, shells: 2, watchers: 0 })
    for (const cb of hookCallbacks) cb({ sessionId: 'a', event: 'Stop', ts: Date.now() })
    expect(running('a')).toEqual({ agents: 0, shells: 2, watchers: 0 })
    vi.advanceTimersByTime(600_000)
    expect(running('a')).toEqual({ agents: 0, shells: 2, watchers: 0 })
    print('a', codex('gpt-5.5', 'medium', 0))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(running('a')).toBeUndefined()
  })

  it('is kept while the screen cannot say, and goes with the run', () => {
    open(['a'])
    print('a', codex('gpt-5.5', 'medium', 1))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(running('a')).toEqual({ agents: 0, shells: 1, watchers: 0 })
    print('a', [plain('Allow this command?'), plain(`${P} 1. Yes`), plain('  2. No')])
    vi.advanceTimersByTime(HIDDEN_READ_MS * 2)
    expect(running('a'), 'no composer on it').toEqual({ agents: 0, shells: 1, watchers: 0 })
    useSessionStore.setState({ sessions: [{ ...tab('a'), createdAt: 2 }] as never })
    expect(running('a'), 'a new run').toBeUndefined()
  })

  it('is gone at once when the session ends', () => {
    open(['a'])
    print('a', codex('gpt-5.5', 'medium', 1))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    useSessionStore.setState({ sessions: [{ ...tab('a'), ptyExited: true }] as never })
    expect(running('a')).toBeUndefined()
  })
})

describe('a count read off the screen of a program that is gone', () => {
  const SHELL = [plain('Killed'), plain('demo@box:~/shop$ ')]
  function holding(): void {
    open(['a'])
    print('a', codex('gpt-5.5', 'medium', 1))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    expect(running('a')).toEqual({ agents: 0, shells: 1, watchers: 0 })
  }

  it('goes once no composer is on the screen and nothing was heard for the time a lost agent has', () => {
    holding()
    print('a', SHELL)
    vi.advanceTimersByTime(AGENT_LOST_MS - CHECK_EVERY_MS)
    expect(running('a')).toEqual({ agents: 0, shells: 1, watchers: 0 })
    vi.advanceTimersByTime(CHECK_EVERY_MS * 3)
    expect(running('a')).toBeUndefined()
  })

  it('a silent composer keeps it, and the silent tab is read once for that, while another tab keeps the check going', () => {
    open(['a', 'b'])
    print('a', codex('gpt-5.5', 'medium', 1))
    vi.advanceTimersByTime(HIDDEN_READ_MS)
    const before = readsOf('a')
    for (let t = 0; t < AGENT_LOST_MS * 3; t += 30_000) { print('b', codex()); vi.advanceTimersByTime(30_000) }
    expect(running('a')).toEqual({ agents: 0, shells: 1, watchers: 0 })
    expect(readsOf('a') - before).toBe(1)
  })
})

describe('what an assistant calls what it keeps running', () => {
  it('Codex calls a shell a background terminal, and Claude Code a shell', async () => {
    const { tryGetRendererProvider } = await import('../../../src/renderer/providers/core')
    expect(tryGetRendererProvider('codex')?.shellCalled).toBe('background terminal')
    expect(tryGetRendererProvider('claude')?.shellCalled).toBeUndefined()
  })
})
