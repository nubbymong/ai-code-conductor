/**
 * 2.1.3-beta.39 (lane LEG39, PR 4): a CLI tab whose post-connect command opens
 * a shell of its own goes through the session helper when the shell is one of a
 * closed table (nix develop, nix-shell, poetry shell, pipenv shell, scl enable,
 * a plain bash, zsh or sh): the CLI is made that shell's own command, so it runs
 * inside it as the usual SSH path started it. Any other command that opens a
 * shell (another user, another machine, a session of its own, a shell outside the
 * table) is refused: the tab says Opens a shell, with Edit config, and starts
 * nothing. The reader's own rows are post-connect-opens-reader.test.ts.
 *
 * - Route: the table's commands go through the helper for Claude Code and for a session that only the helper runs,
 *   SSH and SSH Persistent, a kept tab too; a refused one starts nothing, whoever
 *   the assistant is, and a Windows machine's are all refused. A Terminal only
 *   tab, a partner and a container config's own command are not read.
 * - State: the key left the NOT-YET list; its class is `refused`, its state
 *   Opens a shell, its one action Edit config.
 * - Launch (remoteLaunchSpec): the login shell with POST_CONNECT_OPENS_WRAPPER in
 *   the home folder, the rewritten command (the CLI's start made the shell's own
 *   command) in POST_CONNECT_ENV only, never an argument of the login shell (the start text inside it is an argument of the shell it opens, and the
 *   names the launch may put in it are pinned below).
 *
 * Real shells run the wrapper and the rewritten commands in
 * post-connect-opens-real-shell.test.ts (CI).
 */
import { describe, it, expect } from 'vitest'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, MARKED_STEP, ROUTE_WHY, routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import { CSH_POST_CONNECT, FISH_POST_CONNECT, OTHER_POST_CONNECT_CLI_WRAPPER, POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_HAND_ENV, POST_CONNECT_OPENS_WRAPPER, POST_CONNECT_TAIL_ENV, SUDO_STEP, SUDO_ENV, newSudoToken, postConnectStopGuard, remoteHelperCommands, remoteLaunchSpec, remoteSessionId, sudoLaunchEnv } from '../../../src/main/remote-helper/session'
import { remoteLaunchOf } from '../../../src/main/remote-helper'
import { TMUX_REATTACH_STEP } from '../../../src/main/remote-helper/tmux-reattach'
import { claudeRemoteEnv, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import { REMOTE_NOT_YET, REMOTE_ROUTE_ACTION_WORDS, REMOTE_ROUTE_REASONS, REMOTE_ROUTE_STATES } from '../../../src/shared/remote-machines'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const WINDOWS: RemoteMachineRecord = {
  ...MACHINE, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', logind: undefined,
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows', local: 'C:\\Users\\dev\\AppData\\Local\\aicc',
}
const PERSISTENT: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work' }
const PLAIN: SSHOptions = { ...PERSISTENT, detachable: false }
const NEW: PersistentStanding = { marked: false, sessionUnderTmux: false, configUnderTmux: false }
const AWAY = { via: 'helper', machine: MACHINE, kind: 'away' }
const KEPT = { via: 'helper', machine: MACHINE, kind: 'until-ended' }

const claudeTab = (o: Partial<RouteInput> = {}) => routeSshTab({ platform: 'win32', ssh: PLAIN, shellOnly: false, machine: MACHINE, bundledSha256: () => SHA, standing: NEW, ...o })
const helperOnlyTab = (o: Partial<RouteInput> = {}) => claudeTab({ helperOnly: true, ...o })

/** The table's commands, one each, as a config saves them. */
const TABLE = ['nix develop', 'cd ~/proj && nix develop .#dev', 'nix-shell -p git', 'poetry shell', 'cd app && pipenv shell', 'scl enable rh-python38 bash', 'cd /srv && bash', 'zsh', 'sh']
/** Commands that open a shell the table does not take. */
const REFUSED = ['su - app', 'sudo -i', 'cd /srv && ssh inner', 'tmux attach -t main', 'screen -r main', 'exec zsh', 'env FOO=1 nix develop', 'nix develop; echo done', 'dash', 'bash -i', 'nix develop 2>/dev/null']

describe('route: a command that opens a shell of the table goes through the session helper', () => {
  it.each(TABLE)('%s: Claude Code and a helper-only session, SSH with the away clock and SSH Persistent kept until it is ended', (postCommand) => {
    for (const tab of [claudeTab, helperOnlyTab]) {
      expect(tab({ ssh: { ...PLAIN, postCommand } })).toEqual(AWAY)
      expect(tab({ ssh: { ...PERSISTENT, postCommand } })).toEqual(KEPT)
    }
    // A kept tab goes on through the helper too.
    expect(claudeTab({ ssh: { ...PERSISTENT, postCommand }, standing: { ...NEW, marked: true } })).toEqual(KEPT)
  })

  it('a Terminal only tab and a partner terminal read no command: a shell comes after it either way', () => {
    for (const postCommand of [...TABLE, ...REFUSED]) expect(claudeTab({ ssh: { ...PLAIN, postCommand }, shellOnly: true })).toEqual(AWAY)
  })

  it('a container config\'s own command is a step of the machine, held until it ends: the rule does not read it', () => {
    const machine = { ...MACHINE, containers: [{ name: 'maps-dev', engine: 'docker' as const, sudo: false, mode: 'join' as const, shell: 'bash', addedAt: 5 }] }
    const runtime = { type: 'container' as const, engine: 'docker' as const, container: 'maps-dev' }
    for (const postCommand of ['su - app', 'nix develop', 'bash']) {
      expect(claudeTab({ machine, ssh: { ...PLAIN, postCommand, runtime } }), postCommand).toMatchObject({ via: 'helper', container: { entry: { name: 'maps-dev' } }, step: { shell: 'sh' } })
    }
  })

  it('a tab with a saved sudo password goes on through the helper as any command\'s does', () => {
    expect(claudeTab({ ssh: { ...PLAIN, postCommand: 'sudo systemctl start app && nix develop', sudoPassword: 'pw' } })).toEqual(AWAY)
  })
})

describe('route: any other command that opens a shell starts nothing, and the tab says Opens a shell', () => {
  const nothing = (extra: Record<string, unknown> = {}) => ({ via: 'nothing', reason: 'postCommandOpens', why: ROUTE_WHY.postCommandOpens, step: HELPER_ONLY_STEP.postCommandOpens, ...extra })

  it.each(REFUSED)('%s: for Claude Code and a helper-only session, kept or not', (postCommand) => {
    expect(claudeTab({ ssh: { ...PLAIN, postCommand } })).toEqual(nothing())
    expect(claudeTab({ ssh: { ...PERSISTENT, postCommand } })).toEqual(nothing())
    expect(helperOnlyTab({ ssh: { ...PLAIN, postCommand } })).toEqual(nothing())
    // A kept tab names the step that mends it.
    expect(claudeTab({ ssh: { ...PERSISTENT, postCommand }, standing: { ...NEW, marked: true } })).toEqual(nothing({ step: MARKED_STEP.end }))
  })

  it('a Windows machine\'s command that opens a shell is refused, whatever its ssh shell: the table is the POSIX shells\'', () => {
    const gitBash = { ...WINDOWS, outerShell: 'git-bash' as const, outerShellPath: 'C:\\Program Files\\Git\\bin\\bash.exe' }
    expect(claudeTab({ machine: WINDOWS, ssh: { ...PLAIN, postCommand: 'cmd /k' } })).toEqual(nothing())
    expect(claudeTab({ machine: { ...WINDOWS, outerShell: 'powershell' }, ssh: { ...PLAIN, postCommand: 'powershell -NoExit' } })).toEqual(nothing())
    // Git Bash's bash is the table's bash by name, and is refused there all the same.
    expect(claudeTab({ machine: gitBash, ssh: { ...PLAIN, postCommand: 'bash' } })).toEqual(nothing())
    expect(helperOnlyTab({ machine: gitBash, ssh: { ...PLAIN, postCommand: 'bash' } })).toEqual(nothing())
    // A command that opens no shell there goes through the helper, as before.
    expect(claudeTab({ machine: gitBash, ssh: { ...PLAIN, postCommand: 'cd ~/proj' } })).toMatchObject({ via: 'helper' })
  })

  it('the words: no assistant named (a helper-only session is refused with the same sentence), the way through named', () => {
    expect(HELPER_ONLY_WHY).not.toHaveProperty('postCommandOpens')
    expect(ROUTE_WHY.postCommandOpens).toBe('its post-connect command opens a shell the session helper cannot start the assistant inside: one of another user or on another machine (su, sudo -i, ssh, a tmux or screen attach), or one outside the few it takes (nix develop, nix-shell, poetry shell, pipenv shell, scl enable, a plain bash, zsh or sh), or one of those few on a machine whose login shell is fish, csh or tcsh, or one that is not the last thing the command does, or one the command can skip (after ||, or after a test with &&)')
    expect(HELPER_ONLY_STEP.postCommandOpens).toBe('make its config\'s post-connect command end, or add that machine, or that user on it, as a machine of its own and point the config at it, then Restart')
    expect(ROUTE_WHY.postCommandOpens).not.toMatch(/usual SSH path/i)
    expect(ROUTE_WHY.postCommandOpens).not.toMatch(/Claude Code/)
  })
})

describe('the key left the NOT-YET list: refused, Opens a shell, with Edit config', () => {
  it('its class, its state and its action; the list holds neither', () => {
    expect(REMOTE_ROUTE_REASONS.postCommandOpens).toEqual({ class: 'refused' })
    expect(REMOTE_ROUTE_STATES.postCommandOpens).toEqual({ state: 'Opens a shell', action: 'editConfig' })
    expect(REMOTE_ROUTE_ACTION_WORDS.editConfig).toBe('Edit config')
    expect(REMOTE_NOT_YET).not.toContain('postCommandOpens')
  })
})

describe('the launch (remoteLaunchSpec): the CLI is the shell\'s own command', () => {
  const cli = { program: '/usr/bin/claude', args: ['--model', 'opus', '--settings', "/home/dev/.aicc/it's/settings.json"], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }
  const env = { COLORFGBG: '15;0' }
  const q = (s: string): string => `'${s.split("'").join("'\\''")}'`
  /** The CLI's start as the launch writes it: the folder, the stand-in's folder if any, the program and its arguments, each quoted. */
  /** The launch's own variables the start sets inside the shell (a shell that clears its environment, nix-shell --pure, would lose them): the
   *  account's LANG, TERM and COLORTERM only where the shell has none (what the user's own command exported is the one the CLI gets), then the
   *  provider's and the terminal's outright. TERM reads `dumb` as none too: bash sets TERM=dumb itself where its environment has none
   *  (`nix develop -i` drops TERM, and the `sh` of a nix shell is bash), and a CLI given `dumb` loses its colours or, for Codex, warns and asks to continue.
   *  Not HOME, USER, LOGNAME, SHELL or PATH (the shell's own), nor the command's variable or the sudo answer's (the wrapper takes them off). */
  const DEFAULTS: Array<[string, string]> = [['LANG', 'en_GB.UTF-8'], ['TERM', 'xterm-256color'], ['COLORTERM', 'truecolor']]
  const defaultOf = (k: string, v: string): string => (k === 'TERM' ? `case \${TERM-} in ''|dumb) TERM=${q(v)} ;; esac` : `[ -n "\${${k}-}" ] || ${k}=${q(v)}`)
  const carried = (c: { env: Readonly<Record<string, string>> }): string => [
    ...DEFAULTS.map(([k, v]) => defaultOf(k, v)),
    'export LANG TERM COLORTERM',
    'export ' + Object.entries({ ...c.env, ...env }).map(([k, v]) => `${k}=${q(v)}`).join(' '),
  ].join('; ')
  const startOf = (c: { program: string; args: readonly string[]; env: Readonly<Record<string, string>> }, folder: string, bin?: string): string => [
    `cd -- ${q(folder)} || exit 1`,
    carried(c),
    ...(bin ? [`PATH=${q(bin)}"\${PATH:+:$PATH}"`, 'export PATH'] : []),
    `exec ${[c.program, ...c.args].map(q).join(' ')}`,
  ].join('; ')
  const start = (folder: string, bin?: string): string => startOf(cli, folder, bin)
  const launch = (postCommand: string, more: { folder?: string; remotePath?: string; sudo?: Parameters<typeof remoteLaunchSpec>[8]; tmux?: string; cli?: typeof cli & { clipStandIn?: boolean } } = {}) =>
    remoteLaunchSpec(MACHINE, more.cli ?? cli, env, more.remotePath ?? '~/work', 100, 30, more.folder, { command: postCommand, name: 'Claude Code' }, more.sudo, more.tmux)

  it.each([
    ['nix develop', "nix develop -c sh -c"],
    ['cd ~/proj && nix develop .#dev', "cd ~/proj && nix develop .#dev -c sh -c"],
    ['nix-shell -p git', 'nix-shell -p git --run'],
    ['poetry shell', 'poetry run sh -c'],
    ['cd app && pipenv shell', 'cd app && pipenv run sh -c'],
    // scl takes the command as ONE word: a lone word is run as written, several are joined by rules of its own that quote nothing.
    ['scl enable rh-python38 bash', 'scl enable rh-python38'],
    // The user's own `--` goes: with it, scl joins the words after it by three rules (bare, the first bare and the rest in double quotes, every word in double quotes), none of which runs a lone word as written.
    ['scl enable rh-python38 -- bash', 'scl enable rh-python38'],
    ['scl enable devtoolset-9 rh-git218 --   zsh', 'scl enable devtoolset-9 rh-git218'],
    ['cd /srv && bash', 'cd /srv && bash -lc'],
    ['zsh', 'zsh -lc'],
    ['sh', 'sh -lc'],
  ])('%s: the command ends with the CLI\'s start, quoted, as the shell\'s own command', (command, head) => {
    const spec = launch(command)
    expect(spec.env[POST_CONNECT_ENV]).toBe(`${head} ${q(start('/home/dev/work'))}`)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_OPENS_WRAPPER, '/bin/bash'])
    expect(spec.cwd).toBe('/home/dev')
    expect(checkLaunch(spec, 'unix')).toBeNull()
  })

  it('the command in its variable only: never an argument; every other variable as without a command', () => {
    const without = remoteLaunchSpec(MACHINE, cli, env, '~/work', 100, 30)
    const spec = launch('cd /srv && nix develop')
    const { [POST_CONNECT_ENV]: _, ...rest } = spec.env
    expect(rest).toEqual(without.env)
    expect(spec.argv.join('\n')).not.toContain('nix develop')
    expect(spec.argv.join('\n')).not.toContain('/srv')
  })

  it('with the clipboard stand-in: its folder is first on PATH inside the shell, after what the shell\'s environment set', () => {
    const folder = remoteHelperCommands(MACHINE, remoteSessionId('t-1')).folder
    const spec = launch('nix develop', { folder, remotePath: '/srv/app', cli: { ...cli, clipStandIn: true } })
    expect(spec.env[POST_CONNECT_ENV]).toBe(`nix develop -c sh -c ${q(start('/srv/app', `${folder}/bin`))}`)
    // Not on the login shell's own PATH: the wrapper puts it there after the command.
    expect(spec.env.PATH).toBe(MACHINE.path)
  })

  it('a Claude Code tab through remoteLaunchOf: the same wrapper and a start that names its program', () => {
    const plan = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: { ...PLAIN, postCommand: 'bash' } }, null, () => true, remoteSessionId('opens-claude'), 100, 30)
    expect(plan.spec.argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_OPENS_WRAPPER, '/bin/bash'])
    const bin = `${remoteHelperCommands(MACHINE, remoteSessionId('opens-claude')).folder}/bin`
    expect(plan.first.program).toBe(MACHINE.claudePath)
    expect(plan.spec.env[POST_CONNECT_ENV]).toBe(`bash -lc ${q(startOf(plan.first, '/home/dev/work', bin))}`)
  })

  it('a command that opens no shell keeps the CLI wrapper, as before; a refused one is never launched', () => {
    const spec = launch('cd /srv && export X=1')
    expect(spec.argv[3]).not.toBe(POST_CONNECT_OPENS_WRAPPER)
    expect(spec.env[POST_CONNECT_ENV]).toBe('cd /srv && export X=1')
    for (const command of REFUSED) expect(() => launch(command), command).toThrow(/opens a shell/)
  })

  it('a session left under tmux: the step comes first and takes the name; the command is not read (the step never runs it), so a shell the table does not take is no reason to refuse the attach', () => {
    for (const command of ['nix develop', ...REFUSED]) {
      const spec = launch(command, { tmux: 'sess-1', folder: '/home/dev/.aicc/sess' })
      expect(spec.argv.slice(0, 6), command).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${POST_CONNECT_CLI_WRAPPER}`, '/bin/bash', 'sess-1'])
      expect(spec.env[POST_CONNECT_ENV], command).toBe(command)
    }
  })

  it('the variables: the account\'s folder and every other the provider sets are set inside the shell, so a shell that clears its environment keeps them; nothing the wrapper takes off', () => {
    const withAccount = { ...cli, env: { CLAUDE_CONFIG_DIR: '/home/dev/.claude-b', PROVIDER_HOME: "/home/dev/it's" } }
    const sudo = { token: newSudoToken(), helperPath: '/home/dev/.aicc/h/aicc-helper', store: '/home/dev/.aicc/store', sid: 'sid-1' }
    const spec = launch('sudo true; nix-shell --pure', { cli: withAccount, sudo })
    const text = spec.env[POST_CONNECT_ENV]
    // The start's own text: the command's last word, in single quotes (a quote in it written '\'').
    const inner = text.slice(text.indexOf('--run ') + 6).slice(1, -1).split("'\\''").join("'")
    expect(inner).toContain(`[ -n "\${LANG-}" ] || LANG='en_GB.UTF-8'; case \${TERM-} in ''|dumb) TERM='xterm-256color' ;; esac; [ -n "\${COLORTERM-}" ] || COLORTERM='truecolor'; export LANG TERM COLORTERM; export CLAUDE_CONFIG_DIR='/home/dev/.claude-b' PROVIDER_HOME='/home/dev/it'\\''s' COLORFGBG='15;0'; exec `)
    // Not the identity, the PATH, the command's variable or the sudo answer's.
    expect(inner).not.toMatch(/(^|[\s;])(HOME|USER|LOGNAME|SHELL|PATH)=/)
    for (const never of [POST_CONNECT_ENV, ...Object.values(SUDO_ENV)]) expect(inner, never).not.toContain(never)
  })

  it('the account\'s LANG, TERM and COLORTERM are set only where the shell has none, never outright; the provider\'s and the terminal\'s are exported outright', () => {
    const inner = (c: typeof cli): string => {
      const spec = remoteLaunchSpec(MACHINE, c, env, '~/work', 100, 30, undefined, { command: 'nix-shell --pure', name: 'Claude Code' })
      const text = spec.env[POST_CONNECT_ENV]
      return text.slice(text.indexOf('--run ') + 6).slice(1, -1).split("'\\''").join("'")
    }
    const text = inner(cli)
    for (const name of ['LANG', 'COLORTERM']) expect(text, name).toContain(`[ -n "\${${name}-}" ] || ${name}=`)
    // TERM reads `dumb` as none: bash gives itself TERM=dumb where its environment has none (`nix develop -i` drops TERM, and the `sh` of a nix
    // shell is bash), so the plain "is it empty" test of the other two would keep `dumb` for the CLI (current Codex warns and asks to continue on it, and
    // a CLI loses its colours). The old form is gone.
    expect(text).toContain(`case \${TERM-} in ''|dumb) TERM='xterm-256color' ;; esac`)
    expect(text).not.toContain('[ -n "${TERM-}" ]')
    for (const name of ['LANG', 'TERM', 'COLORTERM']) expect(text, name).not.toMatch(new RegExp(`export [^;]*\\b${name}=`))
    expect(text).toContain('export LANG TERM COLORTERM')
    // The provider's and the terminal's variables are exported outright, after the defaults. (A provider that sets one of the three is refused by the launch itself.)
    expect(text).toContain("export CLAUDE_CODE_DISABLE_MOUSE='1' COLORFGBG='15;0'; exec ")
    expect(text.indexOf('export LANG TERM COLORTERM')).toBeLessThan(text.indexOf("export CLAUDE_CODE_DISABLE_MOUSE='1'"))
  })

  it('the start is an argument of the opened shell\'s process: the provider\'s variable names today are paths, switches and ids (a pin: a name added here is read for a secret first)', () => {
    const all = Object.keys(claudeRemoteEnv({ disableAutoMemory: true, settings: { classicTerminalCopyPaste: true, clickableQuestions: false, disableBackgroundTasks: true }, configDir: '/home/dev/.claude-b' } as never)).sort()
    expect(all).toEqual([
      'CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS', 'CLAUDE_CODE_DISABLE_MOUSE', 'CLAUDE_CODE_DISABLE_MOUSE_CLICKS', 'CLAUDE_CONFIG_DIR',
    ])
    for (const n of all) expect(n, n).not.toMatch(/TOKEN|SECRET|PASSW|CREDENTIAL|API_?KEY|PRIVATE_?KEY|AUTH/i)
  })

  it('a variable name a shell cannot set is refused at the launch, not dropped', () => {
    expect(() => launch('nix develop', { cli: { ...cli, env: { 'BAD NAME': '1' } } })).toThrow(/variable name/)
    expect(() => launch('nix develop', { cli: { ...cli, env: { '1ABC': '1' } } })).toThrow(/variable name/)
  })

  it('a saved sudo password: its variables reach the wrapper as they reach the CLI wrapper, and the command\'s own sudo is answered', () => {
    const sudo = { token: newSudoToken(), helperPath: '/home/dev/.aicc/h/aicc-helper', store: '/home/dev/.aicc/store', sid: 'sid-1' }
    const spec = launch('sudo systemctl start app && nix develop', { sudo })
    for (const k of Object.values(SUDO_ENV)) expect(spec.env[k]).toBe(sudoLaunchEnv(sudo)[k])
    expect(POST_CONNECT_OPENS_WRAPPER).toContain(SUDO_STEP)
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 2 with PR 4): both lifts apply when a machine's login shell is outside the sh family AND the command opens a shell.
// The rewrite is sh text, so it is carried where an sh runs the command: any login shell that is not fish or csh runs it through the machine's own sh
// (PR 2's `other`), with the same wrapper; fish and the csh family read the command as their own text, have no wrapper that hands the CLI to a shell it
// opens, and refuse every command that opens a shell, the table's too (Opens a shell): a start is never made wrongly.
describe('the pair: a login shell outside the sh family and a command that opens a shell', () => {
  const on = (shell: string): RemoteMachineRecord => ({ ...MACHINE, shell, shellIsSh: false })
  const KINDS: Array<[string, RemoteMachineRecord]> = [['fish', on('/usr/bin/fish')], ['tcsh', on('/bin/tcsh')], ['csh', on('/bin/csh')], ['Debian\'s csh', on('/usr/bin/csh')]]
  const NU = on('/usr/bin/nu')
  const cli = { program: '/usr/bin/claude', args: ['--model', 'opus'], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }
  const launchOn = (m: RemoteMachineRecord, postCommand: string, tmux?: string) =>
    remoteLaunchSpec(m, cli, { COLORFGBG: '15;0' }, '~/work', 100, 30, undefined, { command: postCommand, name: 'Claude Code' }, undefined, tmux)

  it.each(KINDS)('%s: every command that opens a shell is refused at the launch, a shell of the table too', (_name, m) => {
    for (const command of ['nix develop', 'cd /srv && bash', 'poetry shell', 'zsh', 'scl enable rh-python38 bash', ...REFUSED]) {
      expect(() => launchOn(m, command), command).toThrow(/opens a shell/)
    }
  })

  it.each(KINDS)('%s: a command that opens no shell runs in its own wrapper (PR 2), never the opens wrapper', (name, m) => {
    const spec = launchOn(m, 'cd /srv && nix develop -c true')
    const fish = name === 'fish'
    expect(spec.argv).toEqual(fish ? [m.shell, '-il', '-c', FISH_POST_CONNECT] : [m.shell, '-ic', CSH_POST_CONNECT])
    expect(spec.argv.join(' ')).not.toContain(POST_CONNECT_OPENS_WRAPPER)
    expect(spec.env[POST_CONNECT_ENV]).toBe('cd /srv && nix develop -c true')
    expect(spec.env[POST_CONNECT_TAIL_ENV]).toBeDefined()
    expect(spec.env[POST_CONNECT_HAND_ENV]).toBeDefined()
  })

  it.each([
    ['nix develop', 'nix develop -c sh -c'],
    ['cd ~/proj && nix develop .#dev', 'cd ~/proj && nix develop .#dev -c sh -c'],
    ['nix-shell -p git', 'nix-shell -p git --run'],
    ['poetry shell', 'poetry run sh -c'],
    ['pipenv shell', 'pipenv run sh -c'],
    ['cd /srv && bash', 'cd /srv && bash -lc'],
    ['zsh', 'zsh -lc'],
  ])('a login shell outside the sh family that is not fish or csh (nu): %s is carried by the machine\'s own sh, with the same wrapper and start', (command, head) => {
    const spec = launchOn(NU, command)
    const sh = launchOn(MACHINE, command)
    // The start is the one the sh family gets (the folder, the CLI), made the opened shell's own command; only the program that runs the wrapper changes.
    expect(spec.env[POST_CONNECT_ENV]).toBe(sh.env[POST_CONNECT_ENV])
    expect(spec.env[POST_CONNECT_ENV].startsWith(`${head} `)).toBe(true)
    expect(spec.argv).toEqual(['/bin/sh', '-il', '-c', POST_CONNECT_OPENS_WRAPPER, '/usr/bin/nu'])
    expect(spec.cwd).toBe('/home/dev')
    // None of PR 2's fish and csh hand-over: the opens wrapper has no shell to start again after the command.
    expect(spec.env[POST_CONNECT_TAIL_ENV]).toBeUndefined()
    expect(spec.env[POST_CONNECT_HAND_ENV]).toBeUndefined()
    expect(checkLaunch(spec, 'unix')).toBeNull()
  })

  it('nu: a command the table does not take is refused; one that opens no shell keeps PR 2\'s wrapper through the machine\'s sh', () => {
    for (const command of REFUSED) expect(() => launchOn(NU, command), command).toThrow(/opens a shell/)
    const spec = launchOn(NU, 'cd /srv && export X=1')
    expect(spec.argv).toEqual(['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_CLI_WRAPPER, '/usr/bin/nu', '/home/dev/work', '', 'Claude Code', '/usr/bin/claude', '--model', 'opus'])
    expect(spec.env[POST_CONNECT_ENV]).toBe('cd /srv && export X=1')
  })

  it('a session left under tmux: the step first and no command read on any kind of login shell, so a shell of the table is no reason to refuse the attach', () => {
    for (const [name, m] of [...KINDS, ['nu', NU] as [string, RemoteMachineRecord]]) {
      for (const command of ['nix develop', 'su - app']) {
        const spec = launchOn(m, command, 'sess-1')
        expect(spec.argv.join('\n'), `${name}: ${command}`).toContain(TMUX_REATTACH_STEP)
        expect(spec.argv.join('\n')).toContain('sess-1')
        expect(spec.env[POST_CONNECT_ENV], `${name}: ${command}`).toBeUndefined()
      }
    }
  })
})

describe('the wrapper: the command from its variable, then the command\'s own status', () => {
  it('its text is fixed: the command taken from its variable and unset, the sudo answer, the stop guard that ends the tab with 130, the command, its status passed on', () => {
    const own = 'aicc_post_connect aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass'
    expect(POST_CONNECT_OPENS_WRAPPER).toBe([
      'aicc_post_connect=$AICC_POST_CONNECT',
      'unset AICC_POST_CONNECT',
      SUDO_STEP,
      // The guard's own functions on bash are never exported with an rc file's `set -a`: the CLI runs inside the command.
      'case $- in *a*) aicc_all=1; set +a ;; *) aicc_all= ;; esac',
      postConnectStopGuard(`[ -z "\${aicc_sudo-}" ] || unset -f sudo; unset ${own}; exit 130`),
      'case $aicc_all in 1) set -a ;; esac',
      'unset aicc_all',
      'eval "$aicc_post_connect"',
      'aicc_status=$?',
      'trap - INT EXIT HUP',
      '[ -z "${aicc_sudo-}" ] || unset -f sudo',
      `unset ${own}`,
      'exit $aicc_status',
    ].join('; '))
  })

  it('it starts no shell and no CLI after the command: the CLI ran inside it', () => {
    const after = POST_CONNECT_OPENS_WRAPPER.slice(POST_CONNECT_OPENS_WRAPPER.indexOf('eval "$aicc_post_connect"'))
    expect(after).not.toMatch(/exec /)
    expect(after.endsWith('exit $aicc_status')).toBe(true)
  })
})
