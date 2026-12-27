// The frame of the two pages after an update (2.1.3-beta.45, the approved drawing): the field behind them, the top bar with the brand label and the
// window's buttons, and the foot with Back, the dots and the way on. It holds what a page over the whole window holds: Tab stays inside it, Escape closes
// nothing, Enter on the page is the way on, the focus starts on the heading, and the top bar moves the window. It reads the theme, to choose the label
// drawn for it, and nothing else.
import React, { useEffect, useLayoutEffect, useRef } from 'react'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { useContainFocus } from '../../onboarding/contain-focus'
import { WaitEdge } from '../../components/ui/Waiting'
import { APP_NAME } from '../../../shared/app-name'
import lockupDark from '../../assets/ai-dev-conductor-lockup-dark.png'
import lockupLight from '../../assets/ai-dev-conductor-lockup-light.png'
import { BACK, pageOf } from '../update-words'
import './look.css'

/** The brand label for the theme in use. */
export function useLockup(): string {
  return useResolvedTheme() === 'light' ? lockupLight : lockupDark
}

/** The drawn sizes: the page is as drawn at the first, as drawn large at the second, and grows evenly between them. */
export const DRAWN_SMALL = { width: 1100, height: 700 }
export const DRAWN_LARGE = { width: 1500, height: 940 }

/** How far between the two drawn sizes a window is, 0 to 1. */
export function growth(width: number, height: number): number {
  const k = Math.min((width - DRAWN_SMALL.width) / (DRAWN_LARGE.width - DRAWN_SMALL.width), (height - DRAWN_SMALL.height) / (DRAWN_LARGE.height - DRAWN_SMALL.height))
  return Math.max(0, Math.min(1, Number.isFinite(k) ? k : 0))
}

/** Writes how far the element has grown onto it (--lk-k, and data-large at the large drawn size), and again whenever its size changes. */
export function useGrowth(ref: React.RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const write = (): void => {
      const k = growth(el.clientWidth, el.clientHeight)
      el.style.setProperty('--lk-k', k.toFixed(4))
      el.toggleAttribute('data-large', k >= 1)
    }
    write()
    if (typeof ResizeObserver === 'undefined') return
    const seen = new ResizeObserver(write)
    seen.observe(el)
    return () => seen.disconnect()
  }, [ref])
}

export interface FootButton { word: string; onPress: () => void }

export interface LookFrameProps {
  /** The page: `new` is What's new, `needs` is Finish setting up. */
  page: 'new' | 'needs'
  mac?: boolean
  /** The window's own buttons, as the app draws them (none on a Mac). */
  windowControls?: React.ReactNode
  /** Back; left out where there is no page before. */
  onBack?: () => void
  /** The dots: which page of how many. Left out where there is one page. */
  dots?: { at: number; of: number }
  /** The blue button for every machine at once. With it, the way on is the outlined one. */
  all?: FootButton
  /** The way on. `second`: outlined, as another button on the page is the blue one. `busy`: it waits for an answer, and a press does nothing. */
  main: FootButton & { second?: boolean; busy?: boolean }
  children: React.ReactNode
}

/** Keys that press Enter for themselves: a press on any of these is its own. */
const OWN_ENTER = 'button, a, input, textarea, select, [role="button"], [role="radio"], [contenteditable="true"]'

export function LookFrame({ page, mac = false, windowControls, onBack, dots, all, main, children }: LookFrameProps) {
  const root = useRef<HTMLDivElement>(null)
  const lockup = useLockup()
  useGrowth(root)
  useContainFocus(root, true)
  // A page opens with the focus on its heading; a focus already inside it stays (a field that is asked for).
  useEffect(() => {
    const el = root.current
    if (el && !el.contains(document.activeElement)) el.querySelector<HTMLElement>('h1')?.focus()
  }, [page])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return }
    if (e.key !== 'Enter' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.target instanceof Element && e.target.closest(OWN_ENTER)) return
    e.preventDefault()
    if (!main.busy) main.onPress()
  }

  return (
    <div ref={root} className="lk-root lk-frame" data-at={page} data-mac={mac ? '' : undefined} onKeyDown={onKeyDown} data-testid="look-frame">
      <div className="lk-field-bg" aria-hidden="true"><span className="lk-glow" /><span className="lk-ring lk-r1" /><span className="lk-ring lk-r2" /><span className="lk-ring lk-r3" /></div>
      <div className="lk-top titlebar-drag">
        <img className="lk-top-lock" alt={APP_NAME} src={lockup} data-testid="look-brand" />
        {!mac && windowControls ? <div className="lk-winctl">{windowControls}</div> : null}
      </div>
      <div className="lk-pages"><div className="lk-page" data-page={page}>{children}</div></div>
      <div className="lk-foot">
        {onBack && <button type="button" className="lk-back" onClick={onBack} data-testid="look-back">{BACK}</button>}
        <span className="lk-foot-gap" aria-hidden="true" />
        {dots && dots.of > 1 && (
          <span className="lk-dots" role="img" aria-label={pageOf(dots.at, dots.of)} data-testid="look-dots">
            {Array.from({ length: dots.of }, (_, i) => <i key={i} className={i + 1 === dots.at ? 'lk-on' : undefined} />)}
          </span>
        )}
        {all && <button type="button" className="lk-cta" onClick={all.onPress} data-testid="look-set-up-all">{all.word}</button>}
        <span className="lk-main-wrap">
          <button
            type="button" className={`lk-cta${all || main.second ? ' lk-second' : ''}`} aria-disabled={main.busy || undefined} aria-busy={main.busy || undefined}
            onClick={main.busy ? undefined : main.onPress} data-testid="look-main"
          >
            {main.word}
          </button>
          {main.busy && <WaitEdge word="Reading" showWord={false} appearAfterMs={0} testId="look-main-wait" />}
        </span>
      </div>
    </div>
  )
}
