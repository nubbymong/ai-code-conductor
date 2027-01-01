// @vitest-environment jsdom
/**
 * The sidebar dock: Ask Conductor, the tip row beneath it, and the right-click
 * hide that switches either FEATURE off rather than merely unmounting a row.
 *
 * What is worth pinning here, as opposed to restating the markup:
 *
 *  - the tip row carries the tip TEXT and a count, which is the whole argument
 *    for moving it out of the session header (a pill with room for an icon);
 *  - hiding writes the setting only on CONFIRM. A right-click that opened a
 *    dialog and switched the feature off underneath it would be a trap, and the
 *    dialog is the only place the user is told where the way back is;
 *  - `showTips: false` must leave NOTHING behind -- no row, and no picking
 *    either, or the library burns down invisibly and the count lies on re-enable;
 *  - with both features off the dock renders nothing at all, rather than an
 *    empty bordered strip.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn() }))

const { default: AskConductorDock } = await import('../../../src/renderer/components/sidebar/AskConductorDock')
const { useTipsStore, countUnseenTips } = await import('../../../src/renderer/stores/tipsStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const TIPS = await import('../../../src/renderer/tips-library')
const { TIPS_LIBRARY } = TIPS

/** A tip with no `requires`, so it resolves without any usage history. */
const FREE_TIPS = TIPS_LIBRARY.filter((t) => !t.requires?.length && !t.excludes?.length)

const EMPTY = { features: {}, tipsShown: {}, tipsDismissed: {}, tipsActed: {} }

let container: HTMLDivElement
let root: Root
const updates: any[] = []

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  updates.length = 0
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useTipsStore.setState({ tracking: EMPTY, currentTipId: null, silencedUntilRestart: false, isLoaded: true })
  useSettingsStore.setState({
    settings: { ...useSettingsStore.getState().settings, showTips: true, showAskConductor: true },
    updateSettings: (async (patch: any) => { updates.push(patch) }) as any,
  } as any)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const render = (props: Partial<React.ComponentProps<typeof AskConductorDock>> = {}) =>
  act(() => {
    root.render(
      <AskConductorDock onOpened={() => {}} isActive={false} onShowTip={() => {}} {...props} />,
    )
  })

/** Put a real tip on screen and return it. */
function armTip() {
  const tip = FREE_TIPS[0]
  expect(tip, 'the library must contain at least one unconditional tip').toBeDefined()
  useTipsStore.setState({ currentTipId: tip.id, tracking: { ...EMPTY, tipsShown: { [tip.id]: 1 } } })
  return tip
}

// The row menu and the Hide dialog are `fixed` and the dock is a size
// container (styles.css .dock), so they are drawn on the page itself
// (ui/PagePortal.tsx): queries go to the document, where the container is.
const q = (id: string) => document.querySelector(`[data-ux-id="${id}"]`)

describe('sidebar dock -- the tip row', () => {
  it('shows the tip text itself, not just an icon', () => {
    const tip = armTip()
    render()
    const row = q('sidebar-tip-pill')
    expect(row).not.toBeNull()
    expect(row!.textContent).toContain(tip.variants.primary.shortText)
  })

  it('the row IS the tip -- no "Tip of the day" header eating the width (#361)', () => {
    armTip()
    render()
    expect(q('sidebar-tip-pill')!.textContent).not.toContain('Tip of the day')
  })

  it('gives the headline two lines rather than truncating it to one', () => {
    // 256px rail, minus the mark and the counter, is about 30 characters at
    // 11px -- and the longest headline in the library is 59. One line meant an
    // ellipsis on nearly half the library; the clamp is what buys the room
    // (2.1.3-beta.33 lane SB: styles.css .tip-t, two lines, three under 250px).
    armTip()
    render()
    const text = q('sidebar-tip-text')!
    expect(text.className).toBe('tip-t')
    expect(text.className).not.toContain('truncate')
  })

  it('sits after the Ask Conductor pill, not before it', () => {
    armTip()
    render()
    const ask = q('sidebar-ask-pill')!
    const tip = q('sidebar-tip-pill')!
    // DOCUMENT_POSITION_FOLLOWING === 4: the tip comes after Ask in the tree.
    expect(ask.compareDocumentPosition(tip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows how many tips have never been surfaced', () => {
    const tip = armTip()
    render()
    const count = q('sidebar-tip-count')
    expect(count).not.toBeNull()
    // Every free tip except the one already stamped shown.
    expect(count!.textContent).toContain(String(countUnseenTips(useTipsStore.getState().tracking)))
    expect(countUnseenTips({ ...EMPTY, tipsShown: { [tip.id]: 1 } }))
      .toBe(countUnseenTips(EMPTY) - 1)
  })

  it('counts with a badge, not a worded pill (#361)', () => {
    armTip()
    render()
    const count = q('sidebar-tip-count')!
    const n = countUnseenTips(useTipsStore.getState().tracking)
    // The number alone. "N new" spent room the tip needed; the wording lives in
    // the tooltip and the accessible name, where it costs nothing.
    expect(count.textContent!.trim()).toBe(String(n))
    expect(count.getAttribute('aria-label')).toContain('new tip')
  })

  it('drops a dismissed tip out of the count', () => {
    const tip = FREE_TIPS[0]
    expect(countUnseenTips({ ...EMPTY, tipsDismissed: { [tip.id]: 1 } }))
      .toBe(countUnseenTips(EMPTY) - 1)
  })

  it('renders no row when there is nowhere to send the click', () => {
    armTip()
    render({ onShowTip: undefined })
    expect(q('sidebar-tip-pill')).toBeNull()
    // ...but Ask is unaffected: the two rows are independent.
    expect(q('sidebar-ask-pill')).not.toBeNull()
  })

  it('renders no row while tips are silenced for this launch', () => {
    armTip()
    useTipsStore.setState({ silencedUntilRestart: true })
    render()
    expect(q('sidebar-tip-pill')).toBeNull()
  })
})

// [host] The owner's 2026-10-04 answer (PR 4 review C-S4 / C-Q6): a tip about
// one assistant alone carries that assistant's mark in the sidebar's tip row
// too, as on the tip card; a tip about both, or about the app, carries none.
describe("sidebar dock -- the tip row's assistant mark", () => {
  const TIP_PROVIDER_NAMES = { claude: 'Claude Code', codex: 'Codex' } as const // as the pages call them
  /** Put this tip on screen and render the dock. */
  function show(id: string) {
    useTipsStore.setState({ currentTipId: id, tracking: { ...EMPTY, tipsShown: { [id]: 1 } } })
    render()
    expect(q('sidebar-tip-pill'), id).not.toBeNull()
  }
  const row = () => q('sidebar-tip-pill')!
  /** The first tip matching `pick` that the store can put on screen as it is. */
  function shownTip(pick: (t: (typeof TIPS_LIBRARY)[number]) => boolean) {
    for (const t of TIPS_LIBRARY.filter(pick)) {
      useTipsStore.setState({ currentTipId: t.id, tracking: { ...EMPTY, tipsShown: { [t.id]: 1 } } })
      if (useTipsStore.getState().getCurrentTip()) return t
    }
    return undefined
  }

  for (const provider of ['codex', 'claude'] as const) {
    it(`[host] a ${provider} tip shows the ${provider} mark, named`, () => {
      const tip = shownTip((t) => t.provider === provider)
      expect(tip, `the library has a ${provider} tip`).toBeDefined()
      show(tip!.id)
      const marks = row().querySelectorAll('[data-testid^="provider-mark-"]')
      expect(marks).toHaveLength(1)
      expect(marks[0].getAttribute('data-testid')).toBe(`provider-mark-${provider}`)
      expect(marks[0].getAttribute('title')).toBe(TIP_PROVIDER_NAMES[provider])
    })
  }

  it('[host] a tip with no assistant shows no mark', () => {
    const tip = shownTip((t) => !t.provider)
    expect(tip).toBeDefined()
    show(tip!.id)
    expect(row().querySelector('[data-testid^="provider-mark-"]')).toBeNull()
  })
})

describe('sidebar dock -- hiding a feature', () => {
  it('needs a confirmation: right-click alone changes nothing', () => {
    armTip()
    render()
    act(() => {
      q('sidebar-tip-pill')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    })
    expect(q('dock-row-menu')).not.toBeNull()
    // Drawn on the page, not inside the dock's size container (PagePortal).
    expect(container.contains(q('dock-row-menu'))).toBe(false)
    expect(q('dock-row-menu')!.closest('body')).toBe(document.body)
    expect(updates).toEqual([])
  })

  it('still changes nothing when the dialog is cancelled', () => {
    armTip()
    render()
    act(() => { q('sidebar-tip-pill')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    act(() => { (q('dock-row-menu-hide') as HTMLButtonElement).click() })
    expect(q('hide-dock-feature-dialog')).not.toBeNull()
    act(() => { (q('hide-dock-feature-cancel') as HTMLButtonElement).click() })
    expect(updates).toEqual([])
    expect(q('sidebar-tip-pill')).not.toBeNull()
  })

  it('writes showTips:false only once the dialog is confirmed', () => {
    armTip()
    render()
    act(() => { q('sidebar-tip-pill')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    act(() => { (q('dock-row-menu-hide') as HTMLButtonElement).click() })
    act(() => { (q('hide-dock-feature-confirm') as HTMLButtonElement).click() })
    expect(updates).toEqual([{ showTips: false }])
    // The tip already picked for this launch is dropped too, so no other entry
    // point can raise it and a re-enable starts clean.
    expect(useTipsStore.getState().currentTipId).toBeNull()
  })

  it('covers the window, not the sidebar rail', () => {
    // The dialog is rendered from inside the dock and the sidebar root is
    // `relative`, so an `absolute` backdrop is scoped to the 256px rail --
    // which on a real desktop renders the dialog as a squeezed column with a
    // wrapped title. jsdom has no layout, so the positioning scheme is the
    // only thing a unit test can hold onto.
    armTip()
    render()
    act(() => { q('sidebar-tip-pill')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    act(() => { (q('dock-row-menu-hide') as HTMLButtonElement).click() })
    const backdrop = q('hide-dock-feature-backdrop')!
    expect(backdrop.className).toContain('fixed')
    expect(backdrop.className).not.toContain('absolute')
  })

  it('hides Ask Conductor from its own row, independently of tips', () => {
    armTip()
    render()
    act(() => { q('sidebar-ask-pill')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    act(() => { (q('dock-row-menu-hide') as HTMLButtonElement).click() })
    act(() => { (q('hide-dock-feature-confirm') as HTMLButtonElement).click() })
    expect(updates).toEqual([{ showAskConductor: false }])
    // Tips were never touched.
    expect(useTipsStore.getState().currentTipId).not.toBeNull()
  })
})

// 2.1.3-beta.34 lane ND (the approved "Notices and dialogs" mockup v1,
// dlg-hide-ask): the title, one line naming where it comes back, Cancel and
// Hide side by side, Hide with the keyboard. No sentence of the old dialog.
describe('sidebar dock -- the hide dialog is the approved one (dlg-hide-ask)', () => {
  const OLD = ['will be removed from the sidebar', 'only way to start one', 'switched off completely', 'Settings →', 'keep working', 'You can']

  function openHide(pill: string) {
    armTip()
    render()
    act(() => { q(pill)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    act(() => { (q('dock-row-menu-hide') as HTMLButtonElement).click() })
    return q('hide-dock-feature-dialog') as HTMLElement
  }

  it('Ask Conductor: its title, one line, Cancel then Hide, Hide focused', () => {
    const dlg = openHide('sidebar-ask-pill')
    expect(dlg.querySelector('h2')!.textContent).toBe('Hide Ask Conductor?')
    expect([...dlg.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Show it again in Settings.'])
    expect(dlg.getAttribute('aria-describedby')).toBe('hide-dock-feature-line')
    const buttons = [...dlg.querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['Cancel', 'Hide'])
    expect(buttons.map((b) => b.getAttribute('data-ux-id'))).toEqual(['hide-dock-feature-cancel', 'hide-dock-feature-confirm'])
    expect(buttons[1].className.split(' ')).toEqual(expect.arrayContaining(['kr-btn', 'kr-btn--go']))
    expect(document.activeElement).toBe(buttons[1])
    expect(dlg.className.split(' ')).toContain('nd-dlg')
  })

  it('tips: the same frame, its own title and line', () => {
    const dlg = openHide('sidebar-tip-pill')
    expect(dlg.querySelector('h2')!.textContent).toBe('Hide tips?')
    expect([...dlg.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Show them again in Settings.'])
    expect([...dlg.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Cancel', 'Hide'])
  })

  it('none of the old sentences, in either', () => {
    for (const pill of ['sidebar-ask-pill', 'sidebar-tip-pill']) {
      const text = openHide(pill).textContent ?? ''
      for (const old of OLD) expect(text, `${pill}: ${old}`).not.toContain(old)
      act(() => { (q('hide-dock-feature-cancel') as HTMLButtonElement).click() })
    }
  })

  it('Escape cancels and changes nothing', () => {
    openHide('sidebar-ask-pill')
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(q('hide-dock-feature-dialog')).toBeNull()
    expect(updates).toEqual([])
  })
})

// 2.1.3-beta.33 lane SB (review finding 11; mockup v8 .fcard): the Ask card
// is its name, no subtitle; its hover says what a click does, with no "--".
describe('sidebar dock -- the Ask card is its name (finding 11)', () => {
  const OLD_SUBTITLE = 'Ask about and customise app functionality'

  it('no subtitle: the card reads Ask Conductor and nothing under it', () => {
    render()
    const ask = q('sidebar-ask-pill')!
    expect(ask.textContent).toBe('Ask Conductor')
    expect(ask.textContent).not.toContain(OLD_SUBTITLE)
    expect(q('sidebar-ask-name')!.className).toBe('ask-t')
    expect(ask.className.split(' ')).toEqual(expect.arrayContaining(['ask', 'fcard']))
  })

  it('its hover is its name, or Open once a session runs; no "--", expanded and collapsed', () => {
    render()
    expect(q('sidebar-ask-pill')!.getAttribute('title')).toBe('Ask Conductor')
    render({ collapsed: true })
    const rail = q('sidebar-ask-pill')!
    expect(rail.getAttribute('title')).toBe('Ask Conductor')
    expect(rail.getAttribute('aria-label')).toBe('Ask Conductor')
    useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local' } as never] })
    render()
    expect(q('sidebar-ask-pill')!.getAttribute('title')).toBe('Open Ask Conductor')
  })
})

// 2.1.3-beta.33 lane SB (mockup v8 .tip.fcard): the tip card is the tip, then
// one pill (ui/Cap.tsx): how many are new, and Next.
describe('sidebar dock -- the tip card\'s count and Next', () => {
  it('Next brings another tip in place, without opening the tip', () => {
    const tip = armTip()
    const shown = vi.fn()
    render({ onShowTip: shown })
    const next = q('sidebar-tip-next') as HTMLButtonElement
    expect(next.getAttribute('aria-label')).toBe('Next tip')
    expect(next.closest('.cap')!.querySelector('[data-ux-id="sidebar-tip-count"]')).not.toBeNull()
    act(() => { next.click() })
    expect(shown).not.toHaveBeenCalled()
    const now = useTipsStore.getState().currentTipId
    expect(now).not.toBeNull()
    expect(now).not.toBe(tip.id)
    expect(q('sidebar-tip-pill')).not.toBeNull()
  })

  it('a click on the card, or Enter on it, opens the tip', () => {
    armTip()
    const shown = vi.fn()
    render({ onShowTip: shown })
    const card = q('sidebar-tip-pill') as HTMLElement
    act(() => { card.click() })
    act(() => { card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(shown).toHaveBeenCalledTimes(2)
    // Enter on Next is Next's, not the card's.
    act(() => { q('sidebar-tip-next')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(shown).toHaveBeenCalledTimes(2)
  })

  it('with no new tip left, there is no count and no Next', () => {
    const tip = armTip()
    const tipsShown = Object.fromEntries(TIPS_LIBRARY.map((t) => [t.id, 1]))
    useTipsStore.setState({ currentTipId: tip.id, tracking: { ...EMPTY, tipsShown } })
    render()
    expect(q('sidebar-tip-pill')).not.toBeNull()
    expect(q('sidebar-tip-count')).toBeNull()
    expect(q('sidebar-tip-next')).toBeNull()
  })
})

describe('sidebar dock -- Ask with Claude Code switched off and Codex not on (WP2 commit 6e review fix; P4.3)', () => {
  const OFF = 'Ask Conductor runs on Claude Code or Codex, and both are off. Turn one on in Settings, Accounts.'
  const setClaude = (claudeEnabled: boolean | undefined) =>
    useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, claudeEnabled } } as any)
  afterEach(() => { setClaude(undefined) })

  it('the row says why and is marked disabled; a click opens nothing', () => {
    const workspace = vi.fn(() => Promise.resolve('C:/res/help'))
    ;(window as any).electronAPI = { ...(window as any).electronAPI, help: { workspace } }
    const opened = vi.fn()
    setClaude(false)
    render({ onOpened: opened })
    const ask = q('sidebar-ask-pill')!
    expect(ask.getAttribute('aria-disabled')).toBe('true')
    expect(ask.getAttribute('title')).toContain(OFF)
    expect(q('sidebar-ask-off')!.textContent).toBe(OFF)
    act(() => { (ask as HTMLButtonElement).click() })
    expect(workspace).not.toHaveBeenCalled()
    expect(opened).not.toHaveBeenCalled()
    expect(useSessionStore.getState().sessions).toEqual([])
  })

  it('collapsed, the reason is the pill\'s name', () => {
    setClaude(false)
    render({ collapsed: true })
    const rail = q('sidebar-ask-pill')!
    expect(rail.getAttribute('aria-disabled')).toBe('true')
    expect(rail.getAttribute('aria-label')).toContain(OFF)
  })

  it('the row can still be hidden from its right-click menu while off', () => {
    setClaude(false)
    render()
    act(() => { q('sidebar-ask-pill')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    expect(q('dock-row-menu-hide')).not.toBeNull()
  })

  it('turned back on, the note goes and the row is live again', () => {
    setClaude(false)
    render()
    expect(q('sidebar-ask-off')).not.toBeNull()
    act(() => { setClaude(true) })
    expect(q('sidebar-ask-off')).toBeNull()
    expect(q('sidebar-ask-pill')!.getAttribute('aria-disabled')).toBeNull()
  })
})

describe('sidebar dock -- what the settings actually gate', () => {
  it('showTips:false removes the row', () => {
    armTip()
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, showTips: false },
    } as any)
    render()
    expect(q('sidebar-tip-pill')).toBeNull()
    expect(q('sidebar-ask-pill')).not.toBeNull()
  })

  it('showAskConductor:false removes the Ask pill', () => {
    armTip()
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, showAskConductor: false },
    } as any)
    render()
    expect(q('sidebar-ask-pill')).toBeNull()
    expect(q('sidebar-tip-pill')).not.toBeNull()
  })

  it('renders no dock zone at all when both are off', () => {
    armTip()
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, showTips: false, showAskConductor: false },
    } as any)
    render()
    expect(q('sidebar-dockzone')).toBeNull()
    expect(container.textContent).toBe('')
  })

  it('treats an absent showAskConductor as shown, so upgrades keep the entry point', () => {
    const settings = { ...useSettingsStore.getState().settings }
    delete (settings as any).showAskConductor
    useSettingsStore.setState({ settings } as any)
    render()
    expect(q('sidebar-ask-pill')).not.toBeNull()
  })

  it('keeps both rows reachable in the collapsed rail', () => {
    armTip()
    render({ collapsed: true })
    expect(q('sidebar-ask-pill')).not.toBeNull()
    expect(q('sidebar-tip-pill')).not.toBeNull()
  })
})

describe('sidebar dock -- the row survives acknowledging a tip (owner bug, 2026-08-24)', () => {
  it('markTipActed on the shown tip rotates the row to the next tip, never unmounts it', () => {
    const tip = armTip()
    render()
    expect(q('sidebar-tip-pill')).not.toBeNull()
    act(() => { useTipsStore.getState().markTipActed(tip.id) })
    const row = q('sidebar-tip-pill')
    expect(row, 'the tip row must survive "Got it"').not.toBeNull()
    expect(row!.textContent).not.toContain(tip.variants.primary.shortText)
  })

  it('using the feature an excludes-only tip points at rotates the row too', () => {
    // tip.memory-visualiser resolves to null once memory.memory-page is used
    // (excludes with no postUse) -- the second path that used to unmount the row.
    useTipsStore.setState({ currentTipId: 'tip.memory-visualiser', tracking: { ...EMPTY, tipsShown: { 'tip.memory-visualiser': 1 } } })
    render()
    expect(q('sidebar-tip-pill')).not.toBeNull()
    act(() => { useTipsStore.getState().recordUsage('memory.memory-page') })
    expect(q('sidebar-tip-pill'), 'the tip row must survive the excludes gate firing').not.toBeNull()
  })
})
