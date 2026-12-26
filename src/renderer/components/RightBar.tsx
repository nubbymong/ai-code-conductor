// The shared right bar (2.1.3-beta.31, lane L14;
// the approved v3 mockup). One shell for a page's "click for more" bar: the
// Accounts page opens it in three modes (an account's details, add account,
// a saved view's editor), and the Machines page in two more (2.1.3-beta.32,
// lane L6, the approved mockup v3: a machine's bar, and Add a machine).
//
// Built from the GitHub panel's shell (github/GitHubPanel.tsx: the raised
// surface, the hairline on its left, the raised shadow, the identity colour
// down its left edge; its head is PanelHeader's overlay surface and hairline),
// at the canvas review panel's width, 352 px, fixed. Unlike the GitHub panel
// it cannot be dragged wider and carries no session-colour rail: the GitHub
// panel itself is not moved onto this bar (plan D22, screen S19).
//
// The bar enters as the GitHub panel does (styles.css gh-panel-in, off under
// reduced motion). It plays when the bar is mounted, so a page keeps one bar
// mounted while it switches between modes and the entrance plays once per
// opening.
//
// Close: the head's close button, or Escape while focus is inside the bar. A
// control inside that answers Escape itself (a menu, a field that clears)
// marks the key handled, and the bar leaves it alone. Escape from elsewhere on
// the page is the page's own to route.
import React from 'react'
import { DismissButton } from './ui/DismissButton'

/** The bar's one width, in px: the canvas review panel's. */
export const RIGHT_BAR_WIDTH = 352

/** The bar's modes: three on the Accounts page, two on the Machines page.
 *  Each has its own lead mark in the head and its own words for the bar and
 *  for its close button. */
export type RightBarMode = 'details' | 'add' | 'view' | 'machine' | 'add-machine'

const MODE_WORDS: Readonly<Record<RightBarMode, { label: string; close: string }>> = {
  details: { label: 'Details', close: 'Close details' },
  add: { label: 'Add account', close: 'Close' },
  view: { label: 'View', close: 'Close' },
  machine: { label: 'Machine', close: 'Close' },
  'add-machine': { label: 'Add a machine', close: 'Close' },
}

export interface RightBarProps {
  mode: RightBarMode
  /** The head's title: the account's name, "Add account", or the view's name. */
  title: string
  /** The identity colour the bar is about (an account's, or the one picked
   *  while adding): the chip before the title, and the rail down the bar's
   *  left edge. A view has none. */
  accent?: string
  /** The head's own controls, before the close button (the details' "..."). */
  actions?: React.ReactNode
  /** A machine's bar: its state's dot, in place of the chip before the title. */
  lead?: React.ReactNode
  /** A machine's bar: its state's word, quiet, after the title. */
  stateWord?: string
  onClose: () => void
  /** The bar's accessible name; the mode's word when left out. */
  label?: string
  /** The close button's accessible name; the mode's words when left out. */
  closeLabel?: string
  /** The close button, for a caller that puts the focus on it. */
  closeRef?: React.Ref<HTMLButtonElement>
  testId?: string
  children?: React.ReactNode
}

/** The saved view's mark: a bookmark, muted. */
function ViewMark() {
  return (
    <span className="flex shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden data-testid="right-bar-view-mark">
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
        <path d="M3 1.5h6v9L6 8.3 3 10.5z" />
      </svg>
    </span>
  )
}

/** The state word beside the title: lavender over muted, as the approved
 *  mockup v3's R2 draws it (.rb-state), so it reads as the machine's state
 *  and not as a hint. */
export const STATE_WORD_COLOUR = 'color-mix(in srgb, var(--color-lavender) 70%, var(--text-muted))'

export function RightBar({ mode, title, accent, actions, lead, stateWord, onClose, label, closeLabel, closeRef, testId = 'right-bar', children }: RightBarProps) {
  const words = MODE_WORDS[mode]
  const rail = mode === 'view' || !accent ? 'transparent' : accent
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
    e.preventDefault()
    onClose()
  }
  return (
    <aside
      className="gh-panel-in relative z-[1] shrink-0 flex flex-col min-h-0 text-[12px] border-l"
      style={{
        width: RIGHT_BAR_WIDTH,
        minWidth: RIGHT_BAR_WIDTH,
        maxWidth: RIGHT_BAR_WIDTH,
        background: 'var(--surface-raised)',
        borderColor: 'var(--border-subtle)',
        boxShadow: `var(--shadow-raised), var(--highlight-inset), inset 2px 0 0 color-mix(in srgb, ${rail} 45%, transparent)`,
      }}
      aria-label={label ?? words.label}
      onKeyDown={onKeyDown}
      data-mode={mode}
      data-testid={testId}
    >
      <header
        className="flex items-center gap-2 shrink-0 h-[41px] pl-4 pr-2"
        style={{ background: 'var(--surface-overlay)', borderBottom: '1px solid var(--border-subtle)' }}
      >
        {mode === 'view' ? (
          <ViewMark />
        ) : lead ? (
          <span className="flex shrink-0 mr-[5px]" data-testid={`${testId}-lead`}>{lead}</span>
        ) : accent ? (
          <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: accent }} aria-hidden data-testid={`${testId}-chip`} />
        ) : null}
        <span
          className="min-w-0 truncate text-[13px] leading-5 font-semibold"
          style={{ color: 'var(--text-primary)' }}
          title={title}
          data-testid={`${testId}-title`}
        >
          {title}
        </span>
        {stateWord && (
          <span className="shrink-0 text-[11px] leading-5 whitespace-nowrap" style={{ color: STATE_WORD_COLOUR }} data-testid={`${testId}-state`}>{stateWord}</span>
        )}
        <span className="flex-1" />
        {actions}
        <DismissButton ref={closeRef} onClick={onClose} label={closeLabel ?? words.close} data-testid={`${testId}-close`} />
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto" data-testid={`${testId}-body`}>
        {children}
      </div>
    </aside>
  )
}

const QUIET = 'text-[11px] font-normal tabular-nums'

/** One section of the bar's body: a hairline above every section but the
 *  first, an optional heading, then its content. Beside the heading, quiet,
 *  an optional `count` ("Running 3"); at its far end an optional `aside`
 *  ("Last reading 12 min ago"). */
export function RightBarSection({ heading, count, aside, action, testId, children }: {
  heading?: string
  count?: React.ReactNode
  aside?: React.ReactNode
  /** A button at the end of the heading's line, after `aside`: beside the
   *  heading, not inside it, and centred on its words, so it adds no height. */
  action?: React.ReactNode
  testId?: string
  children?: React.ReactNode
}) {
  const head = heading && (
    <h3 className={`flex items-baseline gap-2 h-7 text-[12px] leading-5 font-medium whitespace-nowrap${action ? ' flex-1 min-w-0' : ''}`} style={{ color: 'var(--text-secondary)' }}>
      <span>{heading}</span>
      {count !== undefined && <span className={QUIET} style={{ color: 'var(--text-muted)' }}>{count}</span>}
      {aside !== undefined && (
        <span className={`ml-auto min-w-0 truncate ${QUIET}`} style={{ color: 'var(--text-muted)' }}>{aside}</span>
      )}
    </h3>
  )
  return (
    <section
      className="px-4 pt-3 pb-4 border-t first:border-t-0 first:pt-4"
      style={{ borderColor: 'var(--border-subtle)' }}
      data-testid={testId}
    >
      {head && action ? <div className="flex items-start gap-2">{head}<span className="shrink-0 h-5 flex items-center">{action}</span></div> : head}
      {children}
    </section>
  )
}
