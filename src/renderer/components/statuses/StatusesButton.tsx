import React from 'react'
import { buttonTitle, type PartTone } from '../../lib/titleStatus'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): the one button of the fold, just left of the
 * theme toggle: a dot in the worst state still inside, and a caret. It opens the fly-out of every group, each with
 * its pin. A real button that names its popup, says it is expanded, and in its hover says the worst word.
 */
export function StatusesButton({ dot, open, flyoutId, onToggle, buttonRef }: {
  dot: { tone: PartTone; word: string | null }
  open: boolean
  flyoutId: string
  onToggle: () => void
  buttonRef: React.Ref<HTMLButtonElement>
}) {
  return (
    <span className="cap cap-fold" data-ux-id="status-fold">
      <button
        type="button"
        ref={buttonRef}
        className="cap-part titlebar-no-drag"
        data-s={dot.tone}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={flyoutId}
        aria-label="Statuses"
        title={buttonTitle(dot)}
        onClick={onToggle}
        data-testid="status-button"
        data-tour="statuses"
        data-ux-id="status-button"
      >
        <span className="cap-dot" aria-hidden data-testid="status-button-dot" data-ux-id="status-button-dot" />
        <svg className="st-caret" viewBox="0 0 24 24" aria-hidden focusable="false" data-testid="status-button-caret" data-ux-id="status-button-caret">
          <polyline points="5 9 12 16 19 9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </span>
  )
}
