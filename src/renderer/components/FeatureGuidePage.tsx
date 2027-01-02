// The Feature Guide (2.1.3-beta.45, GUIDE45): the page's frame. Its head holds
// the field (guide/Field.tsx); under it the guide (guide/GuideView.tsx), the
// list of features and the open one, recorded from the app itself. A button
// goes to the thing itself (guide/opens.ts). A link from elsewhere
// (utils/openGuide.ts) names a feature.
import React, { useRef, useState } from 'react'
import PageFrame from './PageFrame'
import { GuideField } from '../guide/Field'
import { GuideView, type GuideAsk } from '../guide/GuideView'
import { openReal } from '../guide/opens'
import { useResolvedTheme } from '../hooks/useThemeController'
import { launchAskConductor } from '../lib/askConductor'
import { ASK_CLAUDE_OFF, useAskConductorBlocked } from '../lib/askConductorGate'
import { useOnChange, usePageKeep } from '../stores/paneOcclusionStore'
import { guideFind } from '../../shared/guide/search'
import { GUIDE_NAMES, type GuideName } from '../../shared/guide/types'
import type { GuideCardRequest } from '../utils/openGuide'

interface Props {
  /** Return to the sessions grid (after Open as a session, and the header's X where nothing closes the page's tab). */
  onNavigateToSessions: () => void
  /** The header's X: closes the page's tab (and shows the sessions). */
  onClose?: () => void
  /** A feature to show, by its name (utils/openGuide.ts; the Machines page's How it works), each time it is asked. */
  openCard?: GuideCardRequest | null
  /** The one asked for is shown: the ask is used up, so the guide opened later from the rail opens as it always does. */
  onCardShown?: () => void
}

const named = (card: GuideCardRequest | null): GuideName | undefined => GUIDE_NAMES.find((n) => n === card?.id)

export default function FeatureGuidePage({ onNavigateToSessions, onClose, openCard = null, onCardShown }: Props) {
  const theme = useResolvedTheme()
  const askOff = useAskConductorBlocked()
  const [query, setQuery] = useState('')
  // Words in the field are lost with the page: it is pinned, not closed, when another page opens.
  usePageKeep(query.trim() !== '')
  const [ask, setAsk] = useState<GuideAsk | null>(() => {
    const name = named(openCard)
    return name ? { name, step: 0, through: true, n: 1 } : null
  })
  const show = (name: GuideName, step: number, through: boolean) => setAsk((was) => ({ name, step, through, n: (was?.n ?? 0) + 1 }))
  useOnChange(() => {
    if (!openCard) return
    onCardShown?.()
    const name = named(openCard)
    if (name) show(name, 0, true)
  }, [openCard])

  // The field is in the page's head, so the whole page is looked in.
  const page = useRef<HTMLDivElement>(null)
  const focusField = () => page.current?.querySelector<HTMLElement>('[data-testid="ask-input"]')?.focus()
  return (
    <div ref={page} className="contents">
      <PageFrame
        icon={<GuideIcon />}
        iconAccent="mauve"
        title="Feature Guide"
        onClose={onClose ?? onNavigateToSessions}
        scrollable={false}
        actions={
          <GuideField
            onText={setQuery}
            onAsk={(words) => {
              setQuery(words)
              const hit = guideFind(words)?.[0]
              if (hit) show(hit.name, hit.step ?? 0, false)
            }}
            onOpenSession={askOff ? undefined : (question) => { void launchAskConductor(question).then((id) => { if (id) onNavigateToSessions() }) }}
            off={askOff ? ASK_CLAUDE_OFF : undefined}
            // With the open guide's topic folded there is no row: its heading is where the list is.
            onDown={() => (page.current?.querySelector<HTMLElement>('[data-testid^="guide-name-"]') ?? page.current?.querySelector<HTMLElement>('.fg-th[data-here="1"]'))?.focus()}
          />
        }
      >
        <GuideView theme={theme} query={query} ask={ask} onShow={(opens) => openReal(opens, focusField)} onFocusField={focusField} />
      </PageFrame>
    </div>
  )
}

function GuideIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  )
}
