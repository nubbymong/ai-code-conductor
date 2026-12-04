import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RowTone } from '../utils/machineList'
import type { ProviderId } from '../../shared/providers'
import { resolveIdentityColor } from '../../shared/identity-colors'
import { useClaudeOff } from '../lib/claudeOff'
import { usesCodex } from '../onboarding/provider-choice'
import { useSettingsStore } from '../stores/settingsStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useResolvedTheme } from '../hooks/useThemeController'
import { ledgerItems } from './accounts/ledger'
import type { AccountsPageData } from './accounts/model'
import { ColourChip } from './rows/RowParts'
import { ROW_RULE } from './rows/layout'

// The rows on the Machines page's cards.
//
// 2.1.3-beta.23 (aicc_planning#464; the approved mockup "machines-464"): a
// small mark, a name, a dot with a few words of state, and small row
// buttons. A state's longer sentence is its hover text, and a screen reader
// hears it after the words, so nothing it said before is lost. A machine's
// accounts fold still draws its rows that way (planning #518 step 1 leaves it
// in its shipped shape until step 2 takes it away).
//
// Planning #518 (the approved mockup "machines-uniform" v4, sections 2, 3, 6
// and 7): the Accounts page's row language. A machine is one card; the
// sessions running on it are session rows (two 20 px lines: the tab's name
// and its state; the account it runs on, its kind and start time, with its
// buttons under the state), in as many columns as fit. Both of the page's
// lists, This computer's and each other machine's, are drawn by these parts.

/** Each tone's dot. */
const ROW_DOT: Readonly<Record<RowTone, React.CSSProperties>> = {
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

// ---------------------------------------------------------------------------
// Planning #518: a machine's card.

/** A machine's card (section 3): the surface an open Accounts line has, its
 *  own stacking context for the mark (MachineMark: in its 44 px box at the
 *  padding corner, beside the text and 12 px before its edge, with nothing
 *  over it), 16 px padding, radius 10. Cards stack full width, 10 px apart. */
export const MACHINE_CARD_CLASS = 'relative isolate block min-w-0 p-4 rounded-[10px]'

/** The card's fill and border; the machine being added has a dashed one. */
export function machineCardStyle(adding = false): React.CSSProperties {
  return { background: 'var(--surface-panel)', border: adding ? '1px dashed var(--border-strong)' : '1px solid var(--border-subtle)' }
}

/** The text edge inside a card (section 2): 56 px in from its padding, the
 *  mark's 44 px box and its 12 px gap left of it. The machine's name, its
 *  facts, list headings and the rows' text all start there. */
export const CARD_TEXT_EDGE = 'pl-14'

/** A card's head (section 2): the machine's name with its status, the facts
 *  line, then anything else under them, from the text edge; its buttons at
 *  the right. */
export function MachineHead({ name, nameTitle, nameLevel: Name = 'span', status, facts, children, actions }: {
  name: string
  nameTitle?: string
  /** This computer's name is the page's first heading; another machine's is not. */
  nameLevel?: 'h2' | 'span'
  status?: React.ReactNode
  facts?: React.ReactNode
  children?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className={`flex items-start gap-3 ${CARD_TEXT_EDGE}`}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap min-h-[20px]">
          <Name className="text-[14px] leading-5 font-medium truncate min-w-0" style={{ color: 'var(--text-primary)' }} title={nameTitle}>{name}</Name>
          {status}
        </div>
        {facts}
        {children}
      </div>
      {actions && <div className="flex items-center gap-1.5 shrink-0 -mt-0.5">{actions}</div>}
    </div>
  )
}

/** A card's facts line (section 2): 12 px quiet text, each fact after a
 *  middle dot, wrapping with no dot at a line's start (styles.css
 *  .machine-facts). */
export function Facts({ children }: { children: React.ReactNode }) {
  return (
    <div className="machine-facts mt-1 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }}>
      <div>{children}</div>
    </div>
  )
}

/** One fact on that line. `group`: facts read as one thing (a machine's
 *  CLIs), each laid out as a fact of its own. */
export function Fact({ group = false, className = '', children, ...rest }: { group?: boolean; className?: string; children: React.ReactNode } & Pick<React.HTMLAttributes<HTMLSpanElement>, 'title' | 'role' | 'aria-live' | 'style'> & { 'data-testid'?: string; 'data-tone'?: string }) {
  return <span className={`${group ? 'machine-fact-group' : 'machine-fact'}${className ? ` ${className}` : ''}`} {...rest}>{children}</span>
}

/** A machine's system and architecture, as one fact: its name, then its
 *  architecture as a small mono chip. */
export function SystemFact({ os, arch, muted = false, testId, archTestId }: { os: string; arch?: string; muted?: boolean; testId: string; archTestId?: string }) {
  return (
    <Fact data-testid={testId}>
      <span style={{ color: muted ? 'var(--text-muted)' : 'var(--text-secondary)' }}>{os}</span>
      {arch && <span className="font-mono text-[10.5px] leading-[14px] px-[5px] rounded border" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }} data-testid={archTestId}>{arch}</span>}
    </Fact>
  )
}

/** A machine's status: the one tinted pill on the page (section 4). */
export function HeadPill({ color, title, testId, tone, children }: { color: string; title?: string; testId?: string; tone?: string; children: React.ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[11px] leading-4 font-medium px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
      title={title}
      data-testid={testId}
      data-tone={tone}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} aria-hidden="true" />
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Planning #518: the session lists.

/** A session list's column is at least this wide: a row's question keeps
 *  both its buttons beside it (section 7). */
export const SESSION_COLUMN_PX = 392
/** The room between a list's columns. */
export const SESSION_COLUMN_GAP_PX = 32
/** A row's state track (section 4): its longest words, "No tab, ends soon"
 *  (104 px of the 107 px beside the dot), and its widest pair of buttons,
 *  Re-attach and End (120 px), fit. */
export const STATE_TRACK_PX = 124

/** How many columns a list this wide has: as many as fit at
 *  SESSION_COLUMN_PX each with SESSION_COLUMN_GAP_PX between, and always
 *  one (the styles' auto-fill makes the same count). */
export function columnsThatFit(width: number): number {
  if (!(width > 0)) return 1
  return Math.max(1, Math.floor((width + SESSION_COLUMN_GAP_PX) / (SESSION_COLUMN_PX + SESSION_COLUMN_GAP_PX)))
}

/** A list's rows over its columns (section 7): shared evenly, filled down
 *  each column, the earlier columns taking the remainder (4 rows over 3
 *  columns are 2, 1, 1; 5 are 2, 2, 1). No column is left empty while there
 *  are as many rows as columns, and a row's column comes from its place in
 *  the list and the list's length alone. */
export function shareRows<T>(rows: readonly T[], fit: number): T[][] {
  const count = Math.max(1, Math.min(Math.floor(fit) || 1, rows.length))
  const base = Math.floor(rows.length / count)
  const extra = rows.length % count
  const out: T[][] = []
  for (let c = 0, k = 0; c < count; c++) {
    const take = base + (c < extra ? 1 : 0)
    out.push(rows.slice(k, k + take))
    k += take
  }
  return out
}

/** A list of session rows in columns (section 7), one list to a screen
 *  reader: the list role on it, the list-item role on its rows, and the
 *  column boxes say nothing. A column's width comes from the list's width
 *  alone (the styles' auto-fill), never from how many rows it holds. */
export function SessionColumns({ label, testId, children }: { label: string; testId?: string; children: React.ReactElement[] }) {
  const list = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return undefined
    const measure = () => setFit(columnsThatFit(el.clientWidth))
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const columns = shareRows(children, fit)
  return (
    <div
      ref={list}
      role="list"
      aria-label={label}
      className="ml-[30px] border-t grid gap-x-8 items-start"
      style={{ borderColor: ROW_RULE, gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${SESSION_COLUMN_PX}px), 1fr))` }}
      data-testid={testId}
      data-cols={columns.length}
    >
      {columns.map((rows, i) => <div key={i} role="presentation" className="min-w-0">{rows}</div>)}
    </div>
  )
}

/** A session row's state (section 4): a 7 px dot that takes the tone and a
 *  few words in one line; the sentence is the hover text and what a screen
 *  reader hears after the words. */
function SessionState({ tone, text, more, testId }: { tone: RowTone; text: string; more?: string; testId: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0 pl-1 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }} title={more} data-testid={testId} data-tone={tone}>
      <RowDot tone={tone} />
      <span className="min-w-0 truncate">
        {text}
        {more && <span className="sr-only">{`. ${more}`}</span>}
      </span>
    </span>
  )
}

/** The account a session runs on, as its row names it: the Accounts page's
 *  name and colour for it. */
export interface RowAccount { name: string; colour: string }

/** One session on a machine (sections 2 and 5): line 1 its terminal badge,
 *  its tab's name and its state; line 2 the account it runs on (chip and
 *  name), then its facts (its kind, when it started), with its buttons under
 *  the state. `question`: the End question, under the row. */
export function SessionRow({ rowRef, testId, idData, label, badgeTitle, state, account, facts, factsTitle, factsTestId, buttons, question }: {
  rowRef?: React.Ref<HTMLDivElement>
  testId: string
  /** Where the row keeps its session's id: a held terminal's in data-session-id, a kept session's in data-sid. */
  idData: { 'data-session-id': string } | { 'data-sid': string }
  label: string
  badgeTitle: string
  state: { tone: RowTone; text: string; more?: string; testId: string }
  account?: RowAccount
  facts: string[]
  factsTitle?: string
  factsTestId: string
  buttons: React.ReactNode
  question?: React.ReactNode
}) {
  const parts: React.ReactNode[] = []
  // Line 2 is the quiet colour; the account's name stands out of it.
  if (account) parts.push(<span key="who" style={{ color: 'var(--text-secondary)' }}>{account.name}</span>)
  for (const f of facts) parts.push(<React.Fragment key={`f${parts.length}`}>{f}</React.Fragment>)
  return (
    <div ref={rowRef} role="listitem" className="border-b" style={{ borderColor: ROW_RULE }} data-testid={testId} {...idData}>
      <div className="grid grid-cols-[23px_minmax(0,1fr)_124px] grid-rows-[20px_20px] gap-x-[3px] items-center min-h-[64px] py-3">
        <span className="justify-self-end w-4 h-5 mr-[3px] flex items-center justify-center"><TerminalBadge title={badgeTitle} /></span>
        <span className="min-w-0 truncate text-[13px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }} title={label}>{label}</span>
        <SessionState tone={state.tone} text={state.text} more={state.more} testId={state.testId} />
        <span className="justify-self-end w-4 h-5 flex items-center justify-center" aria-hidden="true">{account && <ColourChip colour={account.colour} />}</span>
        <span className="min-w-0 truncate text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} title={factsTitle} data-testid={factsTestId}>
          {parts.map((p, i) => (
            <React.Fragment key={i}>
              {i > 0 && <>{' '}<span className="mx-[3px]" aria-hidden="true">{'·'}</span>{' '}</>}
              {p}
            </React.Fragment>
          ))}
        </span>
        <span className="justify-self-end h-5 flex items-center justify-end gap-1.5">{buttons}</span>
      </div>
      {question}
    </div>
  )
}

/** The End question under a row (section 5): a tinted block, its words, the
 *  solid danger button and Keep it. */
export const ROW_QUESTION_CLASS = 'flex items-center gap-2 flex-wrap rounded-md px-2.5 py-2 mb-3 ml-[26px]'
export const QUESTION_STYLE: React.CSSProperties = { background: 'color-mix(in srgb, var(--status-danger) 9%, transparent)', border: '1px solid color-mix(in srgb, var(--status-danger) 40%, transparent)' }

/**
 * The account a session runs on, by its provider and id, as the Accounts
 * page names and colours it (section 1): from the same lookup the page draws
 * its lines with (accounts/ledger.ts ledgerItems), fed from the stores the
 * app keeps without the page's own reads, so a session's row and the
 * account's line never disagree. Undefined for an id the app does not hold.
 */
export function useRowAccounts(): (provider: ProviderId, id: string | undefined) => RowAccount | undefined {
  const claudeOff = useClaudeOff()
  const codexOn = useSettingsStore((s) => usesCodex(s.settings))
  const colourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const theme = useResolvedTheme()
  return useMemo(() => {
    const data: AccountsPageData = {
      now: Date.now(),
      platform: (window.electronPlatform as AccountsPageData['platform']) ?? 'win32',
      profiles: { on: !claudeOff, list: claudeOff ? [] : profiles, auth: {}, usage: {}, lastOkAt: {}, web: {}, cliAuthMethod: {}, colourOverrides },
      registry: { on: codexOn, usage: {}, web: {} },
      accounts: snapshot,
      running: {},
      sort: undefined,
      provider: undefined,
    }
    const byKey = new Map(ledgerItems(data).map((i) => [`${i.providerId}:${i.account.id}`, { name: i.name, colour: resolveIdentityColor(i.colourKey, theme) }] as const))
    return (provider, id) => (id ? byKey.get(`${provider}:${id}`) : undefined)
  }, [claudeOff, codexOn, colourOverrides, profiles, snapshot, theme])
}
