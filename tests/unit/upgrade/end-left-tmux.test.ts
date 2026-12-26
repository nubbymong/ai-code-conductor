/**
 * The ender (2.1.3-beta.38): a session an older build left running under
 * tmux, ended from the update flow's page through the session helper path's
 * ssh runner, with Add's sign-in, and never through a config that was
 * pointed elsewhere. A fake runner records every exec (its arguments, its
 * environment) and answers as the machine would.
 */
import { describe, it, expect } from 'vitest'
import type { ChildProcess } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { endLeftTmux, safeSid } from '../../../src/main/upgrade/end-left-tmux'
import type { SshRunner, SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { LeaseOptions, SshSignIn } from '../../../src/main/remote-helper/askpass'
import { readOldData, type OldConfig, type OldLeftRunning } from '../../../src/shared/upgrade/old-data'
import { FakeChild } from '../remote-helper/fake-ssh'

interface Exec { args: string[]; env: Record<string, string>; detached?: true }

function runner(answer: (command: string) => { stdout?: string; stderr?: string; code: number }, signIn?: SshSignIn): SshRunner & { execs: Exec[] } {
  const execs: Exec[] = []
  let pid = 52000
  return {
    execs,
    sshPath: () => 'ssh',
    env: () => ({ PATH: '/usr/bin' }),
    version: async () => [9, 5],
    ...(signIn ? { signIn } : {}),
    spawn: ((_f: string, args: readonly string[], o?: { env?: Record<string, string>; detached?: boolean }) => {
      execs.push({ args: [...args], env: { ...(o?.env ?? {}) }, ...(o?.detached ? { detached: true as const } : {}) })
      const child = new FakeChild(pid++)
      child.stdin.on('finish', () => setImmediate(() => {
        const a = answer(args[args.length - 1])
        if (a.stdout) child.stdout.write(a.stdout)
        if (a.stderr) child.stderr.write(a.stderr)
        child.finish(a.code)
      }))
      return child as unknown as ChildProcess
    }) as SshRunner['spawn'],
  }
}

function signInRecording(): SshSignIn & { asked: Array<[SshTarget, LeaseOptions | undefined]>; order: string[] } {
  const asked: Array<[SshTarget, LeaseOptions | undefined]> = []
  const order: string[] = []
  const at = (t: SshTarget) => `${t.user}@${t.host}:${t.port}`
  return {
    asked,
    order,
    problem: () => null,
    lease: async (t, _v, o) => { asked.push([t, o]); order.push(`lease ${at(t)}`); return o?.ownPassword ? { env: { AICC_ASKPASS: '1' }, end: () => null } : null },
    retry: (t) => { order.push(`retry ${at(t)}`) },
    asking: (t) => { order.push(`asking ${at(t)}`) },
  }
}

/** A sign-in whose lease counts its ends. */
function leasing(): { signIn: SshSignIn; ended: () => number; taken: () => number } {
  let taken = 0
  let ended = 0
  return { signIn: { ...signInRecording(), lease: async () => { taken++; return { env: { AICC_ASKPASS: '1' }, end: () => { ended++; return null } } } }, ended: () => ended, taken: () => taken }
}
/** Runs `run` with no temp folder to make the app's ssh file in. */
async function withNoTemp(run: () => Promise<void>): Promise<void> {
  const before = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR }
  try {
    for (const k of Object.keys(before)) process.env[k] = join(tmpdir(), 'aicc-no-such-folder-here', 'deeper')
    await run()
  } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  }
}

const BASE = { host: 'linux1.example', port: 22, username: 'dev', remotePath: '~/work' }
function oldOf(ssh: Record<string, unknown>, entry: Record<string, unknown> = {}): { config: OldConfig; left: OldLeftRunning } {
  const d = readOldData({
    configs: [{ id: 'c1', label: 'C', sessionType: 'ssh', provider: 'claude', sshConfig: { ...BASE, ...ssh } }],
    sessionState: { sessions: [], detachedRemotes: [{ sessionId: 'tab-l1-left', configId: 'c1', ...BASE, port: 22, runtime: { type: 'host' }, mux: 'tmux', label: 'L', detachedAt: 1, ...entry }] },
    settings: null,
  })
  return { config: d.configs[0], left: d.leftRunning[0] }
}
const deps = (r: SshRunner) => ({ runner: r, nonce: () => 'abcdef12' })

describe('the ender', () => {
  it('a key config on a POSIX machine: one exec, the tmux kill through each location, ended', async () => {
    const r = runner(() => ({ code: 0 }))
    const { config, left } = oldOf({})
    expect(await endLeftTmux(deps(r), left, config, false)).toEqual({ kind: 'ended' })
    expect(r.execs).toHaveLength(1)
    const { args } = r.execs[0]
    expect(args.slice(-5, -1)).toEqual(['-l', 'dev', '--', 'linux1.example'])
    expect(args[args.length - 1]).toContain("tmux kill-session -t '=ccc-tab-l1-left'")
    expect(args).toContain('StrictHostKeyChecking=yes')
  })

  it('an entry whose config now reaches another destination: nothing runs', async () => {
    for (const moved of [{ host: 'linux9.example' }, { username: 'other' }, { remotePath: '~/elsewhere' }, { port: 2222 }, { runtime: { type: 'container', container: 'web' } }]) {
      const r = runner(() => ({ code: 0 }))
      const { config, left } = oldOf(moved)
      expect(await endLeftTmux(deps(r), left, config, false), JSON.stringify(moved)).toEqual({ kind: 'moved' })
      expect(r.execs).toEqual([])
    }
  })

  it('a session the helper keeps is not the ender\'s: nothing runs', async () => {
    const r = runner(() => ({ code: 0 }))
    const { config, left } = oldOf({}, { mux: 'helper' })
    expect(await endLeftTmux(deps(r), left, config, false)).toEqual({ kind: 'moved' })
    expect(r.execs).toEqual([])
  })

  it('an id with shell characters reaches the command only as safeSid\'s output', async () => {
    const r = runner(() => ({ code: 0 }))
    const id = "x;rm -rf ~ $(id) `id` 'q'"
    const { config, left } = oldOf({}, { sessionId: id })
    expect(await endLeftTmux(deps(r), left, config, false)).toEqual({ kind: 'ended' })
    const command = r.execs[0].args[r.execs[0].args.length - 1]
    expect(command).not.toContain(id)
    expect(command).toContain(`'=ccc-${safeSid(id)}'`)
    expect(safeSid(id)).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('a saved password signs in through the askpass (Add\'s sign-in), never on the command line', async () => {
    const s = signInRecording()
    const r = runner(() => ({ code: 0 }), s)
    const { config, left } = oldOf({ hasPassword: true })
    expect(await endLeftTmux(deps(r), left, config, false)).toEqual({ kind: 'ended' })
    expect(s.asked).toEqual([[{ host: 'linux1.example', port: 22, user: 'dev' }, { ownPassword: true }]])
    expect(r.execs[0].env).toMatchObject({ AICC_ASKPASS: '1' })
    expect(r.execs[0].args.join(' ')).not.toMatch(/password=|sshpass/i)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): an ssh older than 8.4 reads its askpass only with no terminal, so its lease says so and the ssh is started detached here too.
  it('a lease that needs no terminal (an ssh older than 8.4): the ender\'s ssh is started detached, with the lease\'s variables; any other is not', async () => {
    const older: SshSignIn = { ...signInRecording(), lease: async () => ({ env: { AICC_ASKPASS: '1', DISPLAY: 'aicc-askpass:0' }, noTerminal: true, end: () => null }) }
    const r = runner(() => ({ code: 0 }), older)
    const { config, left } = oldOf({ hasPassword: true })
    expect(await endLeftTmux(deps(r), left, config, false)).toEqual({ kind: 'ended' })
    expect(r.execs[0].detached).toBe(true)
    expect(r.execs[0].env).toMatchObject({ AICC_ASKPASS: '1', DISPLAY: 'aicc-askpass:0' })
    const newer = runner(() => ({ code: 0 }), signInRecording())
    expect(await endLeftTmux(deps(newer), left, config, false)).toEqual({ kind: 'ended' })
    expect(newer.execs[0].detached).toBeUndefined()
  })

  it('End is the user\'s press for the sign-in, as Add\'s is: retry for its machine before the lease, so a passphrase or a refused saved password can be asked', async () => {
    for (const ssh of [{}, { hasPassword: true }]) {
      const s = signInRecording()
      const r = runner(() => ({ code: 0 }), s)
      const { config, left } = oldOf(ssh)
      expect(await endLeftTmux(deps(r), left, config, false)).toEqual({ kind: 'ended' })
      expect(s.order, JSON.stringify(ssh)).toEqual(['retry dev@linux1.example:22', 'lease dev@linux1.example:22'])
    }
  })

  it('an entry that reaches elsewhere, or an address the helper path refuses: nothing reaches the sign-in', async () => {
    const s = signInRecording()
    const moved = oldOf({ host: 'linux9.example' })
    expect(await endLeftTmux(deps(runner(() => ({ code: 0 }), s)), moved.left, moved.config, false)).toEqual({ kind: 'moved' })
    const d = readOldData({
      configs: [{ id: 'c1', label: 'C', sessionType: 'ssh', sshConfig: { ...BASE, host: 'bad host.example' } }],
      sessionState: { detachedRemotes: [{ sessionId: 's', configId: 'c1', ...BASE, host: 'bad host.example', mux: 'tmux', label: 'L', detachedAt: 1 }] },
      settings: null,
    })
    expect((await endLeftTmux(deps(runner(() => ({ code: 0 }), s)), d.leftRunning[0], d.configs[0], false)).kind).toBe('notReached')
    expect(s.order).toEqual([])
  })

  it('a container with sudo: sudo -n only, and where it wants a password the command to run there', async () => {
    const r = runner((c) => ({ code: 0, stdout: c.includes('CCC_END_SUDO_NEEDED abcdef12') ? '\nCCC_END_SUDO_NEEDED_abcdef12\n' : '' }))
    const { config, left } = oldOf({ postCommand: 'sudo docker exec -it ccc-test bash', hasSudoPassword: true }, { runtime: { type: 'container', engine: 'docker', container: 'ccc-test', mode: 'exec', sudo: true, shell: 'bash' } })
    const got = await endLeftTmux(deps(r), left, config, false)
    expect(got).toMatchObject({ kind: 'needsSudo' })
    expect(got.kind === 'needsSudo' && got.command.startsWith("sudo docker exec ccc-test sh -c '")).toBe(true)
    const command = r.execs[0].args[r.execs[0].args.length - 1]
    expect(command).toContain('sudo -n docker exec ccc-test')
    expect(command).not.toContain('sudo -S')
    expect(command.indexOf('docker exec')).toBeLessThan(command.indexOf('tmux kill-session'))
  })

  it('a machine not reached: not reached, with ssh\'s reason', async () => {
    const r = runner(() => ({ code: 255, stderr: 'ssh: connect to host linux1.example port 22: Connection refused\r\n' }))
    const { config, left } = oldOf({})
    const got = await endLeftTmux(deps(r), left, config, false)
    expect(got.kind).toBe('notReached')
  })

  // 2.1.3-beta.44: the sign-in taken for an End is given back whatever stops the ssh from starting.
  it('the app\'s ssh file cannot be written: nothing runs, and the sign-in is given back', async () => {
    const l = leasing()
    const r = runner(() => ({ code: 0 }), l.signIn)
    const { config, left } = oldOf({ username: "o'brien", hasPassword: true }, { username: "o'brien" })
    await withNoTemp(async () => {
      expect((await endLeftTmux(deps(r), left, config, false)).kind).toBe('notReached')
    })
    expect(r.execs).toEqual([])
    expect([l.taken(), l.ended()]).toEqual([1, 1])
  })

  it('the ssh does not start: not reached, and the sign-in is given back', async () => {
    const l = leasing()
    const r = runner(() => ({ code: 0 }), l.signIn)
    r.spawn = (() => { throw new Error('no ssh') }) as SshRunner['spawn']
    const { config, left } = oldOf({ hasPassword: true })
    expect((await endLeftTmux(deps(r), left, config, false)).kind).toBe('notReached')
    expect([l.taken(), l.ended()]).toEqual([1, 1])
  })

  it('a Windows machine: its clean-up only, no tmux', async () => {
    const r = runner(() => ({ code: 0 }))
    const { config, left } = oldOf({ remoteOs: 'windows' })
    expect(await endLeftTmux(deps(r), left, config, true)).toEqual({ kind: 'ended' })
    const command = r.execs[0].args[r.execs[0].args.length - 1]
    expect(command.startsWith('powershell -NoProfile')).toBe(true)
    expect(command).not.toContain('tmux')
  })

  it('an address the session helper path refuses: not reached, and nothing runs', async () => {
    const r = runner(() => ({ code: 0 }))
    const d = readOldData({
      configs: [{ id: 'c1', label: 'C', sessionType: 'ssh', sshConfig: { ...BASE, host: 'bad host.example' } }],
      sessionState: { detachedRemotes: [{ sessionId: 's', configId: 'c1', ...BASE, host: 'bad host.example', mux: 'tmux', label: 'L', detachedAt: 1 }] },
      settings: null,
    })
    expect((await endLeftTmux(deps(r), d.leftRunning[0], d.configs[0], false)).kind).toBe('notReached')
    expect(r.execs).toEqual([])
  })
})
