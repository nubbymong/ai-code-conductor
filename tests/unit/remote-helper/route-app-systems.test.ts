/**
 * 2.1.3-beta.30 (planning #491, plan step L2.1): the route asks nothing of the
 * system the app runs on. Until beta.29 every SSH tab of an app on macOS or
 * Linux took the usual SSH path (and a helper-only tab started nothing),
 * because the remote sessions preview ran from the Windows app only. Now
 * each tab shape, and each reason the helper cannot take a tab, routes the
 * same from an app on macOS or Linux as from one on Windows, and no reason
 * or step sends the user to the app on Windows.
 *
 * Red before the change: on darwin and linux every case below read the
 * platform reason, and ROUTE_WHY and HELPER_ONLY_STEP had a `platform` key.
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const PERSISTENT: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const NEW: PersistentStanding = { marked: false, sessionUnderTmux: false, configUnderTmux: false }

const route = (platform: NodeJS.Platform, o: Partial<RouteInput> = {}) =>
  routeSshTab({ platform, switchOn: true, ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, ...o })

const OTHER_SYSTEMS: NodeJS.Platform[] = ['darwin', 'linux']

describe('route: the app on macOS or Linux takes the session helper as the app on Windows does', () => {
  it('a Claude Code tab, an SSH Persistent tab, a Terminal only tab, a partner terminal and a helper-only tab go through the helper', () => {
    for (const p of OTHER_SYSTEMS) {
      expect(route(p), p).toEqual({ via: 'helper', machine: MACHINE, kind: 'away' })
      expect(route(p, { ssh: PERSISTENT, standing: NEW }), p).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
      expect(route(p, { shellOnly: true }), p).toMatchObject({ via: 'helper', kind: 'away' })
      expect(route(p, { shellOnly: true, partner: true }), p).toMatchObject({ via: 'helper', kind: 'away' })
      expect(route(p, { helperOnly: true }), p).toEqual({ via: 'helper', machine: MACHINE, kind: 'away' })
    }
  })

  // Each tab shape and each reason, as the app on Windows routes it.
  const CASES: Array<[string, Partial<RouteInput>]> = [
    ['a Claude Code tab on SSH', {}],
    ['an SSH Persistent tab', { ssh: PERSISTENT, standing: NEW }],
    ['a marked SSH Persistent tab', { ssh: PERSISTENT, standing: { ...NEW, marked: true } }],
    ['a Terminal only tab', { shellOnly: true }],
    ['a partner terminal', { shellOnly: true, partner: true }],
    ['a helper-only tab', { helperOnly: true }],
    ['a helper-only SSH Persistent tab', { ssh: PERSISTENT, standing: NEW, helperOnly: true }],
    ['the switch off', { switchOn: false }],
    ['the switch off, a helper-only tab', { switchOn: false, helperOnly: true }],
    ['the switch off, a marked tab', { switchOn: false, ssh: PERSISTENT, standing: { ...NEW, marked: true } }],
    ['a machine not added', { machine: undefined }],
    ['a machine not checked', { machine: { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } } }],
    ['no helper for its row', { bundledSha256: () => null }],
    ['another helper there', { machine: { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } } }],
    ['a Windows host', { ssh: { ...PLAIN, remoteOs: 'windows' } }],
    ['a container', { ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } }],
    ['a config under tmux', { ssh: PERSISTENT, standing: { ...NEW, configUnderTmux: true } }],
  ]
  for (const [name, over] of CASES) {
    it(`${name}: the same route on darwin and linux as on win32`, () => {
      const onWindows = route('win32', over)
      for (const p of OTHER_SYSTEMS) expect(route(p, over), p).toEqual(onWindows)
    })
  }

  it('no reason or step names the app\'s own system, and none sends the user to the app on Windows', () => {
    expect(Object.keys(ROUTE_WHY)).not.toContain('platform')
    expect(Object.keys(HELPER_ONLY_STEP)).not.toContain('platform')
    const words = [...Object.values(ROUTE_WHY), ...Object.values(HELPER_ONLY_WHY), ...Object.values(HELPER_ONLY_STEP)]
    for (const w of words) expect(w).not.toMatch(/from Windows only|the app on Windows|run from Windows/i)
  })
})
