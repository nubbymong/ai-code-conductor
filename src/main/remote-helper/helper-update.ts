/**
 * 2.1.3-beta.32 (lane L15): the
 * session helper update a tab's first connection runs, with no user step.
 *
 * The owner: "this isnt a very intutive way of interacting - the user
 * shouldnt have to deal with this"; "if the helper needs upgrading it should
 * happen seamlessly"; "clicking check to repair it doesnt make sense - this
 * should happen automatically".
 *
 * A tab the route sends through the helper on a machine whose helper file is
 * not this build's (route.ts Route `otherHelper`) gets a quiet terminal that
 * shows nothing and waits (HelperUpdateWait), while the Check's own install
 * runs there (machines.ts updateHelper: the same probe, hash check, commit,
 * self-test and sweep). One update per machine at a time: a second tab there
 * waits on the first one's. It is bounded (UPDATE_WAIT_MS). Then main tells
 * the renderer (IPC REMOTE_HELPER_UPDATE) and the tab starts again by its own
 * Restart, the path a manual Check and Restart took: spawn, route, and a kept
 * tab attached to its session again. A failure says a state and one reason
 * line, with Retry (the tab's Restart, which runs the update again: a machine
 * that could not be reached is tried again on its next connection, never in
 * a loop). Retry is the user's own press, as Check is: its ssh may ask for a
 * key passphrase or a password (takeRetryPress; index.ts), and so may the
 * update of a tab the user opened (askingOn). A tab that is not kept and not
 * helper-only, started within UPDATE_FAILED_HOLD_MS of a failed update there
 * (updateFailedLately), makes no new attempt: it starts nothing and says
 * Helper update failed, with Retry (retryNextStart; index.ts), while a kept
 * tab still tries and shows the failure. 2.1.3-beta.38 (the remote
 * cutover): no tab takes the usual SSH path after a failed update any more
 * (it once did, where it had one). An update that could not reach the
 * machine holds nothing: its next connection tries again.
 *
 * The earlier helper copy a kept session still used stays (the sweep keeps
 * any copy a kept session's files name); the end of a session there sweeps
 * again (sweepEarlierSoon), so the copy goes once its last session ends.
 */
import type { IEvent, IPty } from 'node-pty'
import { IPC } from '../../shared/ipc-channels'
import type { HelperUpdateNotice } from '../../shared/helper-update'
import type { HelperUpdateResult, RemoteMachineRecord, RemoteMachines } from './machines'

/** The longest a tab waits for its machine's update: as long as the Check
 *  door gives a Check (ipc/remote-machines-handlers.ts REMOTE_ACTION_TIMEOUT_MS). */
export const UPDATE_WAIT_MS = 300_000

/** How long after a session there ends its earlier copies are swept: its
 *  holder's record goes first (the sweep's list mode drops a gone one). */
export const SWEEP_AFTER_END_MS = 5_000

/** 2.1.3-beta.32 (lane L15 review, MINOR): after an update there fails, a
 *  tab neither kept nor helper-only starts nothing for this long, with no
 *  new attempt (its Retry tries) (each attempt is several ssh round trips, bounded only at
 *  UPDATE_WAIT_MS). A kept or helper-only tab, and Retry, still try. Not held
 *  after an update that could not reach the machine (updateFailedLately). */
export const UPDATE_FAILED_HOLD_MS = 10 * 60_000

export interface HelperUpdateDeps {
  machines: Pick<RemoteMachines, 'updateHelper' | 'sweepEarlier' | 'get'>
  bundledSha256: (m: RemoteMachineRecord) => string | null
  log: (line: string) => void
  /** An update that put this build's helper there, once per update (not per
   *  tab): the machine's accounts are read again, as after a Check. */
  onInstalled?: (did: string) => void
}

/** Where a notice goes: the app's window, while it is open. */
export interface NoticeWindow {
  isDestroyed(): boolean
  webContents: { send(channel: string, ...args: unknown[]): void }
}

/** Each machine's update running, by its id. */
const running = new Map<string, Promise<HelperUpdateResult>>()

/** When each machine's last update failed after the machine answered, by its
 *  id (cleared by one that passed; an unreachable one is not recorded). */
const failedAt = new Map<string, number>()

/** 2.1.3-beta.39 (lane LEG39, PR 3): the machines whose ssh shell this run read already, by id (a tab whose command
 *  needs the shell read: Route.readShell): a second read finds nothing new, so a tab starting after one says
 *  Shell not supported (RouteInput.shellRead) where it would read again. Recorded only once the Check completed
 *  (the review's finding: a read that failed or found the machine unreachable read nothing, so its Retry reads
 *  again and does not say a reason that is not true). */
const shellRead = new Set<string>()

/** Whether this run read machine `did`'s ssh shell for a tab's start already. */
export function shellReadThisRun(did: string): boolean {
  return shellRead.has(did)
}

/** Whether machine `did`'s last update failed within UPDATE_FAILED_HOLD_MS of `now`. */
export function updateFailedLately(did: string, now: number = Date.now()): boolean {
  const at = failedAt.get(did)
  return at !== undefined && now - at < UPDATE_FAILED_HOLD_MS
}

/** The update of machine `did`'s helper: the one already running there, or a
 *  new one; bounded by `waitMs`. Never throws. `readShell` (2.1.3-beta.39, lane LEG39 PR 3): the machine's
 *  Check runs even where its helper is this build's, which reads its ssh shell into its record. */
export function updateHelperOnce(d: HelperUpdateDeps, did: string, waitMs: number = UPDATE_WAIT_MS, readShell = false): Promise<HelperUpdateResult> {
  const now = running.get(did)
  if (now) return now
  let timer: ReturnType<typeof setTimeout> | undefined
  const bounded = new Promise<HelperUpdateResult>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, code: 'no-answer' }), waitMs)
  })
  const run = Promise.race([
    // A machine list with no update, or one that throws at once, ends as No answer too.
    Promise.resolve().then(() => d.machines.updateHelper(did, (m) => d.bundledSha256(m), readShell)).catch((err: unknown): HelperUpdateResult => {
      d.log(`[remote-helper] ${did.slice(0, 8)}: its helper update stopped (${(err as Error)?.message ?? err})`)
      return { ok: false, code: 'no-answer' }
    }),
    bounded,
  ]).then((r) => {
    // Only a failure after the machine answered is held: an attempt that
    // could not reach it failed at connect, which is cheap to try again, and
    // its next connection (the VPN up a minute later) must try again.
    if (r.ok) failedAt.delete(did)
    else if (!r.unreachable) failedAt.set(did, Date.now())
    if (readShell && r.ok) shellRead.add(did)
    if (r.ok && r.installed) {
      try { d.onInstalled?.(did) } catch { /* the accounts are read at the next Check */ }
    }
    return r
  }).finally(() => {
    if (timer) clearTimeout(timer)
    if (running.get(did) === run) running.delete(did)
  })
  running.set(did, run)
  return run
}

/** Whether an update of machine `did` runs now (for tests and the log). */
export function helperUpdateRunning(did: string): boolean {
  return running.has(did)
}

const sweeps = new Map<string, ReturnType<typeof setTimeout>>()

/** After a session on machine `did` ended: its earlier helper copies are
 *  swept once, a moment later, where its record says one was kept. */
export function sweepEarlierSoon(d: Pick<HelperUpdateDeps, 'machines' | 'log'>, did: string, afterMs: number = SWEEP_AFTER_END_MS): void {
  let m: RemoteMachineRecord | undefined
  try { m = d.machines.get(did) } catch { m = undefined }
  if (!m?.earlierKept || sweeps.has(did)) return
  const t = setTimeout(() => {
    sweeps.delete(did)
    // A machine list that throws at the call (its records do not read) is a
    // rejection here too: a throw in this timer would end the app.
    void Promise.resolve().then(() => d.machines.sweepEarlier(did)).then(
      (r) => { if (r.swept) d.log(`[remote-helper] ${did.slice(0, 8)}: swept its earlier helper copies after a session there ended; ${r.kept} kept`) },
      (err: unknown) => { d.log(`[remote-helper] ${did.slice(0, 8)}: its earlier helper copies were not swept (${(err as Error)?.message ?? err})`) },
    )
  }, afterMs)
  t.unref?.()
  sweeps.set(did, t)
}

/** Tabs whose update failed and that wait for Retry: their next start is it. */
const retryNext = new Set<string>()

/** Whether tab `sessionId`'s start is Retry after its update failed (once):
 *  the user's own press, as Check is (index.ts: signIn.retry, so its ssh may
 *  ask them, and a saved password the machine refused is tried again). */
export function takeRetryPress(sessionId: string): boolean {
  return retryNext.delete(sessionId)
}

/** 2.1.3-beta.38 (the remote cutover): tab `sessionId` started nothing
 *  because its machine's update failed lately (route reason oldHelper), and
 *  says Retry: its next start is that press, which tries the update again. */
export function retryNextStart(sessionId: string): void {
  retryNext.add(sessionId)
}

/** A closed tab is forgotten. */
export function forgetHelperUpdateTab(sessionId: string): void {
  retryNext.delete(sessionId)
}

/** Every timer and run forgotten (tests). */
export function resetHelperUpdates(): void {
  running.clear()
  failedAt.clear()
  shellRead.clear()
  for (const t of sweeps.values()) clearTimeout(t)
  sweeps.clear()
  retryNext.clear()
}

/** A tab's terminal while its machine's helper updates: it shows nothing
 *  (the renderer holds the screen back and says the state), so it has no
 *  data to give, and ends only when killed: by the tab's Restart once the
 *  update is done, or a close. */
export class HelperUpdateWait implements IPty {
  readonly pid = 0
  readonly process = 'ssh'
  handleFlowControl = false
  private exits: Array<(e: { exitCode: number; signal?: number }) => unknown> = []
  private over = false
  constructor(public cols: number, public rows: number) {}
  /** It never shows anything: a listener is held by nothing. */
  get onData(): IEvent<string> { return () => ({ dispose: () => {} }) }
  get onExit(): IEvent<{ exitCode: number; signal?: number }> {
    return (listener) => {
      this.exits.push(listener)
      return { dispose: () => { this.exits = this.exits.filter((l) => l !== listener) } }
    }
  }
  get ended(): boolean { return this.over }
  write(): void { /* nothing runs yet */ }
  resize(cols: number, rows: number): void { this.cols = cols; this.rows = rows }
  clear(): void { /* nothing shown */ }
  pause(): void { /* nothing flows */ }
  resume(): void { /* nothing flows */ }
  kill(): void {
    if (this.over) return
    this.over = true
    for (const l of this.exits.splice(0)) {
      try { l({ exitCode: 0 }) } catch { /* a listener's throw is its own */ }
    }
  }
}

/**
 * Tab `sessionId` waits for machine `m`'s helper update. The renderer hears
 * `updating` now, then `updated` (it restarts the tab) or `failed` (Helper
 * update failed, Retry). 2.1.3-beta.38 (the remote cutover): for every tab;
 * one that had the usual SSH path once took it after a failure.
 */
export function waitForHelperUpdate(win: NoticeWindow, d: HelperUpdateDeps, sessionId: string, m: RemoteMachineRecord, opts: { cols: number; rows: number; readShell?: boolean }): HelperUpdateWait {
  const wait = new HelperUpdateWait(opts.cols, opts.rows)
  const send = (n: HelperUpdateNotice): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.REMOTE_HELPER_UPDATE, n)
  }
  const reading = opts.readShell === true
  d.log(`[remote-helper] ${sessionId}: waits while ${reading ? 'the Check of' : 'the session helper on'} ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)}) ${reading ? 'reads its ssh shell (the tab\'s post-connect command needs it)' : 'is updated to this build\'s'}`)
  send({ sessionId, state: 'updating' })
  void updateHelperOnce(d, m.did, UPDATE_WAIT_MS, opts.readShell === true).then((r) => {
    if (wait.ended) return
    if (r.ok) {
      d.log(`[remote-helper] ${sessionId}: ${reading ? 'the Check there read its ssh shell' : 'the session helper there is this build\'s now'}; the tab starts again`)
      send({ sessionId, state: 'updated' })
      return
    }
    const why = r.unreachable ? 'not reachable' : r.code ?? r.data ?? 'no reason read'
    d.log(`[remote-helper] ${sessionId}: the ${reading ? 'Check' : 'helper update'} there failed (${why}); the tab waits for Retry`)
    retryNext.add(sessionId)
    send({ sessionId, state: 'failed', ...(r.code ? { code: r.code } : {}), ...(r.data ? { data: r.data } : {}), ...(r.unreachable ? { unreachable: true as const } : {}) })
  })
  return wait
}
