// The frame of one page of the short setup (2.1.3-beta.45, the approved drawing): the app's mark and name with the
// window's own buttons at the top, a heading and at most one line, the page, and Back, the dots and Next below. Tab
// stays inside it, and Escape does nothing here: a setup is not closed by a key.
import React, { useEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { APP_NAME } from '../../shared/app-name'
import { BrandMark } from '../components/BrandMark'
import { PrereleaseChip } from '../components/PrereleaseChip'
import { WindowControls } from '../components/WindowControls'
import { WaitEdge } from '../components/ui/Waiting'
import { useContainFocus } from '../onboarding/contain-focus'
import './setup.css'

export interface SetupPageProps {
  /** The page's own id, for its test ids and styles. */
  id: string
  heading: string
  /** The app's mark stands before the heading (the drawing's page of what the app adds). */
  headingMark?: boolean
  /** The app's mark stands above the heading (the drawing's first page). */
  brand?: boolean
  /** The one line under the heading. */
  line?: ReactNode
  /** 1-based, with how many there are. */
  step: number
  steps: number
  /** Not given: the page has no Back. */
  onBack?: () => void
  onNext: () => void
  /** The main button's word: Next, or Start on the last page. */
  nextWord?: string
  /** The main button waits for an answer: it says so, and a press does nothing. */
  busy?: boolean
  /** The main button is held: it says so, and pressing it asks the page to say why. */
  held?: boolean
  onHeldPress?: () => void
  /** A quiet line under the main button. */
  underNext?: ReactNode
  /** What the page puts focus on when it opens. Not given: the heading. */
  focusRef?: RefObject<HTMLElement | null>
  /** The focused field's text is selected too. */
  selectOnFocus?: boolean
  /** The page is wider than a column of words. */
  wide?: boolean
  /** The page draws its own heading (id `setup-h-<id>`) and names it in `focusRef`. */
  headless?: boolean
  /** A second button before the main one. */
  beforeNext?: ReactNode
  /** The main button is drawn as the quieter way on. */
  quiet?: boolean
  children: ReactNode
}

/** Keys that press the main button for themselves: a press on any of these is its own. */
const OWN_ENTER = 'button, a, input, textarea, select, [role="button"], [role="radio"], [contenteditable="true"]'

export function SetupPage(props: SetupPageProps) {
  const { id, heading, headingMark, brand, line, step, steps, onBack, onNext, nextWord = 'Next', busy = false, held = false, onHeldPress, underNext, focusRef, selectOnFocus, wide, headless, beforeNext, quiet, children } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useContainFocus(rootRef, true)

  // Each page opens with focus where the drawing puts it.
  useEffect(() => {
    const to = focusRef?.current ?? headingRef.current
    to?.focus()
    if (selectOnFocus && to instanceof HTMLInputElement) to.select()
  }, [id, focusRef, selectOnFocus])

  const press = () => { if (busy) return; if (held) onHeldPress?.(); else onNext() }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return }
    if (e.key !== 'Enter' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.target instanceof Element && e.target.closest(OWN_ENTER)) return
    e.preventDefault()
    press()
  }

  return (
    <div ref={rootRef} className="setup-root" data-testid="setup" onKeyDown={onKeyDown}>
      <div className="setup-field" aria-hidden="true">
        <div className="setup-glow" />
        <div className="setup-ring r1" />
        <div className="setup-ring r2" />
        <div className="setup-ring r3" />
      </div>
      <div className={window.electronPlatform === 'darwin' ? 'setup-top setup-top-mac titlebar-drag' : 'setup-top titlebar-drag'}>
        <BrandMark className="setup-blogo" />
        <span className="setup-bname">{APP_NAME}</span>
        <PrereleaseChip />
        <WindowControls className="setup-winctl" />
      </div>
      <div className="setup-pages">
        <section className="setup-page" data-testid={`setup-page-${id}`} aria-labelledby={`setup-h-${id}`}>
          <div className="setup-scroll">
            <div className={wide ? 'setup-inner setup-inner-wide' : 'setup-inner'}>
              {!headless && brand && <div className="setup-hero"><BrandMark className="setup-hero-mark" /></div>}
              {!headless && (
                <h1 ref={headingRef} className={brand ? 'setup-h' : 'setup-h solo'} id={`setup-h-${id}`} tabIndex={-1} data-testid="setup-heading">
                  {headingMark && <BrandMark className="setup-h-mark" />}
                  {heading}
                </h1>
              )}
              {!headless && line != null && <p className="setup-line" data-testid="setup-line">{line}</p>}
              {children}
            </div>
          </div>
        </section>
      </div>
      <div className="setup-foot">
        {onBack && <button type="button" className="setup-back" data-testid="setup-back" onClick={onBack}>Back</button>}
        <span className="setup-dots" role="img" aria-label={`Page ${step} of ${steps}`} data-testid="setup-steps">
          {Array.from({ length: steps }, (_, i) => <i key={i} className={i === step - 1 ? 'on' : undefined} />)}
        </span>
        {beforeNext}
        <span className="setup-next-wrap relative">
          <button type="button" className={quiet ? 'setup-cta quiet' : 'setup-cta'} data-testid="setup-next" aria-disabled={held || busy ? true : undefined} aria-busy={busy ? true : undefined} onClick={press}>{nextWord}</button>
          {busy && <WaitEdge word="Reading" showWord={false} appearAfterMs={0} testId="setup-next-wait" />}
          {underNext}
        </span>
      </div>
    </div>
  )
}
