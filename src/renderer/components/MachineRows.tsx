import React from 'react'
import type { RowTone } from '../utils/machineList'

// The one-line rows on the Machines page's cards (2.1.3-beta.23,
// aicc_planning#464; the approved mockup "machines-464"): a small mark, a
// name, a dot with a few words of state, and small row buttons. A state's
// longer sentence is its hover text, and a screen reader hears it after the
// words, so nothing it said before is lost.

/** Each tone's dot. */
export const ROW_DOT: Readonly<Record<RowTone, React.CSSProperties>> = {
  ok: { background: 'var(--status-success)' },
  warn: { background: 'var(--status-warning)' },
  info: { background: 'var(--status-info)' },
  none: { background: 'transparent', border: '1.5px solid var(--text-muted)' },
}

/** A row's grid: mark, name, state, buttons. */
export const ROW_CLASS = 'grid items-center gap-x-2.5 min-h-[28px] text-xs leading-4'

export function RowDot({ tone, className = '' }: { tone: RowTone; className?: string }) {
  return <span className={`w-[7px] h-[7px] rounded-full shrink-0 box-border ${className}`} style={ROW_DOT[tone]} aria-hidden="true" />
}

/** A row's state: its dot and short words, with `more` (the longer
 *  sentence) as the hover text and read out after the words. */
export function RowState({ tone, text, more, muted = false, testId, moreTestId }: {
  tone: RowTone
  text: string
  more?: string
  muted?: boolean
  testId?: string
  moreTestId?: string
}) {
  return (
    <span
      className="inline-flex items-start gap-1.5 min-w-0"
      style={{ color: muted ? 'var(--text-muted)' : 'var(--text-secondary)' }}
      title={more}
      data-testid={testId}
      data-tone={tone}
    >
      <RowDot tone={tone} className="mt-[4.5px]" />
      <span className="min-w-0 break-words">
        {text}
        {more && <span className="sr-only" data-testid={moreTestId}>{`. ${more}`}</span>}
      </span>
    </span>
  )
}

/** A small button on a row (the mockup's "rowbtn"); `danger` for End. */
export function RowButton({ danger = false, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type="button"
      className="inline-flex items-center rounded-md border px-2 py-0.5 text-[11.5px] leading-4 font-medium whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed focus-ring"
      style={danger
        ? { borderColor: 'color-mix(in srgb, var(--status-danger) 40%, transparent)', color: 'var(--status-danger)' }
        : { borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
      {...rest}
    >
      {children}
    </button>
  )
}

/** The small terminal mark a held terminal's or a kept session's row leads with. */
export function TerminalBadge({ title }: { title: string }) {
  return (
    <span
      className="inline-flex items-center justify-center w-4 h-4 rounded shrink-0"
      style={{ background: 'color-mix(in srgb, var(--text-muted) 18%, transparent)', color: 'var(--text-secondary)' }}
      title={title}
      aria-hidden="true"
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="4 6 10 12 4 18" fill="none" />
        <rect x="12.5" y="14.5" width="8" height="4" rx="1" stroke="none" />
      </svg>
    </span>
  )
}
