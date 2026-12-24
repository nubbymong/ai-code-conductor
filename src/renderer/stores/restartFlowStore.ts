import { create } from 'zustand'
import { NO_UPDATE_READING, type ProgramUpdateReading } from '../../shared/program-update'

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2): what the status
 * line's one Restart keeps between renders, per tab: its warning (open, and
 * whether it restarts on a picked conversation), Told (Tell session went,
 * for the run of the tab it went to), Updating (the install step runs), and
 * Ending (an SSH tab under tmux: its tmux session there is ended before the
 * restart, and the control reads Restarting meanwhile).
 * And, for every tab, what main has read of the harnesses' updates
 * (program-update:reading), loaded once and kept current by main's push;
 * and where an install step said it never installs (Unknown install,
 * Installer only), so that update is no longer advertised there.
 */
export interface RestartWarningState { pick: boolean; asIs?: true; at?: 'card' }

interface RestartFlowState {
  /** Each tab's open warning; `pick`: its Restart opens the conversation
   *  picker (the warning's own "Pick a conversation" choice); `asIs`: its
   *  Restart applies no update (the failed update's "Restart without
   *  update", asked while the session was busy); `at`: where it was opened
   *  from, so one place draws it (a session card's menu: beside the card,
   *  sidebar/RestartFromMenu; else the status line's Restart). */
  warning: Record<string, RestartWarningState>
  /** Each tab told of the restart, by the run stamp of the tab then: a
   *  restart (a new run) forgets it. */
  told: Record<string, string>
  /** Each tab whose install step runs now. */
  updating: Record<string, true>
  /** Each tab whose tmux session on its machine is being ended before its
   *  restart. */
  ending: Record<string, true>
  reading: ProgramUpdateReading
  /** Where (lib/restartControl.ts installKey) a harness's install step said
   *  it never installs, for this run of the app. */
  noInstall: Record<string, true>
  /** Opened with its Pick a conversation choice off; `asIs`, from the failed
   *  update's "Restart without update". */
  openWarning: (sessionId: string, how?: { asIs?: boolean; at?: 'card' }) => void
  /** Close the warning a session card's menu opened (its panel is gone). */
  closeCardWarning: () => void
  /** The open warning's Pick a conversation choice, on or off; nothing
   *  with no warning open. */
  setPick: (sessionId: string, on: boolean) => void
  closeWarning: (sessionId: string) => void
  setTold: (sessionId: string, stamp: string | null) => void
  setUpdating: (sessionId: string, on: boolean) => void
  setEnding: (sessionId: string, on: boolean) => void
  setNoInstall: (key: string) => void
  receive: (reading: ProgramUpdateReading | null | undefined) => void
  /** Ask main once, and subscribe to its pushes (once per app run). */
  load: () => void
}

/** One card warning at a time: the others go when one opens or the panel goes. */
function withoutCards(map: Record<string, RestartWarningState>): Record<string, RestartWarningState> {
  return Object.values(map).some((w) => w.at) ? Object.fromEntries(Object.entries(map).filter(([, w]) => !w.at)) : map
}

function without<T>(map: Record<string, T>, id: string): Record<string, T> {
  if (!(id in map)) return map
  const next = { ...map }
  delete next[id]
  return next
}

/** A reading as main gives it, checked: anything else reads as none. */
export function readingOf(r: unknown): ProgramUpdateReading {
  if (!r || typeof r !== 'object') return NO_UPDATE_READING
  const o = r as Partial<ProgramUpdateReading>
  const latest: Record<string, string> = {}
  if (o.latest && typeof o.latest === 'object') for (const [k, v] of Object.entries(o.latest)) if (typeof v === 'string') latest[k] = v
  const list = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : [])
  const maxTested: Record<string, string> = {}
  if (o.maxTested && typeof o.maxTested === 'object') for (const [k, v] of Object.entries(o.maxTested)) if (typeof v === 'string') maxTested[k] = v
  const remoteNoInstall: Record<string, string[]> = {}
  if (o.remoteNoInstall && typeof o.remoteNoInstall === 'object') for (const [k, v] of Object.entries(o.remoteNoInstall)) remoteNoInstall[k] = list(v)
  return { latest, localInstall: list(o.localInstall), localEndsFirst: list(o.localEndsFirst), maxTested, remoteNoInstall }
}

let loaded = false

export const useRestartFlowStore = create<RestartFlowState>((set, get) => ({
  warning: {},
  told: {},
  updating: {},
  ending: {},
  reading: NO_UPDATE_READING,
  noInstall: {},
  openWarning: (sessionId, how) => set((s) => ({
    warning: { ...(how?.at ? withoutCards(s.warning) : s.warning), [sessionId]: { pick: false, ...(how?.asIs ? { asIs: true as const } : {}), ...(how?.at ? { at: how.at } : {}) } },
  })),
  closeCardWarning: () => set((s) => {
    const warning = withoutCards(s.warning)
    return warning === s.warning ? s : { warning }
  }),
  setPick: (sessionId, on) => set((s) => {
    const w = s.warning[sessionId]
    return w && w.pick !== on ? { warning: { ...s.warning, [sessionId]: { ...w, pick: on } } } : s
  }),
  closeWarning: (sessionId) => set((s) => ({ warning: without(s.warning, sessionId) })),
  setTold: (sessionId, stamp) => set((s) => ({ told: stamp === null ? without(s.told, sessionId) : { ...s.told, [sessionId]: stamp } })),
  setUpdating: (sessionId, on) => set((s) => ({ updating: on ? { ...s.updating, [sessionId]: true } : without(s.updating, sessionId) })),
  setEnding: (sessionId, on) => set((s) => ({ ending: on ? { ...s.ending, [sessionId]: true } : without(s.ending, sessionId) })),
  setNoInstall: (key) => set((s) => (s.noInstall[key] ? s : { noInstall: { ...s.noInstall, [key]: true } })),
  receive: (reading) => set({ reading: readingOf(reading) }),
  load: () => {
    if (loaded) return
    const api = window.electronAPI?.programUpdate
    if (!api) return
    loaded = true
    try { api.onChanged((r) => get().receive(r)) } catch { /* no pushes: the first read stands */ }
    void Promise.resolve().then(() => api.reading()).then((r) => { if (r) get().receive(r) }, () => { /* none read: no update is said */ })
  },
}))

/** Tests: forget the one load. */
export function resetRestartFlowLoad(): void {
  loaded = false
}
