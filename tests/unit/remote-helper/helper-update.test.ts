/**
 * 2.1.3-beta.32 (lane L15): a
 * machine whose session helper is not this build's is updated by a tab's
 * first connection, with no user step, and the tab starts again by its own
 * Restart. The owner: "if the helper needs upgrading it should happen
 * seamlessly"; "clicking check to repair it doesnt make sense - this should
 * happen automatically".
 *
 * - the route: another helper no longer sends a tab the usual way; a tab the
 *   helper takes waits for the update (`otherHelper`), and only a failed one
 *   sends an unmarked tab the usual way (`oldHelper`, said on screen);
 * - the tab: a quiet terminal, the update run once per machine at a time
 *   (two tabs, one install), bounded, and main's words to the renderer
 *   (updating, then updated, failed with a coded reason, or usual-path);
 * - the machine: the Check's own install, with no user press (no retry of a
 *   refused saved password), a Check running there waited for; the earlier
 *   copy a kept session still uses stays, and goes once that session ends,
 *   not before;
 * - both starting points: a machine a beta.31 build put its helper on, and a
 *   stable user's legacy SSH tab (no machine added, or kept under tmux),
 *   which keeps the usual path and runs no update;
 * - the review round (lane L15 review): a failed update leaves the machine
 *   checked, so the next connection and Retry run it again (the real
 *   RemoteMachines, unreachable and a self-test that fails); a tab the user
 *   opens may be asked a passphrase, and Retry is the user's press; a tab
 *   with the usual path started soon after a failure takes it with no new
 *   attempt; a sweep running there is waited for, not answered busy;
 * - 2.1.3-beta.38 (the remote cutover): no tab takes the usual path after a
 *   failed update (the `usual-path` notice is gone): it says the failure,
 *   with Retry, and a tab started soon after one starts nothing until its
 *   Retry; a machine not added starts nothing (no update either);
 * - the second review round: an update that could not reach the machine is
 *   not held (its next connection tries again); a sweep whose records do not
 *   read is a logged rejection, never a throw out of its timer; a machine
 *   whose last Check failed only as unreachable goes to the update like any
 *   other, where any other failed Check still stops at notChecked.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { IPC } from '../../../src/shared/ipc-channels'
import { readHelperUpdateNotice, helperUpdateReason, type HelperUpdateNotice } from '../../../src/shared/helper-update'
import { HELPER_ONLY_STEP, routeSshTab, ROUTE_WHY } from '../../../src/main/remote-helper/route'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, pressRemoteTab, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { HelperUpdateWait, UPDATE_FAILED_HOLD_MS, resetHelperUpdates, shellReadThisRun, sweepEarlierSoon, takeRetryPress, updateFailedLately, updateHelperOnce, type HelperUpdateDeps } from '../../../src/main/remote-helper/helper-update'
import type { SshSignIn } from '../../../src/main/remote-helper/askpass'
import { RemoteMachines, type HelperUpdateResult, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { remoteHelperCommands } from '../../../src/main/remote-helper/session'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { DeviceTree, FakeSsh, result, type ExecCall, type FakeAnswer, type FakeHost } from './fake-ssh'

const OLD = 'a'.repeat(64)
const NEW = 'c'.repeat(64)
const DID = '0123456789abcdef0123456789abcdef'
/** A record as a beta.31 build wrote it: its helper, checked. */
const BETA31: RemoteMachineRecord = {
  did: DID, host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: OLD, folder: `0.1.0-${OLD.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const CURRENT: RemoteMachineRecord = { ...BETA31, helper: { ...BETA31.helper, version: '0.2.0', sha256: NEW, folder: `0.2.0-${NEW.slice(0, 12)}` } }
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~' }

let logs: string[] = []
let sent: Array<[string, unknown]> = []
const win = { isDestroyed: () => false, webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } } }
const notices = (): HelperUpdateNotice[] => sent.filter(([ch]) => ch === IPC.REMOTE_HELPER_UPDATE).map(([, d]) => d as HelperUpdateNotice)
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(() => { logs = []; sent = []; resetHelperUpdates() })
afterEach(() => { resetHelperUpdates(); vi.useRealTimers() })

describe('the route: another helper file there', () => {
  const input = (machine: RemoteMachineRecord | undefined, over: Partial<Parameters<typeof routeSshTab>[0]> = {}) => ({ platform: 'win32' as const, ssh: SSH_TAB, shellOnly: false, machine, bundledSha256: () => NEW, ...over })

  it('a tab the helper takes waits for the update (not the usual path, as before #566)', () => {
    expect(routeSshTab(input(BETA31))).toEqual({ via: 'helper', machine: BETA31, kind: 'until-ended', otherHelper: true })
    expect(routeSshTab(input(BETA31, { standing: { marked: true, configUnderTmux: false } }))).toEqual({ via: 'helper', machine: BETA31, kind: 'until-ended', otherHelper: true })
    expect(routeSshTab(input(BETA31, { helperOnly: true }))).toMatchObject({ via: 'helper', otherHelper: true })
    // This build's helper there: no wait.
    expect(routeSshTab(input(CURRENT))).toEqual({ via: 'helper', machine: CURRENT, kind: 'until-ended' })
  })

  // 2.1.3-beta.38 (the remote cutover): it sent an unmarked tab the usual way until then.
  it('a failed update starts an unmarked tab nothing, saying why with Restart (Retry) as its one step', () => {
    expect(routeSshTab(input(BETA31, { otherHelperFailed: true }))).toEqual({ via: 'nothing', reason: 'oldHelper', why: ROUTE_WHY.oldHelper, step: HELPER_ONLY_STEP.oldHelper })
    expect(HELPER_ONLY_STEP.oldHelper).toBe('Restart')
    expect(ROUTE_WHY.oldHelper).not.toMatch(/press|Check/)
    // A flag left on a machine that has this build's helper changes nothing.
    expect(routeSshTab(input(CURRENT, { otherHelperFailed: true }))).toEqual({ via: 'helper', machine: CURRENT, kind: 'until-ended' })
  })

  // Second review round ("an unreachable machine is
  // retried on its next connection"): a beta.31 build stored a Check that
  // could not reach the machine as a failed Check with `unreachable`.
  const UNREACHABLE = { at: 1, ok: false, detail: 'ssh: connect to host rocky.lan port 22: Connection refused', unreachable: true as const }
  const REFUSED = { at: 1, ok: false, detail: 'its self-test failed' }
  const PLAIN = { ssh: { ...SSH_TAB, detachable: false } }
  const MARKED_TAB = { standing: { marked: true, configUnderTmux: false } }

  it('a machine whose last Check failed only because it could not be reached, with another helper file there, goes to the update like a machine with no failed Check', () => {
    const rec = { ...BETA31, check: UNREACHABLE }
    expect(routeSshTab(input(rec))).toEqual({ via: 'helper', machine: rec, kind: 'until-ended', otherHelper: true })
    expect(routeSshTab(input(rec, MARKED_TAB))).toEqual({ via: 'helper', machine: rec, kind: 'until-ended', otherHelper: true })
    expect(routeSshTab(input(rec, PLAIN))).toMatchObject({ via: 'helper', otherHelper: true })
    expect(routeSshTab(input(rec, { helperOnly: true }))).toMatchObject({ via: 'helper', otherHelper: true })
    // Its update failing starts an unmarked tab nothing, as for any machine (2.1.3-beta.38: the usual way until then).
    expect(routeSshTab(input(rec, { ...PLAIN, otherHelperFailed: true }))).toEqual({ via: 'nothing', reason: 'oldHelper', why: ROUTE_WHY.oldHelper, step: HELPER_ONLY_STEP.oldHelper })
  })

  // 2.1.3-beta.38 (the remote cutover): an unmarked tab took the usual path at notChecked until then; it starts nothing now.
  // 2.1.3-beta.42 (lane REACH41, PR 1): an unreachable Check no longer stops a tab whatever helper is there (it said nothing of the machine); the answer for it is pinned in route-unreachable-check.test.ts.
  it('any other failed Check still stops at notChecked; an unreachable one no longer does', () => {
    const refused = { ...BETA31, check: REFUSED }
    const stop = { via: 'nothing', reason: 'notChecked', why: ROUTE_WHY.notChecked, step: HELPER_ONLY_STEP.notChecked }
    expect(routeSshTab(input(refused))).toEqual(stop)
    expect(routeSshTab(input(refused, MARKED_TAB))).toMatchObject({ via: 'nothing', reason: 'notChecked', why: ROUTE_WHY.notChecked })
    // Unreachable with this build's helper there (the answer was notChecked until 2.1.3-beta.42): the tab goes through the helper, which looks at the machine itself.
    expect(routeSshTab(input({ ...CURRENT, check: UNREACHABLE }))).toEqual({ via: 'helper', machine: { ...CURRENT, check: UNREACHABLE }, kind: 'until-ended' })
    // Unreachable and no helper of this build's for the machine: the build's own gap is the reason, not the Check (it was notChecked until 2.1.3-beta.42).
    expect(routeSshTab(input({ ...BETA31, check: UNREACHABLE }, { bundledSha256: () => null }))).toEqual({ via: 'nothing', reason: 'noHelper', why: ROUTE_WHY.noHelper, step: HELPER_ONLY_STEP.noHelper })
  })

  // 2.1.3-beta.38 (the remote cutover): no machine added kept the usual path until then; it starts nothing now (Needs helper).
  // 2.1.3-beta.39 (lane LEG39, PR 1): a session under tmux no longer keeps the usual path; the tab waits for the update as any tab the helper takes does.
  it('the legacy starting point: no machine added starts nothing; a session left under tmux there waits for the update, then is attached to', () => {
    expect(routeSshTab(input(undefined))).toEqual({ via: 'nothing', reason: 'notAdded', why: ROUTE_WHY.notAdded, step: HELPER_ONLY_STEP.notAdded })
    expect(routeSshTab(input(BETA31, { standing: { marked: false, configUnderTmux: true } }))).toEqual({ via: 'helper', machine: BETA31, kind: 'away', noReattach: true, tmux: { reason: 'configUnderTmux', why: ROUTE_WHY.configUnderTmux }, otherHelper: true })
  })
})

/** The machine list a tab's start asks: its record, and the update. */
function machinesWith(record: () => RemoteMachineRecord | undefined, update: (did: string) => Promise<HelperUpdateResult>) {
  const calls = { update: [] as string[], check: 0, sweep: [] as string[] }
  const machines = {
    findByTarget: () => record(),
    get: () => record(),
    installId: () => 'f'.repeat(32),
    updateHelper: (did: string) => { calls.update.push(did); return update(did) },
    check: async () => { calls.check += 1; return { ok: true, message: '' } },
    sweepEarlier: async (did: string) => { calls.sweep.push(did); return { swept: true, kept: 0 } },
    list: () => { const r = record(); return r ? [r] : [] },
  }
  return { machines, calls }
}

function plugIn(machines: unknown, signIn?: SshSignIn): void {
  const runner = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  if (signIn) runner.signIn = signIn
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: machines as never,
    runner,
    bundledSha256: () => NEW,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
}

describe('a tab on a machine with another helper: updated with no user step, then started again', () => {
  const opened: string[] = []
  afterEach(() => { for (const id of opened.splice(0)) forgetRemoteHelperTab(id) })
  const open = (id: string, extra: Record<string, unknown> = {}) => { opened.push(id); return remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra } as never, 100, 30) }

  it('a kept tab waits on a quiet terminal while the Check\'s install runs, then main says updated (the renderer\'s Restart re-attaches it)', async () => {
    let rec = BETA31
    let done: (r: HelperUpdateResult) => void = () => {}
    const { machines, calls } = machinesWith(() => rec, () => new Promise((res) => { done = res }))
    plugIn(machines)
    const pty = open('kept-1', { remoteVia: 'helper' })
    expect(pty).toBeInstanceOf(HelperUpdateWait)
    const shown: string[] = []
    pty!.onData((d) => shown.push(d))
    expect(notices()).toEqual([{ sessionId: 'kept-1', state: 'updating' }])
    await flush()
    expect(calls.update).toEqual([DID])
    // No user call: the Check door is not pressed.
    expect(calls.check).toBe(0)
    rec = CURRENT
    done({ ok: true, installed: true })
    await flush()
    expect(notices()).toEqual([{ sessionId: 'kept-1', state: 'updating' }, { sessionId: 'kept-1', state: 'updated' }])
    expect(shown).toEqual([])
    // The tab's Restart: the record is this build's now, so it starts through the helper, waiting for nothing.
    expect(routeSshTab({ platform: 'win32', ssh: SSH_TAB, shellOnly: false, machine: rec, bundledSha256: () => NEW, standing: { marked: true, configUnderTmux: false } })).toEqual({ via: 'helper', machine: CURRENT, kind: 'until-ended' })
    pty!.kill()
    expect(logs.some((l) => l.includes('kept-1: waits while the session helper on dev@rocky.lan:22'))).toBe(true)
  })

  it('a tab on a machine whose last Check could not reach it (stored by a beta.31 build) waits for the update; a machine whose Check failed for another reason still stops there', async () => {
    const unreachable = { ...BETA31, check: { at: 1, ok: false, detail: 'Connection refused', unreachable: true as const } }
    const first = machinesWith(() => unreachable, async () => ({ ok: true, installed: true }))
    plugIn(first.machines)
    const kept = open('unr-kept', { remoteVia: 'helper' })
    expect(kept).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(first.calls.update).toEqual([DID])
    expect(notices().map((n) => n.state)).toEqual(['updating', 'updated'])
    kept!.kill()
    sent = []
    const refused = { ...BETA31, check: { at: 1, ok: false, detail: 'its self-test failed' } }
    const second = machinesWith(() => refused, async () => ({ ok: true, installed: true }))
    plugIn(second.machines)
    const stopped = open('refused-kept', { remoteVia: 'helper' })
    expect(stopped).not.toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(second.calls.update).toEqual([])
    expect(notices()).toEqual([])
    expect(logs.some((l) => l.includes('refused-kept: nothing started') && l.includes(ROUTE_WHY.notChecked))).toBe(true)
  })

  it('two tabs on one machine trigger one install, and both start again', async () => {
    let done: (r: HelperUpdateResult) => void = () => {}
    const { machines, calls } = machinesWith(() => BETA31, () => new Promise((res) => { done = res }))
    plugIn(machines)
    const a = open('two-a', { remoteVia: 'helper' })
    const b = open('two-b')
    expect(a).toBeInstanceOf(HelperUpdateWait)
    expect(b).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(calls.update).toEqual([DID])
    done({ ok: true, installed: true })
    await flush()
    expect(notices().filter((n) => n.state === 'updated').map((n) => n.sessionId).sort()).toEqual(['two-a', 'two-b'])
    a!.kill(); b!.kill()
  })

  // 2.1.3-beta.42 (lane REACH41, PR 4): a kept tab whose update did not REACH its machine no longer says failed with Retry: it waits for the
  // machine on the owner of the tries (helper-update-owner.test.ts), and an update the machine ANSWERED and failed is the one that keeps Retry.
  it('a failed update the machine answered: a kept tab says Helper update failed with a coded reason and waits for Retry; Retry (its Restart) runs the update again', async () => {
    const { machines, calls } = machinesWith(() => BETA31, async () => ({ ok: false, code: 'no-answer' }))
    plugIn(machines)
    const pty = open('fail-kept', { remoteVia: 'helper' })
    await flush()
    const failed = notices().find((n) => n.state === 'failed')
    expect(failed).toEqual({ sessionId: 'fail-kept', state: 'failed', code: 'no-answer' })
    pty!.kill()
    // Retry: the tab's Restart starts it again, and the machine is tried again (no loop of its own).
    const again = open('fail-kept', { remoteVia: 'helper' })
    expect(again).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(calls.update).toEqual([DID, DID])
    await flush()
    again!.kill()
  })

  // 2.1.3-beta.38 (the remote cutover): a tab with the usual path started
  // again there after a failed update (once, saying why) until then; now it
  // says the failure with Retry, as a kept tab does, and never takes it.
  it('a kept tab whose update did not reach its machine does not say failed: it waits for the machine (no Retry), and a press on it goes on with that machine', async () => {
    const { machines, calls } = machinesWith(() => BETA31, async () => ({ ok: false, unreachable: true }))
    plugIn(machines)
    const pty = open('unr-kept-wait', { remoteVia: 'helper' })
    await flush()
    await flush()
    expect(notices().map((n) => n.state)).toEqual(['updating', 'waiting'])
    expect(takeRetryPress('unr-kept-wait')).toBe(false)
    // It stands waiting for its machine, and a press on it (the status line's Reconnect, the toast's Check) is the update's machine's.
    expect(pressRemoteTab('unr-kept-wait')).toBe('started')
    expect(calls.update.length).toBeGreaterThanOrEqual(1)
    // Closed: it leaves the wait, and nothing stands.
    pty!.kill()
    expect(pressRemoteTab('unr-kept-wait')).toBe('gone')
  })

  // 2.1.3-beta.42 (lane REACH41, PR 4, review): only a tab that has run there (its kept mark) waits on the owner. A NEW Persistent tab has no mark: the door
  // takes attachOnly only with it, so the start that follows a wait could not be held to attaching, and a start the user did not watch must not become a
  // launch. It keeps the failure and its Retry, as before.
  it('a new Persistent tab (no kept mark yet) whose update did not reach its machine still says Helper update failed with Retry, and no press waits for its machine', async () => {
    const { machines } = machinesWith(() => BETA31, async () => ({ ok: false, unreachable: true }))
    plugIn(machines)
    const pty = open('unr-new-tab', {})
    expect(pty).toBeInstanceOf(HelperUpdateWait)
    await flush()
    await flush()
    expect(notices()).toEqual([{ sessionId: 'unr-new-tab', state: 'updating' }, { sessionId: 'unr-new-tab', state: 'failed', unreachable: true }])
    expect(takeRetryPress('unr-new-tab')).toBe(true)
    // It stands nowhere for the owner: a press on it finds nothing to go on with.
    expect(pressRemoteTab('unr-new-tab')).not.toBe('started')
    pty!.kill()
  })

  it('a failed update: a plain tab says Helper update failed with Retry, as a kept one does; Retry runs the update again; another tab soon after starts nothing until its Retry', async () => {
    const { machines, calls } = machinesWith(() => BETA31, async () => ({ ok: false, code: 'self-test-failed', data: 'frames' }))
    plugIn(machines)
    // A tab that is not SSH Persistent: each start takes the route afresh.
    const plain = { ssh: { ...SSH_TAB, detachable: false } }
    const pty = open('fail-plain', plain)
    await flush()
    expect(notices().map((n) => n.state)).toEqual(['updating', 'failed'])
    pty!.kill()
    // Retry (the tab's Restart): the update again, never the usual path.
    const again = open('fail-plain', plain)
    expect(again).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(calls.update).toEqual([DID, DID])
    again!.kill()
    // Lane L15 review (MINOR): another tab soon after makes no new attempt
    // (each is several ssh round trips): it starts nothing, saying why.
    expect(updateFailedLately(DID)).toBe(true)
    const other = open('fail-plain-2', plain)
    expect(other).not.toBeNull()
    expect(other).not.toBeInstanceOf(HelperUpdateWait)
    expect(logs.some((l) => l.includes(`fail-plain-2: nothing started, because ${ROUTE_WHY.oldHelper}`))).toBe(true)
    expect(calls.update).toEqual([DID, DID])
    other!.kill()
    // Its Restart is its Retry: the update again.
    const retried = open('fail-plain-2', plain)
    expect(retried).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(calls.update).toEqual([DID, DID, DID])
    retried!.kill()
    // Past the hold: a new tab runs the update again.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + UPDATE_FAILED_HOLD_MS + 1)
    const third = open('fail-plain-3', plain)
    expect(third).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(calls.update).toEqual([DID, DID, DID, DID])
    third!.kill()
  })

  // 2.1.3-beta.38 (the remote cutover): a tab with the usual path skipped it (taking that path) until then.
  it('soon after a failed update a kept tab still tries (and shows the failure with Retry); a tab that is not kept starts nothing, saying why', async () => {
    const { machines, calls } = machinesWith(() => BETA31, async () => ({ ok: false, code: 'self-test-failed' }))
    plugIn(machines)
    const plain = { ssh: { ...SSH_TAB, detachable: false } }
    const first = open('hold-plain', plain)
    await flush()
    first!.kill()
    const second = open('hold-plain-2', plain)
    expect(second).not.toBeNull()
    expect(second).not.toBeInstanceOf(HelperUpdateWait)
    expect(logs.some((l) => l.includes(`hold-plain-2: nothing started, because ${ROUTE_WHY.oldHelper}`))).toBe(true)
    const kept = open('hold-kept', { remoteVia: 'helper' })
    expect(kept).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(calls.update).toEqual([DID, DID])
    expect(notices().filter((n) => n.sessionId === 'hold-kept').map((n) => n.state)).toEqual(['updating', 'failed'])
    kept!.kill()
    second!.kill()
  })

  // 2.1.3-beta.38 (the remote cutover): the tab's Restart took the usual path once, saying why, until then.
  it('an update that could not reach the machine holds nothing: the tab says so, and its next start and the next tab to start there run the update again', async () => {
    const { machines, calls } = machinesWith(() => BETA31, async () => ({ ok: false, unreachable: true }))
    plugIn(machines)
    const plain = { ssh: { ...SSH_TAB, detachable: false } }
    const first = open('unr-plain', plain)
    await flush()
    expect(notices().map((n) => n.state)).toEqual(['updating', 'failed'])
    first!.kill()
    expect(updateFailedLately(DID)).toBe(false)
    // The machine answers now (the VPN is up): the tab's next start, and a
    // tab opened beside it, run the update again.
    const next = open('unr-plain', plain)
    expect(next).toBeInstanceOf(HelperUpdateWait)
    await flush()
    const other = open('unr-plain-2', plain)
    expect(other).toBeInstanceOf(HelperUpdateWait)
    await flush()
    expect(calls.update).toEqual([DID, DID, DID])
    next!.kill(); other!.kill()
  })

  it('a tab the user opens opens the asking window before its update runs (a key passphrase may be asked); a restored tab asks nothing', async () => {
    const order: string[] = []
    const signIn: SshSignIn = { problem: () => null, lease: async () => null, retry: (t) => { order.push(`retry ${t.host}`) }, asking: (t) => { order.push(`asking ${t.host}`) }, close: async () => {} }
    const { machines } = machinesWith(() => BETA31, async () => { order.push('update'); return { ok: true, installed: true } })
    plugIn(machines, signIn)
    const opened = open('ask-open', { remoteVia: 'helper' })
    await flush()
    expect(order).toEqual(['asking rocky.lan', 'update'])
    opened!.kill()
    order.length = 0
    resetHelperUpdates()
    noteRestoredRemoteTabs([{ id: 'ask-restored' }])
    const restored = open('ask-restored', { remoteVia: 'helper' })
    await flush()
    expect(order).toEqual(['update'])
    restored!.kill()
  })

  it('Retry after a failed update is the user\'s own press, as Check is: a refused saved password is tried again and its ssh may ask', async () => {
    const order: string[] = []
    const signIn: SshSignIn = { problem: () => null, lease: async () => null, retry: (t) => { order.push(`retry ${t.host}`) }, asking: (t) => { order.push(`asking ${t.host}`) }, close: async () => {} }
    const { machines } = machinesWith(() => BETA31, async () => { order.push('update'); return { ok: false, code: 'self-test-failed' } })
    plugIn(machines, signIn)
    noteRestoredRemoteTabs([{ id: 'retry-1' }])
    const pty = open('retry-1', { remoteVia: 'helper' })
    await flush()
    expect(order).toEqual(['update'])
    expect(notices().map((n) => n.state)).toEqual(['updating', 'failed'])
    pty!.kill()
    // Retry: the tab's Restart. Restored or not, it is the user's press.
    const again = open('retry-1', { remoteVia: 'helper' })
    await flush()
    expect(order).toEqual(['update', 'retry rocky.lan', 'update'])
    again!.kill()
    // A start after that, with no failure between, is not a Retry.
    expect(order.filter((o) => o.startsWith('retry'))).toHaveLength(1)
  })

  // 2.1.3-beta.38 (the remote cutover): it took the usual path and stayed there (under tmux) until then.
  it('a failed update: an SSH Persistent tab says so with Retry, and its Retry runs the update again; it never takes the usual path', async () => {
    const { machines, calls } = machinesWith(() => BETA31, async () => ({ ok: false, unreachable: true }))
    plugIn(machines)
    const pty = open('fail-tmux')
    await flush()
    pty!.kill()
    expect(notices().map((n) => n.state)).toEqual(['updating', 'failed'])
    const again = open('fail-tmux')
    expect(again).toBeInstanceOf(HelperUpdateWait)
    await flush()
    again!.kill()
    expect(calls.update).toEqual([DID, DID])
  })

  it('a tab closed while it waits hears nothing more', async () => {
    let done: (r: HelperUpdateResult) => void = () => {}
    const { machines } = machinesWith(() => BETA31, () => new Promise((res) => { done = res }))
    plugIn(machines)
    const pty = open('closed-1', { remoteVia: 'helper' })
    pty!.kill()
    done({ ok: true, installed: true })
    await flush()
    expect(notices().map((n) => n.state)).toEqual(['updating'])
  })

  // 2.1.3-beta.38 (the remote cutover): it took the usual path until then.
  it('the legacy starting point: a tab whose machine is not added starts nothing and runs no update', () => {
    const { machines, calls } = machinesWith(() => undefined, async () => ({ ok: true, installed: true }))
    plugIn(machines)
    const pty = open('legacy-1')
    expect(pty).not.toBeNull()
    expect(pty).not.toBeInstanceOf(HelperUpdateWait)
    pty!.kill()
    expect(calls.update).toEqual([])
    expect(notices()).toEqual([])
  })
})

describe('the update is bounded and one per machine', () => {
  const deps = (update: () => Promise<HelperUpdateResult>): HelperUpdateDeps & { n: () => number } => {
    let n = 0
    return { machines: { updateHelper: () => { n += 1; return update() }, sweepEarlier: async () => ({ swept: false, kept: 0 }), get: () => BETA31 } as never, bundledSha256: () => NEW, log: (l) => logs.push(l), n: () => n }
  }

  it('an update with no answer ends as No answer, and the next connection tries again', async () => {
    const d = deps(() => new Promise(() => {}))
    expect(await updateHelperOnce(d, DID, 20)).toEqual({ ok: false, code: 'no-answer' })
    void updateHelperOnce(d, DID, 20)
    await flush()
    expect(d.n()).toBe(2)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 3): a tab whose command needs its machine's ssh shell read asks the update to run its Check
  // even where the helper is this build's; this run remembers that it read, so a second such tab is told it is not supported.
  it('a read of the ssh shell is the update with its flag, remembered for this run once it ran, and never by an update that joined another', async () => {
    const seen: unknown[] = []
    const d: HelperUpdateDeps = { machines: { updateHelper: async (_did: unknown, _want: unknown, readShell?: boolean) => { seen.push(readShell); return { ok: true, installed: false } }, sweepEarlier: async () => ({ swept: false, kept: 0 }), get: () => BETA31 } as never, bundledSha256: () => NEW, log: (l) => logs.push(l) }
    expect(shellReadThisRun(DID)).toBe(false)
    await updateHelperOnce(d, DID)
    expect(seen).toEqual([false])
    expect(shellReadThisRun(DID)).toBe(false)
    await updateHelperOnce(d, DID, undefined, true)
    expect(seen).toEqual([false, true])
    expect(shellReadThisRun(DID)).toBe(true)
    expect(shellReadThisRun('0'.repeat(32))).toBe(false)
    resetHelperUpdates()
    expect(shellReadThisRun(DID)).toBe(false)
    // One that finds an update running joins it: that run did not read the shell, so none is remembered.
    let release: () => void = () => {}
    const slow: HelperUpdateDeps = { ...d, machines: { updateHelper: () => new Promise((res) => { release = () => res({ ok: true, installed: false }) }), sweepEarlier: async () => ({ swept: false, kept: 0 }), get: () => BETA31 } as never }
    const first = updateHelperOnce(slow, DID)
    const joined = updateHelperOnce(slow, DID, undefined, true)
    await flush()
    release()
    await Promise.all([first, joined])
    expect(shellReadThisRun(DID)).toBe(false)
  })

  // The review's finding (15 Dec 2026): the read was remembered before it ran, so a Check that failed or could not reach the
  // machine still counted as a read, and the Retry said Shell not supported, a reason that was never found.
  it('a read of the ssh shell that failed, or could not reach the machine, is not remembered: its Retry reads again and the route says so, not Shell not supported', async () => {
    let answer: HelperUpdateResult = { ok: false, unreachable: true }
    const d: HelperUpdateDeps = { machines: { updateHelper: async () => answer, sweepEarlier: async () => ({ swept: false, kept: 0 }), get: () => BETA31 } as never, bundledSha256: () => NEW, log: (l) => logs.push(l) }
    // A Windows machine whose record names no ssh shell this build runs a command in (a record of a build before this one).
    const MACHINE: RemoteMachineRecord = {
      ...CURRENT, host: 'win.lan', user: 'ops', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', logind: undefined,
      helper: { ...CURRENT.helper, path: 'windows-x64/aicc-helper.exe' }, flavour: 'windows', outerShell: 'pwsh', outerShellPath: undefined, systemRoot: 'C:\\Windows', jobReading: 'left',
    }
    const retry = () => routeSshTab({ platform: 'win32', ssh: { host: 'h', port: 22, username: 'u', remotePath: '~', detachable: false, postCommand: 'cd x' }, shellOnly: false, machine: MACHINE, bundledSha256: () => NEW, ...(shellReadThisRun(DID) ? { shellRead: true as const } : {}) })
    for (const failed of [{ ok: false, unreachable: true }, { ok: false, code: 'no-answer' }] as HelperUpdateResult[]) {
      answer = failed
      await updateHelperOnce(d, DID, undefined, true)
      expect(shellReadThisRun(DID), JSON.stringify(failed)).toBe(false)
      expect(retry(), JSON.stringify(failed)).toEqual(expect.objectContaining({ via: 'helper', readShell: true }))
    }
    // A Check that completed read it: the next such tab is told it is not supported.
    answer = { ok: true, installed: false }
    await updateHelperOnce(d, DID, undefined, true)
    expect(shellReadThisRun(DID)).toBe(true)
    expect(retry()).toEqual(expect.objectContaining({ via: 'nothing', reason: 'windowsShell' }))
  })

  it('an update that throws ends as No answer, never a throw', async () => {
    const d = deps(async () => { throw new Error('boom') })
    expect(await updateHelperOnce(d, DID)).toEqual({ ok: false, code: 'no-answer' })
  })

  it('an update that failed is remembered for a while, and one that passed forgets it', async () => {
    let ok = false
    const d = deps(async () => (ok ? { ok: true, installed: true } : { ok: false, code: 'no-answer' }))
    await updateHelperOnce(d, DID)
    expect(updateFailedLately(DID)).toBe(true)
    expect(updateFailedLately(DID, Date.now() + UPDATE_FAILED_HOLD_MS + 1)).toBe(false)
    ok = true
    await updateHelperOnce(d, DID)
    expect(updateFailedLately(DID)).toBe(false)
  })

  it('an update that could not reach the machine is not remembered (its next connection tries again); a failure after it answered is, and an unreachable one after it leaves that as it was', async () => {
    const unreachable = deps(async () => ({ ok: false, unreachable: true }))
    await updateHelperOnce(unreachable, DID)
    expect(updateFailedLately(DID)).toBe(false)
    await updateHelperOnce(deps(async () => ({ ok: false, code: 'self-test-failed' })), DID)
    expect(updateFailedLately(DID)).toBe(true)
    await updateHelperOnce(unreachable, DID)
    expect(updateFailedLately(DID)).toBe(true)
  })

  it('an update that installed this build\'s helper reads the machine\'s accounts again (once per update, not per tab)', async () => {
    const read: string[] = []
    const d = { ...deps(async () => ({ ok: true, installed: true })), onInstalled: (did: string) => { read.push(did) } }
    await Promise.all([updateHelperOnce(d, DID), updateHelperOnce(d, DID)])
    expect(read).toEqual([DID])
    const none = { ...deps(async () => ({ ok: true, installed: false })), onInstalled: (did: string) => { read.push(did) } }
    await updateHelperOnce(none, DID)
    expect(read).toEqual([DID])
  })

  it('a session that ends sweeps the earlier copy once, only where one was kept', async () => {
    vi.useFakeTimers()
    const swept: string[] = []
    const m = (earlierKept?: number) => ({ machines: { get: () => ({ ...CURRENT, ...(earlierKept ? { earlierKept } : {}) }), sweepEarlier: async (did: string) => { swept.push(did); return { swept: true, kept: 0 } } } as never, log: (l: string) => logs.push(l) })
    sweepEarlierSoon(m(), DID)
    sweepEarlierSoon(m(1), DID)
    sweepEarlierSoon(m(1), DID)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(swept).toEqual([DID])
  })

  it('a sweep whose machine list throws at the call is logged, never thrown out of its timer (an uncaught exception ends the app)', async () => {
    vi.useFakeTimers()
    const m = { machines: { get: () => ({ ...CURRENT, earlierKept: 1 }), sweepEarlier: (): never => { throw new Error('EBUSY: resource busy or locked') } } as never, log: (l: string) => logs.push(l) }
    sweepEarlierSoon(m, DID)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(logs.some((l) => l.includes('its earlier helper copies were not swept (EBUSY: resource busy or locked)'))).toBe(true)
  })
})

describe('the notice main sends is read strictly', () => {
  it('reads a state with its reason, and refuses what is off', () => {
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'failed', code: 'no-answer', data: 'x', unreachable: true })).toEqual({ sessionId: 't', state: 'failed', code: 'no-answer', data: 'x', unreachable: true })
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'updated', code: 'no-answer' })).toEqual({ sessionId: 't', state: 'updated' })
    // 2.1.3-beta.39 (lane LEG39, PR 1): `again` is the tab starting again by its own Restart for a reason of its own (its tmux session was gone), with no update, no code and nothing else.
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'again', code: 'no-answer', data: 'x', unreachable: true })).toEqual({ sessionId: 't', state: 'again' })
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'other' })).toBeNull()
    expect(readHelperUpdateNotice({ sessionId: '', state: 'updated' })).toBeNull()
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'failed', code: 'not-a-code' })).toBeNull()
    expect(readHelperUpdateNotice({ sessionId: 't', state: 'failed', data: 'x'.repeat(401) })).toBeNull()
  })

  it('a failure\'s reason is one line: Not reachable, the code\'s line, or the machine\'s words', () => {
    expect(helperUpdateReason({ unreachable: true, code: 'no-answer' })).toBe('Not reachable')
    expect(helperUpdateReason({ code: 'self-test-failed' })).toBe('Self-test: Failed')
    expect(helperUpdateReason({ data: 'no space left on device.' })).toBe('no space left on device')
  })
})

// ---- The machine: the Check's own install, with no user press ----------------

const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: OLD, size: 4096, folder: `0.1.0-${OLD.slice(0, 12)}` }
const UPDATED: BundledHostHelper = { ...HELPER, version: '0.2.0', sha256: NEW, folder: `0.2.0-${NEW.slice(0, 12)}` }
const CONFIGS = [{ id: 'cfg-key', label: 'Rocky', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } }]

function linuxHost(helper: () => BundledHostHelper, over: Partial<Record<ExecCall['script'], (c: ExecCall) => FakeAnswer>> = {}) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const custom = over[c.script]
      if (custom) return custom(c)
      const n = c.values[0]
      const sha = (): string => helper().sha256
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', 'host-name': Buffer.from('Rocky').toString('hex'), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '', 'il-path': '/usr/bin:/bin', 'il-claude': '/home/dev/.local/bin/claude' }) }
        case 'install': return { stdout: result(n, { hash: sha() }) }
        case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${sha()}\naicc-helper ${helper().version}\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${sha()}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
        case 'list': return { stdout: `AICC-HASH ${n} ok ${sha()}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
        default: return { code: 1 }
      }
    },
  }
}

function memoryStore(): MachineStore {
  const s: { value: unknown; read: () => unknown; write: (v: unknown) => void } = { value: null, read: () => s.value, write: (v) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s
}

/** A machine a beta.31 build added (HELPER there), this build carrying UPDATED. */
async function beta31Machine(opts: { helperThere?: boolean } = {}) {
  let bundled = HELPER
  const retries: unknown[] = []
  const ssh = new FakeSsh(linuxHost(() => bundled))
  ssh.signIn = { problem: () => null, lease: async () => null, retry: (t) => { retries.push(t) }, close: async () => {} }
  const store = memoryStore()
  const m = new RemoteMachines({ runner: ssh, store, bundled: async () => ({ ok: true, helpers: [bundled] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: (l) => logs.push(l) })
  const q = await m.prepare(CONFIGS, 'cfg-key')
  if (!q.ok) throw new Error(q.message)
  await m.add(q.token)
  const did = m.list()[0].did
  const there = opts.helperThere === false ? [] : [`helper/${HELPER.folder}/aicc-helper`]
  const tree = new DeviceTree(['owner', ...there, 'sessions/', 'store/'], opts.helperThere === false ? {} : { [`helper/${HELPER.folder}/aicc-helper`]: 'x'.repeat(4096) })
  bundled = UPDATED
  const host = linuxHost(() => UPDATED)
  ssh.host = { answer: (c) => tree.answer(c) ?? host.answer(c) }
  ssh.calls.length = 0
  retries.length = 0
  logs = []
  return { m, did, tree, ssh, retries, store, want: () => NEW }
}

/** A kept session's settings file naming the helper in `rec`'s folder. */
function keptFiles(rec: RemoteMachineRecord, sid: string): string {
  const helper = remoteHelperCommands(rec, sid)
  const launch = claudeRemoteLaunch.launch({ reconnect: false, cwd: '/home/dev', settings: null, tools: true }, rec, helper, [])
  return launch.files.find((x) => x.name === 'settings.json')!.content
}

describe('the machine: the Check\'s own install, run by a tab\'s start', () => {
  it('a beta.31 machine gets this build\'s helper, through the same steps as Check, with no user press', async () => {
    const { m, did, ssh, retries } = await beta31Machine()
    const r = await m.updateHelper(did, () => NEW)
    expect(r).toEqual({ ok: true, installed: true })
    expect(m.list()[0].helper.sha256).toBe(NEW)
    expect(m.list()[0].check.ok).toBe(true)
    const scripts = ssh.calls.map((c) => c.script)
    for (const s of ['probe', 'install', 'commit', 'version', 'selftest', 'sweep'] as const) expect(scripts, s).toContain(s)
    // The user's own press retries a refused saved password; an update does not.
    expect(retries).toEqual([])
  })

  it('a machine with no helper there at all (removed by hand) gets this build\'s', async () => {
    const { m, did } = await beta31Machine({ helperThere: false })
    expect(await m.updateHelper(did, () => NEW)).toEqual({ ok: true, installed: true })
  })

  // 2.1.3-beta.39 (lane LEG39, PR 3): a tab whose post-connect command needs the machine's ssh shell read runs the Check
  // even where this build's helper is there already (readShell); without that flag such a machine needs nothing.
  it('a machine with this build\'s helper needs nothing, unless its ssh shell is to be read: then its Check runs', async () => {
    const { m, did, ssh } = await beta31Machine()
    expect(await m.updateHelper(did, () => NEW)).toEqual({ ok: true, installed: true })
    ssh.calls.length = 0
    expect(await m.updateHelper(did, () => NEW)).toEqual({ ok: true, installed: false })
    expect(ssh.calls).toEqual([])
    expect(await m.updateHelper(did, () => NEW, true)).toEqual({ ok: true, installed: false })
    expect(ssh.calls.some((c) => c.script === 'probe')).toBe(true)
  })

  it('a Check already running there is waited for, and its result is enough: one install', async () => {
    const { m, did, ssh } = await beta31Machine()
    const check = m.check(did)
    const r = await m.updateHelper(did, () => NEW)
    await check
    expect(r).toEqual({ ok: true, installed: false })
    expect(ssh.calls.filter((c) => c.script === 'install')).toHaveLength(1)
  })

  it('a machine that cannot be reached is a state, not an error loop', async () => {
    const { m, did, ssh } = await beta31Machine()
    ssh.host = { answer: () => ({ code: 255, stderr: 'ssh: connect to host rocky.lan port 22: Connection refused' }) }
    expect(await m.updateHelper(did, () => NEW)).toEqual({ ok: false, unreachable: true })
    expect(m.list()[0].helper.sha256).toBe(OLD)
  })

  // Lane L15 review (BLOCKER): a failed update must not turn a passing Check
  // into a failed one, or the route stops at notChecked ("press Check") and
  // neither Retry nor the next connection runs the update again.
  const ROUTE = (rec: RemoteMachineRecord, over: Partial<Parameters<typeof routeSshTab>[0]> = {}) => routeSshTab({ platform: 'win32', ssh: SSH_TAB, shellOnly: false, machine: rec, bundledSha256: () => NEW, ...over })
  const MARKED = { standing: { marked: true, configUnderTmux: false } }
  for (const [name, fail] of [
    ['it cannot be reached', (base: FakeHost) => ({ answer: () => ({ code: 255, stderr: 'ssh: connect to host rocky.lan port 22: Connection refused' }) }) as FakeHost],
    ['its self-test fails', (base: FakeHost) => ({ answer: (c: ExecCall) => (c.script === 'selftest' ? { stdout: `AICC-HASH ${c.values[0]} ok ${NEW}\nAICC-RESULT ${c.values[0]} {"ok":false,"helper":"0.2.0","checks":[{"name":"frames","ok":false}]}\n` } : base.answer(c)) }) as FakeHost],
  ] as const) {
    // 2.1.3-beta.38 (the remote cutover): an unmarked one took the usual path until then.
    it(`an update that fails because ${name} leaves the machine checked: a kept tab waits for the update again, an unmarked one starts nothing (Retry), and the next update installs`, async () => {
      const { m, did, ssh } = await beta31Machine()
      const checked = m.list()[0].check
      const good = ssh.host
      ssh.host = fail(good)
      const r = await m.updateHelper(did, () => NEW)
      expect(r.ok).toBe(false)
      const after = m.list()[0]
      // Its last Check's answer stands, whole.
      expect(after.check).toEqual(checked)
      expect(after.check.ok).toBe(true)
      expect(after.helper.sha256).toBe(OLD)
      // The route: the update again for a tab the helper takes, never notChecked.
      expect(ROUTE(after, MARKED)).toMatchObject({ via: 'helper', otherHelper: true })
      // An unmarked tab (a plain SSH one: this record read no logind, so an SSH Persistent one keeps the usual path).
      const PLAIN = { ssh: { ...SSH_TAB, detachable: false } }
      expect(ROUTE(after, PLAIN)).toMatchObject({ via: 'helper', otherHelper: true })
      expect(ROUTE(after, { ...PLAIN, otherHelperFailed: true })).toEqual({ via: 'nothing', reason: 'oldHelper', why: ROUTE_WHY.oldHelper, step: HELPER_ONLY_STEP.oldHelper })
      // The next connection (or Retry): the install runs again, and passes.
      ssh.host = good
      ssh.calls.length = 0
      expect(await m.updateHelper(did, () => NEW)).toMatchObject({ ok: true })
      expect(ssh.calls.map((c) => c.script)).toEqual(expect.arrayContaining(['probe', 'version', 'selftest']))
      expect(m.list()[0].helper.sha256).toBe(NEW)
      expect(m.list()[0].check.ok).toBe(true)
    })
  }

  it('a Check the user presses that fails still says so on the record (only an update leaves it as it was)', async () => {
    const { m, did, ssh } = await beta31Machine()
    ssh.host = { answer: () => ({ code: 255, stderr: 'ssh: connect to host rocky.lan port 22: Connection refused' }) }
    expect((await m.check(did)).ok).toBe(false)
    expect(m.list()[0].check).toMatchObject({ ok: false, unreachable: true })
  })

  it('a sweep of earlier copies running there is waited for: the update then runs, never answered busy', async () => {
    const { m, did, ssh } = await beta31Machine()
    // Its record says an earlier copy was kept for a session there (sweepEarlier runs only then).
    const store = m as unknown as { load(): { machines: RemoteMachineRecord[] }; save(f: unknown): void }
    const f = store.load()
    f.machines = f.machines.map((x) => ({ ...x, earlierKept: 1 }))
    store.save(f)
    // A session there ended: its sweep starts, and a tab's start asks for the update meanwhile.
    const sweeping = m.sweepEarlier(did)
    const update = m.updateHelper(did, () => NEW)
    expect((await sweeping).swept).toBe(true)
    expect(await update).toEqual({ ok: true, installed: true })
    // The sweep ran first, then the update's own install.
    const scripts = ssh.calls.map((c) => c.script)
    expect(scripts.indexOf('sweep')).toBeLessThan(scripts.indexOf('install'))
    expect(m.list()[0].helper.sha256).toBe(NEW)
  })

  // Second review round (MINOR): sweepEarlier is called from a timer
  // (sweepEarlierSoon), where a throw is an uncaught exception, which the app
  // rethrows. Records that stop reading (a busy file, one that does not parse)
  // are the call's rejection, as when sweepEarlier was async.
  it('a sweep of earlier copies is a rejection, never a throw, when the records stop reading; the timer that runs it logs that', async () => {
    const { m, did, store } = await beta31Machine()
    const f = (m as unknown as { load(): { machines: RemoteMachineRecord[] }; save(f: unknown): void })
    const file = f.load()
    file.machines = file.machines.map((x) => ({ ...x, earlierKept: 1 }))
    f.save(file)
    let call: Promise<unknown> | undefined
    const reads = store.read
    store.read = () => { throw new Error('EBUSY: resource busy or locked') }
    expect(() => { call = m.sweepEarlier(did) }).not.toThrow()
    await expect(call).rejects.toThrow('EBUSY: resource busy or locked')
    store.read = reads
    // The timer, with the records reading when it is set and not when it fires.
    vi.useFakeTimers()
    sweepEarlierSoon({ machines: m, log: (l) => logs.push(l) }, did)
    store.read = () => { throw new Error('EBUSY: resource busy or locked') }
    await vi.advanceTimersByTimeAsync(10_000)
    expect(logs.some((l) => l.includes('its earlier helper copies were not swept (EBUSY: resource busy or locked)'))).toBe(true)
  })

  it('a self-test that fails gives a reason in one line, never a paragraph', async () => {
    const { m, did, ssh } = await beta31Machine()
    const base = ssh.host
    ssh.host = { answer: (c) => (c.script === 'selftest' ? { stdout: `AICC-HASH ${c.values[0]} ok ${NEW}\nAICC-RESULT ${c.values[0]} {"ok":false,"helper":"0.2.0","checks":[{"name":"frames","ok":false}]}\n` } : base.answer(c)) }
    const r = await m.updateHelper(did, () => NEW)
    expect(r.ok).toBe(false)
    const line = helperUpdateReason(r.ok ? {} : r)
    expect(line.length).toBeGreaterThan(0)
    expect(line).not.toMatch(/[\r\n]|\.$/)
  })

  it('the earlier copy a kept session uses stays at the update and at a sweep while it runs, and goes once that session ends', async () => {
    const { m, did, tree } = await beta31Machine()
    const SID = 'rm0123456789abcdef0123456789abcd'
    tree.paths.add(`sessions/${SID}/settings.json`)
    tree.contents.set(`sessions/${SID}/settings.json`, keptFiles(m.list()[0], SID))
    tree.paths.add(`store/${SID}.json`)
    expect(await m.updateHelper(did, () => NEW)).toEqual({ ok: true, installed: true, earlierKept: 1 })
    expect(tree.names('helper')).toEqual([HELPER.folder, UPDATED.folder])
    expect(m.list()[0].earlierKept).toBe(1)
    // Not before: the session still runs there.
    expect(await m.sweepEarlier(did)).toEqual({ swept: true, kept: 1 })
    expect(tree.names('helper')).toEqual([HELPER.folder, UPDATED.folder])
    // Its session ends: its holder's record and its folder go.
    tree.paths.delete(`store/${SID}.json`)
    tree.paths.delete(`sessions/${SID}/settings.json`)
    tree.contents.delete(`sessions/${SID}/settings.json`)
    expect(await m.sweepEarlier(did)).toEqual({ swept: true, kept: 0 })
    expect(tree.names('helper')).toEqual([UPDATED.folder])
    expect(m.list()[0].earlierKept).toBeUndefined()
    // Nothing kept: no sweep runs at the next session's end.
    expect(await m.sweepEarlier(did)).toEqual({ swept: false, kept: 0 })
  })
})
