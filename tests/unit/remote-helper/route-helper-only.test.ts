/**
 * 2.1.3-beta.25 plan phase 2 (question Q1, decided): the
 * route for a tab whose provider runs on another machine through the session
 * helper only (its remote launch's `helperOnly`: Codex). Against every reason
 * the helper cannot take a tab, such a tab never takes the usual path:
 * nothing starts, and the tab says the step that mends it. Its own session
 * never runs under tmux; its config's tmux session still holds it. Where
 * every check passes it goes through the helper exactly as a Claude Code tab
 * does.
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, MARKED_STEP, PASSWORD_SIGN_IN_ABSENT, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput, type UsualPathReason } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/usr/bin/codex', version: '0.157.1' },
}
const PERSISTENT: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const NEW: PersistentStanding = { marked: false, sessionUnderTmux: false, configUnderTmux: false }

const WINDOWS: RemoteMachineRecord = { ...MACHINE, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', os: 'Windows', shell: 'powershell', shellIsSh: false, home: 'C:\\Users\\dev' }
const codexTab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, helperOnly: true, ...o })
const claudeTab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, ...o })

/** Every reason the helper cannot take a tab, as a plain SSH tab and an SSH Persistent one meet it. */
const REASONS: Array<[keyof typeof ROUTE_WHY, Partial<RouteInput>]> = [
  // 2.1.3-beta.30: the app's own system is no reason any more
  // (route-app-systems.test.ts).
  // 2.1.3-beta.26: a plain terminal is no reason any more: it
  // goes through the helper too (route-plain-terminal.test.ts).
  // 2.1.3-beta.39 (containers under machines): a container goes through the helper placed in it (route-container-ref.test.ts); a Windows machine's does not yet.
  ['windowsContainer', { ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } }, machine: WINDOWS }],
  ['windowsContainer', { ssh: { ...PLAIN, postCommand: 'sudo docker exec -it dev bash' }, machine: WINDOWS }],
  // 2.1.3-beta.26: a Runtime the app does not compose (the
  // helper would start the CLI on the machine itself).
  ['containerUnread', { ssh: { ...PLAIN, runtime: { type: 'container', container: 'bad name' } } }],
  // 2.1.3-beta.26 (ADR-030 D8): a post-connect command is no
  // reason any more; the one left with it is a Terminal only tab's (and
  // a sudo password saved for it is none: the helper answers
  // its sudo).
  ['postCommandShell', { ssh: { ...PLAIN, postCommand: 'cd /srv && source env' }, machine: { ...MACHINE, shell: '/usr/bin/fish', shellIsSh: false } }],
  ['password', { ssh: { ...PLAIN, password: 'pw' } }],
  ['notAdded', { machine: undefined }],
  ['notChecked', { machine: { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } } }],
  ['noHelper', { bundledSha256: () => null }],
  // 2.1.3-beta.32 (lane L15): a reason only once the app's own update failed.
  ['oldHelper', { machine: { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } }, otherHelperFailed: true }],
  // Logind on, or not read, is no reason any more (below); a record no Check of this build wrote is.
  ['cleanUpUnknown', { ssh: PERSISTENT, standing: NEW, machine: { ...MACHINE, logind: undefined } }],
]

/** 2.1.3-beta.38 (the remote cutover): the reasons a Claude Code tab starts
 *  nothing for too (its machine is not ready, or the old path refuses it);
 *  every other one here is on the NOT-YET list, and still takes the usual
 *  path. */
const CLAUDE_STARTS_NOTHING = new Set<keyof typeof ROUTE_WHY>(['containerUnread', 'notAdded', 'notChecked', 'noHelper', 'oldHelper', 'cleanUpUnknown'])

describe('route: a helper-only (Codex) tab never takes the usual path', () => {
  for (const [reason, over] of REASONS) {
    it(`${reason}: nothing starts, the reason is said, and the step that mends it`, () => {
      // 2.1.3-beta.26: a password's reason names why its sign-in cannot run (here: none plugged in).
      const detail = reason === 'password' ? `: ${PASSWORD_SIGN_IN_ABSENT}` : ''
      // The same tab of a provider with a usual path takes it, for a reason on the NOT-YET list; for any other it starts nothing too.
      expect(claudeTab(over)).toEqual(CLAUDE_STARTS_NOTHING.has(reason) ? { via: 'nothing', reason, why: ROUTE_WHY[reason], step: HELPER_ONLY_STEP[reason] } : { via: 'today', reason, why: `${ROUTE_WHY[reason]}${detail}` })
      expect(codexTab(over)).toEqual({ via: 'nothing', reason, why: `${HELPER_ONLY_WHY[reason] ?? ROUTE_WHY[reason]}${detail}`, step: HELPER_ONLY_STEP[reason] })
    })
  }

  // 2.1.3-beta.29 (plan steps L4.1 and L4.7): a machine's helper is its row's (its system and
  // architecture), so the no-helper words say so. 2.1.3-beta.30 (plan step L5.6): a Windows machine is
  // read from its record, so no reason names a config's remote OS.
  it('the no-helper reason and step name a machine by its system and architecture; no reason names a remote OS', () => {
    expect(Object.keys(ROUTE_WHY)).not.toContain('windowsHost')
    expect(Object.values(ROUTE_WHY).some((w) => /remote OS/.test(w))).toBe(false)
    expect(ROUTE_WHY.noHelper).toBe("this build of the app carries no session helper for its machine's system and architecture")
    expect(HELPER_ONLY_STEP.noHelper).toBe('use a machine whose system and architecture this build carries a session helper for')
  })

  it('every reason the route can give has a step, and none of the words name Claude Code or the usual path', () => {
    // 2.1.3-beta.39 (lane LEG39, PR 1): the three reasons of a tab attached under tmux are no reason to start nothing: a tab
    // gets them as the words of its note once attached, and has no step (HELPER_ONLY_STEP does not list them).
    const underTmux = ['sessionUnderTmux', 'restoredUnmarked', 'configUnderTmux']
    for (const reason of Object.keys(ROUTE_WHY).filter((k) => !underTmux.includes(k)) as UsualPathReason[]) {
      expect(HELPER_ONLY_STEP[reason], reason).toMatch(/\S/)
      const why = HELPER_ONLY_WHY[reason] ?? ROUTE_WHY[reason]
      expect(`${why} ${HELPER_ONLY_STEP[reason]}`, reason).not.toMatch(/Claude Code|usual SSH path/)
    }
    for (const reason of underTmux as Array<keyof typeof ROUTE_WHY>) {
      expect(Object.keys(HELPER_ONLY_STEP), reason).not.toContain(reason)
      expect(HELPER_ONLY_WHY[reason] ?? ROUTE_WHY[reason], reason).not.toMatch(/Claude Code|usual SSH path/)
    }
  })

  // 2.1.3-beta.39 (lane LEG39, PR 1): a Claude Code tab with such a session
  // is attached to through the helper (not kept); a Codex one has none, nor
  // does its config's (a left-running session is a Claude Code session's).
  it('its own session never runs under tmux, so a Restart, a restore with no mark or a config with a session left running holds it to nothing', () => {
    expect(claudeTab({ ssh: PERSISTENT, standing: { ...NEW, sessionUnderTmux: true } })).toMatchObject({ via: 'helper', kind: 'away', noReattach: true, tmux: { reason: 'sessionUnderTmux' } })
    expect(codexTab({ ssh: PERSISTENT, standing: { ...NEW, sessionUnderTmux: true } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    // A restore with no mark has a reason of its own.
    expect(claudeTab({ ssh: PERSISTENT, standing: { ...NEW, restoredUnmarked: true } })).toMatchObject({ via: 'helper', kind: 'away', noReattach: true, tmux: { reason: 'restoredUnmarked' } })
    expect(codexTab({ ssh: PERSISTENT, standing: { ...NEW, restoredUnmarked: true } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    expect(claudeTab({ ssh: PERSISTENT, standing: { ...NEW, configUnderTmux: true } })).toMatchObject({ via: 'helper', kind: 'away', noReattach: true, tmux: { reason: 'configUnderTmux' } })
    expect(codexTab({ ssh: PERSISTENT, standing: { ...NEW, configUnderTmux: true } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
  })

  // P3 on a clean-up host, its fallback: a Codex SSH
  // Persistent tab there goes through the helper as a Claude Code one does,
  // not kept, where it used to start nothing.
  it('SSH Persistent on a machine whose logind ends your processes at logout: through the helper, not kept, anchored, as a Claude Code tab', () => {
    const machine = { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }
    expect(codexTab({ ssh: PERSISTENT, standing: NEW, machine })).toEqual({ via: 'helper', machine, kind: 'away', anchored: true, noReattach: true })
    expect(codexTab({ ssh: PERSISTENT, standing: NEW, machine })).toEqual(claudeTab({ ssh: PERSISTENT, standing: NEW, machine }))
  })

  // Where logind gave the Check no answer, a
  // Codex SSH Persistent tab, which has no usual path and used to start
  // nothing, goes through the helper not kept, on the one-shot hold (no
  // anchor: nothing measured one there). 2.1.3-beta.38 (the remote
  // cutover): so does a Claude Code one, which kept the usual path before.
  it('SSH Persistent on a machine whose logind gave the Check no answer: through the helper, not kept, on the one-shot hold, as a Claude Code tab now', () => {
    const machine = { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } }
    expect(codexTab({ ssh: PERSISTENT, standing: NEW, machine })).toEqual({ via: 'helper', machine, kind: 'away', noReattach: true })
    expect(claudeTab({ ssh: PERSISTENT, standing: NEW, machine })).toEqual({ via: 'helper', machine, kind: 'away', noReattach: true })
    // A restored one with no mark too: its own session never ran under tmux.
    expect(codexTab({ ssh: PERSISTENT, standing: { ...NEW, restoredUnmarked: true }, machine })).toEqual({ via: 'helper', machine, kind: 'away', noReattach: true })
    // A plain SSH Codex tab there: the one-shot hold, as before.
    expect(codexTab({ machine })).toEqual({ via: 'helper', machine, kind: 'away' })
    // The words it would be given read for it all the same (never given).
    expect(HELPER_ONLY_WHY.cleanUpUnread).not.toMatch(/usual SSH path|Claude Code/)
  })

  it('kept by the helper (marked): the marked tab\'s step, never the usual path, in words that fit it', () => {
    const marked: PersistentStanding = { marked: true, sessionUnderTmux: false, configUnderTmux: false }
    // 2.1.3-beta.26: a post-connect command added since is
    // run by its next launch, and so is one with a sudo
    // password saved for it.
    expect(codexTab({ ssh: { ...PERSISTENT, postCommand: 'cd /srv' }, standing: marked })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    expect(codexTab({ ssh: { ...PERSISTENT, postCommand: 'cd /srv', sudoPassword: 'pw' }, standing: marked })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    expect(codexTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'bad name' } }, standing: marked })).toEqual({ via: 'nothing', reason: 'containerUnread', why: HELPER_ONLY_WHY.containerUnread, step: MARKED_STEP.end })
    expect(codexTab({ ssh: PERSISTENT, standing: marked, machine: undefined })).toEqual({ via: 'nothing', reason: 'notAdded', why: ROUTE_WHY.notAdded, step: MARKED_STEP.removed })
  })

  it('where every check passes: through the helper, the away clock for SSH and kept until ended for SSH Persistent, as a Claude Code tab', () => {
    expect(codexTab()).toEqual({ via: 'helper', machine: MACHINE, kind: 'away' })
    expect(codexTab({ ssh: PERSISTENT, standing: NEW })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    expect(codexTab({ ssh: PERSISTENT, standing: NEW })).toEqual(claudeTab({ ssh: PERSISTENT, standing: NEW }))
  })

  it('helperOnly absent or false reads as a provider with a usual path (Claude Code\'s route is unchanged)', () => {
    for (const [, over] of REASONS) expect(codexTab({ ...over, helperOnly: false })).toEqual(claudeTab(over))
  })
})
