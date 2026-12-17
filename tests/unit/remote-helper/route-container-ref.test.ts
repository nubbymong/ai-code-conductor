/**
 * Containers under machines (2.1.3-beta.39, PR 2): the route's container
 * rules. A config runs in a container when it names one in any of the three
 * ways (its `containerRef`, a Runtime of type container, a 2.1.2 docker or
 * podman exec line in its post-connect command), and a tab of it, a CLI tab
 * (either assistant) and a Terminal only tab alike, runs through the
 * session helper placed in that container, never on the usual SSH path.
 *
 * The table: each container shape goes to the helper; a name the machine keeps
 * no entry for starts nothing (Not found); a name that does not read starts
 * nothing (Runtime not valid); a container on a Windows machine goes the same
 * route (PR 4 lifted the usual path it kept); a container route is never anchored and, for an
 * SSH Persistent config, never re-attached (it is not kept by a logout).
 *
 * The file keeps its PR 1 name: its first cases (a name that does not read,
 * a machine not added first) are PR 1's, unchanged.
 */
import { describe, it, expect } from 'vitest'
import { routeSshTab, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { ContainerEntry } from '../../../src/shared/container-entries'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const ENTRY: ContainerEntry = { name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 5 }
const SUDO_ENTRY: ContainerEntry = { name: 'sudo-dev', engine: 'podman', sudo: true, mode: 'start', shell: 'sh', addedAt: 6 }
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  containers: [ENTRY, SUDO_ENTRY],
}
const WINDOWS: RemoteMachineRecord = { ...MACHINE, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', os: 'Windows', shell: 'powershell', shellIsSh: false, home: 'C:\\Users\\dev', helper: { path: 'win-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` } }
const PLAIN: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const tab = (ssh: SSHOptions, shellOnly: boolean, o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh, shellOnly, machine: MACHINE, bundledSha256: () => SHA, ...o })
const withRef = (containerRef: unknown): SSHOptions => ({ ...PLAIN, containerRef } as SSHOptions)
const withRuntime = (container: string, extra: Record<string, unknown> = {}): SSHOptions => ({ ...PLAIN, runtime: { type: 'container', engine: 'docker', container, ...extra } } as SSHOptions)
const TABS: Array<[string, boolean]> = [['a CLI tab', false], ['a Terminal only tab', true]]

describe('route: a config that names a container under its machine', () => {
  it.each(TABS)('%s: a name the machine keeps an entry for goes to the helper, in that container, with its own folder', (_k, shellOnly) => {
    const r = tab(withRef('maps-dev'), shellOnly)
    expect(r).toMatchObject({ via: 'helper', kind: 'away', container: { entry: ENTRY, from: 'ref', folder: '~/work' } })
    // A container tab is never anchored; the key a Persistent config would add is absent here.
    expect(r).not.toHaveProperty('noReattach')
  })

  it.each(TABS)('%s: a name the machine keeps no entry for starts nothing, saying Not found', (_k, shellOnly) => {
    expect(tab(withRef('other-box'), shellOnly)).toMatchObject({ via: 'nothing', reason: 'containerNotFound' })
    expect(tab(withRef('maps-dev'), shellOnly, { machine: { ...MACHINE, containers: undefined } })).toMatchObject({ via: 'nothing', reason: 'containerNotFound' })
  })

  it.each(TABS)('%s: a name that does not read starts nothing, saying Runtime not valid', (_k, shellOnly) => {
    for (const bad of ['bad name', 'a;b', '.hidden', '', '-x', ' maps-dev', 'maps-dev ', 'a'.repeat(256), 5, null, {}, ['a']]) {
      expect(tab(withRef(bad), shellOnly), JSON.stringify(bad)).toMatchObject({ via: 'nothing', reason: 'containerUnread' })
    }
  })

  it('a config with no container is routed as before: a Terminal only tab goes through the helper, a CLI tab too, neither in a container', () => {
    for (const shellOnly of [true, false]) {
      const r = tab(PLAIN, shellOnly)
      expect(r).toMatchObject({ via: 'helper' })
      expect(r).not.toHaveProperty('container')
    }
  })

  it('a machine not added still says so first: the reason is the machine\'s, not the container\'s', () => {
    expect(tab(withRef('maps-dev'), false, { machine: undefined })).toMatchObject({ via: 'nothing', reason: 'notAdded' })
    expect(tab(withRef('maps-dev'), true, { machine: undefined })).toMatchObject({ via: 'nothing', reason: 'notAdded' })
  })

  it.each(TABS)('%s: the machine\'s own checks still apply before the container: a machine whose Check did not pass starts nothing, saying so', (_k, shellOnly) => {
    const r = tab(withRef('maps-dev'), shellOnly, { machine: { ...MACHINE, check: { at: 1, ok: false } } })
    expect(r).toMatchObject({ via: 'nothing', reason: 'notChecked' })
  })

  it.each(TABS)('%s: the machine\'s own helper is not the one a container tab runs, so a machine whose helper is another build still goes to the container', (_k, shellOnly) => {
    const r = tab(withRef('maps-dev'), shellOnly, { machine: { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } } })
    expect(r).toMatchObject({ via: 'helper', container: { entry: ENTRY } })
  })
})

describe('route: a Runtime of type container', () => {
  it.each(TABS)('%s: goes to the helper, in the entry it makes (the docker engine, exec joins), with the folder it names', (_k, shellOnly) => {
    const r = tab(withRuntime('not-kept', { containerDir: '/srv/app', mode: 'exec' }), shellOnly)
    expect(r).toMatchObject({ via: 'helper', container: { from: 'runtime', folder: '/srv/app', entry: { name: 'not-kept', engine: 'docker', mode: 'join', sudo: false } } })
  })

  it.each(TABS)('%s: the machine\'s entry of that name is the one that runs (its sudo, its engine, its mode)', (_k, shellOnly) => {
    const r = tab(withRuntime('sudo-dev'), shellOnly)
    expect(r).toMatchObject({ via: 'helper', container: { from: 'runtime', entry: SUDO_ENTRY } })
  })

  it.each(TABS)('%s: a podman runtime with sudo, mode start, shell sh reads as that entry', (_k, shellOnly) => {
    const r = tab(withRuntime('ephemeral', { engine: 'podman', sudo: true, mode: 'start', shell: 'sh' }), shellOnly)
    expect(r).toMatchObject({ via: 'helper', container: { entry: { engine: 'podman', sudo: true, mode: 'start', shell: 'sh' } } })
  })

  it.each(TABS)('%s: a container name or folder the app does not accept starts nothing, saying Runtime not valid', (_k, shellOnly) => {
    expect(tab(withRuntime('bad name'), shellOnly)).toMatchObject({ via: 'nothing', reason: 'containerUnread' })
    expect(tab(withRuntime('ok', { containerDir: 'a;b' }), shellOnly)).toMatchObject({ via: 'nothing', reason: 'containerUnread' })
  })

  it('a Runtime on the host is not a container', () => {
    const ssh = { ...PLAIN, runtime: { type: 'host' } } as SSHOptions
    for (const shellOnly of [true, false]) {
      expect(tab(ssh, shellOnly)).toMatchObject({ via: 'helper' })
      expect(tab(ssh, shellOnly)).not.toHaveProperty('container')
    }
  })

  // 2.1.3-beta.39 (lane CPC39): a config with a Runtime container and a command of its own ("prep", on the machine, before the container
  // step) goes through the helper placed in the container, and the command runs first, ON THE MACHINE, as a step of its own
  // (`step`: the machine's post-connect shell, anchored where the machine's logind ends processes at logout); the tab enters the
  // container only when it succeeds. The container's own holder is never anchored.
  describe.each(TABS)('%s with a command of its own beside the Runtime', (_k, shellOnly) => {
    const CMD = 'cd /srv && docker compose up -d'
    it('goes through the helper, in the container, with the command as a step on the machine (the machine\'s sh), the container\'s holder never anchored', () => {
      const r = tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly)
      expect(r).toMatchObject({ via: 'helper', kind: 'away', container: { from: 'runtime', postCommand: CMD }, step: { shell: 'sh' } })
      expect(r).not.toHaveProperty('anchored')
      expect((r as { step: Record<string, unknown> }).step).not.toHaveProperty('anchored')
    })

    it('a blank command is no command: the container route, with no step', () => {
      const r = tab({ ...withRuntime('maps-dev'), postCommand: '  ' }, shellOnly)
      expect(r).toMatchObject({ via: 'helper', container: { from: 'runtime' } })
      expect(r).not.toHaveProperty('step')
    })

    it('a container with no command of its own has no step, whichever way it names its container', () => {
      expect(tab(withRuntime('maps-dev'), shellOnly)).not.toHaveProperty('step')
      expect(tab(withRef('maps-dev'), shellOnly)).not.toHaveProperty('step')
    })

    it('a helper-only tab takes the same route (the step has no usual path to wait for)', () => {
      const r = tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { helperOnly: true })
      expect(r).toMatchObject({ via: 'helper', kind: 'away', container: { from: 'runtime' }, step: { shell: 'sh' } })
    })

    it('a Windows machine runs the step in its own ssh shell (cmd.exe here), and a container with no command there has none', () => {
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: WINDOWS })).toMatchObject({ via: 'helper', container: { from: 'runtime' }, step: { shell: 'cmd' } })
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...WINDOWS, outerShell: 'powershell' } })).toMatchObject({ step: { shell: 'powershell' } })
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...WINDOWS, outerShell: 'git-bash', outerShellPath: 'C:\\Program Files\\Git\\bin\\bash.exe' } })).toMatchObject({ step: { shell: 'git-bash' } })
      expect(tab(withRuntime('maps-dev'), shellOnly, { machine: WINDOWS })).not.toHaveProperty('step')
    })

    it('a Windows machine whose ssh shell is not named is read first (readShell), and Shell not supported once it was read and still names none', () => {
      const unnamed = { ...WINDOWS, outerShell: 'pwsh' as const }
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: unnamed })).toMatchObject({ via: 'helper', readShell: true })
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: unnamed, shellRead: true })).toMatchObject({ via: 'nothing', reason: 'windowsShell' })
    })

    it('the step is anchored where the machine\'s logind ends processes at logout, and only the step', () => {
      const r = tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } } })
      expect(r).toMatchObject({ via: 'helper', container: { from: 'runtime' }, step: { shell: 'sh', anchored: true } })
      expect(r).not.toHaveProperty('anchored')
      // A machine whose logind gave no answer, and one that does not end them: no anchor.
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } } })).toMatchObject({ step: { shell: 'sh' } })
      expect((tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...MACHINE, logind: undefined } }) as { step: Record<string, unknown> }).step).not.toHaveProperty('anchored')
    })

    it('a login shell outside the sh family runs the command in its own kind of shell as the step (2.1.3-beta.39, lane LEG39 PR 2): fish as fish, tcsh as csh, any other through the machine\'s sh', () => {
      const fish = { ...MACHINE, shell: '/usr/bin/fish', shellIsSh: false }
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: fish })).toMatchObject({ via: 'helper', container: { from: 'runtime' }, step: { shell: 'fish' } })
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: fish, helperOnly: true })).toMatchObject({ via: 'helper', container: { from: 'runtime' }, step: { shell: 'fish' } })
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...fish, shell: '/bin/tcsh' } })).toMatchObject({ via: 'helper', step: { shell: 'csh' } })
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...fish, shell: '/usr/bin/nu' } })).toMatchObject({ via: 'helper', step: { shell: 'other' } })
      // A container with no command on that machine goes through the helper, as before.
      expect(tab(withRuntime('maps-dev'), shellOnly, { machine: fish })).toMatchObject({ via: 'helper', container: { from: 'runtime' } })
    })

    it('a command that opens a shell of its own is the step\'s to hold (the tab enters the container when it ends with status 0): the postCommandOpens rule does not apply', () => {
      for (const opens of ['su -', 'sudo -i', 'bash -l']) {
        expect(tab({ ...withRuntime('maps-dev'), postCommand: opens }, shellOnly), opens).toMatchObject({ via: 'helper', container: { from: 'runtime' }, step: { shell: 'sh' } })
      }
      // A machine's own tab with such a command still keeps its rule, a CLI tab only: refused (2.1.3-beta.39, LEG39 PR 4: Opens a shell).
      expect(tab({ ...PLAIN, postCommand: 'su -' }, false)).toMatchObject({ via: 'nothing', reason: 'postCommandOpens' })
    })

    it('an SSH Persistent config takes the container route with no re-attach and a step: the step is never kept', () => {
      const r = tab({ ...withRuntime('maps-dev'), postCommand: CMD, detachable: true }, shellOnly)
      expect(r).toMatchObject({ via: 'helper', kind: 'away', container: { from: 'runtime' }, step: { shell: 'sh' } })
    })

    it('a machine whose helper is another build\'s is updated first, as a tab with a step needs the machine\'s helper (a container with no command does not wait)', () => {
      const other = { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } }
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: other })).toMatchObject({ via: 'helper', otherHelper: true, step: { shell: 'sh' } })
      expect(tab(withRuntime('maps-dev'), shellOnly, { machine: other })).not.toHaveProperty('otherHelper')
    })

    it('a machine not added, not checked, or a name that does not read says its own reason first', () => {
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: undefined })).toMatchObject({ reason: 'notAdded' })
      expect(tab({ ...withRuntime('bad name'), postCommand: CMD }, shellOnly)).toMatchObject({ via: 'nothing', reason: 'containerUnread' })
      expect(tab({ ...withRuntime('maps-dev'), postCommand: CMD }, shellOnly, { machine: { ...MACHINE, check: { at: 1, ok: false, detail: 'failed' } } })).toMatchObject({ via: 'nothing', reason: 'notChecked' })
    })
  })

  it('a config that names its container by containerRef (nothing writes one yet) runs its command on the machine too, as a step before the container (owner question 3)', () => {
    const r = tab({ ...withRef('maps-dev'), postCommand: 'cd /srv && . ./env.sh' }, true)
    expect(r).toMatchObject({ via: 'helper', container: { from: 'ref', postCommand: 'cd /srv && . ./env.sh' }, step: { shell: 'sh' } })
  })
})


describe('route: a 2.1.2 docker exec line in the post-connect command', () => {
  const LINE = 'sudo docker exec -it dev bash'
  it.each(TABS)('%s: is the way in, read as an entry, and is not a post-connect command', (_k, shellOnly) => {
    const r = tab({ ...PLAIN, postCommand: LINE }, shellOnly)
    expect(r).toMatchObject({ via: 'helper', container: { from: 'line', entry: { name: 'dev', engine: 'docker', sudo: true } } })
    expect((r as { container: Record<string, unknown> }).container).not.toHaveProperty('postCommand')
  })

  // The review's finding 12: the update's field map wrote an entry for a host runtime beside such a line, and the route ran the line
  // as text on the machine. One rule now (shared/upgrade/old-data.ts containerOf): the line is the way in, read as an entry.
  it('a runtime saved as host beside a docker line is read as the update reads it: an entry, and the line is the way in', () => {
    const r = tab({ ...PLAIN, runtime: { type: 'host' }, postCommand: LINE } as SSHOptions, true)
    expect(r).toMatchObject({ via: 'helper', container: { from: 'line', entry: { name: 'dev', engine: 'docker', sudo: true } } })
    expect((r as { container: Record<string, unknown> }).container).not.toHaveProperty('postCommand')
  })
})

describe('route: the rest of a container tab\'s route', () => {
  it('a Windows machine with a container takes the container route, as any machine does (2.1.3-beta.39 PR 4)', () => {
    for (const shellOnly of [true, false]) {
      const r = tab(withRef('maps-dev'), shellOnly, { machine: WINDOWS })
      expect(r).toMatchObject({ via: 'helper', kind: 'away', container: { entry: ENTRY, from: 'ref', folder: '~/work' } })
      expect(r).not.toHaveProperty('reason')
    }
    // A Windows machine whose last Check failed, or that carries no helper build, still says so first (its engine's exec is the machine's own helper-less ssh, but the machine is checked as any is).
    expect(tab(withRef('maps-dev'), false, { machine: { ...WINDOWS, check: { at: 1, ok: false } } })).toMatchObject({ via: 'nothing', reason: 'notChecked' })
    expect(tab(withRef('maps-dev'), false, { machine: WINDOWS, bundledSha256: () => null })).toMatchObject({ via: 'nothing', reason: 'noHelper' })
  })

  it('a config kept under tmux (SSH Persistent) takes the container route and is never re-attached', () => {
    const ssh = { ...withRef('maps-dev'), detachable: true } as SSHOptions
    expect(tab(ssh, false)).toMatchObject({ via: 'helper', noReattach: true, container: { entry: ENTRY } })
  })

  it('a tab of a provider that runs through the helper only takes the container route too', () => {
    expect(tab(withRef('maps-dev'), false, { helperOnly: true })).toMatchObject({ via: 'helper', container: { entry: ENTRY } })
  })

  it('a partner terminal beside a container tab stays on the machine: its ssh has neither a runtime nor a containerRef', async () => {
    const { partnerSshOf } = await import('../../../src/shared/multi-spawn-rule')
    const partner = partnerSshOf({ ...withRef('maps-dev'), runtime: { type: 'container', engine: 'docker', container: 'maps-dev' }, postCommand: 'sudo docker exec -it maps-dev bash' } as never) as SSHOptions
    expect(partner).not.toHaveProperty('containerRef')
    expect(partner).not.toHaveProperty('runtime')
    expect(partner).not.toHaveProperty('postCommand')
    const r = tab(partner, true)
    expect(r).toMatchObject({ via: 'helper' })
    expect(r).not.toHaveProperty('container')
  })
})
