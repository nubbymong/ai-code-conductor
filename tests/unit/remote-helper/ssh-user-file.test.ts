/**
 * A user name ssh refuses on its command line (an apostrophe, a backtick,
 * & ( ) { }; from OpenSSH 10.6 a backslash or a $): the app names it in a
 * configuration file of its own, given to ssh with -F and no -l, with the
 * user's own file and the system's included after it. The file is written for
 * that exec, readable by the user alone, and gone when the exec is over. What
 * it may hold is an allowed list. Every other name goes to ssh exactly as
 * before.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import * as fs from 'fs'
import type { ChildProcess } from 'child_process'
import { PassThrough } from 'stream'
import { execArgv, openScriptStream, runScript, sshUserProblem, type SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { sshConfigReader } from '../../../src/main/remote-helper/askpass'
import { endLeftTmux } from '../../../src/main/upgrade/end-left-tmux'
import { readOldData } from '../../../src/shared/upgrade/old-data'
import { FakeChild, FakeSsh, type ExecCall } from './fake-ssh'

/** While `gate` is set, the file's removal waits for it; every removal asked for is kept. */
const held = vi.hoisted(() => ({ gate: null as Promise<void> | null, removals: [] as Array<Promise<void>> }))
vi.mock('../../../src/main/remote-helper/ssh-user-file', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper/ssh-user-file')>()
  return {
    ...real,
    sshUserFileFor: async (...args: Parameters<typeof real.sshUserFileFor>) => {
      const file = await real.sshUserFileFor(...args)
      const gate = held.gate
      if (!file || !gate) return file
      let gone: Promise<void> | null = null
      return { path: file.path, remove: () => { const p = (gone ??= gate.then(() => file.remove())); held.removals.push(p); return p } }
    },
  }
})

const T = { host: 'rocky.lan', port: 2222, user: 'dev' }
const N = '0'.repeat(32)
const D = '1'.repeat(32)
const I = '2'.repeat(32)

/** Names the ssh here refuses on its command line, each one the app's shared rule takes. */
const IN_THE_FILE = ["Sean O'Brien", "aicc O'Brien", 'a&b', 'a(b)', 'a{b}', 'a`b', "CORP\\Sean O'Brien", "o'brien@corp", "Zoë O'Neil"]

/** Forty ordinary names: none of them needs a file. */
const ORDINARY = [
  'dev', 'a', '_svc', 'dev.ops', 'dev@corp', 'dev-01', '9to5', 'aicc-\u00e9l\u00e9ve', 'aicc sp', 'aicc-pr\u00f8f', 'CORP\\dev', 'CORP\\aicc sp',
  '\u7528\u6237', '\u03a9mega', 'Jose\u0301', '\u0905\u0928\u093f', '\u0663\u0664', 'a b c', 'dev- ops', 'Space Name', 'a\u00a0b', 'a$b', 'a%b', 'a\u2019b',
  'a\u{1F600}b', '\u0301a', '.dev', 'a!b', 'a^b', 'a#b', 'a~b', 'root', 'admin', 'builder', 'git', 'ubuntu', 'Administrator', 'svc.account', 'user_1', 'first.last',
]

const fileArg = (args: readonly string[]): string => args[args.indexOf('-F') + 1]

/** One exec of `script`, its ssh's arguments and the -F file as it is while the exec runs. */
async function execOnce(user: string, version: [number, number] | null = [9, 5]): Promise<{ args: string[]; file: string | null; path: string | null }> {
  let seen: { args: string[]; file: string | null; path: string | null } | null = null
  const ssh = new FakeSsh({
    answer: (call: ExecCall) => {
      const has = call.args.includes('-F')
      seen = { args: call.args, path: has ? fileArg(call.args) : null, file: has ? fs.readFileSync(fileArg(call.args), 'utf8') : null }
      return { stdout: `AICC-RESULT ${call.values[0]} end ok\n` }
    },
  })
  ssh.version = async () => version
  await runScript(ssh, { ...T, user }, 'probe', [N, D, I])
  return seen!
}

describe('ssh exec: a user name the command line refuses goes in a file of the app\'s own', () => {
  it('forty ordinary names are on the command line as before, no file', async () => {
    expect(ORDINARY).toHaveLength(40)
    const base = execArgv(T, { version: [9, 5] }, 'CMD')
    for (const user of ORDINARY) {
      expect(execArgv({ ...T, user }, { version: [9, 5] }, 'CMD'), JSON.stringify(user)).toEqual(base.map((a) => (a === 'dev' ? user : a)))
      const x = await execOnce(user)
      expect(x.args.slice(x.args.indexOf('-p'), x.args.indexOf('--') + 2), JSON.stringify(user)).toEqual(['-p', '2222', '-l', user, '--', 'rocky.lan'])
      expect(x.args, JSON.stringify(user)).not.toContain('-F')
    }
  })

  it('each refused name is in the file\'s User line and not on the command line', async () => {
    for (const user of IN_THE_FILE) {
      const x = await execOnce(user)
      expect(x.args, user).toContain('-F')
      expect(x.args, user).not.toContain('-l')
      expect(x.args, user).not.toContain(user)
      expect(x.args.slice(x.args.indexOf('-p'), x.args.indexOf('--') + 2), user).toEqual(['-p', '2222', '--', 'rocky.lan'])
      const lines = x.file!.split('\n')
      expect(lines[0], user).toBe('Host rocky.lan')
      expect(lines[1], user).toBe(`  User "${user}"`)
      expect(lines[2], user).toBe('Host *')
      expect(lines[3], user).toBe('  Include "~/.ssh/config"')
      expect(lines[4], user).toMatch(/^  Include ".*ssh_config"$/)
      expect(lines.slice(5), user).toEqual([''])
      // Gone once the exec is over, its folder with it.
      expect(fs.existsSync(x.path!), user).toBe(false)
      expect(fs.existsSync(x.path!.replace(/[\\/]config$/, '')), user).toBe(false)
    }
  })

  it('the file is readable by the user alone where the system keeps such rights', async () => {
    if (process.platform === 'win32') return
    let mode = 0
    let dirMode = 0
    const ssh = new FakeSsh({
      answer: (call: ExecCall) => {
        const f = fileArg(call.args)
        mode = fs.statSync(f).mode & 0o777
        dirMode = fs.statSync(f.replace(/\/config$/, '')).mode & 0o777
        return { stdout: `AICC-RESULT ${call.values[0]} end ok\n` }
      },
    })
    await runScript(ssh, { ...T, user: "o'brien" }, 'probe', [N, D, I])
    expect([mode, dirMode]).toEqual([0o600, 0o700])
  })

  it('a backslash goes in the file from OpenSSH 10.6, a $ too, and not before', async () => {
    for (const user of ['CORP\\dev', 'a$b']) {
      expect((await execOnce(user, [10, 5])).file, user).toBeNull()
      expect((await execOnce(user, null)).file, user).toBeNull()
      const x = await execOnce(user, [10, 6])
      expect(x.file, user).toContain(`  User "${user}"`)
    }
  })

  it('a backslash before a quote in the name is doubled, as ssh reads the line', async () => {
    const x = await execOnce("CORP\\'brien")
    expect(x.file).toContain('  User "CORP\\\\\'brien"')
  })

  it('an ssh of 10.0 checks the file\'s name too: said, nothing started', async () => {
    for (const version of [[10, 0]] as Array<[number, number]>) {
      expect(sshUserProblem("o'brien", version)).toContain('OpenSSH 10.0')
      expect(() => execArgv({ ...T, user: "o'brien" }, { version }, 'C')).toThrow('OpenSSH 10.0')
    }
    for (const version of [[8, 9], [9, 5], [9, 9], [10, 1], [10, 5], null] as Array<[number, number] | null>) expect(sshUserProblem("o'brien", version), String(version)).toBeNull()
    // A name ssh takes on the command line is not asked about at all.
    expect(sshUserProblem('dev', [10, 0])).toBeNull()
  })

  it('what the file may hold is an allowed list: a % or a ${ is refused, as is a quote, a control character or a line break', async () => {
    for (const user of ["a'b%c", "a'b${HOME}c"]) {
      expect(sshUserProblem(user, [9, 5]), JSON.stringify(user)).toContain('cannot be reached')
      await expect(execOnce(user), JSON.stringify(user)).rejects.toThrow('cannot be reached')
    }
    // Refused by the shared name rule before the file is asked about.
    for (const user of ["a'\"b", "a'\nb", "a'\u0007b"]) {
      await expect(execOnce(user), JSON.stringify(user)).rejects.toThrow('cannot be reached')
    }
  })

  it('the helper\'s bridge stream takes the file too, and it is gone once the machine answered', async () => {
    let at: string | null = null
    let text = ''
    const ssh = new FakeSsh({
      answer: () => ({}),
      bridge: (call: ExecCall) => { at = fileArg(call.args); text = fs.readFileSync(at, 'utf8'); return null },
    })
    ssh.bridgeExit = 0
    const values = [N, D, I, `0.1.0-${'a'.repeat(12)}`, 'f'.repeat(64), `rm${'3'.repeat(30)}`]
    await openScriptStream(ssh as SshRunner, { ...T, user: "o'brien" }, 'bridge', values, N, 10_000).catch(() => undefined)
    expect(text).toContain('  User "o\'brien"')
    // A yes does not wait for the removal it starts (below), so the file is waited for here.
    await vi.waitFor(() => expect(fs.existsSync(at!)).toBe(false))
  })

  describe('and the answer of a bridge stream', () => {
    const values = [N, D, I, `0.1.0-${'a'.repeat(12)}`, 'f'.repeat(64), `rm${'3'.repeat(30)}`]
    let release: () => void = () => {}
    const hold = () => { held.removals.length = 0; held.gate = new Promise<void>((r) => { release = r }) }
    afterEach(async () => { release(); held.gate = null; await Promise.all(held.removals) })
    const ticks = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }

    it('a refusal goes out once the file is gone, not before', async () => {
      hold()
      let at: string | null = null
      let closed = false
      const ssh = new FakeSsh({ answer: () => ({}), bridgeRefused: (call) => { at = fileArg(call.args); closed = true; return 'not-this-install' } })
      let answered: unknown = null
      const open = openScriptStream(ssh as SshRunner, { ...T, user: "o'brien" }, 'bridge', values, N, 10_000).then(() => { answered = 'opened' }, (e) => { answered = e })
      await vi.waitFor(() => expect(closed).toBe(true))
      await ticks()
      expect(answered, 'held while the file is there').toBeNull()
      release()
      await open
      expect(String(answered)).toContain('refused to start (not-this-install)')
      expect(fs.existsSync(at!)).toBe(false)
    })

    // Delayed, the caller would get the stream after the error it needed to hear.
    it('a yes is not held for it: an error of the stream right after reaches the caller', async () => {
      hold()
      let at: string | null = null
      let kid: FakeChild | null = null
      const ssh = new FakeSsh({ answer: () => ({}), bridge: (call, child) => { at = fileArg(call.args); kid = child; return new PassThrough() } })
      let heard = ''
      const open = openScriptStream(ssh as SshRunner, { ...T, user: "o'brien" }, 'bridge', values, N, 10_000).then(({ stream }) => { stream.on('error', (e) => { heard = e.message }) })
      await vi.waitFor(() => expect(kid).not.toBeNull())
      await ticks()
      kid!.emit('error', new Error('the link fell'))
      await ticks()
      release()
      await open
      await ticks()
      expect(heard).toBe('the link fell')
      await Promise.all(held.removals)
      expect(fs.existsSync(at!)).toBe(false)
    })
  })

  it('a file whose exec never started is removed', async () => {
    let at: string | null = null
    const ssh = new FakeSsh({ answer: () => ({}) })
    ssh.spawn = ((_f: string, args: readonly string[]) => { at = fileArg(args); throw new Error('no ssh') }) as SshRunner['spawn']
    const r = await runScript(ssh, { ...T, user: "o'brien" }, 'probe', [N, D, I])
    expect(r.notStarted).toBe(true)
    expect(at).not.toBeNull()
    expect(fs.existsSync(at!)).toBe(false)
  })
})

describe('the other ssh of the helper\'s side take the file too', () => {
  it('ssh -G for such a name reads by the file, then removes it; an ordinary name as before', async () => {
    const calls: Array<readonly string[]> = []
    let at = ''
    let text = ''
    const reader = sshConfigReader((_f, args, _o, cb) => {
      calls.push(args)
      if (args.includes('-F')) { at = fileArg(args); text = fs.readFileSync(at, 'utf8') }
      setImmediate(() => cb(null, 'hostname rocky.lan\n'))
    }, () => 'ssh', () => ({}))
    await reader.names({ ...T, user: "o'brien" }, [9, 5])
    expect(calls[0]).toEqual(['-G', '-F', at, '-p', '2222', '--', 'rocky.lan'])
    expect(text).toContain('  User "o\'brien"')
    expect(fs.existsSync(at)).toBe(false)
    await reader.jump(T, [9, 5])
    expect(calls[1]).toEqual(['-G', '-p', '2222', '-l', 'dev', '--', 'rocky.lan'])
  })

  it('the End of a session left running under an older build takes it, and removes it', async () => {
    let at = ''
    let args: readonly string[] = []
    let text = ''
    const runner: SshRunner = {
      sshPath: () => 'ssh',
      env: () => ({}),
      version: async () => [9, 5],
      spawn: ((_f: string, a: readonly string[]) => {
        args = a
        at = fileArg(a)
        text = fs.readFileSync(at, 'utf8')
        const child = new FakeChild(61000)
        child.stdin.on('finish', () => setImmediate(() => child.finish(0)))
        return child as unknown as ChildProcess
      }) as SshRunner['spawn'],
    }
    const base = { host: 'linux1.example', port: 22, username: "o'brien", remotePath: '~/work' }
    const old = readOldData({
      configs: [{ id: 'c1', label: 'C', sessionType: 'ssh', provider: 'claude', sshConfig: base }],
      sessionState: { sessions: [], detachedRemotes: [{ sessionId: 'tab-l1-left', configId: 'c1', ...base, runtime: { type: 'host' }, mux: 'tmux', label: 'L', detachedAt: 1 }] },
      settings: null,
    })
    expect(await endLeftTmux({ runner, nonce: () => 'abcdef12' }, old.leftRunning[0], old.configs[0], false)).toEqual({ kind: 'ended' })
    expect(args).not.toContain('-l')
    expect(text).toContain('  User "o\'brien"')
    expect(fs.existsSync(at)).toBe(false)
  })
})
