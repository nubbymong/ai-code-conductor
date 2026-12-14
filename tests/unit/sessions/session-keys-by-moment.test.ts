/**
 * S2.10 (beta.38): a session's keys and its tab's open mark, by moment, as today's code keeps them. Written by hand from
 * the code at the lane's base and green there before any source line of the step: the step takes the session's scope
 * object away (a mark on the record says whether the session's keys are open) and renames the doors that open, close
 * and mark them, and no answer here may change with it.
 *
 * Only the cells no other test pins are here (the lane's CONTEXT.d fragment names the test that pins each other cell:
 * holes.test.ts H1 and H2, session-directory.test.ts, tab-account-by-moment.test.ts, holds-by-moment.test.ts). Read at
 * each moment, as each applies: whether the directory knows the id as an open tab (isOpenTab), the keys its table holds
 * (heldKeys), whether a take claims the key and claims it before it acquires (takeKey), and the line a killed process
 * that never ends writes (process-gone.ts), with and without holdings under the session's end rows.
 *
 * Each moment is the directory's own calls, made in the order pty-manager.ts makes them (named at each helper below):
 * the real session directory, the real release table and the real process-gone point, with the process table's answer
 * and the main log stood in. Nothing is started. Names no provider.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ warns: [] as string[], alive: true }))
vi.mock('../../../src/main/process-alive', () => ({ processGone: () => !h.alive }))
vi.mock('../../../src/main/debug-logger', () => ({
  logWarn: (...a: unknown[]) => { h.warns.push(a.map(String).join(' ')) },
  logError: () => {}, logInfo: () => {}, logDebug: () => {},
}))

const dir = await import('../../../src/main/sessions/session-directory')
const { openScopes, releaseSessionScope, releaseTabScope } = dir
const { createScope, hold } = await import('../../../src/main/sessions/release-table')
const gone = await import('../../../src/main/sessions/process-gone')
const { armSessionExit, confirmEndAtGrace, EXIT_GRACE_MS, GONE_RECHECK_MS, GONE_RECHECKS } = gone

type Key = Parameters<typeof dir.takeKey>[1]
const win = { webContents: { send() {} }, isDestroyed: () => false } as never
let nextPid = 8_100_001
let n = 0
const fresh = (tag: string): string => `keys-${++n}-${tag}`
/** A process stand-in: its exit listeners, called by exit(). */
function proc(): { handle: never; exit(code?: number): void } {
  const cbs: Array<(e: { exitCode: number }) => void> = []
  const handle = { pid: nextPid++, onExit: (cb: (e: { exitCode: number }) => void) => { cbs.push(cb); return { dispose() {} } }, kill() {} }
  return { handle: handle as never, exit: (code = 0) => { for (const cb of [...cbs]) cb({ exitCode: code }) } }
}

/** pty-manager.ts spawnPtyResolved, its first lines: its own kill (killPty, whose cleanup's launchProvider row ends in
 *  setLaunchProvider(id, null), which settles the record), then the session's keys opened before it acquires anything. */
function spawnFirstLines(id: string): void {
  dir.setLaunchProvider(id, null)
  openScopes(id, createScope)
}
/** The adoption: adoptRun, its exit point armed (armSessionExit: the session's end, finishSession below, at its exit),
 *  then the open again. */
function adopt(id: string): { run: ReturnType<typeof dir.adoptRun>; exit(code?: number): void } {
  const p = proc()
  const run = dir.adoptRun(id, { ptyProcess: p.handle, window: win, agent: null, appStartedCli: false })
  armSessionExit(run, () => sessionEnd(id))
  openScopes(id, createScope)
  return { run, exit: p.exit }
}
/** endRun's kill row (the run is ending; its grace armed), then the cleanup's launchProvider row. */
function kill(id: string): void {
  const run = dir.currentRun(id)
  dir.dropRun(id, 'ending')
  if (run) confirmEndAtGrace(run)
  dir.setLaunchProvider(id, null)
}
/** finishSession: its sessionRun row, the cleanup walked again (launchProvider), its sessionScope row. */
function sessionEnd(id: string): void {
  dir.dropRun(id, 'ended')
  dir.setLaunchProvider(id, null)
  releaseSessionScope(id)
}
/** closeTab: its closeRun row (the run's end as a close), then its tabScope row. */
function close(id: string): void {
  kill(id)
  releaseTabScope(id)
}
/** A take of `key`: whether it was in the key table when its acquisition ran (claimed first), and after. */
function take(id: string, key: Key): { claimedFirst: boolean; held: boolean } {
  let claimedFirst = false
  const value = dir.takeKey(id, key, () => { claimedFirst = dir.heldKeys(id).includes(key); return 'acquired' }, () => {})
  expect(value, 'the acquisition\'s value').toBe('acquired')
  return { claimedFirst, held: dir.heldKeys(id).includes(key) }
}
const CLAIMED = { claimedFirst: true, held: true }
const UNCLAIMED = { claimedFirst: false, held: false }

afterEach(() => {
  vi.useRealTimers()
  h.alive = true
})

describe('by moment: the open mark, the keys, and whether a take claims', () => {
  it('M1, before the tab\'s first spawn: no record, no open tab, no key; a take acquires unclaimed and makes no record', () => {
    const id = fresh('m1')
    expect(dir.session(id)).toBeUndefined()
    expect(dir.isOpenTab(id)).toBe(false)
    expect(dir.heldKeys(id)).toEqual([])
    expect(take(id, 'binderRun')).toEqual(UNCLAIMED)
    expect(dir.session(id), 'a take makes no record').toBeUndefined()
  })

  it('M2, inside a spawn before its adoption: an open tab, nothing claimed yet', () => {
    const id = fresh('m2')
    spawnFirstLines(id)
    expect(dir.isOpenTab(id)).toBe(true)
    expect(dir.heldKeys(id)).toEqual([])
  })

  it('M3, after the adoption: an open tab; a take claims for the run itself', () => {
    const id = fresh('m3')
    spawnFirstLines(id)
    const { run } = adopt(id)
    expect(dir.isOpenTab(id)).toBe(true)
    expect(take(id, 'accountWatch')).toEqual(CLAIMED)
    expect(dir.keysHeldBy(run)).toEqual(['accountWatch'])
  })

  it('M4, after a kill and before the exit, with no newer spawn: still an open tab, the run\'s keys stay', () => {
    const id = fresh('m4')
    spawnFirstLines(id)
    const { run } = adopt(id)
    take(id, 'binderRun')
    kill(id)
    expect(dir.isOpenTab(id), 'the ending run keeps the record').toBe(true)
    expect(dir.heldKeys(id)).toEqual(['binderRun'])
    expect(dir.keysHeldBy(run)).toEqual(['binderRun'])
  })

  it('M5, after the session\'s end and before the next spawn: with nothing to keep it, no record; a take acquires unclaimed', () => {
    const id = fresh('m5')
    spawnFirstLines(id)
    const { exit } = adopt(id)
    take(id, 'binderRun')
    kill(id)
    exit(0)
    expect(dir.session(id), 'the session\'s end let go of the record').toBeUndefined()
    expect(dir.isOpenTab(id)).toBe(false)
    expect(dir.heldKeys(id)).toEqual([])
    expect(take(id, 'binderRun')).toEqual(UNCLAIMED)
  })

  it('M5, a tab whose account keeps its record: still an open tab, its keys closed: a take acquires unclaimed', () => {
    const id = fresh('m5-account')
    spawnFirstLines(id)
    const { exit } = adopt(id)
    dir.setAccount(id, { provider: 'stand-in' as never, id: 'acct-m5' })
    take(id, 'accountCapture')
    kill(id)
    exit(0)
    expect(dir.session(id), 'the account keeps the record').toBeDefined()
    expect(dir.isOpenTab(id), 'no close: still an open tab').toBe(true)
    expect(dir.heldKeys(id)).toEqual([])
    expect(take(id, 'accountCapture')).toEqual(UNCLAIMED)
    releaseTabScope(id)
    expect(dir.session(id)).toBeUndefined()
  })

  it('M6, a spawn that fails before its adoption with no process started: its claim goes; the record its first lines made stays, an open tab whose keys are open', () => {
    const id = fresh('m6')
    spawnFirstLines(id)
    take(id, 'launchFiles')
    dir.dropSpawnClaims(id)
    expect(dir.heldKeys(id), 'the failed spawn\'s claim left the table').toEqual([])
    expect(dir.isOpenTab(id), 'nothing settled the record').toBe(true)
    expect(take(id, 'launchFiles'), 'its keys are still open').toEqual(CLAIMED)
    close(id)
    expect(dir.session(id), 'the tab\'s close lets go of it').toBeUndefined()
  })

  it('M6, a spawn that fails before its adoption after its process started: its claim goes, then its cleanup walk settles the record', () => {
    const id = fresh('m6-started')
    spawnFirstLines(id)
    take(id, 'launchFiles')
    dir.dropSpawnClaims(id)
    dir.setLaunchProvider(id, null) // spawnPtyResolved's catch: walkCleanup, whose launchProvider row settles
    expect(dir.session(id)).toBeUndefined()
    expect(dir.isOpenTab(id)).toBe(false)
    expect(take(id, 'launchFiles')).toEqual(UNCLAIMED)
  })

  it('M7, a fresh tab\'s start deferred and pending: an open tab (the pending start\'s record) whose keys are not open: a take acquires unclaimed', () => {
    const id = fresh('m7')
    dir.setPendingStart(id, { seq: dir.spawnSeq(id), cancel: () => dir.clearPendingStart(id), window: win })
    expect(dir.isOpenTab(id)).toBe(true)
    expect(dir.heldKeys(id)).toEqual([])
    expect(take(id, 'binderRun')).toEqual(UNCLAIMED)
    dir.dropSpawnClaims(id)
    expect(dir.pendingStart(id)?.seq, 'the pending start keeps its identity').toBe(1)
    dir.pendingStart(id)?.cancel()
    expect(dir.session(id)).toBeUndefined()
  })

  it('M7, a Restart\'s start deferred and pending: the session\'s keys stay open; a take claims for the pending start, a newer holder than the killed run', () => {
    const id = fresh('m7-restart')
    spawnFirstLines(id)
    const { run } = adopt(id)
    take(id, 'binderRun')
    kill(id)
    dir.setPendingStart(id, { seq: dir.spawnSeq(id), cancel: () => dir.clearPendingStart(id), window: win })
    expect(dir.isOpenTab(id)).toBe(true)
    expect(take(id, 'accountWatch')).toEqual(CLAIMED)
    expect(dir.keyHeldByNewer(run, 'accountWatch'), 'the pending start\'s claim').toBe(true)
    expect(dir.keyHeldByNewer(run, 'binderRun'), 'the killed run\'s own').toBe(false)
  })

  it('M8, the tab closed while its run still ends: no open tab, yet its session\'s keys are open until its end: a take claims', () => {
    const id = fresh('m8')
    spawnFirstLines(id)
    const { run, exit } = adopt(id)
    take(id, 'binderRun')
    close(id)
    expect(dir.session(id), 'the ending run keeps the record').toBeDefined()
    expect(dir.isOpenTab(id)).toBe(false)
    expect(dir.heldKeys(id)).toEqual(['binderRun'])
    expect(take(id, 'accountWatch')).toEqual(CLAIMED)
    expect(dir.keyHeldByNewer(run, 'accountWatch'), 'claimed for an identity no spawn has yet').toBe(true)
    exit(0)
    expect(dir.session(id), 'its session\'s end lets go of the record').toBeUndefined()
    expect(dir.isOpenTab(id)).toBe(false)
    expect(take(id, 'binderRun')).toEqual(UNCLAIMED)
  })

  it('M8, after the close, a spawn opens the tab again: an open tab whose keys are open', () => {
    const id = fresh('m8-again')
    spawnFirstLines(id)
    const { exit } = adopt(id)
    dir.setAccount(id, { provider: 'stand-in' as never, id: 'acct-m8' })
    close(id)
    expect(dir.isOpenTab(id)).toBe(false)
    expect(dir.accountOf(id), 'the close let go of the account').toBeNull()
    spawnFirstLines(id)
    expect(dir.isOpenTab(id), 'opened again').toBe(true)
    expect(take(id, 'launchFiles')).toEqual(CLAIMED)
    exit(0)
  })

  it('M9, a session served while its tab is not shown: what it holds makes no record; no open tab, no key; a take acquires unclaimed', () => {
    const id = fresh('m9')
    hold(id, 'backgroundContext', RELEASES.backgroundContext)
    expect(dir.session(id)).toBeUndefined()
    expect(dir.isOpenTab(id)).toBe(false)
    expect(dir.heldKeys(id)).toEqual([])
    expect(take(id, 'gatewayToken')).toEqual(UNCLAIMED)
    expect(dir.session(id)).toBeUndefined()
  })
})

/** One release per held row, the same function at every hold (a second is logged and not kept). */
const RELEASES = { pastes: () => {}, effort: () => {}, browserView: () => {}, backgroundContext: () => {} } as const

describe('the line a killed process that never ends writes (process-gone.ts), by what its session\'s end would let go of', () => {
  const waitOut = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(EXIT_GRACE_MS + GONE_RECHECK_MS * (GONE_RECHECKS + 1)) }
  const lineOf = (pid: number): string[] => h.warns.filter((l) => l.includes(`process ${pid} `))

  it('its session\'s end waits on it, its keys open, nothing held: in its scope nothing', async () => {
    const id = fresh('line-nothing')
    spawnFirstLines(id)
    const { run } = adopt(id)
    take(id, 'binderRun')
    vi.useFakeTimers()
    kill(id)
    await waitOut()
    const lines = lineOf(run.ptyProcess.pid)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('the session\'s end waits for it, held until then: keys binderRun; in its scope nothing')
  })

  it('the same, holding under rows of the session\'s end and of the close: in its scope the session end\'s, in the table\'s order, never the close\'s', async () => {
    const id = fresh('line-held')
    spawnFirstLines(id)
    const { run } = adopt(id)
    hold(id, 'effort', RELEASES.effort)
    hold(id, 'browserView', RELEASES.browserView)
    hold(id, 'pastes', RELEASES.pastes)
    vi.useFakeTimers()
    kill(id)
    await waitOut()
    const lines = lineOf(run.ptyProcess.pid)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('held until then: keys none; in its scope pastes, effort')
  })

  it('a session whose keys were never opened (a run adopted with no open), holding under a session end\'s row: in its scope nothing', async () => {
    const id = fresh('line-closed')
    const p = proc()
    const run = dir.adoptRun(id, { ptyProcess: p.handle, window: win, agent: null, appStartedCli: false })
    armSessionExit(run, () => sessionEnd(id))
    hold(id, 'effort', RELEASES.effort)
    vi.useFakeTimers()
    kill(id)
    await waitOut()
    const lines = lineOf(run.ptyProcess.pid)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('held until then: keys none; in its scope nothing')
  })
})
