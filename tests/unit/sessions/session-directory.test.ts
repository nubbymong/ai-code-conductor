/**
 * beta.34 S2.2 (planning #307 phase 3): the session directory on its own. One
 * record per tab id for its identity and liveness; a record exists only while
 * it holds something; a run is current only while it is its record's run.
 *
 * What pty-manager.ts does with it (a stale exit, an exit with a pending
 * start, a parked session end, two pending starts in a row, the liveness pins)
 * is in tests/unit/sessions/session-liveness.test.ts, which drives the real
 * pty-manager; the teardown ledger (teardown-ledger.test.ts) reads its facts
 * after every ending.
 */
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import * as dir from '../../../src/main/sessions/session-directory'
import * as releaseTable from '../../../src/main/sessions/release-table'
import { PROVIDER_IDS } from '../../../src/shared/providers'

let n = 0
const fresh = (): string => `dir-test-${++n}`
const proc = (pid: number) => ({ pid }) as never
const win = {} as never
const start = (over: Record<string, unknown> = {}) => ({ seq: 0, cancel: () => {}, window: win, ...over }) as never

describe('a record exists only while it holds something', () => {
  it('opens with its first fact and goes with its last', () => {
    const id = fresh()
    expect(dir.session(id)).toBeUndefined()
    dir.setSessionLive(id, true)
    const record = dir.session(id)
    expect(record?.id).toBe(id)
    const run = dir.adoptRun(id, { ptyProcess: proc(1), window: win, agent: null, appStartedCli: false })
    expect(dir.session(id), 'one record for the tab').toBe(record)
    dir.dropRun(id, 'ending')
    expect(dir.session(id), 'still live: kept').toBe(record)
    dir.setSessionLive(id, false)
    expect(dir.session(id), 'its killed run has not reported its exit: kept (plan 2.1)').toBe(record)
    dir.runGone(run)
    expect(dir.session(id), 'nothing held: gone').toBeUndefined()
  })

  it('each of the five facts keeps a record on its own', () => {
    const facts: Array<(id: string) => void> = [
      (id) => dir.setSessionLive(id, true),
      (id) => dir.setPendingStart(id, start()),
      (id) => { dir.adoptRun(id, { ptyProcess: proc(2), window: win, agent: null, appStartedCli: false }) },
      (id) => dir.markRestart(id, 512),
      (id) => dir.setLaunchProvider(id, 'claude' as never),
    ]
    const clears: Array<(id: string) => void> = [
      (id) => dir.setSessionLive(id, false),
      (id) => dir.clearPendingStart(id),
      (id) => dir.dropRun(id, 'ended'),
      (id) => { dir.takeRestart(id) },
      (id) => dir.setLaunchProvider(id, null),
    ]
    facts.forEach((hold, i) => {
      const id = fresh()
      hold(id)
      expect(dir.session(id), `fact ${i} keeps the record`).toBeDefined()
      clears[i](id)
      expect(dir.session(id), `fact ${i} let go: the record goes`).toBeUndefined()
    })
  })

  it('clearing what a record does not hold makes none', () => {
    const id = fresh()
    dir.setSessionLive(id, false)
    dir.clearPendingStart(id)
    dir.dropRun(id, 'ending')
    expect(dir.takeRestart(id)).toBe(false)
    dir.setLaunchProvider(id, null)
    expect(dir.session(id)).toBeUndefined()
  })
})

describe('the run: adopt, current, replaced, dropped', () => {
  it('an adopted run is current, and its record\'s run; a newer one replaces it', () => {
    const id = fresh()
    const a = dir.adoptRun(id, { ptyProcess: proc(10), window: win, agent: 'claude' as never, appStartedCli: true })
    expect(dir.isCurrent(a)).toBe(true)
    expect(dir.currentRun(id)).toBe(a)
    expect(a.phase).toBe('live')
    expect(dir.isLiveOrStarting(id)).toBe(true)
    const b = dir.adoptRun(id, { ptyProcess: proc(11), window: win, agent: null, appStartedCli: false })
    expect(dir.isCurrent(a), 'replaced').toBe(false)
    expect(a.phase, 'replaced in place, with no kill: ending, as a killed run').toBe('ending')
    expect(dir.isCurrent(b)).toBe(true)
    expect(b.phase).toBe('live')
    expect(dir.isCurrent(null)).toBe(false)
    expect(dir.isCurrent(undefined)).toBe(false)
    dir.dropRun(id, 'ended')
  })

  it('a dropped run is current no more and says why: ending (a kill, a write error\'s too since S2.6 H4), ended (the session ended)', () => {
    for (const phase of ['ending', 'ended'] as const) {
      const id = fresh()
      const run = dir.adoptRun(id, { ptyProcess: proc(20), window: win, agent: null, appStartedCli: false })
      dir.dropRun(id, phase)
      expect(dir.isCurrent(run)).toBe(false)
      expect(run.phase).toBe(phase)
      expect(dir.currentRun(id)).toBeNull()
    }
  })

  it('a run of a record that went is never current again, also when the id opens a new record', () => {
    const id = fresh()
    const old = dir.adoptRun(id, { ptyProcess: proc(30), window: win, agent: null, appStartedCli: false })
    dir.dropRun(id, 'ended')
    expect(dir.session(id)).toBeUndefined()
    const next = dir.adoptRun(id, { ptyProcess: proc(31), window: win, agent: null, appStartedCli: false })
    expect(dir.isCurrent(old)).toBe(false)
    expect(dir.isCurrent(next)).toBe(true)
    expect(next.session).not.toBe(old.session)
    dir.dropRun(id, 'ended')
  })

  it('runs, running ids and the read-only view by id agree', () => {
    const ids = [fresh(), fresh()]
    const made = ids.map((id, i) => dir.adoptRun(id, { ptyProcess: proc(40 + i), window: win, agent: null, appStartedCli: false }))
    for (const [i, id] of ids.entries()) {
      expect(dir.currentRuns()).toContain(made[i])
      expect(dir.runningIds()).toContain(id)
      expect(dir.runsById.get(id)).toBe(made[i])
      expect(dir.runsById.has(id)).toBe(true)
      expect(dir.runsById.get(id)?.ptyProcess).toBe(made[i].ptyProcess)
    }
    expect(dir.runsById.size).toBe(dir.currentRuns().length)
    expect([...dir.runsById.keys()]).toEqual(dir.runningIds())
    expect([...dir.runsById.values()]).toEqual(dir.currentRuns())
    expect([...dir.runsById].map(([id]) => id)).toEqual(dir.runningIds())
    const seen: string[] = []
    dir.runsById.forEach((_run, id) => { seen.push(id) })
    expect(seen).toEqual(dir.runningIds())
    for (const id of ids) dir.dropRun(id, 'ending')
    for (const id of ids) expect(dir.runsById.get(id)).toBeUndefined()
  })
})

describe('the order runs and pending starts are listed in: the old maps\' own', () => {
  // getActivePtySessionIds, killAllPty and gracefulExitAllPty listed the ids in the maps' order: a key kept its place
  // when it was set again, and went last when it had been deleted first.
  const only = (ids: string[], list: string[]): string[] => list.filter((id) => ids.includes(id))
  const adopt = (id: string): void => { dir.adoptRun(id, { ptyProcess: proc(70), window: win, agent: null, appStartedCli: false }) }

  it('a run replaced in place keeps its place; one dropped and adopted again goes last', () => {
    const [a, b, c] = [fresh(), fresh(), fresh()]
    for (const id of [a, b, c]) adopt(id)
    adopt(a)
    expect(only([a, b, c], dir.runningIds()), 'replaced in place').toEqual([a, b, c])
    dir.dropRun(a, 'ending')
    adopt(a)
    expect(only([a, b, c], dir.runningIds()), 'dropped, then adopted').toEqual([b, c, a])
    expect(only([a, b, c], [...dir.runsById.keys()])).toEqual([b, c, a])
    for (const id of [a, b, c]) dir.dropRun(id, 'ended')
  })

  it('a pending start set again keeps its place; one cleared and set again goes last, its record kept or not', () => {
    const [a, b] = [fresh(), fresh()]
    dir.setSessionLive(a, true) // the record stays across the clear: only the start's own order can put it last
    dir.setPendingStart(a, start())
    dir.setPendingStart(b, start())
    dir.setPendingStart(a, start())
    expect(only([a, b], dir.pendingStarts().map(([id]) => id))).toEqual([a, b])
    dir.clearPendingStart(a)
    dir.setPendingStart(a, start())
    expect(only([a, b], dir.pendingStarts().map(([id]) => id))).toEqual([b, a])
    for (const id of [a, b]) dir.clearPendingStart(id)
    dir.setSessionLive(a, false)
  })

  it('a record kept by another fact does not keep its run\'s place', () => {
    const [a, b] = [fresh(), fresh()]
    dir.setSessionLive(a, true)
    adopt(b)
    adopt(a)
    expect(only([a, b], dir.runningIds()), 'listed by when the run was held, not when the record opened').toEqual([b, a])
    for (const id of [a, b]) dir.dropRun(id, 'ended')
    dir.setSessionLive(a, false)
  })
})

describe('the pending start', () => {
  it('pending, superseded only by its own clear, live-or-starting while it waits', () => {
    const id = fresh()
    const first = start()
    dir.setPendingStart(id, first)
    expect(dir.pendingStart(id)).toBe(first)
    expect(dir.isLiveOrStarting(id)).toBe(true)
    expect(dir.isLive(id), 'a pending start is not live').toBe(false)
    expect(dir.pendingStarts()).toContainEqual([id, first])
    const second = start()
    dir.setPendingStart(id, second)
    dir.clearPendingStart(id, first)
    expect(dir.pendingStart(id), 'a superseded start\'s own clear leaves the newer one').toBe(second)
    dir.clearPendingStart(id)
    expect(dir.pendingStart(id)).toBeUndefined()
    expect(dir.isLiveOrStarting(id)).toBe(false)
  })

  it('its parked session end can be set on it after it was registered (the first one is kept by its caller): data, the run and its exit code', () => {
    const id = fresh()
    dir.setPendingStart(id, start())
    const run = dir.adoptRun(fresh(), { ptyProcess: proc(59), window: win, agent: null, appStartedCli: false })
    const end = { run, exitCode: 3 }
    dir.pendingStart(id)!.parkedEnd = end
    expect(dir.pendingStart(id)?.parkedEnd).toBe(end)
    expect(Object.keys(end)).toEqual(['run', 'exitCode'])
    dir.clearPendingStart(id)
  })
})

describe('the run\'s input (plan S2.4)', () => {
  const fields = (pid: number) => ({ ptyProcess: proc(pid), window: win, agent: null, appStartedCli: false })
  const FRESH = { pending: [], lastSubmit: null }

  it('a run is adopted with its own input: the launch line\'s hold only when asked, nothing held, no submitted write', () => {
    expect(dir.adoptRun(fresh(), fields(30), true).input).toEqual({ launchPending: true, ...FRESH })
    expect(dir.adoptRun(fresh(), fields(31)).input, 'no hold unless asked').toEqual({ launchPending: false, ...FRESH })
  })

  it('a newer run of the tab starts with its own, and the one it replaced lets go of its input', () => {
    const id = fresh()
    const a = dir.adoptRun(id, fields(32), true)
    a.input.pending.push('held\r')
    a.input.lastSubmit = { data: 'held\r', at: 1 }
    const b = dir.adoptRun(id, fields(33), true)
    expect(b.input).toEqual({ launchPending: true, ...FRESH })
    expect(b.input).not.toBe(a.input)
    expect(dir.currentRun(id)?.input).toBe(b.input)
    // Review round 1 (MINOR): a run that is no longer its tab's keeps nothing: the last line the user submitted must
    // not stay in memory behind a run whose exit may never be reported.
    expect(a.input, 'the replaced run\'s, emptied').toEqual({ launchPending: false, ...FRESH })
  })

  it('a dropped run takes its input along and lets it go: the tab has none until its next run, which starts fresh', () => {
    for (const phase of ['ending', 'ended'] as const) {
      const id = fresh()
      const a = dir.adoptRun(id, fields(34), true)
      a.input.pending.push('held\r')
      a.input.lastSubmit = { data: 'held\r', at: 1 }
      dir.dropRun(id, phase)
      expect(dir.currentRun(id)?.input, phase).toBeUndefined()
      expect(a.input, `${phase}: the dropped run's own, emptied`).toEqual({ launchPending: false, ...FRESH })
      expect(dir.adoptRun(id, fields(35)).input, `${phase}: the next run`).toEqual({ launchPending: false, ...FRESH })
    }
  })

  it('a pending start holds no writes (plan 1.5 H6: a write to a tab with no process is dropped): its fields are these five (S2.6 H1 added its seq)', () => {
    const text = readFileSync(resolve(__dirname, '..', '..', '..', 'src', 'main', 'sessions', 'session-directory.ts'), 'utf8').replace(/\r\n/g, '\n')
    const body = /export interface PendingStart \{\n([\s\S]*?)\n\}/.exec(text)?.[1] ?? ''
    const names = [...body.matchAll(/^ {2}(?:readonly )?(\w+)\??:/gm)].map((m) => m[1])
    expect(names).toEqual(['seq', 'cancel', 'parkedEnd', 'window', 'agent'])
  })
})

describe('the Restart mark', () => {
  it('taken once; marked again it is the newest; past the bound the oldest go', () => {
    const ids = [fresh(), fresh(), fresh(), fresh()]
    for (const id of ids.slice(0, 3)) dir.markRestart(id, 3)
    // Marked again: the newest, so the first to go past the bound is the second.
    dir.markRestart(ids[0], 3)
    dir.markRestart(ids[3], 3)
    expect(ids.map((id) => dir.restartPending(id))).toEqual([true, false, true, true])
    expect(dir.takeRestart(ids[2])).toBe(true)
    expect(dir.takeRestart(ids[2]), 'taken once').toBe(false)
    for (const id of ids) dir.takeRestart(id)
    for (const id of ids) expect(dir.session(id)).toBeUndefined()
  })
})

describe('the live mark and the launch\'s provider', () => {
  it('the live mark is its own fact: kept with no run, and not set by a run', () => {
    const id = fresh()
    dir.adoptRun(id, { ptyProcess: proc(50), window: win, agent: null, appStartedCli: false })
    expect(dir.isLive(id), 'adopting a run sets no live mark').toBe(false)
    dir.setSessionLive(id, true)
    dir.dropRun(id, 'ending')
    expect(dir.isLive(id), 'a dropped run clears no live mark').toBe(true)
    expect(dir.isLiveOrStarting(id)).toBe(false)
    dir.setSessionLive(id, false)
    expect(dir.isLive(id)).toBe(false)
  })

  it('the launch\'s provider is kept until it is let go, whatever the run does', () => {
    const id = fresh()
    dir.adoptRun(id, { ptyProcess: proc(60), window: win, agent: null, appStartedCli: false })
    dir.setLaunchProvider(id, 'claude' as never)
    dir.dropRun(id, 'ended')
    expect(dir.launchProviderOf(id), 'read by the teardown after the run is dropped').toBe('claude')
    dir.setLaunchProvider(id, null)
    expect(dir.launchProviderOf(id)).toBeNull()
    expect(dir.session(id)).toBeUndefined()
  })
})

describe('what waits on a process\'s end (plan S2.5.2)', () => {
  const fields = (p: object) => ({ ptyProcess: p as never, window: win, agent: null, appStartedCli: false })

  it('one end record per process: made by the first thing that waits on it, and the one its run carries when adopted', () => {
    const id = fresh()
    const p = proc(60)
    const early = dir.processEnd(p)
    expect(dir.processEnd(p)).toBe(early)
    expect(early).toMatchObject({ sessionId: null, run: null, gone: false, listening: false, sessionExit: null, folder: null, early: null, closer: null, carry: null, grace: null })
    const run = dir.adoptRun(id, fields(p))
    expect(run.end).toBe(early)
    expect(early.sessionId).toBe(id)
    expect(early.run).toBe(run)
    expect(run.logSup, 'not bound yet').toBeNull()
    expect(run.ended, 'its end, made at the adoption').toBeInstanceOf(Promise)
    // A process nothing waited on before gets its record at the adoption.
    const q = proc(61)
    expect(dir.processEndOf(q)).toBeUndefined()
    expect(dir.adoptRun(fresh(), fields(q)).end).toBe(dir.processEndOf(q))
  })

  it('the runs\' folders are listed in the order each was first held, and go when let go of', () => {
    const [a, b] = [dir.processEnd(proc(62)), dir.processEnd(proc(63))]
    const before = dir.runFolders().length
    dir.setRunFolder(a, '/a')
    dir.setRunFolder(b, '/b')
    dir.setRunFolder(a, '/a')
    expect(dir.runFolders().slice(before)).toEqual([a, b])
    expect(a.folder).toBe('/a')
    dir.setRunFolder(a, null)
    expect(a.folder).toBeNull()
    expect(dir.runFolders().slice(before)).toEqual([b])
    dir.setRunFolder(b, null)
  })

  it('the end a carry waits for keeps its record until it settles; the newest kill\'s is the one waited for', () => {
    const id = fresh()
    const a = dir.adoptRun(id, fields(proc(64)))
    const ended = Promise.resolve(true)
    dir.awaitRunEnd(a, ended)
    dir.dropRun(id, 'ending')
    expect(dir.awaitedEndOf(id)).toEqual({ run: a, ended })
    expect(dir.awaitedEndOf(id)?.ended, 'the wait\'s own end, not the run\'s').not.toBe(a.ended)
    const b = dir.adoptRun(id, fields(proc(65)))
    dir.awaitRunEnd(b, Promise.resolve(false))
    dir.dropRun(id, 'ending')
    expect(dir.awaitedEndOf(id)?.run).toBe(b)
    dir.runGone(a)
    dir.runGone(b)
    expect(dir.session(id), 'kept while its end is waited for').toBeDefined()
    dir.runEndSettled(a)
    expect(dir.awaitedEndOf(id)?.run, 'an older end settling leaves the newer one waited for').toBe(b)
    dir.runEndSettled(b)
    expect(dir.awaitedEndOf(id)).toBeNull()
    expect(dir.session(id), 'and then the record holds nothing').toBeUndefined()
  })

  it('a run whose process\'s exit was walked is ended, unless it is still its session\'s', () => {
    const id = fresh()
    const a = dir.adoptRun(id, fields(proc(66)))
    dir.runGone(a)
    expect(a.phase, 'still current').toBe('live')
    const b = dir.adoptRun(fresh(), fields(proc(69)))
    dir.dropRun(b.session.id, 'ending')
    dir.runGone(b)
    expect(b.phase).toBe('ended')
    dir.dropRun(id, 'ended')
  })

  it('ending (plan 2.1): a killed and a replaced run wait in their record until their exit is walked; a run that ended with its session never does', () => {
    for (const how of ['ending', 'replaced'] as const) {
      const id = fresh()
      const run = dir.adoptRun(id, fields(proc(70)))
      dir.setSessionLive(id, true)
      if (how === 'replaced') dir.adoptRun(id, fields(proc(71)))
      else dir.dropRun(id, how)
      expect(dir.endingRuns(id), how).toEqual([run])
      expect(dir.session(id)?.ending.has(run), how).toBe(true)
      expect(run.phase, how).toBe('ending')
      if (how === 'replaced') dir.dropRun(id, 'ended')
      dir.setSessionLive(id, false)
      expect(dir.session(id), `${how}: its exit not reported, the record is kept`).toBeDefined()
      dir.runGone(run)
      expect(run.phase, how).toBe('ended')
      expect(dir.endingRuns(id), how).toEqual([])
      expect(dir.session(id), `${how}: its exit walked, nothing held: gone`).toBeUndefined()
    }
    const id = fresh()
    const run = dir.adoptRun(id, fields(proc(72)))
    dir.dropRun(id, 'ended')
    expect(dir.endingRuns(id)).toEqual([])
    expect(run.phase).toBe('ended')
  })

  it('a run whose exit was walked while it was still current (no session\'s end armed: plan 1.5 H3) is ended when it is dropped, and never ending', () => {
    const id = fresh()
    const p = proc(73)
    const run = dir.adoptRun(id, fields(p))
    dir.processEnd(p).gone = true
    dir.runGone(run)
    dir.dropRun(id, 'ending')
    expect(run.phase).toBe('ended')
    expect(dir.endingRuns(id)).toEqual([])
    expect(dir.session(id)).toBeUndefined()
  })

  it('a run\'s ended: true at its walked exit, false at its grace, settled once', async () => {
    const settled = async (run: { ended: Promise<boolean> }): Promise<boolean | 'pending'> => Promise.race([run.ended, new Promise<'pending'>((r) => setTimeout(() => r('pending'), 0))])
    const a = dir.adoptRun(fresh(), fields(proc(74)))
    expect(await settled(a), 'nothing reported yet').toBe('pending')
    dir.runGone(a)
    dir.settleRunEnded(a, false)
    expect(await settled(a), 'its exit first').toBe(true)
    const b = dir.adoptRun(fresh(), fields(proc(75)))
    dir.dropRun(b.session.id, 'ending')
    dir.settleRunEnded(b, false)
    expect(dir.endingRuns(b.session.id), 'the grace does not take it out of ending').toEqual([b])
    dir.runGone(b)
    expect(await settled(b), 'its grace first').toBe(false)
    expect(dir.endingRuns(b.session.id), 'its exit does').toEqual([])
    dir.dropRun(a.session.id, 'ended')
  })

  it('the session\'s and the tab\'s scopes open with a spawn, before its run (S2.6 H1), let go of once each; one that holds something keeps its record', () => {
    const id = fresh()
    let made = 0
    const out: string[] = []
    dir.openScopes(id, () => { made++; return { add: () => true, take: () => true, held: () => [], release: () => { out.push(`scope ${made}`) } } })
    expect(dir.session(id), 'a spawn\'s scopes make its record').toBeDefined()
    dir.adoptRun(id, fields(proc(67)))
    dir.openScopes(id, () => { throw new Error('an open scope is kept') })
    expect(made).toBe(2)
    expect(dir.session(id)?.sessionScope).not.toBeNull()
    dir.releaseSessionScope(id)
    dir.releaseSessionScope(id)
    expect(dir.session(id)?.sessionScope).toBeNull()
    dir.releaseTabScope(id)
    dir.releaseTabScope(id)
    expect(out).toHaveLength(2)
    const other = fresh()
    dir.adoptRun(other, fields(proc(68)))
    dir.openScopes(other, () => ({ add: () => true, take: () => true, held: () => ['kill'], release: () => {} }))
    dir.dropRun(other, 'ended')
    expect(dir.session(other), 'a scope that holds something keeps its record').toBeDefined()
    dir.releaseSessionScope(other)
    dir.releaseTabScope(other)
    expect(dir.session(other)).toBeUndefined()
  })
})

describe('read as text: who writes the live mark, and what the directory names', () => {
  // The fact has two writers in pty-manager.ts (session-registry's markPtySessionAlive and markPtySessionGone); the
  // directory's setter is theirs alone. The directory names no provider (plan 2.2). Read as text over src/main;
  // nothing is started.
  const ROOT = resolve(__dirname, '..', '..', '..')
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []))
  const repo = (abs: string): string => relative(ROOT, abs).split(sep).join('/')

  it('setSessionLive is called from the session registry and nowhere else under src/main', () => {
    const callers = files(join(ROOT, 'src', 'main')).filter((f) => /\bsetSessionLive\(/.test(readFileSync(f, 'utf8'))).map(repo).sort()
    expect(callers).toEqual(['src/main/session-registry.ts', 'src/main/sessions/session-directory.ts'])
    const registry = readFileSync(join(ROOT, 'src', 'main', 'session-registry.ts'), 'utf8')
    expect(registry.match(/\bsetSessionLive\(/g)).toHaveLength(2)
  })

  it('the directory names no provider, in its code or its comments (it holds a provider id as a value)', () => {
    const text = readFileSync(join(ROOT, 'src', 'main', 'sessions', 'session-directory.ts'), 'utf8').toLowerCase()
    expect(PROVIDER_IDS.length).toBeGreaterThan(0)
    expect(PROVIDER_IDS.filter((name) => text.includes(name.toLowerCase()))).toEqual([])
  })
})

describe('the key table (S2.6 H1): which identity holds each key', () => {
  const { createScope } = releaseTable
  const fields = (p: object) => ({ ptyProcess: p as never, window: win, agent: null, appStartedCli: false })
  it('a spawn\'s identity exists before it acquires anything, is its pending start\'s and its run\'s, and counts 1, 2, 3 per tab', () => {
    const id = fresh()
    const first = dir.spawnSeq(id)
    expect(dir.spawnSeq(id), 'given once, until adopted').toBe(first)
    expect(dir.adoptRun(id, fields(proc(81))).seq, 'the run has it').toBe(first)
    dir.dropRun(id, 'ending')
    expect(dir.spawnSeq(id), 'the next spawn\'s').toBe(first + 1)
    expect(dir.adoptRun(id, fields(proc(82))).seq).toBe(first + 1)
    expect(dir.adoptRun(id, fields(proc(83))).seq, 'a run adopted with no spawn identity given takes the next').toBe(first + 2)
  })

  it('take claims the key for the spawn under way, then acquires; the newer claim wins; an older run lets go only of its own', () => {
    const id = fresh()
    const log: string[] = []
    dir.openScopes(id, createScope)
    const a = dir.adoptRun(id, fields(proc(84)))
    dir.takeKey(id, 'launchFiles', () => log.push('a writes'), () => log.push('a releases files'))
    dir.takeKey(id, 'binderRun', () => log.push('a registers'), () => log.push('a ends its binder run'))
    dir.dropRun(id, 'ending')
    // The next spawn claims the files before it writes: an older run's end between the two finds the key not its own.
    const seen: boolean[] = []
    dir.takeKey(id, 'launchFiles', () => { seen.push(dir.keyHeldByNewer(a, 'launchFiles')); log.push('b writes') }, () => log.push('b releases files'))
    expect(seen, 'claimed before the acquisition').toEqual([true])
    const b = dir.adoptRun(id, fields(proc(85)))
    expect(dir.keyHeldByNewer(a, 'binderRun'), 'a key only the older run holds').toBe(false)
    const own = dir.takeRunKeys(a)
    expect(own.map(([key]) => key), 'only the keys still its own').toEqual(['binderRun'])
    own.forEach(([, release]) => release())
    expect(log).toEqual(['a writes', 'a registers', 'b writes', 'a ends its binder run'])
    expect(dir.takeRunKeys(a), 'taken out once').toEqual([])
    expect(dir.takeRunKeys(b).map(([key]) => key)).toEqual(['launchFiles'])
  })

  it('the session\'s end drops the keys from the table (its rows ran by id), bar a spawn\'s under way', () => {
    const id = fresh()
    dir.openScopes(id, createScope)
    const a = dir.adoptRun(id, fields(proc(86)))
    dir.takeKey(id, 'accountCapture', () => {}, () => {})
    dir.dropRun(id, 'ending')
    dir.takeKey(id, 'gatewayToken', () => {}, () => {})
    dir.releaseSessionScope(id)
    expect(dir.takeRunKeys(a), 'its keys left the table').toEqual([])
    expect(dir.keyHeldByNewer(a, 'gatewayToken'), 'the spawn under way keeps its claim').toBe(true)
    dir.runGone(a)
  })

  it('with no scope open, take acquires unclaimed: the session\'s end lets it go by id, as before', () => {
    const id = fresh()
    const a = dir.adoptRun(id, fields(proc(87)))
    expect(dir.takeKey(id, 'binderRun', () => 'acquired', () => {}), 'the acquisition\'s value').toBe('acquired')
    expect(dir.takeRunKeys(a)).toEqual([])
    dir.dropRun(id, 'ended')
  })
})
