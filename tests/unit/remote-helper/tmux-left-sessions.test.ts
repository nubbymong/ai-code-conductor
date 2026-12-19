/**
 * A session an earlier build left running under tmux with NO tab open (2.1.3-beta.40,
 * lane LEG39, PR 6, review round 1): ended by Remove of its Remote Resumable card
 * (endLeftTmuxSession), through the migration's ender over the machine's own runner and
 * sign-in (upgrade/end-left-tmux.ts). Review round 2: the card's liveness check does NOT
 * ask tmux (a tmux probe was written in round 1 and deleted again: it read a tmux that
 * could not talk to its server as "none run" and took the user's sign-in press for a
 * background check); see check-detached-live-helper.test.ts.
 *
 * Mutants this must catch: an End with no machine added that still runs an exec; an End
 * on a Windows machine; an End that answers completed when the exec failed; an End that
 * does not take the sign-in's press (retry) for the machine's own host, port and user.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { endLeftTmuxSession, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { ChildProcess } from 'child_process'
import { FakeChild, FakeSsh } from './fake-ssh'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const WINDOWS: RemoteMachineRecord = { ...LINUX, did: 'fedcba9876543210fedcba9876543210', host: 'win.lan', os: 'Windows', flavour: 'windows' } as RemoteMachineRecord
const TARGET = { host: 'rocky.lan', port: 22, username: 'dev' }

let machine: RemoteMachineRecord | undefined
let logs: string[] = []
let ssh: ExecSsh
let answer: { code?: number } = {}

/** A fake ssh that answers the ender's own execs (the tmux kill), which are not the helper's fixed scripts, recording each, and the sign-in's calls (the user's press, and the lease). */
class ExecSsh extends FakeSsh {
  readonly commands: string[] = []
  /** The sign-in's calls in order: `retry` is the user's press, `lease` is one ssh's own. */
  readonly signInOrder: string[] = []
  constructor() {
    super({ answer: () => ({ code: 1 }) })
    let pid = 48000
    const at = (t: SshTarget) => `${t.user}@${t.host}:${t.port}`
    this.signIn = {
      problem: () => null,
      lease: async (t) => { this.signInOrder.push(`lease ${at(t)}`); return null },
      retry: (t) => { this.signInOrder.push(`retry ${at(t)}`) },
      asking: (t) => { this.signInOrder.push(`asking ${at(t)}`) },
      close: async () => { /* nothing held */ },
    }
    this.spawn = ((_file: string, args: readonly string[]): ChildProcess => {
      const command = args[args.length - 1] ?? ''
      this.commands.push(command)
      const child = new FakeChild(pid++)
      child.stdin.on('finish', () => setImmediate(() => child.finish(answer.code ?? 0)))
      return child as unknown as ChildProcess
    }) as typeof this.spawn
  }
}

function plugIn(): void {
  ssh = new ExecSsh()
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => (machine ? [machine] : []), installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    registry: () => [],
  })
}

beforeEach(() => {
  machine = LINUX
  logs = []
  answer = {}
  plugIn()
})
afterEach(() => setRemoteHelperDeps(null))

describe('End of a session left under tmux, with no tab open (endLeftTmuxSession)', () => {
  it('a machine added: one exec, the ender\'s kill of that session\'s exact tmux target, and completed', async () => {
    expect(await endLeftTmuxSession(TARGET, 'tab-left-1')).toEqual({ outcome: 'completed' })
    expect(ssh.commands).toHaveLength(1)
    const command = ssh.commands[0]
    expect(command).toContain(`kill-session -t '=ccc-tab-left-1'`)
    expect(command).toContain('rm -f ~/.claude/settings-tab-left-1.json')
    expect(logs.some((l) => l.includes('tab-left-1') && l.includes('was ended'))).toBe(true)
  })

  it('End is the user\'s press: the sign-in\'s retry is taken once, for the machine\'s own host, port and user, before its lease', async () => {
    await endLeftTmuxSession(TARGET, 'tab-left-1')
    expect(ssh.signInOrder).toEqual(['retry dev@rocky.lan:22', 'lease dev@rocky.lan:22'])
  })

  it('a password the machine refused is tried again once for a session in a run, however often its End is asked', async () => {
    answer = { code: 255 }
    for (let i = 0; i < 3; i++) await endLeftTmuxSession(TARGET, 'tab-left-1')
    await endLeftTmuxSession(TARGET, 'tab-left-2')
    const at = 'dev@rocky.lan:22'
    expect(ssh.signInOrder).toEqual([`retry ${at}`, `lease ${at}`, `asking ${at}`, `lease ${at}`, `asking ${at}`, `lease ${at}`, `retry ${at}`, `lease ${at}`])
    expect(ssh.commands, 'each End still ran').toHaveLength(4)
  })

  it('the exec failing is said (failed), not claimed', async () => {
    answer = { code: 255 }
    expect(await endLeftTmuxSession(TARGET, 'tab-left-1')).toEqual({ outcome: 'failed' })
    expect(logs.some((l) => l.includes('was not ended'))).toBe(true)
  })

  it('a machine that is not added: no-target and no exec, said in the log', async () => {
    machine = undefined
    expect(await endLeftTmuxSession(TARGET, 'tab-left-1')).toEqual({ outcome: 'no-target' })
    expect(ssh.commands).toEqual([])
    expect(logs.some((l) => l.includes('not an added machine'))).toBe(true)
  })

  it('a Windows machine has no tmux: no-target and no exec', async () => {
    machine = WINDOWS
    expect(await endLeftTmuxSession({ host: 'win.lan', port: 22, username: 'dev' }, 'tab-left-1')).toEqual({ outcome: 'no-target' })
    expect(ssh.commands).toEqual([])
  })

  it('with the helper deps not plugged in (a run with no folder for the records): no-target', async () => {
    setRemoteHelperDeps(null)
    expect(await endLeftTmuxSession(TARGET, 'tab-left-1')).toEqual({ outcome: 'no-target' })
  })
})
