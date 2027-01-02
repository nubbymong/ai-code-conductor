// The other machines' reads and actions on the Machines page (2.1.3-beta.32,
// lane L6; kept from the section as it shipped): the list, the sessions each
// helper keeps and each machine's accounts, read on open, each time the page
// comes back to the front, after a password is saved beside it, and after
// each action; Check, Remove, rename, End and Re-attach of a kept session,
// Sign out of an account there, and Add's two steps (Connect, then Install).
// Each action answers what the page's toast says: a done word, or a reason's
// code and data (D57).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RemoteActionResult, RemoteConnectAnswer, RemoteConnectRequest, RemoteMachineSessions, RemoteMachinesState } from '../../../shared/remote-machines'
import type { MachineReasonCode } from '../../../shared/machine-reason-words'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { usePageCloseEffect } from '../../stores/paneOcclusionStore'
import { useLaunchSessionAction } from '../../hooks/useLaunchConfig'
import { persistSessionState } from '../../session-persistence'
import { onPasswordSaved } from '../../utils/passwordSaved'
import type { KeptRow } from '../../utils/keptRows'

/** What an action said, for the toast: ok, or its reason. */
export interface RemoteResult { ok: boolean; code?: MachineReasonCode; data?: string; did?: string; notAnswering?: boolean; again?: RemoteActionResult['again']; failure?: RemoteActionResult['failure'] }

/** A result as the page draws it: its code's line and data, else its whole
 *  message as data. */
export function resultOf(r: RemoteActionResult): RemoteResult {
  if (r.ok) return { ok: true, ...(r.did ? { did: r.did } : {}), ...(r.again ? { again: r.again } : {}) }
  return {
    ok: false,
    ...(r.messageCode ? { code: r.messageCode } : {}),
    ...(r.messageData ? { data: r.messageData } : !r.messageCode && r.message ? { data: r.message } : {}),
    ...(r.notAnswering ? { notAnswering: true } : {}),
    ...(r.failure ? { failure: r.failure } : {}),
    ...(r.again ? { again: r.again } : {}),
  }
}

const NO_ANSWER: RemoteResult = { ok: false, code: 'no-answer' }

export interface RemoteMachines {
  /** The bridge exists on this build. */
  door: boolean
  state: RemoteMachinesState | null
  /** The last read of the list failed. */
  readFailed: boolean
  sessions: RemoteMachineSessions[]
  /** Machines a Check runs on now. */
  checking: ReadonlySet<string>
  /** An action other than a Check runs. */
  busy: boolean
  now: number
  refresh: () => Promise<void>
  /** Settles once the list of the newest read now on its way is in (or has failed); null where no read is on its way. */
  listRead: () => Promise<void> | null
  check: (did: string) => Promise<RemoteResult>
  remove: (did: string, forget: boolean) => Promise<RemoteResult>
  rename: (did: string, name: string) => Promise<RemoteResult>
  endKept: (did: string, row: KeptRow) => Promise<RemoteResult>
  reattachKept: (did: string, row: KeptRow) => RemoteResult
  signOut: (did: string, profileId: string, confirmMachineOwn: boolean) => Promise<RemoteResult & { needsConfirm?: boolean }>
  connect: (req: RemoteConnectRequest) => Promise<RemoteConnectAnswer | null>
  install: (token: string) => Promise<RemoteResult>
}

export function useRemoteMachines(active: boolean): RemoteMachines {
  const remote = window.electronAPI?.machines?.remote
  const [state, setState] = useState<RemoteMachinesState | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  const [sessions, setSessions] = useState<RemoteMachineSessions[]>([])
  const [checking, setChecking] = useState<ReadonlySet<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const mounted = useRef(true)
  const seq = useRef(0)
  const reading = useRef(false)
  const onList = useRef<Array<() => void>>([])
  const removeEntry = useDetachedRemotesStore((s) => s.remove)
  const launch = useLaunchSessionAction()

  // False only when the page goes for good: an action the user started goes on
  // while its page is hidden (PageHost), and its answer ends its busy state when
  // it comes, not when the page is shown again.
  useEffect(() => { mounted.current = true }, [])
  usePageCloseEffect(() => { mounted.current = false })

  const refresh = useCallback(async () => {
    if (!remote) return
    const n = ++seq.current
    reading.current = true
    try {
      const next = await remote.state()
      if (mounted.current && n === seq.current) { setState(next); setReadFailed(false); setNow(Date.now()) }
      // The Accounts page and the Switch Account list name machines from it too.
      useHostAccountsStore.getState().setMachines(next)
    } catch {
      if (mounted.current && n === seq.current) setReadFailed(true)
    }
    // A read a newer one overtook says nothing: its waiters are the newer one's.
    if (n === seq.current) {
      reading.current = false
      for (const done of onList.current.splice(0)) done()
    }
    try {
      const listed = typeof remote.sessions === 'function' ? await remote.sessions() : { machines: [] }
      if (mounted.current && n === seq.current) setSessions(Array.isArray(listed?.machines) ? listed.machines : [])
    } catch {
      if (mounted.current && n === seq.current) setSessions([])
    }
    try {
      if (typeof remote.accounts === 'function') useHostAccountsStore.getState().setAccounts(await remote.accounts())
    } catch { /* the rows keep what they had */ }
  }, [remote])

  const listRead = useCallback(() => (reading.current ? new Promise<void>((done) => { onList.current.push(done) }) : null), [])

  useEffect(() => { if (active) void refresh() }, [active, refresh])
  // A password saved beside the page changes what its Add list can fill.
  useEffect(() => (active ? onPasswordSaved(() => { void refresh() }) : undefined), [active, refresh])
  // "Seen just now" turns into the time while the page stays open.
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [active])

  const act = useCallback(async (work: () => Promise<RemoteActionResult>): Promise<RemoteResult> => {
    setBusy(true)
    try {
      return resultOf(await work())
    } catch {
      return NO_ANSWER
    } finally {
      await refresh()
      if (mounted.current) setBusy(false)
    }
  }, [refresh])

  const check = useCallback(async (did: string): Promise<RemoteResult> => {
    if (!remote) return NO_ANSWER
    setChecking((s) => new Set(s).add(did))
    try {
      return resultOf(await remote.check(did))
    } catch {
      return NO_ANSWER
    } finally {
      await refresh()
      if (mounted.current) setChecking((s) => { const next = new Set(s); next.delete(did); return next })
    }
  }, [remote, refresh])

  const remove = useCallback((did: string, forget: boolean) => (remote
    ? act(() => (forget ? remote.remove(did, { forget: true }) : remote.remove(did)))
    : Promise.resolve(NO_ANSWER)), [remote, act])

  const rename = useCallback((did: string, name: string) => (remote && typeof remote.rename === 'function'
    ? act(() => remote.rename(did, name))
    : Promise.resolve(NO_ANSWER)), [remote, act])

  const endKept = useCallback((did: string, row: KeptRow) => (remote
    ? act(async () => {
        const r = await remote.endSession(did, row.session.sid)
        if (r.ok && row.session.appSessionId) { removeEntry(row.session.appSessionId); void persistSessionState() }
        return r
      })
    : Promise.resolve(NO_ANSWER)), [remote, act, removeEntry])

  const reattachKept = useCallback((did: string, row: KeptRow): RemoteResult => {
    const id = row.session.appSessionId
    if (!id || !row.config) return { ok: false, code: 'not-held' }
    const fullAccessGiven = useDetachedRemotesStore.getState().entries.find((e) => e.sessionId === id)?.fullAccessGiven
    if (!launch(row.config, { sessionId: id, reconnect: true, keptOn: did, fullAccessGiven })) return { ok: false, code: 'refused' }
    removeEntry(id)
    void persistSessionState()
    return { ok: true }
  }, [launch, removeEntry])

  const signOut = useCallback(async (did: string, profileId: string, confirmMachineOwn: boolean): Promise<RemoteResult & { needsConfirm?: boolean }> => {
    if (!remote) return NO_ANSWER
    let asked = false
    const r = await act(async () => {
      const out = await remote.accountSignOut({ did, profileId, ...(confirmMachineOwn ? { confirmMachineOwn: true } : {}) })
      // The machine's own sign-in: nothing ran, and the page asks first.
      if (out.needsConfirm === 'machine-own') { asked = true; return { ok: true, message: '' } }
      return { ok: out.ok, message: out.message }
    })
    return asked ? { ok: true, needsConfirm: true } : r
  }, [remote, act])

  const connect = useCallback(async (req: RemoteConnectRequest): Promise<RemoteConnectAnswer | null> => {
    if (!remote || typeof remote.connect !== 'function') return null
    setBusy(true)
    try {
      return await remote.connect(req)
    } catch {
      return null
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [remote])

  const install = useCallback((token: string) => (remote ? act(() => remote.add(token)) : Promise.resolve(NO_ANSWER)), [remote, act])

  return { door: !!remote, state, readFailed, sessions, checking, busy, now, refresh, listRead, check, remove, rename, endKept, reattachKept, signOut, connect, install }
}
