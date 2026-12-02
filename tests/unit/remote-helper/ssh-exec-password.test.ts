/**
 * The session helper's ssh for a machine whose saved config keeps a password
 * (2.1.3-beta.26, planning #487; src/main/remote-helper/ssh-exec.ts with
 * ./askpass.ts): its argv turns BatchMode off, asks one password prompt, key
 * and password sign-in only, and takes only a host key already known (a
 * first connection's included); its environment adds the lease's askpass
 * variables to the allow-list's and nothing else; the lease ends with how
 * ssh ended, and its words name a sign-in it caused; where the sign-in
 * cannot run, no ssh starts (an exec or a bridge) and the words say why. A
 * machine with no saved password is exactly as before.
 */
import { describe, it, expect } from 'vitest'
import { KEY_SIGN_IN_REFUSED, PASSWORD_OPTIONS, execArgv, isFinalSshFailure, openScriptStream, runScript, sshFailure, type ExecResult, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { SignInAnswer, SshSignIn } from '../../../src/main/remote-helper/askpass'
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

/** A sign-in that answers `answer` for every target, and keeps each lease's end. */
function signIn(answer: 'lease' | 'none' | { refused: string }, note: string | null = null): SshSignIn & { ends: Array<{ code: number | null; stderr: string }>; asked: Array<[SshTarget, [number, number] | null]> } {
  const ends: Array<{ code: number | null; stderr: string }> = []
  const asked: Array<[SshTarget, [number, number] | null]> = []
  return {
    ends, asked,
    problem: () => null,
    lease: async (t, v): Promise<SignInAnswer> => {
      asked.push([t, v])
      if (answer === 'none') return null
      if (answer !== 'lease') return answer
      return { env: { ...ASKPASS_ENV }, end: (r) => { ends.push(r); return note } }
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

  it('a sign-in it cannot run: no ssh starts, the words say why, and nothing tries it again by itself', async () => {
    const ssh = new FakeSsh({ answer: ok })
    ssh.signIn = signIn({ refused: 'it signs in with a password, and the reason' })
    const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    expect(ssh.calls).toHaveLength(0)
    expect(r).toEqual({ code: null, stdout: '', stderr: '', timedOut: false, signInRefused: 'it signs in with a password, and the reason' })
    expect(sshFailure(r)).toBe('it signs in with a password, and the reason')
    expect(isFinalSshFailure(r)).toBe(true)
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
  })

  it('a sign-in it cannot run: no ssh starts, and the failure is final', async () => {
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }) })
    ssh.signIn = signIn({ refused: 'it signs in with a password, and the reason' })
    const err = await openScriptStream(ssh, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then(() => null, (e: Error & { final?: boolean }) => e)
    expect(ssh.calls).toHaveLength(0)
    expect(err?.message).toBe('it signs in with a password, and the reason')
    expect(err?.final).toBe(true)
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
