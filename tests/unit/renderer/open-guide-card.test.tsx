// @vitest-environment jsdom
//
// 2.1.3-beta.34 lane ND (the approved "Accounts and Machines" mockup v3, its
// kebab-other-machines and how-remote-tabs-work): the Machines page's Other
// machines menu has How it works, which opens the Feature Guide on its
// Machines feature, where how remote tabs work is shown. The ask is a window
// event (utils/openGuide.ts); App.tsx hears it and opens the guide's page tab
// with the name; the guide shows that feature, once per ask
// (guide-frame.test.tsx holds the page's half).

import { describe, it, expect } from 'vitest'
import appSource from '../../../src/renderer/App.tsx?raw'
import hostSource from '../../../src/renderer/components/PageHost.tsx?raw'
import { OPEN_GUIDE_EVENT, openGuideCard, guideCardOf } from '../../../src/renderer/utils/openGuide'
import { MACHINES_GUIDE_CARD } from '../../../src/renderer/components/RemoteMachinesSection'
import { GUIDE_NAMES } from '../../../src/shared/guide/types'

describe('How it works opens the guide on a feature it has', () => {
  it('asks for Machines, a feature the guide lists', () => {
    expect(MACHINES_GUIDE_CARD).toBe('machines')
    expect(GUIDE_NAMES).toContain(MACHINES_GUIDE_CARD)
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
