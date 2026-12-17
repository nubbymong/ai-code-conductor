/**
 * The route of a tab whose config keeps a password (2.1.3-beta.26;
 * route.ts with askpass.ts): where the app can run its sign-in through
 * the askpass (`passwordSignIn` null), it goes through the session helper on
 * the same checks as a key tab (each kind: Claude Code, Codex, a Terminal
 * only tab, a partner, SSH and SSH Persistent, a post-connect command);
 * where it cannot, it starts nothing and says its state (2.1.3-beta.39, lane
 * LEG39, PR 5: it was the usual path until then): No password sign-in with
 * Edit config, or Update ssh with Check where the ssh is too old, and the
 * reason names why; with no password sign-in plugged in at all, the first.
 * A container and a Windows host keep their own reasons first
 * (a sudo password for the command is no reason: the helper
 * answers its sudo). The Machines page's Add list offers such a
 * config by the same rule (machines.test.ts: Check and Add try a refused
 * password again).
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, MARKED_STEP, PASSWORD_SIGN_IN_ABSENT, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import { ASKPASS_TEXT, AskpassBroker, type SshSignIn } from '../../../src/main/remote-helper/askpass'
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

  it('every other check is the tab\'s own: a machine not added; a sudo password for the command goes through with it; a config\'s remote OS is no check (2.1.3-beta.30)', () => {
    // 2.1.3-beta.39: a container goes through the helper placed in it (route-container-ref.test.ts), on a Windows machine too (PR 4), a password config as a key one.
    expect(tab({ ...CAN, ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } }, machine: { ...MACHINE, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', os: 'Windows', shell: 'powershell', shellIsSh: false, home: 'C:\\Users\\dev' } })).toMatchObject({ via: 'helper', kind: 'away', container: { from: 'runtime' } })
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

  it('the app\'s own problem comes first (nothing starts, and the config is not asked about); a key tab is asked neither', () => {
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, savedPassword: ASKPASS_TEXT.notSaved })).toEqual({ via: 'nothing', reason: 'password', why: `${ROUTE_WHY.password}: ${ASKPASS_TEXT.nonAscii}`, step: HELPER_ONLY_STEP.password })
    expect(tab({ ...CAN, savedPassword: ASKPASS_TEXT.notSaved, ssh: { ...PLAIN, password: undefined } })).toEqual(AWAY)
  })
})

describe('route: a tab whose config keeps a password, where the app cannot run its sign-in now', () => {
  const why = (problem: string) => `${ROUTE_WHY.password}: ${problem}`

  // 2.1.3-beta.39 (lane LEG39, PR 5): no tab of this shape takes the usual path: it starts nothing, for every kind, and says its state.
  it('starts nothing, for every kind, and the reason names why (the program, its folder\'s name)', () => {
    for (const problem of [ASKPASS_TEXT.noProgram, ASKPASS_TEXT.nonAscii]) {
      expect(tab({ passwordSignIn: problem })).toEqual({ via: 'nothing', reason: 'password', why: why(problem), step: HELPER_ONLY_STEP.password })
      expect(tab({ passwordSignIn: problem, shellOnly: true })).toEqual({ via: 'nothing', reason: 'password', why: why(problem), step: HELPER_ONLY_STEP.password })
    }
  })

  it('with no password sign-in plugged in, the same, naming that', () => {
    expect(tab()).toEqual({ via: 'nothing', reason: 'password', why: why(PASSWORD_SIGN_IN_ABSENT), step: HELPER_ONLY_STEP.password })
    expect(ROUTE_WHY.password).toBe('it signs in with a password, which the session helper cannot use from this app now')
  })

  it('a Codex tab and a plain tab say the step; a kept tab says its own', () => {
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, helperOnly: true })).toEqual({ via: 'nothing', reason: 'password', why: why(ASKPASS_TEXT.nonAscii), step: HELPER_ONLY_STEP.password })
    expect(HELPER_ONLY_STEP.password).toBe('set its config to sign in with a key, or mend what the note names, then Restart')
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, ssh: PERSISTENT, standing: { ...NEW, marked: true } })).toEqual({ via: 'nothing', reason: 'password', why: why(ASKPASS_TEXT.nonAscii), step: MARKED_STEP.end })
  })

  it('a key tab is not asked about it', () => {
    expect(tab({ passwordSignIn: ASKPASS_TEXT.nonAscii, ssh: { ...PLAIN, password: undefined } })).toEqual(AWAY)
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 5): an ssh older than 8.4 where the older askpass rule is not used (a Windows ssh: the rule was not probed
// there, and the fallback is accepted for beta.39 as an unprobed one): the tab says Update ssh, with Check, which reads the ssh again. The route
// is told it was the ssh's version (RouteInput.oldSsh), never reads it from the sentence.
describe('route: a tab whose config keeps a password, where this computer\'s ssh is too old for the app\'s askpass', () => {
  const OLD = { passwordSignIn: ASKPASS_TEXT.oldSsh([8, 1]), oldSsh: true as const }
  const why = `${ROUTE_WHY.oldSsh}: ${ASKPASS_TEXT.oldSsh([8, 1])}`

  it('starts nothing, for every kind, with the key oldSsh', () => {
    expect(tab(OLD)).toEqual({ via: 'nothing', reason: 'oldSsh', why, step: HELPER_ONLY_STEP.oldSsh })
    expect(tab({ ...OLD, shellOnly: true })).toEqual({ via: 'nothing', reason: 'oldSsh', why, step: HELPER_ONLY_STEP.oldSsh })
    expect(tab({ ...OLD, helperOnly: true })).toEqual({ via: 'nothing', reason: 'oldSsh', why, step: HELPER_ONLY_STEP.oldSsh })
    expect(tab({ ...OLD, ssh: PERSISTENT })).toEqual({ via: 'nothing', reason: 'oldSsh', why, step: HELPER_ONLY_STEP.oldSsh })
  })

  it('a kept tab says Check, then Restart (End would end a session the update of ssh mends)', () => {
    expect(tab({ ...OLD, ssh: PERSISTENT, standing: { ...NEW, marked: true } })).toEqual({ via: 'nothing', reason: 'oldSsh', why, step: MARKED_STEP.check })
  })

  it('is the ssh\'s version only where the route is told so: the same words with no kind are the program\'s problem', () => {
    expect(tab({ passwordSignIn: ASKPASS_TEXT.oldSsh([8, 1]) })).toMatchObject({ via: 'nothing', reason: 'password' })
  })

  it('a key tab is not asked about it', () => {
    expect(tab({ ...OLD, ssh: { ...PLAIN, password: undefined } })).toEqual(AWAY)
  })

  it('names its fix in one place: update ssh to OpenSSH 8.4 or newer, then Check', () => {
    // The step names which ssh is read: the first ssh.exe PATH names (a newer one beside Windows' own is not seen otherwise).
    expect(HELPER_ONLY_STEP.oldSsh).toBe('update the ssh on this computer to OpenSSH 8.4 or newer (the app runs the first ssh.exe PATH names), press Check on the Machines page, then Restart')
    expect(ROUTE_WHY.oldSsh).toBe('it signs in with a password, which the ssh on this computer is too old for')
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

  // 2.1.3-beta.39 (lane LEG39, PR 5, fix round): the ssh's version is only read again by an ssh the app runs for a machine, and a config that is
  // not added yet has no machine to press Check on. So where the ssh's version is what stops it, Add reads the ssh again before it judges.
  describe('where this computer\'s ssh is too old for it (a Windows ssh older than 8.4)', () => {
    const OLD: [number, number] = [8, 1]
    function old(installed: { v: [number, number] | null }) {
      const broker = new AskpassBroker({ platform: 'win32', olderRule: false, program: () => 'C:\\app\\resources\\helper\\aicc-helper.exe', exists: () => true, password: () => ({ password: 'pw' }), log: () => {} })
      broker.noteVersion(OLD)
      const fake = new FakeSsh({ answer: () => ({ code: 1 }) })
      fake.signIn = broker
      const reads: number[] = []
      fake.version = async () => { reads.push(1); return installed.v }
      return { m: machines(fake), reads, broker }
    }

    it('an ssh updated since is seen by the next question, with no machine to press Check on', async () => {
      const installed: { v: [number, number] | null } = { v: OLD }
      const { m, reads } = old(installed)
      expect(m.candidates(CONFIGS)[1]).toMatchObject({ addable: false })
      // Still the old one: the question is refused with its reason, after one more read.
      expect(await m.prepare(CONFIGS, 'cfg-pass')).toMatchObject({ ok: false, messageCode: 'password-not-usable' })
      expect(reads.length).toBeGreaterThan(0)
      installed.v = [9, 5]
      // The ssh was updated: the question goes on past the password's check (it stops later, at this test's missing helper).
      expect(await m.prepare(CONFIGS, 'cfg-pass')).toMatchObject({ ok: false, message: 'no helper in this test' })
      expect(m.candidates(CONFIGS)[1]).toMatchObject({ addable: true })
    })

    // Round 2: Connect (the panel's own Add, with a password typed or filled from a config) reads the ssh for its user-name check and judged the sign-in
    // with the version the sign-in last had, so a user who updated ssh with the page open was refused until it read its state again.
    it('Connect with a password reads it again too: an ssh updated with the page open is no longer refused', async () => {
      const installed: { v: [number, number] | null } = { v: OLD }
      const { m } = old(installed)
      const req = { host: 'pi.lan', user: 'pi', port: 22, signIn: 'password' }
      expect(await m.connect(req, CONFIGS)).toMatchObject({ ok: false, messageCode: 'password-not-usable' })
      installed.v = [9, 5]
      // The ssh was updated: the press goes on past the password's check (it stops later, at this test's missing password store).
      expect(await m.connect(req, CONFIGS)).toMatchObject({ ok: false, messageCode: 'password-no-store' })
    })

    it('the Add list reads it again too, once, before it is judged', async () => {
      const installed: { v: [number, number] | null } = { v: [9, 5] }
      const { m, reads } = old(installed)
      expect(m.candidates(CONFIGS)[1]).toMatchObject({ addable: false })
      await m.refreshSshVersion()
      expect(reads).toHaveLength(1)
      expect(m.candidates(CONFIGS)[1]).toMatchObject({ addable: true })
    })

    it('an ssh that cannot be read keeps its old reading, and no ssh is read where the ssh is not what stops it', async () => {
      const failing = old({ v: null })
      await failing.m.refreshSshVersion()
      expect(failing.m.candidates(CONFIGS)[1]).toMatchObject({ addable: false })
      const fine = new FakeSsh({ answer: () => ({ code: 1 }) })
      fine.signIn = signIn(null)
      const reads: number[] = []
      fine.version = async () => { reads.push(1); return [9, 5] }
      await machines(fine).refreshSshVersion()
      expect(reads).toEqual([])
      // The program's own problem is not the ssh's: nothing is read for it either.
      const program = new FakeSsh({ answer: () => ({ code: 1 }) })
      program.signIn = signIn(ASKPASS_TEXT.noProgram)
      program.version = fine.version
      await machines(program).refreshSshVersion()
      expect(reads).toEqual([])
    })
  })
})
