// @vitest-environment jsdom
/**
 * The status strip's Model and Effort controls (2.1.3-beta.38, lane PICKM38).
 *
 * Step 1, today's pins, green on the lane's base before any source line: the
 * Claude Code Model pill's one menu as it is drawn (its 27 rows: 5 alias rows,
 * 16 pinned versions in 4 groups, 6 effort levels, a level the model does not
 * run greyed) and the exact text each press hands to typeAtClaudePrompt, the
 * level kept on the session only when it was typed. The lane keeps every sent
 * text byte for byte (test B): the table below is what the new controls must
 * send for the same value.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [], updateSession: vi.fn() }
const settingsState: any = { settings: {} }
/** What each press hands to typeAtClaudePrompt, and whether it was typed. */
const typed = vi.hoisted(() => ({ lines: [] as Array<[string, string]>, answer: { typed: true } as { typed: boolean; reason?: string } }))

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
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {} }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/lib/claudePrompt', async (orig) => ({
  ...(await orig<typeof import('../../../src/renderer/lib/claudePrompt')>()),
  typeAtClaudePrompt: (sessionId: string, line: string) => { typed.lines.push([sessionId, line]); return { ...typed.answer } },
}))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')

let container: HTMLDivElement
let root: Root

const claude = (over: Record<string, unknown> = {}) => ({
  id: 's1', provider: 'claude', createdAt: 1000, contextPercent: 10, model: 'claude-opus-4-8', modelName: 'Opus 4.8', ...over,
})
const render = (id = 's1') => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: id })) })
const button = (title: string) => container.querySelector(`[title="${title}"]`) as HTMLButtonElement | null
const menu = () => document.querySelector('[data-testid="model-menu"]')
/** The rows of the open menu, in order: label, then off (refused) and on (ticked). */
const rows = () => Array.from(menu()?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? []).map((b) =>
  [b.querySelector('.svc-mi-l')?.textContent ?? '', b.getAttribute('aria-disabled') === 'true' ? 'off' : null, b.getAttribute('aria-checked') === 'true' ? 'on' : null].filter(Boolean).join(' '))
/** Open the menu and press the row that carries `value`. */
const press = (value: string) => {
  act(() => { button('Model')!.click() })
  const row = menu()?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(value)}"]`)
  expect(row, `a row for ${value}`).toBeTruthy()
  act(() => { row!.click() })
}

/** Today's sends, byte for byte, in the menu's order: the 5 alias rows, the
 *  16 pinned versions (the Opus, Fable, Sonnet and Haiku groups), the 6
 *  effort levels. */
const TODAY_SENT: ReadonlyArray<readonly [string, string]> = [
  ['opus', '/model opus\n'], ['opus[1m]', '/model opus[1m]\n'], ['fable', '/model fable\n'], ['sonnet', '/model sonnet\n'], ['haiku', '/model haiku\n'],
  ['claude-opus-5-5', '/model claude-opus-5-5\n'], ['claude-opus-5', '/model claude-opus-5\n'], ['claude-opus-4-8-fast', '/model claude-opus-4-8-fast\n'],
  ['claude-opus-4-8', '/model claude-opus-4-8\n'], ['claude-opus-4-7', '/model claude-opus-4-7\n'], ['claude-opus-4-6', '/model claude-opus-4-6\n'],
  ['claude-opus-4-5', '/model claude-opus-4-5\n'],
  ['claude-fable-5-2', '/model claude-fable-5-2\n'], ['claude-fable-5-1', '/model claude-fable-5-1\n'], ['claude-fable-5', '/model claude-fable-5\n'],
  ['claude-sonnet-5-5', '/model claude-sonnet-5-5\n'], ['claude-sonnet-5', '/model claude-sonnet-5\n'], ['claude-sonnet-4-6', '/model claude-sonnet-4-6\n'],
  ['claude-sonnet-4-5', '/model claude-sonnet-4-5\n'],
  ['claude-haiku-5-5', '/model claude-haiku-5-5\n'], ['claude-haiku-4-5', '/model claude-haiku-4-5\n'],
  ['low', '/effort low\n'], ['medium', '/effort medium\n'], ['high', '/effort high\n'], ['xhigh', '/effort xhigh\n'], ['max', '/effort max\n'], ['ultracode', '/effort ultracode\n'],
]
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])

beforeEach(() => {
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  sessionState.sessions = [claude()]
  sessionState.updateSession = vi.fn()
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11, showEffort: true }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  typed.lines = []
  typed.answer = { typed: true }
})
afterEach(() => {
  act(() => { vi.advanceTimersByTime(60_000) })
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

describe("today's Claude Code Model pill (step 1 pins, on the lane's base)", () => {
  it('draws 27 rows: 5 alias rows, 16 pinned versions, 6 levels, a level Opus 4.5 does not run refused', () => {
    sessionState.sessions = [claude({ model: 'claude-opus-4-5', modelName: 'Opus 4.5' })]
    render()
    act(() => { button('Model')!.click() })
    expect(rows()).toEqual([
      'Opus', 'Opus 1M', 'Fable', 'Sonnet', 'Haiku',
      'Opus 5.5', 'Opus 5', 'Opus 4.8 Fast', 'Opus 4.8', 'Opus 4.7', 'Opus 4.6', 'Opus 4.5 on',
      'Fable 5.2', 'Fable 5.1', 'Fable 5',
      'Sonnet 5.5', 'Sonnet 5', 'Sonnet 4.6', 'Sonnet 4.5',
      'Haiku 5.5', 'Haiku 4.5',
      'Low', 'Medium', 'High', 'Extra high off', 'Max off', 'Ultracode off',
    ])
  })

  it('every row pressed once hands typeAtClaudePrompt its line, byte for byte; a level is kept only when typed', () => {
    render()
    for (const [value] of TODAY_SENT) {
      press(value)
      act(() => { vi.advanceTimersByTime(5_000) })
    }
    expect(typed.lines.map(([, line]) => line)).toEqual(TODAY_SENT.map(([, line]) => line))
    expect(typed.lines.every(([id]) => id === 's1')).toBe(true)
    expect(sessionState.updateSession.mock.calls).toEqual([...EFFORTS].map((v) => ['s1', { effortLevel: v }]))
  })

  it('a line the prompt refuses keeps no level', () => {
    typed.answer = { typed: false, reason: 'Claude Code is busy with a turn, so nothing was sent.' }
    render()
    press('high')
    expect(typed.lines).toEqual([['s1', '/effort high\n']])
    expect(sessionState.updateSession).not.toHaveBeenCalled()
  })
})

// Step 2, the fault this lane removes: the Effort tick is component state
// (lastEffort) on a strip that is one instance for every tab, so a level
// picked on one tab is ticked on the next. Red on the lane's base (it.fails
// holds that it fails there); the controls read the tick from the tab's own
// record, and the case then holds as written.
describe("the Effort tick is the tab's own", () => {
  it.fails('a level picked on one tab is not ticked on another tab', () => {
    sessionState.sessions = [claude(), claude({ id: 's2' })]
    render('s1')
    press('high')
    act(() => { vi.advanceTimersByTime(5_000) })
    render('s2')
    act(() => { button('Model')!.click() })
    const high = menu()?.querySelector('[data-value="high"]')
    expect(high, 'the High row').toBeTruthy()
    expect(high!.getAttribute('aria-checked')).not.toBe('true')
  })
})
