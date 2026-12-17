/**
 * The route for an SSH Persistent tab (plan 2.1.3-beta.19 section 1.2;
 * D13): with the switch on, it goes through the session
 * helper, kept until it is ended, when every other check passes, the
 * machine's last Check read logind as not ending the user's processes at
 * logout, and the tab is not under tmux (its own session last started on the
 * usual path, or its config has a session there). A plain SSH tab keeps
 * beta.18's away clock. A marked tab never takes the usual path: where the
 * helper cannot take it, nothing starts and the tab says the step.
 *
 * Where logind ends the user's processes at logout, an SSH
 * Persistent tab goes through the helper all the same, not kept (the away
 * clock, `noReattach`), and every tab's holder there starts from an exec kept
 * open for it (`anchored`). Its review (MAJOR): where logind gave the Check
 * no answer, every tab keeps what it had before: an SSH Persistent tab the
 * usual path (`cleanUpUnread`), any other the one-shot hold.
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, MARKED_STEP, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput, type RouteReason } from '../../../src/main/remote-helper/route'
import { logoutCleanUp, persistentNote, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

/** 2.1.3-beta.38 (the remote cutover): the key of a reason's words (with any
 *  detail after a colon), as the route now carries it beside them. */
const keyOf = (why: string): RouteReason => (Object.keys(ROUTE_WHY) as RouteReason[]).find((k) => why === ROUTE_WHY[k] || why.startsWith(`${ROUTE_WHY[k]}: `))!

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

const route = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PERSISTENT, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, standing: NEW, ...o })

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

  // 2.1.3-beta.39 (lane LEG39, PR 1): the helper attaches to such a session
  // (tmux-reattach.ts); the tab is not kept by the helper, tmux keeps its session.
  const underTmux: Array<[string, Partial<RouteInput>, string]> = [
    ['its own session was left running under tmux (a Re-attach, or its entry in the left-running list)', { standing: { ...NEW, configUnderTmux: true } }, ROUTE_WHY.configUnderTmux],
    ['its own session last started on the usual path this run (a Restart)', { standing: { ...NEW, sessionUnderTmux: true } }, ROUTE_WHY.sessionUnderTmux],
    // A restored tab with no mark has a reason of its own.
    ['the restore brought it back with no mark (a machine whose logind does not end processes at logout)', { standing: { ...NEW, restoredUnmarked: true } }, ROUTE_WHY.restoredUnmarked],
    ['the restore brought it back with no mark (a machine whose logind gave the Check no answer)', { standing: { ...NEW, restoredUnmarked: true }, machine: { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } } }, ROUTE_WHY.restoredUnmarked],
  ]
  for (const [name, over, why] of underTmux) {
    it(`goes through the helper, not kept, with its session under tmux named, when ${name}`, () => {
      expect(route(over)).toMatchObject({ via: 'helper', kind: 'away', noReattach: true, tmux: { reason: keyOf(why), why } })
    })
  }

  // 2.1.3-beta.38 (the remote cutover): kept today's path until then; now nothing starts (Not checked, Check).
  it('starts nothing when a record no Check of this build wrote (no logind at all), saying why and the Check', () => {
    expect(route({ machine: { ...MACHINE, logind: undefined } })).toEqual({ via: 'nothing', reason: 'cleanUpUnknown', why: ROUTE_WHY.cleanUpUnknown, step: HELPER_ONLY_STEP.cleanUpUnknown })
  })

  // The note of a tab under tmux goes out only once the attach is confirmed (index.ts: the step's
  // mark), so its three reasons say what the tab IS: attached to its own session under tmux, and
  // how the app came to attach it. None says "may" (a tab with no session there gets no note) and
  // none says "its config" (each tab attaches to the session of its own id).
  it('the reasons for a tab under tmux say the tab is attached to its own session there, and how it came to be', () => {
    expect(ROUTE_WHY.sessionUnderTmux).toBe('this tab\'s own session was started under tmux, and still runs there')
    expect(ROUTE_WHY.restoredUnmarked).toBe('this tab came back from the last run with no mark of the session helper, and its session there runs under tmux')
    expect(ROUTE_WHY.configUnderTmux).toBe('this tab\'s own session was left running under tmux on its machine')
    for (const k of ['sessionUnderTmux', 'restoredUnmarked', 'configUnderTmux'] as const) expect(ROUTE_WHY[k], k).not.toMatch(/\bmay\b|its config|End it/)
  })
})

describe('route: an SSH Persistent tab its machine cannot keep (P3 on a clean-up host, its fallback)', () => {
  const ON: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }
  const UNREAD: RemoteMachineRecord = { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } }

  it('logind ends the user\'s processes at logout (on): through the helper with the away clock, not kept, its holder anchored', () => {
    expect(route({ machine: ON })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true, noReattach: true })
    expect(route({ machine: { ...ON, logind: { kill: 'yes', exclude: 'root', linger: 'yes' } } })).toMatchObject({ via: 'helper', kind: 'away', anchored: true, noReattach: true })
  })

  // Nothing measured a holder there, and
  // processes outlive a logout where there is no logind: as before.
  // 2.1.3-beta.38 (the remote cutover): the usual path, saying why, until
  // then; now through the helper not kept, on the one-shot hold, as a helper-only
  // tab went (a known issue: no re-attach there).
  it('logind gave the Check no answer (unread): through the helper not kept, on the one-shot hold', () => {
    expect(route({ machine: UNREAD })).toEqual({ via: 'helper', machine: UNREAD, kind: 'away', noReattach: true })
    expect(route({ ssh: { ...PERSISTENT, detachable: true }, machine: UNREAD })).toEqual({ via: 'helper', machine: UNREAD, kind: 'away', noReattach: true })
    expect(ROUTE_WHY.cleanUpUnread).toBe("its machine's last check got no answer from logind (no loginctl there, or no logind), so an SSH Persistent session there runs through the session helper not kept")
  })

  it('a config that chose SSH Persistent explicitly goes the same way', () => {
    expect(route({ ssh: { ...PERSISTENT, detachable: true }, machine: ON })).toMatchObject({ kind: 'away', anchored: true, noReattach: true })
  })

  it('logind off, or the user excluded: kept until it is ended, with no anchor', () => {
    expect(route()).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    expect(route({ machine: { ...ON, logind: { kill: 'yes', exclude: 'root dev', linger: 'no' } } })).toEqual({ via: 'helper', machine: { ...ON, logind: { kill: 'yes', exclude: 'root dev', linger: 'no' } }, kind: 'until-ended' })
  })

  it('a plain SSH tab there keeps its away clock, anchored where logind reads on, on the one-shot hold where it gave no answer', () => {
    expect(route({ ssh: PLAIN, machine: ON })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true })
    expect(route({ ssh: PLAIN, machine: UNREAD })).toEqual({ via: 'helper', machine: UNREAD, kind: 'away' })
    // A record no Check of this build wrote: as before (a Check reads logind).
    expect(route({ ssh: PLAIN, machine: { ...MACHINE, logind: undefined } })).toEqual({ via: 'helper', machine: { ...MACHINE, logind: undefined }, kind: 'away' })
  })

  it('a restored tab with no mark names no tmux session where logind reads on (none there outlived its connection), and names one where it gave no answer', () => {
    expect(route({ machine: ON, standing: { ...NEW, restoredUnmarked: true } })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true, noReattach: true })
    expect(route({ machine: UNREAD, standing: { ...NEW, restoredUnmarked: true } })).toEqual({ via: 'helper', machine: UNREAD, kind: 'away', noReattach: true, tmux: { reason: 'restoredUnmarked', why: ROUTE_WHY.restoredUnmarked } })
  })

  it('a session started on the usual path this run, or one left running, is attached to on any machine, its holder anchored where logind reads on', () => {
    expect(route({ machine: ON, standing: { ...NEW, sessionUnderTmux: true } })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true, noReattach: true, tmux: { reason: 'sessionUnderTmux', why: ROUTE_WHY.sessionUnderTmux } })
    expect(route({ machine: ON, standing: { ...NEW, configUnderTmux: true } })).toEqual({ via: 'helper', machine: ON, kind: 'away', anchored: true, noReattach: true, tmux: { reason: 'configUnderTmux', why: ROUTE_WHY.configUnderTmux } })
  })

  it('a marked tab there is attached to as before: kept until it is ended, with no anchor', () => {
    expect(route({ machine: ON, standing: MARKED })).toEqual({ via: 'helper', machine: ON, kind: 'until-ended' })
  })

  it('the logind reasons that keep it on the usual path: a record no Check of this build wrote, and a Check logind gave no answer', () => {
    expect(Object.keys(ROUTE_WHY).filter((k) => k.startsWith('cleanUp'))).toEqual(['cleanUpUnknown', 'cleanUpUnread'])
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
    ['a failed Check', { machine: { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } } }, ROUTE_WHY.notChecked, MARKED_STEP.check],
    ['no helper in this build', { bundledSha256: () => null }, ROUTE_WHY.noHelper, MARKED_STEP.check],
    // Removed since its session was kept: no card is left to End it on
    // (2.1.3-beta.19 final-head review), so the step is to close the tab.
    ['its machine not added (removed since)', { machine: undefined }, ROUTE_WHY.notAdded, MARKED_STEP.removed],
    // 2.1.3-beta.26 (ADR-030 D8): a post-connect command
    // added since goes through (its next launch runs it, below), and so does
    // one with a sudo password saved for it too; Runtime
    // settings the app does not compose do not.
    ['Runtime settings the app does not compose, added since', { ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'bad name' } } }, ROUTE_WHY.containerUnread, MARKED_STEP.end],
  ]
  // 2.1.3-beta.32 (lane L15): another helper on its machine (an
  // update that changed it) no longer stops it with a step: through the
  // helper, kept, waiting while the app updates that helper.
  it('another helper on its machine (an update that changed it): through the helper, kept, waiting for the update', () => {
    const other = { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } }
    expect(route({ standing: MARKED, machine: other })).toEqual({ via: 'helper', machine: other, kind: 'until-ended', otherHelper: true })
  })
  it('a post-connect command added since, with a sudo password saved for it or none: through the helper, still kept until it is ended', () => {
    expect(route({ standing: MARKED, ssh: { ...PERSISTENT, postCommand: 'cd /srv' } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
    expect(route({ standing: MARKED, ssh: { ...PERSISTENT, postCommand: 'cd /srv', sudoPassword: 'pw' } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
  })
  for (const [name, over, why, step] of nothing) {
    it(`${name}: nothing starts, and the step is named`, () => {
      expect(route({ standing: MARKED, ...over })).toEqual({ via: 'nothing', reason: keyOf(why), why, step })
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
    // 2.1.3-beta.38 (the remote cutover): an unmarked tab starts nothing too, with the step that adds it (the tab says Needs helper, Install).
    expect(route({ machine: undefined })).toEqual({ via: 'nothing', reason: 'notAdded', why: ROUTE_WHY.notAdded, step: HELPER_ONLY_STEP.notAdded })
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
  it('the card says why SSH Persistent tabs are not kept, or start nothing until a Check, and nothing where they are kept until ended', () => {
    expect(persistentNote({ user: 'dev', logind: { kill: 'no', exclude: '', linger: 'no' } })).toBeUndefined()
    // Through the helper, not kept (no re-attach).
    expect(persistentNote({ user: 'dev', logind: { kill: 'yes', exclude: 'root', linger: 'no' } })).toBe('SSH Persistent tabs are not kept here (no re-attach): a session ends with its tab, a quit or a lost connection, and its next start carries on its conversation. Its logind ends your processes when you log out (KillUserProcesses yes, Linger no).')
    expect(persistentNote({ user: 'dev', logind: undefined })).toBe('SSH Persistent tabs start nothing here: its last check did not read whether logind ends your processes when you log out. Press Check.')
  })
  // Such a machine kept SSH Persistent tabs
  // on the usual path (a Codex one, with none, was not kept); from
  // 2.1.3-beta.38 (the remote cutover, its fix round) every one goes through
  // the helper not kept, as the card says. The Check reads the logind
  // manager's settings, not the ssh login's session, so an sshd's UsePAM is
  // no cause of a check with no answer.
  it('a Check that read nothing from logind is never told to press Check again, and names no ssh login setting as the cause', () => {
    const note = persistentNote({ user: 'dev', logind: { kill: '', exclude: '', linger: '' } })
    expect(note).toBe('SSH Persistent tabs are not kept here (no re-attach): they go through the session helper, and a session ends with its tab, a quit or a lost connection. Its last check got no answer from logind (no loginctl there, or no logind).')
    expect(note).not.toContain('Press Check')
    expect(note).not.toMatch(/UsePAM|logind session/)
  })
})

// 2.1.3-beta.29 (plan decision D8, step L4.3): a Mac has no logind or loginctl, so its Check reads nothing
// there, and a holder on it outlives the login that started it (probe P3; the CI leg keeps a session
// through a quit on every aggregate). A Darwin record reads `off`, so an SSH Persistent tab on a Mac is
// kept until it is ended, and its card has no note. A Linux record reads as it always has.
describe('a Mac: its processes outlive a logout', () => {
  const MAC_SHA = 'c'.repeat(64)
  const MAC: RemoteMachineRecord = {
    ...MACHINE, host: 'mac.lan', label: 'Mac', os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', claudePath: '/opt/homebrew/bin/claude',
    helper: { path: 'darwin-arm64/aicc-helper', version: '0.1.0', sha256: MAC_SHA, folder: `0.1.0-${MAC_SHA.slice(0, 12)}` },
    logind: { kill: '', exclude: '', linger: '' },
  }
  const onMac = (o: Partial<RouteInput> = {}) => route({ machine: MAC, ssh: { ...PERSISTENT, host: 'mac.lan' }, bundledSha256: (h) => (h.os === 'Darwin' && h.arch === 'arm64' ? MAC_SHA : null), ...o })

  it('a Darwin record reads off whatever its Check read of logind, and its card has no note', () => {
    for (const logind of [{ kill: '', exclude: '', linger: '' }, undefined, { kill: 'yes', exclude: 'root', linger: 'no' }]) {
      expect(logoutCleanUp({ os: 'Darwin', user: 'dev', logind }), JSON.stringify(logind)).toBe('off')
      expect(persistentNote({ os: 'Darwin', user: 'dev', logind }), JSON.stringify(logind)).toBeUndefined()
    }
  })

  // Review of L4 (NIT): the Linux side of the same change, with `os` given, so
  // only a Darwin record reads off. The two reads below are what a Mac's Check
  // leaves (nothing from logind, or no record of it).
  it('a Linux record reads unknown with no logind read and unread with an empty one, where the same reads on a Mac read off', () => {
    const empty = { kill: '', exclude: '', linger: '' }
    expect(logoutCleanUp({ os: 'Linux', user: 'dev', logind: undefined })).toBe('unknown')
    expect(logoutCleanUp({ os: 'Linux', user: 'dev', logind: empty })).toBe('unread')
    expect(logoutCleanUp({ os: 'Linux', user: 'dev', logind: { kill: 'yes', exclude: 'root', linger: 'no' } })).toBe('on')
    expect(logoutCleanUp({ os: 'Linux', user: 'dev', logind: { kill: 'no', exclude: '', linger: 'no' } })).toBe('off')
    expect(persistentNote({ os: 'Linux', user: 'dev', logind: undefined })).toContain('Press Check')
    expect(persistentNote({ os: 'Linux', user: 'dev', logind: empty })).toContain('no loginctl there, or no logind')
    for (const logind of [undefined, empty]) {
      expect(logoutCleanUp({ os: 'Darwin', user: 'dev', logind })).toBe('off')
      // 2.1.3-beta.38: unknown starts nothing (Not checked, Check); unread goes through the helper not kept.
      expect(route({ machine: { ...MACHINE, os: 'Linux', logind } })).toMatchObject(logind === undefined ? { via: 'nothing' } : { via: 'helper', noReattach: true })
      expect(onMac({ machine: { ...MAC, logind } })).toMatchObject({ via: 'helper', kind: 'until-ended' })
    }
  })

  it('an SSH Persistent tab on it goes through the helper, kept until it is ended, with no anchor', () => {
    expect(onMac()).toEqual({ via: 'helper', machine: MAC, kind: 'until-ended' })
    expect(onMac({ machine: { ...MAC, logind: undefined } })).toEqual({ via: 'helper', machine: { ...MAC, logind: undefined }, kind: 'until-ended' })
  })

  it('a plain SSH tab on it keeps its away clock, with no anchor', () => {
    expect(onMac({ ssh: { ...PLAIN, host: 'mac.lan' } })).toEqual({ via: 'helper', machine: MAC, kind: 'away' })
  })
})
