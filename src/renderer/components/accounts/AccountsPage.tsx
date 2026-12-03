// The Accounts page (nubbymong/aicc_planning#499): every account on one calm
// screen, one line each, in the Account usage page's bands (In use, Not in
// use, Not usable now). A line reads across Account, Usage, Sign-in, Web
// session and Setup token; opening it shows what manages each, under that
// column. No machine is named here: Machines is its own page, any machine
// can use any account, and signing in on a machine happens there, when a tab
// first opens on it.
//
// Presentational: what it shows and what it asks for come in as props
// (model.ts). The page never fetches; it reads the clock at each render.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import PageFrame from '../PageFrame'
import { useRenderEvery } from '../../hooks/useRenderEvery'
import type { ProviderId } from '../../../shared/providers'
import {
  arrangeCards, filterEntries, mostRoomDetail, resolveUsageProviderFilter, resolveUsageSort, USAGE_SORT_KEYS, USAGE_SORT_LABEL,
  type UsageBand, type UsageGridEntry, type UsageProviderFilter, type UsageSortKey,
} from '../../utils/accountUsageGrid'
import { providerView, selectProviderAccounts } from '../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../provider-names'
import { RowMenu } from '../ui/RowMenu'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import { RowButton } from '../settings/accounts/accounts-ui'
import { CLAUDE_OFF_USAGE_LINE, COUNTDOWN_TICK_MS, MetersPending, RENEWAL_BODY, Segmented } from './usage-parts'
import { leftoversLine, ledgerItems, nameOfProfile, type LedgerItem } from './ledger'
import { LEDGER_INSET, LEDGER_TRACKS, LedgerRow, type LedgerLayout } from './LedgerRow'
import { DeleteTokenDialog, SetupTokenDialog } from './TokenDialogs'
import type { AccountsPageActions, AccountsPageData } from './model'

const MUTED = 'var(--text-muted)'
/** Lines' ages move on while the page stays open. */
const AGE_TICK_MS = 30_000
/** The page body's width (its padding included) where each layout takes over,
 *  chosen so every sign-in layer of the open part keeps its state and actions
 *  on one line at any width (the longest, the ChatGPT account's three parts,
 *  needs about 275px): from the first up the wide columns give the layers
 *  that; below it the three sign-in columns fold into one (narrow); below the
 *  second, the layers take a row under the usage notes (compact). */
const WIDE_FROM_PX = 1150
const COMPACT_BELOW_PX = 920

/** "How readings work" on this page: the renewal line, ending with where this
 *  page shows the date (its Sign-in column; it has no countdown of its own). */
export const ACCOUNTS_RENEWAL_LINE = `${RENEWAL_BODY} The Sign-in column shows the date you must sign in again by.`

/** Not in use's note when the group holds one line: nothing to sort. */
const FREE_NOTE_ALONE = 'free to start on'

/** The person mark the rail's Accounts button shows. */
export const peopleIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="8" r="3.25" />
    <path d="M5.5 19.5c0-3.4 3-5.5 6.5-5.5s6.5 2.1 6.5 5.5" />
  </svg>
)

/** The open line, kept while the app runs, so coming back finds it open. */
const memory: { open: string | null | undefined; basis: UsageGridEntry[] | null } = { open: undefined, basis: null }

/** For the mockup's seed switch: start the next drawing afresh. */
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
}

function useLayout(ref: React.RefObject<HTMLDivElement | null>): LedgerLayout {
  const [layout, setLayout] = useState<LedgerLayout>('wide')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setLayout(el.clientWidth >= WIDE_FROM_PX ? 'wide' : el.clientWidth >= COMPACT_BELOW_PX ? 'narrow' : 'compact')
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return layout
}

/** "How readings work": the renewal line, a click away. */
function ReadingsNote() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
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
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="hover:underline focus-ring rounded" style={{ color: 'var(--text-secondary)' }} data-testid="accounts-readings">
        How readings work
      </button>
      {open && (
        <span
          role="note"
          className="absolute bottom-full left-0 mb-1.5 w-[340px] p-3 rounded-lg border text-[11.5px] leading-[17px] shadow-xl z-10"
          style={{ background: 'var(--surface-overlay)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
        >
          {ACCOUNTS_RENEWAL_LINE}
        </span>
      )}
    </span>
  )
}

/** A group's heading, in sentence case: its title, how many lines it holds,
 *  then its note. With one account on the page there is no note (there is
 *  nothing to compare it with); a group of one drops the sort from its note. */
function BandHeading({ band, alone }: { band: UsageBand; alone: boolean }) {
  const note = alone ? null : band.id === 'free' && band.entries.length === 1 ? FREE_NOTE_ALONE : band.note
  return (
    <h2 className="flex items-baseline gap-2 pt-4 pb-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
      <span data-testid="accounts-band-title">{band.title}</span>
      <span className="font-normal text-[11.5px] tabular-nums" style={{ color: MUTED }} data-testid="accounts-band-count">{band.entries.length}</span>
      {note && <small className="font-normal text-[11.5px]" style={{ color: MUTED }} data-testid="accounts-band-note">{note}</small>}
    </h2>
  )
}

/** A line before Claude Code's list first resolves. */
function PendingRow({ layout }: { layout: LedgerLayout }) {
  return (
    <div className={`${LEDGER_INSET} border-b`} style={{ borderColor: 'var(--border-subtle)' }} aria-hidden="true">
      <div className={`grid ${LEDGER_TRACKS[layout]} gap-x-4 items-start py-3 min-h-14`}>
        <span className="block h-3 w-28 rounded statusline-pending-track" />
        <MetersPending />
      </div>
    </div>
  )
}

export function AccountsPage({ data: input, actions, onClose, theme = 'dark', initialOpen }: AccountsPageProps) {
  // The countdown moves every second while one shows; ages every 30 s.
  const counting = Object.values(input.claude.usage).some((u) => typeof u.rateLimitedUntil === 'number' && u.rateLimitedUntil > Date.now())
  useRenderEvery(counting ? COUNTDOWN_TICK_MS : AGE_TICK_MS)
  const now = Date.now()
  const data: AccountsPageData = { ...input, now }
  const items = ledgerItems(data)
  const byKey = new Map(items.map((i) => [i.key, i]))
  const nameOf = (profileId: string) => nameOfProfile(items, profileId)

  const snapshot = data.accounts
  const providerName = (id: ProviderId) => providerView(snapshot, id)?.displayName ?? PROVIDER_NAMES[id]
  const profiles = data.claude.profiles
  const codexAccounts = data.codex.on ? selectProviderAccounts(snapshot, 'codex') : []
  const claudeShown = data.claude.on && (profiles === null || profiles.length > 0)
  const codexShown = codexAccounts.length > 0
  const shown: ProviderId[] = [...(claudeShown ? ['claude' as const] : []), ...(codexShown ? ['codex' as const] : [])]
  const sort = resolveUsageSort(data.sort)
  const filter = resolveUsageProviderFilter(data.provider, shown)

  // Settle, then sort (the Account usage page's rule): lines keep their
  // places while a reading arrives and move once it has settled.
  const entries = items.map((i) => i.entry)
  const settled = !data.reading && (!data.claude.on || profiles !== null)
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

  // One line open at a time. With one account, it is open.
  const [openKey, setOpenKey] = useState<string | null>(() => {
    if (memory.open !== undefined) return memory.open
    if (items.length === 1) return items[0].key
    return initialOpen ?? null
  })
  useEffect(() => { memory.open = openKey }, [openKey])
  const toggle = (key: string) => setOpenKey((k) => (k === key ? null : key))
  // Escape closes the open line, after any menu, editor or dialog has taken
  // its own Escape (they mark it handled).
  const onScreen = useSurfaceOnScreen()
  useEffect(() => {
    if (!openKey || !onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const key = openKey
      setOpenKey(null)
      requestAnimationFrame(() => {
        const row = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="accounts-row"]')).find((r) => r.dataset.accountKey === key)
        row?.querySelector<HTMLElement>('[data-testid="accounts-row-toggle"]')?.focus()
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openKey, onScreen])

  const body = useRef<HTMLDivElement>(null)
  const layout = useLayout(body)

  // The setup token's dialogs.
  const [tokenDialog, setTokenDialog] = useState<{ kind: 'generate' | 'delete'; profileId: string } | null>(null)
  const dialogItem = tokenDialog ? byKey.get(`claude:${tokenDialog.profileId}`) : undefined
  const dialogFacts = tokenDialog ? data.setupTokens.find((t) => t.profileId === tokenDialog.profileId) : undefined

  // --- Header ---
  const canAdd: ProviderId[] = [
    // macOS keeps one Claude Code sign-in in its Keychain: no second account there.
    ...(data.claude.on && data.platform !== 'darwin' ? ['claude' as const] : []),
    ...(data.codex.on ? ['codex' as const] : []),
  ]
  const addControl = canAdd.length === 0
    ? null
    : canAdd.length === 1
      ? <RowButton onClick={() => actions.addAccount(canAdd[0])} testId="accounts-add">Add account</RowButton>
      : (
        <RowMenu
          items={canAdd.map((p) => ({ key: p, label: `${providerName(p)} account`, onSelect: () => actions.addAccount(p) }))}
          label="Add account"
          trigger={<>Add account<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5L5 6.5L8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg></>}
          testId="accounts-add"
          itemTestId={(k) => `accounts-add-${k}`}
        />
      )
  const empty = settled && live.length === 0 && !data.claude.loadError
  const headerActions = (
    <>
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
    </>
  )

  const multiProvider = shown.length > 1 && filter === 'all'
  const rowOf = (entry: UsageGridEntry, inUseBand: boolean) => {
    const item: LedgerItem | undefined = byKey.get(entry.key)
    if (!item) return null
    return (
      <LedgerRow
        key={item.key}
        item={item}
        data={data}
        actions={actions}
        sort={sort}
        open={openKey === item.key}
        onToggle={() => toggle(item.key)}
        layout={layout}
        multiProvider={multiProvider}
        inUseBand={inUseBand}
        theme={theme}
        nameOf={nameOf}
        onGenerate={(profileId) => setTokenDialog({ kind: 'generate', profileId })}
        onDelete={(profileId) => setTokenDialog({ kind: 'delete', profileId })}
      />
    )
  }

  const best = arrangement.best
  const firstDrawing = arrangement.bands.length === 0
  // The summary: the free account with the most room, or that none has room.
  // A free group with lines but no best holds only accounts with no window to
  // measure (billed per token, no session yet): room cannot be judged, so the
  // line is left out rather than say none has it above the group that lists them.
  const noneHasRoom = !best && !arrangement.bands.some((b) => b.id === 'free')
  const summary: React.ReactNode = firstDrawing
    ? 'Reading each account’s usage…'
    : best
      ? <span>Most room now: <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{best.name}</span>{mostRoomDetail(best, sort)}</span>
      : noneHasRoom ? 'No free account has room right now.' : null
  const pendingRows = data.claude.on && profiles === null && !data.claude.loadError ? 2 : 0
  // Only a Claude Code profile can hold a setup token: with no such line
  // shown (or on its way), the column's heading stands over nothing and is
  // left blank.
  const tokenColumn = pendingRows > 0 || live.some((e) => byKey.get(e.key)?.source === 'profile')
  const leftovers = data.codex.on ? leftoversLine(snapshot) : null
  const context = live.length > 0 ? `${live.length} account${live.length === 1 ? '' : 's'}` : undefined

  return (
    <PageFrame title="Accounts" context={context} icon={peopleIcon} iconAccent="mauve" onClose={onClose} actions={headerActions}>
      <div ref={body} className="px-6 pb-8 min-w-0" data-testid="accounts-body">
        {!data.claude.on && (
          <p className="text-[12.5px] pt-4" style={{ color: MUTED }} data-testid="accounts-claude-off">{CLAUDE_OFF_USAGE_LINE}</p>
        )}
        {data.claude.loadError && (
          <div className="flex items-center gap-3 pt-4" role="alert" data-testid="accounts-load-error">
            <p className="text-[12.5px]" style={{ color: 'var(--status-danger)' }}>{`Could not load your accounts. ${data.claude.loadError}`}</p>
            <RowButton onClick={actions.reload}>Try again</RowButton>
          </div>
        )}
        {empty && (
          <div className="flex flex-col items-center text-center gap-2 py-20" data-testid="accounts-empty">
            <span style={{ color: MUTED }}>{peopleIcon}</span>
            <p className="text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>No accounts yet</p>
            <p className="text-[12.5px]" style={{ color: MUTED }}>Add an account to see its usage and sign-ins here.</p>
            {canAdd.length > 0 && <div className="pt-2">{addControl}</div>}
          </div>
        )}
        {(live.length > 0 || pendingRows > 0) && (
          <>
            {live.length > 1 && summary && (
              <p className="flex items-center gap-2 pt-4 text-[12.5px]" style={{ color: 'var(--text-secondary)' }} role="status" data-testid="accounts-summary">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: best ? 'var(--color-green)' : 'var(--text-muted)' }} aria-hidden="true" />
                {summary}
              </p>
            )}
            <div
              className={`sticky top-0 z-[2] ${LEDGER_INSET} grid ${LEDGER_TRACKS[layout]} gap-x-4 pt-4 pb-1.5 border-b text-[11px]`}
              style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-subtle)', color: MUTED }}
              role="presentation"
              data-testid="accounts-columns"
            >
              <span>Account</span>
              <span>Usage</span>
              {layout !== 'wide'
                ? <span>Sign-ins</span>
                : <><span>Sign-in</span><span>Web session</span><span data-testid="accounts-column-token">{tokenColumn ? 'Setup token' : ''}</span></>}
              <span />
            </div>
            {arrangement.bands.map((band) => (
              <section key={band.id} aria-label={band.title} data-testid={`accounts-band-${band.id}`}>
                <BandHeading band={band} alone={live.length === 1} />
                <div className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  {band.entries.map((e) => rowOf(e, band.id === 'in-use'))}
                </div>
              </section>
            ))}
            {(arrangement.unplaced.length > 0 || pendingRows > 0) && (
              <div className="pt-2" data-testid="accounts-unplaced">
                {arrangement.unplaced.map((e) => rowOf(e, false))}
                {Array.from({ length: pendingRows }, (_, i) => <PendingRow key={`p-${i}`} layout={layout} />)}
              </div>
            )}
          </>
        )}
        {!empty && (
          <div className="pt-5 text-[11.5px] leading-relaxed" style={{ color: MUTED }} data-testid="accounts-foot">
            <p>
              Allowances only. Token use and estimated cost are in{' '}
              <button type="button" onClick={actions.openTokenomics} className="hover:underline focus-ring rounded" style={{ color: 'var(--text-secondary)' }}>Tokenomics</button>.
              {data.claude.on && <>{' '}<ReadingsNote /></>}
            </p>
            {leftovers && (
              <p data-testid="accounts-leftovers">
                {`${leftovers} Manage in `}
                <button type="button" onClick={actions.openAccountsSettings} className="hover:underline focus-ring rounded" style={{ color: 'var(--text-secondary)' }}>Settings, Accounts</button>.
              </p>
            )}
          </div>
        )}
      </div>
      {tokenDialog?.kind === 'generate' && dialogItem && (
        <SetupTokenDialog
          name={dialogItem.name}
          replacing={!!dialogFacts}
          onGenerate={(signal) => actions.generateSetupToken(tokenDialog.profileId, signal)}
          onClose={() => setTokenDialog(null)}
        />
      )}
      {tokenDialog?.kind === 'delete' && dialogItem && dialogFacts && (
        <DeleteTokenDialog
          name={dialogItem.name}
          facts={dialogFacts}
          lent={data.remoteSignIn[tokenDialog.profileId] === 'lend'}
          onDelete={() => actions.deleteSetupToken(tokenDialog.profileId)}
          onClose={() => setTokenDialog(null)}
        />
      )}
    </PageFrame>
  )
}
