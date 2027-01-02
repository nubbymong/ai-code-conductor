import { create } from 'zustand'
import { GATE_NOT_NOW } from '../utils/accountGateAnswers'

export { GATE_NOT_NOW }

// Transient (never persisted) store backing the pre-spawn account launch gate.
// Before a session spawns for the first time this app-run, TerminalView asks
// the user which account to launch under via `requestChoice`, which resolves
// when <AccountLaunchGate> calls `resolveChoice`. Restart / switch mark the
// session `predetermined` so the gate is skipped (they already chose).

/** Sentinel resolution meaning "the user cancelled the launch" — the awaiting
 *  spawn must NOT proceed (TerminalView closes the pending tab instead). It
 *  means that for a NEW tab alone: a cancel of a restored session is answered
 *  Not now (cancelChoice), so no caller can close a session the user chose to
 *  restore. */
export const GATE_CANCELLED = '__account-gate-cancelled__' as const
export type GateChoice = string | undefined | typeof GATE_CANCELLED | typeof GATE_NOT_NOW

export interface PendingAccountGate {
  sessionId: string
  /** Friendly label shown in the modal (its subtitle: the session name alone). */
  sessionLabel: string
  /** Pre-selected profile id. Always a real profile id in the multi-account UI. */
  currentProfileId: string | undefined
  /** Resolves the awaiting spawn with the chosen profile id (undefined = Default). */
  resolve: (profileId: GateChoice) => void
  /** 2.1.3-beta.44: for a tab on a machine, the accounts it may start on there; absent, every account. */
  only?: readonly string[]
}

interface AccountGateState {
  /** FIFO of sessions awaiting an account choice. The modal renders queue[0]. */
  queue: PendingAccountGate[]
  /** Sessions whose next spawn already has an explicit account (restart/switch). */
  predetermined: string[]
  /** Sessions RESTORED this app-run (#446). A property of the session, not of
   *  the resume-account setting, so it is marked in BOTH modes. It is what
   *  keeps a restored session from being discarded the way a cancelled NEW-tab
   *  gate discards its tab (the dialog's Cancel is a new tab's; a restored
   *  session's two answers are Not now and Launch, and a cancel of one is
   *  answered Not now) — session.profileId cannot tell the two apart (legacy
   *  config.profileId, and single-account sessions that carry no pin). Never
   *  persisted. */
  restored: string[]
  /** 2.1.3-beta.42 (#820): sessions whose resume dialog was answered Not now,
   *  and that nothing has started again since. A view that mounts for one
   *  starts nothing and asks nothing (so a view torn down while the dialog
   *  was open, or one a partner-terminal restart re-keys, never puts the
   *  question up a second time by itself); an explicit Restart takes the mark
   *  off and asks again. This run of the app only, never persisted: the next
   *  app start restores the tab and asks again. */
  notNowIds: string[]
  /** 2.1.3-beta.42 (#820, review finding 7): sessions whose Restart took the
   *  Not now mark off to have the view it mounts ask the account again, and
   *  whose view has not yet reached that decision (TerminalView reads
   *  consumePredetermined there, which ends the wait). A second Restart in
   *  that window still counts as asking, never as "the account was already
   *  chosen". This run of the app only, never persisted. */
  askAgainIds: string[]

  /** Enqueue a choice request; resolves when the modal is answered. */
  requestChoice: (
    sessionId: string,
    sessionLabel: string,
    currentProfileId: string | undefined,
    only?: readonly string[],
  ) => Promise<GateChoice>
  /** Answer the head request with the chosen profile id (undefined = Default). */
  resolveChoice: (profileId: string | undefined) => void
  /** Cancel the head request: the awaiting spawn aborts and the tab closes.
   *  A RESTORED session is never closed by it (#446): its cancel is Not now. */
  cancelChoice: () => void
  /** Not now (#820), a resumed session's third answer: the head request is
   *  answered GATE_NOT_NOW and its session marked, in one step. The next
   *  request in the queue is the dialog's head then. */
  notNow: () => void
  /** Was this session answered Not now, and not started since? */
  isNotNow: (sessionId: string) => boolean
  /** Take the mark off (an explicit Restart, which asks again). */
  clearNotNow: (sessionId: string) => void
  /** A Restart left the account to be asked: the view that mounts asks it. */
  armAskAgain: (sessionId: string) => void
  /** Is a Restart's ask still waiting for its view's decision? */
  isAskAgain: (sessionId: string) => boolean
  /** Re-entry guard: is a gate already queued for this session? */
  isPending: (sessionId: string) => boolean
  /** Mark the session's next spawn as predetermined (skip the gate once). */
  markPredetermined: (sessionId: string) => void
  /** Read + clear the predetermined flag for a session, and with it the wait
   *  of a Restart's ask (the view is at its decision). */
  consumePredetermined: (sessionId: string) => boolean
  /** Mark sessions as restored-this-run (#446). Idempotent. */
  markRestored: (sessionIds: string[]) => void
  /** Was this session restored this app-run? (Not consumed — a lasting fact.) */
  wasRestored: (sessionId: string) => boolean
}

export const useAccountGateStore = create<AccountGateState>((set, get) => ({
  queue: [],
  predetermined: [],
  restored: [],
  notNowIds: [],
  askAgainIds: [],

  requestChoice: (sessionId, sessionLabel, currentProfileId, only) =>
    new Promise<GateChoice>((resolve) => {
      set((s) => ({
        queue: [...s.queue, { sessionId, sessionLabel, currentProfileId, ...(only ? { only } : {}), resolve }],
      }))
    }),

  resolveChoice: (profileId) => {
    const head = get().queue[0]
    set((s) => ({ queue: s.queue.slice(1) }))
    // Resolve AFTER the state update so the awaiting spawn sees a settled queue.
    head?.resolve(profileId)
  },

  cancelChoice: () => {
    const head = get().queue[0]
    // A session the user chose to restore is never thrown away, and never
    // started on an answer nobody gave: its cancel is Not now (review finding
    // 2; the dialog offers a restored session no Cancel, so this is the
    // guard for any other caller).
    if (head && get().restored.includes(head.sessionId)) {
      get().notNow()
      return
    }
    set((s) => ({ queue: s.queue.slice(1) }))
    head?.resolve(GATE_CANCELLED)
  },

  notNow: () => {
    const head = get().queue[0]
    if (!head) return
    // Nothing chose the account, so a "chosen" mark a Restart set while this
    // dialog was still up (its new view returns at isPending, before it reads
    // the mark) is stale: left, the next Restart would start the session on
    // its saved account without asking.
    set((s) => ({
      queue: s.queue.slice(1),
      notNowIds: s.notNowIds.includes(head.sessionId) ? s.notNowIds : [...s.notNowIds, head.sessionId],
      predetermined: s.predetermined.includes(head.sessionId) ? s.predetermined.filter((id) => id !== head.sessionId) : s.predetermined,
    }))
    head.resolve(GATE_NOT_NOW)
  },

  isNotNow: (sessionId) => get().notNowIds.includes(sessionId),

  clearNotNow: (sessionId) =>
    set((s) => (s.notNowIds.includes(sessionId) ? { notNowIds: s.notNowIds.filter((id) => id !== sessionId) } : s)),

  armAskAgain: (sessionId) =>
    set((s) => (s.askAgainIds.includes(sessionId) ? s : { askAgainIds: [...s.askAgainIds, sessionId] })),

  isAskAgain: (sessionId) => get().askAgainIds.includes(sessionId),

  isPending: (sessionId) => get().queue.some((p) => p.sessionId === sessionId),

  markPredetermined: (sessionId) =>
    set((s) =>
      s.predetermined.includes(sessionId)
        ? s
        : { predetermined: [...s.predetermined, sessionId] },
    ),

  consumePredetermined: (sessionId) => {
    const had = get().predetermined.includes(sessionId)
    if (had || get().askAgainIds.includes(sessionId)) {
      set((s) => ({
        predetermined: s.predetermined.filter((id) => id !== sessionId),
        askAgainIds: s.askAgainIds.filter((id) => id !== sessionId),
      }))
    }
    return had
  },

  markRestored: (sessionIds) =>
    set((s) => {
      const add = sessionIds.filter((id) => !s.restored.includes(id))
      return add.length ? { restored: [...s.restored, ...add] } : s
    }),

  wasRestored: (sessionId) => get().restored.includes(sessionId),
}))
