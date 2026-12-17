/**
 * A session an earlier build left running under tmux with NO tab open (2.1.3-beta.40,
 * lane LEG39, PR 6, review round 1): ended by Remove of its Remote Resumable card
 * (endLeftTmuxSession), and asked after by the card's liveness check
 * (remoteTmuxLiveness), both through the migration's ender over the machine's own
 * runner and sign-in (upgrade/end-left-tmux.ts).
 *
 * Mutants this must catch: an End with no machine added that still runs an exec; an End
 * on a Windows machine; an End that answers completed when the exec failed; a probe that
 * reads "no tmux answered" as "none run" (it would prune a card whose session lives on);
 * a session id reaching the probe's command other than as safeSid's output inside an
 * exact `=ccc-<sid>` target; a probe that reads another id's live line as the asked id's.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { endLeftTmuxSession, remoteTmuxLiveness, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { TMUX_CHECKED_MARK, TMUX_LIVE_MARK, safeSid, tmuxLiveCommand, tmuxLiveFrom } from '../../../src/main/upgrade/end-left-tmux'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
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
let answer: { stdout?: string; code?: number } = {}

/** A fake ssh that answers the ender's own execs (the tmux kill, the tmux probe), which are not the helper's fixed scripts, recording each. */
class ExecSsh extends FakeSsh {
  readonly commands: string[] = []
  constructor() {
    super({ answer: () => ({ code: 1 }) })
    let pid = 48000
    this.spawn = ((_file: string, args: readonly string[]): ChildProcess => {
      const command = args[args.length - 1] ?? ''
      this.commands.push(command)
      const child = new FakeChild(pid++)
      child.stdin.on('finish', () => setImmediate(() => {
        if (answer.stdout) child.stdout.write(answer.stdout)
        child.finish(answer.code ?? 0)
      }))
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

describe('the probe\'s command (tmuxLiveCommand)', () => {
  it('runs under sh -c, so a login shell outside the sh family reads the same words; no id, no command', () => {
    const c = tmuxLiveCommand(['tab-a'])
    expect(c.startsWith(`sh -c '`)).toBe(true)
    expect(c.endsWith(`'`)).toBe(true)
    expect(tmuxLiveCommand([])).toBe('')
  })

  it('an id reaches it only as safeSid\'s output inside an exact target, never raw', () => {
    const hostile = `a'b;$(touch x)\`y\n"z`
    const c = tmuxLiveCommand([hostile, 'tab-b'])
    expect(safeSid(hostile)).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(c).toContain(`"=ccc-${safeSid(hostile)}"`)
    expect(c).not.toContain(hostile)
    // The only single quotes are the sh -c wrapper's own pair: nothing in the script can end it.
    expect(c.match(/'/g)).toHaveLength(2)
    expect(c).toContain(`"=ccc-tab-b"`)
  })

  it('asks every location in order, and says nothing of any session unless a tmux answered', () => {
    const c = tmuxLiveCommand(['tab-a'])
    expect(c.indexOf('tmux ')).toBeLessThan(c.indexOf('/opt/homebrew/bin/tmux'))
    expect(c).toContain(`"$t" -V`)
    expect(c).toContain(`echo ${TMUX_CHECKED_MARK}`)
  })
})

describe('reading the probe\'s output (tmuxLiveFrom)', () => {
  const ids = ['tab-a', 'tab-b', 'tab-c']

  it('no checked line: no tmux answered, so nothing is known (null), whatever else it printed', () => {
    expect(tmuxLiveFrom('', ids)).toBeNull()
    expect(tmuxLiveFrom(`${TMUX_LIVE_MARK} tab-a\n`, ids)).toBeNull()
  })

  it('the ids whose live line is there, in the asked order; a banner and carriage returns do not matter', () => {
    const out = `Welcome to the box\r\n${TMUX_LIVE_MARK} tab-c\r\n${TMUX_LIVE_MARK} tab-a\r\n${TMUX_CHECKED_MARK}\r\n`
    expect(tmuxLiveFrom(out, ids)).toEqual(['tab-a', 'tab-c'])
  })

  it('a live line of an id that was not asked, or of a longer name, is no answer for the asked one', () => {
    const out = `${TMUX_LIVE_MARK} tab-a-other\n${TMUX_LIVE_MARK} tab\n${TMUX_LIVE_MARK} tab-x\n${TMUX_CHECKED_MARK}\n`
    expect(tmuxLiveFrom(out, ids)).toEqual([])
  })
})

describe('which left sessions still run (remoteTmuxLiveness)', () => {
  const ids = ['tab-a', 'tab-b']

  it('tmux answered: verified, with the sessions that run', async () => {
    answer = { stdout: `${TMUX_LIVE_MARK} tab-b\n${TMUX_CHECKED_MARK}\n` }
    expect(await remoteTmuxLiveness(TARGET, ids)).toEqual({ outcome: 'verified', liveSessionIds: ['tab-b'] })
    expect(ssh.commands).toHaveLength(1)
    expect(ssh.commands[0]).toContain('"=ccc-tab-a"')
  })

  it('tmux answered and none run: verified and empty (a card of a session that is gone may be pruned)', async () => {
    answer = { stdout: `${TMUX_CHECKED_MARK}\n` }
    expect(await remoteTmuxLiveness(TARGET, ids)).toEqual({ outcome: 'verified', liveSessionIds: [] })
  })

  it('no tmux answered on the machine: unverified, never "none run"', async () => {
    answer = { stdout: '' }
    expect(await remoteTmuxLiveness(TARGET, ids)).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    expect(logs.some((l) => l.includes('were not checked') && l.includes('no tmux answered'))).toBe(true)
  })

  it('the exec failing: unverified', async () => {
    answer = { stdout: `${TMUX_CHECKED_MARK}\n`, code: 255 }
    expect(await remoteTmuxLiveness(TARGET, ids)).toEqual({ outcome: 'unverified', liveSessionIds: [] })
  })

  it('a machine not added, or a Windows machine: unverified, and no exec', async () => {
    machine = undefined
    expect(await remoteTmuxLiveness(TARGET, ids)).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    machine = WINDOWS
    expect(await remoteTmuxLiveness({ host: 'win.lan', port: 22, username: 'dev' }, ids)).toEqual({ outcome: 'unverified', liveSessionIds: [] })
    expect(ssh.commands).toEqual([])
  })
})
