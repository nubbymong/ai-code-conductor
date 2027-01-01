// @vitest-environment jsdom
/**
 * The status strip's Model and Effort controls (2.1.3-beta.38, lane PICKM38;
 * ADR-053).
 *
 * Step 1 pinned, on the lane's base, the Claude Code Model pill's one menu
 * (27 rows: 5 alias rows, 16 pinned versions in 4 groups, 6 effort levels, a
 * level the model does not run greyed) and the exact text each press handed
 * to typeAtClaudePrompt, the level kept on the session only when it was
 * typed. The controls keep every sent text byte for byte (test B): the table
 * below is that pin, unchanged, and the controls now send it. The menus moved:
 * Model holds the 5 alias rows with the 16 versions under More versions, and
 * Effort only the levels the running model runs.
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
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/providers/claude/prompt', async (orig) => ({
  ...(await orig<typeof import('../../../src/renderer/providers/claude/prompt')>()),
  typeAtClaudePrompt: (sessionId: string, line: string) => { typed.lines.push([sessionId, line]); return { ...typed.answer } },
}))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { composeRendererProviders } = await import('../../../src/renderer/providers')

let container: HTMLDivElement
let root: Root

const claude = (over: Record<string, unknown> = {}) => ({
  id: 's1', provider: 'claude', createdAt: 1000, contextPercent: 10, model: 'claude-opus-4-8', modelName: 'Opus 4.8', ...over,
})
const render = (id = 's1') => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: id })) })
const button = (title: string) => container.querySelector(`[aria-label="${title}"]`) as HTMLButtonElement | null
const menu = (which: 'model' | 'effort' = 'model') => document.querySelector(`[data-testid="${which}-menu"]`)
/** The rows of an open menu, in order (a fold's layer after its row, as > ): label and end, then off (refused) and on (ticked). */
const rows = (which: 'model' | 'effort' = 'model') => Array.from(menu(which)?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? []).map((b) =>
  [(b.closest('[data-testid$="-list"]') ? '> ' : '') + (b.querySelector('.svc-mi-l')?.textContent ?? ''), b.querySelector('.svc-mi-end')?.textContent || null, b.getAttribute('aria-disabled') === 'true' ? 'off' : null, b.getAttribute('aria-checked') === 'true' ? 'on' : null].filter(Boolean).join(' '))
/** Open the control the row is in and press the row that carries `value`
 *  (opening More versions first when it is in there). */
const press = (value: string) => {
  const which = EFFORTS.has(value) ? 'effort' : 'model'
  act(() => { button(which === 'effort' ? 'Effort' : 'Model')!.click() })
  const find = () => document.querySelector<HTMLButtonElement>(`[data-testid="${which}-menu"] [data-value="${CSS.escape(value)}"], [data-testid="model-menu-more-list"] [data-value="${CSS.escape(value)}"]`)
  if (!find()) act(() => { document.querySelector<HTMLButtonElement>('[data-testid="model-menu-more"]')?.click() })
  const row = find()
  expect(row, `a row for ${value}`).toBeTruthy()
  act(() => { row!.click() })
}

/** Today's sends, byte for byte, in the menu's order: the 5 alias rows, the
 *  17 pinned versions (the Opus, Fable, Sonnet and Haiku groups), the 6
 *  effort levels. #844: less Sonnet 4.5, which is retired and no longer
 *  offered. */
const TODAY_SENT: ReadonlyArray<readonly [string, string]> = [
  ['opus', '/model opus'], ['opus[1m]', '/model opus[1m]'], ['fable', '/model fable'], ['sonnet', '/model sonnet'], ['haiku', '/model haiku'],
  ['claude-opus-5-6', '/model claude-opus-5-6'], ['claude-opus-5-5', '/model claude-opus-5-5'], ['claude-opus-5', '/model claude-opus-5'], ['claude-opus-4-8-fast', '/model claude-opus-4-8-fast'],
  ['claude-opus-4-8', '/model claude-opus-4-8'], ['claude-opus-4-7', '/model claude-opus-4-7'], ['claude-opus-4-6', '/model claude-opus-4-6'],
  ['claude-opus-4-5', '/model claude-opus-4-5'],
  ['claude-fable-5-2', '/model claude-fable-5-2'], ['claude-fable-5-1', '/model claude-fable-5-1'], ['claude-fable-5', '/model claude-fable-5'],
  ['claude-sonnet-5-6', '/model claude-sonnet-5-6'], ['claude-sonnet-5-5', '/model claude-sonnet-5-5'], ['claude-sonnet-5', '/model claude-sonnet-5'], ['claude-sonnet-4-6', '/model claude-sonnet-4-6'],
  ['claude-haiku-5-5', '/model claude-haiku-5-5'], ['claude-haiku-4-5', '/model claude-haiku-4-5'],
  ['low', '/effort low'], ['medium', '/effort medium'], ['high', '/effort high'], ['xhigh', '/effort xhigh'], ['max', '/effort max'], ['ultracode', '/effort ultracode'],
]
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])

beforeEach(() => {
  composeRendererProviders()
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

describe('Claude Code on the Model and Effort controls (test B)', () => {
  it('Model: the 5 alias rows, each with the version it runs, then More versions holding the 17 pinned; Effort: the levels the model runs', () => {
    sessionState.sessions = [claude({ model: 'claude-opus-4-5', modelName: 'Opus 4.5' })]
    render()
    expect(button('Model')!.textContent).toBe('Opus 4.5')
    act(() => { button('Model')!.click() })
    expect(menu()!.getAttribute('aria-label')).toBe('Model')
    expect(rows()).toEqual([
      'Opus 5.6', 'Opus 1M 5.6', 'Fable 5.2', 'Sonnet 5.6', 'Haiku 5.5', 'More versions',
      '> Opus 5.6', '> Opus 5.5', '> Opus 5', '> Opus 4.8 Fast', '> Opus 4.8', '> Opus 4.7', '> Opus 4.6', '> Opus 4.5 on',
      '> Fable 5.2', '> Fable 5.1', '> Fable 5',
      '> Sonnet 5.6', '> Sonnet 5.5', '> Sonnet 5', '> Sonnet 4.6',
      '> Haiku 5.5', '> Haiku 4.5',
    ])
    act(() => { button('Model')!.click() })
    act(() => { button('Effort')!.click() })
    expect(menu('effort')!.getAttribute('aria-label')).toBe('Effort')
    expect(rows('effort')).toEqual(['Low', 'Medium', 'High'])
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
    expect(typed.lines).toEqual([['s1', '/effort high']])
    expect(sessionState.updateSession).not.toHaveBeenCalled()
  })
})

// #844: a model the picker no longer offers (Sonnet 4.5, retired). A session
// on it is read by its label and ticks no row; its levels are what they were.
describe('a session on a model the picker no longer offers', () => {
  it.each([
    ['Sonnet 4.5', 'claude-sonnet-4-5'],
    [undefined, 'claude-sonnet-4-5-20250929'],
  ])('%s (%s) reads by its label, has no row and ticks none', (modelName, model) => {
    sessionState.sessions = [claude({ model, modelName })]
    render()
    expect(button('Model')!.textContent).toBe('Sonnet 4.5')
    act(() => { button('Model')!.click() })
    act(() => { document.querySelector<HTMLButtonElement>('[data-testid="model-menu-more"]')!.click() })
    expect(rows()).toContain('> Sonnet 4.6')
    expect(rows().filter((r) => r.includes('Sonnet 4.5') || r.endsWith(' on'))).toEqual([])
    expect(button('Effort')!.getAttribute('aria-disabled')).toBe('true')
    expect(typed.lines).toEqual([])
  })
})

// #841: a running session reads the name Claude Code sends. The pill shows it
// as sent, and the menu ticks the one row that is that model: the family
// choice for the newest (5.6), the pinned row under More versions for 5.5.
describe('a session running a 5.6 or a 5.5 model', () => {
  const ticked = () => rows().filter((r) => r.endsWith(' on'))

  it.each([
    ['Opus 5.6', 'claude-opus-5-6', 'Opus 5.6 on'],
    ['Sonnet 5.6', 'claude-sonnet-5-6', 'Sonnet 5.6 on'],
    ['Opus 5.6 (1M context)', 'claude-opus-5-6[1m]', 'Opus 1M 5.6 on'],
    ['Opus 5.5', 'claude-opus-5-5', '> Opus 5.5 on'],
    ['Sonnet 5.5', 'claude-sonnet-5-5', '> Sonnet 5.5 on'],
  ])('%s reads as sent and ticks its own row', (modelName, model, row) => {
    sessionState.sessions = [claude({ model, modelName })]
    render()
    expect(button('Model')!.textContent).toBe(modelName)
    act(() => { button('Model')!.click() })
    expect(ticked()).toEqual([row])
  })
})

// Step 2, the fault this lane removes: the Effort tick was component state
// (lastEffort) on a strip that is one instance for every tab, so a level
// picked on one tab was ticked on the next (red on the lane's base, held by
// it.fails at step 2). The controls read the tick from the tab's own record.
describe("the Effort tick is the tab's own", () => {
  it('a level picked on one tab is not ticked on another tab', () => {
    sessionState.sessions = [claude(), claude({ id: 's2' })]
    render('s1')
    press('high')
    act(() => { vi.advanceTimersByTime(5_000) })
    render('s2')
    act(() => { button('Effort')!.click() })
    const high = menu('effort')?.querySelector('[data-value="high"]')
    expect(high, 'the High row').toBeTruthy()
    expect(high!.getAttribute('aria-checked')).not.toBe('true')
  })

  it("the tick and the control's words are the record's level; Effort says Effort while none is read or the setting hides it", () => {
    sessionState.sessions = [claude({ effortLevel: 'max' }), claude({ id: 's2' })]
    render('s1')
    expect(button('Effort')!.textContent).toBe('Max')
    act(() => { button('Effort')!.click() })
    expect(rows('effort')).toEqual(['Low', 'Medium', 'High', 'Extra high', 'Max on', 'Ultracode'])
    act(() => { button('Effort')!.click() })
    render('s2')
    expect(button('Effort')!.textContent).toBe('Effort')
    settingsState.settings = { ...settingsState.settings, statusLine: { font: 'sans', fontSize: 11, showEffort: false } }
    render('s1')
    expect(button('Effort')!.textContent).toBe('Effort')
  })

  it('a line the prompt refuses says its reason in the strip\'s note', () => {
    typed.answer = { typed: false, reason: 'Claude Code is busy with a turn, so nothing was sent.' }
    render()
    press('claude-opus-4-7')
    expect(Array.from(container.querySelectorAll('[role="status"]')).map((n) => n.textContent)).toContain('Claude Code is busy with a turn, so nothing was sent.')
  })
})

// --- step 3: the member, the two menus, and a fake third harness (test C) ---------
//
// A descriptor made here (two models, one older; two levels; lines of its
// own; a spy as its door), registered through the registry's own door under
// the default id, and once more under the other id: both controls, both
// menus, the tick and the send work with no edit to the shared component, and
// nothing in it is keyed to the default harness. The names are this test's own.

const { ModelEffortControls, modelMenu, effortMenu, MORE_VERSIONS, NOT_ON_THIS_MODEL } = await import('../../../src/renderer/components/strip/ModelEffortControls')
const { RESTART_TO_APPLY } = await import('../../../src/renderer/components/strip/stripParts')
const { registerRendererProvider, _resetRendererProviderRegistryForTest } = await import('../../../src/renderer/providers/core')
const { DEFAULT_PROVIDER_ID, PROVIDER_IDS } = await import('../../../src/shared/providers/ids')
const { DEFAULT_CHOICE, NOT_OFFERED } = await import('../../../src/shared/providers/model-control')
type Reading = import('../../../src/shared/providers/model-control').ModelReading
type Sent = import('../../../src/shared/providers/model-control').ModelSent

interface FakeState { model: string | null; level: string | null; byDefault?: boolean; picker?: boolean; levels?: Array<{ id: string; label: string }>; answer?: Sent | Promise<Sent> }
const door = vi.fn()
let fake: FakeState = { model: 'kite-2', level: 'calm' }
function fakeDescriptor(id: string = DEFAULT_PROVIDER_ID): any {
  return {
    id, displayName: 'Kite', shortName: 'Kite', maturity: 'beta', accentToken: 'teal', enablement: { settingsKey: 'kiteEnabled', absent: 'undecided' },
    copy: { enabledSubtitle: '', cliMissing: '', cliMissingHint: '', notSignedIn: '', signedInHint: '' },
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
const notes: Array<string | null> = []
const mount = (over: Record<string, unknown> = {}) => act(() => {
  root.render(createElement(ModelEffortControls, { key: JSON.stringify(over), session: { id: 'k1', provider: DEFAULT_PROVIDER_ID, createdAt: 1, ...over } as any, onNote: (n: string | null) => { notes.push(n) } }))
})
const control = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement
const itemsIn = (menuEl: Element | null) => Array.from(menuEl?.querySelectorAll<HTMLElement>(':scope > [role^="menuitem"]') ?? []).map((b) =>
  [b.querySelector('.svc-mi-l')?.textContent ?? '', b.getAttribute('aria-checked') === 'true' ? 'on' : null, b.getAttribute('aria-haspopup') ? 'fold' : null].filter(Boolean).join(' '))

describe('a fake third harness on the shared controls (test C)', () => {
  beforeEach(() => {
    _resetRendererProviderRegistryForTest()
    registerRendererProvider(fakeDescriptor())
    door.mockReset()
    notes.length = 0
    fake = { model: 'kite-2', level: 'calm' }
  })
  afterEach(() => { _resetRendererProviderRegistryForTest() })

  it('draws both controls from its reading; each says it opens a menu', () => {
    mount()
    expect(control('strip-model').textContent).toBe('Kite 2')
    expect(control('strip-effort').textContent).toBe('Calm')
    for (const id of ['strip-model', 'strip-effort']) {
      expect(control(id).getAttribute('aria-haspopup')).toBe('menu')
      expect(control(id).getAttribute('aria-expanded')).toBe('false')
    }
    expect(control('strip-model').getAttribute('aria-label')).toBe('Model')
    expect(control('strip-effort').getAttribute('aria-label')).toBe('Effort')
  })

  it('the same under the other id: a descriptor of the harness that is not the default draws and types the same, so no branch is keyed to the default id', () => {
    _resetRendererProviderRegistryForTest()
    const other = PROVIDER_IDS.find((id) => id !== DEFAULT_PROVIDER_ID)!
    expect(other, 'a second harness id exists').toBeTruthy()
    registerRendererProvider(fakeDescriptor(other))
    mount({ provider: other })
    expect(control('strip-model').textContent).toBe('Kite 2')
    expect(control('strip-effort').textContent).toBe('Calm')
    act(() => { control('strip-model').click() })
    const m = document.querySelector('[data-testid="model-menu"]')!
    expect(itemsIn(m)).toEqual(['Kite 2 on', `${MORE_VERSIONS} fold`])
    act(() => { (m.querySelector('[data-value="kite-2"]') as HTMLElement).click() })
    act(() => { control('strip-effort').click() })
    act(() => { (document.querySelector('[data-testid="effort-menu"] [data-value="gale"]') as HTMLElement).click() })
    expect(door.mock.calls).toEqual([['k1', { kind: 'line', line: ':fly kite-2' }], ['k1', { kind: 'line', line: ':wind gale' }]])
  })

  it('with no reading the controls say Model and Effort, and still open', () => {
    fake = { model: null, level: null }
    mount()
    expect(control('strip-model').textContent).toBe('Model')
    expect(control('strip-effort').textContent).toBe('Effort')
    act(() => { control('strip-effort').click() })
    expect(document.querySelector('[data-testid="effort-menu"]')).not.toBeNull()
  })

  it('its Model menu: the newer row ticked on top, the older under More versions; a press types its own line through its own door', () => {
    mount()
    act(() => { control('strip-model').click() })
    const m = document.querySelector('[data-testid="model-menu"]')!
    expect(m.getAttribute('aria-label')).toBe('Model')
    expect(itemsIn(m)).toEqual(['Kite 2 on', `${MORE_VERSIONS} fold`])
    act(() => { (m.querySelector('[data-value="kite-2"]') as HTMLElement).click() })
    expect(door.mock.calls).toEqual([['k1', { kind: 'line', line: ':fly kite-2' }]])
    expect(document.querySelector('[data-testid="model-menu"]')).toBeNull()
  })

  it('its older model ticked: the fold is open at first with the tick inside it, and a refusal says its state', () => {
    fake = { model: 'kite-1', level: 'calm' }
    mount()
    act(() => { control('strip-model').click() })
    const fold = document.querySelector('[data-testid="model-menu-more-list"]')
    expect(fold, 'More versions open').not.toBeNull()
    expect(itemsIn(fold)).toEqual(['Kite 1 on'])
    act(() => { (fold!.querySelector('[data-value="kite-1"]') as HTMLElement).click() })
    expect(door).not.toHaveBeenCalled()
    expect(notes).toEqual([NOT_OFFERED])
  })

  it('its Effort menu: its levels, the record\'s ticked; a typed level keeps what the harness says, once typed', () => {
    mount()
    act(() => { control('strip-effort').click() })
    const e = document.querySelector('[data-testid="effort-menu"]')!
    expect(e.getAttribute('aria-label')).toBe('Effort')
    expect(itemsIn(e)).toEqual(['Calm on', 'Gale'])
    act(() => { (e.querySelector('[data-value="gale"]') as HTMLElement).click() })
    expect(door.mock.calls).toEqual([['k1', { kind: 'line', line: ':wind gale' }]])
    expect(sessionState.updateSession.mock.calls).toEqual([['k1', { kiteWind: 'gale' }]])
  })

  it('a line its door refuses keeps nothing and says the door\'s own reason', () => {
    fake.answer = { typed: false, reason: 'Kite is aloft' }
    mount()
    act(() => { control('strip-effort').click() })
    act(() => { (document.querySelector('[data-testid="effort-menu"] [data-value="gale"]') as HTMLElement).click() })
    expect(sessionState.updateSession).not.toHaveBeenCalled()
    expect(notes).toEqual(['Kite is aloft'])
  })

  it('a door that answers later: its reason is said once it answers, and not by a view that went', async () => {
    let answer!: (s: Sent) => void
    fake.answer = new Promise<Sent>((r) => { answer = r })
    mount()
    act(() => { control('strip-model').click() })
    act(() => { (document.querySelector('[data-testid="model-menu"] [data-value="kite-2"]') as HTMLElement).click() })
    expect(notes).toEqual([null])
    await act(async () => { answer({ typed: false, reason: 'Kite is aloft' }); await Promise.resolve() })
    expect(notes).toEqual([null, 'Kite is aloft'])
    let late!: (s: Sent) => void
    fake.answer = new Promise<Sent>((r) => { late = r })
    act(() => { control('strip-model').click() })
    act(() => { (document.querySelector('[data-testid="model-menu"] [data-value="kite-2"]') as HTMLElement).click() })
    mount({ createdAt: 2 })
    await act(async () => { late({ typed: false, reason: 'gone' }); await Promise.resolve() })
    expect(notes).not.toContain('gone')
  })

  it('where its run takes its own picker, a press on either control opens that picker and no menu of ours', () => {
    fake = { model: 'kite-2', level: 'calm', picker: true }
    mount()
    act(() => { control('strip-model').click() })
    act(() => { control('strip-effort').click() })
    expect(document.querySelector('[data-testid="model-menu"], [data-testid="effort-menu"]')).toBeNull()
    expect(door.mock.calls).toEqual([['k1', { kind: 'picker' }], ['k1', { kind: 'picker' }]])
  })

  it('for the next start both menus list Default first; a pick is saved and says Restart session to apply', () => {
    fake = { model: DEFAULT_CHOICE, level: DEFAULT_CHOICE, byDefault: true }
    mount()
    expect(control('strip-model').textContent).toBe('Model')
    expect(control('strip-effort').textContent).toBe('Effort')
    act(() => { control('strip-effort').click() })
    expect(itemsIn(document.querySelector('[data-testid="effort-menu"]'))).toEqual(['Default on', 'Calm', 'Gale'])
    act(() => { control('strip-effort').click() })
    act(() => { control('strip-model').click() })
    expect(itemsIn(document.querySelector('[data-testid="model-menu"]'))).toEqual(['Default on', 'Kite 2', `${MORE_VERSIONS} fold`])
    act(() => { (document.querySelector('[data-testid="model-menu"] [data-value="kite-2"]') as HTMLElement).click() })
    expect(door).not.toHaveBeenCalled()
    expect(sessionState.updateSession.mock.calls).toEqual([['k1', { kiteModel: 'kite-2' }]])
    expect(container.querySelector('[data-testid="strip-model-note"]')?.textContent).toBe(RESTART_TO_APPLY)
  })

  it('on a model that runs no level the Effort control is held: Not on this model, and nothing opens', () => {
    fake = { model: 'kite-2', level: null, levels: [] }
    mount()
    expect(control('strip-effort').getAttribute('aria-disabled')).toBe('true')
    expect(control('strip-effort').getAttribute('title')).toBe(NOT_ON_THIS_MODEL)
    act(() => { control('strip-effort').click() })
    expect(document.querySelector('[data-testid="effort-menu"]')).toBeNull()
    expect(door).not.toHaveBeenCalled()
  })

  it('a harness without the member shows neither control', () => {
    _resetRendererProviderRegistryForTest()
    registerRendererProvider({ ...fakeDescriptor(), modelControl: undefined })
    mount()
    expect(container.querySelector('[data-testid="strip-model"], [data-testid="strip-effort"]')).toBeNull()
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

  it('a mode of the harness stands under a line, with its hover, ticked while the reading is on it (#881)', () => {
    const levels = [{ id: 'l', label: 'Low' }, { id: 'p', label: 'Stay', mode: true as const, tip: 'Stays on.' }]
    const on: any[] = effortMenu(levels, now({ level: 'p' }), () => {})
    expect(on.map((e) => (e.kind === 'rule' ? '---' : [e.label, e.tick ? 'on' : null, e.hover ?? null].filter(Boolean).join(' ')))).toEqual(['Low', '---', 'Stay on Stays on.'])
    const pick = vi.fn()
    ;(effortMenu(levels, now({ level: 'l' }), pick) as any[])[2].run()
    expect(pick.mock.calls).toEqual([['p']])
  })

  it('a level read that the menu does not hold has a row of its own, by its name, ticked; its press picks nothing (#881)', () => {
    const levels = [{ id: 'l', label: 'Low' }, { id: 'p', label: 'Stay', mode: true as const }]
    const pick = vi.fn()
    const es: any[] = effortMenu(levels, now({ level: 'brandnew' }), pick)
    expect(es.map((e) => (e.kind === 'rule' ? '---' : [e.label, e.tick ? 'on' : null].filter(Boolean).join(' ')))).toEqual(['Low', 'brandnew on', '---', 'Stay'])
    es[1].run()
    expect(pick).not.toHaveBeenCalled()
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
  const FILES = ['src/renderer/components/strip/ModelEffortControls.tsx', 'src/renderer/components/strip/stripParts.tsx', 'src/shared/providers/model-control.ts']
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

// 2.1.3-beta.43: Claude Code takes an Enter as a key only in a read under 64 characters, so a line typed into a live
// session is held under that with its Enter; a pick saved for the next start types nothing and keeps the value's own cap.
describe('how long a picked value may be', () => {
  const registry = registryJson as never
  const value = (n: number) => 'x'.repeat(n)

  it('a pick for the next start takes 64 characters', async () => {
    const { claudeModelControl } = await import('../../../src/renderer/providers/claude/model-control')
    const draft = claude({ neverStarted: true }) as never
    expect(claudeModelControl.applyModel(registry, draft, value(64))).toEqual({ kind: 'nextStart', save: { model: value(64) } })
    expect(claudeModelControl.applyModel(registry, draft, value(65))).toMatchObject({ kind: 'refused' })
  })

  it.each([
    ['applyModel', '/model ', 55],
    ['applyLevel', '/effort ', 54],
  ] as const)('a live pick (%s) is typed up to the longest its line with the Enter takes, and refused past it', async (pick, command, longest) => {
    const { claudeModelControl } = await import('../../../src/renderer/providers/claude/model-control')
    const live = claude() as never
    expect(`${command}${value(longest)}\r`.length).toBe(63)
    expect(claudeModelControl[pick](registry, live, value(longest))).toMatchObject({ kind: 'line', line: `${command}${value(longest)}` })
    expect(claudeModelControl[pick](registry, live, value(longest + 1))).toEqual({ kind: 'refused', why: NOT_OFFERED })
  })
})

// 2.1.3-beta.44: a model offered only where an account is served it is in the menu of a session on that account alone.
describe('a model offered only where the account is served it', () => {
  const served = 'Mythos 5.2'
  /** The pill's words while the menu was read. */
  let pill = ''
  const menuFor = async (profileId: string, over: Record<string, unknown> = {}): Promise<string[]> => {
    const { useRegistryStore } = await import('../../../src/renderer/stores/registryStore')
    const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
    const { withServedRows } = await import('../../../src/shared/model-registry')
    const { default: servedJson } = await import('../../../resources/model-registry-where-served.json')
    const before = [useRegistryStore.getState().registry, useProviderAccountsStore.getState().snapshot] as const
    useRegistryStore.setState({ registry: withServedRows(registryJson as never, servedJson as never) })
    const account = (id: string, legacyId: string, ids: string[]) => ({ id, providerId: 'claude', legacyId, lifecycle: 'active', identityId: id, servedModels: { provider: 'claude', ids, whole: false } })
    useProviderAccountsStore.setState({ snapshot: { providers: [], accounts: [account('a1', 'p1', [servedJson.models[0].id]), account('a2', 'p2', [])], identities: [] } as never })
    try {
      sessionState.sessions = [claude({ profileId, ...over })]
      render()
      act(() => { button('Model')!.click() })
      if (!rows().some((r) => r.startsWith('> '))) act(() => { document.querySelector<HTMLButtonElement>('[data-testid="model-menu-more"]')!.click() })
      pill = button('Model')!.textContent ?? ''
      return rows()
    } finally {
      act(() => { useRegistryStore.setState({ registry: before[0] }); useProviderAccountsStore.setState({ snapshot: before[1] }) })
    }
  }

  it('is offered on the account that is served it', async () => {
    expect((await menuFor('p1')).filter((r) => r.includes('Mythos'))).toEqual([`> ${served}`])
  })

  it('has no row on another account', async () => {
    const list = await menuFor('p2')
    expect(list).toContain('> Opus 5.6')
    expect(list.filter((r) => r.includes('Mythos'))).toEqual([])
  })

  it('is offered to a session on a machine that runs in that account\'s folder there', async () => {
    expect((await menuFor('p1', { sessionType: 'ssh' })).filter((r) => r.includes('Mythos'))).toEqual([`> ${served}`])
  })

  it('running on an account that is not offered it, the session still reads its name and no row offers it', async () => {
    const list = await menuFor('p2', { model: 'claude-mythos-5-2', modelName: undefined })
    expect(pill).toBe(served)
    expect(list.filter((r) => r.includes('Mythos'))).toEqual([])
  })
})
