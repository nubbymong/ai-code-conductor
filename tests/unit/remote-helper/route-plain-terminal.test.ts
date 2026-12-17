/**
 * 2.1.3-beta.26 (ADR-030 D20, parity rows Plain terminal and
 * Partner terminal): the route and the launch for a plain terminal, a
 * Terminal only tab or a partner terminal. With the switch on it goes through
 * the session helper on the same checks as a Claude Code tab, never kept (it
 * ends with its tab, as its plain connection does on the usual path, whatever
 * its config's Connection says), so no tmux standing or logind read holds it
 * back. A Terminal only tab's post-connect command (the attach to a session
 * started elsewhere, D20) goes too, run first in its login shell, whatever
 * that is (2.1.3-beta.39, lane LEG39 PR 2: fish, csh, tcsh and any other login
 * shell outside the sh family run it too, each in its own form; until then
 * such a machine kept the usual path for it).
 * A sudo password saved for it goes too (the helper answers its sudo),
 * and so does a container (2.1.3-beta.39): a Terminal only tab in a container is
 * its login shell there, through the session helper placed in the container,
 * after the config's own command; a Runtime the app does not compose starts
 * nothing. A Claude Code tab's route is unchanged. The launch is the login
 * shell itself, in the session's folder for a Terminal only tab and a partner
 * (2.1.3-beta.37: a Terminal only tab opened in the home folder before), with
 * the command carried by a variable and never by an argument, and nothing of
 * any provider.
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, PASSWORD_SIGN_IN_ABSENT, PLAIN_WHY, ROUTE_WHY, helperPostConnect, routeSshTab, type PersistentStanding, type RouteInput, type RouteReason } from '../../../src/main/remote-helper/route'
import { persistentTab } from '../../../src/shared/ssh-persistent'
import { HOLDER_LAUNCH_FAILED, POST_CONNECT_ENV, POST_CONNECT_WRAPPER, SUDO_STEP, forgetOnBash, heldLaunchFailed, postConnectStopGuard, remotePlainLaunchSpec } from '../../../src/main/remote-helper/session'
import { plainTerminalLaunchOf, plainTerminalOf } from '../../../src/main/remote-helper'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import { HolderError } from '../../../src/main/session-helper/connection'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

/** 2.1.3-beta.38 (the remote cutover): the key of a reason's words (with any
 *  detail after a colon), as the route now carries it beside them. */
const keyOf = (why: string): RouteReason => (Object.keys(ROUTE_WHY) as RouteReason[]).find((k) => why === ROUTE_WHY[k] || why.startsWith(`${ROUTE_WHY[k]}: `))!

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const FISH: RemoteMachineRecord = { ...MACHINE, shell: '/usr/bin/fish', shellIsSh: false }
/** A config that never chose a Connection: SSH Persistent. */
const PERSISTENT: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const ATTACH = 'tmux attach -t main'
const NEW: PersistentStanding = { marked: false, sessionUnderTmux: false, configUnderTmux: false }

const shellTab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PERSISTENT, shellOnly: true, machine: MACHINE, bundledSha256: () => SHA, standing: NEW, ...o })
const claudeTab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, ...o })
const AWAY = { via: 'helper', machine: MACHINE, kind: 'away' }
/** A tab in container `name` of the machine: through the helper there (2.1.3-beta.39; the entry is the runtime's own, the machine keeps none here). */
const IN = (name: string, machine: RemoteMachineRecord = MACHINE) => ({ ...AWAY, machine, container: expect.objectContaining({ entry: expect.objectContaining({ name }) }) })

describe('route: a plain terminal goes through the session helper, never kept', () => {
  it('a Terminal only tab, SSH or SSH Persistent, and a partner terminal (its block has persistence off): through the helper with the away clock', () => {
    expect(shellTab()).toEqual(AWAY)
    expect(shellTab({ ssh: PLAIN })).toEqual(AWAY)
    expect(shellTab({ ssh: { ...PERSISTENT, detachable: true } })).toEqual(AWAY)
  })

  it('no tmux standing and no logind read holds it back: it keeps nothing past its tab', () => {
    expect(shellTab({ standing: { ...NEW, sessionUnderTmux: true } })).toEqual(AWAY)
    expect(shellTab({ standing: { ...NEW, restoredUnmarked: true } })).toEqual(AWAY)
    expect(shellTab({ standing: { ...NEW, configUnderTmux: true } })).toEqual(AWAY)
    // Where logind ends a login's processes, its holder
    // starts from an exec kept open for the tab; where it gave no answer,
    // the one-shot hold, as before (its review, MAJOR).
    expect(shellTab({ machine: { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } } })).toEqual({ ...AWAY, machine: { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }, anchored: true })
    expect(shellTab({ machine: { ...MACHINE, logind: undefined } })).toEqual({ ...AWAY, machine: { ...MACHINE, logind: undefined } })
    expect(shellTab({ machine: { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } } })).toEqual({ ...AWAY, machine: { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } } })
    // Never `noReattach`: it is never kept anywhere.
    expect(shellTab({ ssh: { ...PERSISTENT, detachable: true }, machine: { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } } })).not.toHaveProperty('noReattach')
  })

  // 2.1.3-beta.38 (the remote cutover): the helper not taking it sent it the
  // usual way until then; now it starts nothing, with an unmarked tab's step.
  it('a saved mark (a forged or stale remoteVia) does not make it kept: the helper not taking it starts nothing with an unmarked tab\'s step, never a kept one\'s', () => {
    const marked: PersistentStanding = { ...NEW, marked: true }
    expect(shellTab({ standing: marked })).toEqual(AWAY)
    expect(shellTab({ standing: marked, machine: undefined })).toEqual({ via: 'nothing', reason: 'notAdded', why: ROUTE_WHY.notAdded, step: HELPER_ONLY_STEP.notAdded })
  })

  it('persistentTab: SSH Persistent only for a tab that is not a plain terminal', () => {
    expect(persistentTab({}, false)).toBe(true)
    expect(persistentTab({ detachable: true }, false)).toBe(true)
    expect(persistentTab({ detachable: false }, false)).toBe(false)
    expect(persistentTab({}, true)).toBe(false)
    expect(persistentTab({ detachable: true }, true)).toBe(false)
  })

  it('a Terminal only tab with a post-connect command (D20, the attach shape): through the helper, the away clock', () => {
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: ATTACH } })).toEqual(AWAY)
    expect(shellTab({ ssh: { ...PLAIN, postCommand: 'cd /srv && source env' } })).toEqual(AWAY)
  })

  // The helper answers the command's sudo with the saved
  // password (session.ts SUDO_STEP), so a saved one holds nothing back.
  it('a post-connect command goes through with a sudo password saved for it or none; the sudo reason is gone', () => {
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: 'sudo -i', sudoPassword: 'pw' } })).toEqual(AWAY)
    expect(shellTab({ ssh: { ...PERSISTENT, sudoPassword: 'pw' } })).toEqual(AWAY)
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: 'sudo -i' } })).toEqual(AWAY)
    expect(Object.keys(ROUTE_WHY)).not.toContain('sudo')
  })

  // 2.1.3-beta.39 (containers under machines): a Terminal only tab in a container is its login shell
  // there, through the session helper placed in the container (container.ts), so its route is the
  // container's (route-container-ref.test.ts has the table); the machine's own login shell is not
  // the one it runs, so one outside the sh family does not stop it.
  it('a container (its Runtime, or a legacy docker post-connect command): through the helper, in that container, sudo and its saved password included, whatever the machine\'s own login shell', () => {
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'dev' } } })).toEqual(IN('dev'))
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', engine: 'podman', container: 'dev', mode: 'start' } } })).toEqual(IN('dev'))
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: 'sudo docker exec -it dev bash' } })).toEqual(IN('dev'))
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'dev', sudo: true }, sudoPassword: 'pw' } })).toEqual(IN('dev'))
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'dev' } }, machine: FISH })).toEqual(IN('dev', FISH))
    expect(Object.keys(PLAIN_WHY)).toEqual([])
  })

  // The helper answers only a sudo the tab's
  // command (its own, then its container's entry) calls by that name; the
  // usual path types the saved password at any sudo prompt after it.
  // 2.1.3-beta.38 (the remote cutover): a command that calls no sudo by that
  // name kept the usual path until then (sudoNotByName); now it goes through
  // the helper all the same, and such a sudo asks in the terminal.
  it('a saved sudo password goes through the helper, whether or not its command (or its container entry) calls sudo by that name', () => {
    const notByName = AWAY
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: './bring-up.sh', sudoPassword: 'pw' } })).toEqual(notByName)
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: '/usr/bin/sudo -v', sudoPassword: 'pw' } })).toEqual(notByName)
    // A container entered with no sudo, and a command of the config's own before it: the command runs on the machine, as a step of its own, then the container (2.1.3-beta.39, lane CPC39).
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: './bring-up.sh', runtime: { type: 'container', container: 'dev' }, sudoPassword: 'pw' } })).toEqual({ ...IN('dev'), step: { shell: 'sh' } })
    // The recheck at the lane merge, F7: with no post-connect command of its
    // own, its one step is the app's composed entry, which calls sudo by name
    // or none (a docker exec with no sudo shows no sudo prompt, so the usual
    // path would type nothing): through the helper, ticked or not.
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'dev' }, sudoPassword: 'pw' } })).toEqual(IN('dev'))
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: ' ', runtime: { type: 'container', container: 'dev' }, sudoPassword: 'pw' } })).toEqual(IN('dev'))
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', engine: 'podman', container: 'dev', mode: 'start' }, sudoPassword: 'pw' } })).toEqual(IN('dev'))
    // The container's own sudo is the engine's (the machine's sudo, answered by the app from the saved password at the engine, never in the container).
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: './bring-up.sh', runtime: { type: 'container', container: 'dev', sudo: true }, sudoPassword: 'pw' } })).toEqual({ ...IN('dev'), step: { shell: 'sh' } })
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: 'cd /srv && sudo -v', sudoPassword: 'pw' } })).toEqual(AWAY)
    // A partner terminal never enters the container: its ssh block has no Runtime (shared/multi-spawn-rule.ts), so it stays on the machine.
    expect(shellTab({ ssh: { ...PERSISTENT, sudoPassword: 'pw' } })).toEqual(AWAY)
    // No saved sudo password, or no command: nothing to type on either path.
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: './bring-up.sh' } })).toEqual(AWAY)
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: '  ', sudoPassword: 'pw' } })).toEqual(AWAY)
    // A helper-only (Codex) config's plain terminal goes through all the same.
    expect(shellTab({ helperOnly: true, ssh: { ...PERSISTENT, postCommand: './bring-up.sh', sudoPassword: 'pw' } })).toEqual(AWAY)
  })

  // 2.1.3-beta.39 (containers under machines, one way in): the container's entry is no step of the
  // login shell any more (it was typed after the command, then a "Back on the machine" line). The
  // post-connect command is the config's own and nothing else; where it runs is the route's.
  it('helperPostConnect: the config\'s own post-connect command, as it is written; none for spaces only; no container entry, no line after it', () => {
    expect(helperPostConnect({ postCommand: 'cd /srv' })).toBe('cd /srv')
    expect(helperPostConnect({ postCommand: ' \t ' })).toBeUndefined()
    expect(helperPostConnect({})).toBeUndefined()
    // The way in (the 2.1.2 docker line) is the route's to read, never this text's: the route consumes it (container-target.ts).
    expect(helperPostConnect.length).toBe(1)
  })

  // 2.1.3-beta.38 (the remote cutover): the usual path refused it, saying
  // why, until then; now nothing starts, and the tab says so (Edit config).
  it('a Runtime the app does not compose starts nothing and says why', () => {
    const unread = { via: 'nothing', reason: 'containerUnread', why: ROUTE_WHY.containerUnread, step: HELPER_ONLY_STEP.containerUnread }
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'dev; rm -rf ~' } } })).toEqual(unread)
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container' } } })).toEqual(unread)
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'dev', containerDir: '/srv/my app' } } })).toEqual(unread)
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'containr' as 'container', container: 'dev' } } })).toEqual(unread)
    // A Claude Code tab too: the helper would start its CLI on the machine itself.
    expect(claudeTab({ ssh: { ...PLAIN, runtime: { type: 'containr' as 'container', container: 'dev' } } })).toEqual(unread)
    expect(shellTab({ ssh: { ...PERSISTENT, runtime: { type: 'host' } } })).toEqual(AWAY)
  })

  it('a post-connect command on a machine whose login shell is not of the sh family goes through the helper too (2.1.3-beta.39, lane LEG39 PR 2), a plain terminal there as before', () => {
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: ATTACH }, machine: FISH })).toEqual({ ...AWAY, machine: FISH })
    expect(shellTab({ machine: FISH })).toEqual({ ...AWAY, machine: FISH })
    // A command of spaces only is no command, as on the usual path.
    expect(shellTab({ ssh: { ...PERSISTENT, postCommand: '   ' }, machine: FISH })).toEqual({ ...AWAY, machine: FISH })
  })

  const usual: Array<[string, Partial<RouteInput>, string]> = [
    // 2.1.3-beta.30: the app on macOS or Linux is no reason any
    // more (route-app-systems.test.ts).
    // 2.1.3-beta.26: with no password sign-in plugged in (route-password.test.ts: with one).
    ['a password sign-in', { ssh: { ...PERSISTENT, password: 'pw' } }, `${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`],
  ]
  for (const [name, over, why] of usual) {
    it(`${name}: the usual path, saying why`, () => {
      expect(shellTab(over)).toEqual({ via: 'today', reason: keyOf(why), why })
    })
  }

  // 2.1.3-beta.38 (the remote cutover): each took the usual path, saying why, until then.
  const nothing: Array<[string, Partial<RouteInput>, keyof typeof ROUTE_WHY]> = [
    ['a Runtime the app does not compose', { ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'bad name' } } }, 'containerUnread'],
    ['a machine not added', { machine: undefined }, 'notAdded'],
    ['a machine not checked', { machine: { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } } }, 'notChecked'],
    ['no helper for its architecture', { bundledSha256: () => null }, 'noHelper'],
    // 2.1.3-beta.32 (lane L15): only once the app's own update of it failed.
    ['another helper there, its update failed', { machine: { ...MACHINE, helper: { ...MACHINE.helper, sha256: 'b'.repeat(64) } }, otherHelperFailed: true }, 'oldHelper'],
  ]
  for (const [name, over, reason] of nothing) {
    it(`${name}: nothing starts, saying why and the step`, () => {
      expect(shellTab(over)).toEqual({ via: 'nothing', reason, why: ROUTE_WHY[reason], step: HELPER_ONLY_STEP[reason] })
    })
  }

  it('the reasons a plain terminal is not taken for never call it a Claude Code tab', () => {
    for (const [, over] of [...usual, ...nothing]) {
      const r = shellTab(over)
      expect(r.via).not.toBe('helper')
      expect(r.via !== 'helper' ? r.why : '').not.toMatch(/Claude Code/)
    }
    expect(Object.keys(ROUTE_WHY)).not.toContain('shellOnly')
  })
})

describe('route: a Claude Code tab', () => {
  // 2.1.3-beta.26 (ADR-030 D8): its post-connect command runs
  // through the helper too, before its CLI, on a Terminal only tab's two
  // conditions, and one of its own: the attach a Terminal only tab takes
  // through the helper (D20) keeps a Claude Code tab on the usual path, which
  // starts Claude Code inside it (route-post-connect-cli.test.ts has the rest).
  it('its post-connect command goes through the helper (D8), a saved sudo password for it included; a command that opens a shell starts nothing on any login shell, an attach included, and says Opens a shell', () => {
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: 'cd /srv && source .venv/bin/activate' } })).toEqual(AWAY)
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: 'sudo -v && cd /srv', sudoPassword: 'pw' } })).toEqual(AWAY)
    // 2.1.3-beta.39 (lane LEG39, PR 4): a command that opens a shell the table does not take starts nothing (Opens a shell).
    const REFUSED = { via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens }
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: ATTACH } })).toEqual(REFUSED)
    expect(shellTab({ ssh: { ...PLAIN, postCommand: ATTACH } })).toEqual(AWAY)
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: ATTACH, sudoPassword: 'pw' } })).toEqual(REFUSED)
    // 2.1.3-beta.39 (lane LEG39, PR 2): a login shell outside the sh family runs the command too, so an attach there is the opens-a-shell reason of the CLI tab, as on any machine.
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: ATTACH }, machine: FISH })).toEqual(REFUSED)
    expect(Object.keys(ROUTE_WHY)).not.toContain('postCommand')
  })

  it('a container: a Claude Code tab goes through the helper placed in it, and a sudo password with no command changes nothing', () => {
    expect(claudeTab({ ssh: { ...PLAIN, runtime: { type: 'container', container: 'dev' } } })).toEqual(IN('dev'))
    expect(claudeTab({ ssh: { ...PLAIN, sudoPassword: 'pw' } })).toEqual(AWAY)
    // The words a container that cannot run says: the route's own states (route-states.test.ts).
    expect(ROUTE_WHY.containerStopped).toMatch(/not running/)
    expect(ROUTE_WHY.containerNotSupported).toMatch(/Windows/)
  })

  it('SSH Persistent is still kept until it is ended', () => {
    expect(claudeTab({ ssh: PERSISTENT, standing: NEW })).toEqual({ via: 'helper', machine: MACHINE, kind: 'until-ended' })
  })

  it('the new reasons have a helper-only step', () => {
    expect(HELPER_ONLY_STEP.containerUnread).toMatch(/Runtime settings/)
    expect(Object.keys(HELPER_ONLY_STEP)).not.toContain('sudo')
    // 2.1.3-beta.39 (lane LEG39, PR 2): a login shell outside the sh family runs a post-connect command through the helper, so no reason names it.
    expect(Object.keys(ROUTE_WHY)).not.toContain('postCommandShell')
    expect(Object.keys(HELPER_ONLY_STEP)).not.toContain('postCommandShell')
    expect(HELPER_ONLY_STEP.containerStopped).toMatch(/start its container/)
    expect(HELPER_ONLY_STEP.containerNotFound).toMatch(/container its machine keeps/)
    // A container config's own command runs on the machine first (2.1.3-beta.39, lane CPC39): a command that did not succeed starts nothing in the container, and its words and its step name the command and what mends it.
    expect(ROUTE_WHY.containerCommandFailed).toMatch(/container/)
    expect(ROUTE_WHY.containerCommandFailed).toMatch(/post-connect command/)
    expect(ROUTE_WHY.containerCommandFailed).toMatch(/on the machine/)
    expect(HELPER_ONLY_STEP.containerCommandFailed).toMatch(/post-connect command/)
    expect(HELPER_ONLY_STEP.containerCommandFailed).toMatch(/Restart/)
    expect(Object.keys(ROUTE_WHY)).not.toContain('containerPostCommand')
    // A sudo password the engine needs: its why and its step name the config's saved sudo password.
    expect(ROUTE_WHY.containerSudo).toMatch(/sudo password/)
    expect(HELPER_ONLY_STEP.containerSudo).toMatch(/sudo password/)
  })
})

describe('route: a plain terminal of a helper-only (Codex) config', () => {
  // Its provider has no usual path, so before 2.1.3-beta.26 its Terminal only
  // tab and its partner terminal started nothing at all.
  const codexShell = (o: Partial<RouteInput> = {}) => shellTab({ helperOnly: true, ...o })

  it('goes through the session helper as any plain terminal does, never kept', () => {
    expect(codexShell()).toEqual(AWAY)
    expect(codexShell({ ssh: { ...PERSISTENT, postCommand: ATTACH } })).toEqual(AWAY)
  })

  it('where the helper cannot take it, nothing starts and the step that mends it is said', () => {
    expect(codexShell({ ssh: { ...PERSISTENT, postCommand: 'sudo -i', sudoPassword: 'pw' } })).toEqual(AWAY)
    expect(codexShell({ ssh: { ...PERSISTENT, runtime: { type: 'container', container: 'bad name' } } })).toEqual({ via: 'nothing', reason: 'containerUnread', why: HELPER_ONLY_WHY.containerUnread, step: HELPER_ONLY_STEP.containerUnread })
    expect(codexShell({ ssh: { ...PERSISTENT, postCommand: ATTACH }, machine: FISH })).toEqual({ ...AWAY, machine: FISH })
    expect(codexShell({ machine: undefined })).toEqual({ via: 'nothing', reason: 'notAdded', why: ROUTE_WHY.notAdded, step: HELPER_ONLY_STEP.notAdded })
  })
})

describe('the launch of a plain terminal (remotePlainLaunchSpec)', () => {
  const env = { COLORFGBG: '0;15' }

  // 2.1.3-beta.37 (the remote Terminal-only folder report): a Terminal only
  // tab opens in its config's folder there, as one on this computer does.
  // Mutation to prove this can fail: launch a Terminal only tab in the home
  // folder again (session.ts remotePlainLaunchSpec's cwd).
  it('a Terminal only tab: the login shell itself, interactive and login, in its config\'s folder there', () => {
    const spec = remotePlainLaunchSpec(MACHINE, { partner: false }, env, '~/work', 100, 30)
    expect(spec).toEqual({
      argv: ['/bin/bash', '-il'],
      cwd: '/home/dev/work',
      env: { HOME: '/home/dev', USER: 'dev', LOGNAME: 'dev', SHELL: '/bin/bash', PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'en_GB.UTF-8', TERM: 'xterm-256color', COLORTERM: 'truecolor', COLORFGBG: '0;15' },
      cols: 100, rows: 30,
    })
    expect(checkLaunch(spec, 'unix')).toBeNull()
    expect(remotePlainLaunchSpec(MACHINE, { partner: false }, env, '/srv/app', 100, 30).cwd).toBe('/srv/app')
    expect(remotePlainLaunchSpec(MACHINE, { partner: false }, env, 'proj', 100, 30).cwd).toBe('/home/dev/proj')
    // No folder, or the home folder itself: the home folder.
    for (const p of ['~', '', undefined]) expect(remotePlainLaunchSpec(MACHINE, { partner: false }, env, p, 100, 30).cwd, String(p)).toBe('/home/dev')
    // A folder the spawn's door refuses is refused here too, as for a partner.
    expect(() => remotePlainLaunchSpec(MACHINE, { partner: false }, env, '/srv/a;b', 100, 30)).toThrow(/cannot be started in through the session helper/)
  })

  it('a partner terminal: the same, in the session\'s folder there, with no typed cd line', () => {
    expect(remotePlainLaunchSpec(MACHINE, { partner: true }, env, '~/work', 100, 30)).toMatchObject({ argv: ['/bin/bash', '-il'], cwd: '/home/dev/work' })
    expect(remotePlainLaunchSpec(MACHINE, { partner: true }, env, '/srv/app', 100, 30).cwd).toBe('/srv/app')
    expect(remotePlainLaunchSpec(MACHINE, { partner: true }, env, '~', 100, 30).cwd).toBe('/home/dev')
  })

  it('a login shell outside the sh family is started as a login shell with -l', () => {
    expect(remotePlainLaunchSpec(FISH, { partner: false }, env, '~', 80, 24).argv).toEqual(['/usr/bin/fish', '-l'])
    expect(remotePlainLaunchSpec(FISH, { partner: false, postCommand: ' ' }, env, '~', 80, 24).argv).toEqual(['/usr/bin/fish', '-l'])
  })

  it('a post-connect command (D20): the fixed wrapper in the login shell, in its config\'s folder there, the shell after it as $0, and the command in a variable, never an argument', () => {
    const spec = remotePlainLaunchSpec(MACHINE, { partner: false, postCommand: ATTACH }, env, '~/work', 100, 30)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_WRAPPER, '/bin/bash'])
    expect(spec.argv.join(' ')).not.toContain('tmux')
    expect(spec.env[POST_CONNECT_ENV]).toBe(ATTACH)
    expect(spec.cwd).toBe('/home/dev/work')
    expect(checkLaunch(spec, 'unix')).toBeNull()
    // A command of spaces only is none.
    expect(remotePlainLaunchSpec(MACHINE, { partner: false, postCommand: '  ' }, env, '~', 100, 30)).toMatchObject({ argv: ['/bin/bash', '-il'] })
    expect(remotePlainLaunchSpec(MACHINE, { partner: false, postCommand: '  ' }, env, '~', 100, 30).env).not.toHaveProperty(POST_CONNECT_ENV)
  })

  // Review fix round, and recheck C2: Ctrl-C in the command
  // (a tail -f, a watch, a loop) leaves the tab at an interactive shell, as
  // the usual path's typed line does. bash: its EXIT trap, which its -c path
  // runs after Ctrl-C anywhere in the command (a trap on INT would let a loop
  // end with no trap run), with exit, logout and the helper's hangup passing
  // by it; any other sh-family shell: its own trap on INT. Set only while the
  // command runs (the live job's Ctrl-C steps read both on a real host).
  it('the wrapper takes the command from its variable, unsets that before running it, sets the stop guard only while it runs, then starts the shell again, interactive, in its place', () => {
    expect(POST_CONNECT_ENV).toBe('AICC_POST_CONNECT')
    const forget = 'if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout; fi'
    // SUDO_STEP before the command; its function and variables go on both ways out.
    const sudoForget = '[ -z "${aicc_sudo-}" ] || unset -f sudo'
    const sudoVars = 'aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass'
    expect(POST_CONNECT_WRAPPER).toBe(`aicc_post_connect=$AICC_POST_CONNECT; unset AICC_POST_CONNECT; ${SUDO_STEP}; ${postConnectStopGuard(`${sudoForget}; unset aicc_post_connect ${sudoVars}; ${forget}; exec "$0" -i`)}; eval "$aicc_post_connect"; trap - INT EXIT HUP; ${sudoForget}; unset aicc_post_connect ${sudoVars}; ${forget}; exec "$0" -i`)
  })

  // Bash, outside its POSIX mode and
  // in it, exports a function under an rc file's `set -a`, so the wrapper's
  // exit and logout reached the shell after the command, and every bash
  // started from it, where an exit passed by a script's EXIT trap. They are
  // forgotten on bash before the shell takes its place, on both ways out
  // (post-connect-sh.test.ts runs it on bash in CI, under BASH_ENV).
  it('on bash the wrapper forgets its own functions before the shell takes its place; no other shell exports one', () => {
    expect(forgetOnBash('exit logout')).toBe('if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout; fi')
  })

  it('the stop guard: bash outside its POSIX mode by EXIT (exit, logout and a hangup pass by it), every other sh-family shell by INT', () => {
    expect(postConnectStopGuard('S')).toBe(
      'if [ -n "${BASH_VERSION-}" ] && ! shopt -oq posix; then '
      + "trap 'S' EXIT; trap 'trap - EXIT; exit 129' HUP; "
      + "eval 'exit() { set -- \"${1-$?}\"; trap - EXIT; builtin exit \"$1\"; }; logout() { set -- \"${1-$?}\"; trap - EXIT; builtin logout \"$1\"; }'; "
      + "else trap 'S' INT; fi",
    )
  })

  it('a post-connect command on a login shell outside the sh family has a form of its own (2.1.3-beta.39, lane LEG39 PR 2: post-connect-login-shells.test.ts), and a Windows machine whose shell is not read has none', () => {
    expect(() => remotePlainLaunchSpec(FISH, { partner: false, postCommand: ATTACH }, env, '~', 80, 24)).not.toThrow()
    expect(() => remotePlainLaunchSpec({ ...FISH, flavour: 'windows', os: 'Windows', home: 'C:\\Users\\dev', outerShell: undefined }, { partner: false, postCommand: ATTACH }, env, '~', 80, 24)).toThrow()
  })

  it('nothing of any provider: no CLI, no session folder on PATH, no variable of the app', () => {
    const spec = remotePlainLaunchSpec(MACHINE, { partner: true, postCommand: ATTACH }, env, '~', 100, 30)
    expect(Object.keys(spec.env).filter((k) => /TOKEN|SECRET|KEY|^CCC_|^ANTHROPIC|^CLAUDE|^CODEX/i.test(k))).toEqual([])
    expect(spec.env.PATH).toBe(MACHINE.path)
    expect(spec.argv).not.toContain(MACHINE.claudePath)
  })
})

describe('plainTerminalOf: a partner by its PTY id, a Terminal only tab with its command', () => {
  it('reads each', () => {
    expect(plainTerminalOf('s-1-partner', {})).toEqual({ partner: true })
    expect(plainTerminalOf('s-1', {})).toEqual({ partner: false })
    expect(plainTerminalOf('s-1', { postCommand: ATTACH })).toEqual({ partner: false, postCommand: ATTACH })
    expect(plainTerminalOf('s-1', { postCommand: ' \t ' })).toEqual({ partner: false })
  })

  // 2.1.3-beta.39 (one way in): the container's entry is no step of the login shell and plainTerminalOf
  // reads no Runtime: the tab's post-connect command is the config's own, and the route (not this) says
  // whether the tab runs in a container (container-target.ts).
  it('a Terminal only tab: the config\'s own command only; the docker line and the Runtime are the route\'s to read', () => {
    expect(plainTerminalOf('s-1', { postCommand: 'cd /srv' })).toEqual({ partner: false, postCommand: 'cd /srv' })
    expect(plainTerminalOf('s-1', { postCommand: ' ' })).toEqual({ partner: false })
    expect(plainTerminalOf('s-1', {})).toEqual({ partner: false })
    expect(plainTerminalOf('s-1-partner', { postCommand: 'cd /srv' })).toEqual({ partner: true, postCommand: 'cd /srv' })
  })

  // 2.1.3-beta.37 and 2.1.3-beta.39: a Terminal only tab opens in its config's folder; a tab in a
  // container opens in the folder the route read for it (the config's folder inside the container, else
  // the container user's home), which plainTerminalPty hands over as the folder it passes here.
  it('a Terminal only tab: its launch in the folder it is given, whatever its command', () => {
    const cwd = (id: string, ssh: Pick<SSHOptions, 'postCommand' | 'remotePath'>): string => plainTerminalLaunchOf(id, ssh, MACHINE, {}, 100, 30).spec.cwd
    expect(cwd('s-1', { remotePath: '/srv/app' })).toBe('/srv/app')
    expect(cwd('s-1', { postCommand: 'cd /srv', remotePath: '/srv/app' })).toBe('/srv/app')
    expect(cwd('s-1-partner', { remotePath: '/srv/app' })).toBe('/srv/app')
    expect(cwd('s-1', { postCommand: ATTACH, remotePath: '/srv/app' })).toBe('/srv/app')
  })
})

// A partner's launch goes to its home folder only
// when the holder itself said it could not start the program, on a
// connection still open (the RemoteDriver's retry asks this).
describe('heldLaunchFailed: the holder\'s own answer, never an io of this computer\'s', () => {
  const open = { isClosed: false }
  const closed = { isClosed: true }
  const held = new HolderError('io', `${HOLDER_LAUNCH_FAILED}: No such file or directory (os error 2)`)

  it('the holder\'s answer on an open connection', () => {
    expect(HOLDER_LAUNCH_FAILED).toBe('could not start the program')
    expect(heldLaunchFailed(held, open)).toBe(true)
  })

  it('not on a connection that closed since, not a closed or dropped link, not a failed write, not another code, not a plain error', () => {
    expect(heldLaunchFailed(held, closed)).toBe(false)
    expect(heldLaunchFailed(new HolderError('io', 'the connection is closed'), open)).toBe(false)
    expect(heldLaunchFailed(new HolderError('io', 'the connection closed'), open)).toBe(false)
    expect(heldLaunchFailed(new HolderError('io', 'write EPIPE'), open)).toBe(false)
    expect(heldLaunchFailed(new HolderError('busy', `${HOLDER_LAUNCH_FAILED}: x`), open)).toBe(false)
    expect(heldLaunchFailed(new Error(`${HOLDER_LAUNCH_FAILED}: x`), open)).toBe(false)
  })
})
