/**
 * Containers under machines (2.1.3-beta.39): a config names "machine >
 * container" in one field, `sshConfig.containerRef` (the container's name on
 * the machine the config's address names). This build writes no config with
 * it yet; every reader of a saved SSH block reads it now, so no config that
 * has it can run on the HOST by being read as a plain one.
 *
 * The route reads the name by the one name rule: a name that reads is a
 * container (the usual-path reason `container`, for a CLI tab and a Terminal
 * only tab alike: the session helper does not enter it yet), one that does not
 * read is `containerUnread` and starts nothing, as an unreadable Runtime does.
 */
import { describe, it, expect } from 'vitest'
import { routeSshTab, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const PLAIN: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const tab = (ssh: SSHOptions, shellOnly: boolean, o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh, shellOnly, machine: MACHINE, bundledSha256: () => SHA, ...o })
const withRef = (containerRef: unknown): SSHOptions => ({ ...PLAIN, containerRef } as SSHOptions)

describe('route: a config that names a container under its machine', () => {
  it.each([['a CLI tab', false], ['a Terminal only tab', true]])('%s: a name that reads is a container, on the usual path until the helper enters it', (_k, shellOnly) => {
    expect(tab(withRef('maps-dev'), shellOnly)).toMatchObject({ via: 'today', reason: 'container' })
  })

  it.each([['a CLI tab', false], ['a Terminal only tab', true]])('%s: a name that does not read starts nothing, saying Runtime not valid', (_k, shellOnly) => {
    for (const bad of ['bad name', 'a;b', '.hidden', '', '-x', ' maps-dev', 'maps-dev ', 'a'.repeat(256), 5, null, {}, ['a']]) {
      expect(tab(withRef(bad), shellOnly), JSON.stringify(bad)).toMatchObject({ via: 'nothing', reason: 'containerUnread' })
    }
  })

  it('a config with no containerRef is routed as before: a Terminal only tab goes through the helper, a CLI tab too', () => {
    expect(tab(PLAIN, true)).toMatchObject({ via: 'helper' })
    expect(tab(PLAIN, false)).toMatchObject({ via: 'helper' })
  })

  it('a machine not added still says so first: the reason is the machine\'s, not the container\'s', () => {
    expect(tab(withRef('maps-dev'), false, { machine: undefined })).toMatchObject({ via: 'nothing', reason: 'notAdded' })
  })
})
