/**
 * Password sign-in for the session helper's ssh (2.1.3-beta.26, planning
 * #487; ADR-030 probe P2; docs/remote/helper-protocol.md section 3, as built
 * in this preview).
 *
 * A machine whose saved SSH config keeps a password (its `hasPassword`, the
 * password itself in the credential store) is reached by every ssh the
 * remote module starts (an exec, a session's bridge) with the app's askpass:
 * `SSH_ASKPASS` names this computer's own session helper program (its
 * askpass mode, helper/src/askpass.rs), `SSH_ASKPASS_REQUIRE=force`, and two
 * variables of that one ssh: ASKPASS_ENDPOINT_ENV, this run's askpass server
 * (a named pipe on Windows; a socket in a private folder elsewhere, for the
 * CI check), and ASKPASS_TOKEN_ENV, random, that ssh's own. The password is
 * never in an argument, a variable or a file: the askpass sends the token
 * and ssh's prompt, and prints what this server answers. Nothing here logs a
 * password or a token.
 *
 * What is released (protocol section 3's rules, narrowed for this preview;
 * the saved password is dropped from the lease as it is released):
 *   - only the saved password of the configs whose host, port and user are
 *     the target's; configs for one target that keep different passwords
 *     release none, and say so;
 *   - only at ssh's own password prompt, `<user>@<host>'s password: `, with
 *     the target's user and its host (or the host name or host key alias its
 *     ssh configuration gives it, read with `ssh -G`), never at any other
 *     prompt: a key passphrase, a host key question, a one-time code and a
 *     keyboard-interactive prompt are refused (ssh-exec.ts also asks ssh for
 *     key and password sign-in only);
 *   - at most once per ssh, and at most ASKPASS_PROMPTS_MAX prompts read per ssh;
 *   - only on a host key already known (ssh-exec.ts: StrictHostKeyChecking=yes
 *     for such an ssh, a first connection's accept-new included);
 *   - not again for that machine and that password once the machine refused
 *     it (Permission denied after it was released), until the user presses
 *     Check or Add (retry), or the saved password changes: so automatic
 *     steps that run one after another (a reconnect, then the next) send a
 *     refused password once in all, not once each. ssh started at the same
 *     moment (several tabs re-attaching at start-up, the start-up list) can
 *     each send it once before the first refusal is known.
 *
 * A config that keeps a password signs in with it wherever its machine is
 * reached through the helper, except on a machine's first connection from a
 * config that keeps none (an Add from a key config: key sign-in as before,
 * accept-new included). Where the saved password cannot be used now (no
 * askpass program, one in a folder whose name has a letter outside ASCII,
 * an ssh older than 8.4, configs that keep different passwords, one that
 * does not read or is too long, one the machine refused this run), no
 * askpass is given: that ssh signs in by key exactly as before (BatchMode,
 * accept-new on a first connection), and the reason is only the note a
 * Permission denied shows (SignInAnswer `keyOnly`). The route keeps a tab
 * whose own config keeps such a password on the usual SSH path, and says
 * why (problem with a target).
 *
 * This file imports nothing of Electron.
 */
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import type { SshTarget } from './ssh-exec'

/** The variable that carries one ssh's token (askpass.rs TOKEN_ENV). */
export const ASKPASS_TOKEN_ENV = 'AICC_ASKPASS_TOKEN'
/** The variable that names this run's askpass server (askpass.rs ENDPOINT_ENV). */
export const ASKPASS_ENDPOINT_ENV = 'AICC_ASKPASS_ENDPOINT'
/** The first OpenSSH whose SSH_ASKPASS_REQUIRE makes it ask the askpass with
 *  no terminal (8.4); an older one waits on its hidden console (probe P2). */
export const ASKPASS_MIN_SSH: readonly [number, number] = [8, 4]
/** The most prompts one ssh's askpass is read for. */
export const ASKPASS_PROMPTS_MAX = 4
/** The longest saved password released, in bytes (askpass.rs ANSWER_MAX). */
export const ASKPASS_PASSWORD_MAX = 1024
/** The longest line the server reads: the askpass's request is far shorter. */
const LINE_MAX = 8 * 1024
/** A connection that sends no full line in this time is closed. */
const LINE_WAIT_MS = 10_000
/** How long `ssh -G` has to print a target's names. */
const NAMES_WAIT_MS = 5_000

/** What the configs of one target keep: a password, none (key sign-in), or a
 *  reason none is released. */
export type SavedPassword = { password: string } | { none: true } | { problem: string }

/** One ssh's askpass: its variables, and its end. */
export interface SignInLease {
  /** The variables to add to that ssh's environment. */
  env: Record<string, string>
  /** That ssh ended: what it ended with. Answers the words its failure
   *  should say when the sign-in was the cause (null: ssh's own). */
  end(r: { code: number | null; stderr: string }): string | null
}

/** A lease; key sign-in exactly as before, with the note a Permission denied
 *  shows (`keyOnly`: why a saved password was not given to that ssh); or
 *  null (key sign-in as before). */
export type SignInAnswer = SignInLease | { keyOnly: string } | null

/** What one ssh is for (ssh-exec.ts runScript's options). */
export interface LeaseOptions {
  /** The machine's first connection (Add). */
  firstConnection?: boolean
  /** With firstConnection: the config the Add is from keeps a password
   *  itself. Otherwise that first connection signs in by key, as before. */
  ownPassword?: boolean
}

/** What the remote module's ssh runner asks (ssh-exec.ts SshRunner.signIn). */
export interface SshSignIn {
  /** Why no password sign-in runs from this app now, or null; synchronous,
   *  for the route (route.ts) and the Add list. With a target, also why its
   *  configs' saved password cannot be used (different passwords, one that
   *  does not read or is too long). An ssh version not read yet is not counted. */
  problem(target?: SshTarget): string | null
  /** For one ssh to `target`, with the local ssh's version. */
  lease(target: SshTarget, version: [number, number] | null, o?: LeaseOptions): Promise<SignInAnswer>
  /** The user pressed Check or Add for `target`: a password it refused may be tried again. */
  retry(target: SshTarget): void
  /** Stop the server (tests; the app's lasts its run). */
  close(): Promise<void>
}

export interface AskpassDeps {
  platform: NodeJS.Platform
  /** The askpass program: this computer's session helper (its installed file); null when there is none. */
  program: () => string | null
  /** The saved password for a target, read at each ssh (never kept past it). */
  password: (target: SshTarget) => SavedPassword
  /** `ssh -G`'s host name and host key alias for a target, lower-case; [] when not read. */
  names?: (target: SshTarget) => Promise<string[]>
  log: (message: string) => void
  /** Each ssh's end, for the tests and the log: whether its password was released and refused. */
  observe?: (e: { target: SshTarget; released: boolean; refusedPrompts: number; failed: boolean }) => void
  exists?: (file: string) => boolean
  tmpdir?: () => string
}

/** Why a password config keeps the usual path, and cannot be added, where
 *  no password sign-in is plugged in (a run with no askpass server, or a
 *  test's runner; route.ts RouteInput.passwordSignIn absent). */
export const PASSWORD_SIGN_IN_ABSENT = 'this run of the app has no password sign-in for ssh'

/** Plain sentences, each after "it ..." or as a failure's reason. */
export const ASKPASS_TEXT = {
  noProgram: 'this build of the app has no session helper program on this computer to answer ssh\'s password prompt',
  nonAscii: 'the app\'s folder has a letter outside plain ASCII in its name, and the Windows ssh client cannot start a program from such a folder to ask it for a password',
  oldSsh: (v: [number, number]) => `the ssh on this computer (OpenSSH ${v[0]}.${v[1]}) is older than 8.4, which a password sign-in through the session helper needs`,
  differ: 'two or more of its saved configs for that machine keep different passwords, so none is used; make them the same, or remove the wrong one',
  unreadable: 'its saved password could not be read on this computer (the credential store did not open it); save it again in the config',
  tooLong: 'its saved password is longer than 1024 bytes or holds a line break, which ssh\'s password prompt cannot take',
  refusedBefore: 'the machine refused that password at an earlier try this run, so the app does not send it again by itself; correct it in the config, or press Check on the Machines page to try it again',
  /** A Permission denied on an ssh that signed in by key because its machine's saved password could not be used. */
  notSent: (why: string) => `it did not take a key sign-in, and its config's saved password was not sent: ${why}`,
  passwordRefused: 'it did not take the saved password of its config (correct it in the config, then press Check on the Machines page)',
  otherPrompt: 'it did not take a key sign-in, and asked for something the session helper does not answer (a key\'s passphrase, a code, or a question other than ssh\'s own password prompt); a key with a passphrase works only while the ssh agent holds it',
  noEndpoint: (why: string) => `the app could not open its password sign-in for ssh (${why})`,
} as const

/** The host a prompt is ssh's own password prompt for, lower-case, when it is
 *  exactly `<user>@<host>'s password:` (one trailing space or none) for `user`;
 *  else null. OpenSSH writes the host as it connects to it, lower-cased. */
export function passwordPromptHost(prompt: string, user: string): string | null {
  if (!prompt.startsWith(`${user}@`)) return null
  const m = /^([^\s'@]{1,253})'s password: ?$/.exec(prompt.slice(user.length + 1))
  return m ? m[1].toLowerCase() : null
}

/** A key for a target, as the configs and the machines name one. */
const targetKey = (t: SshTarget): string => `${t.user}@${t.host}:${t.port}`

interface Lease {
  target: SshTarget
  password: string
  released: boolean
  prompts: number
  refusedPrompts: number
  ended: boolean
  /** The password's fingerprint for this run (salted), never the password. */
  print: string
  names: Promise<string[]> | null
}

/** The askpass server of the app's run, and the leases of its ssh. */
export class AskpassBroker implements SshSignIn {
  private server: net.Server | null = null
  private listening: Promise<string> | null = null
  private dir: string | null = null
  private readonly leases = new Map<string, Lease>()
  /** The machines that refused a released password, by target, with each password's fingerprint. */
  private readonly failed = new Map<string, Set<string>>()
  private readonly salt = randomBytes(32)
  /** The local ssh's version, as last given (lease). */
  private version: [number, number] | null = null

  constructor(private readonly d: AskpassDeps) {}

  problem(target?: SshTarget): string | null {
    const program = this.d.program()
    const exists = this.d.exists ?? ((f: string) => { try { return fs.statSync(f).isFile() } catch { return false } })
    if (!program || !exists(program)) return ASKPASS_TEXT.noProgram
    // Probe P2: the Windows ssh client never starts an askpass in a folder
    // whose name has a letter outside ASCII (a space, a UNC path and an 8.3
    // short path all start).
    if (!/^[\x20-\x7e]+$/.test(program)) return ASKPASS_TEXT.nonAscii
    const v = this.version
    if (v && (v[0] < ASKPASS_MIN_SSH[0] || (v[0] === ASKPASS_MIN_SSH[0] && v[1] < ASKPASS_MIN_SSH[1]))) return ASKPASS_TEXT.oldSsh(v)
    if (target) {
      const saved = this.saved(target)
      if ('problem' in saved) return saved.problem
    }
    return null
  }

  /** The saved password for a target as ssh can take it: a password, none, or why not. */
  private saved(target: SshTarget): SavedPassword {
    let saved: SavedPassword
    try { saved = this.d.password(target) } catch { saved = { problem: ASKPASS_TEXT.unreadable } }
    if ('password' in saved && (Buffer.byteLength(saved.password, 'utf8') > ASKPASS_PASSWORD_MAX || /[\r\n\0]/.test(saved.password))) return { problem: ASKPASS_TEXT.tooLong }
    return saved
  }

  async lease(target: SshTarget, version: [number, number] | null, o: LeaseOptions = {}): Promise<SignInAnswer> {
    if (version) this.version = version
    // A machine's first connection from a config that keeps no password (an
    // Add from a key config): key sign-in exactly as before, accept-new
    // included, whatever another config of that machine keeps.
    if (o.firstConnection && o.ownPassword !== true) return null
    const saved = this.saved(target)
    if ('none' in saved) return null
    // The machine's configs keep a password. Where it cannot be used now,
    // that ssh signs in by key exactly as before; the reason is only the
    // note a Permission denied shows.
    const keyOnly = (why: string): SignInAnswer => ({ keyOnly: ASKPASS_TEXT.notSent(why) })
    if ('problem' in saved) return keyOnly(saved.problem)
    const problem = this.problem()
    if (problem) return keyOnly(problem)
    const password = saved.password
    const key = targetKey(target)
    const print = createHash('sha256').update(this.salt).update(key).update('\0').update(password, 'utf8').digest('hex')
    if (this.failed.get(key)?.has(print)) return keyOnly(ASKPASS_TEXT.refusedBefore)
    let endpoint: string
    try {
      endpoint = await this.endpoint()
    } catch (err) {
      return keyOnly(ASKPASS_TEXT.noEndpoint((err as Error).message))
    }
    const token = randomBytes(32).toString('hex')
    const l: Lease = { target, password, released: false, prompts: 0, refusedPrompts: 0, ended: false, print, names: null }
    this.leases.set(token, l)
    return {
      env: { SSH_ASKPASS: this.d.program() as string, SSH_ASKPASS_REQUIRE: 'force', [ASKPASS_ENDPOINT_ENV]: endpoint, [ASKPASS_TOKEN_ENV]: token },
      end: (r) => {
        if (l.ended) return null
        l.ended = true
        this.leases.delete(token)
        l.password = ''
        const denied = r.code === 255 && /Permission denied/i.test(r.stderr)
        const failed = denied && l.released
        if (failed) {
          const set = this.failed.get(key) ?? new Set<string>()
          set.add(print)
          this.failed.set(key, set)
          this.d.log(`[remote-helper] ${key}: it refused the saved password; the app sends it there again only after Check, Add or a change to the password`)
        }
        try { this.d.observe?.({ target, released: l.released, refusedPrompts: l.refusedPrompts, failed }) } catch { /* a test's */ }
        if (failed) return ASKPASS_TEXT.passwordRefused
        if (denied && l.refusedPrompts > 0) return ASKPASS_TEXT.otherPrompt
        return null
      },
    }
  }

  retry(target: SshTarget): void {
    this.failed.delete(targetKey(target))
  }

  /** The local ssh's version, read at start-up, for problem() before the first lease. */
  noteVersion(version: [number, number] | null): void {
    if (version) this.version = version
  }

  async close(): Promise<void> {
    const s = this.server
    this.server = null
    this.listening = null
    for (const l of this.leases.values()) { l.ended = true; l.password = '' }
    this.leases.clear()
    if (s) await new Promise<void>((resolve) => s.close(() => resolve()))
    if (this.dir) { try { fs.rmSync(this.dir, { recursive: true, force: true }) } catch { /* gone */ } this.dir = null }
  }

  /** This run's server: started at the first lease, kept for the run. */
  private endpoint(): Promise<string> {
    if (!this.listening) {
      this.listening = this.listen().catch((err: Error) => {
        this.listening = null
        throw err
      })
    }
    return this.listening
  }

  private listen(): Promise<string> {
    let endpoint: string
    if (this.d.platform === 'win32') {
      endpoint = `\\\\.\\pipe\\aicc-askpass-${randomBytes(16).toString('hex')}`
    } else {
      // A private folder of its own (mkdtemp makes it 0700), which the askpass checks.
      const dir = fs.mkdtempSync(path.join((this.d.tmpdir ?? os.tmpdir)(), 'aicc-askpass-'))
      fs.chmodSync(dir, 0o700)
      this.dir = dir
      endpoint = path.join(dir, 'askpass.sock')
    }
    return new Promise<string>((resolve, reject) => {
      const server = net.createServer((sock) => this.serve(sock))
      const failed = (err: Error) => reject(err)
      server.once('error', failed)
      server.listen(endpoint, () => {
        server.removeListener('error', failed)
        server.on('error', (err: Error) => this.d.log(`[remote-helper] the askpass server: ${err.message}`))
        // It never keeps the app running.
        server.unref()
        this.server = server
        resolve(endpoint)
      })
    })
  }

  /** One askpass connection: one line in, one line out, then closed. */
  private serve(sock: net.Socket): void {
    let buf = Buffer.alloc(0)
    let done = false
    sock.setTimeout(LINE_WAIT_MS, () => sock.destroy())
    sock.on('error', () => { /* the askpass ended first */ })
    sock.on('data', (c: Buffer) => {
      if (done) return
      buf = Buffer.concat([buf, c])
      const nl = buf.indexOf(0x0a)
      if (nl < 0) {
        if (buf.length > LINE_MAX) { done = true; sock.destroy() }
        return
      }
      done = true
      const line = buf.subarray(0, nl).toString('latin1')
      buf.fill(0)
      void this.answer(line).then((reply) => {
        sock.end(reply)
      }, () => sock.end('no\n'))
    })
  }

  /** The reply to one request line. */
  async answer(line: string): Promise<string> {
    const m = /^AICC-ASKPASS 1 ([0-9a-f]{64}) ((?:[0-9a-f]{2}){0,1024})$/.exec(line)
    if (!m) return 'no\n'
    const l = this.leases.get(m[1])
    if (!l || l.ended) return 'no\n'
    l.prompts++
    if (l.prompts > ASKPASS_PROMPTS_MAX) return 'no\n'
    const prompt = Buffer.from(m[2], 'hex').toString('utf8')
    const host = passwordPromptHost(prompt, l.target.user)
    if (host === null || l.released || !(await this.isTargetHost(l, host))) {
      l.refusedPrompts++
      return 'no\n'
    }
    // Ended while its names were read: nothing goes to an ssh that is gone.
    // Released already by another prompt that waited on the same names: not twice.
    if (l.ended || l.released) return 'no\n'
    l.released = true
    const reply = `ok ${Buffer.from(l.password, 'utf8').toString('hex')}\n`
    // Not kept for the rest of that ssh's life (a bridge's can be hours).
    l.password = ''
    return reply
  }

  /** Whether a prompt's host is the target's: its own name, or the host name
   *  or host key alias its ssh configuration gives it. */
  private async isTargetHost(l: Lease, host: string): Promise<boolean> {
    if (host === l.target.host.toLowerCase()) return true
    if (!this.d.names) return false
    if (!l.names) l.names = this.d.names(l.target).catch(() => [])
    return (await l.names).includes(host)
  }
}

/** The lines of `ssh -G` this reads: a host name and a host key alias. */
export function readSshNames(text: string): string[] {
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^(hostname|hostkeyalias) (\S{1,253})$/.exec(line.trim())
    if (m && m[2] !== 'none') out.push(m[2].toLowerCase())
  }
  return out
}

/** `ssh -G`'s names for a target, by the ssh at `sshPath` with `env`
 *  (ssh-exec.ts sshEnv): its own configuration's answer, nothing reached. */
export function sshNames(execFileFn: (file: string, args: readonly string[], opts: { env: Record<string, string>; timeout: number; windowsHide: boolean }, cb: (err: Error | null, stdout: string) => void) => void, sshPath: () => string, env: () => Record<string, string>): (target: SshTarget) => Promise<string[]> {
  const kept = new Map<string, string[]>()
  return (t) => {
    const key = targetKey(t)
    const have = kept.get(key)
    if (have) return Promise.resolve(have)
    return new Promise<string[]>((resolve) => {
      try {
        execFileFn(sshPath(), ['-G', '-p', String(t.port), '-l', t.user, '--', t.host], { env: env(), timeout: NAMES_WAIT_MS, windowsHide: true }, (err, stdout) => {
          const names = err ? [] : readSshNames(String(stdout ?? ''))
          if (!err) kept.set(key, names)
          resolve(names)
        })
      } catch {
        resolve([])
      }
    })
  }
}

/** The configs' saved password for a target: each SSH config whose host,
 *  port and user are the target's and that keeps a password (`hasPassword`),
 *  read by `load` (the credential store) by its id. One password among them:
 *  it; none kept: key sign-in; different ones: none, and why. */
export function savedPasswordFor(configs: unknown, target: SshTarget, load: (configId: string) => string | null): SavedPassword {
  if (!Array.isArray(configs)) return { none: true }
  const found = new Set<string>()
  let unreadable = false
  for (const c of configs as Array<{ id?: unknown; sessionType?: unknown; sshConfig?: { host?: unknown; port?: unknown; username?: unknown; hasPassword?: unknown } }>) {
    const s = c && c.sessionType === 'ssh' ? c.sshConfig : undefined
    if (!s || typeof c.id !== 'string' || s.hasPassword !== true) continue
    if (s.host !== target.host || (s.port ?? 22) !== target.port || s.username !== target.user) continue
    const p = load(c.id)
    if (typeof p === 'string' && p !== '') found.add(p)
    else unreadable = true
  }
  if (found.size > 1) return { problem: ASKPASS_TEXT.differ }
  if (found.size === 1) return { password: [...found][0] }
  return unreadable ? { problem: ASKPASS_TEXT.unreadable } : { none: true }
}
