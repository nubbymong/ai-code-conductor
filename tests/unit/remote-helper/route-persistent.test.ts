/**
 * The route for an SSH Persistent tab (plan 2.1.3-beta.19 section 1.2;
 * aicc_planning#437; D13): with the switch on, it goes through the session
 * helper, kept until it is ended, when every other check passes, the
 * machine's last Check read logind as not ending the user's processes at
 * logout, and the tab is not under tmux (its own session last started on the
 * usual path, or its config has a session there). A plain SSH tab keeps
 * beta.18's away clock. A marked tab never takes the usual path: where the
 * helper cannot take it, nothing starts and the tab says the step.
 */
import { describe, it, expect } from 'vitest'
import { MARKED_STEP, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import { logoutCleanUp, persistentNote, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'ubuntu.lan', port: 22, user: 'dev', label: 'Ubuntu', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const PERSISTENT: SSHOptions = { host: 'ubuntu.lan', port: 22, username: 'dev', remotePath: '~' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const NEW: PersistentStanding = { marked: false, sessionUnderTmux: false, configUnderTmux: false }
const MARKED: PersistentStanding = { marked: true, sessionUnderTmux: false, configUnderTmux: false }

const route = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', switchOn: true, ssh: PERSISTENT, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, standing: NEW, ...o })

describe('route: an SSH Persistent tab, switch on', () => {
  it('goes through the helper, kept until it is ended, on a machine whose logind does not end processes at logout', () => {
    expect(route()).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
  })

  it('needs no linger (the owner\'s Raspberry Pi 5\'s setup note 3: Linger no, KillUserProcesses no): admitted', () => {
    expect(route({ machine: { ...MACHINE, logind: { kill: 'no', exclude: '', linger: 'no' } } })).toMatchObject({ via: 'helper', kind: 'until-ended' })
  })

  it('a config that chose SSH Persistent explicitly goes the same way', () => {
    expect(route({ ssh: { ...PERSISTENT, detachable: true } })).toMatchObject({ via: 'helper', kind: 'until-ended' })
  })

  it('a user KillExcludeUsers names is admitted where KillUserProcesses is yes', () => {
    expect(route({ machine: { ...MACHINE, logind: { kill: 'yes', exclude: 'root dev', linger: 'no' } } })).toMatchObject({ via: 'helper' })
  })

  const today: Array<[string, Partial<RouteInput>, string]> = [
    ['its config has a tmux entry (or an open tab on the usual path)', { standing: { ...NEW, configUnderTmux: true } }, ROUTE_WHY.configUnderTmux],
    ['its own session last started on the usual path (a Restart, or a restored tab with no mark)', { standing: { ...NEW, sessionUnderTmux: true } }, ROUTE_WHY.sessionUnderTmux],
    ['logind ends the user\'s processes at logout (clean-up on)', { machine: { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'yes' } } }, ROUTE_WHY.cleanUpOn],
    // This build's Check read nothing (no loginctl, or no logind): no Check
    // changes that, so the reason never says to press Check.
    ['logind was not read at the last Check (clean-up unreadable)', { machine: { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } } }, ROUTE_WHY.cleanUpUnread],
    ['a record no Check of this build wrote (no logind at all)', { machine: { ...MACHINE, logind: undefined } }, ROUTE_WHY.cleanUpUnknown],
  ]
  for (const [name, over, why] of today) {
    it(`keeps today's path when ${name}, saying why`, () => {
      expect(route(over)).toEqual({ via: 'today', why })
    })
  }

  it('the reason for a tab under tmux names the step', () => {
    expect(ROUTE_WHY.sessionUnderTmux).toBe('this tab\'s session runs under tmux; End it to move this config to the helper')
  })
})

describe('route: a plain SSH tab keeps beta.18\'s away clock', () => {
  it('through the helper with the away kind, whatever logind says and whatever its standing', () => {
    expect(route({ ssh: PLAIN, machine: { ...MACHINE, logind: undefined }, standing: undefined })).toEqual({ via: 'helper', machine: { ...MACHINE, logind: undefined }, kind: 'away' })
    expect(route({ ssh: PLAIN, standing: { marked: true, sessionUnderTmux: true, configUnderTmux: true } })).toMatchObject({ via: 'helper', kind: 'away' })
  })
})

describe('route: a marked tab never takes the usual path', () => {
  const nothing: Array<[string, Partial<RouteInput>, string, string]> = [
    ['the switch off', { switchOn: false }, ROUTE_WHY.off, MARKED_STEP.switchOff],
    ['another helper on its machine (an update that changed it)', { machine: { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } } }, ROUTE_WHY.oldHelper, MARKED_STEP.check],
    ['a failed Check', { machine: { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } } }, ROUTE_WHY.notChecked, MARKED_STEP.check],
    ['no helper in this build', { bundledSha256: () => null }, ROUTE_WHY.noHelper, MARKED_STEP.check],
    // Removed since its session was kept: no card is left to End it on
    // (2.1.3-beta.19 final-head review), so the step is to close the tab.
    ['its machine not added (removed since)', { machine: undefined }, ROUTE_WHY.notAdded, MARKED_STEP.removed],
    // 2.1.3-beta.26 (planning #486; ADR-030 D8): a post-connect command
    // added since goes through (its next launch runs it, below), and from
    // planning #488 one with a sudo password saved for it too; Runtime
    // settings the app does not compose do not.
    ['Runtime settings the app does not compose, added since', { ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'bad name' } } }, ROUTE_WHY.containerUnread, MARKED_STEP.end],
  ]
  it('a post-connect command added since, with a sudo password saved for it or none: through the helper, still kept until it is ended', () => {
    expect(route({ standing: MARKED, ssh: { ...PERSISTENT, postCommand: 'cd /srv' } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    expect(route({ standing: MARKED, ssh: { ...PERSISTENT, postCommand: 'cd /srv', sudoPassword: 'pw' } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
  })
  for (const [name, over, why, step] of nothing) {
    it(`${name}: nothing starts, and the step is named`, () => {
      expect(route({ standing: MARKED, ...over })).toEqual({ via: 'nothing', why, step })
    })
  }

  it('the tmux and logind checks are for new sessions: a marked one is held already and goes through the helper', () => {
    expect(route({ standing: { marked: true, sessionUnderTmux: true, configUnderTmux: true }, machine: { ...MACHINE, logind: { kill: 'yes', exclude: '', linger: 'no' } } })).toMatchObject({ via: 'helper', kind: 'until-ended' })
  })

  it('the step for a removed machine names no Machines page action: no card is left there', () => {
    expect(MARKED_STEP.removed).toBe('close this tab and choose End, then open its config again')
    expect(MARKED_STEP.removed).not.toMatch(/End it on|press Check/i)
    // PR 763 fix round 7: the note's reason already says the machine is not
    // added, so the step does not say it again (no second colon either), and
    // it names End at the close question: Leave running would keep an entry
    // for a machine the app cannot find, which is never pruned.
    const note = `${ROUTE_WHY.notAdded}. Next: ${MARKED_STEP.removed}.`
    expect(note.match(/Machines page/g)).toHaveLength(1)
    expect(MARKED_STEP.removed).not.toContain(':')
    expect(MARKED_STEP.removed).toMatch(/choose End/)
    // An unmarked tab is not told a step: it takes the usual path.
    expect(route({ machine: undefined })).toEqual({ via: 'today', why: ROUTE_WHY.notAdded })
  })

  it('an unmarked tab with the switch off takes the usual path, as before', () => {
    expect(route({ switchOn: false })).toEqual({ via: 'today', why: ROUTE_WHY.off })
  })
})

describe('logind as the last Check read it', () => {
  const cases: Array<[RemoteMachineRecord['logind'], 'on' | 'off' | 'unknown' | 'unread']> = [
    [{ kill: 'no', exclude: '', linger: '' }, 'off'],
    [{ kill: 'yes', exclude: 'root', linger: 'yes' }, 'on'],
    [{ kill: 'yes', exclude: 'root dev', linger: 'no' }, 'off'],
    // This build's Check wrote it and read nothing: 'unread' (no Check mends it).
    [{ kill: '', exclude: 'root', linger: 'no' }, 'unread'],
    // No Check of this build wrote it: 'unknown' (a Check mends it).
    [undefined, 'unknown'],
  ]
  for (const [logind, want] of cases) {
    it(`${JSON.stringify(logind)} reads ${want}`, () => { expect(logoutCleanUp({ user: 'dev', logind })).toBe(want) })
  }
  it('the card says why SSH Persistent keeps the usual path, and nothing where it may go through the helper', () => {
    expect(persistentNote({ user: 'dev', logind: { kill: 'no', exclude: '', linger: 'no' } })).toBeUndefined()
    expect(persistentNote({ user: 'dev', logind: { kill: 'yes', exclude: 'root', linger: 'no' } })).toContain('KillUserProcesses yes, Linger no')
    expect(persistentNote({ user: 'dev', logind: undefined })).toContain('Press Check')
  })
  it('a Check that read nothing from logind is never told to press Check again', () => {
    const note = persistentNote({ user: 'dev', logind: { kill: '', exclude: '', linger: '' } })
    expect(note).toBe('SSH Persistent tabs keep the usual SSH path here: its last check got no answer from logind (no loginctl there, or no logind).')
    expect(note).not.toContain('Press Check')
    expect(ROUTE_WHY.cleanUpUnread).not.toMatch(/press Check/i)
  })
})
