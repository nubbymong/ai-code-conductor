/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): the helper update of a tab its machine keeps waits on the one owner of the tries (reach.ts).
 *
 * Until now a tab whose update did not reach its machine said "Helper update failed, Not reachable" and waited for Retry: a press
 * for a machine that was only out of reach. A tab its machine keeps (its kept mark, until it is ended, on the machine itself) now
 * waits for its machine as every kept tab does (standing waiting, Reconnecting / Checking / Unreachable, a press goes on now), and when
 * the machine answers, the update runs (one run per machine) and main says `updated` with `attachOnly: true`: the start after a wait
 * the user did not watch only attaches, it never launches. The first round (the machine reached at once) is the user's own start and
 * is as it was, unless the spawn itself was attach-only (a card press, a Re-attach), which stays so. A failed update that the machine
 * answered stays with Retry. A tab that is not kept keeps the failure and its Retry.
 *
 * Against the real owner on a fake clock, with a fake machine list and a fake update. Nothing waits for real.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { IPC } from '../../../src/shared/ipc-channels'
import { readHelperUpdateNotice, type HelperUpdateNotice } from '../../../src/shared/helper-update'
import { createReach, type Reach } from '../../../src/main/remote-helper/reach'
import { HelperUpdateWait, resetHelperUpdates, shellReadThisRun, takeRetryPress, waitForHelperUpdate, type HelperUpdateDeps, type UpdateOwner } from '../../../src/main/remote-helper/helper-update'
import type { HelperUpdateResult, RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeClock, fakeLook, helperDidNotRun, holder, listedWith, notReached, settle, tickOwner, type FakeMachine } from './reach-fixtures'

const DID = '0123456789abcdef0123456789abcdef'
const SID = `rm${'t1'.padEnd(30, '0')}`.slice(0, 32)
const M = {
  did: DID, host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1, os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
  claudePath: '/home/dev/.local/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: 'x', version: '0.1.0', sha256: 'a'.repeat(64), folder: 'f' }, check: { at: 1, ok: true },
} as unknown as RemoteMachineRecord
const S = 1000

let logs: string[]
let sent: HelperUpdateNotice[]
const win = { isDestroyed: () => false, webContents: { send: (ch: string, n: unknown) => { if (ch === IPC.REMOTE_HELPER_UPDATE) sent.push(n as HelperUpdateNotice) } } }

/** One machine: `up` says whether anything of it answers; its sessions are listed when it does. */
function world(o: { sessions?: boolean } = {}) {
  const clock = new FakeClock()
  // `updates`: every call of the machine list's updateHelper; `reads`: the readShell each was asked with; `running` and `mostRunning`: how many were in flight at once.
  const state = { up: false, helperRuns: true, answeredFailure: null as null | HelperUpdateResult, updates: 0, installs: 0, reads: [] as boolean[], running: 0, mostRunning: 0 }
  const fm: FakeMachine = {
    answer: () => (!state.up ? notReached('lost') : !state.helperRuns ? helperDidNotRun() : listedWith(o.sessions === false ? [] : [holder(SID)])),
    lookMs: 0,
  }
  const { look, counter } = fakeLook(clock, { [DID]: fm })
  const reach = createReach({ clock, look, addresses: () => 'a', label: () => 'pi', givenUp: () => {}, log: (m) => logs.push(m) })
  clock.idle = () => reach.stateOf(DID)?.busy !== true
  const deps: HelperUpdateDeps = {
    machines: {
      updateHelper: async (_did: string, _want: unknown, readShell = false) => {
        state.updates += 1
        state.reads.push(readShell)
        state.running += 1
        state.mostRunning = Math.max(state.mostRunning, state.running)
        try {
          // An update takes a moment (real time, a tick), so two at once would show in `mostRunning`.
          await new Promise((r) => setTimeout(r, 0))
          if (!state.up) return { ok: false, unreachable: true }
          if (state.answeredFailure) return state.answeredFailure
          // As the real update: the first one installs, a later one finds the helper there already is this build's.
          const installed = state.installs === 0
          state.installs += installed ? 1 : 0
          return { ok: true, installed }
        } finally {
          state.running -= 1
        }
      },
      sweepEarlier: async () => ({ swept: false, kept: 0 }),
      get: () => M,
    },
    bundledSha256: () => 'c'.repeat(64),
    log: (m) => logs.push(m),
  }
  return { clock, state, reach, deps, counter }
}

function ownerOf(reach: Reach, standing: Array<string | null>, dots: Array<string | null>, sid = SID): UpdateOwner {
  return { reach, sid, stand: (s) => { standing.push(s) }, dot: (h) => { dots.push(h) } }
}

const states = (): string[] => sent.map((n) => n.state)
const last = <T,>(a: T[]): T | undefined => a[a.length - 1]

beforeEach(() => { logs = []; sent = []; resetHelperUpdates() })

describe('a kept tab whose update did not reach its machine waits on the owner', () => {
  it('stands waiting with no Retry; the machine back, the update runs once and `updated` carries attachOnly', async () => {
    const w = world()
    const standing: Array<string | null> = []
    const dots: Array<string | null> = []
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, standing, dots) })
    expect(pty).toBeInstanceOf(HelperUpdateWait)
    await tickOwner(w.clock, 30 * S)
    // The tab waits: the window hears `waiting` (its Updating helper word is let go of), main stands it waiting, and no failure is said.
    expect(states()).toEqual(['updating', 'waiting'])
    expect(last(standing)).toBe('waiting')
    expect(last(dots)).toBe('unreached')
    expect(takeRetryPress('t1')).toBe(false)
    expect(w.reach.stateOf(DID)?.mode).toBe('out')
    // The machine answers.
    w.state.up = true
    await tickOwner(w.clock, 60 * S)
    expect(w.state.installs).toBe(1)
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'updated', attachOnly: true })
    expect(last(standing)).toBeNull()
    expect(last(dots)).toBeNull()
    expect(takeRetryPress('t1')).toBe(false)
    expect(w.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    pty.kill()
  })

  it('ten tabs on one machine that is out of reach share its tries and its first update, then update it one after another when it answers: each says updated with attachOnly', async () => {
    // What ONE tab costs while the machine is out: the owner's looks in 30 s, and the update calls made.
    const one = world()
    const lone = waitForHelperUpdate(win, one.deps, 't0', M, { cols: 80, rows: 24, owner: ownerOf(one.reach, [], [], 's0') })
    // The first round fails and the tab's first try with it, at no time (the tries of the schedule are counted from there).
    await tickOwner(one.clock, 0)
    await tickOwner(one.clock, 30 * S)
    const looksOfOne = one.counter.byDid[DID]?.length ?? 0
    expect(looksOfOne).toBeGreaterThan(1)
    lone.kill()
    sent = []
    const w = world()
    const ptys = Array.from({ length: 10 }, (_, i) => waitForHelperUpdate(win, w.deps, `t${i}`, M, { cols: 80, rows: 24, owner: ownerOf(w.reach, [], [], `s${i}`) }))
    await tickOwner(w.clock, 0)
    await tickOwner(w.clock, 30 * S)
    expect(w.reach.snapshot()).toMatchObject({ waiters: 10, timers: 1 })
    expect(sent.filter((n) => n.state === 'waiting')).toHaveLength(10)
    // Ten tabs make the owner's tries of one (the same looks as a lone tab, one at a time), and their ten first rounds are one update call (they
    // share the one running) and the machine's first try by one tab's own update, the others waiting for its result: two calls, not twenty.
    expect(w.counter.byDid[DID]?.length).toBe(looksOfOne)
    expect(w.counter.maxInFlight).toBe(1)
    expect(w.state.updates).toBe(1 + 1)
    w.state.up = true
    await tickOwner(w.clock, 120 * S)
    // The machine answered: each tab's update runs in its turn, one at a time, and only the first has anything to install.
    expect(w.state.updates).toBe(1 + 1 + 10)
    expect(w.state.mostRunning).toBe(1)
    expect(w.state.installs).toBe(1)
    for (let i = 0; i < 10; i++) expect(sent.filter((n) => n.sessionId === `t${i}`).at(-1)).toEqual({ sessionId: `t${i}`, state: 'updated', attachOnly: true })
    expect(w.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    for (const p of ptys) p.kill()
  })

  it('a route that reads the machine\'s ssh shell: when it answers only the first of ten waiting tabs makes the full Check, the others find the shell read', async () => {
    const w = world()
    const ptys = Array.from({ length: 10 }, (_, i) => waitForHelperUpdate(win, w.deps, `t${i}`, M, { cols: 80, rows: 24, readShell: true, owner: ownerOf(w.reach, [], [], `s${i}`) }))
    await tickOwner(w.clock, 0)
    await tickOwner(w.clock, 30 * S)
    // The machine was out: the shared first round and the machine's first try read nothing (their asks said so, as the user's own start does).
    expect(w.state.reads).toEqual([true, true])
    expect(shellReadThisRun(DID)).toBe(false)
    w.state.up = true
    await tickOwner(w.clock, 120 * S)
    // The first tab's update read it (a Check that passed); each after it finds the read done and asks no Check again (a full Check is several ssh round trips).
    expect(w.state.reads.slice(2)).toEqual([true, ...Array(9).fill(false)])
    expect(shellReadThisRun(DID)).toBe(true)
    for (let i = 0; i < 10; i++) expect(sent.filter((n) => n.sessionId === `t${i}`).at(-1)).toEqual({ sessionId: `t${i}`, state: 'updated', attachOnly: true })
    for (const p of ptys) p.kill()
  })

  it('a machine whose helper does not run (the very case an update mends) is updated when it answers: it is not waited out', async () => {
    const w = world()
    w.state.helperRuns = false
    const standing: Array<string | null> = []
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, standing, []) })
    await tickOwner(w.clock, 5 * S)
    expect(last(standing)).toBe('waiting')
    // ssh answers; the helper file there is the one that does not run.
    w.state.up = true
    await tickOwner(w.clock, 30 * S)
    expect(w.state.installs).toBe(1)
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'updated', attachOnly: true })
    pty.kill()
  })

  it('a machine that answers and no longer lists the tab\'s session is updated all the same: the update does not need the session', async () => {
    const w = world({ sessions: false })
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, [], []) })
    await tickOwner(w.clock, 5 * S)
    w.state.up = true
    await tickOwner(w.clock, 30 * S)
    expect(w.state.installs).toBe(1)
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'updated', attachOnly: true })
    pty.kill()
  })

  it('an update the machine answered and failed stays with Retry (the user\'s press): the wait is over, the tab stands nowhere', async () => {
    const w = world()
    const standing: Array<string | null> = []
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, standing, []) })
    await tickOwner(w.clock, 5 * S)
    w.state.up = true
    w.state.answeredFailure = { ok: false, code: 'no-answer' }
    await tickOwner(w.clock, 60 * S)
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'failed', code: 'no-answer' })
    expect(last(standing)).toBeNull()
    expect(takeRetryPress('t1')).toBe(true)
    expect(w.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    pty.kill()
  })

  it('an update that loses the machine again inside the owner goes on waiting (no failure, no Retry) and runs again when it answers', async () => {
    const w = world()
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, [], []) })
    await tickOwner(w.clock, 10 * S)
    // Its list answers, but the update's own ssh is lost (the link dropped in between).
    w.state.up = true
    const real = w.deps.machines.updateHelper
    let once = true
    w.deps.machines.updateHelper = async (...a: Parameters<typeof real>) => { if (once) { once = false; w.state.up = false; const r = await real(...a); w.state.up = true; return r } return real(...a) }
    await tickOwner(w.clock, 120 * S)
    expect(states()).not.toContain('failed')
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'updated', attachOnly: true })
    pty.kill()
  })

  it('closed (or restarted) while it waits: it leaves at once, nothing more is tried or said, and the owner holds nothing', async () => {
    const w = world()
    const standing: Array<string | null> = []
    const dots: Array<string | null> = []
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, standing, dots) })
    await tickOwner(w.clock, 10 * S)
    expect(last(standing)).toBe('waiting')
    const said = sent.length
    const updates = w.state.updates
    pty.kill()
    await settle()
    expect(last(standing)).toBeNull()
    expect(last(dots)).toBeNull()
    expect(w.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    w.state.up = true
    await tickOwner(w.clock, 120 * S)
    expect(sent.length).toBe(said)
    expect(w.state.updates).toBe(updates)
  })

  it('its machine removed while it waits: the update failed (Not reachable, Retry), and nothing waits on', async () => {
    const w = world()
    const standing: Array<string | null> = []
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, standing, []) })
    await tickOwner(w.clock, 10 * S)
    w.reach.forget(DID)
    await settle()
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'failed', unreachable: true })
    expect(last(standing)).toBeNull()
    pty.kill()
  })

  it('a press on the waiting tab goes on now: the owner tries the machine at once, and a machine back is updated', async () => {
    const w = world()
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, [], []) })
    await tickOwner(w.clock, 90 * S)
    w.state.up = true
    w.reach.press(DID)
    await tickOwner(w.clock, 5 * S)
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'updated', attachOnly: true })
    pty.kill()
  })
})

describe('the first round, and a tab that is not kept, are as they were', () => {
  it('the machine reached at once: `updated`, with no attachOnly (the user\'s own start goes on)', async () => {
    const w = world()
    w.state.up = true
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, owner: ownerOf(w.reach, [], []) })
    await settle(); await new Promise((r) => setTimeout(r, 10)); await settle()
    expect(sent).toEqual([{ sessionId: 't1', state: 'updating' }, { sessionId: 't1', state: 'updated' }])
    pty.kill()
  })

  it('a start that was itself attach-only (a card press, a Re-attach) stays so: `updated` carries attachOnly at once', async () => {
    const w = world()
    w.state.up = true
    const pty = waitForHelperUpdate(win, w.deps, 't1', M, { cols: 80, rows: 24, attachOnly: true, owner: ownerOf(w.reach, [], []) })
    await settle(); await new Promise((r) => setTimeout(r, 10)); await settle()
    expect(sent.at(-1)).toEqual({ sessionId: 't1', state: 'updated', attachOnly: true })
    pty.kill()
  })

  it('a tab that is not kept (no owner) says Helper update failed with Retry when the machine was not reached, as before', async () => {
    const w = world()
    const pty = waitForHelperUpdate(win, w.deps, 't2', M, { cols: 80, rows: 24 })
    await settle(); await new Promise((r) => setTimeout(r, 10)); await settle()
    expect(sent).toEqual([{ sessionId: 't2', state: 'updating' }, { sessionId: 't2', state: 'failed', unreachable: true }])
    expect(takeRetryPress('t2')).toBe(true)
    pty.kill()
  })
})

describe('the notice is read strictly: attachOnly is only a true on `updated`', () => {
  it('keeps a true on updated, and refuses it on any other state or in any other form', () => {
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'updated', attachOnly: true })).toEqual({ sessionId: 't', state: 'updated', attachOnly: true })
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'updated' })).toEqual({ sessionId: 't', state: 'updated' })
    for (const state of ['updating', 'failed', 'again', 'waiting']) expect(readHelperUpdateNotice({ sessionId: 't', state, attachOnly: true }), state).toBeNull()
    for (const v of [false, 'true', 1, null, {}]) expect(readHelperUpdateNotice({ sessionId: 't', state: 'updated', attachOnly: v }), JSON.stringify(v)).toBeNull()
  })

  it('knows the waiting state, which says nothing else', () => {
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'waiting' })).toEqual({ sessionId: 't', state: 'waiting' })
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'waiting', code: 'no-answer', unreachable: true })).toEqual({ sessionId: 't', state: 'waiting' })
  })
})
