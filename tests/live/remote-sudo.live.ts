/**
 * Sudo in a post-connect command, and a Terminal only tab in a container,
 * through the session helper (2.1.3-beta.26; ADR-030 parity
 * row Containers and sudo; 2.1.3-beta.39: the container tab runs through the
 * helper placed in the container): the app's own remote-helper code, under Node,
 * against the CI runner's key sshd over real ssh, with the real sudo and the
 * real helper (its asker mode, helper/src/sudo.rs, as sudo's askpass) and a
 * real container.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, after
 * the password check. Its provisioning step gives the runner's account a
 * random password of the run's (masked, set through chpasswd's standard
 * input, kept in a 0600 file whose path, never the password, is given here),
 * adds a sudoers rule after the runner's own that asks that password for
 * docker and for nothing else, and starts a small container holding a
 * marker file. It is not part of any other suite (vitest.config.ts does not
 * include tests/live), and it fails, never skips, when what it needs is not
 * given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-sudo.live.ts --retry=0
 *
 * What it takes, from the environment:
 *   REMOTE_HELPER_HOSTS     the job's hosts file ({ "host": "127.0.0.1", "user": ..., "port": ... })
 *   REMOTE_HELPER_BIN       the static Linux helper, which Add installs
 *   REMOTE_HELPER_MANIFEST  its manifest, as for the installer
 *   REMOTE_SUDO_FILE        a file holding the account's password (0600); read
 *                           here, and never in an argument, a variable, a log
 *                           line, a reading or what a tab shows
 *   REMOTE_SUDO_CONTAINER   the running container's name
 *   REMOTE_HELPER_OUT       a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                           the leg (2.1.3-beta.29): its row of the helper table and
 *                           the host's expected answers (tests/live/host-tools.ts);
 *                           in CI each is given, on a host line none is needed for
 *                           Linux x86-64
 *
 * In order: the control (sudo asks a password for docker and for nothing
 * else, and the container is up); Add and Check; a Terminal only tab whose
 * post-connect command runs sudo: answered once through the helper with the
 * saved password, nothing typed or shown, and the shell after it holds no
 * sudo function and none of the variables; a Terminal only tab in that
 * container, through the session helper placed in it, at its marker file,
 * ended with its shell, the helper's folder gone from the container after
 * it (the runner's account is in the docker group, so the engine is run by
 * the account itself); the same tab with the account kept from the engine
 * (the socket's mode taken away, restored in a finally), so the engine runs
 * under sudo with the saved sudo password read through: its ticket made by
 * `sudo -S -v` is the one every later `sudo -n` of the same shell finds, the
 * tab reads its marker, and the helper's folder goes; a wrong saved password:
 * sudo's first try is answered with it, its next is declined and asked in
 * the terminal (sudo's prompt, written there by the asker),
 * where the right one is typed, never shown, and the command runs;
 * a second sudo that asks again (after sudo -k): declined and asked in the
 * terminal the same way; a CLI tab's wrapper (a stand-in CLI): sudo
 * answered before it starts, and the CLI given none of it; Remove.
 *
 * The live check (the dispatch at 540a87d45, on a runner of
 * ubuntu-26.04, whose sudo is sudo-rs): the prompt the asker writes in the
 * terminal is the one sudo gave it, which differs by sudo (PROMPT reads
 * either: `[sudo] password for <user>: `, `[sudo: authenticate] Password: `),
 * and the command's `sudo -k` runs as typed (sudo-rs refuses it beside `-A`;
 * session.ts SUDO_ASKS_NOTHING). The control step notes which sudo the
 * runner has. Each step leaves no tab open and no sudo time stamp of the
 * account's behind it, passed or not (afterEach), so a red step cannot turn
 * the next one red.
 *
 * What it cannot reach (each named in the job's comment): a macOS or a
 * Windows machine (the runner is Linux; the helper's asker mode is unit
 * tested on each OS by the Helper job, helper/tests/sudo.rs), podman (the
 * runner has docker; the entry differs by its first word only, unit tested),
 * zsh, dash and other sh-family login shells (the account's is bash; the
 * wrappers' text runs on each in post-connect-sh.test.ts), a real Claude
 * Code or Codex after the command (a stand-in CLI here; a CLI tab's window
 * closing at its first hook event or status line is unit tested), a sudo
 * that takes no askpass (sudo.conf's own `Path askpass`), the shapes that
 * ask in the terminal by design (a sudo inside a script or called by its
 * full path beside one called by name, su, doas), and a config whose
 * command calls no sudo by name, which keeps the usual SSH path (its route
 * is unit tested: route-post-connect-cli.test.ts, route-plain-terminal.test.ts).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { execArgv, nodeSshRunner, sshEnv, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteHelperCommands, remoteLaunchSpec, remoteSessionId } from '../../src/main/remote-helper/session'
import { plainTerminalLaunchOf, sudoAnswerOf, sudoLaunchOf } from '../../src/main/remote-helper'
import { openContainer } from '../../src/main/remote-helper/container'
import { SUDO_STDIN_HEAD } from '../../src/main/remote-helper/host-scripts'
import type { ContainerEntry } from '../../src/shared/container-entries'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { legOf } from './host-tools'
import type { SSHOptions } from '../../src/main/ssh-options'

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
let box = ''
/** The mode of the engine's socket while a step has taken the account's own reach away (restored by that step's finally, and by afterAll if a step died first). */
let socketMode: string | null = null
const SOCKET = '/var/run/docker.sock'
/** The account's password, read from its file; never written anywhere. */
let password = ''
let inUse = 0
const logs: string[] = []
const log = (m: string) => { logs.push(m) }
/** What every tab showed, for the readings and the leak check. */
const shown: Record<string, string> = {}
let runner: SshRunner
let machines: RemoteMachines
let machine: RemoteMachineRecord

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

async function until(what: string, ok: () => boolean, ms = 60_000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}

/** sudo's password prompt, as the asker writes it in the terminal: the one
 *  sudo gave it, which differs by sudo. `[sudo] password for <user>: ` is the
 *  original sudo's; `[sudo: authenticate] Password: ` is sudo-rs's (Ubuntu's
 *  sudo from 25.10: the dispatch at 540a87d45 ran on ubuntu-26.04, where the
 *  wrong-password step timed out waiting for the first while the tab showed
 *  the second). */
const PROMPT = /\[sudo\b[^\]\r\n]*\] password/i
/** How many of sudo's prompts `text` holds. */
const prompts = (text: string): number => (text.match(new RegExp(PROMPT.source, 'gi')) ?? []).length

/** A line of this file's own before the command's output: the rc file's line is dropped. */
const OWN = 'AICC-SUDO-E2E-OUTPUT'
function sshRun(command: string): { code: number | null; out: string } {
  const r = spawnSync('ssh', execArgv(target, { version: null }, `echo ${OWN}; ${command}`), { input: Buffer.alloc(0), env: sshEnv(process.env), timeout: 60_000 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '' }
}

/** `command` on the machine under sudo with the account's password read through its standard input (the first line: sudo -S), never an argument or a variable. */
function sudoRun(command: string): { code: number | null; out: string } {
  const r = spawnSync('ssh', execArgv(target, { version: null }, `echo ${OWN}; sudo -S -k -p '' ${command}`), { input: Buffer.from(`${password}\n`, 'utf8'), env: sshEnv(process.env), timeout: 60_000 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '' }
}

/** Every tab a step opened and has not closed yet (afterEach closes them). */
const open = new Set<RemoteHelperPty>()

/** A Terminal only tab through the helper, made by the app's own function
 *  (../../src/main/remote-helper plainTerminalLaunchOf, which plainTerminalPty
 *  starts every such tab with): its command and its container's entry, its
 *  sudo answer, its launch. A copy of that
 *  composition here would pass whatever the app's own did. */
function plainTab(id: string, ssh: Pick<SSHOptions, 'postCommand' | 'runtime' | 'sudoPassword'>) {
  const { sudo, spec } = plainTerminalLaunchOf(id, { ...ssh, remotePath: '~' }, machine, {}, 120, 30)
  const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', programName: 'its login shell', ...(sudo ? { sudo } : {}), log })
  open.add(pty)
  shown[id] = ''
  pty.onData((x) => { shown[id] += x })
  return { pty, spec, sudo, out: () => shown[id] }
}

/** The rc file's line: the job's rc step makes it the first line of the
 *  account's rc file (ci.yml, "Give the account rc files as a real one
 *  has"), so every shell that reads that file prints it as it starts. */
const RC_LINE = `rc file: hello from ${LEG.rcFile}`

/**
 * Whether the shell after a Terminal only tab's post-connect command is up
 * and waiting for a line, in what the tab showed (`text`): the rc file's
 * line after `mark` (the command's own last output), then that shell's
 * prompt at the end. Only that shell prints the line there: the login shell
 * printed it before the command, and POST_CONNECT_WRAPPER
 * (src/main/remote-helper/session.ts) starts the shell after (`exec "$0"
 * -i`, which reads the rc file) only once the command has returned. A line
 * for that shell is typed only then. Typed while the command's sudo still
 * runs its program, it is read by sudo, which runs the program on a
 * terminal of its own (use_pty: sudo-rs's default, and sudo's from 1.9.14)
 * and hands it what is typed, so a program that reads none (docker ps)
 * ends with the line, as in any terminal: run 47729342473, where the line
 * typed at BOX was echoed by that terminal and never run.
 */
function shellAfterUp(text: string, mark: string): boolean {
  const at = text.indexOf(mark)
  const rc = at < 0 ? -1 : text.indexOf(RC_LINE, at + mark.length)
  return rc >= 0 && /[$#] $/.test(text.slice(rc + RC_LINE.length))
}

/** Types `line` every 3 s until `ok`: a line typed while the container's
 *  engine starts may be read by it, not by the shell it is meant for. */
async function typeUntil(pty: RemoteHelperPty, line: string, what: string, ok: () => boolean, ms = 60_000): Promise<void> {
  const start = Date.now()
  let sent = 0
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    if (Date.now() - sent >= 3000) { pty.write(line); sent = Date.now() }
    await new Promise((r) => setTimeout(r, 50))
  }
}

async function closeTab(pty: RemoteHelperPty): Promise<void> {
  open.delete(pty)
  pty.kill()
  await pty.ended
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host: string; user: string; port: number }
  target = { host: hosts.host, port: Number(hosts.port ?? 22), user: hosts.user }
  // Its sudo rule and its container are the job's own: the job's runner only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
  password = fs.readFileSync(need('REMOTE_SUDO_FILE'), 'utf8').replace(/\r?\n$/, '')
  if (password.length < 16) throw new Error('the password file holds no password of the run')
  box = need('REMOTE_SUDO_CONTAINER')
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id.
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  runner = nodeSshRunner(() => 'ssh', () => process.env)
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log })
})

afterAll(() => {
  // A step that died between taking the account's reach to the engine away and its finally leaves the socket as it was found.
  if (socketMode !== null && target) { sshRun(`sudo -n chmod ${socketMode} ${SOCKET}`); socketMode = null }
  // Nothing of the run carries the password: no log line, no reading, nothing a tab showed.
  const everything = JSON.stringify({ logs, readings, shown })
  const leaked = password !== '' && everything.includes(password)
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'sudo-readings.json'), leaked ? '{"leaked":true}' : JSON.stringify({ readings, logs, shown }, null, 2))
  }
  if (leaked) throw new Error('the password was found in a log line, a reading or what a tab showed')
})

// Whatever a step did, passed or not, the next
// starts from the same place: no tab of its left open, no machine counted in
// use, and no sudo time stamp of the account's (`sudo -K`, which asks for
// nothing), so the next step's sudo asks afresh.
let stepsEnded = 0
afterEach(async () => {
  for (const pty of [...open]) await closeTab(pty)
  inUse = 0
  if (!target) return
  note(`after-step-${++stepsEnded}`, sshRun('sudo -K; echo "TIME-STAMPS-REMOVED:$?"'))
})

describe('sudo and containers through the session helper', () => {
  it('the control: sudo asks a password for docker and for nothing else, and the container is up', () => {
    const r = sshRun(`sudo -k; sudo -n docker ps >/dev/null 2>&1; echo "DOCKER:$?"; sudo -n true; echo "OTHER:$?"; docker exec ${box} cat /aicc-e2e-mark; echo; echo "WHICH-SUDO:$(sudo -V 2>&1 | head -n 1)"`)
    note('control', r)
    expect(r.out).toContain('DOCKER:1')
    expect(r.out).toContain('OTHER:0')
    expect(r.out).toContain('inside-the-box')
  })

  it('Add and Check the machine', async () => {
    const configs = [{ id: 'e2e-sudo', label: 'Sudo e2e', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }]
    const q = await machines.prepare(configs, 'e2e-sudo')
    if (!q.ok) throw new Error(q.message)
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = machines.list()[0]
    expect(machine.check.ok, machine.check.detail).toBe(true)
    expect(machine.shellIsSh).toBe(true)
  })

  it('a Terminal only tab whose post-connect command runs sudo: answered once through the helper, nothing typed or shown; the shell after it holds no sudo function and none of the variables', async () => {
    const id = 'e2e-sudo-plain'
    inUse = 1
    const tab = plainTab(id, { postCommand: `sudo docker ps --format 'BOX:{{.Names}}'`, sudoPassword: password })
    try {
      expect(tab.sudo?.token).toMatch(/^[0-9a-f]{64}$/)
      expect(tab.spec.env.AICC_SUDO_TOKEN).toBe(tab.sudo?.token)
      expect(JSON.stringify(tab.spec)).not.toContain(password)
      await until('the command\'s sudo to run docker', () => tab.out().includes(`BOX:${box}`))
      await until('the shell after the command to start', () => shellAfterUp(tab.out(), `BOX:${box}`))
      tab.pty.write('echo "AFTER:${AICC_SUDO_TOKEN-unset}:${SUDO_ASKPASS-unset}:${aicc_sudo-unset}:$(command -v sudo)"\r')
      await until('the shell after the command to answer', () => /AFTER:unset:unset:unset:\/\S*\/sudo/.test(tab.out()))
    } finally {
      await closeTab(tab.pty)
      inUse = 0
    }
    note('plain-shown', tab.out())
    expect(prompts(tab.out())).toBe(0)
    expect(logs.filter((l) => l.startsWith(`[remote-helper] ${id}: sudo in its post-connect command asked`))).toEqual([
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; the saved sudo password was given, once`,
    ])
  })

  // 2.1.3-beta.39 (containers under machines): the tab runs in the container, through the session helper
  // placed in it. The container's own shell is the tab, and when it ends the helper's folder is removed from
  // the container. The runner's account is in the docker group, so here the engine is run by the account
  // itself (the next row takes that away, and runs it under sudo). The app's own open (container.ts
  // openContainer) and its own launch composition (plainTerminalLaunchOf) are what runs here, as the tab's
  // start runs them.
  it('a Terminal only tab in the container, through the session helper placed in it: at its marker file; its shell ending ends the tab, with no line about the machine, and the helper\'s folder is gone from the container', async () => {
    const id = 'e2e-sudo-box'
    inUse = 1
    // The container is alpine, which has no bash: its entry names sh.
    const entry: ContainerEntry = { name: box, engine: 'docker', sudo: true, mode: 'join', shell: 'sh', addedAt: 1 }
    const opened = await openContainer({ ...machines.containerDeps(), log }, machine, entry, password)
    note('box-open', opened.ok ? { ok: true } : opened)
    if (!opened.ok) throw new Error(`the container did not open: ${opened.reason} ${opened.why}`)
    const { spec, sudo } = plainTerminalLaunchOf(id, { remotePath: '~' }, opened.machine, {}, 120, 30)
    // The engine's sudo is the machine's: the container's tab gets no answer of its own, and no launch holds it.
    expect(sudo).toBeUndefined()
    expect(JSON.stringify(spec)).not.toContain(password)
    expect(JSON.stringify(spec)).not.toContain(box)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: opened.machine, installId: machines.installId(), runner, spec, kind: 'away', programName: 'its login shell', log })
    open.add(pty)
    shown[id] = ''
    pty.onData((x) => { shown[id] += x })
    try {
      await typeUntil(pty, 'cat /aicc-e2e-mark\r', 'the container\'s shell to read its marker', () => shown[id].includes('inside-the-box'))
      // The helper is in the container, in the container's own home, and not on the machine.
      const there = sudoRun(`docker exec ${box} sh -c 'ls -d "$HOME"/.aicc/*/helper | wc -l'`)
      note('box-helper-folder', there)
      expect(there.out.trim().split('\n').pop()).toBe('1')
      pty.write('exit\r')
      await Promise.race([pty.ended, new Promise((_, no) => setTimeout(() => no(new Error('the tab did not end when its shell did')), 60_000))])
    } finally {
      open.delete(pty)
      pty.kill()
      await pty.ended
      opened.release()
      inUse = 0
    }
    note('box-shown', shown[id])
    // Its shell ending is the tab's end: no line says the tab is back on the machine.
    expect(shown[id]).not.toContain('Back on the machine')
    expect(prompts(shown[id])).toBe(0)
    // The last session of the container ended: its helper's folder goes, and nothing of the app stays there.
    await until('the helper\'s folder to be removed from the container', () => /NO-AICC-FOLDER/.test(sudoRun(`docker exec ${box} sh -c 'test ! -e "$HOME/.aicc" && echo NO-AICC-FOLDER'`).out), 60_000)
    // The folder is gone a moment before the app's own line about it is written: wait for the line.
    await until('the app to say it removed the helper\'s folder', () => logs.some((l) => l.includes(`removed the session helper's folder from container ${box}`)), 60_000)
    // The other tabs of this file asked in their own post-connect commands; this tab's own line is the one that must be absent.
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: `) && l.includes('sudo in its post-connect command'))).toBe(false)
  })

  // The engine run under sudo with the saved sudo password read through: the account cannot reach the engine
  // itself (its own rule lets it change the socket's mode, which is what the group gave it), so the open's
  // first two ways fail and the third, the password as the first line of each exec's input, is the one that
  // runs. This row shows the way end to end on the real sudo. Whether a ticket made for one process is found
  // by a later `sudo -n` of a process with another parent is a different question, which the row after it
  // reads (the stand-ins of container-exec-head-sh.test.ts key their tickets on the parent).
  it('a Terminal only tab in the container with the account kept from the engine: the engine runs under sudo with the saved sudo password read through, the tab reads its marker, and the helper\'s folder goes', async () => {
    const id = 'e2e-sudo-box-stdin'
    inUse = 1
    const entry: ContainerEntry = { name: box, engine: 'docker', sudo: true, mode: 'join', shell: 'sh', addedAt: 1 }
    const mode = sshRun(`stat -c %a ${SOCKET}`)
    note('box-stdin-socket-mode', mode)
    const was = mode.out.trim()
    if (!/^[0-7]{3,4}$/.test(was)) throw new Error('the engine\'s socket mode did not read')
    socketMode = was
    let pty: RemoteHelperPty | null = null
    let release: (() => void) | null = null
    let restored = ''
    try {
      const taken = sshRun(`sudo -n chmod 0600 ${SOCKET}; echo "CHMOD:$?"; docker ps >/dev/null 2>&1; echo "OWN-REACH:$?"`)
      note('box-stdin-reach', taken)
      expect(taken.out).toContain('CHMOD:0')
      // The account itself no longer reaches the engine; sudo with its password does.
      expect(taken.out).not.toContain('OWN-REACH:0')
      const opened = await openContainer({ ...machines.containerDeps(), log }, machine, entry, password)
      note('box-stdin-open', opened.ok ? { ok: true, sudo: opened.machine.container?.sudo } : opened)
      if (!opened.ok) throw new Error(`the container did not open: ${opened.reason} ${opened.why}`)
      release = opened.release
      expect(opened.machine.container?.sudo).toBe('stdin')
      expect(logs.some((l) => l.includes(`a tab opens container ${box}`) && l.endsWith('with sudo and the config\'s saved password'))).toBe(true)
      const { spec, sudo } = plainTerminalLaunchOf(id, { remotePath: '~' }, opened.machine, {}, 120, 30)
      expect(sudo).toBeUndefined()
      expect(JSON.stringify(spec)).not.toContain(password)
      pty = new RemoteHelperPty({ appPtyId: id, machine: opened.machine, installId: machines.installId(), runner, spec, kind: 'away', programName: 'its login shell', log })
      open.add(pty)
      shown[id] = ''
      pty.onData((x) => { shown[id] += x })
      await typeUntil(pty, 'cat /aicc-e2e-mark\r', 'the container\'s shell to read its marker', () => shown[id].includes('inside-the-box'))
      pty.write('exit\r')
      await Promise.race([pty.ended, new Promise((_, no) => setTimeout(() => no(new Error('the tab did not end when its shell did')), 60_000))])
    } finally {
      if (pty) { open.delete(pty); pty.kill(); await pty.ended }
      release?.()
      inUse = 0
      // The account's reach is put back as it was found, whatever the step did.
      const back = sshRun(`sudo -n chmod ${was} ${SOCKET}; echo "RESTORED:$?"; stat -c %a ${SOCKET}`)
      note('box-stdin-restored', back)
      if (back.out.includes('RESTORED:0')) socketMode = null
      restored = back.out
    }
    note('box-stdin-shown', shown[id])
    expect(prompts(shown[id])).toBe(0)
    await until('the helper\'s folder to be removed from the container', () => /NO-AICC-FOLDER/.test(sudoRun(`docker exec ${box} sh -c 'test ! -e "$HOME/.aicc" && echo NO-AICC-FOLDER'`).out), 60_000)
    await until('the app to say it removed the helper\'s folder', () => logs.filter((l) => l.includes(`removed the session helper's folder from container ${box}`)).length >= 2, 60_000)
    expect(restored).toContain('RESTORED:0')
    expect(restored.trim().split('\n').pop()).toBe(was)
    expect(socketMode).toBeNull()
  })

  // The head's ticket, read on this runner's real sudo and the real login shell ssh runs it under. The head as the app sends
  // it ends `; exit $?`, so the shell stays the parent of both sudo calls whichever shell /bin/sh is: it must run the engine
  // under /bin/sh and under bash (a bash from 5.1 runs a last command in place of its shell). The same script with its
  // `sudo -n` as the last command is run under both as well and read into the readings, not asserted: whether a ticket made
  // for one parent is found from another is for the real sudo to say (the stand-ins of container-exec-head-sh.test.ts decide
  // it by construction), and /bin/sh here may not be a shell that runs a last command in place.
  it('the exec head on the real sudo: the head as sent runs the engine with the saved password read through, under /bin/sh and under bash, and the same script with its sudo -n last is read into the readings', () => {
    const run = (head: string): { code: number | null; out: string; err: string } => {
      const r = spawnSync('ssh', execArgv(target, { version: null }, `echo ${OWN}; ${head} docker ps -q; echo "HEAD-STATUS:$?"`), { input: Buffer.from(`${password}\n`, 'utf8'), env: sshEnv(process.env), timeout: 60_000 })
      const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
      const at = raw.indexOf(`${OWN}\n`)
      return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '', err: String(r.stderr ?? '').replace(/\r\n/g, '\n').slice(-400) }
    }
    const withBash = (head: string): string => head.replace('/bin/sh -c', 'bash -c')
    const lastSudoN = (head: string): string => head.replace('; exit $?', '')
    const variants: Array<[string, string, boolean]> = [
      ['head-as-sent', SUDO_STDIN_HEAD, true],
      ['head-as-sent-under-bash', withBash(SUDO_STDIN_HEAD), true],
      ['head-with-last-sudo-n', lastSudoN(SUDO_STDIN_HEAD), false],
      ['head-with-last-sudo-n-under-bash', withBash(lastSudoN(SUDO_STDIN_HEAD)), false],
    ]
    for (const [name, head, asserted] of variants) {
      sshRun('sudo -K')
      const got = run(head)
      note(name, got)
      if (asserted) expect(got.out, name).toContain('HEAD-STATUS:0')
      if (password !== '') expect(JSON.stringify(got), name).not.toContain(password)
    }
  })

  // An ask the app declines is asked in the
  // terminal (helper/src/sudo.rs tty::ask), as on the usual SSH path, where
  // sudo asks again there: the right password typed in the tab, never shown
  // (afterAll finds it in nothing a tab showed).
  it('a wrong saved password: sudo\'s first try is answered with it, its next is declined and asked in the terminal, where the right one typed (never shown) lets the command run', async () => {
    const id = 'e2e-sudo-wrong'
    inUse = 1
    const tab = plainTab(id, { postCommand: `sudo docker ps --format 'BOX:{{.Names}}'; echo "SUDO-STATUS:$?"`, sudoPassword: `${password}-wrong` })
    try {
      await until('the app to decline sudo\'s next ask', () => logs.some((l) => l.startsWith(`[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; declined`)))
      await until('sudo\'s prompt in the terminal', () => PROMPT.test(tab.out()))
      tab.pty.write(`${password}\r`)
      await until('the command to end', () => /SUDO-STATUS:\d/.test(tab.out()))
      await until('the shell after the command to start', () => shellAfterUp(tab.out(), 'SUDO-STATUS:'))
      tab.pty.write('echo "UP:$((2+3))"\r')
      await until('the shell after it', () => tab.out().includes('UP:5'))
    } finally {
      await closeTab(tab.pty)
      inUse = 0
    }
    note('wrong-shown', tab.out())
    expect(tab.out()).toContain(`BOX:${box}`)
    expect(tab.out()).toContain('SUDO-STATUS:0')
    expect(prompts(tab.out())).toBe(1)
    expect(tab.out()).not.toContain(password)
    const lines = logs.filter((l) => l.startsWith(`[remote-helper] ${id}: sudo in its post-connect command asked`))
    expect(lines).toEqual([
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; the saved sudo password was given, once`,
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; declined: its one answer was given already, or its CLI has started; it is asked in the terminal`,
    ])
  })

  // A second sudo that asks again (here after sudo -k,
  // as on a machine whose timestamp_timeout is 0) is declined and asked in the
  // terminal; the saved password is given once only. The
  // command's `sudo -k` runs as typed (sudo-rs refused it as
  // `sudo -A -k`, and the command failed before its second sudo).
  it('a second sudo that asks again: the first answered with the saved password, the second asked in the terminal, where the password typed (never shown) lets it run', async () => {
    const id = 'e2e-sudo-again'
    inUse = 1
    const tab = plainTab(id, { postCommand: `sudo docker ps --format 'BOX:{{.Names}}' && sudo -k && sudo docker ps --format 'AGAIN:{{.Names}}'; echo "SUDO-STATUS:$?"`, sudoPassword: password })
    try {
      await until('the first sudo to run docker', () => tab.out().includes(`BOX:${box}`))
      await until('the app to decline the second sudo\'s ask', () => logs.some((l) => l.startsWith(`[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; declined`)))
      await until('sudo\'s prompt in the terminal', () => PROMPT.test(tab.out()))
      tab.pty.write(`${password}\r`)
      await until('the command to end', () => /SUDO-STATUS:\d/.test(tab.out()))
    } finally {
      await closeTab(tab.pty)
      inUse = 0
    }
    note('again-shown', tab.out())
    expect(tab.out()).toContain(`AGAIN:${box}`)
    expect(tab.out()).toContain('SUDO-STATUS:0')
    expect(tab.out().indexOf(`BOX:${box}`)).toBeLessThan(tab.out().search(PROMPT))
    expect(prompts(tab.out())).toBe(1)
    expect(tab.out()).not.toContain(password)
    const lines = logs.filter((l) => l.startsWith(`[remote-helper] ${id}: sudo in its post-connect command asked`))
    expect(lines).toEqual([
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; the saved sudo password was given, once`,
      `[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; declined: its one answer was given already, or its CLI has started; it is asked in the terminal`,
    ])
  })

  it('a CLI tab\'s wrapper (a stand-in CLI): sudo answered before the CLI starts, and the CLI given none of it', async () => {
    const id = 'e2e-sudo-cli'
    const sid = remoteSessionId(id)
    const helperCommands = remoteHelperCommands(machine, sid)
    const sudo = sudoAnswerOf({ sudoPassword: password }, 'sudo -v')
    if (!sudo) throw new Error('no sudo answer was made')
    const cli = { program: '/bin/sh', args: ['-c', 'echo "CLI:${AICC_SUDO_TOKEN-unset}:${SUDO_ASKPASS-unset}:${aicc_sudo-unset}:$(command -v sudo)"; exec /bin/sh -i'], env: {} }
    const spec = remoteLaunchSpec(machine, cli, {}, '~', 120, 30, helperCommands.folder, { command: `sudo docker ps --format 'BOX:{{.Names}}'`, name: 'Stand-in CLI' }, sudoLaunchOf(helperCommands, sudo.token))
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', programName: 'Stand-in CLI', sudo, log })
    open.add(pty)
    shown[id] = ''
    pty.onData((x) => { shown[id] += x })
    try {
      await until('the CLI after the command', () => /CLI:unset:unset:unset:\/\S*\/sudo/.test(shown[id]))
    } finally {
      await closeTab(pty)
      inUse = 0
    }
    note('cli-shown', shown[id])
    expect(shown[id].indexOf(`BOX:${box}`)).toBeGreaterThanOrEqual(0)
    expect(shown[id].indexOf(`BOX:${box}`)).toBeLessThan(shown[id].indexOf('CLI:unset'))
    expect(prompts(shown[id])).toBe(0)
    expect(logs).toContain(`[remote-helper] ${id}: sudo in its post-connect command asked for a password on ${target.host}; the saved sudo password was given, once`)
  })

  it('Remove takes it away', async () => {
    const r = await machines.remove(machine.did)
    note('remove', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
  })
})
