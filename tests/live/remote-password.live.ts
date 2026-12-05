/**
 * Password sign-in through the session helper (2.1.3-beta.26, planning
 * #487): the app's own remote-helper code, under Node, against a real sshd
 * over real ssh, that takes a password and no key, with the app's askpass
 * (src/main/remote-helper/askpass.ts, and the helper's askpass mode,
 * helper/src/askpass.rs, as SSH_ASKPASS).
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, after
 * the device, review and paste checks, and (plan 2.1.3-beta.30, step L7.9)
 * the `remote-helper-e2e-macos` job's macos-arm64 entry, after its app
 * machine check, the direct proof of the app's askpass on macOS (step L4.1).
 * Here the askpass broker is given the password itself, in place of the
 * app's store; the app's read of a saved password from the macOS Keychain is
 * proved by that app machine check (tests/e2e/remote-app-machine.spec.ts, its
 * saved password case, read back by the app's next start through a keychain
 * of the run's; lane L7 part 2c). It uses a second localhost sshd on the
 * runner, on its own port, with password sign-in on and key sign-in off,
 * its host key known here (ssh-keyscan) and the account's password a random
 * one of the run's, in a file only the account reads. It is not part of any
 * other suite (vitest.config.ts does not include tests/live), and it fails,
 * never skips, when what it needs is not given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-password.live.ts --retry=0
 *
 * What it takes, from the environment:
 *   REMOTE_HELPER_HOSTS     the job's hosts file ({ "host": "127.0.0.1", "user": ..., "port": ... });
 *                           its host and user, with REMOTE_PASSWORD_PORT
 *   REMOTE_PASSWORD_PORT    the password sshd's port
 *   REMOTE_PASSWORD_USER    the account the password sshd signs in, when not the hosts
 *                           file's (optional): the macOS job's throwaway one, since the
 *                           runner's own account holds a secure token there and its
 *                           password is not set without the old one. Its device folder
 *                           is then read as that account (sudo -n -H -u)
 *   REMOTE_PASSWORD_FILE    a file holding the account's password (0600); the
 *                           password is read from it here and is never in an
 *                           argument, a variable, a log line or a reading
 *   REMOTE_HELPER_BIN       the leg's own helper (its row's build: the static Linux one, or
 *                           the Mac one signed ad hoc): the program ssh runs as its
 *                           askpass, and the helper Add installs
 *   REMOTE_HELPER_MANIFEST  its manifest, as for the installer
 *   REMOTE_PASSPHRASE_HOST  an ~/.ssh/config alias of the key sshd that offers one key only,
 *                           a key with a passphrase (the job makes both)
 *   REMOTE_PASSPHRASE_FILE  a file holding that key's passphrase (0600), read
 *                           here as the password file is
 *   REMOTE_HELPER_OUT       a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                           the leg (2.1.3-beta.29): its row of the helper table and
 *                           the host's expected answers (tests/live/host-tools.ts);
 *                           in CI each is given, on a host line none is needed for
 *                           Linux x86-64
 *
 * In order: the control (a key-only ssh to that port is refused, so what
 * follows signs in by password); Add, through the Add list's own rule (the
 * config offered), each ssh of it given the password once, at ssh's own
 * prompt, with BatchMode off, one password prompt and a known host key
 * only; Check; a Terminal only tab held by the helper, typed into and
 * answered, its bridge's ssh signed in the same way; a wrong password:
 * Check says the machine did not take it, and an automatic ssh, within the
 * asking window that Check opened and again past it, signs in by key only
 * (BatchMode on, no askpass, so nothing is asked and no password goes) and
 * says why; the next Check tries it again, and the right one signs in; a
 * name of the machine whose host key is not known here: no
 * password released and known_hosts unchanged; a password the user types
 * for a config that keeps none (the dialog stood in for): an automatic step
 * asks nothing; Check asks once for all its ssh with Keep unticked, each of
 * them keeping the user's own sign-in methods with keyboard-interactive off,
 * and past that window an automatic step asks nothing again; with Keep a
 * later automatic step signs in with it and asks nothing, its password
 * sign-in left on (the recheck of planning #487, F1, F2 and F3); a key with a passphrase: an automatic step
 * asks nothing and its key sign-in fails, the user's press asks for that
 * key's passphrase and the ssh signs in with it, and without Keep the next
 * automatic step asks nothing again; Remove. The password and the passphrase
 * are in no argument and no environment variable of any ssh started, and in
 * no log line. Each step, passed or failed, leaves the next the state it
 * expects (afterEach): the right password saved, no typed one, no answer
 * for the dialog, no tab, nothing held back for the machine and no asking
 * window open, so one red step cannot turn the next red (the first
 * dispatch's Remove failed on the wrong password a red step left saved).
 *
 * What it cannot reach (each named in the job's comment): the Windows ssh
 * client and the app's named pipe (the CI runners are Linux and macOS: the unit tests
 * hold the pipe's server; the helper's Windows askpass is compiled and unit
 * tested by the Helper job), an app folder whose name has a letter outside
 * ASCII (given to ssh by its 8.3 short name; unit tested with cmd.exe's
 * answer stood in), an OpenSSH older than 8.4 (the runner has a newer one;
 * key sign-in as before, unit tested), a host that offers
 * keyboard-interactive sign-in only (refused by the argv: password and key
 * only), and the app's dialog itself (the check answers in its place). Not
 * run over this sshd: an SSH Persistent tab's detach and re-attach, and a
 * Claude Code tab. Each starts its ssh through the same two calls the
 * Terminal only tab here does (runScript and openScriptStream, each given
 * its sign-in per ssh, whatever the tab), and the device and paste checks
 * run those tabs over the key sshd; what differs per tab kind is above the
 * ssh, not in its sign-in.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { execFile, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { AskpassBroker, ASKING_WINDOW_MS, ASKPASS_TEXT, sshConfigReader } from '../../src/main/remote-helper/askpass'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { execArgv, newNonce, nodeSshRunner, runScript, sshEnv, sshFailure, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remotePlainLaunchSpec } from '../../src/main/remote-helper/session'
import { plainTerminalOf } from '../../src/main/remote-helper'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { legOf } from './host-tools'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the host's
 *  expected answers (tests/live/host-tools.ts). */
const LEG = legOf()

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }

let target: SshTarget
let helper: BundledHostHelper
/** The password the account signs in with, read from its file; never written anywhere. */
let password = ''
/** What the saved config keeps now (a wrong one for the refused case). */
let saved = ''
let inUse = 0
const logs: string[] = []
const log = (m: string) => { logs.push(m) }
/** Each ssh the app started: its argv and environment. */
const started: Array<{ args: string[]; env: Record<string, string> }> = []
/** Each ssh's end, as the askpass server saw it. */
const ends: Array<{ host: string; released: boolean; refusedPrompts: number; failed: boolean }> = []
let broker: AskpassBroker
let runner: SshRunner
let machines: RemoteMachines
let machine: RemoteMachineRecord
/** The key with a passphrase's machine: the job's ~/.ssh/config alias of the key sshd. */
let ppTarget: SshTarget
/** That key's passphrase, read from its file; never written anywhere. */
let passphrase = ''
/** While true, no config keeps a password for the password sshd (a password the user types). */
let typed = false
/** The stand-in for the app's dialog: each question it was asked, and what the user answers. */
const asked: Array<{ kind: string; subject: string; firstConnection: boolean }> = []
let reply: () => { answer: string; keep: boolean } | null = () => null
/** Added to the clock the askpass server reads: past ASKING_WINDOW_MS, a step is automatic again. */
let skew = 0
/** One exec of the helper's version on a machine, as the app's automatic steps run one. */
const versionOn = (t: SshTarget) => runScript(runner, t, 'version', [newNonce(), machine.did, machines.installId(), machine.helper.folder, machine.helper.sha256])

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

async function until(what: string, ok: () => boolean, ms = 30_000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}

/** The saved config the Add list and the password sign-in read (its password in the "credential store" here: `saved`). */
const config = () => [{ id: 'cfg-e2e-password', label: 'Password e2e', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user, hasPassword: true } }]

const KNOWN_HOSTS = path.join(os.homedir(), '.ssh', 'known_hosts')

/** Whether the machine's device folder is in the password account's home: this
 *  account's own, or (the macOS job's throwaway account) read as that account. */
function deviceFolderThere(did: string): boolean {
  if (target.user === os.userInfo().username) return fs.existsSync(path.join(os.homedir(), '.aicc', did))
  const r = spawnSync('sudo', ['-n', '-H', '-u', target.user, 'sh', '-c', 'if [ -d "$HOME/.aicc/$1" ]; then echo THERE; else echo GONE; fi', 'sh', did], { encoding: 'utf8', timeout: 30_000 })
  const said = String(r.stdout).trim()
  if (said !== 'THERE' && said !== 'GONE') throw new Error(`the device folder of ${target.user} could not be read: ${String(r.stderr).slice(0, 300)}`)
  return said === 'THERE'
}
const ssh = () => 'ssh'

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host: string; user: string; port: number }
  target = { host: hosts.host, port: Number(need('REMOTE_PASSWORD_PORT')), user: process.env.REMOTE_PASSWORD_USER || hosts.user }
  ppTarget = { host: need('REMOTE_PASSPHRASE_HOST'), port: Number(hosts.port), user: hosts.user }
  passphrase = fs.readFileSync(need('REMOTE_PASSPHRASE_FILE'), 'utf8').replace(/\r?\n$/, '')
  if (passphrase.length < 16) throw new Error('the passphrase file holds no passphrase of the run')
  // The unknown-host-key case reaches this machine as `localhost`, and the
  // device folder is read on this computer: the job's own runner only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s password sshd on 127.0.0.1 only')
  password = fs.readFileSync(need('REMOTE_PASSWORD_FILE'), 'utf8').replace(/\r?\n$/, '')
  if (password.length < 16) throw new Error('the password file holds no password of the run')
  saved = password
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id.
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  // As the app wires it: one `ssh -G` per machine for its names and whether a jump host reaches it (none here).
  const sshG = sshConfigReader(execFile as never, ssh, () => sshEnv(process.env))
  broker = new AskpassBroker({
    platform: process.platform,
    program: () => path.resolve(need('REMOTE_HELPER_BIN')),
    // The run's configs: this machine's, and one that names it `localhost` (the unknown host key case).
    password: (t) => (!typed && (t.host === target.host || t.host === 'localhost') && t.port === target.port && t.user === target.user ? { password: saved } : { none: true }),
    ask: async (q) => { asked.push({ kind: q.kind, subject: q.subject, firstConnection: q.firstConnection }); return reply() },
    now: () => Date.now() + skew,
    names: sshG.names,
    jump: sshG.jump,
    log,
    observe: (e) => { ends.push({ host: e.target.host, released: e.released, refusedPrompts: e.refusedPrompts, failed: e.failed }) },
  })
  const base = nodeSshRunner(ssh, () => process.env, broker)
  runner = {
    ...base,
    spawn: (file, args, opts) => {
      started.push({ args: [...args], env: { ...((opts as { env?: Record<string, string> }).env ?? {}) } })
      return base.spawn(file, args, opts)
    },
  }
  broker.noteVersion(await runner.version())
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log })
})

afterAll(async () => {
  await broker?.close()
  // Nothing of the run carries the password: no argv, no environment, no log line, no reading.
  const everything = JSON.stringify({ started, logs, readings, ends })
  const leaked = (password !== '' && everything.includes(password)) || (passphrase !== '' && everything.includes(passphrase))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'password-readings.json'), leaked ? '{"leaked":true}' : JSON.stringify({ readings, logs, ends, starts: started.length }, null, 2))
  }
  if (leaked) throw new Error('the password or the passphrase was found in an argv, an environment, a log line or a reading')
})

// What each step leaves the next, passed or failed: the right password
// saved, no typed one, no answer for the dialog, no tab; the user's press
// (retry) so nothing of the machine is held back, then the clock past the
// asking window that press opened, so no step starts with the user at it.
afterEach(() => {
  saved = password
  typed = false
  reply = () => null
  inUse = 0
  if (target) broker?.retry(target)
  skew += ASKING_WINDOW_MS + 1
})

describe('password sign-in through the session helper (planning #487)', () => {
  it('the control: that port refuses a key-only ssh, so what follows signs in by password', () => {
    const r = spawnSync('ssh', execArgv(target, { version: null }, 'echo AICC-KEY-ONLY'), { env: sshEnv(process.env), timeout: 30_000, input: Buffer.alloc(0) })
    note('control', { status: r.status, stderr: String(r.stderr).slice(0, 400) })
    expect(r.status).toBe(255)
    expect(String(r.stderr)).toMatch(/Permission denied/)
    expect(String(r.stdout)).not.toContain('AICC-KEY-ONLY')
  })

  it('Add: the config is offered, and every ssh of it gets the password once, at its own prompt, with a known host key only', async () => {
    expect(broker.problem()).toBeNull()
    const [c] = machines.candidates(config())
    expect(c).toMatchObject({ configId: 'cfg-e2e-password', addable: true })
    const q = await machines.prepare(config(), 'cfg-e2e-password')
    if (!q.ok) throw new Error(q.message)
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = machines.list()[0]
    expect([machine.host, machine.port, machine.user]).toEqual([target.host, target.port, target.user])
    expect(machine.check.ok).toBe(true)
    expect(started.length).toBeGreaterThanOrEqual(3)
    expect(ends.length).toBe(started.length)
    for (const e of ends) expect(e).toEqual({ host: target.host, released: true, refusedPrompts: 0, failed: false })
    for (const s of started) {
      expect(s.args).toContain('BatchMode=no')
      expect(s.args).toContain('NumberOfPasswordPrompts=1')
      expect(s.args).toContain('StrictHostKeyChecking=yes')
      expect(s.args).not.toContain('BatchMode=yes')
      expect(s.env.SSH_ASKPASS).toBe(path.resolve(need('REMOTE_HELPER_BIN')))
      expect(s.env.SSH_ASKPASS_REQUIRE).toBe('force')
    }
  })

  it('Check, the same way', async () => {
    const before = ends.length
    const r = await machines.check(machine.did)
    note('check', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    expect(ends.length).toBeGreaterThan(before)
    for (const e of ends.slice(before)) expect(e.released && !e.failed).toBe(true)
  })

  it('a Terminal only tab: held by the helper, typed into and answered, its bridge signed in by password', async () => {
    const id = 'e2e-password-plain'
    const before = ends.length
    const spec = remotePlainLaunchSpec(machine, plainTerminalOf(id, {}), {}, '~', 100, 30)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log })
    let out = ''
    pty.onData((x) => { out += x })
    try {
      pty.write('echo "PW1:$((6*7))"\r')
      await until('the shell to answer', () => out.includes('PW1:42'))
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'password-plain.txt'), out) }
    }
    // The start's execs and the bridge: each given the password.
    expect(ends.length).toBeGreaterThan(before)
    for (const e of ends.slice(before)) expect(e.released && !e.failed).toBe(true)
  })

  it('a wrong password: Check says the machine did not take it; an automatic ssh, within the asking window that Check opened and past it, signs in by key only, asks nothing and says why; the next Check tries it again, and the right one signs in', async () => {
    asked.length = 0
    saved = `${password}-wrong`
    const first = await machines.check(machine.did)
    note('wrong-check', first)
    expect(first.ok).toBe(false)
    expect(String((first as { message?: string }).message)).toContain(ASKPASS_TEXT.passwordRefused)
    expect(ends[ends.length - 1]).toEqual({ host: target.host, released: true, refusedPrompts: 0, failed: true })
    // An automatic step (here an exec of the helper's version): its ssh signs
    // in by key only, as before planning #487 (BatchMode on, no askpass), so
    // nothing is asked and no password try is made; this sshd takes no key,
    // and the words say why.
    const keyOnlyStep = async (id: string, when: string) => {
      const count = started.length
      const endsBefore = ends.length
      const auto = await versionOn(target)
      note(`wrong-automatic-${id}`, { code: auto.code, failure: sshFailure(auto) })
      expect(started.length, when).toBe(count + 1)
      const s = started[started.length - 1]
      expect(s.args, when).toContain('BatchMode=yes')
      expect(s.args, when).not.toContain('BatchMode=no')
      expect(s.env.SSH_ASKPASS, when).toBeUndefined()
      expect(s.env.SSH_ASKPASS_REQUIRE, when).toBeUndefined()
      // No askpass at all: the server saw no ssh of it end.
      expect(ends.length, when).toBe(endsBefore)
      expect(asked, when).toEqual([])
      expect(auto.code, when).toBe(255)
      expect(sshFailure(auto), when).toBe(ASKPASS_TEXT.notSent(ASKPASS_TEXT.refusedBefore))
    }
    // Within the asking window the Check opened (the first dispatch's red step), then past it.
    await keyOnlyStep('within', 'within the asking window the Check opened')
    skew += ASKING_WINDOW_MS + 1
    await keyOnlyStep('past', 'past that window')
    // The user's own press tries it again: sent once more, and refused.
    const again = await machines.check(machine.did)
    note('wrong-check-again', again)
    expect(again.ok).toBe(false)
    expect(String((again as { message?: string }).message)).toContain(ASKPASS_TEXT.passwordRefused)
    expect(ends[ends.length - 1]).toEqual({ host: target.host, released: true, refusedPrompts: 0, failed: true })
    saved = password
    const right = await machines.check(machine.did)
    note('right-check', right)
    expect(right.ok, JSON.stringify(right)).toBe(true)
    expect(asked).toEqual([])
  })

  it('a name of the machine whose host key is not known here: refused before sign-in, no password released, known_hosts unchanged', async () => {
    const known = fs.readFileSync(KNOWN_HOSTS)
    const before = ends.length
    const r = await runScript(runner, { ...target, host: 'localhost' }, 'version', [newNonce(), machine.did, machines.installId(), machine.helper.folder, machine.helper.sha256])
    note('unknown-key', { code: r.code, stderr: r.stderr.slice(0, 400) })
    expect(r.code).toBe(255)
    expect(r.stderr).toMatch(/Host key verification failed/)
    expect(ends.slice(before)).toEqual([{ host: 'localhost', released: false, refusedPrompts: 0, failed: false }])
    // It took the password path (no key could reach it): a known host key only, a first connection's included.
    expect(started[started.length - 1].args).toContain('StrictHostKeyChecking=yes')
    expect(started[started.length - 1].args).toContain('BatchMode=no')
    expect(fs.readFileSync(KNOWN_HOSTS).equals(known)).toBe(true)
  })

  it('a password the user types, for a config that keeps none: an automatic step asks nothing; Check asks once for all its ssh without Keep; with Keep a later automatic step signs in with it', async () => {
    typed = true
    try {
      asked.length = 0
      skew += ASKING_WINDOW_MS + 1
      const before = await versionOn(target)
      note('typed-automatic', { code: before.code, failure: sshFailure(before) })
      expect(asked).toEqual([])
      expect(before.code).toBe(255)
      // Keep unticked: every ssh of the Check (probe, version, self-test,
      // sweep) takes the one answer (the recheck of planning #487, F2), each
      // keeping the user's own sign-in methods, keyboard-interactive off (F3).
      reply = () => ({ answer: password, keep: false })
      const from = started.length
      const once = await machines.check(machine.did)
      const ofCheck = started.slice(from)
      note('typed-check-unkept', { ok: once.ok, asked, ssh: ofCheck.length })
      expect(once.ok).toBe(true)
      expect(ofCheck.length).toBeGreaterThan(2)
      expect(asked).toEqual([{ kind: 'password', subject: `${target.user}@${target.host}`, firstConnection: false }])
      for (const s of ofCheck) {
        expect(s.args).toContain('KbdInteractiveAuthentication=no')
        expect(s.args.some((a) => a.startsWith('PreferredAuthentications='))).toBe(false)
      }
      // Past its window nothing of it is held: an automatic step asks nothing and is refused.
      skew += ASKING_WINDOW_MS + 1
      const gone = await versionOn(target)
      note('typed-after-window', { code: gone.code, failure: sshFailure(gone) })
      expect(gone.code).toBe(255)
      expect(asked).toHaveLength(1)
      reply = () => ({ answer: password, keep: true })
      const check = await machines.check(machine.did)
      note('typed-check', { ok: check.ok, asked })
      expect(check.ok).toBe(true)
      expect(asked).toHaveLength(2)
      expect(asked[1]).toEqual({ kind: 'password', subject: `${target.user}@${target.host}`, firstConnection: false })
      skew += ASKING_WINDOW_MS + 1
      const later = await versionOn(target)
      note('typed-later', { code: later.code, failure: sshFailure(later) })
      expect(later.code).not.toBe(255)
      expect(asked).toHaveLength(2)
      // The held answer can answer its password prompt, so that ssh keeps
      // password sign-in on (an ssh no password answer can come to turns it
      // off: the recheck of planning #487, F1; unit tested).
      const last = started[started.length - 1]
      expect(last.args).toContain('BatchMode=no')
      expect(last.args).not.toContain('PasswordAuthentication=no')
    } finally {
      typed = false
      reply = () => null
    }
  })

  it('a key with a passphrase: an automatic step asks nothing and its key sign-in fails; the user\'s press asks for that key\'s passphrase and the ssh signs in with it; without Keep the next automatic step asks nothing', async () => {
    asked.length = 0
    skew += ASKING_WINDOW_MS + 1
    const auto = await versionOn(ppTarget)
    note('passphrase-automatic', { code: auto.code, failure: sshFailure(auto) })
    expect(auto.code).toBe(255)
    expect(asked).toEqual([])
    expect(started[started.length - 1].args).toContain('BatchMode=yes')
    expect(started[started.length - 1].env.SSH_ASKPASS).toBeUndefined()
    // The user's press (Check's own retry), then its ssh.
    broker.retry(ppTarget)
    reply = () => ({ answer: passphrase, keep: false })
    try {
      const pressed = await versionOn(ppTarget)
      note('passphrase-pressed', { code: pressed.code, failure: sshFailure(pressed), asked })
      expect(pressed.code).not.toBe(255)
      expect(asked).toHaveLength(1)
      expect(asked[0].kind).toBe('passphrase')
      expect(asked[0].subject).toContain('passphrase-key')
      expect(started[started.length - 1].env.SSH_ASKPASS).toBe(path.resolve(need('REMOTE_HELPER_BIN')))
      expect(started[started.length - 1].args).toContain('BatchMode=no')
    } finally {
      reply = () => null
    }
    skew += ASKING_WINDOW_MS + 1
    const again = await versionOn(ppTarget)
    expect(again.code).toBe(255)
    expect(asked).toHaveLength(1)
  })

  it('Remove takes it away: its device folder is gone', async () => {
    expect(deviceFolderThere(machine.did), 'the device folder Add made is not there before Remove').toBe(true)
    const r = await machines.remove(machine.did)
    note('remove', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    expect(deviceFolderThere(machine.did)).toBe(false)
  })
})
