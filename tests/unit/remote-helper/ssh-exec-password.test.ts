/**
 * The session helper's ssh for a machine whose saved config keeps a password
 * (2.1.3-beta.26, planning #487; src/main/remote-helper/ssh-exec.ts with
 * ./askpass.ts): its argv turns BatchMode off, asks one password prompt, key
 * and password sign-in only, and takes only a host key already known (a
 * first connection's included); its environment adds the lease's askpass
 * variables to the allow-list's and nothing else; the lease ends with how
 * ssh ended, and its words name a sign-in it caused; where its saved
 * password cannot be used now, that ssh (an exec or a bridge) signs in by
 * key exactly as before and a Permission denied says why. A machine with no
 * saved password is exactly as before, and so is a key config's Add whose
 * machine another config keeps a password for. An askpass that gives no
 * saved password (what the user types: the recheck of planning #487, F3)
 * keeps the user's own sign-in methods and turns off only
 * keyboard-interactive.
 */
import { describe, it, expect } from 'vitest'
import { KEY_SIGN_IN_REFUSED, PASSWORD_OPTIONS, USER_ONLY_OPTIONS, execArgv, isFinalSshFailure, openScriptStream, runScript, sshFailure, type ExecResult, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { ASKPASS_TEXT, AskpassBroker, savedPasswordFor, type LeaseOptions, type SignInAnswer, type SshSignIn } from '../../../src/main/remote-helper/askpass'
import type { ChildProcess } from 'child_process'
import { FakeChild, FakeSsh } from './fake-ssh'

const T: SshTarget = { host: 'rocky.lan', port: 2222, user: 'dev' }
const N = '0'.repeat(32)
const D = '1'.repeat(32)
const I = '2'.repeat(32)
const SHA = 'a'.repeat(64)
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
const SID = `rm${'3'.repeat(30)}`
const ASKPASS_ENV = { SSH_ASKPASS: 'C:\\aicc\\aicc-helper.exe', SSH_ASKPASS_REQUIRE: 'force', AICC_ASKPASS_ENDPOINT: '\\\\.\\pipe\\aicc-askpass-x', AICC_ASKPASS_TOKEN: 'f'.repeat(64) }

/** A sign-in that answers `answer` for every target (`user`: a lease that
 *  gives no saved password, only what the user types), and keeps each lease's end. */
function signIn(answer: 'lease' | 'user' | 'none' | { keyOnly: string }, note: string | null = null): SshSignIn & { ends: Array<{ code: number | null; stderr: string }>; asked: Array<[SshTarget, [number, number] | null]>; options: LeaseOptions[] } {
  const ends: Array<{ code: number | null; stderr: string }> = []
  const asked: Array<[SshTarget, [number, number] | null]> = []
  const options: LeaseOptions[] = []
  return {
    ends, asked, options,
    problem: () => null,
    lease: async (t, v, o): Promise<SignInAnswer> => {
      asked.push([t, v])
      options.push(o ?? {})
      if (answer === 'none') return null
      if (answer !== 'lease' && answer !== 'user') return answer
      return { env: { ...ASKPASS_ENV }, ...(answer === 'user' ? { userOnly: true } : {}), end: (r) => { ends.push(r); return note } }
    },
    retry: () => {},
    close: async () => {},
  }
}

const opt = (a: string[], o: string) => a.some((x, i) => x === o && a[i - 1] === '-o')

describe('the argv of a password sign-in', () => {
  it('BatchMode off, one password prompt, key and password sign-in only; the rest as for a key-only host', () => {
    const a = execArgv(T, { version: [9, 5], password: true }, 'CMD')
    expect(PASSWORD_OPTIONS).toEqual(['BatchMode=no', 'NumberOfPasswordPrompts=1', 'PreferredAuthentications=publickey,password'])
    for (const o of PASSWORD_OPTIONS) expect(opt(a, o), o).toBe(true)
    expect(a).not.toContain('BatchMode=yes')
    for (const o of ['ForwardAgent=no', 'ClearAllForwardings=yes', 'PermitLocalCommand=no', 'ControlMaster=no', 'RemoteCommand=none', 'SetEnv=AICC_NONE=1', 'EnableEscapeCommandline=no', 'StrictHostKeyChecking=yes']) expect(opt(a, o), o).toBe(true)
    expect(a.slice(-7)).toEqual(['-p', '2222', '-l', 'dev', '--', 'rocky.lan', 'CMD'])
  })

  it('takes only a host key already known, a first connection\'s included', () => {
    expect(execArgv(T, { version: [9, 5], password: true, firstConnection: true }, 'C')).toContain('StrictHostKeyChecking=yes')
    expect(execArgv(T, { version: [9, 5], password: true, firstConnection: true }, 'C')).not.toContain('StrictHostKeyChecking=accept-new')
    // A key-only first connection still takes a new key, as before.
    expect(execArgv(T, { version: [9, 5], firstConnection: true }, 'C')).toContain('StrictHostKeyChecking=accept-new')
  })

  it('a key-only host\'s argv is as before', () => {
    const a = execArgv(T, { version: [9, 5] }, 'CMD')
    expect(a).toContain('BatchMode=yes')
    for (const o of PASSWORD_OPTIONS) expect(a).not.toContain(o)
    expect(a).not.toContain('KbdInteractiveAuthentication=no')
  })

  it('an askpass that gives no saved password: BatchMode off and one password prompt, the user\'s own sign-in methods kept (GSSAPI, host-based), only keyboard-interactive off', () => {
    expect(USER_ONLY_OPTIONS).toEqual(['BatchMode=no', 'NumberOfPasswordPrompts=1', 'KbdInteractiveAuthentication=no'])
    const a = execArgv(T, { version: [9, 5], password: true, userOnly: true }, 'CMD')
    for (const o of USER_ONLY_OPTIONS) expect(opt(a, o), o).toBe(true)
    expect(a.some((x) => x.startsWith('PreferredAuthentications='))).toBe(false)
    expect(a).not.toContain('BatchMode=yes')
    expect(a).toContain('StrictHostKeyChecking=yes')
    expect(execArgv(T, { version: [9, 5], password: true, userOnly: true, firstConnection: true, acceptNew: true }, 'C')).toContain('StrictHostKeyChecking=accept-new')
    // userOnly alone (no askpass) changes nothing of a key-only host's argv.
    expect(execArgv(T, { version: [9, 5], userOnly: true }, 'CMD')).toEqual(execArgv(T, { version: [9, 5] }, 'CMD'))
    // A saved password's ssh keeps key and password only.
    expect(opt(execArgv(T, { version: [9, 5], password: true }, 'CMD'), 'PreferredAuthentications=publickey,password')).toBe(true)
    expect(execArgv(T, { version: [9, 5], password: true }, 'CMD')).not.toContain('KbdInteractiveAuthentication=no')
  })
})

describe('an exec to a machine whose saved config keeps a password', () => {
  const ok = () => ({ stdout: 'fine\n', code: 0 })

  it('runs with the lease\'s variables beside the allow-list\'s, the password argv, and ends the lease with how ssh ended', async () => {
    const ssh = new FakeSsh({ answer: ok })
    const s = signIn('lease')
    ssh.signIn = s
    const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA], { firstConnection: true })
    expect(r.code).toBe(0)
    expect(s.asked).toEqual([[T, [9, 5]]])
    const call = ssh.calls[0]
    expect(call.env).toEqual({ PATH: 'C:\\Windows', ...ASKPASS_ENV })
    expect(call.args).toContain('BatchMode=no')
    expect(call.args).toContain('StrictHostKeyChecking=yes')
    expect(s.ends).toEqual([{ code: 0, stderr: '' }])
  })

  it('a lease that gives no saved password: the askpass variables, and the argv that keeps the user\'s own sign-in methods', async () => {
    const ssh = new FakeSsh({ answer: ok })
    ssh.signIn = signIn('user')
    await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    const a = ssh.calls[0].args
    expect(ssh.calls[0].env).toEqual({ PATH: 'C:\\Windows', ...ASKPASS_ENV })
    for (const o of USER_ONLY_OPTIONS) expect(opt(a, o), o).toBe(true)
    expect(a.some((x) => x.startsWith('PreferredAuthentications='))).toBe(false)
  })

  it('no saved password: the argv and the environment are exactly as before', async () => {
    const plain = new FakeSsh({ answer: ok })
    await runScript(plain, T, 'version', [N, D, I, FOLDER, SHA], { firstConnection: true })
    const none = new FakeSsh({ answer: ok })
    none.signIn = signIn('none')
    await runScript(none, T, 'version', [N, D, I, FOLDER, SHA], { firstConnection: true })
    expect(none.calls[0].args).toEqual(plain.calls[0].args)
    expect(none.calls[0].env).toEqual(plain.calls[0].env)
    expect(none.calls[0].args).toContain('BatchMode=yes')
    expect(none.calls[0].args).toContain('StrictHostKeyChecking=accept-new')
  })

  it('a saved password it cannot use now: ssh signs in by key exactly as before, and only a Permission denied carries the reason', async () => {
    const plain = new FakeSsh({ answer: ok })
    await runScript(plain, T, 'version', [N, D, I, FOLDER, SHA], { firstConnection: true })
    const ssh = new FakeSsh({ answer: ok })
    ssh.signIn = signIn({ keyOnly: 'the reason' })
    const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA], { firstConnection: true })
    expect(ssh.calls[0].args).toEqual(plain.calls[0].args)
    expect(ssh.calls[0].env).toEqual(plain.calls[0].env)
    expect(r.code).toBe(0)
    expect(r).not.toHaveProperty('signInNote')
    const denied = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Permission denied (publickey).' }) })
    denied.signIn = signIn({ keyOnly: 'the reason' })
    const d = await runScript(denied, T, 'version', [N, D, I, FOLDER, SHA])
    expect(d.signInNote).toBe('the reason')
    expect(sshFailure(d)).toBe('the reason')
    expect(isFinalSshFailure(d)).toBe(true)
    // Another failure keeps its own words.
    const refused = new FakeSsh({ answer: () => ({ code: 255, stderr: 'ssh: connect to host rocky.lan port 2222: Connection refused' }) })
    refused.signIn = signIn({ keyOnly: 'the reason' })
    const c = await runScript(refused, T, 'version', [N, D, I, FOLDER, SHA])
    expect(c).not.toHaveProperty('signInNote')
    expect(sshFailure(c)).toBe('it refused the connection')
  })

  it('tells the sign-in what the ssh is for: an Add\'s first connection, and whether its config keeps a password', async () => {
    const ssh = new FakeSsh({ answer: ok })
    const s = signIn('none')
    ssh.signIn = s
    await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA], { firstConnection: true })
    await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA], { firstConnection: true, ownPassword: true })
    await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    expect(s.options).toEqual([{ firstConnection: true }, { firstConnection: true, ownPassword: true }, {}])
  })

  it('a bad target is refused before its saved password is asked for', async () => {
    const ssh = new FakeSsh({ answer: ok })
    const s = signIn('lease')
    ssh.signIn = s
    await expect(runScript(ssh, { ...T, host: 'bad host' }, 'version', [N, D, I, FOLDER, SHA])).rejects.toThrow(/host name/)
    expect(s.asked).toHaveLength(0)
  })

  it('a Permission denied the sign-in caused says so in the lease\'s words; one it did not keeps the key words', async () => {
    const denied = () => ({ code: 255, stderr: 'Permission denied (publickey,password).' })
    const ssh = new FakeSsh({ answer: denied })
    ssh.signIn = signIn('lease', 'it did not take the saved password of its config')
    const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    expect(r.signInNote).toBe('it did not take the saved password of its config')
    expect(sshFailure(r)).toBe('it did not take the saved password of its config')
    const keyOnly = new FakeSsh({ answer: denied })
    const k = await runScript(keyOnly, T, 'version', [N, D, I, FOLDER, SHA])
    expect(sshFailure(k)).toBe(KEY_SIGN_IN_REFUSED)
  })

  it('a lease ends once, also when ssh cannot be started', async () => {
    const ssh = new FakeSsh({ answer: ok })
    const s = signIn('lease')
    ssh.signIn = s
    ssh.spawn = (() => { throw new Error('spawn ssh ENOENT') }) as unknown as FakeSsh['spawn']
    const r: ExecResult = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    expect(r.notStarted).toBe(true)
    expect(s.ends).toEqual([{ code: null, stderr: '' }])
  })
})

describe('a key config\'s ssh, where another config of its machine keeps a password (the real askpass server)', () => {
  const KEY = { id: 'cfg-key', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 2222, username: 'dev' } }
  const PASSWORD = { id: 'cfg-pw', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 2222, username: 'dev', hasPassword: true } }
  const nonAscii = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
  const ok = () => ({ stdout: 'fine\n', code: 0 })
  /** ssh as a key config started it before planning #487: no sign-in at all. */
  async function keyArgv(o: { firstConnection?: boolean } = {}, version: [number, number] = [9, 5]): Promise<{ args: string[]; env?: Record<string, string> }> {
    const plain = new FakeSsh({ answer: ok })
    plain.version = async () => version
    await runScript(plain, T, 'version', [N, D, I, FOLDER, SHA], o)
    return { args: plain.calls[0].args, env: plain.calls[0].env }
  }
  async function withBroker(program: string, version: [number, number], o: { firstConnection?: boolean; ownPassword?: boolean } = {}, answer: () => { code: number; stdout?: string; stderr?: string } = ok, before: (b: AskpassBroker) => void = () => {}) {
    const broker = new AskpassBroker({ platform: process.platform, program: () => program, exists: () => true, password: (t) => savedPasswordFor([KEY, PASSWORD], t, () => 'the sibling password'), log: () => {} })
    const ssh = new FakeSsh({ answer })
    ssh.version = async () => version
    ssh.signIn = broker
    before(broker)
    try {
      const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA], o)
      return { r, call: ssh.calls[0] }
    } finally {
      await broker.close()
    }
  }

  it('a folder name outside ASCII, or an ssh older than 8.4: ssh starts with the key argv, as before, and a Permission denied says why', async () => {
    const before = await keyArgv({ firstConnection: true })
    const a = await withBroker(nonAscii, [9, 5], { firstConnection: true })
    expect(a.call, 'an ssh started').toBeDefined()
    expect(a.call.args).toEqual(before.args)
    expect(a.r.code).toBe(0)
    const old = await keyArgv({}, [8, 1])
    const b = await withBroker('C:\\aicc\\aicc-helper.exe', [8, 1])
    expect(b.call, 'an ssh started').toBeDefined()
    expect(b.call.args).toEqual(old.args)
    expect(b.call.env).toEqual(old.env)
    const later = await keyArgv()
    const c = await withBroker(nonAscii, [9, 5], {}, () => ({ code: 255, stderr: 'Permission denied (publickey,password).' }))
    expect(c.call.args).toEqual(later.args)
    expect(sshFailure(c.r)).toBe(ASKPASS_TEXT.notSent(ASKPASS_TEXT.nonAscii))
  })

  it('a first connection from a key config takes no saved password: with the user not at the machine, the key argv exactly as before', async () => {
    const before = await keyArgv({ firstConnection: true })
    const a = await withBroker('C:\\aicc\\aicc-helper.exe', [9, 5], { firstConnection: true })
    expect(a.call.args).toEqual(before.args)
    expect(a.call.args).toContain('StrictHostKeyChecking=accept-new')
    expect(a.call.args).toContain('BatchMode=yes')
    // From the config that keeps it: the password's argv.
    const own = await withBroker('C:\\aicc\\aicc-helper.exe', [9, 5], { firstConnection: true, ownPassword: true })
    expect(own.call.args).toContain('StrictHostKeyChecking=yes')
    expect(own.call.args).toContain('BatchMode=no')
    expect(opt(own.call.args, 'PreferredAuthentications=publickey,password')).toBe(true)
  })

  // The recheck of planning #487, F3: the app's Add always presses retry() first.
  it('the app\'s Add of a key config (its retry first): still no saved password, accept-new kept, and an askpass for what the user types that keeps their own sign-in methods', async () => {
    const pressed = await withBroker('C:\\aicc\\aicc-helper.exe', [9, 5], { firstConnection: true }, ok, (b) => b.retry(T))
    const a = pressed.call.args
    expect(pressed.call.env?.SSH_ASKPASS).toBe('C:\\aicc\\aicc-helper.exe')
    expect(a).toContain('StrictHostKeyChecking=accept-new')
    for (const o of USER_ONLY_OPTIONS) expect(opt(a, o), o).toBe(true)
    expect(a.some((x) => x.startsWith('PreferredAuthentications='))).toBe(false)
    expect(pressed.r.code).toBe(0)
  })
})

describe('a session\'s bridge to a machine whose saved config keeps a password', () => {
  it('runs with the lease, and its end ends the lease', async () => {
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }), bridgeExit: 3 })
    const s = signIn('lease')
    ssh.signIn = s
    const opened = await openScriptStream(ssh, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000)
    expect(ssh.calls[0].env).toEqual({ PATH: 'C:\\Windows', ...ASKPASS_ENV })
    expect(ssh.calls[0].args).toContain('NumberOfPasswordPrompts=1')
    expect(ssh.calls[0].args).not.toContain('BatchMode=yes')
    // Open while its ssh runs: the lease ends with it.
    expect(s.ends).toHaveLength(0)
    const r = await opened.result
    expect(r.code).toBe(3)
    expect(s.ends).toEqual([{ code: 3, stderr: '' }])
    // A lease that gives no saved password: the user's own sign-in methods, keyboard-interactive off.
    const user = new FakeSsh({ answer: () => ({ code: 1 }), bridgeExit: 3 })
    user.signIn = signIn('user')
    await openScriptStream(user, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then((o) => o.result)
    for (const o of USER_ONLY_OPTIONS) expect(opt(user.calls[0].args, o), o).toBe(true)
    expect(user.calls[0].args.some((x) => x.startsWith('PreferredAuthentications='))).toBe(false)
  })

  it('a saved password it cannot use now: the bridge signs in by key as before, and a Permission denied is final and says why', async () => {
    const plain = new FakeSsh({ answer: () => ({ code: 1 }), bridgeExit: 3 })
    await openScriptStream(plain, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then((o) => o.result)
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }), bridgeExit: 3 })
    ssh.signIn = signIn({ keyOnly: 'the reason' })
    const opened = await openScriptStream(ssh, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000)
    await opened.result
    expect(ssh.calls[0].args).toEqual(plain.calls[0].args)
    expect(ssh.calls[0].env).toEqual(plain.calls[0].env)
    const denied = new FakeSsh({ answer: () => ({ code: 1 }) })
    denied.signIn = signIn({ keyOnly: 'the reason' })
    denied.spawn = (() => {
      const c = new FakeChild(41001)
      setImmediate(() => { c.stderr.write('dev@rocky.lan: Permission denied (publickey).\r\n'); setImmediate(() => c.finish(255)) })
      return c as unknown as ChildProcess
    }) as unknown as FakeSsh['spawn']
    const err = await openScriptStream(denied, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then(() => null, (e: Error & { final?: boolean }) => e)
    expect(err?.message).toBe('the reason')
    expect(err?.final).toBe(true)
  })

  it('a bridge whose ssh cannot be started ends its lease, once', async () => {
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }) })
    const s = signIn('lease')
    ssh.signIn = s
    ssh.spawn = (() => { throw new Error('spawn ssh ENOENT') }) as unknown as FakeSsh['spawn']
    const err = await openScriptStream(ssh, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then(() => null, (e: Error & { final?: boolean }) => e)
    expect(err?.final).toBe(false)
    expect(s.ends).toEqual([{ code: null, stderr: '' }])
  })

  it('a Permission denied the sign-in caused: the lease\'s words, final; a link cut with no Permission denied keeps ssh\'s own', async () => {
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }) })
    ssh.signIn = signIn('lease', 'it did not take the saved password of its config')
    ssh.spawn = (() => {
      const c = new FakeChild(41000)
      setImmediate(() => { c.stderr.write('dev@rocky.lan: Permission denied (publickey,password).\r\n'); setImmediate(() => c.finish(255)) })
      return c as unknown as ChildProcess
    }) as unknown as FakeSsh['spawn']
    const err = await openScriptStream(ssh, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then(() => null, (e: Error & { final?: boolean }) => e)
    expect(err?.message).toBe('it did not take the saved password of its config')
    expect(err?.final).toBe(true)
    const cutLink = new FakeSsh({ answer: () => ({ code: 1 }), bridgeCut: () => ({ code: 255 }) })
    cutLink.signIn = signIn('lease', null)
    const cut = await openScriptStream(cutLink, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then(() => null, (e: Error & { final?: boolean }) => e)
    expect(cut?.message).toBe('ssh could not connect to it')
  })
})
