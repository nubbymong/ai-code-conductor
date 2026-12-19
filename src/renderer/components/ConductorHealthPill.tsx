import React from 'react'
import { CapWord } from './ui/Cap'
import { requestFreezesFocus, requestWeekFocus } from '../lib/week-raise'
import type { Tone } from '../lib/services-reading'
import { useTitleStatusStore } from '../stores/titleStatusStore'

const DOT: Record<Tone, string> = {
  green: 'bg-green',
  amber: 'bg-yellow',
  red: 'bg-red',
  grey: 'bg-overlay0',
}
/** Mockup v7: a cap that is not well is tinted in its tone
 *  and says its word in it (styles.css .cap-part[data-tone]). */
const TONE: Record<Tone, string | undefined> = {
  green: undefined,
  amber: 'warn',
  red: 'down',
  grey: undefined,
}

interface Props {
  open: boolean
  onOpen: () => void
  /** The pill itself, so the overlay can give focus back to it on Escape. */
  buttonRef?: React.Ref<HTMLButtonElement>
  /** The part is folded away (2.1.3-beta.40, the title bar's fold): shut in its place, out of the Tab order and of
   *  assistive technology, as the capsule's other parts are (styles.css .cap-part[data-gone]). */
  gone?: boolean
  /** The fly-out's copy of the part (each part is in one place, but both are in the page): its own test id, and it is not
   *  the bar's Services part to anything that looks for that. */
  flyout?: boolean
}

/**
 * The Services part of the title bar's AI Code Conductor group (2.1.3-beta.33
 * lane V3; the approved mockup v8: [AICC logo | Services | Sentinel], one
 * capsule, as the Claude group is). It opens the Services overlay.
 *
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold): it only draws what the title bar's feed has read
 * (components/statuses/useTitleStatusFeed.ts: the snapshot, the helper cards, Slow, the wrong-hold
 * timeout); the subscriptions and timers it held are the bar's now, so it can be folded away.
 */
export default function ConductorHealthPill({ open, onOpen, buttonRef, gone = false, flyout = false }: Props) {
  const { reading: w, slow, why } = useTitleStatusStore((s) => s.services)
  return (
    <button
      type="button"
      ref={buttonRef}
      onClick={() => {
        // Opened from Slow: Services opens in Advanced, at Freezes today for a slow freeze and at
        // This week for a raised cause. A press that closes it asks it nothing.
        if (slow && !open) { if (why === 'now') requestFreezesFocus(); else requestWeekFocus() }
        onOpen()
      }}
      data-conductor-pill={flyout ? undefined : ''}
      data-testid={flyout ? 'status-services' : 'status-bar-services'}
      data-ux-id={flyout ? 'status-services' : 'status-bar-services'}
      className="cap-part titlebar-no-drag"
      data-tone={TONE[w.tone]}
      data-gone={gone ? '' : undefined}
      aria-hidden={gone || undefined}
      inert={gone || undefined}
      title={w.tip}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-label="Services"
    >
      <span className={`cap-dot rounded-full ${DOT[w.tone]}`} />
      <span>Services</span>
      <CapWord word={w.word} />
    </button>
  )
}
