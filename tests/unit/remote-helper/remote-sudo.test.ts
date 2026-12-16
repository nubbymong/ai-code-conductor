/**
 * 2.1.3-beta.26 (ADR-030 parity row Containers and sudo): the
 * app's side of sudo in a post-connect command through the session helper.
 *
 * - The launch (remoteLaunchSpec, remotePlainLaunchSpec, remoteLaunchOf):
 *   beside a post-connect command only, the four SUDO_ENV variables (a new
 *   token, the session's store and id, the helper's path), never the
 *   password; a provider's launch may not set them; a token that is not 64
 *   lower-case hex is refused.
 * - The answer (sudoAnswerOf): only for a config that saves a sudo password
 *   that can be passed on, beside a command; and (sudoAnswerFor, 2.1.3-beta.39,
 *   lane LEG39, PR 2) only on a machine whose command runs in sh text, so a
 *   fish, csh or Windows launch makes no token and keeps no secret.
 * - The wrappers' step (SUDO_STEP): fixed text, pinned below; the real
 *   shells run it in CI's live job (tests/live/remote-sudo.live.ts).
 * - The driver (RemoteDriver.answerSudo, watchSudo): the first ask carrying
 *   the launch's token is answered with the password, once; every other ask
 *   is declined; the CLI's first hook event or status line, or 120 s, ends
 *   the window; nothing secret is logged.
 */
import { EventEmitter } from 'events'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { RemoteDriver, SUDO_ANSWER_WINDOW_MS, SUDO_ENV, SUDO_STEP, newSudoToken, remoteHelperCommands, remoteLaunchSpec, remotePlainLaunchSpec, remoteSessionId, sudoLaunchEnv, type SudoLaunch } from '../../../src/main/remote-helper/session'
import { plainTerminalLaunchOf, remoteLaunchOf, sudoAnswerFor, sudoAnswerOf, sudoLaunchOf } from '../../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { HolderError } from '../../../src/main/session-helper/connection'
import { readRecord, type SudoAskFrame } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

afterEach(() => { vi.useRealTimers() })

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const TOKEN = '0f'.repeat(32)
const SECRET = 'correct horse battery'
const SID = remoteSessionId('sudo-tab')
const HELPER = remoteHelperCommands(MACHINE, SID)
const SUDO: SudoLaunch = { token: TOKEN, helperPath: HELPER.helperPath, store: HELPER.store, sid: SID }
const CLI = { program: '/usr/bin/claude', args: ['--model', 'opus'], env: { CLAUDE_X: '1' } }
const ENV = { COLORFGBG: '0;15' }
const sudoKeys = (env: Record<string, string>) => Object.keys(env).filter((k) => k.startsWith('AICC_SUDO_')).sort()

describe('the launch: the sudo answer\'s variables beside a post-connect command, never the password', () => {
  it('their names and values', () => {
    expect(SUDO_ENV).toEqual({ token: 'AICC_SUDO_TOKEN', store: 'AICC_SUDO_STORE', session: 'AICC_SUDO_SESSION', askpass: 'AICC_SUDO_ASKPASS' })
    expect(sudoLaunchEnv(SUDO)).toEqual({ AICC_SUDO_TOKEN: TOKEN, AICC_SUDO_STORE: HELPER.store, AICC_SUDO_SESSION: SID, AICC_SUDO_ASKPASS: HELPER.helperPath })
    expect(sudoLaunchOf(HELPER, TOKEN)).toEqual(SUDO)
  })

  it('a token that is not 64 lower-case hex is refused', () => {
    for (const token of ['', TOKEN.toUpperCase(), TOKEN.slice(1), `${TOKEN}0`, `${TOKEN.slice(1)};`]) {
      expect(() => sudoLaunchEnv({ ...SUDO, token })).toThrow(/64 lower-case hex/)
    }
  })

  it('a new token each time, 64 lower-case hex', () => {
    const a = newSudoToken()
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(newSudoToken()).not.toBe(a)
  })

  it('a CLI tab: with a command, the four; with none, none, whatever is given', () => {
    const spec = remoteLaunchSpec(MACHINE, CLI, ENV, '~/work', 100, 30, HELPER.folder, { command: 'sudo -v', name: 'Claude Code' }, SUDO)
    expect(sudoKeys(spec.env)).toEqual(['AICC_SUDO_ASKPASS', 'AICC_SUDO_SESSION', 'AICC_SUDO_STORE', 'AICC_SUDO_TOKEN'])
    expect(spec.env.AICC_SUDO_TOKEN).toBe(TOKEN)
    expect(spec.argv.join(' ')).not.toContain(TOKEN)
    expect(sudoKeys(remoteLaunchSpec(MACHINE, CLI, ENV, '~/work', 100, 30, HELPER.folder, undefined, SUDO).env)).toEqual([])
    expect(sudoKeys(remoteLaunchSpec(MACHINE, CLI, ENV, '~/work', 100, 30, HELPER.folder, { command: 'sudo -v', name: 'Claude Code' }).env)).toEqual([])
  })

  it('a provider\'s launch may not set them beside a command', () => {
    for (const k of ['AICC_SUDO_TOKEN', 'aicc_sudo_store', 'AICC_SUDO_SESSION', 'AICC_SUDO_ASKPASS']) {
      expect(() => remoteLaunchSpec(MACHINE, { ...CLI, env: { [k]: 'x' } }, ENV, '~', 80, 24, HELPER.folder, { command: 'cd /srv', name: 'Claude Code' }, SUDO)).toThrow(/sets/)
    }
  })

  it('a plain terminal: with a command, the four; with none, none', () => {
    const spec = remotePlainLaunchSpec(MACHINE, { partner: false, postCommand: 'sudo docker exec -it dev bash' }, ENV, '~', 100, 30, SUDO)
    expect(sudoKeys(spec.env)).toEqual(['AICC_SUDO_ASKPASS', 'AICC_SUDO_SESSION', 'AICC_SUDO_STORE', 'AICC_SUDO_TOKEN'])
    expect(sudoKeys(remotePlainLaunchSpec(MACHINE, { partner: false }, ENV, '~', 100, 30, SUDO).env)).toEqual([])
    expect(sudoKeys(remotePlainLaunchSpec(MACHINE, { partner: false, postCommand: '  ' }, ENV, '~', 100, 30, SUDO).env)).toEqual([])
  })

  it('remoteLaunchOf: the token given, beside the config\'s command only', () => {
    const ssh: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false, postCommand: 'sudo -v', sudoPassword: SECRET }
    const plan = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh }, null, () => true, SID, 100, 30, false, false, {}, TOKEN)
    expect(plan.spec.env.AICC_SUDO_TOKEN).toBe(TOKEN)
    expect(plan.spec.env.AICC_SUDO_SESSION).toBe(SID)
    expect(plan.spec.env.AICC_SUDO_STORE).toBe(plan.helper.store)
    expect(plan.spec.env.AICC_SUDO_ASKPASS).toBe(plan.helper.helperPath)
    expect(JSON.stringify(plan.spec)).not.toContain(SECRET)
    expect(sudoKeys(remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: { ...ssh, postCommand: undefined } }, null, () => true, SID, 100, 30, false, false, {}, TOKEN).spec.env)).toEqual([])
    expect(sudoKeys(remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh }, null, () => true, SID, 100, 30).spec.env)).toEqual([])
  })
})

const WINDOWS_MACHINE: RemoteMachineRecord = {
  ...MACHINE, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', path: '', lang: null, logind: undefined, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}

describe('sudoAnswerFor (LEG39 PR 2, review fix): a saved sudo password is answered only where the command runs in sh text', () => {
  const ssh = { sudoPassword: SECRET }
  const on = (shell: string, shellIsSh: boolean): RemoteMachineRecord => ({ ...MACHINE, shell, shellIsSh })

  it('the sh family, and a login shell the machine\'s own sh runs the command for: the answer sudoAnswerOf makes', () => {
    for (const m of [on('/bin/bash', true), on('/usr/bin/zsh', true), on('/usr/bin/nu', false)]) {
      expect(sudoAnswerFor(m, ssh, 'sudo -v', () => TOKEN), m.shell).toEqual({ token: TOKEN, secret: SECRET })
    }
  })

  it('fish, csh, tcsh and the Windows shells: none, and no token is made, so no secret is held for that start', () => {
    let made = 0
    const token = (): string => { made += 1; return TOKEN }
    for (const m of [on('/usr/bin/fish', false), on('/bin/csh', false), on('/bin/tcsh', false), WINDOWS_MACHINE, { ...WINDOWS_MACHINE, outerShell: 'powershell' as const }]) {
      expect(sudoAnswerFor(m, ssh, 'sudo -v', token), `${m.shell} ${m.outerShell ?? ''}`).toBeUndefined()
    }
    expect(made).toBe(0)
  })

  it('a Terminal only tab: the answer follows its machine\'s shell, and the launch never holds the password', () => {
    const tab = { postCommand: 'sudo -v', sudoPassword: SECRET, remotePath: '~/work' }
    for (const shell of ['/usr/bin/fish', '/bin/tcsh']) {
      const launch = plainTerminalLaunchOf('tab', tab, on(shell, false), ENV, 100, 30)
      expect(launch.sudo, shell).toBeUndefined()
      expect(sudoKeys(launch.spec.env), shell).toEqual([])
      expect(JSON.stringify(launch.spec), shell).not.toContain(SECRET)
    }
    const bash = plainTerminalLaunchOf('tab', tab, MACHINE, ENV, 100, 30)
    expect(bash.sudo?.secret).toBe(SECRET)
    expect(bash.sudo?.token).toMatch(/^[0-9a-f]{64}$/)
    expect(sudoKeys(bash.spec.env)).toHaveLength(4)
  })
})

describe('sudoAnswerOf: a saved sudo password that can be passed on, beside a command', () => {
  const token = () => TOKEN
  it('one', () => {
    expect(sudoAnswerOf({ sudoPassword: SECRET }, 'sudo -v', token)).toEqual({ token: TOKEN, secret: SECRET })
    expect(sudoAnswerOf({ sudoPassword: SECRET }, 'sudo -v')?.token).toMatch(/^[0-9a-f]{64}$/)
  })
  it('none: no password, an empty one, one with a line end or over 1024 bytes, no command, a blank one, no config', () => {
    expect(sudoAnswerOf({}, 'sudo -v', token)).toBeUndefined()
    expect(sudoAnswerOf({ sudoPassword: '' }, 'sudo -v', token)).toBeUndefined()
    expect(sudoAnswerOf({ sudoPassword: `a${String.fromCharCode(10)}b` }, 'sudo -v', token)).toBeUndefined()
    expect(sudoAnswerOf({ sudoPassword: 'x'.repeat(1025) }, 'sudo -v', token)).toBeUndefined()
    expect(sudoAnswerOf({ sudoPassword: SECRET }, undefined, token)).toBeUndefined()
    expect(sudoAnswerOf({ sudoPassword: SECRET }, ' \t ', token)).toBeUndefined()
    expect(sudoAnswerOf(undefined, 'sudo -v', token)).toBeUndefined()
  })
})

describe('SUDO_STEP: the wrappers\' step before the command', () => {
  it('is fixed text: set -a off while it reads the variables, unset them, a sudo function only with a token, set -a back', () => {
    expect(SUDO_STEP).toBe([
      'case $- in *a*) aicc_sudo_a=1; set +a ;; *) aicc_sudo_a= ;; esac',
      'aicc_sudo=${AICC_SUDO_TOKEN-}',
      'aicc_sudo_store=${AICC_SUDO_STORE-}',
      'aicc_sudo_sid=${AICC_SUDO_SESSION-}',
      'aicc_sudo_pass=${AICC_SUDO_ASKPASS-}',
      'unset AICC_SUDO_TOKEN AICC_SUDO_STORE AICC_SUDO_SESSION AICC_SUDO_ASKPASS',
      'case $aicc_sudo in \'\') ;; *) unalias sudo 2>/dev/null; eval \'sudo() ( case ${#}:${1-} in 1:-k|1:-K|1:-V|1:-h|1:--reset-timestamp|1:--remove-timestamp|1:--version|1:--help) command sudo "$@" ;; *) AICC_SUDO_TOKEN=$aicc_sudo; AICC_SUDO_STORE=$aicc_sudo_store; AICC_SUDO_SESSION=$aicc_sudo_sid; SUDO_ASKPASS=$aicc_sudo_pass; export AICC_SUDO_TOKEN AICC_SUDO_STORE AICC_SUDO_SESSION SUDO_ASKPASS; unset AICC_ASKPASS_TOKEN AICC_ASKPASS_ENDPOINT; command sudo -A "$@" ;; esac; )\' ;; esac',
      'case $aicc_sudo_a in 1) set -a ;; esac',
      'unset aicc_sudo_a',
    ].join('; '))
  })

  // L1: an ssh config that sends AICC_*
  // (SendEnv) to a machine that accepts them (AcceptEnv) brings the app's own
  // ssh askpass variables into the login shell. The helper picks its askpass
  // mode before its sudo mode (helper/src/main.rs), so a sudo given them
  // would ask an askpass server that is not on the machine, and the saved
  // sudo password would never be given. The function's subshell drops both.
  it('the sudo function\'s subshell unsets the app\'s ssh askpass variables after its own export and before `command sudo -A`', () => {
    const fn = /eval 'sudo\(\) \((.*)\)' ;; esac/.exec(SUDO_STEP)?.[1] ?? ''
    expect(fn).not.toBe('')
    const unset = fn.indexOf(' unset AICC_ASKPASS_TOKEN AICC_ASKPASS_ENDPOINT;')
    expect(unset).toBeGreaterThan(-1)
    expect(fn.indexOf('export AICC_SUDO_TOKEN')).toBeLessThan(unset)
    expect(unset).toBeLessThan(fn.indexOf('command sudo -A'))
  })

  // The live check (CI dispatch at 540a87d45, a runner on
  // ubuntu-26.04, whose sudo is sudo-rs): `sudo -k` in the command, made
  // `sudo -A -k` by the function, was refused ("--reset-timestamp cannot be
  // used together with --askpass") and the command failed. Each form of
  // sudo's that asks for nothing, alone, runs as typed: no `-A`, none of the
  // variables. The real shells run it in post-connect-sh.test.ts (CI).
  it('a form of sudo\'s that asks for nothing (-k, -K, -V, -h alone, and their long names) is run with no -A and none of the variables', () => {
    const fn = /eval 'sudo\(\) \( (.*); \)' ;; esac/.exec(SUDO_STEP)?.[1] ?? ''
    const plain = /^case \$\{#\}:\$\{1-\} in ([^)]*)\) command sudo "\$@" ;; \*\) (.*) ;; esac$/.exec(fn)
    expect(plain, fn).not.toBeNull()
    expect(plain?.[1].split('|').sort()).toEqual(['1:--help', '1:--remove-timestamp', '1:--reset-timestamp', '1:--version', '1:-K', '1:-V', '1:-h', '1:-k'])
    expect(plain?.[2]).toMatch(/; command sudo -A "\$@"$/)
    expect(plain?.[2]).toContain('export AICC_SUDO_TOKEN AICC_SUDO_STORE AICC_SUDO_SESSION SUDO_ASKPASS')
  })
})

/** A connection's stand-in: its events, and each answer it was asked to send. */
class Conn extends EventEmitter {
  readonly answers: Array<[number, string | null]> = []
  fail: HolderError | null = null
  constructor(readonly sudo = true) { super() }
  async answerSudo(ask: number, secret: string | null): Promise<void> {
    this.answers.push([ask, secret])
    if (this.fail) throw this.fail
  }
}
/** The stand-in as watchSudo takes it: it has every member watchSudo reads,
 *  but its `on` returns the stand-in, not a HolderConnection. */
const asConn = (c: Conn) => c as unknown as Parameters<RemoteDriver['watchSudo']>[0]

function driver(sudo?: { token: string; secret: string }) {
  const logs: string[] = []
  const d = new RemoteDriver({
    appPtyId: 'sudo-tab', machine: MACHINE, installId: 'i', runner: {} as never, log: (l) => { logs.push(l) },
    spec: { argv: ['/bin/bash', '-il'], cwd: '/home/dev', env: {}, cols: 80, rows: 24 },
    ...(sudo ? { sudo } : {}),
  })
  return { d, logs }
}
const ask = (n: number, token = TOKEN): SudoAskFrame => ({ ask: n, token, prompt: '[sudo] password for dev: ' })
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('the driver answers its launch\'s sudo ask once', () => {
  it('the first ask carrying its token: the password, once; the next is declined', async () => {
    const { d, logs } = driver({ token: TOKEN, secret: SECRET })
    const c = new Conn()
    d.watchSudo(asConn(c))
    c.emit('sudoAsk', ask(1))
    c.emit('sudoAsk', ask(2))
    await flush()
    expect(c.answers).toEqual([[1, SECRET], [2, null]])
    expect(logs).toEqual([
      `[remote-helper] sudo-tab: sudo in its post-connect command asked for a password on ${MACHINE.host}; the saved sudo password was given, once`,
      `[remote-helper] sudo-tab: sudo in its post-connect command asked for a password on ${MACHINE.host}; declined: its one answer was given already, or its CLI has started; it is asked in the terminal`,
    ])
  })

  it('an ask with another token, or none of the right length, is declined, and the one after it with the token is still answered', async () => {
    const { d, logs } = driver({ token: TOKEN, secret: SECRET })
    const c = new Conn()
    d.watchSudo(asConn(c))
    c.emit('sudoAsk', ask(1, 'e'.repeat(64)))
    c.emit('sudoAsk', ask(2, TOKEN.slice(2)))
    c.emit('sudoAsk', ask(3))
    await flush()
    expect(c.answers).toEqual([[1, null], [2, null], [3, SECRET]])
    expect(logs[0]).toMatch(/declined: the ask did not carry this launch's token; it is asked in the terminal$/)
    expect(logs[1]).toMatch(/declined: the ask did not carry this launch's token; it is asked in the terminal$/)
  })

  it('its CLI\'s first hook event ends the window', async () => {
    const { d } = driver({ token: TOKEN, secret: SECRET })
    const c = new Conn()
    d.watchSudo(asConn(c))
    c.emit('event', { seq: 1, kind: 'SessionStart', payload: {} })
    c.emit('sudoAsk', ask(1))
    await flush()
    expect(c.answers).toEqual([[1, null]])
  })

  it('and so does its first status line', async () => {
    const { d } = driver({ token: TOKEN, secret: SECRET })
    const c = new Conn()
    d.watchSudo(asConn(c))
    c.emit('status', { seq: 1, payload: {} })
    c.emit('sudoAsk', ask(1))
    await flush()
    expect(c.answers).toEqual([[1, null]])
  })

  it('120 s after the start the window is over', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    const { d, logs } = driver({ token: TOKEN, secret: SECRET })
    const c = new Conn()
    d.watchSudo(asConn(c))
    expect(SUDO_ANSWER_WINDOW_MS).toBe(120_000)
    vi.setSystemTime(1_000_000 + SUDO_ANSWER_WINDOW_MS)
    c.emit('sudoAsk', ask(1))
    vi.setSystemTime(1_000_000 + SUDO_ANSWER_WINDOW_MS - 1)
    c.emit('sudoAsk', ask(2))
    await flush()
    expect(c.answers).toEqual([[1, null], [2, SECRET]])
    expect(logs[0]).toMatch(/declined: its time to answer is over; it is asked in the terminal$/)
  })

  it('a driver with no sudo answer declines every ask; a connection that did not ack sudo is not watched', async () => {
    const { d } = driver()
    const c = new Conn()
    d.watchSudo(asConn(c))
    c.emit('sudoAsk', ask(1))
    await flush()
    expect(c.answers).toEqual([[1, null]])
    const e = driver({ token: TOKEN, secret: SECRET })
    const off = new Conn(false)
    e.d.watchSudo(asConn(off))
    expect(off.listenerCount('sudoAsk')).toBe(0)
    expect(off.listenerCount('event')).toBe(0)
  })

  it('an answer that does not reach the holder logs its code only; nothing secret is ever logged', async () => {
    const { d, logs } = driver({ token: TOKEN, secret: SECRET })
    const c = new Conn()
    c.fail = new HolderError('not-found', `no such ask ${SECRET}`)
    d.watchSudo(asConn(c))
    c.emit('sudoAsk', ask(1))
    await flush()
    await flush()
    expect(logs[1]).toBe('[remote-helper] sudo-tab: the sudo answer did not reach the holder (not-found)')
    const all = logs.join('\n')
    expect(all).not.toContain(SECRET)
    expect(all).not.toContain(TOKEN)
    expect(all).not.toContain('[sudo] password')
  })
})

// The review (NIT; the reviewer's mutant M4 drops `tabs &&` from
// connectOnce's sudo ack): only the tab's own connection answers sudo asks.
// A link of the driver's own (an end, a leftover's end, an end sent again)
// acks no sudo, even while its answer is still to give, so an ask is never
// passed to a link that does not watch for it.
describe('a link that is not the tab\'s own acks no sudo', () => {
  it('End over a link of its own, from a driver whose sudo answer is still to give: its hello.ack names no sudo', async () => {
    const store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-sudo-end-'))
    try {
      const id = 'sudo-end-kept'
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      holder.caps = [...holder.caps, 'sudo']
      const rec = readRecord({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }, 'unix')
      if (!rec) throw new Error('the test\'s own record does not read')
      const ssh = new FakeSsh({
        answer: (c) => (c.script === 'unsession' ? { stdout: result(c.values[0], {}) } : { code: 1 }),
        bridge: () => (holder.ended ? null : holder.connect()),
      })
      const logs: string[] = []
      const d = new RemoteDriver({
        appPtyId: id, machine: MACHINE, installId: 'f'.repeat(32), runner: ssh, log: (l) => { logs.push(l) },
        spec: { argv: ['/bin/bash', '-il'], cwd: '/home/dev', env: {}, cols: 80, rows: 24 },
        sudo: { token: TOKEN, secret: SECRET },
      })
      expect(await d.endKept(rec)).toEqual({ ok: true })
      expect(holder.ended).toBe(true)
      expect(holder.acks.length).toBeGreaterThan(0)
      for (const caps of holder.acks) expect(caps).not.toContain('sudo')
      expect(holder.sudoAnswers).toEqual([])
      expect(logs.join('\n')).not.toContain(SECRET)
    } finally {
      fs.rmSync(store, { recursive: true, force: true })
    }
  })
})
