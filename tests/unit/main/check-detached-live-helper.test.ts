/**
 * ssh:checkDetachedLive for a session the session helper keeps (plan
 * 2.1.3-beta.19 section 1.2): a left-running 'helper'
 * entry's liveness is list mode's answer on its machine (one exec).
 *
 * 2.1.3-beta.40 (lane LEG39, PR 6, review round 2): the old SSH path's second
 * check, tmux over a connection of its own, is deleted with the path and is NOT
 * rebuilt. A session an earlier build left under tmux is never asked after, so
 * it is never read as gone: a question with no helper-kept id answers
 * 'unverified' with nothing asked, and a question that holds both kinds asks
 * list mode for the kept ids only and returns every other id as still running
 * (nothing is pruned on a guess). The REAL remote-helper module is behind the
 * handler here, with a machine added and a fake ssh that would answer a tmux
 * probe (it prints a tmux's own "checked" line): a tmux id must never reach it,
 * and no sign-in's retry (the user's press) or lease is taken by this check.
 *
 * Mutants this must catch: a tmux-only question answered verified and empty
 * (its cards pruned as dead); the other ids dropped from a verified answer; a
 * tmux id asked of the machine over ssh; the check taking the sign-in's retry;
 * a helper id the list does not name read as running.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ChildProcess } from 'child_process'
import type { SshRunner, SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { SshSignIn } from '../../../src/main/remote-helper/askpass'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { FakeChild } from '../remote-helper/fake-ssh'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(),
}))
const remoteHelperLiveness = vi.fn(async (_t: unknown, ids: readonly string[]) => ({ outcome: 'verified' as 'verified' | 'unverified', liveSessionIds: [...ids] }))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  remoteHelperLiveness: (t: unknown, ids: readonly string[]) => remoteHelperLiveness(t, ids),
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => (key === 'configs' ? [{ id: 'cfgA', sessionType: 'ssh', sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' } }] : null),
}))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => undefined }))
let registryOnDisk: unknown[] = []
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => registryOnDisk }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { setRemoteHelperDeps } = await import('../../../src/main/remote-helper')
const { IPC } = await import('../../../src/shared/ipc-channels')
registerPtyHandlers(() => ({} as never))
const check = handlers.get(IPC.SSH_CHECK_DETACHED_LIVE)!

const DID = '0123456789abcdef0123456789abcdef'
const SHA = 'a'.repeat(64)
const PI: RemoteMachineRecord = {
  did: DID, host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}

/** The ssh the machine would be reached through, and what was asked of it: every exec's command, and the sign-in's retries (the user's press) and leases. */
const execs: string[] = []
const retries: SshTarget[] = []
const leases: SshTarget[] = []
function plugIn(): void {
  let pid = 49000
  const signIn: SshSignIn = {
    problem: () => null,
    lease: async (t) => { leases.push(t); return null },
    retry: (t) => { retries.push(t) },
    close: async () => { /* nothing held */ },
  }
  // A machine whose tmux answers: a probe built the old way would read this as "tmux answered, no session runs".
  const runner: SshRunner = {
    sshPath: () => 'ssh',
    env: () => ({ PATH: '/usr/bin' }),
    version: async () => [9, 5],
    signIn,
    spawn: ((_f: string, args: readonly string[]) => {
      execs.push(args[args.length - 1] ?? '')
      const child = new FakeChild(pid++)
      child.stdin.on('finish', () => setImmediate(() => { child.stdout.write('CCC_TMUX_CHECKED\n'); child.finish(0) }))
      return child as unknown as ChildProcess
    }) as SshRunner['spawn'],
  }
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => PI, get: () => PI, list: () => [PI], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => { /* not read here */ },
    registry: () => [],
  })
}

const entry = (sessionId: string, over: Record<string, unknown> = {}) => ({
  sessionId, configId: 'cfgA', host: 'pi.lan', username: 'dev', remotePath: '~/work', port: 22, runtime: { type: 'host' }, mux: 'tmux', label: 'Pi', detachedAt: 1, ...over,
})
const kept = (sessionId: string) => entry(sessionId, { mux: 'helper', did: DID })

/** Nothing was asked of the machine over ssh by this check, and no sign-in was taken (neither a retry, which is the user's press, nor a lease). */
function expectNoSshAsked(): void {
  expect(execs).toEqual([])
  expect(retries).toEqual([])
  expect(leases).toEqual([])
}

beforeEach(() => {
  remoteHelperLiveness.mockClear()
  remoteHelperLiveness.mockImplementation(async (_t, ids) => ({ outcome: 'verified', liveSessionIds: [...ids] }))
  registryOnDisk = []
  execs.length = 0
  retries.length = 0
  leases.length = 0
  plugIn()
})
afterEach(() => setRemoteHelperDeps(null))

describe('ssh:checkDetachedLive: a helper entry\'s liveness is list mode\'s', () => {
  it('helper entries only: one list on their machine, and nothing else over ssh', async () => {
    registryOnDisk = [kept('kept-1'), kept('kept-2')]
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'verified', liveSessionIds: ['kept-1'] }))
    const res = await check({}, { configId: 'cfgA', sessionIds: ['kept-1', 'kept-2'] })
    expect(remoteHelperLiveness).toHaveBeenCalledTimes(1)
    expect(remoteHelperLiveness.mock.calls[0][0]).toMatchObject({ host: 'pi.lan', port: 22, username: 'dev' })
    expect(remoteHelperLiveness.mock.calls[0][1]).toEqual(['kept-1', 'kept-2'])
    expect(res).toEqual({ outcome: 'verified', liveSessionIds: ['kept-1'] })
    expectNoSshAsked()
  })

  it('a list that did not answer makes the whole answer unverified (nothing pruned)', async () => {
    registryOnDisk = [kept('kept-1')]
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'unverified', liveSessionIds: [] }))
    expect(await check({}, { configId: 'cfgA', sessionIds: ['kept-1'] })).toEqual({ outcome: 'unverified', liveSessionIds: [] })
  })

  it('no ids: verified and empty, and nothing is asked', async () => {
    expect(await check({}, { configId: 'cfgA', sessionIds: [] })).toEqual({ outcome: 'verified', liveSessionIds: [] })
    expect(remoteHelperLiveness).not.toHaveBeenCalled()
    expectNoSshAsked()
  })
})

describe('ssh:checkDetachedLive: a session left under tmux is never asked after, so never read as gone', () => {
  it('sessions left under tmux only: unverified, with no list and no ssh asked and no sign-in taken (even where a tmux would answer)', async () => {
    registryOnDisk = [entry('tmux-1'), entry('tmux-2')]
    const res = await check({}, { configId: 'cfgA', sessionIds: ['tmux-1', 'tmux-2'] })
    expect(res).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    expect(remoteHelperLiveness).not.toHaveBeenCalled()
    expectNoSshAsked()
  })

  it('an id the registry does not know is no helper entry: unverified, nothing asked', async () => {
    registryOnDisk = []
    expect(await check({}, { configId: 'cfgA', sessionIds: ['unknown-1'] })).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    expect(remoteHelperLiveness).not.toHaveBeenCalled()
    expectNoSshAsked()
  })

  it('both kinds: list mode is asked its own ids only; a kept id it does not name is gone, and the tmux id stays in the live list', async () => {
    registryOnDisk = [kept('kept-1'), kept('kept-2'), entry('tmux-1')]
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'verified', liveSessionIds: ['kept-2'] }))
    const res = await check({}, { configId: 'cfgA', sessionIds: ['kept-1', 'tmux-1', 'kept-2'] })
    expect(remoteHelperLiveness).toHaveBeenCalledTimes(1)
    expect(remoteHelperLiveness.mock.calls[0][1]).toEqual(['kept-1', 'kept-2'])
    // kept-1 alone is read as gone (the list was answered and does not name it); tmux-1 is never read as gone.
    expect(res).toEqual({ outcome: 'verified', liveSessionIds: ['kept-2', 'tmux-1'] })
    expectNoSshAsked()
  })

  it('both kinds, the list not answering: unverified, whole (nothing is pruned on half an answer)', async () => {
    registryOnDisk = [kept('kept-1'), entry('tmux-1')]
    remoteHelperLiveness.mockImplementation(async () => ({ outcome: 'unverified', liveSessionIds: [] }))
    expect(await check({}, { configId: 'cfgA', sessionIds: ['kept-1', 'tmux-1'] })).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    expectNoSshAsked()
  })

  it('every id that is not kept comes back live next to the list\'s own, however many there are', async () => {
    registryOnDisk = [entry('tmux-1'), kept('kept-1'), entry('tmux-2')]
    const res = await check({}, { configId: 'cfgA', sessionIds: ['tmux-1', 'kept-1', 'tmux-2', 'unknown-9'] }) as { outcome: string; liveSessionIds: string[] }
    expect(res.outcome).toBe('verified')
    expect([...res.liveSessionIds].sort()).toEqual(['kept-1', 'tmux-1', 'tmux-2', 'unknown-9'])
    expect(remoteHelperLiveness.mock.calls[0][1]).toEqual(['kept-1'])
  })
})
