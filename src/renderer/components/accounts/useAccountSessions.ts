// The Accounts dashboard's merged sessions (2.1.3-beta.31,
// plan 3.1 "Sessions per account").
//
// An account is In use when a session runs on it anywhere the app knows of:
// this window's tabs, the sessions the session helper holds on This computer
// (machines.status), the sessions kept on each listed machine
// (machines.remote.sessions, one list exec per machine, so it is read when
// the page opens and when it is shown again, never on the quiet re-read), and
// the left-running SSH sessions not known to be dead. The app's own record
// (accounts.sessions) names the account of a session no tab shows, and of a
// tab the page cannot name one for itself (an SSH tab: the page resolves only
// This computer's tabs), so an account used over SSH is In use with its pill
// and its Running line like any other.
// shared/account-views.ts sessionsOnAccounts merges them once per app
// session id; the pill, the band, the tile and "Hide in use" all read that.
//
// The page does not read the kept usage history (accounts.usageHistory):
// since 2.1.3-beta.33 lane V2 nothing on it draws one (no spark, no weekly
// curve). The channel stays in the bridge (accountsApi.ts).
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SessionAccountEntry } from '../../../shared/account-types'
import { sessionsOnAccounts, type AccountRunningSession, type AccountSessionSources } from '../../../shared/account-views'
import type { HeldSession } from '../../../shared/machines'
import type { RemoteKeptSession } from '../../../shared/remote-machines'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { useReachStore } from '../../stores/reachStore'
import { cardEnded } from '../../utils/cardState'
import { useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import { machineLabel } from '../../utils/hostAccounts'
import { accountsBridge } from './accountsApi'

/** How often the record and the held sessions are read again while the page is on screen. */
export const SESSIONS_REREAD_MS = 10_000

/** One of this window's tabs, with the account the page resolves for it,
 *  or '' when the page cannot name one (tabsWithRecord fills it in). */
export type AccountTab = NonNullable<AccountSessionSources['tabs']>[number]

export interface AccountSessionsData {
  /** The sessions on each account, keyed `<provider>:<id>`. */
  sessions: ReadonlyMap<string, readonly AccountRunningSession[]>
  /** The machines' names by id, for the bar's Running list: each machine's
   *  own name (machineLabel), never a session's or a saved config's. */
  machineNames: Readonly<Record<string, string>>
}

export type Held = Pick<HeldSession, 'id' | 'kind' | 'label' | 'tabId' | 'accountId' | 'run'>
export type Kept = { did: string; sessions: ReadonlyArray<RemoteKeptSession> }

const EMPTY_HELD: readonly Held[] = []

/** What the page last read of the sessions kept on each machine, kept while
 *  the app runs (never saved). 2.1.3-beta.33 (#550): read only, by the
 *  Switch Account list, so its In use counts the sessions kept on a machine
 *  as the page does, without the one list exec per machine that a read of
 *  its own would cost on every right-click. Empty until the page has been
 *  shown this run (a machine's kept session is then counted from the
 *  page's next read). */
let keptMemory: readonly Kept[] = []
export function accountsKeptSessions(): readonly Kept[] { return keptMemory }
/** Forget what the page last read of the kept sessions (tests). */
export function forgetAccountsKeptSessions(): void { keptMemory = [] }

/** The app's own record of the sessions it started (accounts.sessions).
 *  2.1.3-beta.33 (#550): exported, read by the Switch Account list as the
 *  page reads it. */
export async function readRecord(quiet = false): Promise<SessionAccountEntry[] | null> {
  try { return (await accountsBridge()?.sessions(quiet)) ?? null } catch { return null }
}

/** The sessions the session helper holds on This computer (machines.status).
 *  2.1.3-beta.33 (#550): exported, as readRecord. */
export async function readHeld(quiet = false): Promise<Held[] | null> {
  try {
    const st = await window.electronAPI?.machines?.status?.(quiet)
    return st && Array.isArray(st.sessions) ? st.sessions : null
  } catch { return null }
}

async function readKept(): Promise<Kept[] | null> {
  try {
    const st = await window.electronAPI?.machines?.remote?.sessions?.()
    if (!st || !Array.isArray(st.machines)) return null
    return st.machines.flatMap((m) => (m.ok ? [{ did: m.did, sessions: m.sessions }] : []))
  } catch { return null }
}

async function readMachineNames(): Promise<Record<string, string> | null> {
  try {
    const st = await window.electronAPI?.machines?.remote?.state?.()
    if (!st || !Array.isArray(st.machines)) return null
    return Object.fromEntries(st.machines.map((m) => [m.did, machineLabel(m)]))
  } catch { return null }
}

/** This window's tabs as the merge takes them: a tab that names no account
 *  takes the one the app's record names for it, when the record's provider
 *  is the tab's; a tab nothing names is left out (its account is not known). */
export function tabsWithRecord(tabs: readonly AccountTab[], record: readonly SessionAccountEntry[]): AccountTab[] {
  const byId = new Map(record.map((e) => [e.sessionId, e]))
  const out: AccountTab[] = []
  for (const t of tabs) {
    if (t.accountId) { out.push(t); continue }
    const e = byId.get(t.sessionId)
    if (e && e.providerId === t.providerId && e.accountId) out.push({ ...t, accountId: e.accountId })
  }
  return out
}

/** The merged sessions, from `tabs` (this window's tabs on
 *  an account, as the page resolves them) and what main keeps. */
export function useAccountSessions(tabs: readonly AccountTab[]): AccountSessionsData {
  const onScreen = useSurfaceOnScreen()
  const [record, setRecord] = useState<readonly SessionAccountEntry[]>([])
  const [held, setHeld] = useState<readonly Held[]>(EMPTY_HELD)
  const [kept, setKept] = useState<readonly Kept[]>([])
  const [machineNames, setMachineNames] = useState<Record<string, string>>({})
  const alive = useRef(true)
  // Set again in each setup: a hidden page has every effect cleaned up (PageHost), and shown again it must take its reads' answers.
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // The record and the held sessions: on open, on being shown again, and on the quiet re-read.
  useEffect(() => {
    if (!onScreen) return
    // The repeated read is quiet: it starts no program (the first one does, and so does a return to the page).
    const read = (quiet: boolean) => {
      void readRecord(quiet).then((r) => { if (alive.current && r) setRecord(r) })
      void readHeld(quiet).then((h) => { if (alive.current && h) setHeld(h) })
    }
    read(false)
    const t = setInterval(() => read(true), SESSIONS_REREAD_MS)
    return () => clearInterval(t)
  }, [onScreen])

  // The machines' kept sessions and names: once each time the page is shown.
  useEffect(() => {
    if (!onScreen) return
    void readKept().then((k) => {
      // Remembered even when the page has gone: it is a read of main.
      if (k) keptMemory = k
      if (alive.current && k) setKept(k)
    })
    void readMachineNames().then((n) => { if (alive.current && n) setMachineNames(n) })
  }, [onScreen])

  const entries = useDetachedRemotesStore((s) => s.entries)
  const reachView = useReachStore((s) => s.view)
  const leftRunning = useMemo(
    () => entries.filter((e) => !cardEnded(reachView, e.sessionId)).map((e) => ({ sessionId: e.sessionId, label: e.label, did: e.did })),
    [entries, reachView],
  )

  const sessions = useMemo(
    () => sessionsOnAccounts({ tabs: tabsWithRecord(tabs, record), held, kept, leftRunning, record }),
    [tabs, held, kept, leftRunning, record],
  )
  return { sessions, machineNames }
}
