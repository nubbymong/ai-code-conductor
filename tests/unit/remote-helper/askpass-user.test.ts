// What the user types for the session helper's ssh (2.1.3-beta.26):
// a key's passphrase, and a password for a machine none
// of whose configs keeps one, asked in a dialog only for an ssh started while
// the user is at that machine (Add, Check, a tab they opened), shared by ssh
// asking the same at once, held for the run only when they tick Keep, and
// dropped once refused; an automatic step asks nothing and says sign-in is
// needed. Also (MINOR 3) the askpass program in a folder whose name has a
// letter outside ASCII, given by its short (8.3) name; the dialogs' main side
// (sign-in-dialog.ts); and the exec timer that waits while the user types.
//
// PURE: no ssh runs; the askpass server's socket is real where a test says so.
import { describe, it, expect, afterEach, vi } from 'vitest'
import * as net from 'net'
import {
  ASKING_WINDOW_MS, ASKPASS_ENDPOINT_ENV, ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, passphrasePromptFile, permissionDeniedMethods, windowsShortPath,
  type AskpassDeps, type SavedPassword, type SignInLease,
} from '../../../src/main/remote-helper/askpass'
import { SignInDialogs } from '../../../src/main/remote-helper/sign-in-dialog'
import { execArgv, runScript, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { REMOTE_SIGN_IN_WAIT_MS, remoteSignInText, signInAnswerProblem, type RemoteSignInQuestion, type RemoteSignInReply } from '../../../src/shared/remote-sign-in'
import { FakeChild, FakeSsh } from './fake-ssh'
import type { ChildProcess } from 'child_process'

const T: SshTarget = { host: 'rocky.lan', port: 2222, user: 'dev' }
const PROGRAM = process.platform === 'win32' ? 'C:\\aicc\\resources\\helper\\aicc-helper.exe' : '/opt/aicc/resources/helper/aicc-helper'
const KEY_FILE = 'C:\\Users\\dev/.ssh/id_ed25519'
const PASSPHRASE_PROMPT = `Enter passphrase for key '${KEY_FILE}': `
const PROMPT = "dev@rocky.lan's password: "
const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
const ok = (s: string) => `ok ${hex(s)}\n`
const denied = { code: 255, stderr: 'dev@rocky.lan: Permission denied (publickey,password).' }

const brokers: AskpassBroker[] = []
afterEach(async () => { for (const b of brokers.splice(0)) await b.close(); vi.useRealTimers() })

/** A broker for a key config (no saved password), whose dialog answers `reply`. */
function broker(reply: (q: RemoteSignInQuestion) => RemoteSignInReply | null | Promise<RemoteSignInReply | null> = () => ({ answer: 'the passphrase', keep: false }), over: Partial<AskpassDeps> = {}, saved: SavedPassword = { none: true }) {
  const asked: RemoteSignInQuestion[] = []
  let clock = 1_000_000
  const b = new AskpassBroker({
    platform: process.platform,
    program: () => PROGRAM,
    exists: () => true,
    password: () => saved,
    log: () => {},
    ask: async (q) => { asked.push(q); return reply(q) },
    now: () => clock,
    ...over,
  })
  brokers.push(b)
  return { b, asked, later: (ms: number) => { clock += ms } }
}
async function leaseOf(b: AskpassBroker, o: { firstConnection?: boolean; ownPassword?: boolean } = {}): Promise<SignInLease> {
  const l = await b.lease(T, [9, 5], o)
  if (l === null || 'keyOnly' in l) throw new Error(`no lease: ${JSON.stringify(l)}`)
  return l
}
const ask = (b: AskpassBroker, l: SignInLease, prompt: string) => b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(prompt)}`)

describe('ssh\'s own passphrase prompt', () => {
  it('is Enter passphrase for key \'<file>\': with one trailing space or none, and nothing else', () => {
    expect(passphrasePromptFile(PASSPHRASE_PROMPT)).toBe(KEY_FILE)
    expect(passphrasePromptFile("Enter passphrase for key '/home/dev/.ssh/id_rsa':")).toBe('/home/dev/.ssh/id_rsa')
    for (const p of [PROMPT, "Enter passphrase for key '': ", "Enter passphrase for key 'a': x", 'Enter passphrase: ', "Enter passphrase for key 'a\nb': ", 'Verification code: ']) expect(passphrasePromptFile(p), p).toBeNull()
  })
})

describe('a key config\'s ssh, and what the user types', () => {
  it('nothing of the user\'s: key sign-in exactly as before, no askpass', async () => {
    const { b } = broker()
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  it('pressing Check (retry) or opening a tab (asking) lets its ssh ask: a passphrase is asked once, in the user\'s words, and goes to that ssh', async () => {
    for (const open of [(b: AskpassBroker) => b.retry(T), (b: AskpassBroker) => b.asking(T)]) {
      const { b, asked } = broker()
      open(b)
      const l = await leaseOf(b)
      expect(l.env.SSH_ASKPASS).toBe(PROGRAM)
      expect(l.env[ASKPASS_ENDPOINT_ENV]).toBeTruthy()
      expect(l).not.toHaveProperty('acceptNew')
      expect(await ask(b, l, PASSPHRASE_PROMPT)).toBe(ok('the passphrase'))
      expect(asked).toEqual([{ kind: 'passphrase', machine: 'dev@rocky.lan:2222', subject: KEY_FILE, firstConnection: false }])
      // The same key's passphrase again in that ssh: not sent twice.
      expect(await ask(b, l, PASSPHRASE_PROMPT)).toBe('no\n')
      expect(asked).toHaveLength(1)
      expect(l.end({ code: 0, stderr: '' })).toBeNull()
    }
  })

  it('a dialog that never answers: the askpass is told no once its wait is over', async () => {
    const { b } = broker(() => new Promise<RemoteSignInReply>(() => {}))
    b.retry(T)
    const l = await leaseOf(b)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const reply = ask(b, l, PASSPHRASE_PROMPT)
    await vi.advanceTimersByTimeAsync(REMOTE_SIGN_IN_WAIT_MS + 5_001)
    expect(await reply).toBe('no\n')
    expect(l.waiting?.()).toBe(false)
    expect(l.end(denied)).toBe(ASKPASS_TEXT.cancelled)
  })

  it('the asking lasts ASKING_WINDOW_MS: an ssh started after it asks nothing', async () => {
    const { b, later } = broker()
    b.asking(T)
    later(ASKING_WINDOW_MS - 1)
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
    later(2)
    expect(await b.lease(T, [9, 5])).toBeNull()
    // Another machine's asking is not this one's.
    b.asking({ ...T, port: 22 })
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  it('a password for a machine none of whose configs keeps one is asked, once per ssh', async () => {
    const { b, asked } = broker(() => ({ answer: 'typed', keep: false }))
    b.retry(T)
    const l = await leaseOf(b)
    expect(await ask(b, l, PROMPT)).toBe(ok('typed'))
    expect(asked).toEqual([{ kind: 'password', machine: 'dev@rocky.lan:2222', subject: 'dev@rocky.lan', firstConnection: false }])
    expect(await ask(b, l, PROMPT)).toBe('no\n')
    // Another user's prompt is never asked.
    const other = await leaseOf(b)
    expect(await ask(b, other, "root@rocky.lan's password: ")).toBe('no\n')
    expect(asked).toHaveLength(1)
  })

  it('Keep holds the answer for the run: a later automatic ssh uses it with no dialog, and one the machine refuses is dropped at once', async () => {
    const { b, asked, later } = broker(() => ({ answer: 'kept passphrase', keep: true }))
    b.retry(T)
    const first = await leaseOf(b)
    expect(await ask(b, first, PASSPHRASE_PROMPT)).toBe(ok('kept passphrase'))
    first.end({ code: 0, stderr: '' })
    later(ASKING_WINDOW_MS + 1)
    const auto = await leaseOf(b)
    expect(await ask(b, auto, PASSPHRASE_PROMPT)).toBe(ok('kept passphrase'))
    expect(asked).toHaveLength(1)
    expect(auto.end(denied)).toBe(ASKPASS_TEXT.passphraseRefused)
    // Dropped: the next automatic ssh signs in by key as before.
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  it('without Keep nothing is held past what the user started: a later automatic ssh signs in by key as before', async () => {
    const { b, later } = broker(() => ({ answer: 'once', keep: false }))
    b.retry(T)
    const l = await leaseOf(b)
    expect(await ask(b, l, PASSPHRASE_PROMPT)).toBe(ok('once'))
    l.end({ code: 0, stderr: '' })
    later(ASKING_WINDOW_MS + 1)
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  // One press runs several ssh one after
  // another (an Add's probe, install, commit, version and self-test; a
  // Check's; a tab's accounts, files, hold and bridge), each asking anew.
  it('without Keep, the answer serves the next ssh of what the user started on that machine, with no dialog, until its window is over; not another machine\'s', async () => {
    const { b, asked, later } = broker(() => ({ answer: 'for this press', keep: false }))
    b.retry(T)
    const first = await leaseOf(b)
    expect(await ask(b, first, PASSPHRASE_PROMPT)).toBe(ok('for this press'))
    first.end({ code: 0, stderr: '' })
    later(ASKING_WINDOW_MS - 10)
    for (let i = 0; i < 4; i++) {
      const next = await leaseOf(b)
      expect(await ask(b, next, PASSPHRASE_PROMPT)).toBe(ok('for this press'))
      next.end({ code: 0, stderr: '' })
    }
    expect(asked).toHaveLength(1)
    // Another machine the user is at too: the same key file is asked for there, as its own.
    const OTHER: SshTarget = { ...T, host: 'pi.lan' }
    b.asking(OTHER)
    const other = await b.lease(OTHER, [9, 5]) as SignInLease
    expect(await ask(b, other, PASSPHRASE_PROMPT)).toBe(ok('for this press'))
    expect(asked).toHaveLength(2)
    other.end({ code: 0, stderr: '' })
    // Its window over: nothing of it is held; a new press asks again.
    later(11)
    expect(await b.lease(T, [9, 5])).toBeNull()
    b.retry(T)
    const again = await leaseOf(b)
    expect(await ask(b, again, PASSPHRASE_PROMPT)).toBe(ok('for this press'))
    expect(asked).toHaveLength(3)
  })

  it('a typed password is held for what the user started on that machine the same way, once per ssh', async () => {
    const { b, asked } = broker(() => ({ answer: 'typed', keep: false }))
    b.retry(T)
    for (let i = 0; i < 3; i++) {
      const l = await leaseOf(b)
      expect(await ask(b, l, PROMPT)).toBe(ok('typed'))
      // Still once per ssh.
      expect(await ask(b, l, PROMPT)).toBe('no\n')
      l.end({ code: 0, stderr: '' })
    }
    expect(asked).toHaveLength(1)
    // 2.1.3-beta.32 (plan D41): Connect reads what was typed, for that machine only.
    expect(b.typed(T)).toBe('typed')
    expect(b.typed({ ...T, port: T.port + 1 })).toBeNull()
  })

  it('an answer held for what the user started that the machine refuses is dropped at once: its next ssh asks again', async () => {
    const answers = ['wrong', 'right']
    const { b, asked } = broker(() => ({ answer: answers.shift() as string, keep: false }))
    b.retry(T)
    const one = await leaseOf(b)
    expect(await ask(b, one, PASSPHRASE_PROMPT)).toBe(ok('wrong'))
    expect(one.end(denied)).toBe(ASKPASS_TEXT.passphraseRefused)
    const two = await leaseOf(b)
    expect(await ask(b, two, PASSPHRASE_PROMPT)).toBe(ok('right'))
    expect(asked).toHaveLength(2)
    two.end({ code: 0, stderr: '' })
    // A typed password likewise.
    const typed = broker(() => ({ answer: 'bad', keep: false }))
    typed.b.retry(T)
    const t1 = await leaseOf(typed.b)
    expect(await ask(typed.b, t1, PROMPT)).toBe(ok('bad'))
    expect(t1.end(denied)).toBe(ASKPASS_TEXT.typedRefused)
    // 2.1.3-beta.32 (plan D41): a password the machine refused is not one Connect keeps.
    expect(typed.b.typed(T)).toBeNull()
    const t2 = await leaseOf(typed.b)
    expect(await ask(typed.b, t2, PROMPT)).toBe(ok('bad'))
    expect(typed.asked).toHaveLength(2)
  })

  it('an answer is not held for an ssh that ended while the dialog was open', async () => {
    let release: (r: RemoteSignInReply) => void = () => {}
    const replies: Array<Promise<RemoteSignInReply> | RemoteSignInReply> = [new Promise<RemoteSignInReply>((r) => { release = r }), { answer: 'second', keep: false }]
    const { b, asked } = broker(() => replies.shift() as RemoteSignInReply)
    b.retry(T)
    const l = await leaseOf(b)
    const reply = ask(b, l, PASSPHRASE_PROMPT)
    await new Promise((r) => setImmediate(r))
    l.end({ code: 255, stderr: 'Connection closed' })
    release({ answer: 'late', keep: false })
    expect(await reply).toBe('no\n')
    const next = await leaseOf(b)
    expect(await ask(b, next, PASSPHRASE_PROMPT)).toBe(ok('second'))
    expect(asked).toHaveLength(2)
  })

  it('a typed password the machine refuses: its words, and it is not held', async () => {
    const { b, later } = broker(() => ({ answer: 'wrong', keep: true }))
    b.retry(T)
    const l = await leaseOf(b)
    expect(await ask(b, l, PROMPT)).toBe(ok('wrong'))
    expect(l.end(denied)).toBe(ASKPASS_TEXT.typedRefused)
    later(ASKING_WINDOW_MS + 1)
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  it('a step the user did not start: no dialog, no answer, and its failure says sign-in is needed', async () => {
    // A saved-password machine's ssh (it always has an askpass) that meets a passphrase with no window open.
    const saved = broker(undefined, {}, { password: 'pw' })
    const l = await leaseOf(saved.b)
    expect(await ask(saved.b, l, PASSPHRASE_PROMPT)).toBe('no\n')
    expect(l.end(denied)).toBe(ASKPASS_TEXT.needed)
    expect(saved.asked).toEqual([])
  })

  it('a machine whose sign-in needed the user keeps an askpass for its automatic ssh, which say so, until one signs in', async () => {
    const { b, asked, later } = broker(() => ({ answer: 'pp', keep: true }))
    b.retry(T)
    const first = await leaseOf(b)
    expect(await ask(b, first, PASSPHRASE_PROMPT)).toBe(ok('pp'))
    first.end({ code: 0, stderr: '' })
    later(ASKING_WINDOW_MS + 1)
    // Automatic: a password nothing holds is not asked for.
    const auto = await leaseOf(b)
    expect(await ask(b, auto, PROMPT)).toBe('no\n')
    expect(auto.end(denied)).toBe(ASKPASS_TEXT.needed)
    // The held passphrase is refused, and dropped.
    const refused = await leaseOf(b)
    expect(await ask(b, refused, PASSPHRASE_PROMPT)).toBe(ok('pp'))
    expect(refused.end(denied)).toBe(ASKPASS_TEXT.passphraseRefused)
    // Nothing held, no window: still an askpass, for the need is known.
    const still = await leaseOf(b)
    expect(await ask(b, still, PASSPHRASE_PROMPT)).toBe('no\n')
    expect(still.end(denied)).toBe(ASKPASS_TEXT.needed)
    // One that signs in ends the need: key sign-in as before.
    const signs = await leaseOf(b)
    signs.end({ code: 0, stderr: '' })
    expect(await b.lease(T, [9, 5])).toBeNull()
    expect(asked).toHaveLength(1)
  })

  it('Cancel, or an answer that cannot go to ssh: nothing is sent, and its failure says the sign-in was cancelled', async () => {
    for (const reply of [null, { answer: 'two\nlines', keep: true }, { answer: '', keep: false }]) {
      const { b } = broker(() => reply)
      b.retry(T)
      const l = await leaseOf(b)
      expect(await ask(b, l, PASSPHRASE_PROMPT)).toBe('no\n')
      expect(l.end(denied)).toBe(ASKPASS_TEXT.cancelled)
    }
  })

  // A password question the user
  // cancelled (or let time out) at their own press still ended in one empty
  // password. The askpass said no, OpenSSH's read_passphrase gave an empty
  // string and ssh sent it: sshd logs a failed password, fail2ban counts it,
  // and several ssh sharing one dialog each sent one. ssh is blocked on the
  // askpass until it replies, so the app ends it first.
  it('a cancelled password question ends that ssh before the askpass answers, and its failure says it was cancelled; a passphrase that is not given ends nothing', async () => {
    for (const reply of [null, { answer: 'two\nlines', keep: true }, { answer: '', keep: false }]) {
      const { b, asked } = broker(() => reply)
      b.retry(T)
      const events: string[] = []
      const pw = await leaseOf(b)
      pw.setAbort?.(() => events.push('ssh ended'))
      events.push(`reply ${(await ask(b, pw, PROMPT)).trim()}`)
      expect(events).toEqual(['ssh ended', 'reply no'])
      // Ended on this computer, as a killed ssh is: no exit status of the machine's, and no Permission denied.
      expect(pw.end({ code: null, stderr: '' })).toBe(ASKPASS_TEXT.cancelled)
      // A passphrase that is not given only fails the key's load: nothing goes to the machine, so that ssh is left to say so.
      const pp = await leaseOf(b)
      pp.setAbort?.(() => events.push('ssh ended again'))
      expect(await ask(b, pp, PASSPHRASE_PROMPT)).toBe('no\n')
      expect(events).toEqual(['ssh ended', 'reply no'])
      expect(pp.end(denied)).toBe(ASKPASS_TEXT.cancelled)
      expect(asked.map((q) => q.kind)).toEqual(['password', 'passphrase'])
    }
  })

  it('a password question nobody answers in time ends that ssh the same way', async () => {
    const { b } = broker(() => new Promise<RemoteSignInReply>(() => {}))
    b.retry(T)
    const l = await leaseOf(b)
    const events: string[] = []
    l.setAbort?.(() => events.push('ssh ended'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const reply = ask(b, l, PROMPT)
    await vi.advanceTimersByTimeAsync(REMOTE_SIGN_IN_WAIT_MS + 5_001)
    expect(await reply).toBe('no\n')
    expect(events).toEqual(['ssh ended'])
    expect(l.end({ code: null, stderr: '' })).toBe(ASKPASS_TEXT.cancelled)
  })

  it('ssh sharing one cancelled password dialog are each ended; one that ended while it was open is not, and one given its way after it ended is ignored', async () => {
    let release: (r: RemoteSignInReply | null) => void = () => {}
    const { b } = broker(() => new Promise<RemoteSignInReply | null>((r) => { release = r }))
    b.retry(T)
    const one = await leaseOf(b)
    const two = await leaseOf(b)
    const gone = await leaseOf(b)
    const events: string[] = []
    one.setAbort?.(() => events.push('one'))
    two.setAbort?.(() => events.push('two'))
    gone.setAbort?.(() => events.push('gone'))
    const replies = [ask(b, one, PROMPT), ask(b, two, PROMPT), ask(b, gone, PROMPT)]
    await new Promise((r) => setImmediate(r))
    expect(gone.end({ code: 255, stderr: '' })).toBeNull()
    gone.setAbort?.(() => events.push('late'))
    release(null)
    expect(await Promise.all(replies)).toEqual(['no\n', 'no\n', 'no\n'])
    expect(events.slice().sort()).toEqual(['one', 'two'])
    expect(one.end({ code: null, stderr: '' })).toBe(ASKPASS_TEXT.cancelled)
    expect(two.end({ code: null, stderr: '' })).toBe(ASKPASS_TEXT.cancelled)
  })

  it('an ssh the app ended itself says nothing of whether the machine takes it: a machine that needed the user still does, whatever status the ended ssh gave', async () => {
    const { b, later } = broker((q) => (q.kind === 'passphrase' ? { answer: 'pp', keep: true } : null))
    b.retry(T)
    const first = await leaseOf(b)
    expect(await ask(b, first, PASSPHRASE_PROMPT)).toBe(ok('pp'))
    first.end({ code: 0, stderr: '' })
    later(ASKING_WINDOW_MS + 1)
    // An automatic ssh asks for a password nothing holds: the machine needs the user.
    const auto = await leaseOf(b)
    expect(await ask(b, auto, PROMPT)).toBe('no\n')
    expect(auto.end(denied)).toBe(ASKPASS_TEXT.needed)
    // The held passphrase is refused and dropped: nothing is held, the need is all that is known.
    const refused = await leaseOf(b)
    expect(await ask(b, refused, PASSPHRASE_PROMPT)).toBe(ok('pp'))
    expect(refused.end(denied)).toBe(ASKPASS_TEXT.passphraseRefused)
    // The user's Check: they cancel the password question and the app ends that ssh (a Windows one ends with status 1).
    b.retry(T)
    const press = await leaseOf(b)
    press.setAbort?.(() => {})
    expect(await ask(b, press, PROMPT)).toBe('no\n')
    expect(press.end({ code: 1, stderr: '' })).toBe(ASKPASS_TEXT.cancelled)
    later(ASKING_WINDOW_MS + 1)
    expect(await b.lease(T, [9, 5])).toHaveProperty('env')
  })

  it('ssh asking the same thing at once share one dialog, and each waits while it is open', async () => {
    let release: (r: RemoteSignInReply) => void = () => {}
    const { b, asked } = broker(() => new Promise<RemoteSignInReply>((r) => { release = r }))
    b.retry(T)
    const one = await leaseOf(b)
    const two = await leaseOf(b)
    expect(one.waiting?.()).toBe(false)
    const a = ask(b, one, PASSPHRASE_PROMPT)
    const c = ask(b, two, PASSPHRASE_PROMPT)
    await new Promise((r) => setImmediate(r))
    expect(one.waiting?.()).toBe(true)
    expect(two.waiting?.()).toBe(true)
    release({ answer: 'shared', keep: false })
    expect(await a).toBe(ok('shared'))
    expect(await c).toBe(ok('shared'))
    expect(asked).toHaveLength(1)
    expect(one.waiting?.()).toBe(false)
  })

  it('a machine\'s first connection from a key config keeps accept-new, and its password dialog says so; one that gives a saved password does not', async () => {
    const { b, asked } = broker(() => ({ answer: 'typed', keep: false }))
    b.retry(T)
    const l = await leaseOf(b, { firstConnection: true })
    expect(l.acceptNew).toBe(true)
    expect(await ask(b, l, PROMPT)).toBe(ok('typed'))
    expect(asked[0].firstConnection).toBe(true)
    expect(remoteSignInText(asked[0]).note).toMatch(/first connection/)
    const own = broker(undefined, {}, { password: 'pw' })
    const s = await leaseOf(own.b, { firstConnection: true, ownPassword: true })
    expect(s).not.toHaveProperty('acceptNew')
    expect(execArgv(T, { version: [9, 5], firstConnection: true, password: true, acceptNew: true }, 'true')).toContain('StrictHostKeyChecking=accept-new')
    expect(execArgv(T, { version: [9, 5], firstConnection: true, password: true }, 'true')).toContain('StrictHostKeyChecking=yes')
    expect(execArgv(T, { version: [9, 5], password: true, acceptNew: true }, 'true')).toContain('StrictHostKeyChecking=yes')
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): the Windows rule (olderRule off); elsewhere an ssh older than 8.4 runs the askpass (askpass.test.ts).
  it('where the app cannot run its askpass (an ssh older than 8.4 on Windows), nothing is asked: key sign-in as before, with a note that says the app cannot ask', async () => {
    const { b, asked } = broker(undefined, { olderRule: false })
    b.retry(T)
    // The recheck at the lane merge, F2: not null (a Permission denied would
    // then send the user to a Check that cannot ask), and not notSent (no
    // saved password is kept for this machine).
    expect(await b.lease(T, [8, 1])).toEqual({ keyOnly: ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.oldSsh([8, 1])) })
    expect(ASKPASS_TEXT.cannotAsk('why')).not.toMatch(/saved password|press Check/)
    expect(asked).toEqual([])
  })

  it('the server waits on the user past its line wait: the socket is not cut while the dialog is open', async () => {
    let release: (r: RemoteSignInReply) => void = () => {}
    const { b } = broker(() => new Promise<RemoteSignInReply>((r) => { release = r }), { lineWaitMs: 40 })
    b.retry(T)
    const l = await leaseOf(b)
    const reply = await new Promise<string>((resolve, reject) => {
      const s = net.connect(l.env[ASKPASS_ENDPOINT_ENV])
      let got = ''
      s.on('data', (c) => { got += c.toString('latin1') })
      s.on('close', () => resolve(got))
      s.on('error', reject)
      s.write(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(PASSPHRASE_PROMPT)}\n`)
      setTimeout(() => release({ answer: 'late', keep: false }), 150)
    })
    expect(reply).toBe(ok('late'))
  })
})

// Probe P2 is the Windows ssh client's limit, so the brokers below have the
// rule switched on (needsAsciiProgram) whatever host runs them, with that
// host's own endpoint kind for the leases (a real named pipe or socket).
describe('an askpass program in a folder whose name has a letter outside ASCII (probe P2)', () => {
  const LONG = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
  const SHORT = 'C:\\Users\\JRGEN~1\\AppData\\Local\\Programs\\AICODE~1\\RESOUR~1\\helper\\AICC-H~1.EXE'

  it('is given to ssh by its short name, looked up once; until then, and where there is none, password sign-in is off and says why', async () => {
    const looked: string[] = []
    const { b } = broker(undefined, { program: () => LONG, needsAsciiProgram: true, shortPath: async (f) => { looked.push(f); return SHORT } })
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    await b.warm()
    expect(b.problem()).toBeNull()
    b.retry(T)
    const l = await leaseOf(b)
    expect(l.env.SSH_ASKPASS).toBe(SHORT)
    expect(looked).toEqual([LONG])
    for (const answer of [null, LONG, 'C:\\Users\\J?rgen\\x.exe']) {
      const n = broker(undefined, { program: () => LONG, needsAsciiProgram: true, shortPath: async () => answer, exists: (f) => !f.includes('?') })
      await n.b.warm()
      expect(n.b.problem(), String(answer)).toBe(ASKPASS_TEXT.nonAscii)
      n.b.retry(T)
      expect(await n.b.lease(T, [9, 5])).toEqual({ keyOnly: ASKPASS_TEXT.cannotAsk(ASKPASS_TEXT.nonAscii) })
    }
    const none = broker(undefined, { program: () => LONG, needsAsciiProgram: true })
    await none.b.warm()
    expect(none.b.problem()).toBe(ASKPASS_TEXT.nonAscii)
  })

  it('a lease waits for the lookup the start-up began', async () => {
    let done: (s: string) => void = () => {}
    const { b } = broker(undefined, { program: () => LONG, needsAsciiProgram: true, shortPath: () => new Promise<string>((r) => { done = r }) })
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    b.retry(T)
    const p = b.lease(T, [9, 5])
    done(SHORT)
    const l = await p
    expect(l).toHaveProperty('env')
    expect((l as SignInLease).env.SSH_ASKPASS).toBe(SHORT)
  })

  it('windowsShortPath asks cmd.exe by its full path with fixed arguments, and takes one line only', async () => {
    const calls: Array<{ file: string; args: readonly string[]; o: unknown }> = []
    let out: { err: Error | null; stdout: string } = { err: null, stdout: `${SHORT}\r\n` }
    const short = windowsShortPath((file, args, o, cb) => { calls.push({ file, args, o }); cb(out.err, out.stdout) }, () => 'C:\\Windows\\System32\\cmd.exe')
    expect(await short(LONG)).toBe(SHORT)
    expect(calls[0]).toEqual({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/v:off', '/s', '/c', `"for %I in ("${LONG}") do @echo %~sI"`], o: { timeout: 5000, windowsHide: true, windowsVerbatimArguments: true, encoding: 'latin1' } })
    out = { err: new Error('exit 1'), stdout: SHORT }
    expect(await short(LONG)).toBeNull()
    out = { err: null, stdout: `${SHORT}\r\n${SHORT}\r\n` }
    expect(await short(LONG)).toBeNull()
    // A path cmd.exe would read some of as its own, or one not a full drive path: never asked.
    const before = calls.length
    for (const bad of ['C:\\a%PATH%\\x.exe', 'C:\\a&b\\x.exe', 'C:\\a^b\\x.exe', 'C:\\a"b\\x.exe', 'C:\\a!b\\x.exe', '\\\\server\\share\\x.exe', 'relative\\x.exe']) expect(await short(bad), bad).toBeNull()
    expect(calls.length).toBe(before)
    expect(await windowsShortPath(() => { throw new Error('never') }, () => null)(LONG)).toBeNull()
  })
})

describe('the dialogs\' main side (sign-in-dialog.ts)', () => {
  const Q: RemoteSignInQuestion = { kind: 'passphrase', machine: 'dev@rocky.lan:2222', subject: KEY_FILE, firstConnection: false }

  it('sends each question with an id and its wait, and takes one answer for it', async () => {
    const sent: unknown[] = []
    const d = new SignInDialogs({ send: (a) => { sent.push(a); return true } })
    const p = d.ask(Q)
    const a = sent[0] as { id: string; waitMs: number }
    expect(sent[0]).toEqual({ ...Q, id: a.id, waitMs: REMOTE_SIGN_IN_WAIT_MS })
    expect(a.id).toMatch(/^[0-9a-f]{32}$/)
    expect(d.answer({ id: 'f'.repeat(32), answer: 'x', keep: true })).toBe(false)
    expect(d.answer({ id: a.id, answer: 'pp', keep: 'yes' })).toBe(true)
    expect(await p).toEqual({ answer: 'pp', keep: false })
    // Answered once.
    expect(d.answer({ id: a.id, answer: 'again', keep: true })).toBe(false)
    expect(d.openCount).toBe(0)
  })

  it('Cancel, an answer ssh cannot take, no window, or no answer in time: null', async () => {
    const sent: Array<{ id: string }> = []
    const d = new SignInDialogs({ send: (a) => { sent.push(a); return true }, waitMs: 30 })
    const cancelled = d.ask(Q)
    expect(d.answer({ id: sent[0].id, answer: null, keep: true })).toBe(true)
    expect(await cancelled).toBeNull()
    const bad = d.ask(Q)
    expect(d.answer({ id: sent[1].id, answer: 'a\nb', keep: true })).toBe(false)
    expect(await bad).toBeNull()
    expect(await d.ask(Q)).toBeNull()
    expect(await new SignInDialogs({ send: () => false }).ask(Q)).toBeNull()
    expect(await new SignInDialogs({ send: () => { throw new Error('gone') } }).ask(Q)).toBeNull()
    for (const junk of [null, 'x', { id: 7 }, { id: 'zz' }]) expect(d.answer(junk)).toBe(false)
    expect(d.openCount).toBe(0)
  })

  it('an answer\'s limits: something typed, no line break, at most 1024 bytes', () => {
    expect(signInAnswerProblem('fine')).toBeNull()
    expect(signInAnswerProblem('')).not.toBeNull()
    expect(signInAnswerProblem('a\rb')).not.toBeNull()
    expect(signInAnswerProblem('x'.repeat(1024))).toBeNull()
    expect(signInAnswerProblem('x'.repeat(1025))).not.toBeNull()
    expect(signInAnswerProblem(5)).not.toBeNull()
  })
})

describe('an exec whose askpass waits on the user', () => {
  it('its timer waits too: the exec is not killed while the dialog is open, and is once it is not', async () => {
    let waiting = true
    const lease: SignInLease = { env: {}, waiting: () => waiting, end: () => null }
    const run = async (finishAfterMs: number) => {
      const ssh = new FakeSsh({ answer: () => ({ code: 0 }) })
      ssh.signIn = { problem: () => null, lease: async () => lease, retry: () => {}, close: async () => {} }
      ssh.spawn = (() => {
        const c = new FakeChild(42001)
        const t = setTimeout(() => c.finish(0), finishAfterMs)
        c.kill = () => { clearTimeout(t); c.killed = true; setImmediate(() => c.finish(null as unknown as number)); return true }
        return c as unknown as ChildProcess
      }) as unknown as FakeSsh['spawn']
      return runScript(ssh, T, 'version', ['0'.repeat(32), 'a'.repeat(32), 'b'.repeat(32), '0.1.0-aaaaaaaaaaaa', 'a'.repeat(64)], { timeoutMs: 30 })
    }
    const kept = await run(150)
    expect(kept.timedOut).toBe(false)
    expect(kept.code).toBe(0)
    waiting = false
    const cut = await run(150)
    expect(cut.timedOut).toBe(true)
  })
})

// An ssh given no saved password still reached
// ssh's password prompt when nothing could answer it. The askpass failing there
// leaves ssh to send an empty password, a failed try the machine counts against
// the account (fail2ban, a lock): once for every automatic step, on every
// machine, as soon as the user ticked Keep on one key's passphrase anywhere.
describe('an ssh to which no password answer can come', () => {
  const OTHER: SshTarget = { ...T, host: 'pi.lan', port: 22 }
  const listed = (methods: string) => ({ code: 255, stderr: `dev@rocky.lan: Permission denied (${methods}).\r\n` })

  /** A broker whose dialog keeps what the user types for the run: an answer kept on OTHER first, its window over. */
  async function keptOnOther(kind: 'passphrase' | 'password' = 'passphrase') {
    const made = broker(() => ({ answer: 'kept answer', keep: true }))
    made.b.retry(OTHER)
    const first = await made.b.lease(OTHER, [9, 5]) as SignInLease
    expect(await ask(made.b, first, kind === 'passphrase' ? PASSPHRASE_PROMPT : "dev@pi.lan's password: ")).toBe(ok('kept answer'))
    first.end({ code: 0, stderr: '' })
    made.later(ASKING_WINDOW_MS + 1)
    return made
  }

  it('reads the list of what the machine takes from a Permission denied line, and nothing else', () => {
    expect(permissionDeniedMethods('dev@rocky.lan: Permission denied (publickey,password).')).toEqual(['publickey', 'password'])
    expect(permissionDeniedMethods('x: Permission denied (publickey,gssapi-keyex,gssapi-with-mic,password,keyboard-interactive).\r\n')).toEqual(['publickey', 'gssapi-keyex', 'gssapi-with-mic', 'password', 'keyboard-interactive'])
    expect(permissionDeniedMethods('Permission denied (PublicKey, Password).')).toEqual(['publickey', 'password'])
    for (const t of ['', 'Permission denied, please try again.', 'Permission denied ().', 'Connection closed by 10.0.0.5 port 22', 'a (publickey,password)']) expect(permissionDeniedMethods(t), t).toEqual([])
  })

  it('a passphrase kept on one machine: an automatic ssh to another machine, which its sign-in never asked for, has password sign-in off', async () => {
    const { b } = await keptOnOther()
    const l = await leaseOf(b)
    expect(l.userOnly).toBe(true)
    expect(l.noPassword).toBe(true)
    // The held passphrase still answers: only the password prompt is out of reach.
    expect(await ask(b, l, PASSPHRASE_PROMPT)).toBe(ok('kept answer'))
  })

  it('a machine whose sign-in needed the user: its automatic ssh has password sign-in off too, and says sign-in is needed when the machine takes a password', async () => {
    const { b } = await keptOnOther()
    const first = await leaseOf(b)
    expect(first.noPassword).toBe(true)
    // The machine takes passwords, so it is the user's to answer: sign-in is needed (as an unanswered prompt said before).
    expect(first.end(listed('publickey,password'))).toBe(ASKPASS_TEXT.needed)
    // Nothing is held now: the passphrase kept on the other machine is refused, and dropped.
    const dropping = await b.lease(OTHER, [9, 5]) as SignInLease
    expect(await ask(b, dropping, PASSPHRASE_PROMPT)).toBe(ok('kept answer'))
    expect(dropping.end(listed('publickey'))).toBe(ASKPASS_TEXT.passphraseRefused)
    expect(await b.lease(OTHER, [9, 5])).toBeNull()
    // That machine's need is known: its next automatic ssh keeps an askpass, with password sign-in off, until one signs in.
    const again = await leaseOf(b)
    expect(again.userOnly).toBe(true)
    expect(again.noPassword).toBe(true)
    expect(again.end(listed('publickey,password'))).toBe(ASKPASS_TEXT.needed)
    const signs = await leaseOf(b)
    signs.end({ code: 0, stderr: '' })
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  it('a machine that takes keys only, or an end that is not a Permission denied, is not sign-in needed, and its need is not marked', async () => {
    const { b } = await keptOnOther()
    expect((await leaseOf(b)).end({ code: 255, stderr: 'ssh: connect to host rocky.lan port 2222: Connection refused' })).toBeNull()
    expect((await leaseOf(b)).end({ code: 0, stderr: '' })).toBeNull()
    expect((await leaseOf(b)).end(listed('publickey'))).toBeNull()
    // Nothing marked it: once the passphrase kept elsewhere is dropped, its next ssh signs in by key as before.
    const dropping = await b.lease(OTHER, [9, 5]) as SignInLease
    await ask(b, dropping, PASSPHRASE_PROMPT)
    dropping.end(listed('publickey'))
    expect(await b.lease(T, [9, 5])).toBeNull()
  })

  it('a passphrase that went to it and was refused: that failure is the passphrase\'s, it is dropped, and the machine is not marked as needing the user', async () => {
    const { b } = await keptOnOther()
    const l = await leaseOf(b)
    expect(l.noPassword).toBe(true)
    expect(await ask(b, l, PASSPHRASE_PROMPT)).toBe(ok('kept answer'))
    expect(l.end(listed('publickey,password'))).toBe(ASKPASS_TEXT.passphraseRefused)
    // Dropped, and nothing marked: both machines sign in by key as before.
    expect(await b.lease(T, [9, 5])).toBeNull()
    expect(await b.lease(OTHER, [9, 5])).toBeNull()
  })

  it('the user at that machine with a dialog to show: a password can be asked, so it is not turned off, and its Permission denied is not sign-in needed', async () => {
    for (const open of [(b: AskpassBroker) => b.retry(T), (b: AskpassBroker) => b.asking(T)]) {
      const { b } = await keptOnOther()
      open(b)
      const l = await leaseOf(b)
      expect(l.userOnly).toBe(true)
      expect(l).not.toHaveProperty('noPassword')
      expect(l.end(listed('publickey,password'))).toBeNull()
    }
  })

  it('a password the user typed and ticked Keep for answers a later automatic ssh to that machine, so it is not turned off; one kept for another machine does not', async () => {
    const { b } = await keptOnOther('password')
    // The password kept was for OTHER (`password dev@pi.lan:22`): T has nothing of the user's, so no askpass.
    expect(await b.lease(T, [9, 5])).toBeNull()
    const own = await b.lease(OTHER, [9, 5]) as SignInLease
    expect(own.userOnly).toBe(true)
    expect(own).not.toHaveProperty('noPassword')
    expect(await ask(b, own, "dev@pi.lan's password: ")).toBe(ok('kept answer'))
  })

  it('with the user at that machine but no dialog to show, a password cannot be asked: turned off', async () => {
    const { b } = broker(undefined, { ask: undefined })
    b.retry(T)
    const l = await leaseOf(b)
    expect(l.userOnly).toBe(true)
    expect(l.noPassword).toBe(true)
    // The askpass itself still refuses a prompt it cannot answer, and says sign-in is needed.
    expect(await ask(b, l, PROMPT)).toBe('no\n')
    expect(l.end(listed('publickey,password'))).toBe(ASKPASS_TEXT.needed)
  })

  it('an ssh that gives a saved password is not turned off, and its words are its own', async () => {
    const { b } = broker(undefined, {}, { password: 'pw' })
    const l = await leaseOf(b)
    expect(l).not.toHaveProperty('userOnly')
    expect(l).not.toHaveProperty('noPassword')
    expect(l.end(listed('publickey,password'))).toBeNull()
  })
})
