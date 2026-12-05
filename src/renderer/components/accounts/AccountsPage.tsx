// The Accounts page (nubbymong/aicc_planning#499): every account on one calm
// screen, one line each, in the Account usage page's bands (In use, Not in
// use, Not usable now). A line reads across Account, Usage, Sign-in and Web
// session; opening it shows what manages it. No machine is named here:
// Machines is its own page, any machine can use any account, and signing in
// on a machine happens there, when a tab first opens on it.
//
// Presentational: what it shows and what it asks for come in as props
// (model.ts; AccountsRoute.tsx binds them to the app). The page never
// fetches; it reads the clock at each render.
//
// The head is three short bands before the first account: the summary
// (28 px), the column headings (24 px) and the first group's heading (32 px).
// Above them, only when there is one: an account whose name or colour was
// changed both here and in its provider, to settle (ConflictBanner).
//
// nubbymong/aicc_planning#517: every closed line has one shape (64 px), a
// strong rule (ROW_RULE) parts one account from the next, lines open and
// close on their own, and what is the same for the whole page is said once:
// the background check's rate limit in the Usage heading, what account
// isolation changed at the foot.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import PageFrame from '../PageFrame'
import { useRenderEvery } from '../../hooks/useRenderEvery'
import { useRenderAtNextReset } from '../../hooks/useRenderAtNextReset'
import type { ProviderId } from '../../../shared/providers'
import {
  arrangeCards, filterEntries, mostRoomDetail, resolveUsageProviderFilter, resolveUsageSort, USAGE_SORT_KEYS, USAGE_SORT_LABEL,
  type UsageBand, type UsageGridEntry, type UsageProviderFilter, type UsageSortKey,
} from '../../utils/accountUsageGrid'
import { managedListProviders, providerView } from '../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../provider-names'
import { RowMenu } from '../ui/RowMenu'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import {
  CLAUDE_OFF_USAGE_LINE, COUNTDOWN_TICK_MS, MetersPending, MUTED, RATE_LIMITED_PAGE_LEAD, RateLimitedLine, RENEWAL_BODY, figuresAreEstimate,
} from './usage-parts'
import { LineButton, ListHeading, Segmented } from '../rows/RowParts'
import { ROW_RULE, STRIP_CONTROL_HEIGHT } from '../rows/layout'
import { PROFILES_PROVIDER, leftoversLine, ledgerItems, nameOfProfile, type LedgerItem } from './ledger'
import { LedgerRow, type LedgerRowSlots } from './LedgerRow'
import { ConflictBanner } from './ConflictBanner'
import { noBreakHyphens } from '../settings/accounts/accounts-ui'
import { AccountIsolationChanges } from '../settings/AccountIsolationNotice'
import { ACCOUNT_GUTTER, COLUMNS_ROW_HEIGHT, LEDGER_INSET, LEDGER_TRACKS, METER_COLS, RESETS_HEADING, WIDE_FROM_PX, type LedgerLayout } from './layout'
import type { AccountsPageActions, AccountsPageData } from './model'

/** Lines' ages and the Resets column's countdown (whole minutes, planning
 *  #518) move on while the page is on screen: one page-level tick, at least
 *  once a minute. */
const AGE_TICK_MS = 30_000
export { WIDE_FROM_PX } from './layout'

/** "How readings work" on this page: the renewal line, ending with where this
 *  page shows the date (its Sign-in column; it has no countdown of its own). */
export const ACCOUNTS_RENEWAL_LINE = `${RENEWAL_BODY} The Sign-in column shows the date you must sign in again by.`

/** The foot on macOS, where Claude Code keeps one sign-in for the whole
 *  app (the Settings, Accounts note, moved here). */
export const MAC_ONE_ACCOUNT_LINE = 'Multiple Claude Code accounts are not available on macOS yet: Claude Code stores its sign-in token in the macOS Keychain, which is shared across the whole app, so added accounts could not be kept separate. Your single account works exactly as normal.'

/** The foot while Claude Code is on: what an account keeps apart and what
 *  its accounts share (the Settings, Accounts Claude card's note, moved here). */
export const CLAUDE_ACCOUNTS_NOTE = 'For Claude Code accounts, the email is the account and the name is only a label, and memory, settings and history are shared between them. You pick the account when a session starts.'

/** "How readings work" opens upward, unless the scrolling area above its
 *  link has less room than this for the note (340 x 226 px: ten 20 px lines,
 *  one more than before #517's sentence on "~", and its padding; then its
 *  gap); then it opens downward. */
export const READINGS_NOTE_ROOM_PX = 240

/** The top of the nearest scrolling ancestor (the viewport's top when none). */
function scrollAreaTop(el: HTMLElement): number {
  for (let e = el.parentElement; e; e = e.parentElement) {
    const y = getComputedStyle(e).overflowY
    if (y === 'auto' || y === 'scroll') return e.getBoundingClientRect().top
  }
  return 0
}

/** Not in use's note when the group holds one line: nothing to sort. */
const FREE_NOTE_ALONE = 'free to start on'

/** The person mark the rail's Accounts button and the page's title show. */
export const peopleIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="8" r="3.25" />
    <path d="M5.5 19.5c0-3.4 3-5.5 6.5-5.5s6.5 2.1 6.5 5.5" />
  </svg>
)

/** The open lines and where each line stood, kept while the app runs
 *  (never saved), so coming back finds the page as it was left. */
const memory: { open: readonly string[] | undefined; basis: UsageGridEntry[] | null } = { open: undefined, basis: null }

/** Start the next drawing afresh (tests, the harness's seed switch). */
export function resetAccountsPageMemory(): void {
  memory.open = undefined
  memory.basis = null
}

export interface AccountsPageProps {
  data: Omit<AccountsPageData, 'now'>
  actions: AccountsPageActions
  onClose?: () => void
  theme?: 'dark' | 'light'
  /** The line open when the page first draws (with one account, it is open). */
  initialOpen?: string | null
  /** Slots for later stages (LedgerRow.tsx). */
  slots?: LedgerRowSlots
}

function useLayout(ref: React.RefObject<HTMLDivElement | null>): LedgerLayout {
  const [layout, setLayout] = useState<LedgerLayout>('wide')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setLayout(el.clientWidth >= WIDE_FROM_PX ? 'wide' : 'narrow')
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return layout
}

/** "How readings work": the renewal line, a click away. It opens upward,
 *  or downward when the scrolling area has too little room above the link
 *  (one line listed, say), so its first lines are never cut off. */
function ReadingsNote() {
  const [open, setOpen] = useState(false)
  const [below, setBelow] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const link = useRef<HTMLButtonElement>(null)
  const toggle = () => {
    if (!open && link.current) setBelow(link.current.getBoundingClientRect().top - scrollAreaTop(link.current) < READINGS_NOTE_ROOM_PX)
    setOpen((o) => !o)
  }
  useMenuOccludesNativePanes(open)
  const onScreen = useSurfaceOnScreen()
  useEffect(() => {
    if (!open || !onScreen) return
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false) } }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, onScreen])
  return (
    <span ref={box} className="relative inline-block">
      <button ref={link} type="button" aria-expanded={open} onClick={toggle} className="hover:underline focus-ring rounded" style={{ color: 'var(--text-secondary)' }} data-testid="accounts-readings">
        How readings work
      </button>
      {open && (
        <span
          role="note"
          className={`absolute ${below ? 'top-full mt-1.5' : 'bottom-full mb-1.5'} left-0 w-[340px] p-3 rounded-lg border text-[12px] leading-5 shadow-xl z-10`}
          style={{ background: 'var(--surface-overlay)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
          data-testid="accounts-readings-note"
          data-placement={below ? 'below' : 'above'}
        >
          {noBreakHyphens(ACCOUNTS_RENEWAL_LINE)}
        </span>
      )}
    </span>
  )
}

/** A group's heading, 32 px: its title (12 px, medium), then its count and
 *  note in one quiet 11 px phrase. With one account on the page there is no
 *  note (there is nothing to compare it with); a group of one drops the sort
 *  from its note. */
function BandHeading({ band, alone }: { band: UsageBand; alone: boolean }) {
  const note = alone ? null : band.id === 'free' && band.entries.length === 1 ? FREE_NOTE_ALONE : band.note
  return (
    <ListHeading
      gutter={ACCOUNT_GUTTER}
      title={band.title}
      count={band.entries.length}
      note={note}
      testId="accounts-band-heading"
      titleTestId="accounts-band-title"
      countTestId="accounts-band-count"
      noteTestId="accounts-band-note"
    />
  )
}

/** A line before the profiles' list first resolves. */
function PendingRow({ layout }: { layout: LedgerLayout }) {
  return (
    <div className={`${LEDGER_INSET} border-b`} style={{ borderColor: ROW_RULE }} aria-hidden="true" data-testid="accounts-pending-row">
      <div className={`grid ${LEDGER_TRACKS[layout]} gap-x-4 items-start py-3 min-h-16`}>
        <span className={`block ${ACCOUNT_GUTTER}`}><span className="block h-3 mt-1 w-28 rounded statusline-pending-track" /></span>
        <MetersPending />
      </div>
    </div>
  )
}

export function AccountsPage({ data: input, actions, onClose, theme = 'dark', initialOpen, slots }: AccountsPageProps) {
  // The page's one clock: the rate limit countdown moves every second while
  // one shows; ages and the Resets countdown every 30 s. Only while the page
  // can be seen: kept open behind another tab (TabOnScreen) or closed, it
  // has no timer, and it draws afresh, at the clock, once it is shown again.
  const onScreen = useSurfaceOnScreen()
  const counting = Object.values(input.profiles.usage).some((u) => typeof u.rateLimitedUntil === 'number' && u.rateLimitedUntil > Date.now())
  useRenderEvery(onScreen ? (counting ? COUNTDOWN_TICK_MS : AGE_TICK_MS) : null)
  // A window reads 0% used the moment its reset passes, not at the next tick.
  const resets: string[] = []
  for (const u of Object.values(input.profiles.usage)) for (const b of u.buckets ?? []) if (b.resetsAt) resets.push(b.resetsAt)
  for (const v of Object.values(input.registry.usage)) for (const b of v.buckets ?? []) if (b.resetsAt) resets.push(b.resetsAt)
  useRenderAtNextReset(onScreen ? resets : [])
  const now = Date.now()
  const data: AccountsPageData = { ...input, now }
  const items = ledgerItems(data)
  const byKey = new Map(items.map((i) => [i.key, i]))
  const nameOf = (profileId: string) => nameOfProfile(items, profileId)

  const snapshot = data.accounts
  const providerName = (id: ProviderId) => providerView(snapshot, id)?.displayName ?? PROVIDER_NAMES[id]
  const list = data.profiles.list
  // The providers with lines: the profiles' while they are on (their list
  // may still be on its way), then each registry provider with an account.
  const shown: ProviderId[] = data.profiles.on && (list === null || list.length > 0) ? [PROFILES_PROVIDER] : []
  for (const i of items) if (i.source === 'registry' && !shown.includes(i.providerId)) shown.push(i.providerId)
  const sort = resolveUsageSort(data.sort)
  const filter = resolveUsageProviderFilter(data.provider, shown)

  // Settle, then sort (the Account usage page's rule): lines keep their
  // places while a reading arrives and move once it has settled.
  const entries = items.map((i) => i.entry)
  const settled = data.settled ?? (!data.reading && (!data.profiles.on || list !== null))
  const [basis, setBasis] = useState<UsageGridEntry[] | null>(() => memory.basis)
  const entriesKey = JSON.stringify(entries)
  useLayoutEffect(() => {
    if (!settled) return
    const next = JSON.parse(entriesKey) as UsageGridEntry[]
    setBasis(next)
    memory.basis = next
  }, [settled, entriesKey])
  const live = filterEntries(entries, filter)
  const arrangement = arrangeCards(live, basis ? filterEntries(basis, filter) : null, sort)

  // Lines open and close on their own: any number can be open at once
  // (#517). With one account, it is open until the user opens or closes a
  // line (undefined: nobody has chosen yet), so a single account still opens
  // by itself once the list arrives after the first drawing.
  const [chosen, setChosen] = useState<readonly string[] | undefined>(() => memory.open ?? (typeof initialOpen === 'string' ? [initialOpen] : undefined))
  const soleKey = items.length === 1 ? items[0].key : null
  const openKeys: readonly string[] = chosen ?? (soleKey ? [soleKey] : [])
  useEffect(() => { memory.open = chosen }, [chosen])
  // The setter's function form: a refusal's late answer opens its own line
  // (LedgerRow's onToggle, from the drawing it started in) and must not
  // close a line opened meanwhile.
  const toggle = (key: string) => setChosen((prev) => {
    const was = prev ?? (soleKey ? [soleKey] : [])
    return was.includes(key) ? was.filter((k) => k !== key) : [...was, key]
  })
  // Escape closes the open line that holds the keyboard focus, after any
  // menu, editor or dialog has taken its own Escape (they mark it handled),
  // then focuses that line's toggle. Focus anywhere else: nothing closes.
  const anyOpen = openKeys.length > 0
  useEffect(() => {
    if (!anyOpen || !onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-testid="accounts-row"][data-open="true"]')
      const key = row?.dataset.accountKey
      if (!key) return
      setChosen((prev) => (prev ?? (soleKey ? [soleKey] : [])).filter((k) => k !== key))
      requestAnimationFrame(() => {
        const again = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="accounts-row"]')).find((r) => r.dataset.accountKey === key)
        again?.querySelector<HTMLElement>('[data-testid="accounts-row-toggle"]')?.focus()
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [anyOpen, onScreen, soleKey])

  // The background check's rate limit, said once for the page in the Usage
  // heading (#517): the earliest still ahead among the shown Claude Code
  // lines that are not in use, where each line used to say it. Not a parked,
  // off, pending or sign-in line either: those never drew it (their Usage
  // cell says something else), and no background check of theirs waits on it.
  let pausedUntil: number | null = null
  for (const e of live) {
    const i = byKey.get(e.key)
    if (!i || i.source !== 'profile' || i.entry.inUse || ['parked', 'off', 'pending', 'sign-in'].includes(i.entry.state)) continue
    const until = i.row?.rateLimitedUntil
    if (typeof until === 'number' && until > now && (pausedUntil === null || until < pausedUntil)) pausedUntil = until
  }

  const body = useRef<HTMLDivElement>(null)
  const layout = useLayout(body)

  // --- Header ---
  const canAdd: ProviderId[] = [
    // macOS keeps one Claude Code sign-in in its Keychain: no second account there.
    ...(data.profiles.on && data.platform !== 'darwin' ? [PROFILES_PROVIDER] : []),
    ...(data.registry.on ? managedListProviders(snapshot).filter((p) => p.enabled).map((p) => p.providerId) : []),
  ]
  const addControl = canAdd.length === 0
    ? null
    : canAdd.length === 1
      ? <LineButton onClick={() => actions.addAccount(canAdd[0])} testId="accounts-add">Add account</LineButton>
      : (
        <RowMenu
          items={canAdd.map((p) => ({ key: p, label: `${providerName(p)} account`, onSelect: () => actions.addAccount(p) }))}
          label="Add account"
          trigger={<><span className="text-[12px]">Add account</span><svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5L5 6.5L8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg></>}
          testId="accounts-add"
          itemTestId={(k) => `accounts-add-${k}`}
        />
      )
  const empty = settled && live.length === 0 && !data.profiles.loadError
  // The choices and Add account stand in a box as tall as a Segmented, so the
  // strip is the Machines page's 43 px (PAGE_STRIP_PX) with one account or
  // none, when no choice shows, as with several (planning #518).
  const headerActions = (
    <span className={`${STRIP_CONTROL_HEIGHT} flex items-center gap-1`} data-testid="page-strip-controls">
      {shown.length > 1 && (
        <Segmented<UsageProviderFilter>
          label="Provider"
          options={[{ value: 'all', label: 'All' }, ...shown.map((p) => ({ value: p as UsageProviderFilter, label: providerName(p) }))]}
          value={filter}
          onChange={actions.setProvider}
          testId="accounts-provider"
        />
      )}
      {live.length > 1 && (
        <Segmented<UsageSortKey>
          label="Sort"
          showLabel
          options={USAGE_SORT_KEYS.map((k) => ({ value: k, label: USAGE_SORT_LABEL[k] }))}
          value={sort}
          onChange={actions.setSort}
          testId="accounts-sort"
        />
      )}
      {/* With no accounts, the page's own Add account stands in the middle. */}
      {!empty && addControl}
    </span>
  )

  const multiProvider = shown.length > 1 && filter === 'all'
  const rowOf = (entry: UsageGridEntry) => {
    const item: LedgerItem | undefined = byKey.get(entry.key)
    if (!item) return null
    return (
      <LedgerRow
        key={item.key}
        item={item}
        data={data}
        actions={actions}
        sort={sort}
        open={openKeys.includes(item.key)}
        onToggle={() => toggle(item.key)}
        layout={layout}
        multiProvider={multiProvider}
        theme={theme}
        nameOf={nameOf}
        slots={slots}
      />
    )
  }

  const best = arrangement.best
  // The summary's figures are the line's own: marked "~" where the line marks
  // them (figuresAreEstimate, UsageCell's rule).
  const bestItem = best ? byKey.get(best.key) : undefined
  const bestIsEstimate = bestItem?.source === 'profile' && figuresAreEstimate(bestItem.row, bestItem.entry.inUse)
  const firstDrawing = arrangement.bands.length === 0
  // The summary: the free account with the most room, or that none has room.
  // A free group with lines but no best holds only accounts with no window to
  // measure (billed per token, no session yet): room cannot be judged, so the
  // line is left out rather than say none has it above the group that lists them.
  const noneHasRoom = !best && !arrangement.bands.some((b) => b.id === 'free')
  const summary: React.ReactNode = firstDrawing
    ? 'Reading each account’s usage…'
    : best
      ? <span className="truncate">Most room now: <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{best.name}</span>{mostRoomDetail(best, sort, bestIsEstimate)}</span>
      : noneHasRoom ? 'No free account has room right now.' : null
  const pendingRows = data.profiles.on && list === null && !data.profiles.loadError ? 2 : 0
  const leftovers = data.registry.on ? leftoversLine(snapshot) : null
  const conflicts = snapshot?.registry.mode === 'ready' ? snapshot.conflicts : []
  const context = live.length > 0 ? `${live.length} account${live.length === 1 ? '' : 's'}` : undefined

  return (
    <PageFrame title="Accounts" context={context} icon={peopleIcon} iconAccent="mauve" onClose={onClose} actions={headerActions}>
      <div ref={body} className="px-6 pt-2 pb-8 min-w-0" data-testid="accounts-body" data-layout={layout}>
        {!data.profiles.on && (
          <p className={`text-[12px] leading-5 pt-2 ${ACCOUNT_GUTTER}`} style={{ color: MUTED }} data-testid="accounts-claude-off">{CLAUDE_OFF_USAGE_LINE}</p>
        )}
        {data.profiles.loadError && (
          <div className={`flex items-center gap-3 pt-2 ${ACCOUNT_GUTTER}`} role="alert" data-testid="accounts-load-error">
            <p className="text-[12px] leading-5" style={{ color: 'var(--status-danger)' }}>{`Could not load your accounts. ${data.profiles.loadError}`}</p>
            <LineButton onClick={actions.reload}>Try again</LineButton>
          </div>
        )}
        {snapshot && conflicts.map((c) => (
          <ConflictBanner key={`${c.identityId}-${c.field}-${c.legacyId}`} conflict={c} snapshot={snapshot} theme={theme} onResolve={actions.resolveConflict} />
        ))}
        {empty && (
          <div className="flex flex-col items-center text-center gap-2 py-20" data-testid="accounts-empty">
            <span style={{ color: MUTED }}>{peopleIcon}</span>
            <p className="text-[13px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }}>No accounts yet</p>
            <p className="text-[12px] leading-5" style={{ color: MUTED }}>Add an account to see its usage and sign-ins here.</p>
            {canAdd.length > 0 && <div className="pt-2">{addControl}</div>}
          </div>
        )}
        {(live.length > 0 || pendingRows > 0) && (
          <>
            {live.length > 1 && summary && (
              <p className={`h-7 flex items-center ${ACCOUNT_GUTTER} text-[12px] leading-5 min-w-0`} style={{ color: 'var(--text-secondary)' }} role="status" data-testid="accounts-summary">
                {/* Centred under the colour chips (x 23 of the gutter); the text keeps the 34 px edge. */}
                <span className="-ml-[14px] w-1.5 h-1.5 mr-2 rounded-full shrink-0" style={{ background: best ? 'var(--color-green)' : 'var(--text-muted)' }} aria-hidden="true" data-testid="accounts-summary-dot" />
                {summary}
              </p>
            )}
            {/* One 24 px line, growing to two while the background check's
                wait wraps (below; COLUMNS_ROW_HEIGHT): the row is never
                shorter than its words, so no heading crosses its rule and
                its sticky background covers both lines. */}
            <div
              className={`sticky top-0 z-[2] ${LEDGER_INSET} grid ${LEDGER_TRACKS[layout]} gap-x-4 ${COLUMNS_ROW_HEIGHT} items-center border-b text-[11px] leading-5`}
              style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-subtle)', color: MUTED }}
              role="presentation"
              data-testid="accounts-columns"
            >
              <span className={ACCOUNT_GUTTER} data-testid="accounts-column-account">Account</span>
              {/* The Usage column's heading lies on its meters' tracks
                  (planning #518): "Usage" stands alone at the left, as the
                  other headings do, with the wait, named as the background
                  check's, at the right end of the label, bar and figure (#517
                  UX review); then "Resets", over every line's reset. The
                  wait wraps there rather than being cut: at the column's
                  floor its three tracks are 293 px, and "Usage" and its words
                  about 285 for a wait under ten minutes and 302 for one of an
                  hour or more (accounts-widths.test.ts), so the row takes a
                  second line while a long one shows. */}
              <span className={`grid ${METER_COLS} gap-x-2.5 items-center min-w-0`} data-testid="accounts-column-usage">
                <span className="col-span-3 flex items-center justify-between gap-3 min-w-0" data-testid="accounts-column-usage-title">
                  <span className="shrink-0">Usage</span>
                  {pausedUntil !== null && <RateLimitedLine as="span" wrap lead={RATE_LIMITED_PAGE_LEAD} until={pausedUntil} now={now} testId="accounts-rate-limited-page" />}
                </span>
                <span className="min-w-0 truncate" data-testid="accounts-column-resets">{RESETS_HEADING}</span>
              </span>
              {layout === 'wide'
                ? <><span data-testid="accounts-column-sign-in">Sign-in</span><span data-testid="accounts-column-web">Web session</span></>
                : <span data-testid="accounts-column-sign-in">Sign-ins</span>}
              <span />
            </div>
            {arrangement.bands.map((band) => (
              <section key={band.id} aria-label={band.title} data-testid={`accounts-band-${band.id}`}>
                <BandHeading band={band} alone={live.length === 1} />
                {/* The group's rule runs as wide as the lines' and the headings'. */}
                <div className={`${LEDGER_INSET} border-t`} style={{ borderColor: ROW_RULE }} data-testid="accounts-band-rows">
                  {band.entries.map((e) => rowOf(e))}
                </div>
              </section>
            ))}
            {(arrangement.unplaced.length > 0 || pendingRows > 0) && (
              <div className={`${LEDGER_INSET} mt-2 border-t`} style={{ borderColor: ROW_RULE }} data-testid="accounts-unplaced">
                {arrangement.unplaced.map((e) => rowOf(e))}
                {Array.from({ length: pendingRows }, (_, i) => <PendingRow key={`p-${i}`} layout={layout} />)}
              </div>
            )}
          </>
        )}
        {!empty && (
          <div className={`pt-6 ${ACCOUNT_GUTTER} text-[11px] leading-5`} style={{ color: MUTED }} data-testid="accounts-foot">
            <p>
              Allowances only. Token use and estimated cost are in{' '}
              <button type="button" onClick={actions.openTokenomics} className="hover:underline focus-ring rounded" style={{ color: 'var(--text-secondary)' }}>Tokenomics</button>.
            </p>
            {data.profiles.on && <p data-testid="accounts-claude-note">{CLAUDE_ACCOUNTS_NOTE}</p>}
            {data.profiles.on && data.platform === 'darwin' && <p data-testid="accounts-mac-note">{MAC_ONE_ACCOUNT_LINE}</p>}
            {leftovers && (
              <p data-testid="accounts-leftovers">
                {`${leftovers} Manage in `}
                <button type="button" onClick={actions.openAccountsSettings} className="hover:underline focus-ring rounded" style={{ color: 'var(--text-secondary)' }}>Settings, Accounts</button>.
              </p>
            )}
            {data.profiles.on && <p><ReadingsNote /></p>}
            {data.profiles.on && (
              <AccountIsolationChanges accounts={items.filter((i) => i.source === 'profile').map((i) => ({ profileId: i.account.id, name: i.name }))} />
            )}
          </div>
        )}
      </div>
    </PageFrame>
  )
}
