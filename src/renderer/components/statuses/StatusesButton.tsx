import React from 'react'
import { buttonTitle, type PartTone } from '../../lib/titleStatus'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): the one button of the fold, just left of the
 * theme toggle: a dot in the worst state still inside, and a caret. It opens the fly-out of every group, each with
 * its pin. A real button that names its popup, says it is expanded, and in its hover says the worst word.
 *
 * With the fly-out open, the button hears Escape (it closes, focus stays here) and closes it when focus leaves the button
 * for anything that is not in the fly-out: the fly-out's own handlers only hear what happens inside it, and a keyboard
 * user who steps back from its first control onto the button would otherwise leave it open behind them.
 */
export function StatusesButton({ dot, open, flyoutId, onToggle, onEscape, onLeave, buttonRef }: {
  dot: { tone: PartTone; word: string | null }
  open: boolean
  flyoutId: string
  onToggle: () => void
  /** Escape pressed on the button. */
  onEscape?: () => void
  /** Focus left the button for `next` (null: for nothing on the page). */
  onLeave?: (next: Node | null) => void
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
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !open) return
          e.stopPropagation()
          e.preventDefault()
          onEscape?.()
        }}
        onBlur={(e) => { if (open) onLeave?.(e.relatedTarget as Node | null) }}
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
