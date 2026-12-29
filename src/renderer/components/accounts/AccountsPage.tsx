// The Accounts page, as the dashboard of
// 2.1.3-beta.31 (#534, the approved v3 design, plan 3.1) with the approved
// "Accounts page" mockup v1 of 2.1.3-beta.32 (canvas 583a78fb501131b78882fb78):
// two focus areas. beta.31's overview tiles are gone; since 2.1.3-beta.40 a
// chip for each assistant, after the views, takes their one job: list one
// assistant's accounts at a time.
//
//  - The list: the contexts (Contexts.tsx: Availability with "Hide in use",
//    All, the saved views, New view, and the assistant chips) over one card
//    per account (AccountCard.tsx), each CARD_WIDTH_PX wide, in two left-aligned
//    columns from CARD_TWO_COLUMNS_PAGE_PX of PAGE (one under it: the
//    page's width decides, so opening the bar never moves a card; the
//    approved mockup v2 of 2.1.3-beta.33), in the Account usage page's groups: In use, Available, Not
//    usable now, each headed by its title and its count alone. Within a
//    group the order is the weekly order (cards.ts weeklyOrder, #564).
//    Cards take their places once the readings have settled (arrangeCards),
//    so nothing moves under the pointer while they arrive.
//  - An account being added (pending.ts) has a card of its own, first in
//    Available (PendingAccountCard.tsx); the header and that heading count it.
//  - The right bar (components/RightBar.tsx), in its modes: an
//    account's details (bar/AccountDetails.tsx), add account
//    (bar/AddAccount.tsx, the page's one add path), a sign-in under way or
//    waiting to be finished (bar/SignInPanel.tsx), and a saved view's
//    editor (bar/ViewEditor.tsx). The page draws the one bar and its head
//    (the title, the colour, the details' "..." from onMenuItems); each
//    mode is its body, so the bar stays mounted across the modes and its
//    entrance plays once per opening.
//
// Every count reads the band of the merged in-use (ledger.ts
// withDashboard): the card's pill, the band, Availability and "Hide in use"
// agree. A change made in the bar shows on the card at once (edits), before
// main answers; a refusal undoes it.
//
// No paragraph of explanation (owner, 2026-12-08: "It reads like a word
// document not a dashboard"): what an account is, what is shared and why a
// Mac keeps one account are the Feature Guide's. What the page points to is
// a quiet link in its header: Tokenomics, and, while there are some, the
// archived accounts and unfinished setups Settings, Accounts manages. A
// launch the user must act on is one line in that account's details.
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
import { PROVIDER_IDS, unavailableAssistantMessage } from '../../../shared/providers/ids'
import { arrangeCards, bandNote, BAND_TITLE, type UsageBand, type UsageGridEntry } from '../../utils/accountUsageGrid'
import { accountDisplayName, managedListProviders, notCarriedOverText } from '../../stores/providerAccountsStore'
import { useAccountsPanelStore } from '../../stores/accountsPanelStore'
import { useSignInRunStore, type SignInRun } from '../../stores/signInRunStore'
import { useOnChange, useOnChangeLayout, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import {
  CLAUDE_OFF_USAGE_LINE, COUNTDOWN_TICK_MS, MUTED, RateLimitedLine,
} from './usage-parts'
import { LineButton, ListHeading } from '../rows/RowParts'
import { STRIP_CONTROL_HEIGHT } from '../rows/layout'
import { PROFILES_PROVIDER, leftoversLine, ledgerItems, nameOfProfile, type LedgerItem } from './ledger'
import { ConflictBanner } from './ConflictBanner'
import { ACCOUNTS_PAGE_CONTAINER, CARD_GRID, CARD_PAD, CARD_ROWS, GROUP_HEADING_GUTTER } from './layout'
import { PendingPie } from './UsagePie'
import { refreshKeyOf, type AccountsPageActions, type AccountsPageData } from './model'
import { AccountCard } from './AccountCard'
import { weeklyOrder } from './cards'
import { Contexts } from './Contexts'
import { contextShows, newViewId } from './dashboard'
import { DotsButton, ItemMenu, isMenuItem, type MenuEntry, type MenuItem } from '../ui/ItemMenu'
import { MENU_WORDS, asks } from '../ui/menuWords'
import { AccountDetails, accountAbilities, type AccountDetailsSlots, type LineEdit } from './bar/AccountDetails'
import { AddAccount, type AddDraft } from './bar/AddAccount'
import { mayMoveFocus } from './bar/focus'
import { SignInAgainPanel, SignInPanel } from './bar/SignInPanel'
import type { AgainDraft } from './sign-in/SignInAgainStep'
import { ViewEditor } from './bar/ViewEditor'
import { PendingAccountCard } from './PendingAccountCard'
import { pendingAccounts } from './pending'
import { CLAUDE_CODE_OFF, DID_NOT_WORK, NOT_LOADED, NO_ACCOUNTS, RATE_LIMITED_PAGE_LEAD, RATE_LIMITED_PAGE_TITLE, SIGN_IN_ADD_TITLE, SIGN_IN_AGAIN_TITLE, THROWAWAY_NOT_MARKED, filesLeftBehind } from './words'

/** How often ages tick while the page is on screen. */
const AGE_TICK_MS = 30_000

export const peopleIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="8" r="3.25" />
    <path d="M5.5 19.5c0-3.4 3-5.5 6.5-5.5s6.5 2.1 6.5 5.5" />
  </svg>
)

/** What the page keeps while it is closed and opened again in one run: the
 *  settled order (so lines do not jump on the way back), and the sign-ins its
 *  bar has shown, with what the form held when it started them. */
const memory: { basis: UsageGridEntry[] | null; panelRuns: Map<string, FormBar | undefined> } = { basis: null, panelRuns: new Map() }

/** Forget the page's kept state (tests; a new window). */
export function resetAccountsPageMemory(): void {
  memory.basis = null
  memory.panelRuns.clear()
}

/** A card's place before the first reading: one shimmer card, the shape
 *  and height of a card. */
function PendingCard() {
  return (
    <div className={`grid ${CARD_ROWS} gap-y-2.5 items-center ${CARD_PAD} rounded-[10px] border`} style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-panel)' }} aria-hidden="true" data-testid="accounts-pending-row">
      <span className="statusline-pending-track bg-surface1 rounded h-2.5 w-40" />
      <span className="flex items-center gap-2"><PendingPie /><span className="statusline-pending-track bg-surface1 rounded h-2.5 w-16" /></span>
    </div>
  )
}

/** The bar: which mode, and on what. */
type Bar =
  | { mode: 'details'; key: string; focusName?: number }
  /** `comeback`: the bar came back to the form by itself. */
  | { mode: 'add'; providerId?: ProviderId; draft?: AddDraft; comeback?: boolean }
  | { mode: 'sign-in'; runId: string }
  | { mode: 'again'; accountId: string; draft?: AgainDraft; comeback?: boolean }
  | { mode: 'view'; view: SavedView; saved: boolean }

/** The bar on a form a sign-in can be started from, and stopped back to. */
type FormBar = Extract<Bar, { mode: 'add' } | { mode: 'again' }>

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
  // The sign-ins, and the accounts they are adding (each with a card of its own).
  const runs = useSignInRunStore((s) => s.runs)
  const pending = data.registry.on ? pendingAccounts(snapshot, runs, items) : []

  // The context, saved as it changes; shown at once.
  const views = data.views ?? []
  const [chosenContext, setContextState] = useState<AccountContext>(data.context ?? DEFAULT_ACCOUNT_CONTEXT)
  const savedContext = JSON.stringify(data.context ?? DEFAULT_ACCOUNT_CONTEXT)
  useOnChange(() => { setContextState(JSON.parse(savedContext) as AccountContext) }, [savedContext])
  // The providers the page has on: Claude Code's while its profiles are,
  // every other's while the registry lists it.
  const registryOn = new Set(data.registry.on ? managedListProviders(snapshot).map((p) => p.providerId) : [])
  const onNow = new Set<ProviderId>(registryOn)
  onNow.delete(PROFILES_PROVIDER)
  if (data.profiles.on) onNow.add(PROFILES_PROVIDER)
  const providersOn = PROVIDER_IDS.filter((p) => onNow.has(p))
  // A saved provider context (a harness chip's press, or beta.31's tile
  // press) that is not on now: every card shows, and the choice is kept for
  // when it is back.
  const context: AccountContext = chosenContext.providerId && !providersOn.includes(chosenContext.providerId)
    ? (({ providerId: _p, ...rest }) => rest)(chosenContext)
    : chosenContext
  // What an add that finishes later sees: the context now, not the one of the
  // drawing that started it.
  const contextNow = useRef(context)
  contextNow.current = context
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
  const detailsActions = useRef<readonly MenuEntry[]>([])
  const [detailsMenu, setDetailsMenu] = useState<readonly MenuEntry[]>([])
  const onMenuItems = useCallback((list: readonly MenuEntry[]) => {
    detailsActions.current = list
    // Its words (a JSON copy holds no actions): the head draws again only when they change.
    setDetailsMenu((cur) => (JSON.stringify(cur) === JSON.stringify(list) ? cur : list))
  }, [])
  // The details' "..." open, for the account it opened on (the one menu part).
  const [barMenu, setBarMenu] = useState<{ key: string; at: HTMLElement } | null>(null)
  // A refresh that takes the last rare action away shuts it: the menu goes
  // without its onClose, and an open state left behind would open it again,
  // by itself, once an action came back.
  useEffect(() => { if (detailsMenu.length === 0) setBarMenu(null) }, [detailsMenu.length])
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

  // The bar on a sign-in: which run, and the card it belongs to.
  const shownRunId = bar?.mode === 'sign-in' ? bar.runId : null
  const shownRun = shownRunId ? runs.find((r) => r.id === shownRunId) : undefined
  // "Sign in again" before anything runs: the account asked about, and the
  // colour of the new one once "A different account" is chosen.
  const againAccount = bar?.mode === 'again' ? snapshot?.accounts.find((a) => a.id === bar.accountId) : undefined
  const [againNaming, setAgainNaming] = useState<IdentityColorKey | null>(null)
  const againKey = againAccount && !againNaming ? `${againAccount.providerId}:${againAccount.id}` : null
  const litKey = shownRun?.accountId ? `${shownRun.providerId}:${shownRun.accountId}` : againKey
  const cardEl = (key: string) => listRef.current?.querySelector<HTMLElement>(`[data-account-key="${key}"][data-testid^="accounts-"]`) ?? null
  // `pressed`: the user asked for the move. Without it, the focus moves only
  // from the bar or from nothing.
  const focusAfter = (key: string | null, pressed = false) => {
    requestAnimationFrame(() => {
      if (!pressed && !mayMoveFocus()) return
      const card = key ? cardEl(key) : null
      ;(card ?? document.querySelector<HTMLElement>('[data-testid="accounts-add"]'))?.focus()
    })
  }
  const showRun = (runId: string) => {
    if (!memory.panelRuns.has(runId)) memory.panelRuns.set(runId, undefined)
    setDraft(null)
    setBar({ mode: 'sign-in', runId })
  }
  const openPending = (accountId: string) => {
    const id = useSignInRunStore.getState().open(accountId)
    if (id) showRun(id)
  }
  const sayUnmarked = (run: SignInRun) => {
    if (run.markFailed) setNotice(run.markFailed.why ? `${THROWAWAY_NOT_MARKED}: ${run.markFailed.why}` : THROWAWAY_NOT_MARKED)
  }
  /** The bar shut on a sign-in: a finished one is let go, any other goes on. */
  const closeSignIn = () => {
    const key = litKey
    if (shownRun && (shownRun.state === 'done' || shownRun.state === 'left' || shownRun.removeRefused)) {
      memory.panelRuns.delete(shownRun.id)
      sayUnmarked(shownRun)
      useSignInRunStore.getState().dismiss(shownRun.id)
    }
    closeBar()
    focusAfter(key, true)
  }
  // Cancel and "Sign in another way" go back to the form the sign-in came from,
  // with what was chosen there; Discard shuts the bar. The run says Stopping
  // until main is done. One whose setup main would not remove is let go: the
  // setup stays listed.
  const leaving = useRef<{ runId: string; back?: FormBar } | null>(null)
  const stopRun = (run: SignInRun) => {
    const form: FormBar = run.kind === 'again' && run.accountId ? { mode: 'again', accountId: run.accountId } : { mode: 'add', providerId: run.providerId }
    leaving.current = { runId: run.id, back: memory.panelRuns.get(run.id) ?? form }
    if (run.removeRefused) useSignInRunStore.getState().dismiss(run.id)
    else void useSignInRunStore.getState().cancel(run.id)
  }
  const discardRun = (run: SignInRun) => {
    leaving.current = { runId: run.id }
    void useSignInRunStore.getState().discard(run.id)
  }
  // "Signed in" has been shown: the account's own details take the bar.
  const finishShown = (run: SignInRun) => {
    memory.panelRuns.delete(run.id)
    sayUnmarked(run)
    useSignInRunStore.getState().dismiss(run.id)
    if (!run.accountId) { closeBar(); return }
    const key = `${run.providerId}:${run.accountId}`
    openDetails(key)
    focusAfter(key)
  }
  // The run the bar was on is gone. One that had signed in was let go by the
  // window that showed it too: for the bar it ended as any other.
  const lastShown = useRef<SignInRun | undefined>(undefined)
  if (shownRun) lastShown.current = shownRun
  useOnChangeLayout(() => {
    if (!shownRunId || shownRun) return
    const last = lastShown.current
    if (last?.id === shownRunId && last.state === 'done') { finishShown(last); return }
    const left = leaving.current
    leaving.current = null
    memory.panelRuns.delete(shownRunId)
    if (left?.runId === shownRunId && left.back) { setBar({ ...left.back, comeback: true }); return }
    closeBar()
    focusAfter(null)
  }, [shownRunId, !!shownRun])
  // One that finished while the bar was elsewhere: let go, whoever started it,
  // after whoever else shows it has had its turn. Files left behind of one the
  // bar showed are said in the notice line.
  useOnChange(() => {
    for (const run of runs) {
      if (run.id === shownRunId || !(run.state === 'done' || (run.state === 'left' && memory.panelRuns.has(run.id)))) continue
      memory.panelRuns.delete(run.id)
      sayUnmarked(run)
      if (run.state === 'left') {
        const whose = snapshot?.accounts.find((a) => a.id === run.accountId)
        const text = filesLeftBehind(run.notCarriedOver)
        setNotice({ text: whose ? `${accountDisplayName(snapshot, whose)}: ${text}` : text, title: notCarriedOverText(run.notCarriedOver) })
      }
      setTimeout(() => useSignInRunStore.getState().dismiss(run.id), 0)
    }
  }, [runs, shownRunId])
  // Asked for from elsewhere: read once.
  const request = useAccountsPanelStore((s) => s.request)
  useOnChange(() => {
    const asked = request ? useAccountsPanelStore.getState().take() : null
    if (!asked) return
    if (asked.kind === 'add') { setDraft(null); setBar({ mode: 'add', providerId: asked.providerId }); return }
    // A sign-in already there for it is shown, and a setup or a sign-in main
    // lists is taken up.
    const runId = useSignInRunStore.getState().open(asked.accountId)
    if (runId) { showRun(runId); return }
    if (asked.kind === 'again') { setDraft(null); setBar({ mode: 'again', accountId: asked.accountId }) }
  }, [request])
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
  // Within a group, the weekly order (#564), ties in the list's own order;
  // an account added while the page is open still leads its group.
  const listIndex = new Map(entries.map((e, i) => [e.key, i]))
  const bands: UsageBand[] = arrangement.bands.map((b) => {
    const ordered = weeklyOrder([...b.entries].sort((x, y) => (listIndex.get(x.key) ?? 0) - (listIndex.get(y.key) ?? 0)))
    const top = ordered.filter((e) => fresh.includes(e.key))
    return { ...b, entries: [...top, ...ordered.filter((e) => !fresh.includes(e.key))] }
  })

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
  const [menu, setMenu] = useState<{ key: string; at: { x: number; y: number; from: Element } } | null>(null)
  const [notice, setNotice] = useState<string | { text: string; title: string } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const menuItem = menu ? byKey.get(menu.key) : undefined
  // The bar's own rules (accountAbilities): nothing the bar would refuse.
  const can = menuItem ? accountAbilities(menuItem, snapshot) : null
  const menuItems = menuItem && can ? accountLineMenu(
    { editable: can.editable, active: menuItem.active, canToggleActive: menuItem.active ? can.canMakeInactive : can.canMakeActive, throwaway: menuItem.throwaway },
    {
      openDetails: () => openDetails(menuItem.key),
      rename: () => { setDraft(null); setBar({ mode: 'details', key: menuItem.key, focusName: Date.now() }) },
      setActive: (next) => {
        setNotice(null)
        void actions.setActive(menuItem.account, next).then((r) => { if (!r.ok) setNotice(r.message) }, () => setNotice(DID_NOT_WORK))
      },
      toggleThrowaway: () => {
        const on = !menuItem.throwaway
        onEdited(menuItem.key, { throwaway: on, throwawayUntil: null })
        if (on) openDetails(menuItem.key)
        void actions.setThrowaway(menuItem.account, on).then((why) => { if (why) { onEdited(menuItem.key, undefined); setNotice(why) } })
      },
    },
  ) : []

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
  // The harness chips: the assistants that are on and hold an account, in
  // display order, and the one the context filters by while it is set (so a
  // pressed chip can always be let go, even with nothing left under it).
  const holding = new Set(items.map((i) => i.providerId))
  const harnesses = providersOn.filter((p) => holding.has(p) || p === context.providerId)
  const providerScoped = context.providerId ? items.filter((i) => i.providerId === context.providerId) : items
  // The bar: its head, then its body, for the mode it is in.
  const runColour = shownRun
    ? ((shownRun.accountId ? pending.find((p) => p.accountId === shownRun.accountId)?.colourKey ?? byKey.get(litKey!)?.colourKey : undefined) ?? shownRun.choice?.colourKey) as IdentityColorKey | undefined
    : undefined
  const barHead: { title: string; accent?: string; actions?: React.ReactNode; onClose: () => void } | null = bar === null ? null
    : bar.mode === 'sign-in'
      ? (shownRun
        ? { title: shownRun.kind === 'again' ? SIGN_IN_AGAIN_TITLE : SIGN_IN_ADD_TITLE, ...(runColour ? { accent: resolveIdentityColor(runColour, theme) } : {}), onClose: closeSignIn }
        : null)
      : bar.mode === 'again'
      ? (againAccount
        ? {
          title: againNaming ? SIGN_IN_ADD_TITLE : SIGN_IN_AGAIN_TITLE,
          accent: resolveIdentityColor((againNaming ?? byKey.get(`${againAccount.providerId}:${againAccount.id}`)?.colourKey) as IdentityColorKey, theme),
          onClose: () => { closeBar(); focusAfter(againKey, true) },
        }
        : null)
      : bar.mode === 'details'
      ? (shownItem
        ? {
          title: shownItem.name,
          accent: resolveIdentityColor(shownItem.colourKey as IdentityColorKey, theme),
          // No rare action to offer: the "..." stays drawn, greyed, as it was.
          actions: (
            <>
              <DotsButton
                label={`More actions for ${shownItem.name}`}
                expanded={barMenu?.key === shownItem.key && detailsMenu.length > 0}
                onOpen={(b) => setBarMenu((m) => (m?.key === shownItem.key ? null : { key: shownItem.key, at: b }))}
                testId="accounts-bar-menu"
                disabled={detailsMenu.length === 0}
              />
              {barMenu?.key === shownItem.key && barMenu.at.isConnected && detailsMenu.length > 0 && (
                <ItemMenu
                  label={`More actions for ${shownItem.name}`}
                  // Its words; a press runs the details' latest action of that id.
                  items={detailsMenu.map((e) => (isMenuItem(e) ? { ...e, run: () => { const a = detailsActions.current.find((x) => x.id === e.id); if (a && isMenuItem(a)) a.run?.() } } : e))}
                  at={barMenu.at}
                  onClose={() => setBarMenu(null)}
                  testId="accounts-bar-menu-menu"
                />
              )}
            </>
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
      : bar.mode === 'again'
        ? (againAccount ? <SignInAgainPanel key={againAccount.id} account={againAccount} accounts={items} draft={bar.draft} comeback={bar.comeback} onShow={showRun} onNaming={setAgainNaming} onStart={(input, chosen) => {
          const started = useSignInRunStore.getState().start(input)
          if (!started.ok) return
          memory.panelRuns.set(started.runId, { mode: 'again', accountId: againAccount.id, draft: chosen })
          showRun(started.runId)
        }} /> : null)
      : bar.mode === 'sign-in'
        ? (shownRun ? <SignInPanel key={shownRun.id} run={shownRun} accounts={items} onCancel={() => stopRun(shownRun)} onOtherWay={() => stopRun(shownRun)} onClose={closeSignIn} onDiscard={() => discardRun(shownRun)} onShow={showRun} onDone={finishShown} /> : null)
      : bar.mode === 'add'
        ? <AddAccount providers={canAdd} initialProvider={bar.providerId ?? context.providerId} items={items} now={now} theme={theme} snapshot={snapshot ?? null} taken={pending} draft={bar.draft} comeback={bar.comeback} onShow={showRun} onAdd={async (p, choice) => {
          // The new card must be on the list: a chip for another assistant is let go where
          // there is a card for the account (addWith's third argument: a Claude Code profile
          // as it is made, a provider's own sign-in as it starts), so a refused add keeps it.
          let started: string | null = null
          const why = await actions.addWith(p, choice, () => {
            const now = contextNow.current
            if (now.providerId && now.providerId !== p) setContext({ ...now, providerId: undefined })
          }, (runId) => { started = runId })
          if (why) return why
          if (!started) { closeBar(); return null }
          const { name, nameIsDefault, colourKey, throwaway, until, method } = choice
          memory.panelRuns.set(started, { mode: 'add', draft: { providerId: p, ...(nameIsDefault ? {} : { name }), colourKey, throwaway, ...(until ? { until } : {}), ...(method ? { method } : {}) } })
          showRun(started)
          return null
        }} onAccent={setAddAccent} />
        : <ViewEditor view={bar.view} saved={bar.saved} providers={providersOn} count={(rules) => countMatching(providerScoped.map((i) => i.subject), { rules: [...rules] }, today)} onDraft={onDraft} onName={setViewName} onSave={saveView} onDelete={deleteView} onClose={closeBar} />

  // An account of an assistant this version does not have is one too: the page never says there are none beside it.
  const empty = settled && items.length === 0 && pending.length === 0 && !data.profiles.loadError && !snapshot?.unavailable?.length
  // The cards of accounts being added: with the assistant's chip, first in
  // Available (the group drawn for them when it has nothing else), or, before
  // the cards have places, first of all.
  const pendingShown = pending.filter((p) => !context.providerId || p.providerId === context.providerId)
  const pendingFirst = pendingShown.length > 0 && bands.length === 0 && arrangement.unplaced.length > 0
  const shownBands: UsageBand[] = [...bands]
  if (pendingShown.length > 0 && !pendingFirst && !shownBands.some((b) => b.id === 'free')) {
    const at = shownBands.findIndex((b) => b.id === 'not')
    shownBands.splice(at < 0 ? shownBands.length : at, 0, { id: 'free', title: BAND_TITLE.free, note: bandNote('free'), entries: [] })
  }
  const pendingCards = pendingShown.map((card) => (
    <PendingAccountCard
      key={`pending:${card.accountId}`}
      card={card}
      theme={theme}
      selected={shownRun?.accountId === card.accountId}
      stepBack={(bar?.mode === 'details') || (!!litKey && shownRun?.accountId !== card.accountId)}
      onOpen={openPending}
    />
  ))
  const pendingRows = data.profiles.on && list === null && !data.profiles.loadError ? 2 : 0
  const leftovers = data.registry.on ? leftoversLine(snapshot) : null
  const conflicts = snapshot?.registry.mode === 'ready' ? snapshot.conflicts : []
  const addButton = canAdd.length > 0 ? <LineButton onClick={() => { setDraft(null); setBar({ mode: 'add' }) }} testId="accounts-add">Add account</LineButton> : null
  // The page's pointers, quiet links in its header, never a sentence: what
  // Settings, Accounts still manages, only while there is some ("2 archived
  // in Settings"; first, so Tokenomics keeps its place when it comes and
  // goes), and Tokenomics, where token use and cost are.
  const headerLink = 'text-[11px] leading-5 rounded hover:underline focus-ring-strong'
  const headerActions = empty ? undefined : (
    <span className={`${STRIP_CONTROL_HEIGHT} flex items-center gap-3`} data-testid="page-strip-controls">
      {leftovers && (
        <button type="button" onClick={actions.openAccountsSettings} className={headerLink} style={{ color: 'var(--text-secondary)' }} title="Manage in Settings, Accounts" data-testid="accounts-leftovers">
          {`${leftovers.replace(/\.$/, '')} in Settings`}
        </button>
      )}
      <button type="button" onClick={actions.openTokenomics} className={headerLink} style={{ color: 'var(--text-secondary)' }} title="Token use and estimated cost" data-testid="accounts-tokenomics">Tokenomics</button>
      {addButton}
    </span>
  )
  const cardOf = (e: UsageGridEntry) => {
    const item = byKey.get(e.key)
    if (!item) return null
    return (
      <AccountCard
        key={item.key}
        item={item}
        now={now}
        today={today}
        theme={theme}
        reading={!!data.reading}
        selected={(bar?.mode === 'details' && bar.key === item.key) || litKey === item.key}
        stepBack={(bar?.mode === 'details' && bar.key !== item.key) || (!!litKey && litKey !== item.key)}
        nameOf={nameOf}
        onOpen={openDetails}
        onMenu={(key, at) => { const from = lineEl(key); if (from) setMenu({ key, at: { ...at, from } }) }}
        onSignIn={actions.signInAgain}
        onRefresh={(key) => { void actions.refreshUsage(key) }}
        refreshing={data.refreshing?.has(refreshKeyOf(item.account)) ?? false}
      />
    )
  }
  const count = items.length + pending.length
  const pageContext = count > 0 ? `${count} account${count === 1 ? '' : 's'}` : undefined

  return (
    <PageFrame title="Accounts" context={pageContext} icon={peopleIcon} iconAccent="mauve" onClose={onClose} actions={headerActions} scrollable={false}>
      <div ref={pageRef} className={`${ACCOUNTS_PAGE_CONTAINER} flex-1 flex min-h-0`} data-testid="accounts-page">
        <div ref={listRef} className="flex-1 min-w-0 overflow-y-auto" data-testid="accounts-scroll">
          <div className="px-6 pt-3 pb-8 min-w-0 flex flex-col gap-3" data-testid="accounts-body">
            {!data.profiles.on && (
              <p className="text-[12px] leading-5" style={{ color: MUTED }} title={CLAUDE_OFF_USAGE_LINE} data-testid="accounts-claude-off">{CLAUDE_CODE_OFF}</p>
            )}
            {data.profiles.loadError && (
              <div className="flex items-center gap-3" role="alert" data-testid="accounts-load-error">
                <p className="text-[12px] leading-5 truncate" style={{ color: 'var(--status-danger)' }} title={data.profiles.loadError} data-reason="">{NOT_LOADED}</p>
                <LineButton onClick={actions.reload}>Try again</LineButton>
              </div>
            )}
            {snapshot && conflicts.map((c) => (
              <ConflictBanner key={`${c.identityId}-${c.field}-${c.legacyId}`} conflict={c} snapshot={snapshot} theme={theme} onResolve={actions.resolveConflict} />
            ))}
            {/* Accounts of an assistant this version does not have: named, never used (2.1.3-beta.43). */}
            {(snapshot?.unavailable ?? []).map((u, i) => (
              <p key={i} className="text-[12px] leading-5" style={{ color: MUTED }} data-testid="accounts-unknown-assistant">
                <span style={{ color: 'var(--text-primary)' }}>{u.name}</span>. {unavailableAssistantMessage(u.assistant, 'account')}
              </p>
            ))}
            {empty && (
              <div className="flex flex-col items-center text-center gap-2 py-20" data-testid="accounts-empty">
                <span style={{ color: MUTED }}>{peopleIcon}</span>
                <p className="text-[13px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }}>{NO_ACCOUNTS}</p>
                {addButton && <div className="pt-2">{addButton}</div>}
              </div>
            )}
            {(items.length > 0 || pendingRows > 0 || pending.length > 0) && (
              <>
                <Contexts
                  context={context}
                  views={views}
                  harnesses={harnesses}
                  editingId={bar?.mode === 'view' ? (bar.saved ? bar.view.id : 'new') : null}
                  onChange={(c) => {
                    // The bar goes with its subject: the view editor, and the details of
                    // an account the other assistant's chip leaves off the list.
                    if (bar?.mode === 'view' || (bar?.mode === 'details' && c.providerId && shownItem && shownItem.providerId !== c.providerId)
                      || (againAccount && c.providerId && againAccount.providerId !== c.providerId)) closeBar()
                    setContext(c)
                  }}
                  onNewView={() => setBar({ mode: 'view', view: { id: newViewId(), name: '', rules: [] }, saved: false })}
                  onEditView={(id) => { const v = views.find((x) => x.id === id); if (v) setBar({ mode: 'view', view: v, saved: true }) }}
                />
                {notice && (
                  <p className="text-[12px] leading-5" style={{ color: 'var(--status-danger)' }} role="alert" title={typeof notice === 'string' ? undefined : notice.title} data-testid="accounts-notice">{typeof notice === 'string' ? notice : notice.text}</p>
                )}
                {pausedUntil !== null && <div title={RATE_LIMITED_PAGE_TITLE}><RateLimitedLine lead={RATE_LIMITED_PAGE_LEAD} until={pausedUntil} now={now} testId="accounts-rate-limited-page" /></div>}
                <div className="min-w-0" data-testid="accounts-list">
                  {shownBands.map((band) => (
                    <section key={band.id} aria-label={band.title} data-testid={`accounts-band-${band.id}`}>
                      <ListHeading gutter={GROUP_HEADING_GUTTER} title={band.title} count={band.entries.length + (band.id === 'free' ? pendingShown.length : 0)} testId={`accounts-band-heading-${band.id}`} titleTestId="accounts-band-title" countTestId="accounts-band-count" />
                      <div className={CARD_GRID} data-testid="accounts-band-rows">
                        {band.id === 'free' && pendingCards}
                        {band.entries.map((e) => cardOf(e))}
                      </div>
                    </section>
                  ))}
                  {(arrangement.unplaced.length > 0 || pendingRows > 0) && (
                    <div className={`${CARD_GRID} mt-2`} data-testid="accounts-unplaced">
                      {pendingFirst && pendingCards}
                      {arrangement.unplaced.map((e) => cardOf(e))}
                      {Array.from({ length: pendingRows }, (_, i) => <PendingCard key={`p-${i}`} />)}
                    </div>
                  )}
                  {settled && visible.length === 0 && items.length > 0 && (
                    <p className={`py-4 ${GROUP_HEADING_GUTTER} text-[12px] leading-5`} style={{ color: MUTED }} data-testid="accounts-context-empty">No account matches</p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        {barNode && bar && barHead && (
          <div
            className="flex shrink-0 min-h-0"
            data-testid="accounts-bar-host"
            data-mode={bar.mode}
          >
            <RightBar mode={bar.mode === 'sign-in' || bar.mode === 'again' ? 'add' : bar.mode} label={bar.mode === 'sign-in' || bar.mode === 'again' ? barHead.title : undefined} title={barHead.title} accent={barHead.accent} actions={barHead.actions} onClose={barHead.onClose} testId="accounts-bar">
              {barNode}
            </RightBar>
          </div>
        )}
      </div>
      {menu && menuItem && <ItemMenu at={menu.at} items={menuItems} label={`Actions for ${menuItem.name}`} onClose={closeMenu} testId="accounts-line-menu" />}
    </PageFrame>
  )
}

/** An account line's right-click menu (28): Open details, Rename…, Make
 *  inactive or Make active, Mark as throwaway (or Unmark throwaway), each
 *  only where the details bar has it (accountAbilities). The rarer actions
 *  are in the details' "..." (AccountDetails accountDetailsMenu). */
export function accountLineMenu(
  s: { editable: boolean; active: boolean; canToggleActive: boolean; throwaway: boolean },
  act: { openDetails: () => void; rename: () => void; setActive: (next: boolean) => void; toggleThrowaway: () => void },
): MenuEntry[] {
  const item = (id: string, label: string, run: () => void): MenuItem => ({ id, label, run, testId: `accounts-line-menu-${id}` })
  return [
    item('details', 'Open details', act.openDetails),
    ...(s.editable ? [item('rename', asks(MENU_WORDS.rename), act.rename)] : []),
    ...(s.canToggleActive ? [s.active ? item('make-inactive', 'Make inactive', () => act.setActive(false)) : item('make-active', 'Make active', () => act.setActive(true))] : []),
    item('throwaway', s.throwaway ? 'Unmark throwaway' : 'Mark as throwaway', act.toggleThrowaway),
  ]
}
