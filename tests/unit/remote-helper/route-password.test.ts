/**
 * The route of a tab whose config keeps a password (2.1.3-beta.26;
 * route.ts with askpass.ts): where the app can run its sign-in through
 * the askpass (`passwordSignIn` null), it goes through the session helper on
 * the same checks as a key tab (each kind: Claude Code, Codex, a Terminal
 * only tab, a partner, SSH and SSH Persistent, a post-connect command);
 * where it cannot, it keeps the usual path (Codex: starts nothing) and the
 * reason names why; with no password sign-in plugged in at all, likewise.
 * A container and a Windows host keep their own reasons first
 * (a sudo password for the command is no reason: the helper
 * answers its sudo). The Machines page's Add list offers such a
 * config by the same rule (machines.test.ts: Check and Add try a refused
 * password again).
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, MARKED_STEP, PASSWORD_SIGN_IN_ABSENT, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import { ASKPASS_TEXT, type SshSignIn } from '../../../src/main/remote-helper/askpass'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/usr/bin/codex', version: '0.157.1' },
}
const PERSISTENT: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work', password: 'saved' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const NEW: PersistentStanding = { marked: false, sessionUnderTmux: false, configUnderTmux: false }
const AWAY = { via: 'helper', machine: MACHINE, kind: 'away' }
const KEPT = { via: 'helper', machine: MACHINE, kind: 'until-ended' }
const CAN = { passwordSignIn: null }

const tab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, standing: NEW, ...o })

describe('route: a tab whose config keeps a password, where the app can run its sign-in', () => {
  it('goes through the session helper as a key tab does: SSH with the away clock, SSH Persistent kept until it is ended', () => {
    expect(tab(CAN)).toEqual(AWAY)
    expect(tab({ ...CAN, ssh: PERSISTENT })).toEqual(KEPT)
    expect(tab({ ...CAN, ssh: PERSISTENT })).toEqual(tab({ ssh: { ...PERSISTENT, password: undefined } }))
  })

  it('so does a Codex tab, a Terminal only tab and a partner, and a tab with a post-connect command', () => {
    expect(tab({ ...CAN, helperOnly: true })).toEqual(AWAY)
    expect(tab({ ...CAN, ssh: PERSISTENT, shellOnly: true })).toEqual(AWAY)
    expect(tab({ ...CAN, ssh: { ...PLAIN, postCommand: 'cd /srv && source env.sh' } })).toEqual(AWAY)
  })

  it('every other check is the tab\'s own: a container on a Windows machine, a machine not added; a sudo password for the command goes through with it; a config\'s remote OS is no check (2.1.3-beta.30)', () => {
    // 2.1.3-beta.39: a container goes through the helper placed in it (route-container-ref.test.ts); a Windows machine's stays NOT YET.
    expect(tab({ ...CAN, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } }, machine: { ...MACHINE, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', os: 'Windows', shell: 'powershell', shellIsSh: false, home: 'C:\\Users\\dev' } })).toEqual({ via: 'today', reason: 'windowsContainer', why: ROUTE_WHY.windowsContainer })
    expect(tab({ ...CAN, ssh: { ...PLAIN, postCommand: 'sudo -v', sudoPassword: 'pw' } })).toEqual(AWAY)
    expect(tab({ ...CAN, ssh: { ...PLAIN, remoteOs: 'windows' } })).toEqual(tab({ ...CAN, ssh: PLAIN }))
    // 2.1.3-beta.38 (the remote cutover): a machine not added starts nothing (Needs helper, Install).
    expect(tab({ ...CAN, machine: undefined })).toEqual({ via: 'nothing', reason: 'notAdded', why: ROUTE_WHY.notAdded, step: HELPER_ONLY_STEP.notAdded })
  })
})

describe('route: a tab whose config\'s saved password cannot be used now (2.1.3-beta.38, the remote cutover)', () => {
  it('starts nothing, for every kind, and names why: the config is corrected, never the old path', () => {
    for (const problem of [ASKPASS_TEXT.notSaved, ASKPASS_TEXT.unreadable]) {
      const why = `${ROUTE_WHY.passwordSaved}: ${problem}`
      expect(tab({ ...CAN, savedPassword: problem })).toEqual({ via: 'nothing', reason: 'passwordSaved', why, step: HELPER_ONLY_STEP.passwordSaved })
      expect(tab({ ...CAN, savedPassword: problem, shellOnly: true })).toEqual({ via: 'nothing', reason: 'passwordSaved', why, step: HELPER_ONLY_STEP.passwordSaved })
      expect(tab({ ...CAN, savedPassword: problem, helperOnly: true })).toEqual({ via: 'nothing', reason: 'passwordSaved', why, step: HELPER_ONLY_STEP.passwordSaved })
      expect(tab({ ...CAN, savedPassword: problem, ssh: PERSISTENT, standing: { ...NEW, marked: true } })).toEqual({ via: 'nothing', reason: 'passwordSaved', why, step: MARKED_STEP.end })
    }
  })

  it('the app\'s own problem comes first (the old path, which types the password itself); a key tab is asked neither', () => {
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, savedPassword: ASKPASS_TEXT.notSaved })).toEqual({ via: 'today', reason: 'password', why: `${ROUTE_WHY.password}: ${ASKPASS_TEXT.nonAscii}` })
    expect(tab({ ...CAN, savedPassword: ASKPASS_TEXT.notSaved, ssh: { ...PLAIN, password: undefined } })).toEqual(AWAY)
  })
})

describe('route: a tab whose config keeps a password, where the app cannot run its sign-in now', () => {
  const why = (problem: string) => `${ROUTE_WHY.password}: ${problem}`

  it('keeps the usual path, and the reason names why (the program, its folder\'s name, the ssh\'s version)', () => {
    for (const problem of [ASKPASS_TEXT.noProgram, ASKPASS_TEXT.nonAscii, ASKPASS_TEXT.oldSsh([8, 1])]) {
      expect(tab({ passwordSignIn: problem })).toEqual({ via: 'today', reason: 'password', why: why(problem) })
      expect(tab({ passwordSignIn: problem, shellOnly: true })).toEqual({ via: 'today', reason: 'password', why: why(problem) })
    }
  })

  it('with no password sign-in plugged in, the same, naming that', () => {
    expect(tab()).toEqual({ via: 'today', reason: 'password', why: why(PASSWORD_SIGN_IN_ABSENT) })
    expect(ROUTE_WHY.password).toBe('it signs in with a password, which the session helper cannot use from this app now')
  })

  it('a Codex tab starts nothing and says the step; a kept tab starts nothing and says its own', () => {
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, helperOnly: true })).toEqual({ via: 'nothing', reason: 'password', why: why(ASKPASS_TEXT.nonAscii), step: HELPER_ONLY_STEP.password })
    expect(HELPER_ONLY_STEP.password).toBe('set its config to sign in with a key, or mend what the note names, then Restart')
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, ssh: PERSISTENT, standing: { ...NEW, marked: true } })).toEqual({ via: 'nothing', reason: 'password', why: why(ASKPASS_TEXT.nonAscii), step: MARKED_STEP.end })
  })

  it('a key tab is not asked about it', () => {
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, ssh: { ...PLAIN, password: undefined } })).toEqual(AWAY)
  })
})

describe('the Machines page\'s Add list, for a config that keeps a password', () => {
  const CONFIGS = [
    { id: 'cfg-key', label: 'Rocky', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } },
    { id: 'cfg-pass', label: 'Pi', sessionType: 'ssh', sshConfig: { host: 'pi.lan', port: 22, username: 'pi', hasPassword: true } },
  ]
  const store = (): MachineStore => { let v: unknown = null; return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } } }
  const signIn = (problem: string | null): SshSignIn => ({ problem: () => problem, lease: async () => null, retry: () => {}, close: async () => {} })
  const machines = (ssh: FakeSsh) => new RemoteMachines({ runner: ssh, store: store(), bundled: async () => ({ ok: false, why: 'no helper in this test' }), inUse: () => 0, log: () => {} })

  it('offers it where the app can run its sign-in, and says why where it cannot', () => {
    const can = new FakeSsh({ answer: () => ({ code: 1 }) })
    can.signIn = signIn(null)
    expect(machines(can).candidates(CONFIGS).map((c) => [c.configId, c.addable])).toEqual([['cfg-key', true], ['cfg-pass', true]])
    const cannot = new FakeSsh({ answer: () => ({ code: 1 }) })
    cannot.signIn = signIn(ASKPASS_TEXT.nonAscii)
    const c = machines(cannot).candidates(CONFIGS)
    expect(c[1]).toMatchObject({ addable: false, why: `It signs in with a password, which the session helper cannot use from this app now: ${ASKPASS_TEXT.nonAscii}.` })
    const none = machines(new FakeSsh({ answer: () => ({ code: 1 }) })).candidates(CONFIGS)
    expect(none[1]).toMatchObject({ addable: false, why: `It signs in with a password, which the session helper cannot use from this app now: ${PASSWORD_SIGN_IN_ABSENT}.` })
  })
})
