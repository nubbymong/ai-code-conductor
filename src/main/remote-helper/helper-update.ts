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
 *
 * 2.1.3-beta.42 (lane REACH41, PR 4): a tab its machine keeps whose update did
 * not reach the machine does not say Helper update failed with Retry (a press
 * for a machine that was only out of reach): it waits for the machine on the
 * one owner of the tries (reach.ts), as every kept tab does (it stands
 * waiting, and a press goes on now). When the machine answers, the machine
 * is updated once (one Check and install; each waiting tab's update after it,
 * updateHelperOnce in its turn, finds this build's helper there), and the
 * window hears 'updated' with attachOnly: the start that follows only attaches, since the
 * user did not watch it start, and a launch is the tab's own Restart. A failed
 * update the machine answered keeps Retry; a tab that is not kept keeps the
 * failure and its Retry as before; the first round (the machine reached at
 * once) is the user's own start, unless the spawn itself was attach-only (a
 * card press, a Re-attach), which stays so.
 */
import type { IEvent, IPty } from 'node-pty'
import { IPC } from '../../shared/ipc-channels'
import type { HelperUpdateNotice } from '../../shared/helper-update'
import type { HelperUpdateResult, RemoteMachineRecord, RemoteMachines } from './machines'
import { ReachLeft, type Reach, type ReachFailure } from './reach'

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

/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): what a tab its machine keeps needs of main to wait for its machine on the owner of the tries
 * (index.ts makes it for a marked tab on the machine itself; none for any other tab, which keeps today's failure and its Retry).
 */
export interface UpdateOwner {
  reach: Reach
  /** The helper's session id of the tab (what the machine's list names it by). */
  sid: string
  /** The tab stands waiting for its machine (for the window's words and Statuses), or no more. */
  stand(s: 'waiting' | null): void
  /** The header dot: the machine was not reached (red), or no more. */
  dot?(how: 'unreached' | null): void
}

/** An update whose own ssh did not reach the machine, as the owner's attempt reads it: the machine was lost again. */
class UpdateNotReached extends Error {
  constructor() { super('the machine was not reached by the helper update'); this.name = 'UpdateNotReached' }
}

/** What the owner ends a wait with where it asks for a reason this wait does not use (it is settled by an answer, and it stays at a final one). */
class UpdateStopped extends Error {
  constructor(why: string) { super(why); this.name = 'UpdateStopped' }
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
  /** 2.1.3-beta.42 (REACH41 PR 4): what to do when the tab is closed or restarted while its update waits on the owner of the tries (it leaves the wait). */
  readonly ends: Array<() => void> = []
  /** 2.1.3-beta.42 (REACH41 PR 4): the machine this tab's update waits for on the owner of the tries, while it waits: a press on the tab (index.ts pressRemoteTab) goes on with it. */
  waitDid: string | undefined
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
    for (const end of this.ends.splice(0)) {
      try { end() } catch { /* the owner's own */ }
    }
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
 *
 * 2.1.3-beta.42 (lane REACH41, PR 4): with `owner` (a tab its machine keeps), an
 * update that did not reach the machine is not a failure: the tab waits for the
 * machine on the owner of the tries ('waiting'), the update runs when the machine
 * answers, and 'updated' carries attachOnly (the start that follows only attaches).
 * `attachOnly`: the spawn that asked for this wait was itself attach-only (a card
 * press, a Re-attach), so 'updated' carries it whenever it comes.
 */
export function waitForHelperUpdate(win: NoticeWindow, d: HelperUpdateDeps, sessionId: string, m: RemoteMachineRecord, opts: { cols: number; rows: number; readShell?: boolean; owner?: UpdateOwner; attachOnly?: boolean }): HelperUpdateWait {
  const wait = new HelperUpdateWait(opts.cols, opts.rows)
  const send = (n: HelperUpdateNotice): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.REMOTE_HELPER_UPDATE, n)
  }
  const reading = opts.readShell === true
  /** The update passed: the tab starts again. `carried`: the start that follows is no longer the one the user watched (it waited), so it only attaches. */
  const updated = (carried: boolean): void => {
    d.log(`[remote-helper] ${sessionId}: ${reading ? 'the Check there read its ssh shell' : 'the session helper there is this build\'s now'}; the tab starts again${carried || opts.attachOnly === true ? ', and only attaches' : ''}`)
    send({ sessionId, state: 'updated', ...(carried || opts.attachOnly === true ? { attachOnly: true as const } : {}) })
  }
  /** The machine answered and the update did not pass (or it could not be reached for a tab that does not wait): the tab waits for Retry. */
  const failed = (r: Extract<HelperUpdateResult, { ok: false }>): void => {
    const why = r.unreachable ? 'not reachable' : r.code ?? r.data ?? 'no reason read'
    d.log(`[remote-helper] ${sessionId}: the ${reading ? 'Check' : 'helper update'} there failed (${why}); the tab waits for Retry`)
    retryNext.add(sessionId)
    send({ sessionId, state: 'failed', ...(r.code ? { code: r.code } : {}), ...(r.data ? { data: r.data } : {}), ...(r.unreachable ? { unreachable: true as const } : {}) })
  }
  /** A tab its machine keeps, whose update did not reach it: waits on the owner of the tries, then updates and only attaches. */
  const waitOnOwner = async (o: UpdateOwner): Promise<void> => {
    d.log(`[remote-helper] ${sessionId}: the helper update did not reach ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)}); the tab waits for the machine, and updates and only attaches when it answers`)
    wait.waitDid = m.did
    o.stand('waiting')
    o.dot?.('unreached')
    let over = false
    const stop = (): void => {
      if (over) return
      over = true
      wait.waitDid = undefined
      o.stand(null)
      o.dot?.(null)
    }
    // Closed or restarted while it waits: it leaves the wait at once, and nothing more is tried or said.
    wait.ends.push(() => { stop(); o.reach.leave(sessionId) })
    send({ sessionId, state: 'waiting' })
    let r: HelperUpdateResult
    try {
      r = await o.reach.wait<HelperUpdateResult>({
        id: sessionId,
        did: m.did,
        kept: true,
        // Settled by any answer of the machine (a list, or a helper that does not run: what an update mends), never by its list.
        byAnswer: true,
        sid: o.sid,
        launchedAt: () => 0,
        attempt: async () => {
          // The ask to read the machine's ssh shell is made again at each attempt: a Check of a tab before this one that passed read it for all
          // (shellReadThisRun), so ten tabs waiting on one machine make one full Check and nine short ones, not ten full ones in a row.
          const got = await updateHelperOnce(d, m.did, UPDATE_WAIT_MS, reading && !shellReadThisRun(m.did))
          if (!got.ok && got.unreachable) throw new UpdateNotReached()
          return got
        },
        // How far ssh got is not told: the update's answer says only that the machine was not reached (HelperUpdateResult.unreachable carries no
        // reach state), so it reads as lost, with no detail word, until the owner's own looks say more.
        classify: (err): ReachFailure => (err instanceof UpdateNotReached ? { kind: 'machine', how: 'lost' } : { kind: 'attach' }),
        gone: () => new UpdateStopped('its machine does not hold the tab\'s session'),
        final: (how, cause) => (cause instanceof Error ? cause : new UpdateStopped(`it stopped the tries (${how})`)),
        // A final answer (a refused sign-in, a changed host key) parks the wait: Needs Check, and a press goes on from there.
        stays: true,
      })
    } catch (err) {
      stop()
      // Closed or restarted (ReachLeft, said by the tab's own kill), replaced by a newer start, or the app quitting: nothing to say.
      if (wait.ended || !(err instanceof ReachLeft) || !err.removed) return
      // Its machine was removed while it waited: there is nothing to wait for; Retry starts the tab again, which says so.
      failed({ ok: false, unreachable: true })
      return
    }
    stop()
    if (wait.ended) return
    if (r.ok) updated(true)
    else failed(r)
  }
  d.log(`[remote-helper] ${sessionId}: waits while ${reading ? 'the Check of' : 'the session helper on'} ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)}) ${reading ? 'reads its ssh shell (the tab\'s post-connect command needs it)' : 'is updated to this build\'s'}`)
  send({ sessionId, state: 'updating' })
  void updateHelperOnce(d, m.did, UPDATE_WAIT_MS, reading).then((r) => {
    if (wait.ended) return
    if (r.ok) { updated(false); return }
    if (opts.owner && r.unreachable) { void waitOnOwner(opts.owner); return }
    failed(r)
  })
  return wait
}
