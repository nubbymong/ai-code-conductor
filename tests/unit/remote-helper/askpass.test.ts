/**
 * Password sign-in for the session helper's ssh (2.1.3-beta.26, planning
 * #487; src/main/remote-helper/askpass.ts): which configs' saved password a
 * machine gets, when the askpass server releases it (only at ssh's own
 * password prompt for that machine, once per ssh, never at a passphrase, a
 * host key question, a code or a keyboard-interactive prompt), when it is
 * not given to ssh, which then signs in by key exactly as before with the
 * reason as its note (no askpass program, one in a folder whose name has a
 * letter outside ASCII, an ssh older than 8.4, a password ssh cannot take,
 * an Add's first connection from a config that keeps none), and that a
 * password the machine refused is not sent again by itself until the user
 * presses Check or Add. The server is this run's real
 * one (a named pipe on Windows, a socket in a private folder elsewhere),
 * reached as the askpass reaches it; no ssh and no host.
 */
import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import {
  ASKPASS_ENDPOINT_ENV, ASKPASS_PROMPTS_MAX, ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, passwordPromptHost, readSshNames, savedPasswordFor,
  type AskpassDeps, type SavedPassword, type SignInLease,
} from '../../../src/main/remote-helper/askpass'
import type { SshTarget } from '../../../src/main/remote-helper/ssh-exec'

const T: SshTarget = { host: 'rocky.lan', port: 2222, user: 'dev' }
const PROGRAM = process.platform === 'win32' ? 'C:\\Program Files\\AI Code Conductor\\resources\\helper\\aicc-helper.exe' : '/opt/aicc/resources/helper/aicc-helper'
const SECRET = 'correct horse battery staple'
const PROMPT = "dev@rocky.lan's password: "
const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')

const brokers: AskpassBroker[] = []
afterEach(async () => { for (const b of brokers.splice(0)) await b.close() })

function broker(over: Partial<AskpassDeps> = {}, saved: SavedPassword = { password: SECRET }): { b: AskpassBroker; logs: string[]; seen: Array<{ released: boolean; refusedPrompts: number; failed: boolean }> } {
  const logs: string[] = []
  const seen: Array<{ released: boolean; refusedPrompts: number; failed: boolean }> = []
  const b = new AskpassBroker({
    platform: process.platform,
    program: () => PROGRAM,
    exists: () => true,
    password: () => saved,
    log: (m) => logs.push(m),
    observe: (e) => seen.push({ released: e.released, refusedPrompts: e.refusedPrompts, failed: e.failed }),
    ...over,
  })
  brokers.push(b)
  return { b, logs, seen }
}

async function leaseOf(b: AskpassBroker, target: SshTarget = T, version: [number, number] | null = [9, 5]): Promise<SignInLease> {
  const l = await b.lease(target, version)
  if (l === null || 'keyOnly' in l) throw new Error(`no lease: ${JSON.stringify(l)}`)
  return l
}

/** What a saved password that cannot be used now gives ssh: key sign-in, with why as its note. */
const keyOnly = (why: string) => ({ keyOnly: ASKPASS_TEXT.notSent(why) })

const ask = (b: AskpassBroker, l: SignInLease, prompt: string) => b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(prompt)}`)
const released = (password: string) => `ok ${hex(password)}\n`

describe('ssh\'s own password prompt', () => {
  it('is <user>@<host>\'s password: for that user, with one trailing space or none; its host is read lower-case', () => {
    expect(passwordPromptHost(PROMPT, 'dev')).toBe('rocky.lan')
    expect(passwordPromptHost("dev@rocky.lan's password:", 'dev')).toBe('rocky.lan')
    expect(passwordPromptHost("dev@Rocky.LAN's password: ", 'dev')).toBe('rocky.lan')
    expect(passwordPromptHost("dev@10.0.0.5's password: ", 'dev')).toBe('10.0.0.5')
    // A user name that holds an @ (USER_RE allows one).
    expect(passwordPromptHost("dev@corp@rocky.lan's password: ", 'dev@corp')).toBe('rocky.lan')
  })

  it('is nothing else: another user, a passphrase, a host key question, a code, keyboard-interactive, more text', () => {
    for (const p of [
      "root@rocky.lan's password: ",
      "Enter passphrase for key 'C:\\Users\\dev/.ssh/id_ed25519': ",
      'Are you sure you want to continue connecting (yes/no/[fingerprint])? ',
      'Verification code: ',
      '(dev@rocky.lan) Password: ',
      'Password: ',
      "dev@rocky.lan's password:  ",
      "dev@rocky.lan's password: x",
      "dev@rocky lan's password: ",
      "dev@'s password: ",
      // Another user whose name is as long as the target's: the user is checked, not only skipped over.
      "bob@rocky.lan's password: ",
    ]) expect(passwordPromptHost(p, 'dev'), p).toBeNull()
  })
})

describe('which saved password a machine gets', () => {
  const ssh = (id: string, over: Record<string, unknown> = {}) => ({ id, sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 2222, username: 'dev', hasPassword: true, ...over } })
  const store: Record<string, string> = { a: 'one', b: 'one', c: 'two', e: '' }
  const load = (id: string) => store[id] ?? null

  it('its configs\' one password, however many keep it; none kept is key sign-in', () => {
    expect(savedPasswordFor([ssh('a')], T, load)).toEqual({ password: 'one' })
    expect(savedPasswordFor([ssh('a'), ssh('b')], T, load)).toEqual({ password: 'one' })
    expect(savedPasswordFor([ssh('k', { hasPassword: undefined })], T, load)).toEqual({ none: true })
    expect(savedPasswordFor(null, T, load)).toEqual({ none: true })
  })

  it('only a config of that host, port and user, of the SSH kind', () => {
    expect(savedPasswordFor([ssh('c', { host: 'pi.lan' }), ssh('c', { port: 22 }), ssh('c', { username: 'root' }), { ...ssh('c'), sessionType: 'local' }, ssh('a')], T, load)).toEqual({ password: 'one' })
  })

  it('a config that names no port is port 22\'s, and only port 22\'s', () => {
    const noPort = { id: 'a', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', username: 'dev', hasPassword: true } }
    expect(savedPasswordFor([noPort], { ...T, port: 22 }, load)).toEqual({ password: 'one' })
    expect(savedPasswordFor([noPort], T, load)).toEqual({ none: true })
  })

  it('different passwords: none, and why; one that does not read: why, unless another reads', () => {
    expect(savedPasswordFor([ssh('a'), ssh('c')], T, load)).toEqual({ problem: ASKPASS_TEXT.differ })
    expect(savedPasswordFor([ssh('missing')], T, load)).toEqual({ problem: ASKPASS_TEXT.unreadable })
    expect(savedPasswordFor([ssh('e')], T, load)).toEqual({ problem: ASKPASS_TEXT.unreadable })
    expect(savedPasswordFor([ssh('missing'), ssh('a')], T, load)).toEqual({ password: 'one' })
  })
})

describe('the askpass server: what it releases', () => {
  it('a lease gives ssh the askpass program, force, this run\'s endpoint and a token of its own, and no password', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    expect(l.env.SSH_ASKPASS).toBe(PROGRAM)
    expect(l.env.SSH_ASKPASS_REQUIRE).toBe('force')
    expect(l.env[ASKPASS_TOKEN_ENV]).toMatch(/^[0-9a-f]{64}$/)
    if (process.platform === 'win32') expect(l.env[ASKPASS_ENDPOINT_ENV]).toMatch(/^\\\\\.\\pipe\\aicc-askpass-[0-9a-f]{32}$/)
    else expect(path.basename(l.env[ASKPASS_ENDPOINT_ENV])).toBe('askpass.sock')
    expect(Object.values(l.env).join('\n')).not.toContain(SECRET)
    const second = await leaseOf(b)
    expect(second.env[ASKPASS_TOKEN_ENV]).not.toBe(l.env[ASKPASS_TOKEN_ENV])
    expect(second.env[ASKPASS_ENDPOINT_ENV]).toBe(l.env[ASKPASS_ENDPOINT_ENV])
  })

  it('the saved password, once, at ssh\'s own password prompt for that machine', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    expect(await ask(b, l, PROMPT)).toBe(released(SECRET))
    expect(await ask(b, l, PROMPT)).toBe('no\n')
  })

  it('never at a passphrase, a host key question, a code, keyboard-interactive or another machine\'s prompt', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    for (const p of ["Enter passphrase for key 'id_ed25519': ", 'Are you sure you want to continue connecting (yes/no/[fingerprint])? ', '(dev@rocky.lan) Password: ', "dev@other.lan's password: "]) {
      expect(await ask(b, l, p), p).toBe('no\n')
    }
  })

  it('the host name or host key alias ssh\'s configuration gives the target counts as its host', async () => {
    const asked: SshTarget[] = []
    const { b } = broker({ names: async (t) => { asked.push(t); return ['10.0.0.5'] } })
    const l = await leaseOf(b)
    expect(await ask(b, l, "dev@10.0.0.6's password: ")).toBe('no\n')
    expect(await ask(b, l, "dev@10.0.0.5's password: ")).toBe(released(SECRET))
    // Read once per ssh, for the target.
    expect(asked).toEqual([T])
  })

  it('at most four prompts per ssh: a fifth is refused even when it is the password prompt', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    for (let i = 0; i < ASKPASS_PROMPTS_MAX; i++) expect(await ask(b, l, 'Verification code: ')).toBe('no\n')
    expect(await ask(b, l, PROMPT)).toBe('no\n')
  })

  it('the fourth prompt is still read: the password prompt then is answered', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    for (let i = 0; i < ASKPASS_PROMPTS_MAX - 1; i++) expect(await ask(b, l, 'Verification code: ')).toBe('no\n')
    expect(await ask(b, l, PROMPT)).toBe(released(SECRET))
  })

  it('the target\'s host is matched whatever its letter case in the config', async () => {
    const { b } = broker()
    const l = await leaseOf(b, { ...T, host: 'Rocky.LAN' })
    expect(await ask(b, l, PROMPT)).toBe(released(SECRET))
  })

  it('two prompts on one ssh while its names are read: the password goes once', async () => {
    let read!: (names: string[]) => void
    const { b } = broker({ names: () => new Promise<string[]>((r) => { read = r }) })
    const l = await leaseOf(b)
    const prompt = "dev@10.0.0.5's password: "
    const first = ask(b, l, prompt)
    const second = ask(b, l, prompt)
    await new Promise((r) => setImmediate(r))
    read(['10.0.0.5'])
    const replies = await Promise.all([first, second])
    expect(replies.filter((x) => x === released(SECRET))).toHaveLength(1)
    expect(replies.filter((x) => x === 'no\n')).toHaveLength(1)
  })

  it('nothing for a token it did not give, a line it does not take, or an ssh that ended', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    expect(await b.answer(`AICC-ASKPASS 1 ${'0'.repeat(64)} ${hex(PROMPT)}`)).toBe('no\n')
    expect(await b.answer(`AICC-ASKPASS 2 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(PROMPT)}`)).toBe('no\n')
    expect(await b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV].toUpperCase()} ${hex(PROMPT)}`)).toBe('no\n')
    expect(await b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(PROMPT)}0`)).toBe('no\n')
    expect(await b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${'61'.repeat(1025)}`)).toBe('no\n')
    expect(l.end({ code: 0, stderr: '' })).toBeNull()
    expect(await ask(b, l, PROMPT)).toBe('no\n')
  })

  it('reached as the askpass reaches it: one line in, one line out, at this run\'s endpoint', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    const reply = await new Promise<string>((resolve, reject) => {
      const s = net.connect(l.env[ASKPASS_ENDPOINT_ENV])
      let got = ''
      s.on('data', (c) => { got += c.toString('latin1') })
      s.on('end', () => resolve(got))
      s.on('error', reject)
      s.write(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(PROMPT)}\n`)
    })
    expect(reply).toBe(released(SECRET))
  })

  it('off Windows, its socket is in a folder of its own that no one else may open', async () => {
    if (process.platform === 'win32') return
    const { b } = broker({ tmpdir: () => os.tmpdir() })
    const l = await leaseOf(b)
    const dir = path.dirname(l.env[ASKPASS_ENDPOINT_ENV])
    expect(fs.statSync(dir).mode & 0o077).toBe(0)
    await b.close()
    expect(fs.existsSync(dir)).toBe(false)
  })
})

describe('the askpass server: a saved password that is not given to ssh', () => {
  it('no saved password: no lease, key sign-in as before', async () => {
    const { b } = broker({}, { none: true })
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  it('a reason its configs give, an askpass program that is not there, a folder name outside ASCII, an ssh older than 8.4: key sign-in as before, the reason its note', async () => {
    expect(await broker({}, { problem: ASKPASS_TEXT.differ }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.differ))
    expect(await broker({ exists: () => false }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.noProgram))
    expect(await broker({ program: () => null }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.noProgram))
    const nonAscii = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
    expect(await broker({ program: () => nonAscii }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.nonAscii))
    expect(await broker().b.lease(T, [8, 1])).toEqual(keyOnly(ASKPASS_TEXT.oldSsh([8, 1])))
    expect(await broker().b.lease(T, [8, 4])).toHaveProperty('env')
  })

  it('an Add\'s first connection from a config that keeps no password: key sign-in as before, whatever another config of that machine keeps', async () => {
    const { b } = broker()
    expect(await b.lease(T, [9, 5], { firstConnection: true })).toBeNull()
    expect(await b.lease(T, [9, 5], { firstConnection: true, ownPassword: false })).toBeNull()
    // From a config that keeps it: a lease (its argv takes only a known host key).
    expect(await b.lease(T, [9, 5], { firstConnection: true, ownPassword: true })).toHaveProperty('env')
    // Every later step of that machine: the saved password, as before.
    expect(await b.lease(T, [9, 5], { ownPassword: false })).toHaveProperty('env')
  })

  it('the same reasons for the route, at once, with an ssh version not read yet not counted; with a target, also its configs\' own', () => {
    expect(broker().b.problem()).toBeNull()
    expect(broker().b.problem(T)).toBeNull()
    expect(broker({}, { problem: ASKPASS_TEXT.differ }).b.problem()).toBeNull()
    expect(broker({}, { problem: ASKPASS_TEXT.differ }).b.problem(T)).toBe(ASKPASS_TEXT.differ)
    expect(broker({ password: () => { throw new Error('the store broke') } }).b.problem(T)).toBe(ASKPASS_TEXT.unreadable)
    expect(broker({}, { password: 'x'.repeat(1025) }).b.problem(T)).toBe(ASKPASS_TEXT.tooLong)
    expect(broker({}, { none: true }).b.problem(T)).toBeNull()
    expect(broker({ exists: () => false }).b.problem()).toBe(ASKPASS_TEXT.noProgram)
    expect(broker({ program: () => `C:\\${String.fromCodePoint(0x4e2d)}\\aicc-helper.exe` }).b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    const { b } = broker()
    b.noteVersion([8, 1])
    expect(b.problem()).toBe(ASKPASS_TEXT.oldSsh([8, 1]))
    b.noteVersion([9, 5])
    expect(b.problem()).toBeNull()
  })

  it('a password longer than 1024 bytes, or holding a line break, which ssh\'s prompt cannot take', async () => {
    expect(await broker({}, { password: 'x'.repeat(1025) }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.tooLong))
    expect(await broker({}, { password: 'a\nb' }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.tooLong))
    expect(await broker({}, { password: 'x'.repeat(1024) }).b.lease(T, [9, 5])).toHaveProperty('env')
  })
})

describe('a password the machine refused', () => {
  const denied = { code: 255, stderr: 'dev@rocky.lan: Permission denied (publickey,password).\r\n' }

  it('is not sent again by itself: the next ssh to that machine signs in by key only, and its note says why', async () => {
    const { b, logs, seen } = broker()
    const l = await leaseOf(b)
    expect(await ask(b, l, PROMPT)).toBe(released(SECRET))
    expect(l.end(denied)).toBe(ASKPASS_TEXT.passwordRefused)
    expect(seen).toEqual([{ released: true, refusedPrompts: 0, failed: true }])
    expect(await b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.refusedBefore))
    expect(logs.join('\n')).not.toContain(SECRET)
    expect(logs.some((m) => m.includes('it refused the saved password'))).toBe(true)
  })

  it('is tried again after Check or Add (retry), or once the saved password changes; another machine is not held back', async () => {
    let saved: SavedPassword = { password: SECRET }
    const { b } = broker({ password: () => saved })
    const l = await leaseOf(b)
    await ask(b, l, PROMPT)
    l.end(denied)
    expect(await b.lease({ ...T, port: 22 }, [9, 5])).toHaveProperty('env')
    saved = { password: 'another' }
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
    saved = { password: SECRET }
    expect(await b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.refusedBefore))
    b.retry(T)
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
  })

  it('a Permission denied with nothing released is not that: the words say which prompt it did not answer, and nothing is held back', async () => {
    const { b } = broker()
    const l = await leaseOf(b)
    expect(await ask(b, l, 'Verification code: ')).toBe('no\n')
    expect(l.end(denied)).toBe(ASKPASS_TEXT.otherPrompt)
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
    // A passphrase on an ssh the user did not start: no dialog, and sign-in is needed.
    const auto = await leaseOf(b)
    expect(await ask(b, auto, "Enter passphrase for key 'id_ed25519': ")).toBe('no\n')
    expect(auto.end(denied)).toBe(ASKPASS_TEXT.needed)
    const quiet = await leaseOf(b)
    expect(quiet.end(denied)).toBeNull()
    const fine = await leaseOf(b)
    await ask(b, fine, PROMPT)
    expect(fine.end({ code: 0, stderr: '' })).toBeNull()
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
  })
})

describe('ssh -G\'s names', () => {
  it('reads the host name and the host key alias, lower-case, and nothing else', () => {
    expect(readSshNames('user dev\nhostname Rocky.LAN\nport 2222\nhostkeyalias none\n')).toEqual(['rocky.lan'])
    expect(readSshNames('hostname 10.0.0.5\r\nhostkeyalias rocky-key\r\n')).toEqual(['10.0.0.5', 'rocky-key'])
    expect(readSshNames('hostname a b\n')).toEqual([])
  })
})
