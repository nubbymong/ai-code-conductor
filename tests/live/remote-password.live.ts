/**
 * Password sign-in through the session helper (2.1.3-beta.26):
 * the app's own remote-helper code, under Node, against a real sshd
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
 * sign-in left on; a key with a passphrase: an automatic step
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
 * From 2.1.3-beta.30 (plan step L7.9, lane L7 part 2b's fix round, E10) it
 * runs on the `remote-helper-e2e-windows` job's windows-x64 leg too: the
 * Windows ssh client and the app's named pipe, the app's own Windows helper
 * as the askpass program, against the runner's own OpenSSH server's
 * password-only port (its `Match LocalPort` rule), as the hosts file's
 * standard account, each password read from the file the set-up names for
 * the account. There a key with a passphrase is the job's (its alias in
 * this computer's ssh config, on the key port), the device folder is read
 * over that port by the account's key, and the Terminal only tab's line is
 * cmd.exe's. On that leg it adds plan step L7.4's saved-password case for
 * the account whose name has a letter outside ASCII and the one whose name
 * has a space: Add, Check and Remove each sign in by the saved password,
 * released at ssh's own prompt, which names that user.
 *
 * What it cannot reach (each named in the job's comment): an app folder whose name has a letter outside
 * ASCII (given to ssh by its 8.3 short name, else by an owner-only copy of the
 * program; unit tested with cmd.exe's answer and the copy stood in), an OpenSSH
 * older than 8.4 (the runner has a newer one; off Windows the older askpass rule
 * is held on OpenSSH 8.2 by the askpass-older-ssh job, scripts/ci/askpass-older-ssh-probe.sh,
 * and unit tested; a Windows ssh older than 8.4 is the app's problem, Update ssh),
 * a host that offers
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
import { RemoteMachines, launchHash, scriptHostOf, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { execArgv, newNonce, nodeSshRunner, runScript, sshEnv, sshFailure, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteHelperCommands, remotePlainLaunchSpec } from '../../src/main/remote-helper/session'
import { plainTerminalOf } from '../../src/main/remote-helper'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { legOf, readWindowsAnswer, windowsCommand, windowsTools } from './host-tools'
import { makeWindowsBundle } from './windows-bundle'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the host's
 *  expected answers (tests/live/host-tools.ts). */
const LEG = legOf()
/** A Windows leg (plan step L7.9): the host is the runner's own OpenSSH server. */
const WINDOWS = LEG.os === 'Windows'
const TOOLS = windowsTools()
/** On a Windows leg: the accounts whose saved password is signed in by too (plan step L7.4). */
const SAVED_ROLES: readonly string[] = WINDOWS ? ['non-ascii-name', 'space-name'] : []
interface WindowsAccount { role: string; user: string; key: string; passwordFile: string | null }
/** On a Windows leg: the standard account (its key reads the device folder) and the saved-password accounts, with their passwords. */
let standard: WindowsAccount | undefined
const others = new Map<string, { user: string; password: string }>()
let sshProgram = 'ssh'
let dropBundle: (() => void) | undefined

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }
/** A mutation run's faults (lane L7 part 2b's second fix round, the recheck's
 *  MINOR 5), each `<fault>@<account role>`: empty except in a mutation run's
 *  own commit, undone by the next. `other-account-password`: the saved
 *  password of the other saved-password account is released under this
 *  one's name. */
const MUTANTS: ReadonlySet<string> = new Set<string>([])
note('mutants', [...MUTANTS])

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
const versionOn = (t: SshTarget) => runScript(runner, t, 'version', [newNonce(), machine.did, machines.installId(), machine.helper.folder, launchHash(machine)], { host: scriptHostOf(machine) })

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
// On a Windows leg the config names its remote OS (plan C12): Add offers a
// config only the helpers of the system it names (run 47619818077).
const config = () => [{ id: 'cfg-e2e-password', label: 'Password e2e', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user, hasPassword: true, ...(WINDOWS ? { remoteOs: 'windows' } : {}) } }]

const KNOWN_HOSTS = path.join(os.homedir(), '.ssh', 'known_hosts')
/** This account's ssh config, and the alias the unknown-key case adds to it on a Windows leg. */
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')
const UNKNOWN_KEY_ALIAS = 'aicc-unknown-key'

/** Whether the machine's device folder is in the password account's home: this
 *  account's own, or (the macOS job's throwaway account) read as that account. */
function deviceFolderThere(did: string): boolean {
  if (WINDOWS) {
    // Over the key port, by the account's own key, in the C1 wrapper.
    const a = standard!
    const dev = remoteHelperCommands(machine, 'rm0').store.replace(/\\store$/, '')
    if (!dev.endsWith(`\\${did}`)) throw new Error(`the device folder ${dev} does not name ${did}`)
    const c = windowsCommand(TOOLS.exists([dev]))
    const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { port: number }
    const r = spawnSync(sshProgram, ['-F', 'none', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'PreferredAuthentications=publickey', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=20', '-i', a.key, '-p', String(hosts.port), '-l', a.user, '--', target.host, c.command], { input: Buffer.alloc(0), timeout: 90_000, windowsHide: true })
    const err = Buffer.from(r.stderr ?? '')
    if (readWindowsAnswer(err, c.nonce).status !== 0) throw new Error(`the device folder of ${a.user} could not be read: ${err.toString('utf8').slice(0, 300)}`)
    return TOOLS.readExists(Buffer.from(r.stdout ?? '')).get(dev) === 'dir'
  }
  if (target.user === os.userInfo().username) return fs.existsSync(path.join(os.homedir(), '.aicc', did))
  const r = spawnSync('sudo', ['-n', '-H', '-u', target.user, 'sh', '-c', 'if [ -d "$HOME/.aicc/$1" ]; then echo THERE; else echo GONE; fi', 'sh', did], { encoding: 'utf8', timeout: 30_000 })
  const said = String(r.stdout).trim()
  if (said !== 'THERE' && said !== 'GONE') throw new Error(`the device folder of ${target.user} could not be read: ${String(r.stderr).slice(0, 300)}`)
  return said === 'THERE'
}
const ssh = () => sshProgram

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host: string; user: string; port: number; ssh?: string | null; accounts?: WindowsAccount[] }
  if (WINDOWS) {
    // The Windows hosts file (tests/live/windows-host-setup.ps1): its
    // accounts, each password in the file the set-up names for it.
    const accountOf = (role: string): WindowsAccount => {
      const a = (hosts.accounts ?? []).find((x) => x.role === role)
      if (!a || !a.passwordFile) throw new Error(`the Windows hosts file names no ${role} account with a password`)
      return a
    }
    standard = accountOf('standard')
    if (hosts.ssh) sshProgram = hosts.ssh
    for (const role of SAVED_ROLES) {
      const a = accountOf(role)
      const pw = fs.readFileSync(a.passwordFile!, 'utf8').replace(/\r?\n$/, '')
      if (pw.length < 16) throw new Error(`the ${role} account's password file holds no password of the run`)
      others.set(role, { user: a.user, password: pw })
    }
  }
  target = { host: hosts.host, port: Number(need('REMOTE_PASSWORD_PORT')), user: standard ? standard.user : process.env.REMOTE_PASSWORD_USER || hosts.user }
  ppTarget = { host: need('REMOTE_PASSPHRASE_HOST'), port: Number(hosts.port), user: standard ? standard.user : hosts.user }
  passphrase = fs.readFileSync(need('REMOTE_PASSPHRASE_FILE'), 'utf8').replace(/\r?\n$/, '')
  if (passphrase.length < 16) throw new Error('the passphrase file holds no passphrase of the run')
  // The unknown-host-key case reaches this machine as `localhost`, and the
  // device folder is read on this computer: the job's own runner only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s password sshd on 127.0.0.1 only')
  password = fs.readFileSync(standard ? standard.passwordFile! : need('REMOTE_PASSWORD_FILE'), 'utf8').replace(/\r?\n$/, '')
  if (password.length < 16) throw new Error('the password file holds no password of the run')
  saved = password
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper
  // by its row's id. On a Windows leg its bundle (the helper and its console
  // files) is made here from the job's helper build (./windows-bundle.ts).
  if (WINDOWS) {
    const bundle = await makeWindowsBundle(LEG.row.id, LEG.row, need('REMOTE_HELPER_BIN'))
    dropBundle = bundle.drop
    helper = bundle.helper
  } else {
    const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
    if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
    helper = bundled.helper
  }
  // As the app wires it: one `ssh -G` per machine for its names and whether a jump host reaches it (none here).
  const sshG = sshConfigReader(execFile as never, ssh, () => sshEnv(process.env))
  broker = new AskpassBroker({
    platform: process.platform,
    program: () => path.resolve(need('REMOTE_HELPER_BIN')),
    // The run's configs: this machine's, and one that names it `localhost` (the unknown host key case),
    // or on a Windows leg its alias (run 47624484088: refused here, no password session, nothing observed).
    // On a Windows leg also the saved-password accounts' configs (plan step L7.4).
    password: (t) => {
      if (typed || (t.host !== target.host && t.host !== 'localhost' && t.host !== UNKNOWN_KEY_ALIAS) || t.port !== target.port) return { none: true }
      if (t.user === target.user) return { password: saved }
      const found = [...others.entries()].find(([, o]) => o.user === t.user)
      if (!found) return { none: true }
      const swapped = MUTANTS.has(`other-account-password@${found[0]}`) ? [...others.values()].find((o) => o !== found[1]) : undefined
      return { password: (swapped ?? found[1]).password }
    },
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
  dropBundle?.()
  // Nothing of the run carries the password: no argv, no environment, no log line, no reading.
  const everything = JSON.stringify({ started, logs, readings, ends })
  const leaked = (password !== '' && everything.includes(password)) || (passphrase !== '' && everything.includes(passphrase)) || [...others.values()].some((o) => everything.includes(o.password))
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

describe('password sign-in through the session helper', () => {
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
    const spec = remotePlainLaunchSpec(machine, plainTerminalOf(id, {}), {}, WINDOWS ? undefined : '~', 100, 30)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log })
    let out = ''
    pty.onData((x) => { out += x })
    try {
      // On a Windows leg the account's ssh shell is cmd.exe (the image's DefaultShell is none).
      pty.write(WINDOWS ? 'echo PW1:%PROCESSOR_ARCHITECTURE%\r' : 'echo "PW1:$((6*7))"\r')
      await until('the shell to answer', () => out.includes(WINDOWS ? `PW1:${LEG.arch}` : 'PW1:42'))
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
    // in by key only, as before 2.1.3-beta.26 (BatchMode on, no askpass), so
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
    // On a Windows leg `localhost` reaches ::1 first, where the set-up's
    // sshd does not listen (run 47622189604: "Connection refused"), so the
    // name is an alias of this account's ssh config for the machine's
    // address, whose host key alias is on no known_hosts line, for this
    // case only; the config is put back as it was found.
    const unknown = WINDOWS ? UNKNOWN_KEY_ALIAS : 'localhost'
    const configAsFound = WINDOWS && fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
    if (WINDOWS) fs.appendFileSync(SSH_CONFIG, `\n# tests/live/remote-password.live.ts: a name of the machine whose host key is not known\nHost ${UNKNOWN_KEY_ALIAS}\n  HostName ${target.host}\n  HostKeyAlias ${UNKNOWN_KEY_ALIAS}\n`)
    try {
      const known = fs.readFileSync(KNOWN_HOSTS)
      const before = ends.length
      const r = await runScript(runner, { ...target, host: unknown }, 'version', [newNonce(), machine.did, machines.installId(), machine.helper.folder, launchHash(machine)], { host: scriptHostOf(machine) })
      note('unknown-key', { code: r.code, stderr: r.stderr.slice(0, 400) })
      expect(r.code).toBe(255)
      expect(r.stderr).toMatch(/Host key verification failed/)
      expect(ends.slice(before)).toEqual([{ host: unknown, released: false, refusedPrompts: 0, failed: false }])
      // It took the password path (no key could reach it): a known host key only, a first connection's included.
      expect(started[started.length - 1].args).toContain('StrictHostKeyChecking=yes')
      expect(started[started.length - 1].args).toContain('BatchMode=no')
      expect(fs.readFileSync(KNOWN_HOSTS).equals(known)).toBe(true)
    } finally {
      if (WINDOWS) {
        if (configAsFound) fs.writeFileSync(SSH_CONFIG, configAsFound)
        else fs.rmSync(SSH_CONFIG, { force: true })
      }
    }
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
      // sweep) takes the one answer, each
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
      // off; unit tested).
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

  // Plan step L7.4 (windows-x64 only): a saved password for an account whose
  // name has a letter outside ASCII, and for one whose name has a space. Each
  // is released only at ssh's own prompt, which names that user
  // (askpass.ts), so a name the prompt spells differently gets nothing.
  for (const role of SAVED_ROLES) {
    it(`a saved password for the ${role} account: Add, Check and Remove sign in by it, at ssh's own prompt for that user`, async () => {
      const o = others.get(role)!
      const configs = [{ id: `cfg-e2e-password-${role}`, label: `Password e2e ${role}`, sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: o.user, hasPassword: true, ...(WINDOWS ? { remoteOs: 'windows' } : {}) } }]
      const own = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => 0, log })
      const before = ends.length
      const q = await own.prepare(configs, configs[0].id)
      if (!q.ok) throw new Error(q.message)
      const r = await own.add(q.token)
      note(`saved-${role}-add`, r)
      expect(r.ok, JSON.stringify(r)).toBe(true)
      const m = own.list()[0]
      expect([m.host, m.port, m.user]).toEqual([target.host, target.port, o.user])
      expect(m.check.ok, m.check.detail).toBe(true)
      const checked = await own.check(m.did)
      note(`saved-${role}-check`, checked)
      expect(checked.ok, JSON.stringify(checked)).toBe(true)
      const removed = await own.remove(m.did)
      note(`saved-${role}-remove`, removed)
      expect(removed.ok, JSON.stringify(removed)).toBe(true)
      const mine = ends.slice(before)
      expect(mine.length).toBeGreaterThanOrEqual(3)
      for (const e of mine) expect(e).toEqual({ host: target.host, released: true, refusedPrompts: 0, failed: false })
    }, 240_000)
  }

  it('Remove takes it away: its device folder is gone', async () => {
    expect(deviceFolderThere(machine.did), 'the device folder Add made is not there before Remove').toBe(true)
    const r = await machines.remove(machine.did)
    note('remove', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    expect(deviceFolderThere(machine.did)).toBe(false)
  })
})
