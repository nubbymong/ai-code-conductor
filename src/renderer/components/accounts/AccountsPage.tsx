// The Accounts page (nubbymong/aicc_planning#499), as the dashboard of
// 2.1.3-beta.31 (#534, the approved v3 design, plan 3.1): three focus areas.
//
//  - The overview (Overview.tsx): one tile per provider the page has on, "N
//    available now" and a column per account. Pressing a tile is the
//    provider context.
//  - The list: the contexts (Contexts.tsx: Availability with "Hide in use",
//    All, the saved views, New view) over one line per account
//    (AccountLine.tsx), in the Account usage page's groups: In use,
//    Available, Not usable now. Within a group the order is the room order.
//    Lines take their places once the readings have settled (arrangeCards),
//    so nothing moves under the pointer while they arrive.
//  - The right bar (components/RightBar.tsx), in its three modes: an
//    account's details (bar/AccountDetails.tsx), add account
//    (bar/AddAccount.tsx, the page's one add path), and a saved view's
//    editor (bar/ViewEditor.tsx). The page draws the one bar and its head
//    (the title, the colour, the details' "..." from onMenuItems); each
//    mode is its body, so the bar stays mounted across the modes and its
//    entrance plays once per opening.
//
// Every count reads the band of the merged in-use (ledger.ts
// withDashboard): the line's pill, the band, the tile, Availability and
// "Hide in use" agree. A change made in the bar shows on the line at once
// (edits), before main answers; a refusal undoes it.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import PageFrame from '../PageFrame'
import { RightBar } from '../RightBar'
import { useRenderEvery } from '../../hooks/useRenderEvery'
import { useRenderAtNextReset } from '../../hooks/useRenderAtNextReset'
import { localDay } from '../../../shared/account-types'
import { resolveIdentityColor, type IdentityColorKey } from '../../../shared/identity-colors'
import {
  countMatching, DEFAULT_ACCOUNT_CONTEXT, type AccountContext, type AccountView as SavedView, type AccountViewRule,
} from '../../../shared/account-views'
import type { ProviderId } from '../../../shared/providers'
import { PROVIDER_IDS } from '../../../shared/providers/ids'
import { arrangeCards, type UsageBand, type UsageGridEntry } from '../../utils/accountUsageGrid'
import { managedListProviders } from '../../stores/providerAccountsStore'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import {
  CLAUDE_OFF_USAGE_LINE, COUNTDOWN_TICK_MS, MUTED, RATE_LIMITED_PAGE_LEAD, RateLimitedLine, RENEWAL_BODY,
} from './usage-parts'
import { LineButton, ListHeading } from '../rows/RowParts'
import { ROW_RULE, STRIP_CONTROL_HEIGHT } from '../rows/layout'
import { PROFILES_PROVIDER, leftoversLine, ledgerItems, nameOfProfile, type LedgerItem } from './ledger'
import { ConflictBanner } from './ConflictBanner'
import { noBreakHyphens } from '../settings/accounts/accounts-ui'
import { AccountIsolationChanges, AccountIsolationNotice } from '../settings/AccountIsolationNotice'
import { ACCOUNT_GUTTER, COLUMNS_ROW_PX, LEDGER_INSET, LINE_PX, LINE_TRACKS } from './layout'
import type { AccountsPageActions, AccountsPageData } from './model'
import { AccountLine } from './AccountLine'
import { Contexts } from './Contexts'
import { contextShows, contextView, newViewId, tileStats } from './dashboard'
import { LineMenu, type LineMenuItem } from './LineMenu'
import { RowMenu, type MenuItem } from '../ui/RowMenu'
import { Overview } from './Overview'
import { AccountDetails, accountAbilities, type AccountDetailsSlots, type LineEdit } from './bar/AccountDetails'
import { AddAccount } from './bar/AddAccount'
import { ViewEditor } from './bar/ViewEditor'

/** How often ages tick while the page is on screen. */
const AGE_TICK_MS = 30_000

/** "How readings work": the renewal line, a click away. */
export const ACCOUNTS_RENEWAL_LINE = `${RENEWAL_BODY} An account's details show the date you must sign in again by.`

/** macOS keeps one Claude Code account (the Keychain is shared app-wide). */
export const MAC_ONE_ACCOUNT_LINE = 'Multiple Claude Code accounts are not available on macOS yet: Claude Code stores its sign-in token in the macOS Keychain, which is shared across the whole app, so added accounts could not be kept separate. Your single account works exactly as normal.'

/** What a Claude Code account is, said once at the foot of the page. */
export const CLAUDE_ACCOUNTS_NOTE = 'For Claude Code accounts, the email is the account and the name is only a label, and memory, settings and history are shared between them. You pick the account when a session starts.'

/** The room ReadingsNote needs above its link to open upward. */
export const READINGS_NOTE_ROOM_PX = 240

function scrollAreaTop(el: HTMLElement): number {
  for (let e = el.parentElement; e; e = e.parentElement) {
    const y = getComputedStyle(e).overflowY
    if (y === 'auto' || y === 'scroll') return e.getBoundingClientRect().top
  }
  return 0
}

export const peopleIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="8" r="3.25" />
    <path d="M5.5 19.5c0-3.4 3-5.5 6.5-5.5s6.5 2.1 6.5 5.5" />
  </svg>
)

/** What the page keeps while it is closed and opened again in one run: the
 *  settled order (so lines do not jump on the way back). */
const memory: { basis: UsageGridEntry[] | null } = { basis: null }

/** Forget the page's kept state (tests; a new window). */
export function resetAccountsPageMemory(): void {
  memory.basis = null
}

/** "How readings work": the renewal line, a click away. It opens upward,
 *  or downward when the scrolling area has too little room above the link. */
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

/** A line's place before the first reading: one shimmer line. */
function PendingLine() {
  return (
    <div className={`grid ${LINE_TRACKS} items-center gap-x-3 -mx-3 px-3`} style={{ height: LINE_PX, borderBottom: `1px solid ${ROW_RULE}` }} aria-hidden="true" data-testid="accounts-pending-row">
      <span className="statusline-pending-track bg-surface1 rounded h-2.5 w-40" />
      <span />
      <span className="statusline-pending-track bg-surface1 rounded h-2.5" />
      <span className="statusline-pending-track bg-surface1 rounded h-2.5 w-16" />
      <span />
    </div>
  )
}

/** The bar: which mode, and on what. */
type Bar =
  | { mode: 'details'; key: string; focusName?: number }
  | { mode: 'add' }
  | { mode: 'view'; view: SavedView; saved: boolean }

/** An item with the bar's change applied, so the line shows it at once. */
function withEdit(item: LedgerItem, edit: LineEdit | undefined): LedgerItem {
  if (!edit) return item
  const throwaway = edit.throwaway ?? item.throwaway
  const until = edit.throwaway === undefined ? item.throwawayUntil : (edit.throwawayUntil ?? undefined)
  // A name given in the bar is the user's own, no longer the default.
  const next: LedgerItem = { ...item, name: edit.name ?? item.name, nameIsDefault: edit.name === undefined && item.nameIsDefault, colourKey: edit.colourKey ?? item.colourKey, throwaway }
  if (throwaway && until) next.throwawayUntil = until
  else delete next.throwawayUntil
  next.subject = { ...item.subject, throwaway, ...(throwaway && until ? { throwawayUntil: until } : { throwawayUntil: undefined }) }
  return next
}

/** Whether the data has caught up with an edit (it can be dropped). */
function caughtUp(item: LedgerItem, edit: LineEdit): boolean {
  if (edit.name !== undefined && item.name !== edit.name) return false
  if (edit.colourKey !== undefined && item.colourKey !== edit.colourKey) return false
  if (edit.throwaway !== undefined && item.throwaway !== edit.throwaway) return false
  if (edit.throwaway && (edit.throwawayUntil ?? undefined) !== item.throwawayUntil) return false
  return true
}

export interface AccountsPageProps {
  data: Omit<AccountsPageData, 'now'>
  actions: AccountsPageActions
  onClose?: () => void
  theme?: 'dark' | 'light'
  /** The account whose details the bar opens on (tests, a link from another page). */
  initialOpen?: string
  /** Slots for later stages: the setup token (#500) and Lend (#443). */
  slots?: AccountDetailsSlots
}

export function AccountsPage({ data: input, actions, onClose, theme = 'dark', initialOpen, slots }: AccountsPageProps) {
  const onScreen = useSurfaceOnScreen()
  const counting = Object.values(input.profiles.usage).some((u) => typeof u.rateLimitedUntil === 'number' && u.rateLimitedUntil > Date.now())
  useRenderEvery(onScreen ? (counting ? COUNTDOWN_TICK_MS : AGE_TICK_MS) : null)
  const resets: string[] = []
  for (const u of Object.values(input.profiles.usage)) for (const b of u.buckets ?? []) if (b.resetsAt) resets.push(b.resetsAt)
  for (const v of Object.values(input.registry.usage)) for (const b of v.buckets ?? []) if (b.resetsAt) resets.push(b.resetsAt)
  useRenderAtNextReset(onScreen ? resets : [])
  const now = Date.now()
  const today = localDay(now)
  const data: AccountsPageData = { ...input, now }

  // The bar's changes, shown on their lines before main answers.
  const [edits, setEdits] = useState<Record<string, LineEdit>>({})
  const onEdited = useCallback((key: string, edit: LineEdit | undefined) => {
    setEdits((prev) => {
      const next = { ...prev }
      if (edit) next[key] = { ...prev[key], ...edit }
      else delete next[key]
      return next
    })
  }, [])
  const base = ledgerItems(data)
  const items = base.map((i) => withEdit(i, edits[i.key]))
  const baseKey = JSON.stringify(base.map((i) => [i.key, i.name, i.colourKey, i.throwaway, i.throwawayUntil ?? null]))
  useEffect(() => {
    setEdits((prev) => {
      const keys = Object.keys(prev)
      if (keys.length === 0) return prev
      const next = { ...prev }
      for (const k of keys) {
        const it = base.find((i) => i.key === k)
        if (!it || caughtUp(it, prev[k])) delete next[k]
      }
      return Object.keys(next).length === keys.length ? prev : next
    })
  }, [baseKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const byKey = new Map(items.map((i) => [i.key, i]))
  const nameOf = (profileId: string) => nameOfProfile(items, profileId)
  const snapshot = data.accounts
  const list = data.profiles.list

  // The context, saved as it changes; shown at once.
  const views = data.views ?? []
  const [chosenContext, setContextState] = useState<AccountContext>(data.context ?? DEFAULT_ACCOUNT_CONTEXT)
  const savedContext = JSON.stringify(data.context ?? DEFAULT_ACCOUNT_CONTEXT)
  useEffect(() => { setContextState(JSON.parse(savedContext) as AccountContext) }, [savedContext])
  // The overview: one tile per provider the page has on.
  const registryOn = new Set(data.registry.on ? managedListProviders(snapshot).map((p) => p.providerId) : [])
  // A tile per provider that is on: Claude Code's while its profiles are,
  // every other's while the registry lists it.
  const onNow = new Set<ProviderId>(registryOn)
  onNow.delete(PROFILES_PROVIDER)
  if (data.profiles.on) onNow.add(PROFILES_PROVIDER)
  const tileProviders = PROVIDER_IDS.filter((p) => onNow.has(p))
  // A saved provider that is not on now: every line shows, and the choice is
  // kept for when it is back.
  const context: AccountContext = chosenContext.providerId && !tileProviders.includes(chosenContext.providerId)
    ? (({ providerId: _p, ...rest }) => rest)(chosenContext)
    : chosenContext
  const setContext = (next: AccountContext) => {
    const clean: AccountContext = { kind: next.kind }
    if (next.kind === 'view' && next.viewId) clean.viewId = next.viewId
    if (next.hideInUse) clean.hideInUse = true
    if (next.providerId) clean.providerId = next.providerId
    setContextState(clean)
    actions.setContext(clean)
  }

  // The bar. Undefined: nobody has chosen yet, so a single account's details
  // open by themselves, even when the list arrives after the first drawing
  // (as its line did on the ledger); once the user opens or closes anything,
  // their choice stands.
  const [chosenBar, setBar] = useState<Bar | null | undefined>(() => (initialOpen ? { mode: 'details', key: initialOpen } : undefined))
  const soleKey = items.length === 1 ? items[0].key : null
  const bar: Bar | null = chosenBar !== undefined ? chosenBar : soleKey ? { mode: 'details', key: soleKey } : null
  const [draft, setDraft] = useState<readonly AccountViewRule[] | null>(null)
  // The head's parts a mode body reports: the details' rare actions (the
  // "...": its items' words are kept here, and a choice runs the body's
  // latest action), the colour picked while adding, the view's name as it is
  // typed.
  const detailsActions = useRef<MenuItem[]>([])
  const [detailsMenu, setDetailsMenu] = useState<readonly Omit<MenuItem, 'onSelect'>[]>([])
  const onMenuItems = useCallback((list: MenuItem[]) => {
    detailsActions.current = list
    const words = list.map(({ key, label, separated, detail }) => ({ key, label, separated, detail }))
    setDetailsMenu((cur) => (JSON.stringify(cur) === JSON.stringify(words) ? cur : words))
  }, [])
  const [addAccent, setAddAccent] = useState<IdentityColorKey | null>(null)
  const [viewName, setViewName] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const onDraft = useCallback((rules: readonly AccountViewRule[]) => setDraft(rules), [])
  const closeBar = () => { setBar(null); setDraft(null) }
  const openDetails = (key: string) => { setDraft(null); setBar({ mode: 'details', key }) }
  // The bar closes on its close button or Escape (RightBar inside it; the
  // page's own Escape below anywhere else on the page), after any menu,
  // editor or dialog has taken its own Escape; the focus goes back to the
  // line whose details it held.
  const lineEl = (key: string) => listRef.current?.querySelector<HTMLElement>(`[data-testid="accounts-row"][data-account-key="${key}"]`) ?? null
  const closeDetails = (key: string) => {
    closeBar()
    requestAnimationFrame(() => lineEl(key)?.focus())
  }
  const editing = bar?.mode === 'view' && draft ? { rules: [...draft] } : null

  // What the context shows.
  const visible = items.filter((i) => contextShows(i, context, views, today, editing))
  const visibleKeys = new Set(visible.map((i) => i.key))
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
  // An account added while the page is open joins the top of its group.
  const known = useRef<Set<string> | null>(null)
  const [fresh, setFresh] = useState<readonly string[]>([])
  const keysNow = items.map((i) => i.key).join('\n')
  useEffect(() => {
    if (!settled) return
    const keys = keysNow ? keysNow.split('\n') : []
    if (!known.current) { known.current = new Set(keys); return }
    const added = keys.filter((k) => !known.current!.has(k))
    for (const k of added) known.current.add(k)
    if (added.length) setFresh((f) => [...added, ...f])
  }, [settled, keysNow])
  const arrangement = arrangeCards(
    entries.filter((e) => visibleKeys.has(e.key)),
    basis ? basis.filter((e) => visibleKeys.has(e.key)) : null,
  )
  const bands: UsageBand[] = arrangement.bands.map((b) => {
    const top = b.entries.filter((e) => fresh.includes(e.key))
    return top.length ? { ...b, entries: [...top, ...b.entries.filter((e) => !fresh.includes(e.key))] } : b
  })

  const tiles = tileProviders.map((p) => tileStats(items, p))
  const canAdd: ProviderId[] = [
    ...(data.profiles.on && data.platform !== 'darwin' ? [PROFILES_PROVIDER] : []),
    ...(data.registry.on ? managedListProviders(snapshot).filter((p) => p.enabled).map((p) => p.providerId) : []),
  ]

  // A page-wide pause: the soonest rate limit among the available accounts.
  let pausedUntil: number | null = null
  for (const i of visible) {
    if (i.source !== 'profile' || i.entry.inUse || ['parked', 'off', 'pending', 'sign-in'].includes(i.entry.state)) continue
    const until = i.row?.rateLimitedUntil
    if (typeof until === 'number' && until > now && (pausedUntil === null || until < pausedUntil)) pausedUntil = until
  }

  // The right-click menu, and what it says when a change is refused.
  const [menu, setMenu] = useState<{ key: string; at: { x: number; y: number } } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const menuItem = menu ? byKey.get(menu.key) : undefined
  const menuItems: LineMenuItem[] = []
  if (menuItem) {
    const k = menuItem.account
    menuItems.push({ key: 'details', label: 'Open details', onSelect: () => openDetails(menuItem.key) })
    // The bar's own rules (accountAbilities): nothing the bar would refuse.
    const can = accountAbilities(menuItem, snapshot)
    if (can.editable) menuItems.push({ key: 'rename', label: 'Rename', onSelect: () => { setDraft(null); setBar({ mode: 'details', key: menuItem.key, focusName: Date.now() }) } })
    if (menuItem.active ? can.canMakeInactive : can.canMakeActive) {
      const next = !menuItem.active
      menuItems.push({
        key: next ? 'make-active' : 'make-inactive',
        label: next ? 'Make active' : 'Make inactive',
        onSelect: () => {
          setNotice(null)
          void actions.setActive(k, next).then((r) => { if (!r.ok) setNotice(r.message) }, () => setNotice('That did not work; try again.'))
        },
      })
    }
    menuItems.push({
      key: 'throwaway',
      label: menuItem.throwaway ? 'Not a throwaway' : 'Mark as throwaway',
      onSelect: () => {
        const on = !menuItem.throwaway
        onEdited(menuItem.key, { throwaway: on, throwawayUntil: null })
        if (on) openDetails(menuItem.key)
        void actions.setThrowaway(k, on).then((why) => { if (why) { onEdited(menuItem.key, undefined); setNotice(why) } })
      },
    })
  }

  // The bar's own content.
  const shownItem = bar?.mode === 'details' ? byKey.get(bar.key) : undefined
  useEffect(() => { if (bar?.mode === 'details' && !byKey.has(bar.key) && settled) setBar(null) }, [bar, settled, keysNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const saveView = async (view: SavedView): Promise<string | null> => {
    const why = await actions.saveView(view)
    if (why) return why
    setDraft(null)
    setBar(null)
    setContext({ ...context, kind: 'view', viewId: view.id })
    return null
  }
  // Not deleted: the editor stays open on the view and says why.
  const deleteView = async (id: string): Promise<string | null> => {
    const why = await actions.deleteView(id)
    if (why) return why
    closeBar()
    if (context.kind === 'view' && context.viewId === id) setContext({ ...context, kind: 'availability', viewId: undefined })
    return null
  }
  const providerScoped = context.providerId ? items.filter((i) => i.providerId === context.providerId) : items
  // The bar: its head, then its body, for the mode it is in.
  const barHead: { title: string; accent?: string; actions?: React.ReactNode; onClose: () => void } | null = bar === null ? null
    : bar.mode === 'details'
      ? (shownItem
        ? {
          title: shownItem.name,
          accent: resolveIdentityColor(shownItem.colourKey as IdentityColorKey, theme),
          actions: (
            <RowMenu
              items={detailsMenu.map((w) => ({ ...w, onSelect: () => detailsActions.current.find((i) => i.key === w.key)?.onSelect() }))}
              disabled={detailsMenu.length === 0}
              label={`More actions for ${shownItem.name}`}
              testId="accounts-bar-menu"
              itemTestId={(k) => `accounts-bar-menu-${k}`}
              width={236}
            />
          ),
          onClose: () => closeDetails(shownItem.key),
        }
        : null)
      : bar.mode === 'add'
        ? { title: 'Add account', ...(addAccent ? { accent: resolveIdentityColor(addAccent, theme) } : {}), onClose: closeBar }
        : { title: viewName.trim() || 'New view', onClose: closeBar }
  // Escape from anywhere else on the page while the bar is open (the focus
  // left on a line after a click or Enter, or on nothing): the bar closes,
  // as from inside it. A menu, a dialog or a field that takes the key itself
  // marks it handled (or stops it), and the bar leaves it alone.
  const pageRef = useRef<HTMLDivElement>(null)
  const closeOnEscape = useRef<(() => void) | null>(null)
  closeOnEscape.current = barHead ? barHead.onClose : null
  const barOpen = barHead !== null
  useEffect(() => {
    if (!barOpen || !onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      const t = e.target
      if (!(t instanceof Node) || !(t === document.body || pageRef.current?.contains(t))) return
      e.preventDefault()
      closeOnEscape.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [barOpen, onScreen])
  const barNode = bar === null || barHead === null ? null
    : bar.mode === 'details'
      ? (shownItem ? <AccountDetails key="details" item={shownItem} data={data} now={now} theme={theme} actions={actions} nameOf={nameOf} onMenuItems={onMenuItems} onEdited={onEdited} focusName={bar.focusName} slots={slots} /> : null)
      : bar.mode === 'add'
        ? <AddAccount providers={canAdd} initialProvider={context.providerId} items={items} now={now} theme={theme} onAdd={async (p, choice) => { const why = await actions.addWith(p, choice); if (!why) closeBar(); return why }} onAccent={setAddAccent} />
        : <ViewEditor view={bar.view} saved={bar.saved} providers={tileProviders} count={(rules) => countMatching(providerScoped.map((i) => i.subject), { rules: [...rules] }, today)} onDraft={onDraft} onName={setViewName} onSave={saveView} onDelete={deleteView} onClose={closeBar} />

  const empty = settled && items.length === 0 && !data.profiles.loadError
  const pendingRows = data.profiles.on && list === null && !data.profiles.loadError ? 2 : 0
  const leftovers = data.registry.on ? leftoversLine(snapshot) : null
  const conflicts = snapshot?.registry.mode === 'ready' ? snapshot.conflicts : []
  const addButton = canAdd.length > 0 ? <LineButton onClick={() => { setDraft(null); setBar({ mode: 'add' }) }} testId="accounts-add">Add account</LineButton> : null
  const headerActions = !empty && addButton ? <span className={`${STRIP_CONTROL_HEIGHT} flex items-center gap-1`} data-testid="page-strip-controls">{addButton}</span> : undefined
  const lineOf = (e: UsageGridEntry) => {
    const item = byKey.get(e.key)
    if (!item) return null
    // Under a profile's line, whatever its last managed launch could not
    // confirm for that account (a refused or unchecked launch; nothing when
    // all is well, so the line keeps its one shape).
    const isolation = item.source === 'profile' && data.profiles.on
      ? <div className={`${ACCOUNT_GUTTER} [&:not(:empty)]:pb-3`} data-testid="accounts-isolation"><AccountIsolationNotice profileId={item.account.id} /></div>
      : null
    return (
      <React.Fragment key={item.key}>
      <AccountLine
        item={item}
        now={now}
        today={today}
        theme={theme}
        reading={!!data.reading}
        selected={bar?.mode === 'details' && bar.key === item.key}
        nameOf={nameOf}
        onOpen={openDetails}
        onMenu={(key, at) => setMenu({ key, at })}
      />
      {isolation}
      </React.Fragment>
    )
  }
  const shownView = contextView(context, views)
  const pageContext = items.length > 0 ? `${items.length} account${items.length === 1 ? '' : 's'}` : undefined

  return (
    <PageFrame title="Accounts" context={pageContext} icon={peopleIcon} iconAccent="mauve" onClose={onClose} actions={headerActions} scrollable={false}>
      <div ref={pageRef} className="flex-1 flex min-h-0" data-testid="accounts-page">
        <div ref={listRef} className="flex-1 min-w-0 overflow-y-auto" data-testid="accounts-scroll">
          <div className="px-6 pt-3 pb-8 min-w-0 flex flex-col gap-3" data-testid="accounts-body">
            {!data.profiles.on && (
              <p className="text-[12px] leading-5" style={{ color: MUTED }} data-testid="accounts-claude-off">{CLAUDE_OFF_USAGE_LINE}</p>
            )}
            {data.profiles.loadError && (
              <div className="flex items-center gap-3" role="alert" data-testid="accounts-load-error">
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
                {addButton && <div className="pt-2">{addButton}</div>}
              </div>
            )}
            {(items.length > 0 || pendingRows > 0) && (
              <>
                <Overview tiles={tiles} pressed={context.providerId} onPress={(p) => setContext({ ...context, providerId: p })} />
                <Contexts
                  context={context}
                  views={views}
                  editingId={bar?.mode === 'view' ? (bar.saved ? bar.view.id : 'new') : null}
                  onChange={(c) => { if (bar?.mode === 'view') closeBar(); setContext(c) }}
                  onNewView={() => setBar({ mode: 'view', view: { id: newViewId(), name: '', rules: [] }, saved: false })}
                  onEditView={(id) => { const v = views.find((x) => x.id === id); if (v) setBar({ mode: 'view', view: v, saved: true }) }}
                />
                {notice && (
                  <p className="text-[12px] leading-5" style={{ color: 'var(--status-danger)' }} role="alert" data-testid="accounts-notice">{notice}</p>
                )}
                {pausedUntil !== null && <RateLimitedLine lead={RATE_LIMITED_PAGE_LEAD} until={pausedUntil} now={now} testId="accounts-rate-limited-page" />}
                <div>
                  <div
                    className={`sticky top-0 z-[2] ${LEDGER_INSET} grid ${LINE_TRACKS} gap-x-3 items-center border-b text-[11px] leading-5`}
                    style={{ height: COLUMNS_ROW_PX, background: 'var(--surface-stage)', borderColor: 'var(--border-subtle)', color: MUTED }}
                    role="presentation"
                    data-testid="accounts-columns"
                  >
                    <span className={`${ACCOUNT_GUTTER} truncate`} data-testid="accounts-column-account">{shownView ? shownView.name : 'Account'}</span>
                    <span className="text-center" data-testid="accounts-column-sessions">Sessions</span>
                    <span data-testid="accounts-column-spark">Last 7 days</span>
                    <span data-testid="accounts-column-usage">Usage</span>
                    <span className="text-center" data-testid="accounts-column-sign-in">Sign-in</span>
                  </div>
                  {bands.map((band) => (
                    <section key={band.id} aria-label={band.title} data-testid={`accounts-band-${band.id}`}>
                      <ListHeading gutter={ACCOUNT_GUTTER} title={band.title} count={band.entries.length} note={band.note} testId={`accounts-band-heading-${band.id}`} titleTestId="accounts-band-title" countTestId="accounts-band-count" />
                      <div className={`${LEDGER_INSET} border-t`} style={{ borderColor: ROW_RULE }} data-testid="accounts-band-rows">
                        {band.entries.map((e) => lineOf(e))}
                      </div>
                    </section>
                  ))}
                  {(arrangement.unplaced.length > 0 || pendingRows > 0) && (
                    <div className={`${LEDGER_INSET} mt-2 border-t`} style={{ borderColor: ROW_RULE }} data-testid="accounts-unplaced">
                      {arrangement.unplaced.map((e) => lineOf(e))}
                      {Array.from({ length: pendingRows }, (_, i) => <PendingLine key={`p-${i}`} />)}
                    </div>
                  )}
                  {settled && visible.length === 0 && items.length > 0 && (
                    <p className={`py-4 ${ACCOUNT_GUTTER} text-[12px] leading-5`} style={{ color: MUTED }} data-testid="accounts-context-empty">No account matches.</p>
                  )}
                </div>
              </>
            )}
            {!empty && (
              <div className="pt-6 text-[11px] leading-5" style={{ color: MUTED }} data-testid="accounts-foot">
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
        </div>
        {barNode && bar && barHead && (
          <div
            className="flex shrink-0 min-h-0"
            data-testid="accounts-bar-host"
            data-mode={bar.mode}
          >
            <RightBar mode={bar.mode} title={barHead.title} accent={barHead.accent} actions={barHead.actions} onClose={barHead.onClose} testId="accounts-bar">
              {barNode}
            </RightBar>
          </div>
        )}
      </div>
      {menu && menuItem && <LineMenu at={menu.at} items={menuItems} label={`Actions for ${menuItem.name}`} onClose={closeMenu} restoreFocus={() => lineEl(menu.key)?.focus()} />}
    </PageFrame>
  )
}
