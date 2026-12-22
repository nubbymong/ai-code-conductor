/**
 * 2.1.3-beta.40 (lane STAT40, the approved "Title bar statuses" v1): a session
 * that lost its machine or its helper, said on the title bar with the machine's
 * name and the session's.
 *
 * Main says each tab's own terminal's retry on one channel (pty:linkRetry,
 * shared/link-retry.ts): `retrying` as it starts to attach again, `back` when
 * it has, `gaveup` when nothing attaches again on its own. This keeps what is
 * said of each tab as ONE incident (useLinkRetryStore): `retrying` shows
 * Reconnecting only once 10 s pass with no `back` (one timeout for the incident,
 * so a link that returns in a moment is never news), `gaveup` shows
 * Unreachable at once. `back`, or the tab leaving the session store, ends it. A machine that
 * ANSWERED and holds no session any more is no lost link: its tab says `back`, never `gaveup`.
 * A word of an earlier terminal of the tab never overrides a later one's.
 *
 * The part that is drawn is worked out by machinePartsOf, pure: one part for
 * each machine with a tab open there, naming the machine and the session
 * ("2 sessions" for more); a machine with no tab open there is never one
 * (the session rule). Two machines or more fold into ONE part ("2 machines"), so
 * the group never grows past Services and Sentinel. Only a tab that is itself lost
 * can make a machine Unreachable (its own `gaveup`, or an ended tab on a machine whose
 * card says a link was lost there: its `linkLost`, worked out from the loss itself): a card
 * that needs a check, or has failed, never does, a tab that is only waiting for a link
 * does not, and a tab whose link is up is never named.
 * No timer or listener runs at rest: the one timeout of an incident is armed by
 * its `retrying` and gone with it; a Reconnect pressed holds one guard timeout
 * until the tab says a word.
 *
 * 2.1.3-beta.42 (lane REACH41, PR 3): a tab its machine keeps that waits for it is read from main's view (stores/reachStore.ts) with the
 * same 10 s: it is on the part only once it has waited LINK_WAIT_MS (`waited`, one timeout for each tab that waits, gone with its
 * wait), so a try that comes and goes is never news and a Checking never makes the part slide out; Unreachable and Needs Check are
 * news at once and keep the tab on the part through the Checking of the try that follows.
 *
 * 2.1.3-beta.42 (lane REACH41, PR 7): a machine that only left-running cards wait on is on the part the same way, one entry for each
 * machine however many tabs and cards wait there: Unreachable and Needs Check at once, never a try alone, and the Checking of the try
 * that follows an Unreachable keeps the entry (`outMachines`, one flag for each machine the view lists as out). A card is a
 * session that is not open as a tab, so the entry says it by the card's name and its Reconnect presses the card through main's one door.
 */
import { create } from 'zustand'
import type { LinkRetryWord } from '../../shared/link-retry'
import type { RemoteMachineView } from '../../shared/remote-machines'
import { thisComputerKind, type MachineKind } from '../../shared/machine-kinds'
import { machineShownName } from '../../shared/container-rows'
import { HELPER_HEALTH_THIS_COMPUTER } from '../../shared/service-health'
import { tabMachineKey, type HelperCardModel } from '../components/services/servicesModel'
import { useSessionStore } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { reconnectHeldTab, useHeldLinkStore } from '../utils/heldLink'
import { pressFarTab } from '../utils/keptLink'
import { machineIn, tabMachineIn, tabStanding, useReachStore } from '../stores/reachStore'
import type { ReachView } from '../../shared/reach-view'
import { cardEnded } from '../utils/cardState'
import { appRouteActionDeps, routeActionRun, type RouteActionDeps } from './routeStateToast'

/** How long a link may be on its way back before the title bar says so. */
export const LINK_WAIT_MS = 10_000

/** How long a pressed Reconnect holds the part at Reconnecting without a word from the tab. */
export const PRESS_WAIT_MS = 60_000

/** One tab's retry: what it last said, which terminal said it, when the incident
 *  began, and whether the title bar shows it yet. */
export interface LinkIncident {
  word: 'retrying' | 'gaveup'
  terminal: number
  since: number
  shown: boolean
}

interface LinkRetryStore {
  incidents: Record<string, LinkIncident>
  /** The tabs whose Reconnect was pressed and has not been answered by a word of the tab's (or
   *  the Check's failure): the part says Reconnecting for them, with no button. */
  pressed: Record<string, true>
  /** The tabs main lists as waiting for their machine that are news to the part: they have waited LINK_WAIT_MS, or their machine is out or needs a Check. */
  waited: Record<string, true>
  /** The machines (by device id) the view lists as Unreachable or Needs Check, kept for as long as the view lists the machine at all: a card's entry stays on the part through the Checking of the next try. */
  outMachines: Record<string, true>
}

export const useLinkRetryStore = create<LinkRetryStore>(() => ({ incidents: {}, pressed: {}, waited: {}, outMachines: {} }))

/** The one timeout of each incident that has not been shown yet. */
const waits = new Map<string, ReturnType<typeof setTimeout>>()
/** The one guard timeout of each pressed Reconnect. */
const presses = new Map<string, ReturnType<typeof setTimeout>>()
/** The one timeout of each tab main lists as waiting that has not been on the part yet. */
const reachWaits = new Map<string, ReturnType<typeof setTimeout>>()

function setWaited(ids: readonly string[], on: boolean): void {
  const cur = useLinkRetryStore.getState().waited
  if (ids.every((id) => (cur[id] === true) === on)) return
  const next = { ...cur }
  for (const id of ids) { if (on) next[id] = true; else delete next[id] }
  useLinkRetryStore.setState({ waited: next })
}

/** Which machines the view lists as out: one flag for each, set at Unreachable or Needs Check and let go when the view no longer lists the machine. */
function followOut(view: ReachView): void {
  const cur = useLinkRetryStore.getState().outMachines
  const next: Record<string, true> = {}
  for (const m of view.machines) {
    if (m.state === 'unreachable' || m.state === 'needs-check' || cur[m.did] === true) next[m.did] = true
  }
  const same = Object.keys(next).length === Object.keys(cur).length && Object.keys(next).every((k) => cur[k] === true)
  if (!same) useLinkRetryStore.setState({ outMachines: next })
}

/** What a view of main's makes of the tabs that wait: each starts its 10 s, a tab whose machine is out or needs a Check is on the part now, a tab that left the list loses both. */
function followReach(view: ReachView): void {
  followOut(view)
  const waiting = new Set(view.waiting)
  const sessions = useSessionStore.getState().sessions
  const machines = useHostAccountsStore.getState().machines
  const held = useHeldLinkStore.getState().tabs
  const now: string[] = []
  for (const id of waiting) {
    // The tab's machine as the part finds it (tabMachineKey: by its device id, else by its target); its remoteDid while the machines
    // are not read yet.
    const s = sessions.find((x) => x.id === id)
    const m = tabMachineIn(view, id, s ? tabMachineKey(s, machines, held) ?? s.remoteDid : undefined)
    if (m && (m.state === 'unreachable' || m.state === 'needs-check')) now.push(id)
    else if (!reachWaits.has(id) && useLinkRetryStore.getState().waited[id] !== true) {
      reachWaits.set(id, setTimeout(() => {
        reachWaits.delete(id)
        if (useReachStore.getState().view.waiting.includes(id)) setWaited([id], true)
      }, LINK_WAIT_MS))
    }
  }
  for (const id of now) { const t = reachWaits.get(id); if (t !== undefined) { clearTimeout(t); reachWaits.delete(id) } }
  setWaited(now, true)
  for (const [id, t] of reachWaits) if (!waiting.has(id)) { clearTimeout(t); reachWaits.delete(id) }
  const gone = Object.keys(useLinkRetryStore.getState().waited).filter((id) => !waiting.has(id))
  if (gone.length > 0) setWaited(gone, false)
}

function releasePressed(id: string): void {
  const t = presses.get(id)
  if (t !== undefined) { clearTimeout(t); presses.delete(id) }
  if (useLinkRetryStore.getState().pressed[id] === undefined) return
  useLinkRetryStore.setState((s) => {
    const pressed = { ...s.pressed }
    delete pressed[id]
    return { pressed }
  })
}

function markPressed(id: string): void {
  const t = presses.get(id)
  if (t !== undefined) clearTimeout(t)
  presses.set(id, setTimeout(() => { presses.delete(id); releasePressed(id) }, PRESS_WAIT_MS))
  useLinkRetryStore.setState((s) => ({ pressed: { ...s.pressed, [id]: true } }))
}

function stopWait(id: string): void {
  const t = waits.get(id)
  if (t === undefined) return
  clearTimeout(t)
  waits.delete(id)
}

function setIncident(id: string, incident: LinkIncident | null): void {
  useLinkRetryStore.setState((s) => {
    const incidents = { ...s.incidents }
    if (incident) incidents[id] = incident
    else delete incidents[id]
    return { incidents }
  })
}

/** One word of main's on a tab's retry. */
export function linkRetryWord(w: LinkRetryWord, now: number = Date.now()): void {
  const id = w.sessionId
  const was = useLinkRetryStore.getState().incidents[id]
  // An earlier terminal of the tab: its word is not the tab's now.
  if (was && w.terminal < was.terminal) return
  // The tab has spoken: a Reconnect pressed on it is answered, whichever the word.
  releasePressed(id)
  if (w.word === 'back') {
    stopWait(id)
    if (was) setIncident(id, null)
    return
  }
  if (w.word === 'gaveup') {
    stopWait(id)
    setIncident(id, { word: 'gaveup', terminal: w.terminal, since: was?.since ?? now, shown: true })
    return
  }
  // retrying. On the title bar already (it gave up, and a Reconnect attaches it
  // again): it says Reconnecting at once. The same incident keeps its one timeout.
  if (was?.shown) {
    stopWait(id)
    setIncident(id, { word: 'retrying', terminal: w.terminal, since: was.since, shown: true })
    return
  }
  if (was && waits.has(id)) {
    setIncident(id, { ...was, terminal: w.terminal })
    return
  }
  setIncident(id, { word: 'retrying', terminal: w.terminal, since: now, shown: false })
  waits.set(id, setTimeout(() => {
    waits.delete(id)
    const cur = useLinkRetryStore.getState().incidents[id]
    if (cur && cur.word === 'retrying' && !cur.shown) setIncident(id, { ...cur, shown: true })
  }, LINK_WAIT_MS))
}

/** Lets go of every tab that is no longer open. Nothing to do while no incident stands. */
function dropClosedTabs(open: ReadonlyArray<{ id: string }>): void {
  const state = useLinkRetryStore.getState()
  const ids = [...new Set([...Object.keys(state.incidents), ...Object.keys(state.pressed)])]
  if (ids.length === 0) return
  const live = new Set(open.map((s) => s.id))
  const gone = ids.filter((id) => !live.has(id))
  if (gone.length === 0) return
  for (const id of gone) { stopWait(id); releasePressed(id) }
  useLinkRetryStore.setState((s) => {
    const incidents = { ...s.incidents }
    for (const id of gone) delete incidents[id]
    return { incidents }
  })
}

function clearAll(): void {
  for (const t of waits.values()) clearTimeout(t)
  waits.clear()
  for (const t of presses.values()) clearTimeout(t)
  presses.clear()
  for (const t of reachWaits.values()) clearTimeout(t)
  reachWaits.clear()
  useLinkRetryStore.setState({ incidents: {}, pressed: {}, waited: {}, outMachines: {} })
}

/** Main's words on tabs' retries, heard for as long as this runs (the title bar
 *  sets it up once), and a tab that leaves the session store ends its incident.
 *  Answers what lets go of both. */
export function listenForLinkRetry(api: { onLinkRetry?: (cb: (w: LinkRetryWord) => void) => () => void } | undefined = window.electronAPI?.pty): () => void {
  // Main's view of the tabs that wait (a tab its machine keeps): followed whether or not the tab's own words are heard.
  followReach(useReachStore.getState().view)
  const stopReach = useReachStore.subscribe((s, prev) => { if (s.view !== prev.view) followReach(s.view) })
  if (typeof api?.onLinkRetry !== 'function') return () => { stopReach(); clearAll() }
  const off = api.onLinkRetry((w) => linkRetryWord(w))
  const stop = useSessionStore.subscribe((s, prev) => { if (s.sessions !== prev.sessions) dropClosedTabs(s.sessions) })
  return () => { off(); stop(); stopReach(); clearAll() }
}

/** Tests: forget every incident and its timeout. */
export function _resetLinkRetryForTest(): void {
  clearAll()
}


// ── The machine part ───────────────────────────────────────────────────────

/** How a machine stands, worst first. */
export type MachineState = 'needs-check' | 'unreachable' | 'checking' | 'reconnecting' | 'not-reporting'

/** The words the part says, as the approved mockup writes them. */
export const MACHINE_STATE_WORDS: Readonly<Record<MachineState, string>> = {
  'needs-check': 'Needs Check',
  unreachable: 'Unreachable',
  checking: 'Checking',
  reconnecting: 'Reconnecting',
  'not-reporting': 'Not reporting',
}

/** What a tab on this computer says for the same state (the word its own status line and toast use:
 *  Disconnected), where the mockup drew only another machine. */
export const LOCAL_UNREACHABLE_WORD = 'Disconnected'

const RANK: Readonly<Record<MachineState, number>> = { 'needs-check': 4, unreachable: 3, checking: 2, reconnecting: 2, 'not-reporting': 1 }

/** The key of the one part that stands for two machines or more. */
export const FOLDED_KEY = '*'

/** What the part reads of a tab. */
export interface PartSession {
  id: string
  label: string
  customName?: string
  remoteDid?: string
  sshConfig?: { host: string; port: number; username: string }
  /** The tab's terminal has ended (the session store's own flag). */
  ptyExited?: boolean
  /** The tab never started a terminal at all (restored, and not begun). */
  neverStarted?: boolean
}

/** One tab a part names: its id, its name, the machine it is on, and whether a Reconnect would act on it
 *  (it is lost: it gave up, or it has ended; a tab whose link is up never is). */
export interface PartTab {
  id: string
  name: string
  /** The machine's device id, or HELPER_HEALTH_THIS_COMPUTER. */
  machine: string
  reconnect: boolean
}

/** One left-running card a part names (a session the app left running on the machine, not open as a tab): its id, its name and the
 *  machine it is on. A Reconnect on the part presses it through main's one door. */
export interface PartCard {
  id: string
  name: string
  /** The machine's device id. */
  machine: string
}

/** One machine with a session open on it that is news, by the session rule: the
 *  machine, how it stands, and the sessions, in tab order; or, with `machines`
 *  above one, the single part that stands for all of them. */
export interface MachinePart {
  /** The machine's device id, HELPER_HEALTH_THIS_COMPUTER, or FOLDED_KEY. */
  key: string
  /** The machine's name, or "2 machines". */
  name: string
  /** The hover and the accessible name. */
  title: string
  /** Null for the part that stands for several machines. */
  kind: MachineKind | null
  state: MachineState
  word: string
  /** The tabs at this state. */
  tabs: PartTab[]
  /** 2.1.3-beta.42: the left-running cards at this state (none for a machine only tabs wait on). */
  cards: PartCard[]
  /** How many machines it stands for. */
  machines: number
}

export interface MachinePartInput {
  /** 2.1.3-beta.42: what main says of the machines tabs wait for and the tabs that wait (stores/reachStore.ts). */
  reach?: ReachView
  incidents: Readonly<Record<string, LinkIncident>>
  /** The tabs whose Reconnect was pressed and not answered yet (useLinkRetryStore.pressed). */
  pressed?: Readonly<Record<string, unknown>>
  /** The tabs main lists as waiting that are news to the part (useLinkRetryStore.waited): without a tab here its Reconnecting and Checking say nothing. */
  waited?: Readonly<Record<string, unknown>>
  /** 2.1.3-beta.42: the machines the view lists as out (useLinkRetryStore.outMachines): a card's Checking is news only for one of them. */
  outMachines?: Readonly<Record<string, unknown>>
  /** 2.1.3-beta.42: the left-running cards of the sessions a machine's helper keeps that are not open as a tab (utils/cardState.ts leftRunningOf), in the order the sidebar lists them. */
  leftRunning?: readonly LeftRunningCard[]
  /** The open tabs, in tab order. */
  sessions: readonly PartSession[]
  machines: readonly RemoteMachineView[]
  /** The tabs on this computer that its session helper holds (utils/heldLink.ts useHeldLinkStore.tabs). */
  heldLinks: Readonly<Record<string, unknown>>
  /** The helper cards the Services overlay draws (services/latestHelperCards.ts), or none yet. */
  cards: readonly HelperCardModel[] | null
  platform?: string
}

/** What the part reads of a left-running card. */
export interface LeftRunningCard {
  id: string
  /** The machine's device id. */
  did: string
  name: string
}

/** What main says of a card's machine for the part: Unreachable and Needs Check are news at once; a Checking or Reconnecting only after the machine was out (a try is never news by itself). A card has no link, so its Reconnecting reads Checking. */
function cardSays(reach: ReachView | undefined, c: LeftRunningCard, outMachines: MachinePartInput['outMachines']): MachineState | null {
  if (!reach || cardEnded(reach, c.id)) return null
  const m = machineIn(reach, c.did)
  if (!m) return null
  if (m.state === 'needs-check') return 'needs-check'
  if (m.state === 'unreachable') return 'unreachable'
  return outMachines?.[c.did] !== undefined ? 'checking' : null
}

function sessionName(s: PartSession): string {
  return s.customName?.trim() || s.label
}

/** What a helper card says of one of its machine's tabs, or null. A helper that stopped reporting is
 *  every tab's there. A machine is Unreachable for a tab only when its card says a link was lost there
 *  (linkLost, worked out from the loss itself: a tab gave up its link there, no holder is linked now, no
 *  Check has answered since; a Check that failed after the loss keeps it) and that tab has ended: a tab
 *  whose link is up is never named by a card read that may be older than its link, a tab that is only
 *  waiting for a link is not a loss, a card that is unreachable only because its last Check failed (which
 *  no later link clears) is not a lost link, and a card that needs a check, has failed or is not installed
 *  is not one either (the card says it in the Services overlay). */
function helperCardSays(card: HelperCardModel | undefined, s: PartSession): MachineState | null {
  if (!card || card.state.tone !== 'needs') return null
  if (card.state.word === 'not reporting') return 'not-reporting'
  if (card.linkLost && s.ptyExited === true && s.neverStarted !== true) return 'unreachable'
  return null
}

/** What main says for a tab that waits for its machine: the machine's state as the part names it; a machine that answers (its tabs are attaching) is Reconnecting.
 *  Unreachable and Needs Check are news at once; Reconnecting and Checking only for a tab that has waited (LINK_WAIT_MS): a try never slides the part out. */
function waitingSays(reach: ReachView | undefined, tabId: string, key: string, waited: MachinePartInput['waited']): MachineState | null {
  if (!reach || !reach.waiting.includes(tabId)) return null
  const m = tabMachineIn(reach, tabId, key)
  if (m?.state === 'needs-check') return 'needs-check'
  if (m?.state === 'unreachable') return 'unreachable'
  if (waited?.[tabId] === undefined) return null
  return m?.state === 'checking' ? 'checking' : 'reconnecting'
}

function worse(a: MachineState | null, b: MachineState | null): MachineState | null {
  if (a && b) return RANK[a] >= RANK[b] ? a : b
  return a ?? b
}

function wordOf(state: MachineState, key: string): string {
  return state === 'unreachable' && key === HELPER_HEALTH_THIS_COMPUTER ? LOCAL_UNREACHABLE_WORD : MACHINE_STATE_WORDS[state]
}

/** The part to draw (2.1.3-beta.40; the session rule): each machine with a tab open there that is
 *  news, ordered by its first tab; two machines or more are one part. Three things are news, worst
 *  first: a tab that gave up its link, or that has ended on a machine whose card says a link was lost
 *  there (Unreachable); a link that has been on its way back for 10 s, or a Reconnect pressed (Reconnecting);
 *  a helper that stopped reporting (Not reporting). A card that needs you with no tab open on its
 *  machine is not: it says so in the Services overlay only. A machine a tab runs on is its device id (a
 *  tab on another machine, by sessionMachine) or This computer (a tab whose session helper holds it). */
export function machinePartsOf(input: MachinePartInput): MachinePart[] {
  const cardOf = new Map<string, HelperCardModel>()
  for (const c of input.cards ?? []) cardOf.set(c.key, c)
  const byKey = new Map<string, Array<{ id: string; name: string; state: MachineState }>>()
  for (const s of input.sessions) {
    const key = tabMachineKey(s, input.machines, input.heldLinks)
    if (key === null) continue
    const incident = input.incidents[s.id]
    const own: MachineState | null = incident?.shown ? (incident.word === 'gaveup' ? 'unreachable' : 'reconnecting') : null
    // 2.1.3-beta.42: a tab its machine keeps that waits for it says what main says of the machine (it is never 'gaveup' for it).
    let state = worse(worse(own, waitingSays(input.reach, s.id, key, input.waited)), helperCardSays(cardOf.get(key), s))
    // A Reconnect pressed on a tab that is lost: it is on its way back, and says so with no button.
    if (state === 'unreachable' && input.pressed?.[s.id] !== undefined) state = 'reconnecting'
    if (!state) continue
    const list = byKey.get(key) ?? []
    list.push({ id: s.id, name: sessionName(s), state })
    byKey.set(key, list)
  }
  // 2.1.3-beta.42: the left-running cards of a machine, by that machine's key; one entry for the machine however many wait there.
  const cardsByKey = new Map<string, Array<{ id: string; name: string; state: MachineState }>>()
  for (const c of input.leftRunning ?? []) {
    if (!input.machines.some((m) => m.did === c.did)) continue
    const state = cardSays(input.reach, c, input.outMachines)
    if (!state) continue
    const list = cardsByKey.get(c.did) ?? []
    list.push({ id: c.id, name: c.name, state })
    cardsByKey.set(c.did, list)
  }
  const parts: MachinePart[] = []
  for (const key of new Set([...byKey.keys(), ...cardsByKey.keys()])) {
    const tabs = byKey.get(key) ?? []
    const cards = cardsByKey.get(key) ?? []
    const all = [...tabs, ...cards]
    const state = all.reduce<MachineState>((worst, t) => (RANK[t.state] > RANK[worst] ? t.state : worst), all[0].state)
    const machine = input.machines.find((m) => m.did === key)
    const name = machine ? machineShownName(machine) : 'This computer'
    const word = wordOf(state, key)
    parts.push({
      key,
      name,
      title: `${name}: ${word.toLowerCase()}`,
      kind: machine ? machine.kind : thisComputerKind(undefined, input.platform),
      state,
      word,
      tabs: tabs.filter((t) => t.state === state).map((t) => ({ id: t.id, name: t.name, machine: key, reconnect: state === 'unreachable' || state === 'needs-check' })),
      cards: cards.filter((c) => c.state === state).map((c) => ({ id: c.id, name: c.name, machine: key })),
      machines: 1,
    })
  }
  return foldParts(parts)
}

/** Two machines or more in trouble at once (one dropped network loses every machine together) are
 *  one part: "2 machines", the worst state of them, the tabs at that state, and the whole story in
 *  the hover. The group then holds the same parts however many machines are lost. */
function foldParts(parts: MachinePart[]): MachinePart[] {
  if (parts.length < 2) return parts
  const state = parts.reduce<MachineState>((worst, p) => (RANK[p.state] > RANK[worst] ? p.state : worst), parts[0].state)
  const name = `${parts.length} machines`
  return [{
    key: FOLDED_KEY,
    name,
    title: `${name}: ${parts.map((p) => `${p.name} ${p.word.toLowerCase()}`).join(', ')}`,
    kind: null,
    state,
    word: MACHINE_STATE_WORDS[state],
    tabs: parts.filter((p) => p.state === state).flatMap((p) => p.tabs),
    cards: parts.filter((p) => p.state === state).flatMap((p) => p.cards),
    machines: parts.length,
  }]
}

/** The session's text on the part: its name, or "2 sessions" for more (the tabs and the left-running cards of the machine together). */
export function partSessionText(part: Pick<MachinePart, 'tabs'> & Partial<Pick<MachinePart, 'cards'>>): string {
  const n = part.tabs.length + (part.cards?.length ?? 0)
  return n === 1 ? (part.tabs[0]?.name ?? part.cards?.[0]?.name ?? '') : `${n} sessions`
}

/** What pressing the session button does, in a word: it opens the first tab, and says so when it
 *  stands for more. A part that holds cards alone has no tab to open: its session text is a label, and this is its hover. */
export function partSessionTitle(part: Pick<MachinePart, 'tabs'> & Partial<Pick<MachinePart, 'cards'>>): string {
  if (part.tabs.length === 0) return partSessionText(part)
  const first = part.tabs[0].name
  return part.tabs.length > 1 ? `Open ${first} (first of ${part.tabs.length})` : `Open ${first}`
}

/** Reconnect, pressed on a part: for each lost tab it names, a tab on this computer attaches again to
 *  the session its helper kept (reconnectHeldTab); a tab on another machine takes today's door, the
 *  machine's Check and then the tab's Restart. The part then says Reconnecting, with no button, until
 *  the tab says a word, its Check fails, or PRESS_WAIT_MS passes. A tab whose link is up is left alone.
 *
 * One Check for a machine in one press: the tabs of that press share one answer for each machine, so two
 * lost tabs there ask main once. Main answers a second Check on a machine at once with machine-busy, which
 * would release the second tab's pressed state, and run its Restart, before the first Check had ended. */
export function reconnectPart(part: Pick<MachinePart, 'tabs'> & Partial<Pick<MachinePart, 'cards'>>): void {
  // 2.1.3-beta.42: each left-running card of the part is pressed through main's one door, by its id: main tries its machine now and
  // answers; no tab opens (the card's own state says what comes of it).
  for (const c of part.cards ?? []) void pressFarTab(c.id)
  const checks = new Map<string, Promise<Awaited<ReturnType<RouteActionDeps['check']>>>>()
  for (const t of part.tabs) {
    if (!t.reconnect || useLinkRetryStore.getState().pressed[t.id] !== undefined) continue
    markPressed(t.id)
    if (t.machine === HELPER_HEALTH_THIS_COMPUTER) {
      void reconnectHeldTab(t.id).finally(() => {
        // Its answer was not "started" (no word follows): the held link says so by no longer waiting for one.
        if (useHeldLinkStore.getState().tabs[t.id]?.pressed !== true) releasePressed(t.id)
      })
      continue
    }
    // 2.1.3-beta.42: a tab its machine keeps (main lists it) is pressed through main's door only; the Check and the Restart are for
    // the tabs that are not kept.
    if (tabStanding(t.id) !== null) {
      void pressFarTab(t.id).then((answer) => { if (answer !== 'started') releasePressed(t.id) })
      continue
    }
    const base = appRouteActionDeps()
    const deps = {
      ...base,
      check: async (did: string) => {
        let asked = checks.get(did)
        if (!asked) {
          asked = (async () => { try { return await base.check(did) } catch { return undefined } })()
          checks.set(did, asked)
        }
        const answer = await asked
        // The Check did not reach it: back to Unreachable, with Reconnect to press again.
        if (!answer?.ok) releasePressed(t.id)
        return answer
      },
    }
    routeActionRun('check', t.id, deps)()
  }
}
