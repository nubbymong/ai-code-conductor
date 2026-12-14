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
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import registryJson from '../../../resources/model-registry.json'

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

// --- step 3: the member, the two menus, and a fake third harness (test C) ---------
//
// A descriptor made here (two models, one older; two levels; lines of its
// own; a spy as its door), registered through the registry's own door under
// the default id: both controls, both menus, the tick and the send work with
// no edit to the shared component. The names are this test's own.

const { modelMenu, effortMenu, MORE_VERSIONS } = await import('../../../src/renderer/components/strip/ModelEffortControls')
const { DEFAULT_PROVIDER_ID, PROVIDER_IDS } = await import('../../../src/shared/providers/ids')
const { DEFAULT_CHOICE, NOT_OFFERED } = await import('../../../src/shared/providers/model-control')
type Reading = import('../../../src/shared/providers/model-control').ModelReading
type Sent = import('../../../src/shared/providers/model-control').ModelSent

interface FakeState { model: string | null; level: string | null; byDefault?: boolean; picker?: boolean; levels?: Array<{ id: string; label: string }>; answer?: Sent | Promise<Sent> }
const door = vi.fn()
let fake: FakeState = { model: 'kite-2', level: 'calm' }
function fakeDescriptor(): any {
  return {
    id: DEFAULT_PROVIDER_ID, displayName: 'Kite', shortName: 'Kite', maturity: 'beta', accentToken: '--kite',
    copy: { enableQuestion: '', enabledSubtitle: '', cliMissing: '', cliMissingHint: '', notSignedIn: '', signedInHint: '' },
    setupSteps: [{ id: 'detect', kind: 'detect', title: 'Find it' }], authMethods: [], actions: () => [],
    modelControl: {
      models: () => [{ id: 'kite-2', label: 'Kite 2', older: false }, { id: 'kite-1', label: 'Kite 1', older: true }],
      levels: () => fake.levels ?? [{ id: 'calm', label: 'Calm' }, { id: 'gale', label: 'Gale' }],
      current: (): Reading => ({ model: fake.model, name: fake.model === 'kite-1' ? 'Kite 1' : fake.model ? 'Kite 2' : null, level: fake.level, byDefault: !!fake.byDefault, picker: !!fake.picker }),
      applyModel: (_r: unknown, _s: unknown, id: string) => (fake.byDefault ? { kind: 'nextStart', save: { kiteModel: id } } : id === 'kite-1' ? { kind: 'refused', why: NOT_OFFERED } : { kind: 'line', line: `:fly ${id}` }),
      applyLevel: (_r: unknown, _s: unknown, id: string) => (fake.picker ? { kind: 'picker' } : { kind: 'line', line: `:wind ${id}`, keep: { kiteWind: id } }),
      send: (s: { id: string }, what: unknown) => { door(s.id, what); return fake.answer ?? { typed: true } },
    },
  }
}
describe('a fake third harness feeds the two menus through the member alone (test C)', () => {
  const labels = (es: any[]): string[] => es.map((e) => (e.sub ? `${e.label} [${e.sub.map((x: any) => x.label + (x.tick ? ' on' : '')).join(', ')}]` : e.label + (e.tick ? ' on' : '')))
  it('its rows and levels, its reading ticked, its own line for a pick', () => {
    const mc = fakeDescriptor().modelControl
    const rec = { id: 'k1' }
    const now = mc.current(null, rec)
    const picks: string[] = []
    const model = modelMenu(mc.models(null, rec), now, (id) => { picks.push(mc.applyModel(null, rec, id).line) })
    expect(labels(model)).toEqual(['Kite 2 on', `${MORE_VERSIONS} [Kite 1]`])
    expect(labels(effortMenu(mc.levels(null, rec), now, () => {}))).toEqual(['Calm on', 'Gale'])
    ;(model[0] as any).run()
    expect(picks).toEqual([':fly kite-2'])
  })
})

describe('the two menus are pure functions of the rows, the levels and the reading', () => {
  const now = (over: Partial<Reading> = {}): Reading => ({ model: null, name: null, level: null, byDefault: false, picker: false, ...over })
  const rowsOf = (entries: any[]): string[] => entries.map((e) => [e.label, e.tick ? 'on' : null, e.sub ? `[${e.sub.map((x: any) => x.label + (x.tick ? ' on' : '')).join(', ')}]${e.open ? ' open' : ''}` : null, e.end ? `(${e.end})` : null].filter(Boolean).join(' '))
  const rows = [
    { id: 'a2', label: 'A 2', older: false, end: '2.1' }, { id: 'a1', label: 'A 1', older: true },
    { id: 'b3', label: 'B 3', older: false }, { id: 'b2', label: 'B 2', older: true },
  ]

  it('the rows not older first in the harness\'s order, then one fold of the older ones in its order; no fold when none is older', () => {
    expect(rowsOf(modelMenu(rows, now({ model: 'b3' }), () => {}))).toEqual(['A 2 (2.1)', 'B 3 on', 'More versions [A 1, B 2]'])
    expect(rowsOf(modelMenu(rows.filter((r) => !r.older), now(), () => {}))).toEqual(['A 2 (2.1)', 'B 3'])
  })

  it('the fold is open at first only while the tick is inside it', () => {
    expect(rowsOf(modelMenu(rows, now({ model: 'b2' }), () => {}))).toEqual(['A 2 (2.1)', 'B 3', 'More versions [A 1, B 2 on] open'])
  })

  it('one tick at most: the first row in menu order that is the model read', () => {
    const twice = [...rows, { id: 'b3', label: 'B 3 again', older: true }]
    const ticks = (es: any[]): number => es.reduce((n, e) => n + (e.tick ? 1 : 0) + (e.sub ? ticks(e.sub) : 0), 0)
    expect(ticks(modelMenu(twice, now({ model: 'b3' }), () => {}))).toBe(1)
    expect(ticks(effortMenu([{ id: 'x', label: 'X' }, { id: 'x', label: 'X again' }], now({ level: 'x' }), () => {}))).toBe(1)
    expect(ticks(modelMenu(rows, now({ model: 'zz' }), () => {}))).toBe(0)
  })

  it('Effort lists the levels given, lightest first as given, the reading ticked; Default first for the next start', () => {
    const levels = [{ id: 'l', label: 'Low' }, { id: 'h', label: 'High' }]
    expect(rowsOf(effortMenu(levels, now({ level: 'h' }), () => {}))).toEqual(['Low', 'High on'])
    expect(rowsOf(effortMenu(levels, now({ level: DEFAULT_CHOICE, byDefault: true }), () => {}))).toEqual(['Default on', 'Low', 'High'])
  })

  it('every label is a row\'s or one of the menus\' own words: no sentence, no group heading, no digit', () => {
    const all = [...modelMenu(rows, now({ byDefault: true }), () => {}), ...effortMenu([{ id: 'l', label: 'Low' }], now({ byDefault: true }), () => {})]
    expect(all.every((e: any) => e.kind === undefined && e.digit === undefined && !e.why)).toBe(true)
  })

  it('a press hands the row\'s id to the pick', () => {
    const pick = vi.fn()
    const es: any[] = modelMenu(rows, now({ byDefault: true }), pick)
    es[0].run(); es[1].run(); es[3].sub[1].run()
    expect(pick.mock.calls).toEqual([[DEFAULT_CHOICE], ['a2'], ['b2']])
  })
})

describe('the shared control and the member\'s types name no harness and no model (test C, the scan)', () => {
  const ROOT = resolve(__dirname, '..', '..', '..')
  const FILES = ['src/renderer/components/strip/ModelEffortControls.tsx', 'src/shared/providers/model-control.ts']
  const registry = registryJson as unknown as { models: Array<{ id: string; aliases?: string[] }>; dropdown: Array<{ value: string }> }
  const modelIds = [...new Set([...registry.models.flatMap((m) => [m.id, ...(m.aliases ?? [])]), ...registry.dropdown.map((d) => d.value)])]

  for (const file of FILES) {
    it(`${file} holds no harness id and no model id`, () => {
      const text = readFileSync(resolve(ROOT, file), 'utf8').toLowerCase()
      for (const id of PROVIDER_IDS) expect(text.includes(id), `${file} names ${id}`).toBe(false)
      for (const id of modelIds) expect(new RegExp(`['"\`/ ]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\` ]`).test(text), `${file} names ${id}`).toBe(false)
    })
  }
})
