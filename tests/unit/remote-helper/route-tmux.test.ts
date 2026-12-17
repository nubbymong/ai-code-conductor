/**
 * The route of a tab whose session an earlier build left running under tmux
 * (2.1.3-beta.39, lane LEG39, PR 1): the three standings that kept the usual
 * SSH path until then (the tab's own session last started there this run, a
 * tab the restore brought back with no mark, a config with a session left
 * running) go through the session helper, which attaches to that session
 * (tmux-reattach.ts). By hand, one row per case:
 *
 * - the route is the helper's, with the away clock, not kept (`noReattach`),
 *   and says which standing in `tmux` (reason and words); nothing keeps such
 *   a tab by the helper: its session is tmux's, ended by End;
 * - every other rule still comes first: a machine not added, a failed Check,
 *   another helper, a container the app cannot read or its machine keeps no
 *   entry for, a password the app cannot sign in with, a post-connect shell
 *   the helper cannot wrap (no reason is on the NOT-YET list any more, so
 *   none of them starts on the usual path);
 * - a container config under a tmux standing is attached to on its machine
 *   (the tmux lane's step first in its launch, which ends it: the CLI never
 *   starts there), and says so (`tmux.containerConfig`); the start after the
 *   none mark has no standing and takes its container route;
 * - a tab with no tmux there never has the field: a Windows machine, a
 *   helper-only tab, a plain terminal, a plain SSH tab, a kept tab,
 *   and a restored tab where logind reads `on`.
 */
import { describe, it, expect } from 'vitest'
import { ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { REMOTE_ROUTE_REASONS, REMOTE_ROUTE_STATES, routeNoteOf } from '../../../src/shared/remote-machines'

const SHA = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'ubuntu.lan', port: 22, user: 'dev', label: 'Ubuntu', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const ON: RemoteMachineRecord = { ...LINUX, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }
const UNREAD: RemoteMachineRecord = { ...LINUX, logind: { kill: '', exclude: '', linger: '' } }
const UNKNOWN: RemoteMachineRecord = { ...LINUX, logind: undefined }
const MAC: RemoteMachineRecord = { ...LINUX, os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', logind: undefined }
const WINDOWS: RemoteMachineRecord = {
  ...LINUX, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', logind: undefined,
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows', local: 'C:\\Users\\dev\\AppData\\Local\\aicc',
}
const FISH: RemoteMachineRecord = { ...LINUX, shell: '/usr/bin/fish', shellIsSh: false }

const PERSISTENT: SSHOptions = { host: 'ubuntu.lan', port: 22, username: 'dev', remotePath: '~' }
const NEW: PersistentStanding = { marked: false, sessionUnderTmux: false, configUnderTmux: false }
const OWN: PersistentStanding = { ...NEW, sessionUnderTmux: true }
const RESTORED: PersistentStanding = { ...NEW, restoredUnmarked: true }
const CONFIG: PersistentStanding = { ...NEW, configUnderTmux: true }

const route = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PERSISTENT, shellOnly: false, machine: LINUX, bundledSha256: () => SHA, standing: OWN, ...o })
const tmux = (reason: 'sessionUnderTmux' | 'restoredUnmarked' | 'configUnderTmux') => ({ reason, why: ROUTE_WHY[reason] })

describe('a tab under tmux goes through the helper, not kept, saying which standing', () => {
  const standings = [['sessionUnderTmux', OWN], ['restoredUnmarked', RESTORED], ['configUnderTmux', CONFIG]] as const

  for (const [reason, standing] of standings) {
    it(`${reason}: the away clock, not kept, on a machine whose logind does not end processes`, () => {
      expect(route({ standing })).toEqual({ via: 'helper', machine: LINUX, kind: 'away', noReattach: true, tmux: tmux(reason) })
    })

    it(`${reason}: on a Mac, and where logind gave the Check no answer or no record read it`, () => {
      for (const machine of [MAC, UNREAD, UNKNOWN]) {
        expect(route({ standing, machine }), machine.os + String(machine.logind?.kill)).toEqual({ via: 'helper', machine, kind: 'away', noReattach: true, tmux: tmux(reason) })
      }
    })
  }

  it('where logind ends processes at logout (on) its holder is anchored, as every tab\'s there; sessionUnderTmux and configUnderTmux name tmux, restoredUnmarked does not (no session there outlived its connection)', () => {
    expect(route({ standing: OWN, machine: ON })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true, noReattach: true, tmux: tmux('sessionUnderTmux') })
    expect(route({ standing: CONFIG, machine: ON })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true, noReattach: true, tmux: tmux('configUnderTmux') })
    expect(route({ standing: RESTORED, machine: ON })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true, noReattach: true })
  })

  it('more than one standing: the tab\'s own session first, then a restore with no mark, then the config\'s', () => {
    expect(route({ standing: { ...OWN, restoredUnmarked: true, configUnderTmux: true } })).toMatchObject({ tmux: { reason: 'sessionUnderTmux' } })
    expect(route({ standing: { ...NEW, restoredUnmarked: true, configUnderTmux: true } })).toMatchObject({ tmux: { reason: 'restoredUnmarked' } })
  })

  it('another helper file there: the tab waits for the update, then starts as a tab under tmux', () => {
    const old: RemoteMachineRecord = { ...LINUX, helper: { ...LINUX.helper, sha256: OTHER } }
    expect(route({ standing: CONFIG, machine: old })).toEqual({ via: 'helper', machine: old, kind: 'away', noReattach: true, tmux: tmux('configUnderTmux'), otherHelper: true })
  })

  it('the key says Under tmux, with End, and no sentence of the usual SSH path', () => {
    for (const [reason] of standings) {
      expect(REMOTE_ROUTE_STATES[reason]).toEqual({ state: 'Under tmux', action: 'end' })
      expect(REMOTE_ROUTE_REASONS[reason].class, reason).toBe('helper')
      expect(ROUTE_WHY[reason], reason).not.toMatch(/usual (SSH )?path/i)
      expect(routeNoteOf(reason, ROUTE_WHY[reason]), reason).not.toMatch(/usual SSH path|cannot start/)
    }
  })
})

describe('every other rule still comes first', () => {
  it('a machine not added, a failed Check, no build of the helper: nothing starts, with that reason', () => {
    expect(route({ machine: undefined })).toMatchObject({ via: 'nothing', reason: 'notAdded' })
    expect(route({ machine: { ...LINUX, check: { at: 1, ok: false, detail: 'failed' } } })).toMatchObject({ via: 'nothing', reason: 'notChecked' })
    expect(route({ bundledSha256: () => null })).toMatchObject({ via: 'nothing', reason: 'noHelper' })
  })

  it('the helper update failed: nothing starts (Helper update failed, Retry)', () => {
    expect(route({ machine: { ...LINUX, helper: { ...LINUX.helper, sha256: OTHER } }, otherHelperFailed: true })).toMatchObject({ via: 'nothing', reason: 'oldHelper' })
  })

  it('a login shell outside the sh family is no reason of its own: its tab under tmux is attached to, the step first', () => {
    // 2.1.3-beta.39 (lane LEG39, PR 2): a post-connect command on a login shell outside the sh family is no reason: such a tab under tmux is attached to, the step first (the command never runs).
    expect(route({ machine: FISH, standing: NEW, ssh: { ...PERSISTENT, postCommand: 'cd work' } })).toMatchObject({ via: 'helper', machine: FISH, kind: 'until-ended' })
    expect(route({ machine: FISH, ssh: { ...PERSISTENT, postCommand: 'cd work' } })).toMatchObject({ via: 'helper', machine: FISH, kind: 'away', noReattach: true, tmux: { reason: 'sessionUnderTmux' } })
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): a password sign-in the app cannot run starts nothing, whatever the tab's standing (it was a NOT-YET reason, on the usual path).
  it('a password sign-in the app cannot run: nothing starts, with its own reason, before the tmux standing', () => {
    expect(route({ ssh: { ...PERSISTENT, password: 'x' } as SSHOptions, passwordSignIn: 'no program' })).toMatchObject({ via: 'nothing', reason: 'password' })
    expect(route({ ssh: { ...PERSISTENT, password: 'x' } as SSHOptions, passwordSignIn: 'ssh is older than 8.4', oldSsh: true })).toMatchObject({ via: 'nothing', reason: 'oldSsh' })
  })

  // 2.1.3-beta.39 (lane LEG39, PR 4): a command that opens a shell the table does not take is refused, not on the NOT-YET list: nothing starts
  // for a NEW session, and the reason is its own. A session an earlier build left under tmux is attached to first: the attach step never runs
  // the command, so the command is no reason to leave that session running with no way to reach it or end it.
  it('a command that opens a shell the table does not take: a session left under tmux is attached to; a new session starts nothing, saying its own reason', () => {
    for (const standing of [OWN, RESTORED, CONFIG]) {
      expect(route({ standing, ssh: { ...PERSISTENT, postCommand: 'su -' } }), JSON.stringify(standing)).toMatchObject({ via: 'helper', noReattach: true, tmux: { why: expect.any(String) } })
      expect(route({ standing, ssh: { ...PERSISTENT, postCommand: 'exec zsh' } })).toMatchObject({ via: 'helper', tmux: { why: expect.any(String) } })
    }
    // The start after the none mark has no standing that reads as under tmux: it is a new session's, and is refused.
    expect(route({ standing: NEW, ssh: { ...PERSISTENT, postCommand: 'su -' } })).toMatchObject({ via: 'nothing', reason: 'postCommandOpens' })
    expect(route({ standing: RESTORED, machine: ON, ssh: { ...PERSISTENT, postCommand: 'su -' } })).toMatchObject({ via: 'nothing', reason: 'postCommandOpens' })
  })

  it('a saved password the app cannot use: nothing starts', () => {
    expect(route({ ssh: { ...PERSISTENT, password: 'x' } as SSHOptions, passwordSignIn: null, savedPassword: 'none saved here' })).toMatchObject({ via: 'nothing', reason: 'passwordSaved' })
  })
})

// 2.1.3-beta.39 (containers PR 2 merged with this lane). The order is the tmux lane's contract (tmux-reattach.ts, session.ts
// remoteLaunchSpec): a tab whose session an earlier build left under tmux starts with the attach step first in its launch, and
// that step ends the launch with status 0 after an attach and on the none mark, so neither the post-connect wrapper nor the CLI
// ever runs there. Where no session is left the step says so, main starts the tab again with its path set to `clock`, and no
// standing reads it as under tmux: that start is the container's. The attach is never a second CLI on the machine.
describe('a container config whose session an earlier build left under tmux: the step first, the container route after', () => {
  const ENTRY = { name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 5 } as const
  const KEPT: RemoteMachineRecord = { ...LINUX, containers: [ENTRY] }
  const KEPT_ON: RemoteMachineRecord = { ...KEPT, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }
  // The three ways a config names its container (container-target.ts).
  const SHAPES: ReadonlyArray<readonly [string, SSHOptions]> = [
    ['a Runtime of type container', { ...PERSISTENT, runtime: { type: 'container', container: 'box' } } as SSHOptions],
    ['a containerRef', { ...PERSISTENT, containerRef: 'maps-dev' } as SSHOptions],
    ['a docker exec line in its command', { ...PERSISTENT, postCommand: 'sudo docker exec -it dev bash' }],
  ]
  const standings = [['sessionUnderTmux', OWN], ['restoredUnmarked', RESTORED], ['configUnderTmux', CONFIG]] as const

  for (const [shape, ssh] of SHAPES) {
    for (const [reason, standing] of standings) {
      it(`${shape}, ${reason}: the helper attaches on the machine (the away clock, not kept), and the route says it is a container config`, () => {
        const r = route({ ssh, standing, machine: KEPT })
        expect(r).toEqual({ via: 'helper', machine: KEPT, kind: 'away', noReattach: true, tmux: { ...tmux(reason), containerConfig: true } })
        expect(r).not.toHaveProperty('container')
      })
    }

    it(`${shape}: with no tmux standing (the start after the none mark, or a new tab) it takes its container route, never anchored`, () => {
      for (const machine of [KEPT, KEPT_ON]) {
        const r = route({ ssh, standing: NEW, machine })
        expect(r).toMatchObject({ via: 'helper', kind: 'away', noReattach: true, container: { entry: { engine: 'docker' } } })
        expect(r).not.toHaveProperty('tmux')
        expect(r).not.toHaveProperty('anchored')
      }
      // Where logind reads `on` a restore names no session under tmux: the container route, as any new tab.
      const restored = route({ ssh, standing: RESTORED, machine: KEPT_ON })
      expect(restored).toMatchObject({ via: 'helper', container: { entry: { engine: 'docker' } } })
      expect(restored).not.toHaveProperty('tmux')
    })

    it(`${shape}: where logind ends processes at logout (on) its attach is anchored, as every tab's under tmux there`, () => {
      expect(route({ ssh, standing: OWN, machine: KEPT_ON })).toEqual({ via: 'helper', machine: KEPT_ON, kind: 'away', anchored: true, noReattach: true, tmux: { ...tmux('sessionUnderTmux'), containerConfig: true } })
    })

    it(`${shape}: a Terminal only tab, a helper-only tab and a kept tab have no tmux session to attach to: the container route`, () => {
      const rs = [
        route({ ssh, standing: OWN, machine: KEPT, shellOnly: true }),
        route({ ssh, standing: OWN, machine: KEPT, helperOnly: true }),
        route({ ssh, standing: { ...OWN, marked: true }, machine: KEPT }),
      ]
      for (const r of rs) {
        expect(r).toMatchObject({ via: 'helper', container: { entry: { engine: 'docker' } } })
        expect(r).not.toHaveProperty('tmux')
      }
    })
  }

  it('a config with no container under tmux has no containerConfig on its tmux field', () => {
    expect(route({ standing: OWN })).toEqual({ via: 'helper', machine: LINUX, kind: 'away', noReattach: true, tmux: tmux('sessionUnderTmux') })
  })

  it('the container rules that refuse still come first: a name its machine keeps no entry for, a name that does not read, a command kept on the usual path', () => {
    expect(route({ ssh: { ...PERSISTENT, containerRef: 'other-box' } as SSHOptions, standing: OWN, machine: KEPT })).toMatchObject({ via: 'nothing', reason: 'containerNotFound' })
    expect(route({ ssh: { ...PERSISTENT, containerRef: 'bad name' } as SSHOptions, standing: OWN, machine: KEPT })).toMatchObject({ via: 'nothing', reason: 'containerUnread' })
    // A container config with a command of its own under a tmux standing: the tmux attach, which runs no step (the session it left runs in the container, the attach is the machine's); the start after the none mark takes the container route and its step.
    const withCommand = route({ ssh: { ...PERSISTENT, postCommand: 'cd work', runtime: { type: 'container', container: 'box' } } as SSHOptions, standing: OWN, machine: KEPT })
    expect(withCommand).toMatchObject({ via: 'helper', kind: 'away', noReattach: true, tmux: { reason: 'sessionUnderTmux', containerConfig: true } })
    expect(withCommand).not.toHaveProperty('step')
    expect(withCommand).not.toHaveProperty('container')
    // A Windows machine has no tmux: a container config there takes the container route (2.1.3-beta.39, CON39 PR 4), never a tmux one.
    expect(route({ ssh: SHAPES[0][1], standing: OWN, machine: WINDOWS })).toMatchObject({ via: 'helper', kind: 'away', container: { entry: expect.anything() } })
    expect(route({ ssh: SHAPES[0][1], standing: OWN, machine: WINDOWS })).not.toHaveProperty('tmux')
  })
})

describe('a tab with no tmux under it never has the field', () => {
  it('a new tab, a kept tab and a plain SSH tab', () => {
    expect(route({ standing: NEW })).toEqual({ via: 'helper', machine: LINUX, kind: 'until-ended' })
    expect(route({ standing: { ...OWN, marked: true } })).toEqual({ via: 'helper', machine: LINUX, kind: 'until-ended' })
    expect(route({ ssh: { ...PERSISTENT, detachable: false }, standing: OWN })).toEqual({ via: 'helper', machine: LINUX, kind: 'away' })
  })

  it('a Terminal only tab, and the partner terminal beside any SSH tab', () => {
    for (const standing of [OWN, RESTORED, CONFIG]) expect(route({ shellOnly: true, standing })).toEqual({ via: 'helper', machine: LINUX, kind: 'away' })
  })

  it('a helper-only tab: it has no tmux session, so no standing holds it', () => {
    for (const standing of [OWN, RESTORED, CONFIG]) expect(route({ helperOnly: true, standing })).toEqual({ via: 'helper', machine: LINUX, kind: 'until-ended' })
  })

  it('a Windows machine has no tmux: a standing the app should never give there is ignored', () => {
    for (const standing of [OWN, RESTORED, CONFIG]) expect(route({ machine: WINDOWS, standing })).toMatchObject({ via: 'helper', kind: 'until-ended' })
    for (const standing of [OWN, RESTORED, CONFIG]) expect(route({ machine: WINDOWS, standing })).not.toHaveProperty('tmux')
  })
})
