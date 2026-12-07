import React, { useMemo } from 'react'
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
// sessions running on it are session rows. Both of the page's lists, This
// computer's and each other machine's, are drawn by these parts.
// 2.1.3-beta.30 (screens S3 and S4 v2, which the owner approved on 5 Dec
// 2026; v1 was turned down for its busy cards, alignment and spacing): each
// session is one 40 px row of one shared grid (its name; the account it
// runs on and its kind; its state; its buttons at the right), one under
// another on the card's text edge, with no badge.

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

/** A card that ends with its session rows keeps 8 px under the last row,
 *  not its 16 px padding: the 40 px row holds the rest of the room (screens
 *  S3 and S4 v2: `.mcard:has(> .msec:last-child > .rows)`). */
export const ROWS_LAST_PAD = 'pb-2'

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

/** A machine's system and architecture, read as one thing: its name (in the
 *  line's stronger colour), then its architecture as plain quiet text after
 *  a dot, each laid out as a fact of the line (2.1.3-beta.30, screens S3
 *  and S4 v2, as approved: no chip). */
export function SystemFact({ os, arch, muted = false, testId, archTestId }: { os: string; arch?: string; muted?: boolean; testId: string; archTestId?: string }) {
  return (
    <Fact group data-testid={testId}>
      <span className="machine-fact" style={{ color: muted ? 'var(--text-muted)' : 'var(--text-secondary)' }}>{os}</span>
      {arch && <span className="machine-fact" data-testid={archTestId}>{arch}</span>}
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
// Planning #518, as 2.1.3-beta.30's screens S3 and S4 v2 draw it (the owner
// approved them on 5 Dec 2026): the session lists.

/** A session row's grid (screens S3 and S4 v2): its name, the account it
 *  runs on with its kind, its state, its buttons at the right. One 40 px
 *  row, the same columns on every card, This computer's and each other
 *  machine's. */
export const SESSION_ROW_COLUMNS = '176px minmax(0, 1fr) 124px 144px'
/** The room between the row's columns (16 px). */
export const SESSION_ROW_GAP = 'gap-x-4'

/** A card's session list, under its heading: on the card's text edge, with
 *  the heading 12 px under the card's head (its 4 px place here and the
 *  heading's own 8 px over its words) and the list's rule 4 px under the
 *  heading's words. `children`: the heading, then the list. */
export function SessionSection({ testId, children }: { testId?: string; children: React.ReactNode }) {
  return <div className={`mt-1 ${CARD_TEXT_EDGE}`} data-testid={testId}>{children}</div>
}

/** A list of session rows, one under another, one list to a screen reader:
 *  a rule over the first row and between rows, on the card's text edge. */
export function SessionList({ label, testId, children }: { label: string; testId?: string; children: React.ReactNode }) {
  return (
    <div role="list" aria-label={label} className="border-t" style={{ borderColor: ROW_RULE }} data-testid={testId}>
      {children}
    </div>
  )
}

/** A session row's state (section 4): a 7 px dot that takes the tone and a
 *  few words in one line; the sentence is the hover text and what a screen
 *  reader hears after the words. */
function SessionState({ tone, text, more, testId }: { tone: RowTone; text: string; more?: string; testId: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }} title={more} data-testid={testId} data-tone={tone}>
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

/** One session on a machine (screens S3 and S4 v2): one 40 px row of the
 *  shared grid (SESSION_ROW_COLUMNS): its tab's name; the account it runs on
 *  (chip and name), then its facts (its kind, when it started), each after a
 *  dot; its state; its buttons at the right. No badge. `question`: the End
 *  question, under the row. */
export function SessionRow({ rowRef, testId, idData, label, state, account, facts, factsTitle, factsTestId, buttons, question }: {
  rowRef?: React.Ref<HTMLDivElement>
  testId: string
  /** Where the row keeps its session's id: a held terminal's in data-session-id, a kept session's in data-sid. */
  idData: { 'data-session-id': string } | { 'data-sid': string }
  label: string
  state: { tone: RowTone; text: string; more?: string; testId: string }
  account?: RowAccount
  facts: string[]
  factsTitle?: string
  factsTestId: string
  buttons: React.ReactNode
  question?: React.ReactNode
}) {
  const parts: React.ReactNode[] = []
  // The line is the quiet colour; the account's name stands out of it.
  if (account) parts.push(<span key="who" style={{ color: 'var(--text-secondary)' }}>{account.name}</span>)
  for (const f of facts) parts.push(<React.Fragment key={`f${parts.length}`}>{f}</React.Fragment>)
  return (
    <div ref={rowRef} role="listitem" className="border-t first:border-t-0" style={{ borderColor: ROW_RULE }} data-testid={testId} {...idData}>
      <div className={`grid items-center ${SESSION_ROW_GAP} h-10`} style={{ gridTemplateColumns: SESSION_ROW_COLUMNS }} data-session-row="">
        <span className="min-w-0 truncate text-[13px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }} title={label}>{label}</span>
        <span className="flex items-center min-w-0 overflow-hidden whitespace-nowrap text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} title={factsTitle} data-testid={factsTestId}>
          {account && <ColourChip colour={account.colour} className="shrink-0 mr-2" aria-hidden="true" />}
          {parts.map((p, i) => (
            <React.Fragment key={i}>
              {i > 0 && <span className="inline-block w-[19px] text-center shrink-0" aria-hidden="true">{' · '}</span>}
              <span className="min-w-0 truncate">{p}</span>
            </React.Fragment>
          ))}
        </span>
        <SessionState tone={state.tone} text={state.text} more={state.more} testId={state.testId} />
        <span className="flex items-center justify-end gap-1.5">{buttons}</span>
      </div>
      {question}
    </div>
  )
}

/** The End question under a row (section 5): a tinted block, its words, the
 *  solid danger button and Keep it. */
export const ROW_QUESTION_CLASS = 'flex items-center gap-2 flex-wrap rounded-md px-2.5 py-2 mb-3'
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
