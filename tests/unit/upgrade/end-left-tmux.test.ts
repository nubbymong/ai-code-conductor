/**
 * The ender: a session kept on a machine under tmux, ended through the session
 * helper path's ssh runner, with Add's sign-in. A fake runner records every
 * exec (its arguments, its environment) and answers as the machine would.
 */
import { describe, it, expect } from 'vitest'
import type { ChildProcess } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { endTmuxSession, safeSid } from '../../../src/main/upgrade/end-left-tmux'
import type { SshRunner, SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { LeaseOptions, SshSignIn } from '../../../src/main/remote-helper/askpass'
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

const TARGET: SshTarget = { host: 'linux1.example', port: 22, user: 'dev' }
const APOSTROPHE: SshTarget = { ...TARGET, user: "o'brien" }
const SID = 'tab-l1-left'
const end = (r: SshRunner, target: SshTarget = TARGET, id = SID, again = false) => endTmuxSession({ runner: r }, id, target, again)

describe('the ender', () => {
  it('a POSIX machine: one exec, the tmux kill through each location, ended', async () => {
    const r = runner(() => ({ code: 0 }))
    expect(await end(r)).toEqual({ kind: 'ended' })
    expect(r.execs).toHaveLength(1)
    const { args } = r.execs[0]
    expect(args.slice(-5, -1)).toEqual(['-l', 'dev', '--', 'linux1.example'])
    expect(args[args.length - 1]).toContain("tmux kill-session -t '=ccc-tab-l1-left'")
    expect(args).toContain('StrictHostKeyChecking=yes')
  })

  it('an id with shell characters reaches the command only as safeSid\'s output', async () => {
    const r = runner(() => ({ code: 0 }))
    const id = "x;rm -rf ~ $(id) `id` 'q'"
    expect(await end(r, TARGET, id)).toEqual({ kind: 'ended' })
    const command = r.execs[0].args[r.execs[0].args.length - 1]
    expect(command).not.toContain(id)
    expect(command).toContain(`'=ccc-${safeSid(id)}'`)
    expect(safeSid(id)).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('the sign-in\'s own lease signs in (Add\'s), and no password is on the command line', async () => {
    const l = leasing()
    const r = runner(() => ({ code: 0 }), l.signIn)
    expect(await end(r)).toEqual({ kind: 'ended' })
    expect(r.execs[0].env).toMatchObject({ AICC_ASKPASS: '1' })
    expect(r.execs[0].args.join(' ')).not.toMatch(/password=|sshpass/i)
    expect([l.taken(), l.ended()]).toEqual([1, 1])
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): an ssh older than 8.4 reads its askpass only with no terminal, so its lease says so and the ssh is started detached here too.
  it('a lease that needs no terminal (an ssh older than 8.4): the ender\'s ssh is started detached, with the lease\'s variables; any other is not', async () => {
    const older: SshSignIn = { ...signInRecording(), lease: async () => ({ env: { AICC_ASKPASS: '1', DISPLAY: 'aicc-askpass:0' }, noTerminal: true, end: () => null }) }
    const r = runner(() => ({ code: 0 }), older)
    expect(await end(r)).toEqual({ kind: 'ended' })
    expect(r.execs[0].detached).toBe(true)
    expect(r.execs[0].env).toMatchObject({ AICC_ASKPASS: '1', DISPLAY: 'aicc-askpass:0' })
    const newer = runner(() => ({ code: 0 }), leasing().signIn)
    expect(await end(newer)).toEqual({ kind: 'ended' })
    expect(newer.execs[0].detached).toBeUndefined()
  })

  it('End is the user\'s press for the sign-in, as Add\'s is: retry for its machine before the lease, and only asking when it is asked again', async () => {
    const s = signInRecording()
    const r = runner(() => ({ code: 0 }), s)
    expect(await end(r)).toEqual({ kind: 'ended' })
    expect(await end(r, TARGET, SID, true)).toEqual({ kind: 'ended' })
    expect(s.order).toEqual(['retry dev@linux1.example:22', 'lease dev@linux1.example:22', 'asking dev@linux1.example:22', 'lease dev@linux1.example:22'])
    expect(s.asked.map((a) => a[1])).toEqual([{}, {}])
  })

  it('an address the helper path refuses: not reached, nothing runs, and nothing reaches the sign-in', async () => {
    const s = signInRecording()
    const r = runner(() => ({ code: 0 }), s)
    expect((await end(r, { ...TARGET, host: 'bad host.example' })).kind).toBe('notReached')
    expect(r.execs).toEqual([])
    expect(s.order).toEqual([])
  })

  it('a machine not reached: not reached, with ssh\'s reason', async () => {
    const r = runner(() => ({ code: 255, stderr: 'ssh: connect to host linux1.example port 22: Connection refused\r\n' }))
    expect(await end(r)).toEqual({ kind: 'notReached', why: 'it refused the connection' })
  })

  // 2.1.3-beta.44: the sign-in taken for an End is given back whatever stops the ssh from starting.
  it('the app\'s ssh file cannot be written: nothing runs, and the sign-in is given back', async () => {
    const l = leasing()
    const r = runner(() => ({ code: 0 }), l.signIn)
    await withNoTemp(async () => {
      expect((await end(r, APOSTROPHE)).kind).toBe('notReached')
    })
    expect(r.execs).toEqual([])
    expect([l.taken(), l.ended()]).toEqual([1, 1])
  })

  it('the ssh does not start: not reached, and the sign-in is given back', async () => {
    const l = leasing()
    const r = runner(() => ({ code: 0 }), l.signIn)
    r.spawn = (() => { throw new Error('no ssh') }) as SshRunner['spawn']
    expect((await end(r)).kind).toBe('notReached')
    expect([l.taken(), l.ended()]).toEqual([1, 1])
  })
})
