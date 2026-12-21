/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): what main says of the machines that tabs wait for, and of the tabs that wait, were taken by
 * another connection, ended there, or never launched (shared/reach-view.ts, channel remote:reach). Heard once for the app (the
 * first terminal view sets it up) and read once for a window that reloaded. Only words and tab ids: this store holds no timer and
 * asks main nothing but that one read.
 */
import { create } from 'zustand'
import { EMPTY_REACH_VIEW, type ReachView, type ReachViewMachine, type TabStanding } from '../../shared/reach-view'

interface ReachStore {
  view: ReachView
}

export const useReachStore = create<ReachStore>(() => ({ view: EMPTY_REACH_VIEW }))

/** The view main sent. */
export function applyReachView(view: ReachView): void {
  useReachStore.setState({ view })
}

/** Where a tab stands in main's lists, or null when it stands in none (a tab that is not kept never does). */
export function standingIn(view: ReachView, tabId: string): TabStanding | null {
  if (view.waiting.includes(tabId)) return 'waiting'
  if (view.taken.includes(tabId)) return 'taken'
  if (view.ended.includes(tabId)) return 'ended'
  if (view.notMade.includes(tabId)) return 'notMade'
  return null
}

/** The standing of one tab now (for code outside a component). */
export function tabStanding(tabId: string): TabStanding | null {
  return standingIn(useReachStore.getState().view, tabId)
}

/** The machine's state main reports, or undefined when none is reported for it. */
export function machineIn(view: ReachView, did: string | undefined): ReachViewMachine | undefined {
  return did === undefined ? undefined : view.machines.find((m) => m.did === did)
}

/**
 * How a tab's machine stands for THAT tab: Needs Check for a tab main parked alone (`check`: its own attach failed three times in a
 * row while its machine answers; the machine is not marked), else the machine's own state. Every reader of a tab's words (its toast,
 * the Statuses part, the header's dot) reads this, so the parked tab alone says Needs Check.
 */
export function tabMachineIn(view: ReachView, tabId: string, did: string | undefined): ReachViewMachine | undefined {
  const m = machineIn(view, did)
  if (!view.check?.includes(tabId)) return m
  return { did: did ?? m?.did ?? '', state: 'needs-check', since: m?.since ?? 0, ...(m?.how !== undefined ? { how: m.how } : {}) }
}

let listening = false

/** Main's view, heard once for the app and read once for a window that reloaded. */
export function listenForReach(api: { onRemoteReach?: (cb: (v: ReachView) => void) => () => void; readRemoteReach?: () => Promise<ReachView> } | undefined = window.electronAPI?.pty): void {
  if (listening || typeof api?.onRemoteReach !== 'function') return
  listening = true
  api.onRemoteReach((v) => applyReachView(v))
  if (typeof api.readRemoteReach === 'function') void api.readRemoteReach().then((v) => applyReachView(v), () => { /* main sends the next change */ })
}

/** Tests: listen again, and forget the view. */
export function _resetReachForTest(): void {
  listening = false
  useReachStore.setState({ view: EMPTY_REACH_VIEW })
}
