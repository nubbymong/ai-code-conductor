/**
 * Password sign-in for the session helper's ssh (2.1.3-beta.26;
 * src/main/remote-helper/askpass.ts): which configs' saved password a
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
import { describe, it, expect, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import {
  ASKING_WINDOW_MS, ASKPASS_COPY_RETRY_MS, ASKPASS_DISPLAY, ASKPASS_ENDPOINT_ENV, ASKPASS_PROMPTS_MAX, ASKPASS_SOCKET_MAX, ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, passwordPromptHost, readSshJump, readSshNames, savedPasswordFor, sshConfigReader,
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
/** A saved password held back after a refusal: the answer also says what that sign-in was not (MACP41 stage 9). */
const HELD_BACK = { ...keyOnly(ASKPASS_TEXT.refusedBefore), missed: 'password' }

const ask = (b: AskpassBroker, l: SignInLease, prompt: string) => b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(prompt)}`)
const released = (password: string) => `ok ${hex(password)}\n`

describe('ssh\'s own password prompt', () => {
  it('is <user>@<host>\'s password: for that user, with one trailing space or none; its host is read lower-case', () => {
    expect(passwordPromptHost(PROMPT, 'dev')).toBe('rocky.lan')
    expect(passwordPromptHost("dev@rocky.lan's password:", 'dev')).toBe('rocky.lan')
    expect(passwordPromptHost("dev@Rocky.LAN's password: ", 'dev')).toBe('rocky.lan')
    expect(passwordPromptHost("dev@10.0.0.5's password: ", 'dev')).toBe('10.0.0.5')
    // A user name that holds an @ (user@domain; the shared user name rule, remoteUserNameProblem
    // in src/shared/remote-names.ts, takes one past the name's first character).
    expect(passwordPromptHost("dev@corp@rocky.lan's password: ", 'dev@corp')).toBe('rocky.lan')
  })

  // 2.1.3-beta.30 (plan C14, step L5.7): a user name may hold a space, a
  // letter outside ASCII and one backslash. ssh prints the prompt in UTF-8
  // with the name as it was given.
  it('reads the prompt of a user name with a space, a letter outside ASCII or a backslash, for that name only', () => {
    const accented = 'aicc-\u00e9l\u00e9ve'
    const decomposed = 'aicc-e\u0301le\u0301ve'
    expect(passwordPromptHost("aicc sp@127.0.0.1's password: ", 'aicc sp')).toBe('127.0.0.1')
    expect(passwordPromptHost(`${accented}@127.0.0.1's password: `, accented)).toBe('127.0.0.1')
    // A domain account: DOMAIN, one backslash, the name.
    const corp = (name: string) => `CORP${String.fromCharCode(92)}${name}`
    expect(corp('dev')).toHaveLength(8)
    expect(passwordPromptHost(`${corp('dev')}@Build.LAN's password:`, corp('dev'))).toBe('build.lan')
    expect(passwordPromptHost(`${corp('aicc sp')}@build.lan's password: `, corp('aicc sp'))).toBe('build.lan')
    // Another name that shares a start, or the same letters in another form, is not this one's prompt.
    expect(passwordPromptHost("aicc@127.0.0.1's password: ", 'aicc sp')).toBeNull()
    expect(passwordPromptHost("aicc sp@127.0.0.1's password: ", 'aicc')).toBeNull()
    expect(passwordPromptHost("sp@127.0.0.1's password: ", 'aicc sp')).toBeNull()
    expect(passwordPromptHost(`${decomposed}@127.0.0.1's password: `, accented)).toBeNull()
    expect(passwordPromptHost("dev@build.lan's password: ", corp('dev'))).toBeNull()
    expect(passwordPromptHost("CORPdev@build.lan's password: ", corp('dev'))).toBeNull()
    expect(passwordPromptHost(`${corp('dev')}@build.lan's password: `, 'dev')).toBeNull()
    // The host part still holds no space, quote or @, whatever the name holds.
    expect(passwordPromptHost("aicc sp@build lan's password: ", 'aicc sp')).toBeNull()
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

  // 2.1.3-beta.30 (lane L8 part 2, item E): the credential store's own read
  // (readCredential) tells none saved from a store that does not read.
  it('a read that says none is saved is none saved, not unreadable; one that failed stays unreadable, and comes first', () => {
    const read = (id: string) => (id === 'a' ? { password: 'one' } : id === 'gone' ? { missing: true as const } : { failed: true as const })
    expect(savedPasswordFor([ssh('gone')], T, read)).toEqual({ problem: ASKPASS_TEXT.notSaved })
    expect(savedPasswordFor([ssh('bad')], T, read)).toEqual({ problem: ASKPASS_TEXT.unreadable })
    expect(savedPasswordFor([ssh('gone'), ssh('bad')], T, read)).toEqual({ problem: ASKPASS_TEXT.unreadable })
    expect(savedPasswordFor([ssh('gone'), ssh('a')], T, read)).toEqual({ password: 'one' })
    expect(savedPasswordFor([ssh('a')], T, () => ({ password: '' }))).toEqual({ problem: ASKPASS_TEXT.unreadable })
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

  it('two prompts on one ssh while its names are read: the password goes once, and the second is refused outright (no dialog, no sign-in needed)', async () => {
    const prompt = "dev@10.0.0.5's password: "
    /** Two prompts at once on one ssh, the names read after both asked: the replies. */
    const twice = async (b: AskpassBroker, l: SignInLease, read: () => (names: string[]) => void): Promise<string[]> => {
      const first = ask(b, l, prompt)
      const second = ask(b, l, prompt)
      await new Promise((r) => setImmediate(r))
      read()(['10.0.0.5'])
      return Promise.all([first, second])
    }
    // An automatic step's ssh.
    let read!: (names: string[]) => void
    let saved: SavedPassword = { password: SECRET }
    const { b } = broker({ names: () => new Promise<string[]>((r) => { read = r }), password: () => saved })
    const l = await leaseOf(b)
    const replies = await twice(b, l, () => read)
    expect(replies.filter((x) => x === released(SECRET))).toHaveLength(1)
    expect(replies.filter((x) => x === 'no\n')).toHaveLength(1)
    // Its end words are ssh's own, not ASKPASS_TEXT.needed...
    expect(l.end({ code: 255, stderr: 'ssh: connect to host 10.0.0.5 port 2222: Connection reset by peer' })).toBeNull()
    // ...and the machine is not marked as needing the user: once its configs
    // keep no password, its next automatic ssh signs in by key as before.
    saved = { none: true }
    expect(await b.lease(T, [9, 5])).toBeNull()
    // While the user is at that machine (a Check pressed): the second prompt opens no dialog either.
    const asked: unknown[] = []
    let read2!: (names: string[]) => void
    const pressed = broker({ names: () => new Promise<string[]>((r) => { read2 = r }), ask: async (q) => { asked.push(q); return { answer: 'typed', keep: false } } })
    pressed.b.retry(T)
    const p = await leaseOf(pressed.b)
    const replies2 = await twice(pressed.b, p, () => read2)
    expect(replies2.filter((x) => x === released(SECRET))).toHaveLength(1)
    expect(replies2.filter((x) => x === 'no\n')).toHaveLength(1)
    expect(asked).toEqual([])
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

  it('off Windows, a temporary folder too long for a socket\'s path (PR #770\'s macOS CI): its folder is made in /tmp instead, 0700, and the askpass reaches it there', async () => {
    if (process.platform === 'win32') return
    // A real folder whose socket would be past every system's limit (sun_path is 108 bytes at most).
    const long = fs.mkdtempSync(path.join(os.tmpdir(), `aicc-long-${'x'.repeat(100)}-`))
    try {
      const { b } = broker({ tmpdir: () => long })
      const l = await leaseOf(b)
      const endpoint = l.env[ASKPASS_ENDPOINT_ENV]
      expect(Buffer.byteLength(endpoint, 'utf8')).toBeLessThanOrEqual(ASKPASS_SOCKET_MAX)
      const dir = path.dirname(endpoint)
      expect(path.dirname(dir)).toBe('/tmp')
      expect(path.basename(dir)).toMatch(/^aicc-askpass-/)
      expect(fs.lstatSync(dir).isDirectory()).toBe(true)
      expect(fs.statSync(dir).mode & 0o777).toBe(0o700)
      const reply = await new Promise<string>((resolve, reject) => {
        const s = net.connect(endpoint)
        let got = ''
        s.on('data', (c) => { got += c.toString('latin1') })
        s.on('end', () => resolve(got))
        s.on('error', reject)
        s.write(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(PROMPT)}\n`)
      })
      expect(reply).toBe(released(SECRET))
      // Nothing was made in the long folder.
      expect(fs.readdirSync(long)).toEqual([])
      await b.close()
      expect(fs.existsSync(dir)).toBe(false)
    } finally {
      fs.rmSync(long, { recursive: true, force: true })
    }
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
    // Probe P2 is the Windows ssh client's limit: the rule is switched on here, whatever host runs this (needsAsciiProgram).
    expect(await broker({ program: () => nonAscii, needsAsciiProgram: true }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.nonAscii))
    // 2.1.3-beta.39 (lane LEG39, PR 5): the ssh's version is a problem only where the older askpass rule is not used (Windows: olderRule off, not probed there); below.
    expect(await broker({ olderRule: false }).b.lease(T, [8, 1])).toEqual(keyOnly(ASKPASS_TEXT.oldSsh([8, 1])))
    expect(await broker({ olderRule: false }).b.lease(T, [8, 4])).toHaveProperty('env')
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

  it('the same reasons for the route, at once, with an ssh version not read yet and a program\'s lookup still running not counted; with a target, also its configs\' own', async () => {
    expect(broker().b.problem()).toBeNull()
    expect(broker().b.problem(T)).toBeNull()
    expect(broker({}, { problem: ASKPASS_TEXT.differ }).b.problem()).toBeNull()
    expect(broker({}, { problem: ASKPASS_TEXT.differ }).b.problem(T)).toBe(ASKPASS_TEXT.differ)
    expect(broker({ password: () => { throw new Error('the store broke') } }).b.problem(T)).toBe(ASKPASS_TEXT.unreadable)
    expect(broker({}, { password: 'x'.repeat(1025) }).b.problem(T)).toBe(ASKPASS_TEXT.tooLong)
    expect(broker({}, { none: true }).b.problem(T)).toBeNull()
    expect(broker({ exists: () => false }).b.problem()).toBe(ASKPASS_TEXT.noProgram)
    // 2.1.3-beta.39 (lane LEG39, PR 5, fix round): the folder's name is what is said once the program's lookup ended with none, not while it runs.
    const folder = broker({ program: () => `C:\\${String.fromCodePoint(0x4e2d)}\\aicc-helper.exe`, needsAsciiProgram: true })
    expect(folder.b.problem()).toBeNull()
    await folder.b.warm()
    expect(folder.b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    const { b } = broker({ olderRule: false })
    b.noteVersion([8, 1])
    expect(b.problem()).toBe(ASKPASS_TEXT.oldSsh([8, 1]))
    expect(b.sshTooOld()).toBe(true)
    b.noteVersion([9, 5])
    expect(b.problem()).toBeNull()
    expect(b.sshTooOld()).toBe(false)
  })

  it('a password longer than 1024 bytes, or holding a line break, which ssh\'s prompt cannot take', async () => {
    expect(await broker({}, { password: 'x'.repeat(1025) }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.tooLong))
    expect(await broker({}, { password: 'a\nb' }).b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.tooLong))
    expect(await broker({}, { password: 'x'.repeat(1024) }).b.lease(T, [9, 5])).toHaveProperty('env')
  })

  // Holding a machine whose configs
  // keep a password the app cannot use (the configs keep different ones, one
  // does not read or is too long) to key sign-in with nothing asked also
  // turned off the key passphrase's dialog at the user's own press, so an Add
  // from a key config with a passphrase asked for it at its probe and then
  // failed at its install. Only a password the machine refused is held back.
  it('a machine whose configs keep a password the app cannot use is not held back: at a press its ssh gets the passphrase dialog and a typed password\'s, an automatic one has password sign-in off, and a Permission denied says why', async () => {
    const denied = { code: 255, stderr: 'dev@rocky.lan: Permission denied (publickey).\r\n' }
    const cases: Array<[string, Partial<AskpassDeps>]> = [
      [ASKPASS_TEXT.differ, { password: (t) => (t.host === T.host ? { problem: ASKPASS_TEXT.differ } : { none: true }) }],
      [ASKPASS_TEXT.unreadable, { password: (t) => { if (t.host === T.host) throw new Error('the store broke'); return { none: true } } }],
      [ASKPASS_TEXT.tooLong, { password: (t) => (t.host === T.host ? { password: 'x'.repeat(1025) } : { none: true }) }],
    ]
    for (const [why, over] of cases) {
      const asked: string[] = []
      let clock = 1_000_000
      const { b } = broker({ ...over, now: () => clock, ask: async (q) => { asked.push(q.kind); return { answer: 'typed', keep: q.kind === 'passphrase' } } })
      // Nothing of the user's: key sign-in as before, and why is the note a Permission denied shows.
      expect(await b.lease(T, [9, 5]), why).toEqual(keyOnly(why))
      // The user's Check: a lease of the user's own, with no saved password given, that asks the key's passphrase and a password.
      b.retry(T)
      const press = await b.lease(T, [9, 5]) as SignInLease
      expect(press, why).toMatchObject({ userOnly: true })
      expect(press, why).not.toHaveProperty('noPassword')
      expect(await ask(b, press, "Enter passphrase for key 'id_ed25519': "), why).toBe(released('typed'))
      expect(await ask(b, press, PROMPT), why).toBe(released('typed'))
      expect(asked, why).toEqual(['passphrase', 'password'])
      expect(press.end({ code: 0, stderr: '' }), why).toBeNull()
      // A tab opened there asks too.
      b.asking(T)
      expect(await b.lease(T, [9, 5]), why).toHaveProperty('userOnly', true)
      // Past the window, with that passphrase held for the run: an automatic ssh keeps an askpass, but no password can be answered.
      clock += ASKING_WINDOW_MS + 1
      const auto = await b.lease(T, [9, 5]) as SignInLease
      expect(auto, why).toMatchObject({ userOnly: true, noPassword: true })
      expect(auto.end(denied), why).toBe(ASKPASS_TEXT.notSent(why))
      expect(asked, why).toEqual(['passphrase', 'password'])
    }
  })
})

// 2.1.3-beta.30 (plan step L2, fix round 1): probe P2 is the
// Windows ssh client's limit and no other's. Until this round the rule was
// applied on every system, which L2.2 made reachable on macOS and Linux: an
// app under a folder with a letter outside ASCII in its name was refused
// password and passphrase sign-in, with a reason that blamed Windows. The
// lease that carries the path to ssh there is askpass-socket-folder.test.ts's
// (its fake server runs on every host).
describe('an askpass program in a folder whose name has a letter outside ASCII: the Windows ssh client\'s limit alone', () => {
  const OUTSIDE = String.fromCodePoint(0xfc)
  const UNIX_PROGRAM = `/opt/J${OUTSIDE}rgen's apps/AI Code Conductor/resources/helper/aicc-helper`
  const WIN_PROGRAM = `C:\\Users\\J${OUTSIDE}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`

  it('on macOS and Linux the program goes to ssh as it is: no refusal, no short-name lookup, and the next reason is the ssh version\'s', async () => {
    for (const platform of ['darwin', 'linux'] as const) {
      const looked: string[] = []
      const { b } = broker({ platform, program: () => UNIX_PROGRAM, shortPath: async (f) => { looked.push(f); return null } })
      expect(b.problem(), platform).toBeNull()
      expect(b.problem(T), platform).toBeNull()
      await b.warm()
      expect(looked, platform).toEqual([])
      expect(b.problem(), platform).toBeNull()
      // 2.1.3-beta.39 (lane LEG39, PR 5): there an ssh older than 8.4 runs the askpass by the older rule (below), so it is no problem.
      b.noteVersion([8, 1])
      expect(b.problem(), platform).toBeNull()
      expect(b.sshTooOld(), platform).toBe(false)
      // The words that blame Windows are never the reason there. (Its lease is the older-rule tests' below: this host's own endpoint kind.)
      expect(b.problem(T), platform).toBeNull()
    }
  })

  it('on Windows the same kind of path is looked up first, and refused only if that gave none (the default follows the system)', async () => {
    const looked: string[] = []
    const { b } = broker({ platform: 'win32', program: () => WIN_PROGRAM, shortPath: async (f) => { looked.push(f); return 'C:\\Users\\JRGEN~1\\x\\AICC-H~1.EXE' } })
    // While the lookup runs nothing is said (a tab that starts then goes through the helper); its lease waits for it.
    expect(b.problem()).toBeNull()
    await b.warm()
    expect(looked).toEqual([WIN_PROGRAM])
    expect(b.problem()).toBeNull()
    const none = broker({ platform: 'win32', program: () => WIN_PROGRAM, shortPath: async () => null })
    await none.b.warm()
    expect(none.b.problem()).toBe(ASKPASS_TEXT.nonAscii)
  })

  it('needsAsciiProgram overrides the system: off on Windows asks for nothing, on on macOS looks the name up', async () => {
    const lookedOff: string[] = []
    const off = broker({ platform: 'win32', program: () => WIN_PROGRAM, needsAsciiProgram: false, shortPath: async (f) => { lookedOff.push(f); return null } })
    expect(off.b.problem()).toBeNull()
    await off.b.warm()
    expect(lookedOff).toEqual([])
    const lookedOn: string[] = []
    const on = broker({ platform: 'darwin', program: () => UNIX_PROGRAM, needsAsciiProgram: true, shortPath: async (f) => { lookedOn.push(f); return null } })
    expect(on.b.problem()).toBeNull()
    await on.b.warm()
    expect(lookedOn).toEqual([UNIX_PROGRAM])
    expect(on.b.problem()).toBe(ASKPASS_TEXT.nonAscii)
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 5). An ssh older than 8.4 ignores SSH_ASKPASS_REQUIRE; it runs its askpass program when no terminal is
// attached to it and DISPLAY is set (probe, scripts/ci/askpass-older-ssh-probe.sh on OpenSSH 8.2: cases A to E). So its lease adds
// DISPLAY, and says it needs no terminal (the app then starts that ssh with Node's detached: true, which gives it a session of its own).
// Windows keeps the ssh's version as the app's problem: a Windows ssh older than 8.4 was not probed (askpass.ts header), and its tab says Update ssh.
describe('an ssh older than 8.4: the older askpass rule (macOS and Linux)', () => {
  const OLD: [number, number] = [8, 2]

  it('its lease adds DISPLAY and says it needs no terminal; the variables are the same as a newer ssh\'s', async () => {
    // The rule is switched on here (olderRule), whatever host runs this, with that host's own endpoint kind for the lease.
    const { b } = broker({ olderRule: true })
    const l = await leaseOf(b, T, OLD)
    expect(l.env).toMatchObject({ SSH_ASKPASS: PROGRAM, SSH_ASKPASS_REQUIRE: 'force', DISPLAY: ASKPASS_DISPLAY })
    expect(l.env[ASKPASS_ENDPOINT_ENV]).toBeTruthy()
    expect(l.env[ASKPASS_TOKEN_ENV]).toMatch(/^[0-9a-f]{64}$/)
    expect(l.noTerminal).toBe(true)
    expect(ASKPASS_DISPLAY).toMatch(/^[a-z-]+:0$/)
  })

  it('8.4 and newer, and a version not read: no DISPLAY, no noTerminal (SSH_ASKPASS_REQUIRE does it there)', async () => {
    for (const version of [[8, 4], [9, 5], null] as Array<[number, number] | null>) {
      const l = await leaseOf(broker({ olderRule: true }).b, T, version)
      expect(l.env, String(version)).not.toHaveProperty('DISPLAY')
      expect(l.noTerminal, String(version)).toBeUndefined()
    }
  })

  it('the answer is the same: the password at ssh\'s own prompt, once; nothing secret goes in the lease', async () => {
    const { b } = broker({ olderRule: true })
    const l = await leaseOf(b, T, OLD)
    expect(JSON.stringify({ ...l, end: undefined })).not.toContain(SECRET)
    expect(await ask(b, l, PROMPT)).toBe(released(SECRET))
    expect(await ask(b, l, PROMPT)).toBe('no\n')
  })

  it('a key-only machine (no saved password, the user at it) gets the same: its passphrase prompt is answered by the older rule too', async () => {
    const { b } = broker({ olderRule: true, ask: async () => ({ answer: 'a phrase', keep: false }) }, { none: true })
    b.retry(T)
    const l = await leaseOf(b, T, OLD)
    expect(l.env.DISPLAY).toBe(ASKPASS_DISPLAY)
    expect(l.noTerminal).toBe(true)
  })

  it('where the rule is not used (Windows: olderRule off, not probed there) the ssh\'s version is the app\'s problem, said as the ssh\'s; with it on, it is none', async () => {
    const off = broker({ platform: 'win32', olderRule: false })
    off.b.noteVersion(OLD)
    expect(off.b.problem()).toBe(ASKPASS_TEXT.oldSsh(OLD))
    expect(off.b.sshTooOld()).toBe(true)
    expect(await off.b.lease(T, OLD)).toEqual(keyOnly(ASKPASS_TEXT.oldSsh(OLD)))
    const on = broker({ platform: 'win32', olderRule: true })
    on.b.noteVersion(OLD)
    expect(on.b.problem()).toBeNull()
    expect(on.b.sshTooOld()).toBe(false)
    // Not told what the ssh's version is: no problem, as before.
    expect(broker({ olderRule: false }).b.sshTooOld()).toBe(false)
    // The program's own problems come first, and none of them is the ssh's.
    const gone = broker({ olderRule: false, exists: () => false })
    gone.b.noteVersion(OLD)
    expect(gone.b.problem()).toBe(ASKPASS_TEXT.noProgram)
    expect(gone.b.sshTooOld()).toBe(false)
  })

  it('the rule follows the system by default: on off Windows, off on Windows', async () => {
    const win = broker({ platform: 'win32' })
    win.b.noteVersion(OLD)
    expect(win.b.sshTooOld()).toBe(true)
    // The runner asks it, so it keeps an old ssh's version only where that is no problem (ssh-exec.ts keptSshVersion).
    expect(win.b.olderRule()).toBe(false)
    for (const platform of ['linux', 'darwin'] as const) {
      const other = broker({ platform })
      other.b.noteVersion(OLD)
      expect(other.b.sshTooOld(), platform).toBe(false)
      expect(other.b.olderRule(), platform).toBe(true)
    }
    expect(broker({ platform: 'win32', olderRule: true }).b.olderRule()).toBe(true)
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 5): the Windows ssh client cannot start a program from a folder whose name has a letter outside ASCII
// (probe P2); with no short name for it, an owner-only copy of the program in a folder of plain ASCII is what ssh is given
// (askpass-copy.ts), checked against its SHA-256 before each use. The copy is asked for only where the rule applies
// (needsAsciiProgram) and the short name was none, so a Windows app in a plain folder, or one the short name takes, never makes one.
describe('an askpass program in a folder whose name has a letter outside ASCII, with no short name: an owner-only copy', () => {
  const NON_ASCII = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
  const COPY = 'C:\\ProgramData\\aicc-askpass-0123456789ab\\aicc-helper-aaaaaaaaaaaa.exe'
  const copyOf = (check: () => Promise<boolean> = async () => true) => ({ path: COPY, check })
  const base = { program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null }

  it('is what ssh is given when the short name is none: no problem once looked up, and SSH_ASKPASS is the copy, never the program\'s own path', async () => {
    const asked: string[] = []
    const { b } = broker({ ...base, copyProgram: async (p) => { asked.push(p); return copyOf() } })
    // None while it is looked for (below: a tab that starts then goes through the helper), and none once it is there.
    expect(b.problem()).toBeNull()
    await b.warm()
    expect(b.problem()).toBeNull()
    expect(b.sshTooOld()).toBe(false)
    expect(asked).toEqual([NON_ASCII])
    const l = await leaseOf(b)
    expect(l.env.SSH_ASKPASS).toBe(COPY)
    expect(Object.values(l.env)).not.toContain(NON_ASCII)
    // The copy is asked for once per program.
    await leaseOf(b)
    expect(asked).toHaveLength(1)
  })

  it('is not asked for where the short name is found, where the program is plain ASCII, or off the Windows rule', async () => {
    const asked: string[] = []
    const copyProgram = async (p: string) => { asked.push(p); return copyOf() }
    const short = broker({ ...base, shortPath: async () => 'C:\\Users\\JRGEN~1\\x\\AICC-H~1.EXE', copyProgram, exists: () => true })
    await short.b.warm()
    expect(short.b.problem()).toBeNull()
    const plain = broker({ program: () => PROGRAM, needsAsciiProgram: true, copyProgram })
    await plain.b.warm()
    expect(plain.b.problem()).toBeNull()
    const off = broker({ program: () => NON_ASCII, needsAsciiProgram: false, copyProgram })
    await off.b.warm()
    expect(off.b.problem()).toBeNull()
    expect(asked).toEqual([])
  })

  it('none when it cannot be made (no copy, or one that throws): the folder\'s name is the problem, as before', async () => {
    for (const copyProgram of [async () => null, async () => { throw new Error('the copy broke') }]) {
      const { b } = broker({ ...base, copyProgram })
      await b.warm()
      expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
      expect(await b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.nonAscii))
    }
  })

  it('is checked before each lease: one that no longer matches is not run, and ssh gets key sign-in with its note (never an endpoint for it)', async () => {
    let ok = true
    let checks = 0
    const { b } = broker({ ...base, copyProgram: async () => copyOf(async () => { checks++; return ok }) })
    await b.warm()
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
    expect(checks).toBe(1)
    ok = false
    expect(await b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.copyChanged))
    expect(checks).toBe(2)
    ok = true
    const again = await b.lease(T, [9, 5])
    expect(again).toHaveProperty('env')
    expect(checks).toBe(3)
  })

  it('a copy that throws at its check is not run either', async () => {
    const { b } = broker({ ...base, copyProgram: async () => copyOf(async () => { throw new Error('read failed') }) })
    await b.warm()
    expect(await b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.copyChanged))
  })

  it('a short name is not checked: it is the program itself, the installer\'s own file', async () => {
    const copyProgram = async () => copyOf(async () => { throw new Error('never asked') })
    const { b } = broker({ ...base, shortPath: async () => 'C:\\Users\\JRGEN~1\\x\\AICC-H~1.EXE', copyProgram, exists: () => true })
    await b.warm()
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 5, fix round): the lookup of the program's short name and owner-only copy takes seconds (cmd.exe, a read
// of the program's SHA-256, the owner-only rule's PowerShell, the copy). A tab that starts while it runs is not "No password sign-in":
// that is only what is said once the lookup ended with none, and a lease waits for it and judges again.
describe('an askpass program whose lookup is still running', () => {
  const NON_ASCII = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
  const COPY = 'C:\\ProgramData\\aicc-askpass-0123456789ab\\aicc-helper-aaaaaaaaaaaa.exe'
  const copyOf = () => ({ path: COPY, check: async () => true })
  type Copy = ReturnType<typeof copyOf> | null
  /** A copy the test ends by hand (finish), and the moment it was asked for (begun). */
  function slowCopy() {
    let finish: (c: Copy) => void = () => {}
    let started: () => void = () => {}
    const begun = new Promise<void>((resolve) => { started = resolve })
    const copyProgram = () => { started(); return new Promise<Copy>((resolve) => { finish = resolve }) }
    return { copyProgram, finish: (c: Copy) => finish(c), begun }
  }
  const base = { program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null }

  it('reports no problem while it runs, and the folder\'s name only once it ended with none', async () => {
    const slow = slowCopy()
    const { b } = broker({ ...base, copyProgram: slow.copyProgram })
    expect(b.problem()).toBeNull()
    expect(b.problem(T)).toBeNull()
    expect(b.sshTooOld()).toBe(false)
    await slow.begun
    expect(b.problem()).toBeNull()
    slow.finish(null)
    await b.warm()
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
  })

  it('and none once it ended with a copy: the lease that started in the window is the one that gets it', async () => {
    const slow = slowCopy()
    const { b } = broker({ ...base, copyProgram: slow.copyProgram })
    expect(b.problem()).toBeNull()
    await slow.begun
    const waiting = b.lease(T, [9, 5])
    slow.finish(copyOf())
    const l = await waiting
    expect(l).toHaveProperty('env')
    expect((l as SignInLease).env.SSH_ASKPASS).toBe(COPY)
    expect(b.problem()).toBeNull()
  })

  it('a lease that is the first thing to ask starts the lookup itself and waits for it (no ask before the start-up\'s warm)', async () => {
    const asked: string[] = []
    const { b } = broker({ ...base, copyProgram: async (p) => { asked.push(p); return copyOf() } })
    const l = await b.lease(T, [9, 5])
    expect(l).toHaveProperty('env')
    expect((l as SignInLease).env.SSH_ASKPASS).toBe(COPY)
    expect(asked).toEqual([NON_ASCII])
  })

  it('a lookup that ends with none ends a lease in key sign-in with its note, as before', async () => {
    const slow = slowCopy()
    const { b } = broker({ ...base, copyProgram: slow.copyProgram })
    expect(b.problem()).toBeNull()
    await slow.begun
    const waiting = b.lease(T, [9, 5])
    slow.finish(null)
    expect(await waiting).toEqual(keyOnly(ASKPASS_TEXT.nonAscii))
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5, round 2): an ssh already known to be too old is the app's problem whether or not the program's lookup runs; the lookup
  // only holds back the folder's name, which is not known yet.
  it('an ssh already known to be too old is said while the lookup runs, and still once it ended with a copy', async () => {
    const slow = slowCopy()
    const { b } = broker({ ...base, platform: 'win32', olderRule: false, copyProgram: slow.copyProgram })
    b.noteVersion([8, 1])
    expect(b.problem()).toBe(ASKPASS_TEXT.oldSsh([8, 1]))
    await slow.begun
    expect(b.problem()).toBe(ASKPASS_TEXT.oldSsh([8, 1]))
    expect(b.sshTooOld()).toBe(true)
    slow.finish(copyOf())
    await b.warm()
    expect(b.problem()).toBe(ASKPASS_TEXT.oldSsh([8, 1]))
    expect(b.sshTooOld()).toBe(true)
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 5, fix round): a copy that failed (a slow PowerShell, a busy file) is not final for the run. It is tried
// again at the next ask once ASKPASS_COPY_RETRY_MS has passed, or at once at the user's press (Check or Add: retry), one at a time.
describe('an owner-only copy that failed once', () => {
  const NON_ASCII = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
  const COPY = 'C:\\ProgramData\\aicc-askpass-0123456789ab\\aicc-helper-aaaaaaaaaaaa.exe'
  const copyOf = () => ({ path: COPY, check: async () => true })

  it('is tried again at the next ask once the wait has passed, and the tab that asks then gets it; before that the folder\'s name is the problem', async () => {
    let now = 1_000_000
    let calls = 0
    const { b } = broker({ program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null, now: () => now, copyProgram: async () => (++calls === 1 ? null : copyOf()) })
    await b.warm()
    expect(calls).toBe(1)
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    now += ASKPASS_COPY_RETRY_MS - 1
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    expect(calls).toBe(1)
    now += 1
    // The ask that finds its time come starts it, once however many ask while it runs; none is reported while it runs.
    expect(b.problem()).toBeNull()
    expect(b.problem(T)).toBeNull()
    await b.warm()
    expect(calls).toBe(2)
    expect(b.problem()).toBeNull()
    expect((await leaseOf(b)).env.SSH_ASKPASS).toBe(COPY)
    expect(calls).toBe(2)
  })

  it('is tried again at once at a press of Check or Add (retry), and a lease is one more ask', async () => {
    const now = 1_000_000
    let calls = 0
    const { b } = broker({ program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null, now: () => now, copyProgram: async () => (++calls === 1 ? null : copyOf()) })
    await b.warm()
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    expect(await b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.nonAscii))
    expect(calls).toBe(1)
    b.retry(T)
    expect((await leaseOf(b)).env.SSH_ASKPASS).toBe(COPY)
    expect(calls).toBe(2)
  })

  it('that fails again waits again, a full wait from that try', async () => {
    let now = 1_000_000
    let calls = 0
    const { b } = broker({ program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null, now: () => now, copyProgram: async () => { calls++; return null } })
    await b.warm()
    now += ASKPASS_COPY_RETRY_MS
    expect(b.problem()).toBeNull()
    await b.warm()
    expect(calls).toBe(2)
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    now += ASKPASS_COPY_RETRY_MS - 1
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    expect(calls).toBe(2)
  })

  it('a short name found is final, and so is a run with nothing to make a copy with', async () => {
    let now = 1_000_000
    const asked: string[] = []
    const short = broker({ program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => 'C:\\Users\\JRGEN~1\\x\\AICC-H~1.EXE', now: () => now, copyProgram: async (p) => { asked.push(p); return null } })
    await short.b.warm()
    now += ASKPASS_COPY_RETRY_MS * 10
    expect(short.b.problem()).toBeNull()
    const bare = broker({ program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null, now: () => now })
    await bare.b.warm()
    now += ASKPASS_COPY_RETRY_MS * 10
    expect(bare.b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    expect(asked).toEqual([])
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5, round 2): the timed retry belongs to the tab's own ask (problem), which is where a password tab is judged. A lease
  // waits for a lookup that runs, and starts one only where none has run for the program or a press brought the retry forward, so an ssh to a
  // machine that keeps no password never waits for the copy of a program it will not use.
  it('a lease to a machine that keeps no password does not try the copy again once the wait has passed; the tab\'s own ask does', async () => {
    let now = 1_000_000
    let calls = 0
    const { b } = broker({ program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null, now: () => now, copyProgram: async () => (++calls === 1 ? null : copyOf()) }, { none: true })
    await b.warm()
    expect(calls).toBe(1)
    now += ASKPASS_COPY_RETRY_MS * 3
    expect(await b.lease(T, [9, 5])).toEqual({ keyOnly: ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.nonAscii) })
    expect(await b.lease(T, [9, 5])).toEqual({ keyOnly: ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.nonAscii) })
    expect(calls).toBe(1)
    // The tab's ask finds its time come and starts the retry, once; the lease that follows waits for it and gets the copy.
    expect(b.problem()).toBeNull()
    const l = await b.lease(T, [9, 5])
    expect(calls).toBe(2)
    expect(l).toBeNull()
    expect(b.problem()).toBeNull()
  })

  it('a lease whose credential read ends after the wait is not handed out with no program: key sign-in with its note, and no retry starts under it', async () => {
    let now = 1_000_000
    let calls = 0
    const { b } = broker({
      program: () => NON_ASCII, needsAsciiProgram: true, shortPath: async () => null, now: () => now,
      // The read of the saved password is where the time passes; a retry that began now would never end.
      password: () => { now += ASKPASS_COPY_RETRY_MS; return { password: SECRET } },
      copyProgram: async () => { calls++; return calls === 1 ? null : new Promise<null>(() => {}) },
    })
    await b.warm()
    expect(calls).toBe(1)
    expect(await b.lease(T, [9, 5])).toEqual(keyOnly(ASKPASS_TEXT.nonAscii))
    expect(calls).toBe(1)
  })

  it('a program that is no longer the one that was looked up at the last step of a lease is not handed out: key sign-in with its note', async () => {
    let program = NON_ASCII
    const OTHER = NON_ASCII.replace('rgen', 'rgen2')
    const { b } = broker({
      program: () => program, needsAsciiProgram: true, shortPath: async () => null, copyProgram: async () => copyOf(),
      // The jump check is where the program changes under the lease (the app's folder moved while ssh's configuration was read).
      jump: async () => { program = OTHER; return false },
    })
    const l = await b.lease(T, [9, 5])
    expect(l).toEqual(keyOnly(ASKPASS_TEXT.nonAscii))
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
    expect(await b.lease(T, [9, 5])).toEqual(HELD_BACK)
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
    expect(await b.lease(T, [9, 5])).toEqual(HELD_BACK)
    b.retry(T)
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
  })

  // Its first dispatch: the machine
  // refused the saved password at the user's Check, and the next automatic
  // ssh, still within the asking window that Check opened, got an askpass
  // and a dialog for a password instead of the key argv.
  it('is held back within the asking window the user\'s press opened and past it, whatever else is held, and on a tab opened there: key sign-in as before, nothing asked, until the next press', async () => {
    let clock = 1_000_000
    const { b } = broker({ now: () => clock, ask: async () => ({ answer: 'a kept passphrase', keep: true }) })
    // A key passphrase the user kept for the run, on another machine.
    const OTHER: SshTarget = { ...T, host: 'pi.lan' }
    b.retry(OTHER)
    const other = await leaseOf(b, OTHER)
    expect(await ask(b, other, "Enter passphrase for key 'id_ed25519': ")).toBe(released('a kept passphrase'))
    other.end({ code: 0, stderr: '' })
    // The user's Check: the saved password goes once, and the machine refuses it.
    b.retry(T)
    const pressed = await leaseOf(b)
    expect(await ask(b, pressed, PROMPT)).toBe(released(SECRET))
    expect(pressed.end(denied)).toBe(ASKPASS_TEXT.passwordRefused)
    // Within the window that Check opened: key sign-in as before.
    expect(await b.lease(T, [9, 5])).toEqual(HELD_BACK)
    // Past it, with that passphrase kept for the run: the same.
    clock += ASKING_WINDOW_MS + 1
    expect(await b.lease(T, [9, 5])).toEqual(HELD_BACK)
    // A tab the user opens there: the same.
    b.asking(T)
    expect(await b.lease(T, [9, 5])).toEqual(HELD_BACK)
    // The next press tries the saved password again.
    b.retry(T)
    const again = await leaseOf(b)
    expect(await ask(b, again, PROMPT)).toBe(released(SECRET))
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

// Protocol section 3 releases nothing for
// a machine reached through a jump host; the same `ssh -G` reads it.
describe('a machine its ssh configuration reaches through a jump host', () => {
  it('ssh -G\'s text: a proxyjump or proxycommand line whose value is not none, and nothing else', () => {
    expect(readSshJump('user dev\nhostname rocky.lan\nproxyjump j@jump.lan:2200\n')).toBe(true)
    expect(readSshJump('hostname rocky.lan\r\nproxycommand nc %h %p\r\n')).toBe(true)
    for (const t of ['hostname rocky.lan\nproxyusefdpass no\n', 'proxyjump none\nproxycommand none\n', 'proxycommand NONE\n', '', '# proxyjump x\n', 'xproxyjump j\n']) expect(readSshJump(t), JSON.stringify(t)).toBe(false)
  })

  it('gets no askpass: key sign-in as before, with why as its note; one whose configuration was not read likewise', async () => {
    for (const [jump, note] of [[async () => true, ASKPASS_TEXT.viaJump], [async () => null, ASKPASS_TEXT.configUnread], [async () => { throw new Error('gone') }, ASKPASS_TEXT.configUnread]] as Array<[() => Promise<boolean | null>, string]>) {
      const { b } = broker({ jump })
      expect(await b.lease(T, [9, 5])).toEqual({ keyOnly: note })
      // Nor for what the user types, while they are at it.
      const user = broker({ jump, ask: async () => ({ answer: 'x', keep: true }) }, { none: true })
      user.b.retry(T)
      expect(await user.b.lease(T, [9, 5])).toEqual({ keyOnly: note })
    }
    const asked: SshTarget[] = []
    const { b } = broker({ jump: async (t) => { asked.push(t); return false } })
    const l = await leaseOf(b)
    expect(await ask(b, l, PROMPT)).toBe(released(SECRET))
    expect(asked).toEqual([T])
  })

  it('is not read for an ssh that would get no askpass anyway (a key config, the user not there)', async () => {
    const jump = vi.fn(async () => false)
    const { b } = broker({ jump }, { none: true })
    expect(await b.lease(T, [9, 5])).toBeNull()
    expect(jump).not.toHaveBeenCalled()
  })

  it('sshConfigReader: one ssh -G per target gives both its names and its jump, kept for the run; one that failed is read again', async () => {
    const calls: Array<{ file: string; args: readonly string[] }> = []
    let out: { err: Error | null; stdout: string } = { err: new Error('exit 255'), stdout: '' }
    const r = sshConfigReader((file, args, _o, cb) => { calls.push({ file, args }); setImmediate(() => cb(out.err, out.stdout)) }, () => 'C:\\ssh.exe', () => ({ PATH: 'x' }))
    expect(await r.jump(T)).toBeNull()
    expect(await r.names(T)).toEqual([])
    expect(calls).toHaveLength(2)
    out = { err: null, stdout: 'hostname 10.0.0.5\nproxyjump j@jump.lan\n' }
    const [jump, names] = await Promise.all([r.jump(T), r.names(T)])
    expect(jump).toBe(true)
    expect(names).toEqual(['10.0.0.5'])
    expect(calls).toHaveLength(3)
    expect(calls[2]).toEqual({ file: 'C:\\ssh.exe', args: ['-G', '-p', '2222', '-l', 'dev', '--', 'rocky.lan'] })
    out = { err: null, stdout: 'hostname elsewhere\n' }
    expect(await r.jump(T)).toBe(true)
    expect(calls).toHaveLength(3)
    // Another target is its own reading.
    expect(await r.jump({ ...T, port: 22 })).toBe(false)
    expect(calls).toHaveLength(4)
  })
})
