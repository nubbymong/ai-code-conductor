// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 3; the approved "Title bar statuses" v1): the Settings row that changes the choice the
 * setup page asked. One row, Title bar statuses, with the two choices (Hidden, Always shown), in General, Defaults, just
 * under Theme: no new section, no new tab.
 *
 *  - It writes what the setup page writes: the one default, replacing the pin of every group.
 *  - It reads the pins as the page does (lib/titleStatus.ts choiceOfPins): with a user's own mix of pins neither choice is
 *    pressed, and pressing one still writes (it is how a mix is given up).
 *  - It follows the pins. The fly-out's pin writes `statusPins` through the same settings (TitleBar togglePin: the pins with
 *    the group's own flipped, which title-bar-statuses.test.tsx drives), so a press there is a change of the settings the
 *    row reads: it is written here exactly as the fly-out writes it.
 *
 * Mutants this must catch (each red): a choice pressed for a mix; the row writing the default and leaving the groups' pins;
 * the row somewhere other than under Theme in Defaults.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [], activeSessionId: null }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const state = { profiles: [], hydrate: vi.fn() }
  const hook: any = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  hook.getState = () => state
  return { useAccountProfilesStore: hook }
})

const saves: Array<{ key: string; data: any }> = []
;(window as any).electronAPI = {
  debug: { isEnabled: vi.fn().mockResolvedValue(false) },
  accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
  // General holds the Logs group, which reads the index's size when it is shown.
  logs2: { storage: vi.fn().mockResolvedValue({ bytes: 0, conversations: 0, ready: true, older: { 365: 0, 90: 0, 30: 0 } }), onNewMessages: vi.fn().mockReturnValue(() => {}) },
  config: { save: vi.fn((key: string, data: unknown) => { saves.push({ key, data }); return Promise.resolve(true) }) },
}

const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { StatusesStep } = await import('../../../src/renderer/onboarding/StatusesStep')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { isPinned, statusGroupIdsOn } = await import('../../../src/renderer/lib/titleStatus')
const { choiceSettings } = await import('../../../src/renderer/onboarding/provider-choice')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  saves.length = 0
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const setPins = (statusPins: Record<string, boolean> | undefined) => act(() => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, statusPins }, isLoaded: true }) })
const pinsNow = () => useSettingsStore.getState().settings.statusPins
const renderGeneral = () => act(() => { root.render(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'general' })) })
const labelled = (text: string) => Array.from(container.querySelectorAll('label')).find((l) => l.textContent === text)!.parentElement as HTMLElement
const button = (choice: 'hidden' | 'shown') => container.querySelector<HTMLButtonElement>(`[data-testid="settings-statuses-${choice}"]`)!
const pressed = (choice: 'hidden' | 'shown') => button(choice).getAttribute('aria-pressed')
const press = (choice: 'hidden' | 'shown') => act(() => { button(choice).click() })

describe('where the row is', () => {
  it('is Title bar statuses, right under Theme, in the Defaults section of General', () => {
    setPins({ '*': false })
    renderGeneral()
    const theme = labelled('Theme')
    const row = labelled('Title bar statuses')
    expect(theme.nextElementSibling).toBe(row)
    const card = row.closest('.settings-card')!
    expect(card.textContent).toContain('Default Working Directory')
    expect(card.querySelector('.settings-divider')!.textContent).toBe('Defaults')
  })

  it('says its two choices in the bar\'s own words, and nothing else', () => {
    setPins({ '*': false })
    renderGeneral()
    const group = container.querySelector('[data-testid="settings-statuses"]')!
    expect(group.getAttribute('aria-label')).toBe('Title bar statuses')
    expect(Array.from(group.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Hidden', 'Always shown'])
    expect(labelled('Title bar statuses').querySelectorAll('p').length).toBe(0)
  })

  it('adds no other section or tab to General', () => {
    setPins({ '*': false })
    renderGeneral()
    const before = Array.from(container.querySelectorAll('.settings-card .settings-divider')).map((d) => d.textContent)
    expect(before).toContain('Defaults')
    expect(before.filter((t) => /status/i.test(t ?? ''))).toEqual([])
  })
})

describe('what is pressed', () => {
  it('is Hidden for a new install\'s pins and Always shown for an upgrader\'s', () => {
    setPins({ '*': false })
    renderGeneral()
    expect(pressed('hidden')).toBe('true')
    expect(pressed('shown')).toBe('false')
    setPins({ '*': true })
    expect(pressed('hidden')).toBe('false')
    expect(pressed('shown')).toBe('true')
  })

  it('is neither for a user\'s own mix of pins', () => {
    setPins({ '*': true, claude: false })
    renderGeneral()
    expect(pressed('hidden')).toBe('false')
    expect(pressed('shown')).toBe('false')
  })

  // The groups are the ones the bar draws (the app's own, and each assistant in use), never every key the pins hold.
  it('is Hidden when the fly-out un-pinned every group the bar has, over a default that still says Always shown', () => {
    setPins({ '*': true, aicc: false, claude: false })
    renderGeneral()
    expect(pressed('hidden')).toBe('true')
    expect(pressed('shown')).toBe('false')
  })

  it('is Always shown when the fly-out pinned every group the bar has, over a default that still says Hidden', () => {
    setPins({ '*': false, aicc: true, claude: true })
    renderGeneral()
    expect(pressed('shown')).toBe('true')
    expect(pressed('hidden')).toBe('false')
  })

  it('ignores a pin kept for a group that is not on (an assistant since switched off)', () => {
    setPins({ '*': true, alpha: false })
    renderGeneral()
    expect(pressed('shown')).toBe('true')
    expect(pressed('hidden')).toBe('false')
    setPins({ '*': false, alpha: true })
    expect(pressed('hidden')).toBe('true')
  })

  it('follows the assistants in use: switching the first off leaves the app\'s group alone to be read', () => {
    setPins({ '*': true, claude: false })
    renderGeneral()
    expect(pressed('shown')).toBe('false')
    expect(pressed('hidden')).toBe('false')
    act(() => { useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, claudeEnabled: false }, isLoaded: true }) })
    expect(pressed('shown')).toBe('true')
  })

  it('is Hidden when no pin is saved (an absent pin reads as hidden)', () => {
    setPins(undefined)
    renderGeneral()
    expect(pressed('hidden')).toBe('true')
  })
})

// How the two choices read. The first build drew them as the header's segmented track: a one-pixel box across the whole column
// with no fill, the pressed option told apart by its text colour alone, so a mix (neither pressed) read as an empty text box with
// two words in it. They are the two buttons Settings draws its other pick-one choices with (Cursor Style): each its own, the
// pressed one filled and tinted in the accent, none pressed for a mix.
describe('how the choices read', () => {
  const group = () => container.querySelector('[data-testid="settings-statuses"]') as HTMLElement
  const filled = (choice: 'hidden' | 'shown') => /(^|\s)bg-blue\/20(\s|$)/.test(button(choice).className) && /(^|\s)text-blue(\s|$)/.test(button(choice).className)

  it('fills and tints the pressed choice, and only that one', () => {
    setPins({ '*': false })
    renderGeneral()
    expect(filled('hidden')).toBe(true)
    expect(filled('shown')).toBe(false)
    setPins({ '*': true })
    expect(filled('hidden')).toBe(false)
    expect(filled('shown')).toBe(true)
  })

  it('fills neither for a mix', () => {
    setPins({ '*': true, claude: false })
    renderGeneral()
    expect(filled('hidden')).toBe(false)
    expect(filled('shown')).toBe(false)
  })

  // Settings draws every control's keyboard focus as the strong ring (focus-ring-strong); the translucent .focus-ring is for the
  // other pages (settings-select-focus.test.ts holds the whole file to it, and caught this row once).
  it('draws the strong keyboard focus ring Settings draws, not the translucent one', () => {
    setPins({ '*': false })
    renderGeneral()
    for (const c of ['hidden', 'shown'] as const) {
      expect(button(c).className).toMatch(/(^|\s)focus-ring-strong(\s|$)/)
      expect(button(c).className).not.toMatch(/(^|\s)focus-ring(\s|$)/)
    }
  })

  it('is two buttons that take the room their words need, not a bordered track across the column', () => {
    setPins({ '*': false })
    renderGeneral()
    expect(group().getAttribute('role')).toBe('group')
    expect(group().children.length).toBe(2)
    expect(group().className).not.toMatch(/\bborder\b/)
    expect(group().className).not.toMatch(/\bw-full\b/)
    for (const c of ['hidden', 'shown'] as const) expect(button(c).className).toMatch(/\bborder\b/)
  })
})

describe('what a press writes', () => {
  it('the default alone, replacing the pin of every group', () => {
    setPins({ '*': true, claude: false, aicc: true })
    renderGeneral()
    press('hidden')
    expect(pinsNow()).toEqual({ '*': false })
    expect(saves.filter((c) => c.key === 'settings').at(-1)!.data.statusPins).toEqual({ '*': false })
    expect(pressed('hidden')).toBe('true')
    press('shown')
    expect(pinsNow()).toEqual({ '*': true })
    expect(pressed('shown')).toBe('true')
  })

  it('still writes from a mix: pressing a choice is how a mix is given up', () => {
    setPins({ '*': false, claude: true })
    renderGeneral()
    expect(pressed('hidden')).toBe('false')
    press('hidden')
    expect(pinsNow()).toEqual({ '*': false })
    expect(pressed('hidden')).toBe('true')
  })

  // The row reads the choice over the groups that are on, so it can read Always shown while the saved default is still Hidden
  // (the fly-out pinned every group the bar has). A press of the choice it shows writes then, as the page's Continue does in the
  // same state: the default is what covers a group added later (an assistant switched on), so it must follow the row.
  // Setup never leaves no assistant on, so each case starts from the one the settings begin with and adds the second the way the
  // setup page's choice does (choiceSettings('both')): the group that appears is the one the row's default must cover. The file
  // names no assistant but the first, and reads the new group's id from the groups the bar has.
  const secondAssistant = () => act(() => { useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, ...choiceSettings('both') }, isLoaded: true }) })
  const groupsNow = () => statusGroupIdsOn(useSettingsStore.getState().settings)

  it('writes the default when the choice it shows is not the default alone, so a group added later follows it', () => {
    setPins({ '*': false, aicc: true, claude: true })
    renderGeneral()
    expect(groupsNow(), 'one assistant on to begin with').toEqual(['aicc', 'claude'])
    expect(pressed('shown')).toBe('true')
    press('shown')
    expect(pinsNow()).toEqual({ '*': true })
    const before = groupsNow()
    secondAssistant()
    const added = groupsNow().filter((id) => !before.includes(id))
    expect(added, 'the second assistant adds one group').toHaveLength(1)
    expect(isPinned(pinsNow(), added[0]), 'the group the second assistant adds is on the bar').toBe(true)
    expect(pressed('shown')).toBe('true')
  })

  it('writes Hidden the same way over a default that still says Always shown', () => {
    setPins({ '*': true, aicc: false, claude: false })
    renderGeneral()
    expect(groupsNow(), 'one assistant on to begin with').toEqual(['aicc', 'claude'])
    expect(pressed('hidden')).toBe('true')
    press('hidden')
    expect(pinsNow()).toEqual({ '*': false })
    const before = groupsNow()
    secondAssistant()
    const added = groupsNow().filter((id) => !before.includes(id))
    expect(added, 'the second assistant adds one group').toHaveLength(1)
    expect(isPinned(pinsNow(), added[0]), 'the group the second assistant adds is folded').toBe(false)
    expect(pressed('hidden')).toBe('true')
  })

  it('writes nothing when the choice it shows is already the default alone', () => {
    for (const [choice, pins] of [['shown', { '*': true }], ['hidden', { '*': false }]] as const) {
      setPins(pins)
      renderGeneral()
      const before = saves.length
      press(choice)
      expect(pinsNow(), choice).toEqual(pins)
      expect(saves.length, `${choice}: no save`).toBe(before)
      act(() => { root.unmount() })
      root = createRoot(container)
    }
  })

  it('writes what the setup page writes, for each choice from each starting point', () => {
    const starts: Array<Record<string, boolean>> = [{ '*': false }, { '*': true }, { '*': true, claude: false }, { '*': false, aicc: true }]
    for (const choice of ['hidden', 'shown'] as const) {
      for (const start of starts) {
        // The page: choose, then Continue.
        setPins(start)
        const host = document.createElement('div')
        document.body.appendChild(host)
        const pageRoot = createRoot(host)
        act(() => { pageRoot.render(React.createElement(StatusesStep, { onNext: vi.fn() })) })
        act(() => { host.querySelector<HTMLButtonElement>(`[data-testid="statuses-choice-${choice}"]`)!.click() })
        act(() => { host.querySelector<HTMLButtonElement>('[data-testid="statuses-continue"]')!.click() })
        const fromPage = pinsNow()
        act(() => { pageRoot.unmount() })
        host.remove()
        // The row (a press of the choice already held writes nothing: the pins already are it).
        setPins(start)
        renderGeneral()
        press(choice)
        expect(pinsNow(), `${choice} from ${JSON.stringify(start)}`).toEqual(fromPage)
        act(() => { root.unmount() })
        root = createRoot(container)
      }
    }
  })
})

describe('what a pin press in the fly-out does to the row', () => {
  // TitleBar togglePin: `{ ...pins, [id]: !isPinned(pins, id) }`.
  const flyoutPress = (id: string) => act(() => {
    const pins = pinsNow()
    void useSettingsStore.getState().updateSettings({ statusPins: { ...(pins ?? {}), [id]: !isPinned(pins, id) } })
  })

  it('un-pinning one group of the bar they know gives the row up to a mix, and pinning it back gives Always shown again', () => {
    setPins({ '*': true })
    renderGeneral()
    expect(pressed('shown')).toBe('true')
    flyoutPress('claude')
    expect(pinsNow()).toEqual({ '*': true, claude: false })
    expect(pressed('hidden')).toBe('false')
    expect(pressed('shown')).toBe('false')
    flyoutPress('claude')
    expect(pinsNow()).toEqual({ '*': true, claude: true })
    expect(pressed('shown')).toBe('true')
  })

  it('un-pinning every group of the bar they know gives Hidden, whatever the default still says', () => {
    setPins({ '*': true })
    renderGeneral()
    flyoutPress('claude')
    flyoutPress('aicc')
    expect(pinsNow()).toEqual({ '*': true, claude: false, aicc: false })
    expect(pressed('hidden')).toBe('true')
    expect(pressed('shown')).toBe('false')
  })

  it('pinning every group of the fold gives Always shown, whatever the default still says', () => {
    setPins({ '*': false })
    renderGeneral()
    flyoutPress('aicc')
    expect(pressed('hidden')).toBe('false')
    expect(pressed('shown')).toBe('false')
    flyoutPress('claude')
    expect(pinsNow()).toEqual({ '*': false, aicc: true, claude: true })
    expect(pressed('shown')).toBe('true')
    expect(pressed('hidden')).toBe('false')
  })

  it('pinning one group of the fold gives a mix, and un-pinning it gives Hidden again', () => {
    setPins({ '*': false })
    renderGeneral()
    flyoutPress('aicc')
    expect(pressed('hidden')).toBe('false')
    expect(pressed('shown')).toBe('false')
    flyoutPress('aicc')
    expect(pressed('hidden')).toBe('true')
  })
})

// The groups that are on have one source for the row, statusGroupIdsOn (lib/titleStatus.ts), which the setup page reads too. The row
// selects it as one string (the ids joined), so the store compares it by value and no assistant's setting is named in the row:
// a provider that is added later changes statusGroupIdsOn alone.
describe('what the row selects from the store', () => {
  it('reads the groups through statusGroupIdsOn, and names no assistant\'s setting', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8').replace(/\r\n/g, '\n')
    const start = src.indexOf('function TitleBarStatusesField() {')
    expect(start, 'TitleBarStatusesField is in SettingsPage.tsx').toBeGreaterThan(-1)
    const body = src.slice(start, src.indexOf('\n}\n', start))
    expect(body).toMatch(/statusGroupIdsOn\(s\.settings\)\.join\(','\)/)
    expect(body).not.toMatch(/\w+Enabled\b/)
  })
})
