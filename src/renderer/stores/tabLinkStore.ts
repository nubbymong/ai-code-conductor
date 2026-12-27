/**
 * 2.1.3-beta.32 (lane L15; the approved "Notices and dialogs"
 * mockup v1, its re-attaching): each terminal's link to its session while
 * it is not live, by its pty id (a tab's, or its partner's). `attaching`: a
 * start that attaches to a kept session (a tab the session helper keeps,
 * restored after an app update or a quit, reconnecting, or starting again
 * after its machine's helper update: TerminalView, utils/helperUpdate.ts)
 * holds its screen back, with nothing said, until its first output, when
 * the screen fades back in (no pulse). `restarting`: the app restarts it
 * itself (a terminal the session helper lost, started again: TerminalView),
 * or the user pressed the status line's Restart (markRestarting), and the
 * screen is held back further. `off`: its helper update failed, and only
 * its notice says so. Absent: live.
 *
 * Drawn by each surface from `links[<tab id>]` (2.1.3-beta.33, lane V1, from
 * the Fable review of the released beta.32): the lamp on the tab (TabBar,
 * styles.css .tab[data-link]) and in its header (SessionHeader,
 * headerLampStyle) is a ring, and the card's pill (sidebar/Badges.tsx
 * CardStatePill) is the grey dots, each fading up to the solid lamp on
 * attach; the status line's Restart (components/RestartWord.tsx) reads
 * Restarting while the tab restarts.
 *
 * 2.1.3-beta.42 (lane REACH41, PR 1): beside the link, how a tab's last start
 * that started nothing ended (`nothing`): any refusal main reports (`refused`:
 * the route's, a provider that is off, a start that was in the way), or the
 * machine not being reached (`unreached`). The header's dot reads both
 * (dotOf). In PR 1 only `refused` had a producer (TerminalView), for a refusal said
 * before the start connects. PR 3 adds main's own word for a start that fails at its
 * hold or waits for its machine (flow state `nothing` with `unreached`: red where
 * the machine was not reached; without it: a ring where it answered and refused), and
 * `clear` when a tab that waited attached. The tab's next start clears the reading. A tab that waits for its machine reads `unreached`
 * (red) for as long as it waits, whatever word the last try had; the ring is for a start that ENDED on the machine's own answer.
 *
 * A tab that is already running and loses its link has no start to report: it waits for its machine's one owner of the tries, and the
 * header reads main's view of it instead (reachDot, below), in the plan's colours: Reconnecting and Checking amber,
 * Unreachable red, Needs Check amber, a session another connection took red, Ended and Launch not made a ring.
 */
import type { CSSProperties } from 'react'
import { create } from 'zustand'
import { LINK_WORDS } from '../lib/tab-toast-words'
import type { ReachViewState, TabStanding } from '../../shared/reach-view'

export type TabLinkState = 'attaching' | 'restarting' | 'off'

/** How a tab's last start that started nothing ended: the machine was not reached, or another refusal. */
export type NothingStarted = 'unreached' | 'refused'

/** How long after a Restarting tab's start came back, output that arrived
 *  before it (which may be the ended run's last bytes: TerminalView) settles
 *  the link by itself when no other output follows. A judgement value: long
 *  enough for a start's own first frame to follow, short enough that a
 *  screen is never held back for good. */
export const EARLY_OUTPUT_GRACE_MS = 1500

interface TabLinkStore {
  links: Record<string, TabLinkState>
  /** By tab: how its last start that started nothing ended; cleared by the tab's next start (noteStartIssued). */
  nothing: Record<string, NothingStarted>
  /** How many starts have come back: what reads isStartAwaited is told to look again. */
  answers: number
  set: (tabId: string, state: TabLinkState | null) => void
  /** The tab's start started nothing, for `how`. A reading that the machine was not reached stands: a refusal said after it does not soften it. */
  noteNothing: (tabId: string, how: NothingStarted) => void
  /** The tab's start reached its machine after all (it waited, and attached): the reading goes. */
  clearNothing: (tabId: string) => void
}

export const useTabLinkStore = create<TabLinkStore>((set) => ({
  links: {},
  nothing: {},
  answers: 0,
  set: (tabId, state) => {
    // Live again: nothing is held back, so a start still on its way, and a
    // grace running for it, no longer matter to the link.
    if (state === null) forgetStart(tabId)
    set((s) => {
      if ((s.links[tabId] ?? null) === state) return s
      const links = { ...s.links }
      if (state) links[tabId] = state
      else delete links[tabId]
      return { links }
    })
  },
  noteNothing: (tabId, how) => {
    set((s) => {
      const was = s.nothing[tabId]
      if (was === how || was === 'unreached') return s
      return { nothing: { ...s.nothing, [tabId]: how } }
    })
  },
  clearNothing: (tabId) => {
    set((s) => {
      if (s.nothing[tabId] === undefined) return s
      const nothing = { ...s.nothing }
      delete nothing[tabId]
      return { nothing }
    })
  },
}))

// 2.1.3-beta.33 (lane V1 review, MINOR 1): which start a Restarting tab is
// waiting on is kept here, by pty id, and not in the view that issued it. A
// view can mount onto a start it did not issue (a partner-terminal restart
// re-keys the main view while the main PTY lives on), and that view must read
// the same answer, or the output it sees would never end Restarting.
interface AwaitedStart { token: number; early: boolean }
const awaitedStarts = new Map<string, AwaitedStart>()
const graceTimers = new Map<string, ReturnType<typeof setTimeout>>()

function cancelGrace(tabId: string): void {
  const timer = graceTimers.get(tabId)
  if (timer === undefined) return
  clearTimeout(timer)
  graceTimers.delete(tabId)
}

function forgetStart(tabId: string): void {
  awaitedStarts.delete(tabId)
  cancelGrace(tabId)
}

/** A view issued a start (its spawn call) for `tabId`, holding spawn token
 *  `token` (ptyTracker.markSpawned); its answer has not come back. */
export function noteStartIssued(tabId: string, token: number): void {
  cancelGrace(tabId)
  awaitedStarts.set(tabId, { token, early: false })
  // A new start is under way: the last one's end is not this one's.
  if (useTabLinkStore.getState().nothing[tabId] !== undefined) {
    useTabLinkStore.setState((s) => {
      const nothing = { ...s.nothing }
      delete nothing[tabId]
      return { nothing }
    })
  }
}

/** Whether the start the tab last issued has not come back yet: output
 *  until then may be the run it replaces. A start nobody issued here, or one
 *  that came back, is not awaited. */
export function isStartAwaited(tabId: string): boolean {
  return awaitedStarts.has(tabId)
}

/** Output reached the tab while its start was awaited, and was set aside. */
export function noteOutputBeforeLanding(tabId: string): void {
  const start = awaitedStarts.get(tabId)
  if (start) start.early = true
}

/** The start holding `token` came back (`started`: with a process, else it
 *  started nothing). Only the tab's latest issued start counts: the answer of
 *  one a Restart replaced is ignored. Should output have been set aside while
 *  it was awaited, and nothing else follow it, the link settles by itself a
 *  grace later (EARLY_OUTPUT_GRACE_MS), if the tab still reads Restarting;
 *  output that does follow ends it at once (TerminalView). */
export function noteStartAnswered(tabId: string, token: number, started: boolean): void {
  const start = awaitedStarts.get(tabId)
  if (!start || start.token !== token) return
  awaitedStarts.delete(tabId)
  useTabLinkStore.setState((s) => ({ answers: s.answers + 1 }))
  if (!started || !start.early) return
  graceTimers.set(tabId, setTimeout(() => {
    graceTimers.delete(tabId)
    if (useTabLinkStore.getState().links[tabId] === 'restarting') useTabLinkStore.getState().set(tabId, null)
  }, EARLY_OUTPUT_GRACE_MS))
}

/** The link a terminal's start leaves (TerminalView, at its spawn): one
 *  already attaching (a helper update's restart) or restarting (the app's
 *  own Restart) stays so until the first output; else a start that attaches
 *  to a kept session (`reattaches`) is attaching; any other start, or an
 *  `off` one started again, is live at once. */
export function linkAtStart(prev: TabLinkState | undefined, reattaches: boolean): TabLinkState | null {
  if (prev === 'attaching' || prev === 'restarting') return prev
  return reattaches ? 'attaching' : null
}

/**
 * What main's view of a tab of another machine makes of the header's dot (the plan's words, section 5): a tab that waits for its machine
 * reads by the machine's state, Reconnecting and Checking amber, Unreachable red, Needs Check amber; a session another connection took is
 * red (Disconnected); a session that is over there (Ended), and a launch that was not made, are a ring. Null for a tab that stands in
 * none of main's lists (it reads by its own link), and for a machine whose state is not known yet (a tab that waits is amber meanwhile).
 */
export function reachDot(standing: TabStanding | null, machine: ReachViewState | undefined): 'warn' | 'down' | 'off' | null {
  switch (standing) {
    case 'taken': return 'down'
    case 'ended':
    case 'notMade': return 'off'
    case 'waiting': return machine === 'unreachable' ? 'down' : 'warn'
    default: return null
  }
}

/**
 * The dot of a tab's machine part in the header (SessionHeader's SSH and Local groups) from its link, how its last start that started
 * nothing ended, and (a tab of another machine) where main's view stands it. A start that main did not reach its machine for
 * (`unreached`: it never started, or waits to) is red, whatever the tries say. Else a tab main lists (waiting, taken, ended, launch not
 * made) reads by that list (reachDot). A link that is off is red, as it was. A start that main refused is never green: a ring
 * (hollow). A start in flight (attaching, restarting) is grey. Else green.
 */
export function dotOf(link: TabLinkState | undefined, nothing: NothingStarted | undefined, reach?: { standing: TabStanding | null; machine?: ReachViewState }): 'ok' | 'wait' | 'down' | 'off' | 'warn' {
  // A tab that waits for a machine that then needs a Check has been answered (a refused sign-in, a changed host key): main's word is the later one.
  if (nothing === 'unreached') return reach?.standing === 'waiting' && reach.machine === 'needs-check' ? 'warn' : 'down'
  const r = reach ? reachDot(reach.standing, reach.machine) : null
  if (r) return r
  if (link === 'off') return 'down'
  if (link) return 'wait'
  return nothing === 'refused' ? 'off' : 'ok'
}

/** The mockup's held-back screen: its pane at .34 and nearly grey while a
 *  tab re-attaches (or its link is off), .1 while it restarts; it fades back
 *  on attach. With reduced motion it changes at once. */
export const HELD_BACK = Object.freeze({
  attaching: { opacity: 0.34, saturate: 0.2 },
  off: { opacity: 0.34, saturate: 0.2 },
  restarting: { opacity: 0.1, saturate: 0.2 },
  fadeMs: 240,
} as const)

/** The style the terminal's pane takes for `state` (none: live). */
export function heldBackStyle(state: TabLinkState | undefined, reducedMotion: boolean): CSSProperties {
  const look = state ? HELD_BACK[state] : null
  return {
    opacity: look ? look.opacity : 1,
    filter: look ? `saturate(${look.saturate})` : 'none',
    transition: reducedMotion ? 'none' : `opacity ${HELD_BACK.fadeMs}ms ease, filter ${HELD_BACK.fadeMs}ms ease`,
  }
}

/** What a reader hears of a tab whose link is `state`: its lamp's label,
 *  and its card pill's after where the tab runs. */
export function linkSay(state: TabLinkState): string {
  return LINK_WORDS[state]
}

/** The header's lamp (SessionHeader): its own colour, solid while the tab is
 *  live, and a ring of it while it is not (re-attaching, restarting, or its
 *  link off), the one fading to the other with no pulse; with reduced
 *  motion it changes at once. */
export function headerLampStyle(state: TabLinkState | undefined, colour: string, reducedMotion: boolean): CSSProperties {
  return {
    backgroundColor: state ? 'transparent' : colour,
    boxShadow: `inset 0 0 0 2px ${state ? `color-mix(in srgb, ${colour} 64%, transparent)` : 'transparent'}`,
    transition: reducedMotion ? 'none' : `background-color ${HELD_BACK.fadeMs}ms ease, box-shadow ${HELD_BACK.fadeMs}ms ease`,
  }
}

/** The header's line in the tab's colour, held back with its lamp while the
 *  tab is not live (the mockup's .26), back on attach. */
export function headerLineStyle(state: TabLinkState | undefined, reducedMotion: boolean): CSSProperties {
  return {
    opacity: state ? 0.26 : 1,
    transition: reducedMotion ? 'none' : `opacity ${HELD_BACK.fadeMs}ms ease`,
  }
}

/** The user pressed the status line's Restart and the tab restarts: its
 *  link reads restarting until the new start's first output (TerminalView;
 *  linkAtStart keeps it through the start), or until that start ends with
 *  nothing started. */
export function markRestarting(tabId: string): void {
  // A grace still running is the previous start's, not this one's.
  cancelGrace(tabId)
  useTabLinkStore.getState().set(tabId, 'restarting')
}
