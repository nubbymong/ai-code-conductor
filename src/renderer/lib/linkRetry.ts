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
 * Unreachable at once. `back`, or the tab leaving the session store, ends it.
 * A word of an earlier terminal of the tab never overrides a later one's.
 *
 * The part that is drawn is worked out by machinePartsOf, pure: one part for
 * each machine with a tab open there, naming the machine and the session
 * ("2 sessions" for more); a machine with no tab open there is never one
 * (the session rule). No timer or listener runs at rest: the one timeout of an
 * incident is armed by its `retrying` and gone with it.
 */
import { create } from 'zustand'
import type { LinkRetryWord } from '../../shared/link-retry'
import type { RemoteMachineView } from '../../shared/remote-machines'
import { thisComputerKind, type MachineKind } from '../../shared/machine-kinds'
import { machineShownName } from '../../shared/container-rows'
import { HELPER_HEALTH_THIS_COMPUTER } from '../../shared/service-health'
import { useSessionStore } from '../stores/sessionStore'
import { reconnectHeldTab } from '../utils/heldLink'
import { sessionMachine } from '../utils/hostAccounts'
import { appRouteActionDeps, routeActionRun } from './routeStateToast'

/** How long a link may be on its way back before the title bar says so. */
export const LINK_WAIT_MS = 10_000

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
}

export const useLinkRetryStore = create<LinkRetryStore>(() => ({ incidents: {} }))

/** The one timeout of each incident that has not been shown yet. */
const waits = new Map<string, ReturnType<typeof setTimeout>>()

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
  const ids = Object.keys(useLinkRetryStore.getState().incidents)
  if (ids.length === 0) return
  const live = new Set(open.map((s) => s.id))
  const gone = ids.filter((id) => !live.has(id))
  if (gone.length === 0) return
  for (const id of gone) stopWait(id)
  useLinkRetryStore.setState((s) => {
    const incidents = { ...s.incidents }
    for (const id of gone) delete incidents[id]
    return { incidents }
  })
}

function clearAll(): void {
  for (const t of waits.values()) clearTimeout(t)
  waits.clear()
  useLinkRetryStore.setState({ incidents: {} })
}

/** Main's words on tabs' retries, heard for as long as this runs (the title bar
 *  sets it up once), and a tab that leaves the session store ends its incident.
 *  Answers what lets go of both. */
export function listenForLinkRetry(api: { onLinkRetry?: (cb: (w: LinkRetryWord) => void) => () => void } | undefined = window.electronAPI?.pty): () => void {
  if (typeof api?.onLinkRetry !== 'function') return () => {}
  const off = api.onLinkRetry((w) => linkRetryWord(w))
  const stop = useSessionStore.subscribe((s, prev) => { if (s.sessions !== prev.sessions) dropClosedTabs(s.sessions) })
  return () => { off(); stop(); clearAll() }
}

/** Tests: forget every incident and its timeout. */
export function _resetLinkRetryForTest(): void {
  clearAll()
}

// ── The machine part ───────────────────────────────────────────────────────

/** How a machine stands, worst first. */
export type MachineState = 'unreachable' | 'reconnecting' | 'not-reporting'

/** The words the part says, as the approved mockup writes them. */
export const MACHINE_STATE_WORDS: Readonly<Record<MachineState, string>> = {
  unreachable: 'Unreachable',
  reconnecting: 'Reconnecting',
  'not-reporting': 'Not reporting',
}

const RANK: Readonly<Record<MachineState, number>> = { unreachable: 3, reconnecting: 2, 'not-reporting': 1 }

/** What the part reads of a tab. */
export interface PartSession {
  id: string
  label: string
  customName?: string
  remoteDid?: string
  sshConfig?: { host: string; port: number; username: string }
}

/** One machine with a session lost on it: the machine, how it stands, and the
 *  sessions, in tab order. */
export interface MachinePart {
  /** The machine's device id, or HELPER_HEALTH_THIS_COMPUTER. */
  key: string
  name: string
  kind: MachineKind
  state: MachineState
  word: string
  tabs: Array<{ id: string; name: string }>
}

export interface MachinePartInput {
  incidents: Readonly<Record<string, LinkIncident>>
  /** The open tabs, in tab order. */
  sessions: readonly PartSession[]
  machines: readonly RemoteMachineView[]
  /** The tabs on this computer that its session helper holds (utils/heldLink.ts useHeldLinkStore.tabs). */
  heldLinks: Readonly<Record<string, unknown>>
  platform?: string
}

function sessionName(s: PartSession): string {
  return s.customName?.trim() || s.label
}

/** The parts to draw: each machine with a tab open there whose link was lost,
 *  ordered by its first tab. A machine a tab runs on is its device id (a tab on
 *  another machine, by sessionMachine) or This computer (a tab whose session
 *  helper holds it); a tab on no added machine has none. */
export function machinePartsOf(input: MachinePartInput): MachinePart[] {
  const byKey = new Map<string, { name: string; kind: MachineKind; tabs: Array<{ id: string; name: string; state: MachineState }> }>()
  for (const s of input.sessions) {
    const incident = input.incidents[s.id]
    if (!incident?.shown) continue
    const state: MachineState = incident.word === 'gaveup' ? 'unreachable' : 'reconnecting'
    const machine = sessionMachine(s, input.machines)
    let key: string
    let name: string
    let kind: MachineKind
    if (machine) {
      key = machine.did
      name = machineShownName(machine)
      kind = machine.kind
    } else if (input.heldLinks[s.id] !== undefined) {
      key = HELPER_HEALTH_THIS_COMPUTER
      name = 'This computer'
      kind = thisComputerKind(undefined, input.platform)
    } else {
      continue
    }
    const entry = byKey.get(key) ?? { name, kind, tabs: [] }
    entry.tabs.push({ id: s.id, name: sessionName(s), state })
    byKey.set(key, entry)
  }
  const parts: MachinePart[] = []
  for (const [key, e] of byKey) {
    const state = e.tabs.reduce<MachineState>((worst, t) => (RANK[t.state] > RANK[worst] ? t.state : worst), e.tabs[0].state)
    parts.push({
      key,
      name: e.name,
      kind: e.kind,
      state,
      word: MACHINE_STATE_WORDS[state],
      tabs: e.tabs.filter((t) => t.state === state).map(({ id, name }) => ({ id, name })),
    })
  }
  return parts
}

/** The session's text on the part: its name, or "2 sessions" for more. */
export function partSessionText(part: Pick<MachinePart, 'tabs'>): string {
  return part.tabs.length === 1 ? part.tabs[0].name : `${part.tabs.length} sessions`
}

/** Reconnect, pressed on a part: a tab on this computer attaches again to the
 *  session its helper kept (reconnectHeldTab); a tab on another machine takes
 *  today's door, the machine's Check and then the tab's Restart. */
export function reconnectPart(part: Pick<MachinePart, 'key' | 'tabs'>): void {
  for (const t of part.tabs) {
    if (part.key === HELPER_HEALTH_THIS_COMPUTER) void reconnectHeldTab(t.id)
    else routeActionRun('check', t.id, appRouteActionDeps())()
  }
}
