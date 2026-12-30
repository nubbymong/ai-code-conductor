// The pieces every state of a sign-in shares: the mark with the account's
// name, the row of buttons, and a list to choose one thing from. Dumb parts:
// what they show is given, what a press does is a callback.
import React, { createContext, useContext, useRef, type ReactNode } from 'react'
import type { ProviderId } from '../../../../shared/providers'
import { HarnessGlyph } from '../../sidebar/Badges'
import type { DialogButtonProps } from '../../ui/Dialog'
import { SHOW_WORD } from '../words'

/** Set by the window, whose buttons keep the dialog's size. Elsewhere the
 *  parts are in the right-hand bar, whose buttons are 32 px. */
export const InWindow = createContext(false)

type ButtonLook = Pick<DialogButtonProps, 'variant' | 'size' | 'className' | 'style'>

/** What makes a DialogButton one of a sign-in's, to be spread onto it: in the
 *  bar the bar's own 32 px, where the second of two is an outline and a way
 *  back (`ghost`) is words alone; in the window the dialog's size. */
export function useSignInLook() {
  const inWindow = useContext(InWindow)
  return (variant: 'primary' | 'secondary' | 'ghost', more: Pick<ButtonLook, 'className' | 'style'> = {}): ButtonLook => {
    const { className = '', style } = more
    if (inWindow) return { variant, size: 'md', className, style }
    const outline = variant !== 'secondary' ? undefined : { background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--border-strong)' }
    return { variant, className: `h-8! px-3.5! rounded-[7px]! text-[12.5px]! font-medium! ${className}`, style: { ...outline, ...style } }
  }
}

/** The assistant's mark, large, over the account's name. `children`: a line
 *  directly under the name. */
export function AccountHead({ providerId, name, children }: { providerId: ProviderId; name: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 pt-2 pb-1" data-testid="sign-in-head">
      <span data-harness={providerId} style={{ color: 'var(--h, var(--text-muted))' }}>
        <HarnessGlyph harness={providerId} size={36} />
      </span>
      <span className="text-[15px] font-semibold text-center break-all" style={{ color: 'var(--text-primary)' }} data-testid="sign-in-head-name">{name}</span>
      {children}
    </div>
  )
}

/** A step's buttons: centred under a wait, at the right under a form. */
export function ActionRow({ children, align = 'center' }: { children: ReactNode; align?: 'center' | 'end' }) {
  return <div className={`flex flex-wrap items-center ${align === 'end' ? 'justify-end' : 'justify-center'} gap-3 pt-1`}>{children}</div>
}

/** Show: a link to the sign-in that stands in the way. */
export function ShowButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 text-[12px] rounded focus-ring hover:underline" style={{ color: 'var(--brand)' }} data-testid="sign-in-show">
      {SHOW_WORD}
    </button>
  )
}

export interface RadioRow {
  key: string
  title: string
  sub?: string
  icon?: ReactNode
  /** A short mark after the title: "Experimental", "Used before". */
  pill?: ReactNode
  /** The row's hover. */
  hover?: string
}

/** One choice of a few, as rows in one box: a radio group with one Tab stop;
 *  the arrow keys move and choose. With nothing chosen the first row is the
 *  stop, and no row is checked. */
export function RadioRows({ group, label, labelledBy, rows, chosen, onChoose, autoFocus, dimmed }: {
  /** What is chosen from: the ways to sign in, or which account. */
  group: 'way' | 'who'
  label?: string
  labelledBy?: string
  rows: readonly RadioRow[]
  chosen: string | null
  onChoose: (key: string) => void
  /** The stop takes the dialog's focus on opening. */
  autoFocus?: boolean
  /** Drawn quieter: the choice above is not made yet. */
  dimmed?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const stop = rows.some((r) => r.key === chosen) ? chosen : rows[0]?.key
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step || rows.length === 0) return
    e.preventDefault()
    const here = rows.findIndex((r) => r.key === stop)
    const next = rows[(here + step + rows.length) % rows.length]
    onChoose(next.key)
    ref.current?.querySelector<HTMLElement>(`[data-row="${next.key}"]`)?.focus()
  }
  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      className="rounded-[9px] border overflow-hidden"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-stage)' }}
      onKeyDown={onKey}
      data-testid={group === 'who' ? 'sign-in-who' : 'sign-in-way'}
    >
      {rows.map((r, i) => {
        const on = r.key === chosen
        // While the question waits for its answer, both answers are bright.
        const bright = (on && !dimmed) || (group === 'who' && chosen === null)
        // Drawn quieter, part by part, so the second lines stay readable.
        const faint = dimmed ? { opacity: 0.72 } : undefined
        const fainter = dimmed ? { opacity: 0.9 } : undefined
        return (
          <button
            key={r.key}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={r.key === stop ? 0 : -1}
            title={r.hover}
            onClick={() => onChoose(r.key)}
            className="w-full flex items-center gap-2.5 px-2.5 py-1 text-left focus-ring-strong transition-colors hover:bg-[var(--surface-overlay)]"
            style={{ borderTop: i === 0 ? undefined : '1px solid var(--border-subtle)', color: bright ? 'var(--text-primary)' : 'var(--text-secondary)' }}
            data-row={r.key}
            data-autofocus={autoFocus && r.key === stop ? '' : undefined}
            data-testid={group === 'who' ? `sign-in-who-${r.key}` : `sign-in-way-${r.key}`}
          >
            <span className="w-4 h-4 inline-flex items-center justify-center shrink-0" style={{ color: bright && on ? 'var(--text-primary)' : on ? 'var(--text-secondary)' : 'var(--text-muted)', ...faint }} aria-hidden="true">{r.icon}</span>
            <span className="flex flex-col min-w-0 flex-1">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium leading-[18px]">
                <span className="leading-[18px]" style={faint} data-row-title="">{r.title}</span>
                {r.pill && <span className="inline-flex [&>span]:leading-3 [&>span]:font-normal" style={fainter} data-testid="sign-in-way-pill">{r.pill}</span>}
              </span>
              {r.sub && <span className="text-[11.5px] leading-4" style={{ color: 'var(--text-muted)', ...fainter }} data-row-sub="">{r.sub}</span>}
            </span>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke={dimmed ? 'var(--text-muted)' : 'var(--brand)'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0" style={{ visibility: on ? 'visible' : 'hidden' }}>
              <path d="M2.7 8.7 6.4 12.3 13.3 4.7" />
            </svg>
          </button>
        )
      })}
    </div>
  )
}
