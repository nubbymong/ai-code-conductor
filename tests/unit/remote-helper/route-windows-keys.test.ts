/**
 * 2.1.3-beta.30 (plan lane L1; planning #492): the two reasons a tab on a
 * Windows machine keeps the usual path, named ahead of the rules that give
 * them (plan steps L6.5 and C1 with section 12), so the lanes that add those
 * rules share one set of words. Lane L1 changes no route: no input gives
 * either reason yet.
 *
 * PURE: route.ts's words and routeSshTab, no machine.
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, PLAIN_WHY, ROUTE_WHY, routeSshTab, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const NEW_KEYS = ['windowsSudo', 'windowsShell'] as const

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const WINDOWS: RemoteMachineRecord = {
  ...LINUX, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', logind: undefined,
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows',
}
const PLAIN: SSHOptions = { host: 'box.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }

describe('the two Windows reasons have their words, their helper-only words and their steps', () => {
  it('each is a reason with a step; the sudo one has helper-only words; a plain terminal reads them as a CLI tab does', () => {
    for (const k of NEW_KEYS) {
      expect(ROUTE_WHY[k], k).toMatch(/\S/)
      expect(HELPER_ONLY_STEP[k], k).toMatch(/ then Restart$/)
    }
    expect(HELPER_ONLY_WHY.windowsSudo).toMatch(/\S/)
    expect(HELPER_ONLY_WHY.windowsShell).toBeUndefined()
    expect(Object.keys(PLAIN_WHY)).toEqual([])
  })

  it('the words, pinned so the lanes that add the rules (L6.5, and C1 with Q8) share them', () => {
    expect(ROUTE_WHY.windowsSudo).toBe('its config saves a sudo password and has a post-connect command, and on a Windows machine the session helper answers no sudo prompt in this preview (the sudo asks in the terminal)')
    expect(HELPER_ONLY_WHY.windowsSudo).toBe('its config saves a sudo password and has a post-connect command, and on a Windows machine the session helper answers no sudo prompt in this preview')
    expect(HELPER_ONLY_STEP.windowsSudo).toBe('remove its config\'s saved sudo password or its post-connect command, then Restart')
    expect(ROUTE_WHY.windowsShell).toBe('its Windows machine\'s ssh shell (its OpenSSH DefaultShell) is one the session helper does not run through in this preview')
    expect(HELPER_ONLY_STEP.windowsShell).toBe('set that machine\'s OpenSSH DefaultShell to a shell the session helper runs through, press Check on the Machines page, then Restart')
  })

  it('a helper-only tab\'s words name neither Claude Code nor the usual path; every word is plain ASCII with no dash of its own', () => {
    for (const k of NEW_KEYS) {
      const words = [ROUTE_WHY[k], HELPER_ONLY_WHY[k] ?? ROUTE_WHY[k], HELPER_ONLY_STEP[k]]
      expect(`${HELPER_ONLY_WHY[k] ?? ROUTE_WHY[k]} ${HELPER_ONLY_STEP[k]}`, k).not.toMatch(/Claude Code|usual SSH path/)
      for (const w of words) {
        expect(w, k).toMatch(/^[\x20-\x7e]+$/)
        expect(w, k).not.toContain(String.fromCharCode(0x2014))
        expect(w, k).not.toContain(' - ')
      }
    }
  })

  it('their keys are none the older route tests keep out (sudo, shellOnly, postCommand, a cleanUp reason)', () => {
    for (const k of NEW_KEYS) {
      expect(['sudo', 'shellOnly', 'postCommand']).not.toContain(k)
      expect(k.startsWith('cleanUp')).toBe(false)
    }
  })
})

describe('lane L1 changes no route: no input gives either Windows reason, but the one plan step L6.5 adds', () => {
  // 2.1.3-beta.30 (plan step L6.5): `windowsSudo` was given from there, to a
  // Windows record with a saved sudo password and a post-connect command
  // (windows-post-connect.test.ts has its table). 2.1.3-beta.38 (the remote
  // cutover): no input gives it; the tab goes through the helper all the same.
  it('a Windows record, a saved sudo password and a post-connect command: through the helper (windowsSudo is given by no rule from 2.1.3-beta.38)', () => {
    const r = routeSshTab({ platform: 'win32', switchOn: true, ssh: { ...PLAIN, postCommand: 'cd C:\\work', sudoPassword: 'pw' }, shellOnly: false, machine: WINDOWS, bundledSha256: () => SHA })
    expect(r).toEqual({ via: 'helper', machine: WINDOWS, kind: 'away' })
  })
  const inputs: Array<[string, Partial<RouteInput>]> = [
    ['a Linux machine', {}],
    ['a Windows record', { machine: WINDOWS }],
    ['a Windows record and a post-connect command', { machine: WINDOWS, ssh: { ...PLAIN, postCommand: 'cd C:\\work' } }],
    ['a Windows record, SSH Persistent', { machine: WINDOWS, ssh: { ...PLAIN, detachable: undefined } }],
    ['a Windows record in a plain terminal', { machine: WINDOWS, shellOnly: true }],
    ['a Windows record, helper only', { machine: WINDOWS, helperOnly: true }],
    ['a config whose remote OS is Windows', { ssh: { ...PLAIN, remoteOs: 'windows' } }],
    ['a config whose remote OS is Windows, with a saved sudo password and a post-connect command', { ssh: { ...PLAIN, remoteOs: 'windows', postCommand: 'whoami', sudoPassword: 'pw' } }],
    ['a Linux machine, a saved sudo password and a post-connect command that names sudo', { ssh: { ...PLAIN, postCommand: 'sudo true', sudoPassword: 'pw' } }],
  ]
  const words = new Set<string>(NEW_KEYS.flatMap((k) => [ROUTE_WHY[k], HELPER_ONLY_WHY[k] ?? ROUTE_WHY[k]]))

  it.each(inputs)('%s', (_name, over) => {
    const r = routeSshTab({ platform: 'win32', switchOn: true, ssh: PLAIN, shellOnly: false, machine: LINUX, bundledSha256: () => SHA, ...over })
    if (r.via !== 'helper') expect(words.has(r.why), r.why).toBe(false)
  })

  // 2.1.3-beta.30 (plan step L5.6): the record decides, not the config's remote OS.
  it('a config whose remote OS is Windows goes the way its machine\'s record says', () => {
    const plain = routeSshTab({ platform: 'win32', switchOn: true, ssh: PLAIN, shellOnly: false, machine: LINUX, bundledSha256: () => SHA })
    expect(routeSshTab({ platform: 'win32', switchOn: true, ssh: { ...PLAIN, remoteOs: 'windows' }, shellOnly: false, machine: LINUX, bundledSha256: () => SHA })).toEqual(plain)
    expect(plain.via).toBe('helper')
  })
})
