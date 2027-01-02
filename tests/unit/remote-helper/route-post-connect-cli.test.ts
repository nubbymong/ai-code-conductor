/**
 * 2.1.3-beta.26 (ADR-030 D8): a CLI tab's post-connect
 * command (Claude Code, Codex) runs through the session helper as a step in
 * its login shell before the CLI starts.
 *
 * - Route: such a tab goes through the helper on the checks a tab without
 *   one goes on (its SSH or SSH Persistent kind kept), whatever its machine's
 *   login shell is (2.1.3-beta.39, lane LEG39 PR 2: fish, csh, tcsh and any
 *   other login shell outside the sh family run it too; until then such a
 *   machine kept the usual path for it, and a Codex tab started nothing).
 *   A sudo password saved for the command no longer keeps the usual path: the
 *   helper answers the command's sudo with it (SUDO_STEP).
 * - Launch (remoteLaunchSpec with `preLaunch`, from remoteLaunchOf): the
 *   login shell with POST_CONNECT_CLI_WRAPPER, in the home folder, its
 *   arguments the shell, the session's folder, the stand-in's folder or
 *   empty, the CLI's name, then the CLI's program and arguments as without
 *   a command; the command in POST_CONNECT_ENV only, never an argument.
 *   Everything else of the launch is as without one.
 * - The wrapper's text is fixed (pinned below); the real shells run it in
 *   post-connect-sh.test.ts (CI) and the live job.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, MARKED_STEP, PASSWORD_SIGN_IN_ABSENT, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import { POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_OPENS_WRAPPER, POST_CONNECT_WRAPPER, SUDO_STEP, postConnectStopGuard, remoteHelperCommands, remoteLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import { remoteLaunchOf } from '../../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/usr/bin/codex', version: '0.157.1' },
}
const FISH: RemoteMachineRecord = { ...MACHINE, shell: '/usr/bin/fish', shellIsSh: false }
/** A config that never chose a Connection: SSH Persistent. */
const PERSISTENT: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const COMMAND = 'cd /srv/app && source .venv/bin/activate && export AICC_E2E_MARK=from-command'
const NEW: PersistentStanding = { marked: false, configUnderTmux: false }
const AWAY = { via: 'helper', machine: MACHINE, kind: 'away' }
const KEPT = { via: 'helper', machine: MACHINE, kind: 'until-ended' }

const claudeTab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, standing: NEW, ...o })
const codexTab = (o: Partial<RouteInput> = {}) => claudeTab({ helperOnly: true, ...o })

describe('route: a CLI tab with a post-connect command goes through the session helper (D8)', () => {
  it('a Claude Code tab and a Codex tab, SSH with the away clock and SSH Persistent kept until it is ended, as with no command', () => {
    for (const tab of [claudeTab, codexTab]) {
      expect(tab({ ssh: { ...PLAIN, postCommand: COMMAND } })).toEqual(AWAY)
      expect(tab({ ssh: { ...PERSISTENT, postCommand: COMMAND } })).toEqual(KEPT)
      expect(tab({ ssh: { ...PERSISTENT, postCommand: COMMAND } })).toEqual(tab({ ssh: PERSISTENT }))
    }
  })

  it('no reason names a post-connect command alone any more, for either kind of tab', () => {
    expect(Object.keys(ROUTE_WHY)).not.toContain('postCommand')
    expect(Object.keys(HELPER_ONLY_WHY)).not.toContain('postCommand')
    expect(Object.keys(HELPER_ONLY_STEP)).not.toContain('postCommand')
  })

  it('a sudo password saved for the command: through the helper for both, which answers the command\'s sudo with it; with no command it changes nothing', () => {
    const ssh = { ...PLAIN, postCommand: 'sudo -v && cd /srv', sudoPassword: 'pw' }
    expect(claudeTab({ ssh })).toEqual(AWAY)
    expect(codexTab({ ssh })).toEqual(AWAY)
    expect(Object.keys(HELPER_ONLY_STEP)).not.toContain('sudo')
    expect(claudeTab({ ssh: { ...PLAIN, sudoPassword: 'pw' } })).toEqual(AWAY)
    expect(codexTab({ ssh: { ...PLAIN, sudoPassword: 'pw' } })).toEqual(AWAY)
  })

  // The helper answers only a sudo the command
  // calls by that name; the usual path types the saved password at any sudo
  // prompt after the command (a script's, /usr/bin/sudo's), so such a config
  // keeps it there. Codex has no usual path: it goes through all the same.
  // 2.1.3-beta.38 (the remote cutover): a Claude Code tab kept the usual
  // path for a sudo not called by name until then (sudoNotByName); now it
  // goes through the helper all the same, as a Codex and a kept tab did.
  it('a saved sudo password with a command that calls no sudo by that name: through the helper for every tab (such a sudo asks in the terminal); by name, through too', () => {
    for (const postCommand of ['./bring-up.sh', 'cd /srv && /usr/bin/sudo -v', 'env X=1 sudo -v', 'make install']) {
      const ssh = { ...PLAIN, postCommand, sudoPassword: 'pw' }
      expect(claudeTab({ ssh })).toEqual(AWAY)
      expect(claudeTab({ ssh: { ...ssh, detachable: undefined } })).toEqual(KEPT)
      expect(codexTab({ ssh })).toEqual(AWAY)
      // A kept tab has no usual path either: through the helper, which beats starting nothing.
      expect(claudeTab({ ssh: { ...ssh, detachable: undefined }, standing: { ...NEW, marked: true } })).toEqual(KEPT)
      // With no saved sudo password, nothing is typed on either path: through the helper.
      expect(claudeTab({ ssh: { ...ssh, sudoPassword: undefined } })).toEqual(AWAY)
      expect(claudeTab({ ssh: { ...ssh, sudoPassword: '' } })).toEqual(AWAY)
    }
    for (const postCommand of ['sudo -v && ./bring-up.sh', 'cd /srv && sudo systemctl restart app']) {
      expect(claudeTab({ ssh: { ...PLAIN, postCommand, sudoPassword: 'pw' } })).toEqual(AWAY)
      expect(codexTab({ ssh: { ...PLAIN, postCommand, sudoPassword: 'pw' } })).toEqual(AWAY)
    }
    // A CLI tab in a container: a Runtime's sudo is the engine's, not its command's, and the container goes through the helper placed in it (2.1.3-beta.39); a command of the config's own beside the container runs on the machine first, as a step (2.1.3-beta.39, lane CPC39).
    expect(claudeTab({ ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev', sudo: true }, sudoPassword: 'pw' } })).toMatchObject({ via: 'helper', container: { entry: { name: 'dev', sudo: true } } })
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: './bring-up.sh', runtime: { type: 'container', container: 'dev', sudo: true }, sudoPassword: 'pw' } })).toMatchObject({ via: 'helper', container: { entry: { name: 'dev', sudo: true } }, step: { shell: 'sh' } })
    expect(codexTab({ ssh: { ...PLAIN, postCommand: './bring-up.sh', runtime: { type: 'container', container: 'dev', sudo: true }, sudoPassword: 'pw' } })).toMatchObject({ via: 'helper', container: { entry: { name: 'dev', sudo: true } }, step: { shell: 'sh' } })
    expect(ROUTE_WHY.sudoNotByName).toBe('its config saves a sudo password, and its post-connect command does not call sudo by that name, which is the only sudo the session helper answers (any other sudo asks in the terminal)')
    expect(HELPER_ONLY_STEP.sudoNotByName).toBe('have its config\'s post-connect command call sudo by that name, or remove its saved sudo password, then Restart')
    expect(ROUTE_WHY.sudoNotByName).not.toMatch(/Claude Code/)
    expect(ROUTE_WHY.sudoNotByName).not.toContain(String.fromCharCode(0x2014))
  })

  it('a login shell outside the sh family: through the helper for Claude Code and for Codex (2.1.3-beta.39, lane LEG39 PR 2); a command of spaces only is none', () => {
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: COMMAND }, machine: FISH })).toEqual({ ...AWAY, machine: FISH })
    expect(codexTab({ ssh: { ...PLAIN, postCommand: COMMAND }, machine: FISH })).toEqual({ ...AWAY, machine: FISH })
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: ' \t ' }, machine: FISH })).toEqual({ ...AWAY, machine: FISH })
    expect(codexTab({ ssh: { ...PLAIN, postCommand: ' \t ' }, machine: FISH })).toEqual({ ...AWAY, machine: FISH })
  })

  // D14: no saved shape worse off. A command that opens a shell or a session
  // of its own would hold the CLI back until that shell ends; the usual path
  // started it inside (post-connect-shape.test.ts has the reading itself).
  // 2.1.3-beta.39 (lane LEG39, PR 4): a shell of the closed table has the CLI as its own command (post-connect-opens.test.ts),
  // and any other starts nothing, for Claude Code and for Codex alike, with one sentence and one step.
  it('a command that opens a shell or a session of its own the table does not take: nothing and its step for Claude Code and for Codex; a Terminal only tab\'s still goes through the helper', () => {
    for (const postCommand of ['sudo -i', 'cd /srv && ssh inner', 'tmux attach -t main', 'exec zsh']) {
      expect(claudeTab({ ssh: { ...PLAIN, postCommand } })).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens })
      expect(claudeTab({ ssh: { ...PERSISTENT, postCommand } })).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens })
      expect(codexTab({ ssh: { ...PLAIN, postCommand } })).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens })
      expect(claudeTab({ ssh: { ...PLAIN, postCommand }, shellOnly: true })).toEqual(AWAY)
      // A kept tab never takes the usual path: nothing, and the step that mends it.
      expect(claudeTab({ ssh: { ...PERSISTENT, postCommand }, standing: { ...NEW, marked: true } })).toEqual({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: MARKED_STEP.end })
    }
    expect(ROUTE_WHY.postCommandOpens).toBe('its post-connect command opens a shell the session helper cannot start the assistant inside: one of another user or on another machine (su, sudo -i, ssh, a tmux or screen attach), or one outside the few it takes (nix develop, nix-shell, poetry shell, pipenv shell, scl enable, a plain bash, zsh or sh), or one of those few on a machine whose login shell is fish, csh or tcsh, or one that is not the last thing the command does, or one the command can skip (after ||, or after a test with &&)')
    expect(Object.keys(HELPER_ONLY_WHY)).not.toContain('postCommandOpens')
    expect(HELPER_ONLY_STEP.postCommandOpens).toBe('make its config\'s post-connect command end, or add that machine, or that user on it, as a machine of its own and point the config at it, then Restart')
  })

  it('a docker command typed as the post-connect command is the way into a container (not a command), and every other check is the tab\'s own', () => {
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: 'sudo docker exec -it dev bash' } })).toMatchObject({ via: 'helper', container: { from: 'line', entry: { name: 'dev', sudo: true } } })
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: COMMAND, password: 'pw' } })).toEqual({ via: 'nothing', reason: 'password', why: `${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`, step: HELPER_ONLY_STEP.password })
    // 2.1.3-beta.26: with a password sign-in the app can run, the command goes through too.
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: COMMAND, password: 'pw' }, passwordSignIn: null })).toEqual(AWAY)
    // 2.1.3-beta.38 (the remote cutover): the usual path until then; now nothing starts (Needs helper, Install).
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: COMMAND }, machine: undefined })).toEqual({ via: 'nothing', reason: 'notAdded', why: ROUTE_WHY.notAdded, step: HELPER_ONLY_STEP.notAdded })
    // 2.1.3-beta.39 (lane LEG39, PR 1): a session left under tmux is attached to through the helper, whose step comes before the command (an attach runs neither the command nor the CLI).
    expect(claudeTab({ ssh: { ...PERSISTENT, postCommand: COMMAND }, standing: { ...NEW, configUnderTmux: true } })).toEqual({ via: 'helper', machine: MACHINE, kind: 'away', noReattach: true, tmux: { reason: 'configUnderTmux', why: ROUTE_WHY.configUnderTmux } })
  })
})

describe('the launch of a CLI tab with a post-connect command (remoteLaunchSpec)', () => {
  const cli = { program: '/usr/bin/claude', args: ['--model', 'opus', '--settings', '/home/dev/.aicc/s/settings.json'], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }
  const env = { COLORFGBG: '15;0' }
  const preLaunch = { command: COMMAND, name: 'Claude Code' }

  it('the fixed wrapper in the login shell, in the home folder; its arguments the shell, the session\'s folder, no stand-in, the CLI\'s name, then the CLI as it is without one', () => {
    const without = remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30)
    const spec = remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30, undefined, preLaunch)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_CLI_WRAPPER, '/bin/bash', '/home/dev/work', '', 'Claude Code', '/usr/bin/claude', '--model', 'opus', '--settings', '/home/dev/.aicc/s/settings.json'])
    expect(spec.argv.slice(8)).toEqual(without.argv.slice(4))
    expect(spec.cwd).toBe('/home/dev')
    expect(without.cwd).toBe('/home/dev/work')
    expect(checkLaunch(spec, 'unix')).toBeNull()
  })

  it('the command in its variable only: never an argument; every other variable as without one', () => {
    const without = remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30)
    const spec = remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30, undefined, preLaunch)
    expect(spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
    const { [POST_CONNECT_ENV]: _, ...rest } = spec.env
    expect(rest).toEqual(without.env)
    expect(spec.argv.join('\n')).not.toContain('AICC_E2E_MARK')
    expect(spec.argv.join('\n')).not.toContain('.venv')
  })

  it('with the clipboard stand-in: its folder is the wrapper\'s, after the command (PATH first after anything the command put there)', () => {
    const folder = remoteHelperCommands(MACHINE, remoteSessionId('t-1')).folder
    const standIn = { ...cli, pictures: 'programs' as const }
    const spec = remoteLaunchSpec(MACHINE, standIn, env, '/srv/app', 100, 30, folder, preLaunch)
    expect(spec.argv.slice(4, 9)).toEqual(['/bin/bash', '/srv/app', `${folder}/bin`, 'Claude Code', '/usr/bin/claude'])
    // No stand-in on PATH from here: the wrapper puts it there after the command.
    expect(spec.env.PATH).toBe(MACHINE.path)
  })

  it('a command of spaces only, or none, is the launch without one', () => {
    const without = remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30)
    expect(remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30, undefined, { command: '  \t', name: 'Claude Code' })).toEqual(without)
    expect(remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30, undefined, undefined)).toEqual(without)
  })

  it('refused when the provider\'s launch names the command\'s variable (a login shell outside the sh family has its own forms: post-connect-login-shells.test.ts)', () => {
    expect(() => remoteLaunchSpec(MACHINE, { ...cli, env: { [POST_CONNECT_ENV]: 'x' } }, env, '~', 100, 30, undefined, preLaunch)).toThrow(/sets AICC_POST_CONNECT/)
  })

  it('the wrapper: the command from its variable, unset first; its own arguments kept and cleared before the command; the stop guard while it runs; on success the session\'s folder, the stand-in on PATH, the CLI\'s arguments back, its own variables unset (and on bash its functions forgotten) and the CLI in its place; otherwise one line and the user\'s shell', () => {
    // SUDO_STEP's own variables are the wrapper's too, and its function goes once the command ends.
    const own = 'aicc_post_connect aicc_status aicc_sh aicc_dir aicc_bin aicc_cli aicc_exec aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass'
    expect(POST_CONNECT_CLI_WRAPPER).toBe([
      'aicc_post_connect=$AICC_POST_CONNECT',
      'unset AICC_POST_CONNECT',
      SUDO_STEP,
      'aicc_sh=$0',
      'aicc_dir=$1',
      'aicc_bin=$2',
      'aicc_cli=$3',
      'shift 3',
      // The CLI's program and arguments, each single-quoted, then none left for the command.
      'aicc_exec=; for aicc_a in "$@"; do aicc_q=; while :; do case $aicc_a in *\\\'*) aicc_q=$aicc_q${aicc_a%%\\\'*}"\'\\\'\'"; aicc_a=${aicc_a#*\\\'} ;; *) aicc_q=$aicc_q$aicc_a; break ;; esac; done; aicc_exec="$aicc_exec \'$aicc_q\'"; done; unset aicc_a aicc_q',
      'set --',
      `aicc_plain() { printf '\\r\\n[%s, so %s was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.%s]\\r\\n' "$1" "$aicc_cli" "\${2-}"; set -- "$aicc_sh"; [ -z "\${aicc_sudo-}" ] || unset -f sudo; unset ${own}; if [ -n "\${BASH_VERSION-}" ]; then unset -f exit logout aicc_plain; fi; exec "$1" -i; }`,
      postConnectStopGuard('aicc_plain "The post-connect command was stopped"'),
      'eval "$aicc_post_connect"',
      'aicc_status=$?',
      'trap - INT EXIT HUP',
      '[ -z "${aicc_sudo-}" ] || unset -f sudo',
      'case $aicc_status in 0) ;; 130) aicc_plain "The post-connect command was stopped" ;; *) aicc_plain "The post-connect command failed (exit status $aicc_status)" " If the command can fail for a harmless reason, end it with ; true in the config\'s After connecting, run, and $aicc_cli starts anyway." ;; esac',
      'cd -- "$aicc_dir" || aicc_plain "The session\'s folder could not be opened" " If the folder is missing, make it here first."',
      'case $aicc_bin in \'\') ;; *) if [ -d "$aicc_bin" ] && [ ! -L "$aicc_bin" ]; then PATH="$aicc_bin${PATH:+:$PATH}"; export PATH; fi ;; esac',
      'eval "set -- $aicc_exec"',
      `unset ${own}`,
      'if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout aicc_plain; fi',
      'exec "$@"',
    ].join('; '))
  })

  // The command runs with no
  // positional parameter of the wrapper's, so a sourced setup script that
  // reads `$1` or shifts its arguments away sees none and takes none from
  // the CLI (post-connect-sh.test.ts runs it on the real shells).
  it('the wrapper clears its own arguments before the command runs, and gives the CLI\'s back only after it', () => {
    const at = (s: string): number => {
      const i = POST_CONNECT_CLI_WRAPPER.indexOf(s)
      expect(i, s).toBeGreaterThanOrEqual(0)
      return i
    }
    const run = at('eval "$aicc_post_connect"')
    expect(at('shift 3')).toBeLessThan(at('; set --; '))
    expect(at('; set --; ')).toBeLessThan(run)
    expect(at('eval "set -- $aicc_exec"')).toBeGreaterThan(run)
    // After the command nothing reads a positional parameter of the wrapper's.
    expect(POST_CONNECT_CLI_WRAPPER.slice(run)).not.toMatch(/\$\{?[1-9]/)
  })

  it('the protocol document carries both wrappers as the app sends them (docs/remote/helper-protocol.md, section 15)', () => {
    const doc = fs.readFileSync(path.resolve(__dirname, '../../../docs/remote/helper-protocol.md'), 'utf8').replace(/\r\n/g, '\n')
    expect(doc).toContain('```\n' + POST_CONNECT_WRAPPER + '\n```')
    expect(doc).toContain('```\n' + POST_CONNECT_CLI_WRAPPER + '\n```')
  })
})

describe('remoteLaunchOf: the config\'s post-connect command reaches the launch, by its provider\'s name', () => {
  const sid = remoteSessionId('d8-tab')

  it('a Claude Code tab: the wrapper, the command in its variable, the CLI\'s launch as without the command', () => {
    const ssh: SSHOptions = { ...PLAIN, postCommand: COMMAND }
    const plan = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh }, null, () => true, sid, 100, 30)
    const without = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: PLAIN }, null, () => true, sid, 100, 30)
    // Without the command: the stand-in's wrapper, the program, its bin/ folder, the arguments.
    const bin = `${remoteHelperCommands(MACHINE, sid).folder}/bin`
    expect(without.spec.argv.slice(4, 6)).toEqual([MACHINE.claudePath, bin])
    expect(plan.spec.argv.slice(0, 9)).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_CLI_WRAPPER, '/bin/bash', '/home/dev/work', bin, plan.name ?? 'Claude Code', MACHINE.claudePath])
    expect(plan.spec.argv.slice(9)).toEqual(without.spec.argv.slice(6))
    expect(plan.spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
    expect(plan.spec.cwd).toBe(MACHINE.home)
    // What the provider was asked is the folder's, as without the command.
    expect(plan.options.cwd).toBe('/home/dev/work')
    expect(plan.first).toEqual(without.first)
    expect(plan.spec.argv.join('\n')).not.toContain('AICC_E2E_MARK')
  })

  it('a Codex tab: the same wrapper, its own program after it', () => {
    const plan = remoteLaunchOf(codexRemoteLaunch, MACHINE, { provider: 'codex', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' }, ssh: { ...PLAIN, postCommand: COMMAND } }, null, () => true, sid, 100, 30)
    expect(plan.spec.argv[3]).toBe(POST_CONNECT_CLI_WRAPPER)
    expect(plan.spec.argv[8]).toBe(plan.first.program)
    expect(plan.spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 4): a command that ends in a shell of the table has the CLI made that shell's own command, for this provider too.
  it('a Codex tab whose command ends in a shell of the table: the opens wrapper, its program the shell\'s command', () => {
    const plan = remoteLaunchOf(codexRemoteLaunch, MACHINE, { provider: 'codex', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' }, ssh: { ...PLAIN, postCommand: 'cd /srv && nix develop' } }, null, () => true, sid, 100, 30)
    expect(plan.spec.argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_OPENS_WRAPPER, '/bin/bash'])
    const command = plan.spec.env[POST_CONNECT_ENV] ?? ''
    expect(command.startsWith('cd /srv && nix develop -c sh -c ')).toBe(true)
    // The CLI's start, in single quotes inside the shell's own quoted text (a quote in the first is written '\'' in the second).
    expect(command).toContain("exec '\\''" + plan.first.program + "'\\''")
    expect(command).toContain('cd -- ')
  })

  it('a config with no command, or one of spaces only, is launched as before', () => {
    for (const postCommand of [undefined, '   ']) {
      const plan = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: { ...PLAIN, postCommand } }, null, () => true, sid, 100, 30)
      expect(plan.spec.argv[3]).not.toBe(POST_CONNECT_CLI_WRAPPER)
      expect(plan.spec.env).not.toHaveProperty(POST_CONNECT_ENV)
      expect(plan.spec.cwd).toBe('/home/dev/work')
    }
  })
})
