/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): a post-connect command on a login shell outside the sh family goes through the session
 * helper. fish and the csh family (csh, tcsh) each have a wrapper of their own (session.ts FISH_POST_CONNECT,
 * CSH_POST_CONNECT); any other login shell (nu, xonsh, a PowerShell on Linux and the like) runs the command through the
 * machine's own sh (OTHER_POST_CONNECT_WRAPPER). The old reason `postCommandShell` is gone with its state and its words.
 *
 * PURE: the route's answer (route.ts postConnectShell, routeSshTab), no machine.
 *
 * MUTANTS (each turns a row named here red): a login shell sent to the usual path again (the rows of every kind of tab); `fish` read
 * as a shell of the other kind (the kind rows); a name that only ends in `fish` read as fish (the basename row); the step's shell
 * dropped from a container tab's route (the step rows); a tmux standing on such a machine sent past the helper (the tmux row).
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, ROUTE_WHY, loginShellKind, postConnectShell, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import { REMOTE_ROUTE_REASONS, REMOTE_ROUTE_STATES } from '../../../src/shared/remote-machines'
import { ROUTE_REASON_STATE } from '../../../src/main/update-handover'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const LOGIN_SHELLS: ReadonlyArray<readonly [string, 'fish' | 'csh' | 'other']> = [
  ['/usr/bin/fish', 'fish'], ['/usr/local/bin/fish', 'fish'], ['/bin/csh', 'csh'], ['/bin/tcsh', 'csh'], ['/usr/bin/tcsh', 'csh'],
  ['/usr/bin/nu', 'other'], ['/usr/bin/xonsh', 'other'], ['/usr/bin/pwsh', 'other'], ['/bin/rc', 'other'],
]
const machineOf = (shell: string): RemoteMachineRecord => ({ ...MACHINE, shell, shellIsSh: false })
const PERSISTENT: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const COMMAND = 'cd /srv/app && eval (direnv export fish)'
const NEW: PersistentStanding = { marked: false, configUnderTmux: false }
const tab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, standing: NEW, ...o })

describe('LEG39 PR 2: postConnectShell names the shell that runs a post-connect command on a POSIX machine', () => {
  it('a login shell of the sh family is sh, fish is fish, csh and tcsh are csh, and any other is other', () => {
    expect(postConnectShell(MACHINE)).toBe('sh')
    for (const [shell, kind] of LOGIN_SHELLS) expect(postConnectShell(machineOf(shell)), shell).toBe(kind)
  })

  it('the kind is the shell\'s own file name, not a name that ends in it', () => {
    for (const [shell, kind] of [['/opt/xfish', 'other'], ['/opt/fish-3/bin/nu', 'other'], ['/opt/my-tcsh', 'other'], ['/opt/csh/nu', 'other'], ['fish', 'fish'], ['/bin/fish', 'fish']] as const) {
      expect(loginShellKind(shell), shell).toBe(kind)
    }
  })

  it('a Windows machine\'s answer is as before (its ssh shell), whatever its login shell field says', () => {
    const win: RemoteMachineRecord = { ...MACHINE, os: 'Windows', flavour: 'windows', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, outerShell: 'cmd' }
    expect(postConnectShell(win)).toBe('cmd')
    expect(postConnectShell({ ...win, outerShell: undefined })).toBeUndefined()
  })
})

describe('LEG39 PR 2: every kind of tab on such a machine goes through the helper', () => {
  for (const [shell, kind] of LOGIN_SHELLS) {
    const machine = machineOf(shell)
    const AWAY = { via: 'helper', machine, kind: 'away' }
    const KEPT = { via: 'helper', machine, kind: 'until-ended' }

    it(`${shell} (${kind}): a Claude Code tab, a helper-only tab and a Terminal only tab with a command go through it, SSH away and SSH Persistent kept`, () => {
      expect(tab({ machine, ssh: { ...PLAIN, postCommand: COMMAND } })).toEqual(AWAY)
      expect(tab({ machine, ssh: { ...PERSISTENT, postCommand: COMMAND } })).toEqual(KEPT)
      expect(tab({ machine, helperOnly: true, ssh: { ...PLAIN, postCommand: COMMAND } })).toEqual(AWAY)
      expect(tab({ machine, helperOnly: true, ssh: { ...PERSISTENT, postCommand: COMMAND } })).toEqual(KEPT)
      expect(tab({ machine, shellOnly: true, ssh: { ...PLAIN, postCommand: COMMAND } })).toEqual(AWAY)
      expect(tab({ machine, shellOnly: true, helperOnly: true, ssh: { ...PERSISTENT, postCommand: COMMAND } })).toEqual(AWAY)
      // The same answer as with no command at all, and a command of spaces only is none.
      expect(tab({ machine, ssh: { ...PLAIN, postCommand: COMMAND } })).toEqual(tab({ machine, ssh: PLAIN }))
      expect(tab({ machine, ssh: { ...PLAIN, postCommand: ' \t ' } })).toEqual(AWAY)
    })

    // 2.1.3-beta.39 (lane LEG39, PR 4, with PR 2): a command that opens a shell the table does not take starts nothing on every kind of login shell,
    // and a Terminal only tab's goes through.
    it(`${shell} (${kind}): a command that opens a shell the table does not take is the opens-a-shell reason for a CLI tab (nothing starts), and a Terminal only tab's goes through`, () => {
      const REFUSED = { via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens }
      for (const postCommand of ['su - deploy', 'tmux attach -t main']) {
        expect(tab({ machine, ssh: { ...PLAIN, postCommand } })).toEqual(REFUSED)
        expect(tab({ machine, helperOnly: true, ssh: { ...PLAIN, postCommand } })).toEqual(REFUSED)
        expect(tab({ machine, shellOnly: true, ssh: { ...PLAIN, postCommand } })).toEqual(AWAY)
      }
    })

    // The pair both lifts touch: a login shell outside the sh family AND a command that opens a shell of the closed table. The rewrite is sh
    // text, so it is carried where an sh runs the command (any other login shell: the machine's own sh) and refused on fish and the csh family,
    // whose own text the command is and which have no wrapper that hands the CLI to the shell it opens.
    it(`${shell} (${kind}): a shell of the table (nix develop, a plain bash) is carried on 'other' and refused on fish and the csh family, for each kind of tab`, () => {
      const REFUSED = { via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens }
      const want = kind === 'other' ? AWAY : REFUSED
      const wantKept = kind === 'other' ? KEPT : REFUSED
      for (const postCommand of ['nix develop', 'cd /srv && bash', 'poetry shell']) {
        expect(tab({ machine, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(want)
        expect(tab({ machine, ssh: { ...PERSISTENT, postCommand } }), postCommand).toEqual(wantKept)
        expect(tab({ machine, helperOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(want)
        expect(tab({ machine, shellOnly: true, ssh: { ...PLAIN, postCommand } }), postCommand).toEqual(AWAY)
      }
    })

    it(`${shell} (${kind}): a container config's own command runs on the machine first, as a step in this shell`, () => {
      const r = tab({ machine, ssh: { ...PLAIN, postCommand: COMMAND, runtime: { type: 'container', container: 'dev' } } })
      expect(r).toMatchObject({ via: 'helper', machine, kind: 'away', container: { entry: { name: 'dev' } }, step: { shell: kind } })
    })

    it(`${shell} (${kind}): a session an earlier build left under tmux is attached to (the step is the launch's own), the command never run`, () => {
      const r = tab({ machine, ssh: { ...PERSISTENT, postCommand: COMMAND }, standing: { ...NEW, configUnderTmux: true } })
      expect(r).toMatchObject({ via: 'helper', machine, kind: 'away', noReattach: true, tmux: { reason: 'configUnderTmux' } })
    })
  }

  it('the usual path is no answer for any of them: a login shell is never a reason of its own', () => {
    for (const [shell] of LOGIN_SHELLS) {
      for (const o of [{}, { helperOnly: true }, { shellOnly: true }] as Array<Partial<RouteInput>>) {
        const r = tab({ machine: machineOf(shell), ssh: { ...PLAIN, postCommand: COMMAND }, ...o })
        expect(r.via, `${shell} ${JSON.stringify(o)}`).toBe('helper')
      }
    }
  })
})

describe('LEG39 PR 2: the reason postCommandShell is gone from every map', () => {
  it('REMOTE_ROUTE_REASONS, REMOTE_ROUTE_STATES, ROUTE_WHY, HELPER_ONLY_STEP and the update\'s handover map have no such key', () => {
    for (const map of [REMOTE_ROUTE_REASONS, REMOTE_ROUTE_STATES, ROUTE_WHY, HELPER_ONLY_STEP, ROUTE_REASON_STATE] as Array<Record<string, unknown>>) {
      expect(Object.keys(map)).not.toContain('postCommandShell')
    }
  })

  // 2.1.3-beta.40 (lane LEG39, PR 6): the NOT-YET list and its class are deleted with the old path; no reason has the class.
  it('no reason is of a class that took the old SSH path: the classes are machine, helper and refused', () => {
    for (const [k, v] of Object.entries(REMOTE_ROUTE_REASONS)) expect(['machine', 'helper', 'refused'], k).toContain(v.class)
  })
})
