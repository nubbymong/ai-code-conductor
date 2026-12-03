// One account's line on the Accounts page (nubbymong/aicc_planning#499), and
// what drops under it while it is open. The line reads across the page's five
// columns: Account, Usage, Sign-in, Web session, Setup token, then the menu.
// The open part has a layout of its own, so nothing in it wraps into a
// narrow column: under Account, its name, colour and active state; from the
// Usage column on, where the figures come from and how other machines sign
// in; at the right, one labelled line per sign-in layer (the CLI, the web
// session, the setup token) with its actions. No side panel, no second
// surface. The whole line opens it (its name is the button, stretched over
// the line); its inline actions and its menu are their own tab stops above.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isAccountActive } from '../../../shared/account-types'
import { CLI_AUTH_METHODS, CLI_AUTH_METHOD_LABELS, DEFAULT_CLI_AUTH_METHOD, type CliAuthMethod } from '../../../shared/account-web-session'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import type { UsageSignInProblem } from '../../../shared/usage-types'
import type { UsageSortKey } from '../../utils/accountUsageGrid'
import {
  canOfferArchive, canOfferCheckSignIn, canOfferMakeActive, canOfferMakeInactive, canOfferMakeReviewer, canOfferSignInAgain,
  providerView, signInMethodLabel,
} from '../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../provider-names'
import { ProviderMark } from '../sidebar/Badges'
import { RowMenu, type MenuItem } from '../ui/RowMenu'
import { DIALOG_INPUT_STYLE } from '../ui/Dialog'
import { ErrorLine, RowButton } from '../settings/accounts/accounts-ui'
import { IdentityEditor, type LegacyIdentityEdit } from '../settings/accounts/IdentityEditor'
import { CardPill, Segmented } from './usage-parts'
import { UsageCell } from './UsageCell'
import {
  CODEX_OTHER_MACHINES_LINE, claudeSignInCell, claudeWebCell, claudeWebState, codexSignInCell, codexWebCell, codexWebState, endDate, fullDate,
  otherMachinesLine, remoteSignInOf, signInDateLine, signInNowLine, tokenCell, type CellText, type CellTone, type LedgerItem,
} from './ledger'
import type { AccountKey, AccountsPageActions, AccountsPageData, RemoteSignIn, SetupTokenFacts } from './model'

/** How the page lays a line out, by the room it has (AccountsPage measures
 *  it). `wide`: Account, Usage, Sign-in, Web session, Setup token, the menu.
 *  `narrow`: the three sign-in columns folded into one. `compact`: the same
 *  columns as narrow, with the open part's sign-in layers on a row of their
 *  own under the usage notes. In all three, every layer's state and actions
 *  fit on one line. */
export type LedgerLayout = 'wide' | 'narrow' | 'compact'

/** The ledger's columns: Account, Usage, Sign-in, Web session, Setup token,
 *  the menu. At about 1180px of page that is 225 / 360 / 126 / 143 / 171 / 28: the
 *  last two, with the menu, give the open part's sign-in layers a line wide
 *  enough for the Codex layer's three parts. */
const LEDGER_COLS = 'grid-cols-[minmax(0,1.25fr)_minmax(0,2fr)_minmax(0,0.7fr)_minmax(0,0.8fr)_minmax(0,0.95fr)_28px]'
/** The three sign-in columns fold into one, wide enough for a layer's state
 *  and both its buttons on one line, where the wide columns no longer give
 *  the layers that (AccountsPage's breakpoints). */
const LEDGER_COLS_NARROW = 'grid-cols-[minmax(0,1.2fr)_minmax(0,1.9fr)_minmax(0,1.5fr)_28px]'
/** Compact: the layers no longer sit in the sign-in column, so Usage takes
 *  its room (a reset time keeps its whole line). */
const LEDGER_COLS_COMPACT = 'grid-cols-[minmax(0,1.1fr)_minmax(0,2.4fr)_minmax(0,1.1fr)_28px]'
/** The columns of each layout. */
export const LEDGER_TRACKS: Readonly<Record<LedgerLayout, string>> = { wide: LEDGER_COLS, narrow: LEDGER_COLS_NARROW, compact: LEDGER_COLS_COMPACT }
/** The line's own inset: the open line's panel runs a little past the text. */
export const LEDGER_INSET = '-mx-3 px-3'

/** Where the open part's blocks sit on the line's grid. Wide: the account
 *  under Account; the usage notes and "On other machines" from the Usage
 *  column across the Sign-in column (room for the switch and its sentence on
 *  two lines); the sign-in layers across Web session, Setup token and the
 *  menu. Narrow: the same three, one track each. Compact: the usage notes
 *  keep two tracks and the layers drop to a row of their own below them,
 *  from the Usage column to the menu. */
const OPEN_SPANS = {
  wide: { usage: 'col-start-2 col-span-2', layers: 'col-start-4 col-span-3' },
  narrow: { usage: 'col-start-2', layers: 'col-start-3 col-span-2' },
  compact: { usage: 'col-start-2 col-span-2', layers: 'col-start-2 col-span-3 row-start-2' },
} as const

const TONE_COLOUR: Readonly<Record<CellTone, string>> = {
  plain: 'var(--text-secondary)',
  muted: 'var(--text-muted)',
  warning: 'var(--status-warning)',
  danger: 'var(--status-danger)',
}

const MUTED = 'var(--text-muted)'

/** Shown while this computer has no keyring: Generate and Replace are off. */
export const NO_KEYRING_LINE = 'This computer has no keyring to encrypt the token with. Unlock or install one, then try again.'

/** A status phrase and its quiet second line. */
function Cell({ cell, label }: { cell: CellText; label?: string }) {
  return (
    <div className="min-w-0 text-[12px] leading-[18px]">
      <span className="block truncate" style={{ color: TONE_COLOUR[cell.tone] }} title={cell.text}>
        {label && <span style={{ color: MUTED }}>{`${label} `}</span>}
        {cell.text}
      </span>
      {cell.sub && <span className="block text-[11px] leading-4 truncate" style={{ color: MUTED }}>{cell.sub}</span>}
    </div>
  )
}

function Line({ children, tone = 'plain' }: { children: React.ReactNode; tone?: CellTone }) {
  return <div className="text-[12px] leading-snug" style={{ color: TONE_COLOUR[tone] }}>{children}</div>
}

function TextButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="text-[11.5px] rounded focus-ring hover:underline" style={{ color: 'var(--brand)' }}>
      {children}
    </button>
  )
}

/** One sign-in layer in the open part: its name, then its state and actions
 *  on one line (wrapping only when the account's own words are long), and
 *  any line it needs under them. Wide, the names form a column of their own
 *  (the parent grid's first track); `stacked` (narrow), each sits above its
 *  line, and a `note` (a date the line has no room for) follows the name. */
function Layer({ label, note, children, extra, testId, stacked }: { label: string; note?: string; children: React.ReactNode; extra?: React.ReactNode; testId: string; stacked: boolean }) {
  const name = <div className={`text-[11px] whitespace-nowrap ${stacked ? 'leading-4' : 'leading-[22px]'}`} style={{ color: MUTED }}>{stacked && note ? `${label} · ${note}` : label}</div>
  const body = (
    <div className="min-w-0 flex flex-col gap-1" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-h-[22px]">{children}</div>
      {extra}
    </div>
  )
  return stacked ? <div className="flex flex-col gap-0.5 min-w-0">{name}{body}</div> : <>{name}{body}</>
}

function ChevronGlyph({ open }: { open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0 transition-transform duration-[120ms] motion-reduce:transition-none" style={{ transform: open ? 'rotate(90deg)' : undefined, color: MUTED }}>
      <path d="M3.5 2L6.5 5L3.5 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** The open part's height eases in over 120 ms (not at all under reduced
 *  motion): a grid row from 0fr to 1fr. */
function Expand({ children, id, label }: { children: React.ReactNode; id: string; label: string }) {
  const [shown, setShown] = useState(false)
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div
      id={id}
      role="region"
      aria-label={label}
      className="grid transition-[grid-template-rows] duration-[120ms] ease-out motion-reduce:transition-none"
      style={{ gridTemplateRows: shown ? '1fr' : '0fr' }}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

export interface LedgerRowProps {
  item: LedgerItem
  data: AccountsPageData
  actions: AccountsPageActions
  sort: UsageSortKey
  open: boolean
  onToggle: () => void
  layout: LedgerLayout
  /** The page shows more than one provider's accounts: each line names its own. */
  multiProvider: boolean
  /** The line sits in In use (it says how many tabs run on it). */
  inUseBand: boolean
  theme: 'dark' | 'light'
  nameOf: (profileId: string) => string | undefined
  /** Opens Generate (or Replace) and Delete for a Claude Code account's token. */
  onGenerate: (profileId: string) => void
  onDelete: (profileId: string) => void
}

export function LedgerRow({ item, data, actions, sort, open, onToggle, layout, multiProvider, inUseBand, theme, nameOf, onGenerate, onDelete }: LedgerRowProps) {
  // A refused change says why under the account's Active line, while the
  // line is open; closing the line, or the next change, clears it.
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [changingMethod, setChangingMethod] = useState(false)
  const anchor = useRef<HTMLSpanElement>(null)
  const openNow = useRef(open)
  openNow.current = open
  useEffect(() => { if (!open) setError(null) }, [open])
  const now = data.now
  const snapshot = data.accounts
  const claude = item.source === 'profile'
  const key = item.account
  const state = item.entry.state
  // Narrow, each sign-in layer's name stacks above its line (the layers have
  // one track); wide and compact give the names a column of their own.
  const stacked = layout === 'narrow'
  const parked = state === 'parked'
  // The account must sign in again before it can be used: its Usage cell
  // carries the button, so the open part does not offer a second one.
  const blocked = state === 'sign-in'
  const providerName = providerView(snapshot, item.providerId)?.displayName ?? PROVIDER_NAMES[item.providerId]
  const regionId = `accounts-open-${item.key.replace(/[^a-zA-Z0-9-]/g, '-')}`
  /** Show a refusal: it sits in the open part, so the line opens to show it. */
  const refuse = (message: string) => {
    setError(message)
    if (!openNow.current) onToggle()
  }

  const active = claude ? (item.profile ? isAccountActive(item.profile) : true) : item.registry?.lifecycle === 'active'
  const setActive = async (next: boolean) => {
    setBusy(true)
    setError(null)
    try {
      const r = await actions.setActive(key, next)
      if (!r.ok) {
        refuse(r.sessions && r.sessions.length
          ? `${item.name} can’t be made inactive while these use it: ${r.sessions.join(', ')}.`
          : r.message)
      }
    } finally {
      setBusy(false)
    }
  }
  const canMakeActive = claude ? !active : !!item.registry && canOfferMakeActive(item.registry)
  const canMakeInactive = claude ? active && !item.primary : !!item.registry && canOfferMakeInactive(snapshot, item.registry)

  const signInAgain = (k: AccountKey, problem?: UsageSignInProblem | null) => { setError(null); actions.signInAgain(k, problem) }
  /** Any other action: it clears an earlier refusal first. */
  const act = (fn: () => void) => () => { setError(null); fn() }

  // --- Sign-in columns, closed ---
  const signIn: CellText = claude
    ? claudeSignInCell(item.auth, item.row, now, nameOf)
    : item.registry ? codexSignInCell(item.registry, blocked) : { text: 'Not checked yet', tone: 'muted' }
  const webUnread = !!data.claude.webUnread?.includes(key.id)
  const web: CellText = claude
    ? claudeWebCell(data.claude.web[key.id], webUnread, now)
    : codexWebCell(data.codex.web[key.id], now)
  const facts: SetupTokenFacts | undefined = claude ? data.setupTokens.find((t) => t.profileId === key.id) : undefined
  const choice: RemoteSignIn = claude ? remoteSignInOf(data, key.id) : 'on-machine'
  const lent = choice === 'lend'
  const token: CellText | null = claude ? tokenCell(facts, lent, now) : null

  // --- The menu: nothing new lives here ---
  const items: MenuItem[] = []
  if (claude) {
    if (!parked && state !== 'sign-in' && state !== 'off') {
      items.push({ key: 'sign-in-now', label: 'Sign in again now', detail: signInNowLine(item.auth?.refreshTokenExpiresAt, now), onSelect: () => signInAgain(key) })
    }
    if (item.registry && canOfferMakeReviewer(snapshot, item.registry)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: act(() => actions.makeReviewer(key)) })
    if (!item.primary) {
      items.push({
        key: 'remove',
        label: 'Remove',
        separated: items.length > 0,
        onSelect: () => {
          setError(null)
          if (!window.confirm('Remove this account from AI Code Conductor? Your Claude login is not affected.')) return
          void actions.remove(key).then((r) => { if (!r.ok) refuse(r.sessions?.length ? `${item.name} can’t be removed while these use it: ${r.sessions.join(', ')}.` : r.message) })
        },
      })
    }
  } else if (item.registry) {
    const a = item.registry
    if (a.lifecycle === 'active' && !a.isProviderDefault) items.push({ key: 'make-default', label: 'Make default', onSelect: act(() => actions.makeDefault(key)) })
    if (canOfferMakeReviewer(snapshot, a)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: act(() => actions.makeReviewer(key)) })
    // Which sign-in it ends: the provider's own, not the web session's.
    if (a.lastKnownAuthState === 'signed-in' && !a.external) items.push({ key: 'sign-out', label: `Sign out of ${providerName}`, onSelect: act(() => actions.signOut(key)) })
    if (canOfferArchive(a)) {
      items.push({
        key: 'archive',
        label: 'Archive',
        separated: items.length > 0,
        onSelect: () => { setError(null); void actions.remove(key).then((r) => { if (!r.ok) refuse(r.sessions?.length ? `${item.name} can’t be archived while these use it: ${r.sessions.join(', ')}.` : r.message) }) },
      })
    }
  }

  const chip = resolveIdentityColor(item.colourKey, theme)
  const legacy: LegacyIdentityEdit = {
    name: item.profile?.name ?? item.name,
    colourKey: item.colourKey,
    canColour: !!item.profile?.accountEmail,
    rename: (next) => actions.rename(key, next),
    recolour: (k) => actions.recolour(key, k),
  }

  const usageProps = {
    item, now, sort, expanded: open, reading: !!data.reading, nameOf, onSignInAgain: signInAgain,
    onMakeActive: canMakeActive ? () => { void setActive(true) } : undefined,
    makeActiveBusy: busy,
  }
  // A parked account's Usage cell carries Make active, open or closed: the
  // open part's Active line does not offer a second one beside it.
  const usageOffersMakeActive = parked && canMakeActive
  const quietCells = parked ? 'opacity-60' : ''
  const running = item.running
  // The line under the email: its roles, and in In use how many tabs run on it.
  const subline = [...item.roles, ...(inUseBand && running.length > 0 ? [`${running.length} running`] : [])]

  // --- The open part: the account ---
  const accountMore = (
    <div className="flex flex-col gap-1.5 items-start min-w-0">
      <span ref={anchor} className="inline-flex"><RowButton onClick={() => setEditing((e) => !e)}>Name and colour</RowButton></span>
      {item.primary
        ? <Line tone="muted">Primary account, always active.</Line>
        : active
          ? <div className="flex items-center gap-2"><Line>Active</Line>{canMakeInactive && <RowButton onClick={() => { void setActive(false) }} disabled={busy}>Make inactive</RowButton>}</div>
          : <div className="flex items-center gap-2"><Line tone="muted">Inactive</Line>{canMakeActive && !usageOffersMakeActive && <RowButton onClick={() => { void setActive(true) }} disabled={busy}>Make active</RowButton>}</div>}
      {error && <ErrorLine testId="accounts-row-error">{error}</ErrorLine>}
      {running.length > 0 && <Line tone="muted">{`${running.length} running: ${running.join(', ')}`}</Line>}
    </div>
  )

  // --- The open part: the sign-in layers ---
  let cliLayer: React.ReactNode = null
  if (claude) {
    const method: CliAuthMethod = data.claude.cliAuthMethod[key.id] ?? DEFAULT_CLI_AUTH_METHOD
    const expiry = item.auth?.refreshTokenExpiresAt
    const hasExpiry = typeof expiry === 'number' && Number.isFinite(expiry) && expiry > 0
    // The Sign-in cell above says the date unless it names a problem; only
    // then does this line say it, in the same grammar.
    const dateShown = hasExpiry && signIn.text === endDate(expiry, now).text
    const dateLine = hasExpiry && !dateShown && !blocked ? signInDateLine(expiry, now) : null
    const mismatch = item.auth?.identityMismatch && !blocked
      ? `Labelled ${item.auth.accountEmail} but signed in as ${item.auth.oauthEmail}.`
      : null
    cliLayer = (
      <Layer
        label={providerName}
        stacked={stacked}
        testId="accounts-layer-cli"
        extra={(dateLine || mismatch) && (
          <>
            {dateLine && <Line tone={dateLine.tone}>{dateLine.text}</Line>}
            {mismatch && <Line tone="muted">{mismatch}</Line>}
          </>
        )}
      >
        {changingMethod
          ? (
            <select
              value={method}
              autoFocus
              onChange={(e) => { actions.setAuthMethod(key.id, e.target.value as CliAuthMethod); setChangingMethod(false) }}
              onBlur={() => setChangingMethod(false)}
              aria-label="Sign-in flow"
              className="max-w-full h-[22px] px-1 rounded-md border text-[11.5px] focus-ring-strong"
              style={DIALOG_INPUT_STYLE}
            >
              {CLI_AUTH_METHODS.map((m) => <option key={m} value={m}>{CLI_AUTH_METHOD_LABELS[m]}</option>)}
            </select>
          )
          : <span className="inline-flex items-baseline gap-1.5"><Line>{CLI_AUTH_METHOD_LABELS[method]}</Line><TextButton onClick={() => setChangingMethod(true)}>Change</TextButton></span>}
        {!parked && !blocked && <RowButton onClick={() => signInAgain(key)}>Sign in again</RowButton>}
      </Layer>
    )
  } else if (item.registry) {
    const a = item.registry
    const provider = providerView(snapshot, a.providerId)
    const method = provider ? signInMethodLabel(a, provider) : null
    cliLayer = (
      <Layer label={providerName} stacked={stacked} testId="accounts-layer-cli">
        {method && <Line>{method}</Line>}
        {!blocked && canOfferSignInAgain(a) && <RowButton onClick={() => signInAgain(key)}>Sign in again</RowButton>}
        {provider && canOfferCheckSignIn(a, provider) && <TextButton onClick={act(() => actions.checkSignIn(key))}>Check sign-in</TextButton>}
      </Layer>
    )
  }

  const webState = claude ? claudeWebState(data.claude.web[key.id], webUnread, now) : codexWebState(data.codex.web[key.id])
  const site = claude ? 'claude.ai' : 'chatgpt.com'
  const webLayer = (
    <Layer label={site} stacked={stacked} testId="accounts-layer-web">
      {webState === 'unavailable'
        ? <Line tone="muted">{data.codex.web[key.id]?.unavailable}</Line>
        : (
          <>
            {(webState === 'none' || webState === 'unread' || webState === 'expired') && <RowButton onClick={act(() => actions.webSignIn(key))}>{`Sign in to ${site}`}</RowButton>}
            {claude && (webState === 'none' || webState === 'unread') && <Line tone="muted">for artifacts</Line>}
            {claude && webState === 'active' && <RowButton onClick={act(() => actions.openArtifacts(key))}>Open my artifacts</RowButton>}
            {webState === 'active' && <RowButton onClick={act(() => actions.webSignOut(key))}>Sign out</RowButton>}
          </>
        )}
    </Layer>
  )

  let tokenLayer: React.ReactNode = null
  if (claude) {
    const ended = !!facts && !facts.unreadable && facts.expiresAt <= now
    // The Setup token cell above says when it ends: this line says when a
    // token still in use was made (an expired one's date says all), and
    // what can be done. Narrow, the date sits on the name's line, so the two
    // buttons share one. A sentence (no keyring, a token it cannot read)
    // takes the line under the buttons, so it never pushes one of them off
    // the line.
    const generatedOn = facts && !facts.unreadable && !ended ? fullDate(facts.storedAt) : null
    tokenLayer = (
      <Layer
        label="Setup token"
        note={generatedOn ? `generated ${generatedOn}` : undefined}
        stacked={stacked}
        testId="accounts-layer-token"
        extra={facts?.unreadable
          ? <Line tone="muted">Unlock this computer’s keyring, then open this page again.</Line>
          : !data.keyring && <Line tone="warning">{NO_KEYRING_LINE}</Line>}
      >
        {!facts && <RowButton onClick={act(() => onGenerate(key.id))} disabled={!data.keyring}>Generate</RowButton>}
        {facts?.unreadable && <RowButton onClick={act(() => onDelete(key.id))}>Delete</RowButton>}
        {facts && !facts.unreadable && (
          <>
            {generatedOn && !stacked && <Line tone="muted">{`Generated ${generatedOn}`}</Line>}
            <RowButton onClick={act(() => onGenerate(key.id))} disabled={!data.keyring}>{ended ? 'Generate' : 'Replace'}</RowButton>
            <RowButton onClick={act(() => onDelete(key.id))}>Delete</RowButton>
          </>
        )}
      </Layer>
    )
  }

  // --- The open part: other machines ---
  let otherMachines: React.ReactNode
  if (claude) {
    const line = otherMachinesLine(choice, facts, now, data.keyring)
    otherMachines = (
      <div className="flex flex-col gap-1.5 min-w-0" data-testid="accounts-other-machines">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[11.5px]" style={{ color: MUTED }}>On other machines</span>
          <Segmented<RemoteSignIn>
            label="On other machines"
            options={[
              { value: 'on-machine', label: 'Sign in on that machine' },
              { value: 'lend', label: 'Lend from this computer', disabled: !line.lendable && !lent },
            ]}
            value={choice}
            onChange={(v) => { setError(null); actions.setRemoteSignIn(key.id, v) }}
            testId="accounts-remote-sign-in"
          />
        </div>
        <p className="text-[11.5px] leading-snug" style={{ color: TONE_COLOUR[line.tone] }}>
          {line.sentence}
          {line.hint && <span style={{ color: MUTED }}>{` ${line.hint}`}</span>}
        </p>
      </div>
    )
  } else {
    otherMachines = <p className="text-[11.5px] leading-snug" style={{ color: MUTED }} data-testid="accounts-other-machines">{CODEX_OTHER_MACHINES_LINE}</p>
  }

  const cols = LEDGER_TRACKS[layout]
  const spans = OPEN_SPANS[layout]

  return (
    <div
      className={`${LEDGER_INSET} border-b`}
      style={{ borderColor: 'var(--border-subtle)', background: open ? 'var(--surface-panel)' : undefined }}
      data-testid="accounts-row"
      data-account-key={item.key}
      data-state={state}
      data-open={open ? 'true' : undefined}
    >
      <div className={`relative grid ${cols} gap-x-4 items-start py-2.5 min-h-14 ${open ? '' : 'hover:bg-[color-mix(in_srgb,var(--surface-panel)_55%,transparent)]'}`}>
        {/* Account */}
        <div className={`min-w-0 flex flex-col gap-0.5 ${quietCells}`}>
          <div className="flex items-center gap-x-1.5 gap-y-0.5 flex-wrap min-w-0">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={open ? regionId : undefined}
              onClick={onToggle}
              className="inline-flex items-center gap-1.5 min-w-0 text-left rounded-[4px] focus-ring after:content-[''] after:absolute after:inset-0"
              data-testid="accounts-row-toggle"
            >
              <ChevronGlyph open={open} />
              <span className="inline-block w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: chip }} aria-hidden="true" />
              <span className="text-[13px] font-medium leading-5 break-words" style={{ color: 'var(--text-primary)' }} data-testid="accounts-name">{item.name}</span>
            </button>
            {multiProvider && <ProviderMark providerId={item.providerId} size={13} mono title={providerName} />}
            {item.plan && <CardPill tone="plan" testId="accounts-plan">{item.plan}</CardPill>}
          </div>
          {item.email && <div className="pl-[34px] text-[12px] leading-4 break-all" style={{ color: MUTED }}>{item.email}</div>}
          {subline.length > 0 && <div className="pl-[34px] text-[11.5px] leading-4" style={{ color: MUTED }} data-testid="accounts-roles">{subline.join(' · ')}</div>}
        </div>
        {/* Usage */}
        <div className="min-w-0 pt-px"><UsageCell {...usageProps} part="line" /></div>
        {/* Sign-in, Web session, Setup token */}
        {layout !== 'wide'
          ? (
            <div className={`min-w-0 flex flex-col gap-0.5 ${quietCells}`}>
              <Cell cell={signIn} label="Sign-in" />
              <Cell cell={web} label="Web" />
              {token && <Cell cell={token} label="Token" />}
            </div>
          )
          : (
            <>
              <div className={quietCells}><Cell cell={signIn} /></div>
              <div className={quietCells}><Cell cell={web} /></div>
              <div className={quietCells}>{token ? <Cell cell={token} /> : null}</div>
            </>
          )}
        {/* Menu */}
        <div className="relative z-[1] -mt-0.5">
          <RowMenu items={items} disabled={items.length === 0} label={`More actions for ${item.name}`} testId="accounts-menu" itemTestId={(k) => `accounts-menu-${k}`} width={236} />
        </div>
      </div>
      {open && (
        <Expand id={regionId} label={`${item.name}: manage`}>
          <div className={`grid ${cols} gap-x-4 ${layout === 'compact' ? 'gap-y-3' : ''} items-start pt-1 pb-3.5`} data-testid="accounts-open">
            {accountMore}
            <div className={`${spans.usage} min-w-0 flex flex-col gap-3`}>
              <UsageCell {...usageProps} part="more" />
              {otherMachines}
            </div>
            <div
              className={`${spans.layers} min-w-0 ${stacked ? 'flex flex-col gap-2.5' : 'grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 items-start'}`}
              data-testid="accounts-layers"
            >
              {cliLayer}
              {webLayer}
              {tokenLayer}
            </div>
          </div>
        </Expand>
      )}
      {editing && (
        <IdentityEditor
          anchor={anchor}
          account={item.registry ?? null}
          snapshot={snapshot}
          legacy={item.registry ? undefined : legacy}
          onClose={() => setEditing(false)}
          testId={`accounts-identity-${item.key}`}
        />
      )}
    </div>
  )
}
