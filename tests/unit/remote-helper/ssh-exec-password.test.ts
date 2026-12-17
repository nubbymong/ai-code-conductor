/**
 * The session helper's ssh for a machine whose saved config keeps a password
 * (2.1.3-beta.26; src/main/remote-helper/ssh-exec.ts with
 * ./askpass.ts): its argv turns BatchMode off, asks one password prompt, key
 * and password sign-in only, and takes only a host key already known (a
 * first connection's included); its environment adds the lease's askpass
 * variables to the allow-list's and nothing else; the lease ends with how
 * ssh ended, and its words name a sign-in it caused; where its saved
 * password cannot be used now, that ssh (an exec or a bridge) signs in by
 * key exactly as before and a Permission denied says why. A machine with no
 * saved password is exactly as before, and so is a key config's Add whose
 * machine another config keeps a password for. An askpass that gives no
 * saved password (what the user types)
 * keeps the user's own sign-in methods and turns off only
 * keyboard-interactive, and, where no password answer can come to it (the
 * recheck, F1), password sign-in too, so it never reaches a prompt nothing
 * answers. A password question the user cancels ends that ssh before its
 * askpass answers (the second recheck, F3), in an exec and in a bridge.
 */
import { describe, it, expect } from 'vitest'
import { KEY_SIGN_IN_REFUSED, NO_PASSWORD_OPTION, PASSWORD_OPTIONS, USER_ONLY_OPTIONS, execArgv, isFinalSshFailure, openScriptStream, runScript, sshFailure, type ExecResult, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { ASKING_WINDOW_MS, ASKPASS_DISPLAY, ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, savedPasswordFor, type LeaseOptions, type SignInAnswer, type SignInLease, type SshSignIn } from '../../../src/main/remote-helper/askpass'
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
 *  gives no saved password, only what the user types; `no-password`: the same
 *  where no password answer can come), and keeps each lease's end. */
function signIn(answer: 'lease' | 'user' | 'no-password' | 'no-terminal' | 'none' | { keyOnly: string }, note: string | null = null): SshSignIn & { ends: Array<{ code: number | null; stderr: string }>; asked: Array<[SshTarget, [number, number] | null]>; options: LeaseOptions[] } {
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
      if (answer !== 'lease' && answer !== 'user' && answer !== 'no-password' && answer !== 'no-terminal') return answer
      // 'no-terminal': an ssh older than 8.4 (askpass.ts lease): DISPLAY, and no terminal for it to read from.
      if (answer === 'no-terminal') return { env: { ...ASKPASS_ENV, DISPLAY: ASKPASS_DISPLAY }, noTerminal: true, end: (r) => { ends.push(r); return note } }
      return { env: { ...ASKPASS_ENV }, ...(answer !== 'lease' ? { userOnly: true } : {}), ...(answer === 'no-password' ? { noPassword: true } : {}), end: (r) => { ends.push(r); return note } }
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

  it('no password answer can come: password sign-in off, BatchMode still no (a held passphrase answers), and only then', () => {
    expect(NO_PASSWORD_OPTION).toBe('PasswordAuthentication=no')
    const a = execArgv(T, { version: [9, 5], password: true, userOnly: true, noPassword: true }, 'CMD')
    expect(opt(a, NO_PASSWORD_OPTION)).toBe(true)
    for (const o of USER_ONLY_OPTIONS) expect(opt(a, o), o).toBe(true)
    expect(a).not.toContain('BatchMode=yes')
    expect(a.slice(-7)).toEqual(['-p', '2222', '-l', 'dev', '--', 'rocky.lan', 'CMD'])
    // An askpass the user can answer, a saved password's ssh, and a key-only ssh: password sign-in is theirs as before.
    expect(execArgv(T, { version: [9, 5], password: true, userOnly: true }, 'CMD')).not.toContain(NO_PASSWORD_OPTION)
    expect(execArgv(T, { version: [9, 5], password: true }, 'CMD')).not.toContain(NO_PASSWORD_OPTION)
    expect(execArgv(T, { version: [9, 5], password: true, noPassword: true }, 'CMD')).not.toContain(NO_PASSWORD_OPTION)
    expect(execArgv(T, { version: [9, 5], userOnly: true, noPassword: true }, 'CMD')).toEqual(execArgv(T, { version: [9, 5] }, 'CMD'))
    expect(execArgv(T, { version: [9, 5] }, 'CMD')).not.toContain(NO_PASSWORD_OPTION)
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
    expect(a).not.toContain(NO_PASSWORD_OPTION)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): an ssh older than 8.4 reads its password from its askpass only with no terminal and DISPLAY set; the
  // lease says it needs no terminal, and the exec then starts ssh detached (its own session). Any other ssh is started as before.
  it('a lease that needs no terminal: ssh is started detached, with the lease\'s variables (DISPLAY among them); a lease that does not: not', async () => {
    const older = new FakeSsh({ answer: ok })
    older.version = async () => [8, 2]
    older.signIn = signIn('no-terminal')
    await runScript(older, T, 'version', [N, D, I, FOLDER, SHA])
    expect(older.calls[0].detached).toBe(true)
    expect(older.calls[0].env).toEqual({ PATH: 'C:\\Windows', ...ASKPASS_ENV, DISPLAY: ASKPASS_DISPLAY })
    for (const o of PASSWORD_OPTIONS) expect(opt(older.calls[0].args, o), o).toBe(true)
    const newer = new FakeSsh({ answer: ok })
    newer.signIn = signIn('lease')
    await runScript(newer, T, 'version', [N, D, I, FOLDER, SHA])
    expect(newer.calls[0].detached).toBeUndefined()
    expect(newer.calls[0].env).not.toHaveProperty('DISPLAY')
    // No sign-in at all: as before.
    const plain = new FakeSsh({ answer: ok })
    await runScript(plain, T, 'version', [N, D, I, FOLDER, SHA])
    expect(plain.calls[0].detached).toBeUndefined()
  })

  it('a lease whose password nothing can answer: the argv has password sign-in off', async () => {
    const ssh = new FakeSsh({ answer: ok })
    ssh.signIn = signIn('no-password')
    await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    const a = ssh.calls[0].args
    for (const o of [...USER_ONLY_OPTIONS, NO_PASSWORD_OPTION]) expect(opt(a, o), o).toBe(true)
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

  // The recheck at the lane merge, F3: the typed password is for a machine
  // none of whose configs keeps a saved password the app can use, as the
  // Settings text, the Feature Guide, the guide and the tip say; not "a
  // password its config does not keep" (another config of that machine may
  // keep one, and one the app cannot use does not stop the question).
  it('the key words say which password is asked for at a press of Check', () => {
    expect(KEY_SIGN_IN_REFUSED).toBe('it did not take a key sign-in (for a key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, press Check on the Machines page: the app asks you for it there; a config that keeps a password signs in with it)')
    expect(KEY_SIGN_IN_REFUSED).not.toContain('its config does not keep')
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
  /** ssh as a key config started it before 2.1.3-beta.26: no sign-in at all. */
  async function keyArgv(o: { firstConnection?: boolean } = {}, version: [number, number] = [9, 5]): Promise<{ args: string[]; env?: Record<string, string> }> {
    const plain = new FakeSsh({ answer: ok })
    plain.version = async () => version
    await runScript(plain, T, 'version', [N, D, I, FOLDER, SHA], o)
    return { args: plain.calls[0].args, env: plain.calls[0].env }
  }
  // Probe P2 is the Windows ssh client's limit (2.1.3-beta.30),
  // so the rule is switched on here (needsAsciiProgram) whatever host runs
  // this, with that host's own endpoint kind for the leases; a case that
  // passes false tries the macOS and Linux rule.
  async function withBroker(program: string, version: [number, number], o: { firstConnection?: boolean; ownPassword?: boolean } = {}, answer: () => { code: number; stdout?: string; stderr?: string } = ok, before: (b: AskpassBroker) => void = () => {}, needsAsciiProgram = true) {
    const broker = new AskpassBroker({ platform: process.platform, needsAsciiProgram, olderRule: false, program: () => program, exists: () => true, password: (t) => savedPasswordFor([KEY, PASSWORD], t, () => 'the sibling password'), log: () => {} })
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
    // 2.1.3-beta.39 (lane LEG39, PR 5): the Windows rule (olderRule off, whatever host runs this); below, where the older askpass rule holds.
    const b = await withBroker('C:\\aicc\\aicc-helper.exe', [8, 1])
    expect(b.call, 'an ssh started').toBeDefined()
    expect(b.call.args).toEqual(old.args)
    expect(b.call.env).toEqual(old.env)
    const later = await keyArgv()
    const c = await withBroker(nonAscii, [9, 5], {}, () => ({ code: 255, stderr: 'Permission denied (publickey,password).' }))
    expect(c.call.args).toEqual(later.args)
    expect(sshFailure(c.r)).toBe(ASKPASS_TEXT.notSent(ASKPASS_TEXT.nonAscii))
  })

  // The counterpart: the ssh of macOS and Linux starts an askpass from any
  // folder, so the same program is given to it as it is, with the saved
  // password's argv, and no reason names the folder (this fake ssh never asks
  // the askpass, so its Permission denied reads as a key sign-in's).
  it('the same folder name where the ssh client takes a program from any folder (macOS and Linux): the saved password\'s argv, the program as it is, and no plain-ASCII note', async () => {
    const c = await withBroker(nonAscii, [9, 5], {}, () => ({ code: 255, stderr: 'Permission denied (publickey,password).' }), undefined, false)
    expect(c.call.env?.SSH_ASKPASS).toBe(nonAscii)
    for (const o of PASSWORD_OPTIONS) expect(opt(c.call.args, o), o).toBe(true)
    expect(c.call.args).not.toContain('BatchMode=yes')
    expect(c.r.signInNote).toBeUndefined()
    expect(sshFailure(c.r)).toBe(KEY_SIGN_IN_REFUSED)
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

  // The app's Add always presses retry() first.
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

// The recheck at the lane merge, F2: where the app has a sign-in problem of its
// own, it asks nothing, a press of Check or Add included, so a key config's
// Permission denied (a key with a passphrase ssh-agent does not hold) must not
// say "press Check: the app asks you for it there".
describe('a key config\'s ssh where the app has a sign-in problem of its own (the real askpass server)', () => {
  const KEY = { id: 'cfg-key', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 2222, username: 'dev' } }
  const denied = () => ({ code: 255, stderr: 'dev@rocky.lan: Permission denied (publickey,password).' })
  const LONG = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
  // Probe P2 is the Windows ssh client's limit, so the rule is switched on here
  // (needsAsciiProgram) whatever host runs this; `over.needsAsciiProgram`
  // false tries the macOS and Linux rule.
  async function keyMachine(version: [number, number], over: { program?: string; exists?: boolean; needsAsciiProgram?: boolean } = {}, o: { firstConnection?: boolean } = {}, answer: () => { code: number; stdout?: string; stderr?: string } = denied) {
    const asked: unknown[] = []
    const broker = new AskpassBroker({ platform: process.platform, needsAsciiProgram: over.needsAsciiProgram ?? true, olderRule: false, program: () => over.program ?? 'C:\\aicc\\aicc-helper.exe', exists: () => over.exists ?? true, password: (t) => savedPasswordFor([KEY], t, () => null), ask: async (q) => { asked.push(q); return { answer: 'x', keep: false } }, log: () => {} })
    const ssh = new FakeSsh({ answer })
    ssh.version = async () => version
    ssh.signIn = broker
    // The user is at that machine: the app's Check and Add press retry() first.
    broker.retry(T)
    try {
      const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA], o)
      return { r, call: ssh.calls[0], asked }
    } finally {
      await broker.close()
    }
  }

  it('Windows 10\'s OpenSSH 8.1: a Check\'s and an Add\'s Permission denied say the app cannot ask, with why, and what to do', async () => {
    const WORDS = 'it did not take a key sign-in, and the app cannot ask for a key\'s passphrase or a password here: the ssh on this computer (OpenSSH 8.1) is older than 8.4, which a password sign-in through the session helper needs (sign in with a key that has no passphrase, or one ssh-agent holds)'
    const check = await keyMachine([8, 1])
    expect(check.call.args).toContain('BatchMode=yes')
    expect(check.call.env?.SSH_ASKPASS).toBeUndefined()
    expect(check.r.signInNote).toBe(WORDS)
    expect(sshFailure(check.r)).toBe(WORDS)
    expect(sshFailure(check.r)).toBe(ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.oldSsh([8, 1])))
    expect(sshFailure(check.r)).not.toBe(KEY_SIGN_IN_REFUSED)
    expect(sshFailure(check.r)).not.toMatch(/press Check|Machines page/)
    expect(isFinalSshFailure(check.r)).toBe(true)
    expect(check.asked).toEqual([])
    const add = await keyMachine([8, 1], {}, { firstConnection: true })
    expect(add.call.args).toContain('StrictHostKeyChecking=accept-new')
    expect(sshFailure(add.r)).toBe(WORDS)
    // A key sign-in that works says nothing of it.
    const fine = await keyMachine([8, 1], {}, {}, () => ({ code: 0, stdout: 'fine\n' }))
    expect(fine.r.signInNote).toBeUndefined()
    expect(sshFailure(fine.r)).toBeNull()
  })

  it('no askpass program, or one in a folder outside ASCII with no short name: the same note, with its own reason', async () => {
    const gone = await keyMachine([9, 5], { exists: false })
    expect(sshFailure(gone.r)).toBe(ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.noProgram))
    const nonAscii = await keyMachine([9, 5], { program: LONG })
    expect(sshFailure(nonAscii.r)).toBe(ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.nonAscii))
    expect(nonAscii.asked).toEqual([])
  })

  // The counterpart: on macOS and Linux that folder is no problem of the app's,
  // so the user's askpass is given to ssh as it is and no note names the folder:
  // a Permission denied says what a key sign-in's does, press Check.
  it('the same folder name where the ssh client takes a program from any folder (macOS and Linux): an askpass for what the user types, the program as it is, and no plain-ASCII note', async () => {
    const r = await keyMachine([9, 5], { program: LONG, needsAsciiProgram: false })
    expect(r.call.env?.SSH_ASKPASS).toBe(LONG)
    for (const o of USER_ONLY_OPTIONS) expect(opt(r.call.args, o), o).toBe(true)
    expect(r.r.signInNote).toBeUndefined()
    expect(sshFailure(r.r)).toBe(KEY_SIGN_IN_REFUSED)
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
    expect(user.calls[0].args).not.toContain(NO_PASSWORD_OPTION)
    // And where nothing can answer a password: password sign-in off, the session's bridge included.
    const none = new FakeSsh({ answer: () => ({ code: 1 }), bridgeExit: 3 })
    none.signIn = signIn('no-password')
    await openScriptStream(none, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then((o) => o.result)
    for (const o of [...USER_ONLY_OPTIONS, NO_PASSWORD_OPTION]) expect(opt(none.calls[0].args, o), o).toBe(true)
  })

  it('a lease that needs no terminal: the session\'s bridge is started detached too', async () => {
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }), bridgeExit: 3 })
    ssh.signIn = signIn('no-terminal')
    const opened = await openScriptStream(ssh, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000)
    await opened.result
    expect(ssh.calls[0].detached).toBe(true)
    expect(ssh.calls[0].env).toEqual({ PATH: 'C:\\Windows', ...ASKPASS_ENV, DISPLAY: ASKPASS_DISPLAY })
    const newer = new FakeSsh({ answer: () => ({ code: 1 }), bridgeExit: 3 })
    newer.signIn = signIn('lease')
    await (await openScriptStream(newer, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000)).result
    expect(newer.calls[0].detached).toBeUndefined()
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

// Once the user ticks Keep on one key's
// passphrase, every automatic ssh to any machine got an askpass with BatchMode
// off. At a password prompt nothing could answer, the askpass's refusal makes
// ssh send an empty password: a failed try on the account (fail2ban), once per
// automatic step, and the machine then needed the user, so it kept doing it.
describe('an automatic ssh to a machine nothing can answer a password for (the real askpass server)', () => {
  const A: SshTarget = { host: 'pi.lan', port: 22, user: 'dev' }
  const PROGRAM = 'C:\\aicc\\aicc-helper.exe'
  const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
  const denied = () => ({ code: 255, stderr: 'dev@rocky.lan: Permission denied (publickey,password).\r\n' })

  /** A broker for key configs (no saved password) whose dialog keeps what the user types, and the clock it reads. */
  function made(over: { ask?: boolean } = {}) {
    let clock = 1_000_000
    const broker = new AskpassBroker({
      platform: process.platform, program: () => PROGRAM, exists: () => true, password: () => ({ none: true }), log: () => {}, now: () => clock,
      ...(over.ask === false ? {} : { ask: async () => ({ answer: 'kept answer', keep: true }) }),
    })
    return { broker, later: (ms: number) => { clock += ms } }
  }
  /** What the user typed and ticked Keep for, on `target`, the way the app asks it. */
  async function keep(broker: AskpassBroker, target: SshTarget, prompt: string, end: { code: number | null; stderr: string } = { code: 0, stderr: '' }): Promise<string> {
    broker.retry(target)
    const l = await broker.lease(target, [9, 5]) as SignInLease
    const reply = await broker.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(prompt)}`)
    l.end(end)
    return reply
  }
  async function exec(broker: AskpassBroker, target: SshTarget = T, answer: () => { code: number; stderr?: string } = denied) {
    const ssh = new FakeSsh({ answer })
    ssh.signIn = broker
    const r = await runScript(ssh, target, 'version', [N, D, I, FOLDER, SHA])
    return { args: ssh.calls[0].args, r }
  }
  const PASSPHRASE = "Enter passphrase for key 'C:\\Users\\dev/.ssh/id_ed25519': "
  const ok = (s: string) => `ok ${hex(s)}\n`

  it('a passphrase kept on machine A: an automatic ssh to key machine B has password sign-in off, so it never reaches a password prompt, and says sign-in is needed', async () => {
    const { broker, later } = made()
    expect(await keep(broker, A, PASSPHRASE)).toBe(ok('kept answer'))
    later(ASKING_WINDOW_MS + 1)
    const b = await exec(broker)
    expect(opt(b.args, NO_PASSWORD_OPTION)).toBe(true)
    for (const o of USER_ONLY_OPTIONS) expect(opt(b.args, o), o).toBe(true)
    expect(sshFailure(b.r)).toBe(ASKPASS_TEXT.needed)
    await broker.close()
  })

  it('a machine that needed the user: its automatic ssh likewise, until one signs in', async () => {
    const { broker, later } = made()
    await keep(broker, A, PASSPHRASE)
    later(ASKING_WINDOW_MS + 1)
    expect(sshFailure((await exec(broker)).r)).toBe(ASKPASS_TEXT.needed)
    // The passphrase kept for A is refused there, and dropped: nothing is held any more.
    const l = await broker.lease(A, [9, 5]) as SignInLease
    await broker.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(PASSPHRASE)}`)
    l.end({ code: 255, stderr: 'dev@pi.lan: Permission denied (publickey).' })
    const needed = await exec(broker)
    expect(opt(needed.args, NO_PASSWORD_OPTION)).toBe(true)
    expect(opt(needed.args, 'BatchMode=no')).toBe(true)
    expect(sshFailure(needed.r)).toBe(ASKPASS_TEXT.needed)
    // One that signs in ends the need: key sign-in as before.
    const signs = await exec(broker, T, () => ({ code: 0 }))
    expect(signs.r.code).toBe(0)
    const after = await exec(broker)
    expect(after.args).toContain('BatchMode=yes')
    expect(after.args).not.toContain(NO_PASSWORD_OPTION)
    await broker.close()
  })

  it('inside the asking window of a press, a password can be asked: not turned off', async () => {
    const { broker, later } = made()
    await keep(broker, A, PASSPHRASE)
    later(ASKING_WINDOW_MS + 1)
    broker.retry(T)
    const pressed = await exec(broker)
    expect(opt(pressed.args, 'BatchMode=no')).toBe(true)
    expect(pressed.args).not.toContain(NO_PASSWORD_OPTION)
    // Past the window it is turned off again.
    later(ASKING_WINDOW_MS + 1)
    expect(opt((await exec(broker)).args, NO_PASSWORD_OPTION)).toBe(true)
    await broker.close()
  })

  it('a password the user typed and ticked Keep for, held for that machine: not turned off', async () => {
    const { broker, later } = made()
    expect(await keep(broker, T, "dev@rocky.lan's password: ")).toBe(ok('kept answer'))
    later(ASKING_WINDOW_MS + 1)
    const held = await exec(broker)
    expect(opt(held.args, 'BatchMode=no')).toBe(true)
    expect(held.args).not.toContain(NO_PASSWORD_OPTION)
    await broker.close()
  })

  it('with no dialog to show even at a press (a build with none), turned off', async () => {
    const { broker } = made({ ask: false })
    broker.retry(T)
    const pressed = await exec(broker)
    expect(opt(pressed.args, NO_PASSWORD_OPTION)).toBe(true)
    await broker.close()
  })
})

// A password question the user
// cancelled, or let time out, at their own press still ended in one empty
// password: the askpass said no, OpenSSH's read_passphrase gave an empty
// string, and ssh sent it (sshd logs a failed password; fail2ban counts it).
// ssh is blocked on the askpass until it replies, so the app ends it first.
describe('a password question the user cancels (the real askpass server, an ssh that sends an empty password if it is given no answer)', () => {
  const PROGRAM = 'C:\\aicc\\aicc-helper.exe'
  const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
  const PASSWORD = "dev@rocky.lan's password: "
  const PASSPHRASE = "Enter passphrase for key 'C:\\Users\\dev/.ssh/id_ed25519': "
  const refusedText = 'dev@rocky.lan: Permission denied (publickey,password).\r\n'

  /** An ssh that asks `prompt` of the askpass once it starts and, given no answer, sends an empty password, which the machine refuses. */
  function host(prompt: string) {
    const broker = new AskpassBroker({
      platform: process.platform, program: () => PROGRAM, exists: () => true, password: () => ({ none: true }), log: () => {}, now: () => 1_000_000,
      ask: async () => null,
    })
    const seen: string[] = []
    const ssh = new FakeSsh({ answer: () => ({ code: 0 }) })
    ssh.signIn = broker
    ssh.spawn = ((_file: string, _args: readonly string[], opts?: { env?: Record<string, string> }) => {
      const c = new FakeChild(43000)
      setImmediate(() => {
        void broker.answer(`AICC-ASKPASS 1 ${opts?.env?.[ASKPASS_TOKEN_ENV]} ${hex(prompt)}`).then((reply) => {
          // Whether ssh was already ended on this computer when the askpass's reply reached it.
          seen.push(`reply ${reply.trim()}, ssh ended ${c.killed}`)
          if (c.killed) return
          c.stderr.write(refusedText)
          setImmediate(() => c.finish(255))
        })
      })
      return c as unknown as ChildProcess
    }) as unknown as FakeSsh['spawn']
    return { broker, ssh, seen }
  }

  it('an exec: ssh is ended before the reply, nothing is sent, and its failure is final and says the sign-in was cancelled', async () => {
    const { broker, ssh, seen } = host(PASSWORD)
    broker.retry(T)
    const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    expect(seen).toEqual(['reply no, ssh ended true'])
    expect(r.signInCancelled).toBe(true)
    expect(r.code).toBeNull()
    expect(r.stderr).not.toMatch(/Permission denied/)
    expect(sshFailure(r)).toBe(ASKPASS_TEXT.cancelled)
    expect(isFinalSshFailure(r)).toBe(true)
    await broker.close()
  })

  it('a bridge: the same, and its error is final with those words', async () => {
    const { broker, ssh, seen } = host(PASSWORD)
    broker.retry(T)
    const err = await openScriptStream(ssh, T, 'bridge', [N, D, I, FOLDER, SHA, SID], N, 5_000).then(() => null, (e: Error & { final?: boolean }) => e)
    expect(seen).toEqual(['reply no, ssh ended true'])
    expect(err?.message).toBe(ASKPASS_TEXT.cancelled)
    expect(err?.final).toBe(true)
    await broker.close()
  })

  it('a passphrase question that is cancelled ends nothing: ssh goes on, and a Permission denied says it was cancelled', async () => {
    const { broker, ssh, seen } = host(PASSPHRASE)
    broker.retry(T)
    const r = await runScript(ssh, T, 'version', [N, D, I, FOLDER, SHA])
    expect(seen).toEqual(['reply no, ssh ended false'])
    expect(r.signInCancelled).toBeUndefined()
    expect(r.code).toBe(255)
    expect(sshFailure(r)).toBe(ASKPASS_TEXT.cancelled)
    expect(isFinalSshFailure(r)).toBe(true)
    await broker.close()
  })

  it('an ssh ended by the app is a failure of its own kind: the cancelled words, final, and nothing else reads it as a remote command\'s exit', () => {
    const cut: ExecResult = { code: null, signal: 'SIGTERM', stdout: '', stderr: '', timedOut: false, signInCancelled: true, signInNote: ASKPASS_TEXT.cancelled }
    expect(sshFailure(cut)).toBe(ASKPASS_TEXT.cancelled)
    expect(isFinalSshFailure(cut)).toBe(true)
    // Without the mark the same end is not a failure of ssh's sign-in.
    expect(sshFailure({ ...cut, signInCancelled: undefined })).toBeNull()
    expect(isFinalSshFailure({ ...cut, signInCancelled: undefined })).toBe(false)
    // Without words, a refused sign-in's own.
    expect(sshFailure({ ...cut, signInNote: undefined })).toBe(KEY_SIGN_IN_REFUSED)
  })
})
