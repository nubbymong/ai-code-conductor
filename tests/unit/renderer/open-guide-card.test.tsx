// @vitest-environment jsdom
//
// 2.1.3-beta.34 lane ND (the approved "Accounts and Machines" mockup v3, its
// kebab-other-machines and how-remote-tabs-work): the Machines page's Other
// machines menu has How it works, which opens the Feature Guide on its
// Machines card, where how remote tabs work is said (plan section 3.4). The
// ask is a window event (utils/openGuide.ts); App.tsx hears it and opens the
// guide's page tab with the card; the guide shows the card's section, with
// no search over it, and brings the card into view, once per ask.

import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import appSource from '../../../src/renderer/App.tsx?raw'
import hostSource from '../../../src/renderer/components/PageHost.tsx?raw'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
;(window as any).electronPlatform = 'win32'

const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
/** The two switches of Settings for the assistants in use. */
const choiceSettings = (choice: 'claude' | 'codex' | 'both') => ({ claudeEnabled: choice !== 'codex', codexEnabled: choice !== 'claude' })
const { default: FeatureGuidePage } = await import('../../../src/renderer/components/FeatureGuidePage')
const { OPEN_GUIDE_EVENT, openGuideCard, guideCardOf } = await import('../../../src/renderer/utils/openGuide')
const { MACHINES_GUIDE_CARD } = await import('../../../src/renderer/components/RemoteMachinesSection')
const { trainingSteps } = await import('../../../src/renderer/training-steps')
const { snapshot } = await import('./accounts-snapshot-harness')

let container: HTMLDivElement
let root: Root
const scrolled: Array<{ id: string | null; opts: unknown }> = []
const realScroll = (Element.prototype as any).scrollIntoView

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...choiceSettings('both') }, isLoaded: true })
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  scrolled.length = 0
  ;(Element.prototype as any).scrollIntoView = function (this: Element, opts: unknown) { scrolled.push({ id: this.getAttribute('data-ux-id'), opts }) }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  ;(Element.prototype as any).scrollIntoView = realScroll
})

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
const cardIds = () => [...container.querySelectorAll('[data-ux-id^="card-"]')].map((c) => c.getAttribute('data-ux-id')).filter((id) => !/-(summary|highlights|howto)$/.test(id ?? ''))

describe('the Feature Guide opens on a card it is asked for', () => {
  it('How it works asks for the Machines card, a card the guide lists', () => {
    expect(MACHINES_GUIDE_CARD).toBe('machines')
    const step = trainingSteps.find((s) => s.id === MACHINES_GUIDE_CARD)
    expect(step?.section).toBe('admin')
  })

  it('its section, the card in view, and the ask used up', async () => {
    const shown = vi.fn()
    await act(async () => { root.render(<FeatureGuidePage onNavigateToSessions={() => {}} openCard={{ id: 'machines' }} onCardShown={shown} />) })
    await act(async () => { await frame() })
    expect(cardIds()).toContain('card-machines')
    expect(shown).toHaveBeenCalledTimes(1)
    expect(scrolled.map((s) => s.id)).toEqual(['card-machines'])
    expect(scrolled[0].opts).toMatchObject({ block: 'start' })
  })

  it('from another section, and over a search: the search is cleared and the card shown', async () => {
    const shown = vi.fn()
    const render = (openCard: { id: string } | null) => act(async () => { root.render(<FeatureGuidePage onNavigateToSessions={() => {}} openCard={openCard} onCardShown={shown} />) })
    await render(null)
    const search = container.querySelector('input[placeholder="Search features\u2026"]') as HTMLInputElement
    expect(search).not.toBeNull()
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => { set.call(search, 'zzzz-no-such-card'); search.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(cardIds()).not.toContain('card-machines')
    await render({ id: 'machines' })
    await act(async () => { await frame() })
    expect(cardIds()).toContain('card-machines')
    expect(search.value).toBe('')
    expect(scrolled.map((s) => s.id)).toEqual(['card-machines'])
    // Used up (App clears it): a later render with none moves nothing.
    await render(null)
    await act(async () => { await frame() })
    expect(scrolled).toHaveLength(1)
    // Asked again (a new ask, the same card): shown again.
    await render({ id: 'machines' })
    await act(async () => { await frame() })
    expect(scrolled.map((s) => s.id)).toEqual(['card-machines', 'card-machines'])
    expect(shown).toHaveBeenCalledTimes(2)
  })

  it('a card the guide does not list leaves the guide as it was', async () => {
    const shown = vi.fn()
    await act(async () => { root.render(<FeatureGuidePage onNavigateToSessions={() => {}} openCard={{ id: 'no-such-card' }} onCardShown={shown} />) })
    await act(async () => { await frame() })
    expect(scrolled).toEqual([])
    expect(shown).toHaveBeenCalledTimes(1)
  })
})

describe('the ask: a window event App.tsx hears', () => {
  it('openGuideCard sends the card; guideCardOf reads it, and nothing from a malformed one', () => {
    const got: Array<string | null> = []
    const hear = (e: Event) => got.push(guideCardOf(e))
    window.addEventListener(OPEN_GUIDE_EVENT, hear)
    try {
      openGuideCard('machines')
      window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT, { detail: { card: 7 } }))
      window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT, { detail: { card: '  ' } }))
      window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT))
    } finally {
      window.removeEventListener(OPEN_GUIDE_EVENT, hear)
    }
    expect(got).toEqual(['machines', null, null, null])
  })

  it('App opens the guide\'s page tab on it, hands the card to the guide, and clears it once shown', () => {
    const flat = appSource.replace(/\s+/g, ' ')
    expect(flat).toContain('window.addEventListener(OPEN_GUIDE_EVENT, onOpenGuide)')
    expect(flat).toContain('return () => window.removeEventListener(OPEN_GUIDE_EVENT, onOpenGuide)')
    expect(flat).toContain("const onOpenGuide = (e: Event) => { const card = guideCardOf(e) if (card) setGuideCard({ id: card }) setView('help') }")
    // The page body hands the guide its card and its clear action; App makes the action once.
    expect(hostSource.replace(/\s+/g, ' ')).toContain('<FeatureGuidePage openCard={guideCard} onCardShown={actions.onGuideCardShown}')
    expect(flat).toContain('onGuideCardShown: () => setGuideCard(null)')
    expect(flat).toContain("guideCard={v === 'help' ? guideCard : null}")
  })
})
