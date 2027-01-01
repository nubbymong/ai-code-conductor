// @vitest-environment jsdom
/**
 * P3.8 (row 61): a Codex tab's status strip carries the controls a Claude tab's
 * does, Compact among them, and Compact runs Codex's own /compact (P3.1: the
 * command exists on 0.153.4 and 0.155.1).
 *
 * 2.1.3-beta.42 (#853): main types it, on this computer and on another machine
 * alike (pty:submitCommand), by the one rule that decides whether Codex may be
 * typed into (src/main/providers/codex/composer-submit.ts; a turn, a prompt of
 * Codex's or text at the prompt are held there, proven by the composer-submit
 * tests). The window writes nothing itself, says main's answer when it was not
 * sent, and only on the tab it was pressed on. App renders ONE strip,
 * re-pointed at whichever tab is shown. Claude's Compact keeps its one write,
 * `/compact` and its Enter, typed only at Claude Code's ready prompt.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../../src/renderer/providers/compose-at-load'
import * as S from './codex-composer-screens'
import { READY as CLAUDE_READY } from '../shared/claude-screens'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const settingsState: any = { settings: {} }
const restartState = vi.hoisted(() => ({ restart: vi.fn() }))

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(sessionState), { getState: () => sessionState }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))
vi.mock('../../../src/renderer/hooks/useCodexReviewUsage', () => ({ useCodexReviewUsage: () => null }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: restartState.restart }), restartSessionNow: (...a: unknown[]) => restartState.restart(...a) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip, CODEX_NOTE_MS } = await import('../../../src/renderer/components/SessionStatusStrip')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')

let container: HTMLDivElement
let root: Root
let write: ReturnType<typeof vi.fn>
let submitCommand: ReturnType<typeof vi.fn>
/** Main's answer to the latest press. */
let answer: (r: unknown) => void
/** Each session's live screen, as its terminal would report it. */
const screens = new Map<string, typeof S.READY>()
const unregister: Array<() => void> = []

const codex = (over: Record<string, unknown> = {}) => ({ id: 's1', provider: 'codex', createdAt: 1000, contextPercent: 10, ...over })
const render = (id = 's1') => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: id })) })
const button = (title: string) => container.querySelector(`[title="${title}"]`) as HTMLButtonElement | null
const note = () => container.querySelector('[data-testid="codex-command-note"]')?.textContent ?? null
const writes = () => write.mock.calls.map((c) => [c[0], c[1]])
/** A live terminal for `id`: its screen, and a spawn token for its PTY. */
const live = (id: string, screen: typeof S.READY) => {
  screens.set(id, screen)
  unregister.push(registerScreenReader(id, () => screens.get(id) ?? null))
  markSpawned(id)
}

beforeEach(() => {
  vi.useFakeTimers()
  write = vi.fn()
  submitCommand = vi.fn(() => new Promise((resolve) => { answer = resolve }))
  ;(globalThis as any).window.electronAPI = { pty: { write, submitCommand } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  sessionState.sessions = [codex()]
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  restartState.restart.mockClear()
  screens.clear()
  live('s1', S.READY)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  for (const off of unregister.splice(0)) off()
  clearSpawned('s1')
  clearSpawned('s2')
  vi.useRealTimers()
})

describe('a Codex tab has the strip controls (row 61)', () => {
  it('shows Compact and Restart', () => {
    render()
    expect(button('Compact the conversation')).not.toBeNull()
    expect(button('Restart session')).not.toBeNull()
  })

  it('keeps them with the status line switched off, as a Claude tab does', () => {
    settingsState.settings.statusLineEnabled = false
    render()
    expect(container.textContent).not.toContain('10%')
    expect(button('Compact the conversation')).not.toBeNull()
    expect(button('Restart session')).not.toBeNull()
  })

  // 2.1.3-beta.34 (Restart session v2): the one Restart, its warning first.
  it('Restart opens the warning, and its Restart restarts the session', async () => {
    render()
    act(() => { button('Restart session')!.click() })
    expect(restartState.restart).not.toHaveBeenCalled()
    const go = document.body.querySelector('[data-testid="restart-warning-restart"]') as HTMLButtonElement
    await act(async () => { go.click(); await Promise.resolve() })
    expect(restartState.restart).toHaveBeenCalledTimes(1)
  })
})

// 2.1.3-beta.42 (#853): main types /compact for every Codex tab, here and on a machine alike.
const onMachine = (over: Record<string, unknown> = {}) => codex({ sessionType: 'ssh', sshConfig: { host: 'example.test', username: 'dev' }, ...over })
const PLACES = [['on this computer', codex], ['on another machine', onMachine]] as const

describe.each(PLACES)("Compact on a Codex tab %s runs Codex's own /compact through main", (_where, tab) => {
  beforeEach(() => { sessionState.sessions = [tab()] })
  /** Main's answer, and the promise turns that carry it to the strip. */
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
  const settle = async (r: unknown) => { await act(async () => { answer(r); await flush() }) }
  const press = () => act(() => { button('Compact the conversation')!.click() })

  it("asks main and writes nothing itself, whatever this window's copy of the screen shows", async () => {
    screens.set('s1', S.TRUST)
    render()
    press()
    expect(submitCommand.mock.calls).toEqual([[{ sessionId: 's1', command: '/compact' }]])
    await settle({ delivered: true })
    act(() => { vi.advanceTimersByTime(CODEX_NOTE_MS) })
    expect(writes()).toEqual([])
    expect(note()).toBeNull()
  })

  it('says why when main did not send it, for a moment: in a turn, that Codex is working', async () => {
    // The pill is narrow: a short state, the longer words on hover.
    for (const [result, said, more] of [
      [{ delivered: false, reason: 'busy-timeout', why: 'working' }, 'Codex is working', 'Codex is working'],
      [{ delivered: false, reason: 'busy-timeout', why: 'text-at-prompt' }, 'Text at the prompt', 'Text at the prompt: send or clear it'],
      [{ delivered: false, reason: 'busy-timeout', why: 'list' }, 'A list is open', 'A list is open: close it first'],
      [{ delivered: false, reason: 'busy-timeout', why: 'starting' }, 'Starting', 'Codex is still starting'],
      [{ delivered: false, reason: 'prompt-on-screen' }, 'Question on screen', 'A question is open: answer it first'],
    ] as const) {
      render()
      press()
      await settle(result)
      expect(note()).toBe(said)
      expect(container.querySelector('[data-testid="codex-command-note"]')!.getAttribute('title')).toBe(more)
      act(() => { vi.advanceTimersByTime(CODEX_NOTE_MS) })
      expect(note()).toBeNull()
    }
    expect(writes()).toEqual([])
  })

  // Mutant: leave the last press's note up while main is on the next one.
  it('a new press takes the last one\'s note down before its own answer comes', async () => {
    render()
    press()
    await settle({ delivered: false, reason: 'busy-timeout', why: 'working' })
    expect(note()).toBe('Codex is working')
    press()
    const beforeItsAnswer = note()
    // Answered before the check, so no press is left on its way for the next.
    await settle({ delivered: true })
    expect(beforeItsAnswer).toBeNull()
  })

  it('a second press while main is on it asks nothing more, and says so', async () => {
    render()
    press()
    await act(async () => { button('Compact the conversation')!.click(); await flush() })
    expect(submitCommand).toHaveBeenCalledTimes(1)
    expect(note()).toMatch(/already on its way/)
    await settle({ delivered: true })
    press()
    expect(submitCommand).toHaveBeenCalledTimes(2)
    // Its answer, so no press of this test is left on its way for the next.
    await settle({ delivered: true })
  })

  it('pressed right after a tab switch, with no other draw between, its answer is still said', async () => {
    live('s2', S.READY)
    sessionState.sessions = [tab(), tab({ id: 's2' })]
    render('s1')
    render('s2')
    press()
    await settle({ delivered: false, reason: 'busy-timeout', why: 'working' })
    expect(submitCommand.mock.calls).toEqual([[{ sessionId: 's2', command: '/compact' }]])
    expect(note()).toBe('Codex is working')
  })

  it("main's answer for a tab no longer shown is not said on the tab shown now", async () => {
    live('s2', S.READY)
    sessionState.sessions = [tab(), tab({ id: 's2' })]
    render('s1')
    press()
    expect(submitCommand).toHaveBeenCalledTimes(1)
    render('s2')
    await settle({ delivered: false, reason: 'busy-timeout' })
    expect(note()).toBeNull()
  })
})

describe("Claude's Compact keeps its one write", () => {
  // Typed only at Claude Code's own ready prompt (src/shared/claude-screen.ts;
  // its screens are covered in session-status-strip-claude-compact.test.tsx).
  it("one write, /compact and its Enter, at Claude Code's ready prompt", () => {
    sessionState.sessions = [{ id: 's1', provider: 'claude', createdAt: 1000, contextPercent: 10 }]
    screens.set('s1', CLAUDE_READY)
    render()
    act(() => { button('Compact the conversation')!.click() })
    act(() => { vi.advanceTimersByTime(1_000) })
    expect(writes()).toEqual([['s1', '/compact\r']])
    expect(submitCommand).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(60_000) })
  })
})
