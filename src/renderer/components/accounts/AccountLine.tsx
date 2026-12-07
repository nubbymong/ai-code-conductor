// One account's line on the Accounts dashboard (2.1.3-beta.31,
// nubbymong/aicc_planning#534, point 4; it replaces the ledger's LedgerRow):
// its colour, its provider's mark, the name (the email only when there is no
// name, never both), a throwaway's days left from 7 days out, a pill with
// the number of sessions running on it (merged from every place the app
// knows of), one spark, the usage dot with one "N% used" figure (the worst
// account-wide window; "Inactive" where an inactive account's figure was),
// and a sign-in dot. One shape, LINE_PX tall, whatever the account says.
// Off the line: the windows, the plan, a named account's email, the sign-in
// and web session words (the right bar has them).
//
// A click opens the account's details in the right bar; a right-click opens
// LineMenu (the page draws it).
import React from 'react'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import { ProviderMark } from '../sidebar/Badges'
import { ColourChip, titleWhenCut } from '../rows/RowParts'
import { ROW_RULE } from '../rows/layout'
import { throwawayMark } from './dashboard'
import { ACCOUNT_GUTTER_PX, LINE_PX, LINE_TRACKS } from './layout'
import { signInCellOf, type CellText, type LedgerItem } from './ledger'
import { Spark } from './Spark'
import { LineFigureCell, lineFigure } from './UsageCell'
import { DOT_SIZE } from '../usage-dots'

const SIGN_IN_DOT: Readonly<Record<CellText['tone'], string | null>> = {
  plain: 'var(--color-green)',
  warning: 'var(--color-yellow)',
  danger: 'var(--color-red)',
  muted: null,
}

/** The sign-in dot: green signed in, amber soon to end or not quite right,
 *  red signed out; hollow while it is not known. Its words are its name. */
export function SignInDot({ cell, testId = 'accounts-signin-dot' }: { cell: CellText; testId?: string }) {
  const fill = SIGN_IN_DOT[cell.tone]
  return (
    <span
      role="img"
      aria-label={`Sign-in: ${cell.text}`}
      title={`Sign-in: ${cell.text}`}
      className="inline-block rounded-full shrink-0"
      style={{
        width: DOT_SIZE,
        height: DOT_SIZE,
        background: fill ?? 'transparent',
        boxShadow: fill ? undefined : 'inset 0 0 0 1.5px var(--text-muted)',
      }}
      data-testid={testId}
      data-tone={cell.tone}
    />
  )
}

export interface AccountLineProps {
  item: LedgerItem
  now: number
  /** Today, YYYY-MM-DD (localDay). */
  today: string
  theme: 'dark' | 'light'
  /** The page's first drawing, before the first reading. */
  reading: boolean
  selected: boolean
  nameOf: (profileId: string) => string | undefined
  onOpen: (key: string) => void
  onMenu: (key: string, at: { x: number; y: number }) => void
}

export function AccountLine({ item, now, today, theme, reading, selected, nameOf, onOpen, onMenu }: AccountLineProps) {
  const figure = lineFigure(item, now, reading)
  const mark = throwawayMark(item, today)
  const count = item.sessions.length
  const colour = resolveIdentityColor(item.colourKey as IdentityColorKey, theme)
  const signIn = signInCellOf(item, now, nameOf)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${item.name}: open details`}
      onClick={() => onOpen(item.key)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(item.key) }
        else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault()
          const r = e.currentTarget.getBoundingClientRect()
          onMenu(item.key, { x: r.left + ACCOUNT_GUTTER_PX, y: r.bottom })
        }
      }}
      onContextMenu={(e) => { e.preventDefault(); onMenu(item.key, { x: e.clientX, y: e.clientY }) }}
      className={`grid ${LINE_TRACKS} items-center gap-x-3 -mx-3 px-3 cursor-pointer focus-ring transition-colors hover:bg-[var(--surface-raised)]`}
      style={{ height: LINE_PX, borderBottom: `1px solid ${ROW_RULE}`, background: selected ? 'var(--surface-overlay)' : undefined }}
      data-testid="accounts-row"
      data-account-key={item.key}
      data-state={item.entry.state}
      data-selected={selected ? 'true' : 'false'}
      data-colour={item.colourKey}
    >
      <span className="flex items-center min-w-0">
        {/* The chip and the provider's mark sit in the gutter, so the name
            starts where the column and group headings do. */}
        <span className="flex items-center gap-2 shrink-0" style={{ width: ACCOUNT_GUTTER_PX }} data-testid="accounts-line-gutter">
          <ColourChip colour={colour} aria-hidden />
          <ProviderMark providerId={item.providerId} size={14} mono />
        </span>
        <span
          className="text-[13px] leading-5 truncate min-w-0"
          style={{ color: 'var(--text-primary)' }}
          onMouseEnter={titleWhenCut(item.name)}
          data-testid="accounts-line-name"
        >
          {item.name}
        </span>
        {mark && (
          <span
            className="ml-2 text-[11px] leading-4 tabular-nums whitespace-nowrap shrink-0"
            style={{ color: mark.red ? 'var(--status-danger)' : 'var(--text-muted)' }}
            title={mark.title}
            data-testid="accounts-line-throwaway"
            data-red={mark.red ? 'true' : 'false'}
          >
            {mark.text}
          </span>
        )}
      </span>
      <span className="flex justify-center">
        {count > 0 && (
          <span
            className="h-[18px] min-w-[22px] px-1.5 rounded-full inline-flex items-center justify-center text-[11px] tabular-nums"
            style={{ background: 'var(--surface-overlay)', color: 'var(--text-primary)', border: '1px solid var(--border-strong)' }}
            title={item.sessions.map((s) => s.title).join(', ')}
            aria-label={`${count} ${count === 1 ? 'session' : 'sessions'} running`}
            data-testid="accounts-line-pill"
          >
            {count}
          </span>
        )}
      </span>
      <span className="flex min-w-0">
        <Spark history={item.history} today={today} rag={figure.kind === 'figure' ? figure.rag : null} />
      </span>
      <span className="flex min-w-0"><LineFigureCell figure={figure} /></span>
      <span className="flex justify-center"><SignInDot cell={signIn} /></span>
    </div>
  )
}
