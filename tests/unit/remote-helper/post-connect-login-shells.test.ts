/**
 * 2.1.3-beta.39 (lane LEG39, PR 2): the launch forms of a post-connect command on a login shell outside the sh family
 * (session.ts). Three kinds, by the machine's login shell (route.ts postConnectShell):
 *
 * - fish: `<shell> -il -c FISH_POST_CONNECT`; the csh family (csh, tcsh): `<shell> -ic CSH_POST_CONNECT`. Each runs the command in
 *   the login shell itself (`eval`, the command taken from AICC_POST_CONNECT and the variable erased first), then hands its exit
 *   status to the machine's sh (`exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh $status`). The tail is a fixed text in the launch's
 *   environment (a login shell of either kind would need its own quoting for it); it takes what the launch hands over
 *   (AICC_POST_CONNECT_HAND: the shell, the session's folder, the stand-in's folder, the CLI's name, the program and its
 *   arguments, each single-quoted by shWords) and then does what the sh family's wrapper does after its command: a CLI tab's
 *   (LOGIN_CLI_TAIL) goes to the session's folder with the stand-in on PATH and starts the CLI in place, or says why it did not and
 *   starts the login shell; a Terminal only tab's (LOGIN_PLAIN_TAIL) starts the login shell again.
 * - any other login shell: the machine's own sh runs the sh family's wrappers, which start the login shell again with `-l`, the flag
 *   a plain tab starts it with (OTHER_POST_CONNECT_WRAPPER, OTHER_POST_CONNECT_CLI_WRAPPER).
 * - the container step (CPC39): FISH_STEP and CSH_STEP end with the command's status; the other kind runs MACHINE_STEP_WRAPPER in sh.
 *
 * No sudo answer for fish or csh (SUDO_STEP is sh text): a sudo in the command asks in the terminal, a known issue of its own.
 * The real shells run every text here in post-connect-login-shells-real.test.ts (CI).
 *
 * PURE: launch specs and fixed texts, no machine.
 *
 * MUTANTS (each turns a row named here red): the command put in an argument; the tail left out of the environment; the hand-over's
 * quoting dropped (the awkward-arguments row); a sudo variable given to a fish tab; the tmux step left out of a fish tab's launch;
 * `-i` where the other kind's login shell is started again with `-l`; the step's shell kind swapped.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import {
  CSH_POST_CONNECT, CSH_STEP, FISH_POST_CONNECT, FISH_STEP, LOGIN_CLI_TAIL, LOGIN_PLAIN_TAIL, MACHINE_STEP_WRAPPER, OTHER_POST_CONNECT_CLI_WRAPPER,
  OTHER_POST_CONNECT_WRAPPER, PLAIN_WRAPPER, POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_HAND_ENV, POST_CONNECT_TAIL_ENV, POST_CONNECT_WRAPPER,
  SUDO_ENV, machineStepLaunchSpec, remoteLaunchSpec, remotePlainLaunchSpec, shWords,
} from '../../../src/main/remote-helper/session'
import { TMUX_REATTACH_STEP } from '../../../src/main/remote-helper/tmux-reattach'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const SHA = 'a'.repeat(64)
const BASE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/usr/bin/fish', shellIsSh: false, claudePath: '/usr/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8', helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const FISH = BASE
const TCSH: RemoteMachineRecord = { ...BASE, shell: '/bin/tcsh' }
const CSH: RemoteMachineRecord = { ...BASE, shell: '/bin/csh' }
const NU: RemoteMachineRecord = { ...BASE, shell: '/usr/bin/nu' }
const COMMAND = 'cd /srv/app\nset -gx AICC_E2E_MARK "from command"'
const AWKWARD = ['--resume', 'a b', 'it\'s', '', 'say "hi"', '$HOME *', 'back\\slash', 'new\nline', '\'', 'trail\'']
const cli = { program: '/usr/bin/claude', args: ['--model', 'opus', ...AWKWARD], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }
const env = { COLORFGBG: '0;15' }
const preLaunch = { command: COMMAND, name: 'Claude Code' }
const SUDO = { token: 'e'.repeat(64), helperPath: '/h/aicc-helper', store: '/h/store', sid: 'f'.repeat(32) }

describe('LEG39 PR 2: shWords single-quotes each word, so an sh reads each back whole', () => {
  it('the table: plain, empty, a quote at either end and alone, a newline, a backslash, a dollar, a double quote', () => {
    expect(shWords([])).toBe('')
    expect(shWords(['a'])).toBe('\'a\'')
    expect(shWords(['a b', '', 'it\'s'])).toBe('\'a b\' \'\' \'it\'\\\'\'s\'')
    expect(shWords(['\''])).toBe('\'\'\\\'\'\'')
    expect(shWords(['trail\''])).toBe('\'trail\'\\\'\'\'')
    expect(shWords(['\'lead'])).toBe('\'\'\\\'\'lead\'')
    expect(shWords(['new\nline', 'back\\slash', '$HOME *', 'say "hi"'])).toBe('\'new\nline\' \'back\\slash\' \'$HOME *\' \'say "hi"\'')
  })
})

describe('LEG39 PR 2: the fixed texts', () => {
  it('fish and csh take the command from its variable, erase it before it runs, run it in the login shell, and hand its status to the machine\'s sh', () => {
    // fish ends its whole -c text on a Ctrl-C (status 130, the tab ends with no line and no shell: measured on a pseudo-terminal in CI, run
    // 49935139599), so a function on the signal hands the tail status 130 first, as the sh wrappers' stop guard does.
    expect(FISH_POST_CONNECT).toBe('function aicc_stop --on-signal INT; exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh 130; end; eval "set -e AICC_POST_CONNECT; $AICC_POST_CONNECT"; exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh $status')
    // csh refuses a newline from a variable inside double quotes (Unmatched '"'), so its command is taken by :q (one word, newlines kept).
    expect(CSH_POST_CONNECT).toBe('set aicc_command = $AICC_POST_CONNECT:q; unsetenv AICC_POST_CONNECT; eval $aicc_command:q; exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh $status')
    for (const text of [FISH_POST_CONNECT, CSH_POST_CONNECT]) {
      // One line, and nothing of the command or the CLI in it: both are in the environment.
      expect(text).not.toMatch(/[\r\n]/)
      expect(text).not.toContain('\'')
      expect(text).not.toContain('!')
    }
  })

  it('the container step ends with the command\'s status, with no sh after it', () => {
    expect(FISH_STEP).toBe('eval "set -e AICC_POST_CONNECT; $AICC_POST_CONNECT"; exit $status')
    expect(CSH_STEP).toBe('set aicc_command = $AICC_POST_CONNECT:q; unsetenv AICC_POST_CONNECT; eval $aicc_command:q; exit $status')
  })

  it('the Terminal only tail takes the hand-over, drops its variables, and starts the login shell again', () => {
    expect(LOGIN_PLAIN_TAIL).toBe([
      'aicc_hand=$AICC_POST_CONNECT_HAND',
      'unset AICC_POST_CONNECT_TAIL AICC_POST_CONNECT_HAND',
      'eval "set -- $aicc_hand"',
      'unset aicc_hand',
      'exec "$1" -i',
    ].join('; '))
  })

  it('the CLI tail takes the status and the hand-over, keeps the CLI\'s arguments whole, and then ends as the sh family\'s wrapper ends after its command', () => {
    const head = LOGIN_CLI_TAIL.slice(0, LOGIN_CLI_TAIL.indexOf('; aicc_exec=;'))
    expect(head).toBe([
      'aicc_status=$1',
      'aicc_hand=$AICC_POST_CONNECT_HAND',
      'unset AICC_POST_CONNECT_TAIL AICC_POST_CONNECT_HAND',
      'eval "set -- $aicc_hand"',
      'unset aicc_hand',
      'aicc_sh=$1',
      'aicc_dir=$2',
      'aicc_bin=$3',
      'aicc_cli=$4',
      'shift 4',
    ].join('; '))
    // From the arguments' keeping to the CLI in place it is the CLI wrapper's own text (the aicc_plain function, the status, the folder, the stand-in on PATH, the arguments back, exec).
    const from = (t: string): string => t.slice(t.indexOf('aicc_exec=;'))
    const tail = from(LOGIN_CLI_TAIL)
    const wrapper = from(POST_CONNECT_CLI_WRAPPER)
    const keep = wrapper.slice(0, wrapper.indexOf('; set --; ') + '; set --; '.length)
    expect(tail.startsWith(keep)).toBe(true)
    expect(tail).toContain('aicc_plain() {')
    expect(tail).toContain('case $aicc_status in 0) ;; 130) aicc_plain "The post-connect command was stopped" ;; *) aicc_plain "The post-connect command failed (exit status $aicc_status)"')
    expect(tail.endsWith(wrapper.slice(wrapper.indexOf('; case $aicc_status in') + 2))).toBe(true)
    // No command runs in it, so no stop guard and no sudo step.
    expect(LOGIN_CLI_TAIL).not.toContain('eval "$aicc_post_connect"')
    expect(LOGIN_CLI_TAIL).not.toContain('trap ')
    expect(LOGIN_CLI_TAIL).not.toContain('aicc_sudo=')
    expect(LOGIN_CLI_TAIL).not.toMatch(/[\r\n]/)
  })

  it('the other kind\'s wrappers are the sh family\'s with the login shell started again by `-l`, as a plain tab starts it, and nothing else changed', () => {
    expect(OTHER_POST_CONNECT_WRAPPER).toBe(POST_CONNECT_WRAPPER.split('exec "$0" -i').join('exec "$0" -l'))
    expect(OTHER_POST_CONNECT_CLI_WRAPPER).toBe(POST_CONNECT_CLI_WRAPPER.split('exec "$1" -i').join('exec "$1" -l'))
    expect(OTHER_POST_CONNECT_WRAPPER).not.toBe(POST_CONNECT_WRAPPER)
    expect(OTHER_POST_CONNECT_CLI_WRAPPER).not.toBe(POST_CONNECT_CLI_WRAPPER)
    expect(OTHER_POST_CONNECT_WRAPPER).not.toContain(' -i')
    expect(OTHER_POST_CONNECT_CLI_WRAPPER).not.toContain('exec "$1" -i')
  })

  it('the protocol document carries each new text as the app sends it (docs/remote/helper-protocol.md, section 15)', () => {
    const doc = fs.readFileSync(path.resolve(__dirname, '../../../docs/remote/helper-protocol.md'), 'utf8').replace(/\r\n/g, '\n')
    for (const text of [FISH_POST_CONNECT, CSH_POST_CONNECT, FISH_STEP, CSH_STEP, LOGIN_PLAIN_TAIL, LOGIN_CLI_TAIL]) expect(doc).toContain('```\n' + text + '\n```')
  })
})

describe('LEG39 PR 2: a CLI tab with a command (remoteLaunchSpec)', () => {
  const handOf = (m: RemoteMachineRecord, bin = ''): string => shWords([m.shell, '/home/dev/work', bin, 'Claude Code', cli.program, ...cli.args])

  for (const [m, flag, text] of [[FISH, '-il', FISH_POST_CONNECT], [TCSH, '-ic', CSH_POST_CONNECT], [CSH, '-ic', CSH_POST_CONNECT]] as const) {
    it(`${m.shell}: the login shell with its own text, in the home folder; the command, the tail and the hand-over in the environment only`, () => {
      const spec = remoteLaunchSpec(m, cli, env, '~/work', 100, 30, undefined, preLaunch)
      expect(spec.argv).toEqual(flag === '-il' ? [m.shell, '-il', '-c', text] : [m.shell, '-ic', text])
      expect(spec.cwd).toBe('/home/dev')
      expect(spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
      expect(spec.env[POST_CONNECT_TAIL_ENV]).toBe(LOGIN_CLI_TAIL)
      expect(spec.env[POST_CONNECT_HAND_ENV]).toBe(handOf(m))
      expect(spec.env.COLORFGBG).toBe('0;15')
      expect(spec.env.CLAUDE_CODE_DISABLE_MOUSE).toBe('1')
      // Never an argument: not the command, not the CLI, not one of its arguments.
      const joined = spec.argv.join('\n')
      for (const needle of ['AICC_E2E_MARK', '/srv/app', '/usr/bin/claude', '--model', 'opus']) expect(joined, needle).not.toContain(needle)
      expect(checkLaunch(spec, 'unix')).toBeNull()
    })
  }

  it('the CLI\'s arguments reach the hand-over whole, whatever they hold (quotes, an empty one, a newline, a dollar, a backslash)', () => {
    const spec = remoteLaunchSpec(FISH, cli, env, '~/work', 100, 30, undefined, preLaunch)
    const hand = spec.env[POST_CONNECT_HAND_ENV]
    expect(hand).toBe(handOf(FISH))
    // Each word starts and ends in a quote; between words there is one space.
    expect(hand.startsWith('\'')).toBe(true)
    expect(hand.endsWith('\'')).toBe(true)
  })

  it('with the clipboard stand-in: its folder is a word of the hand-over (the tail puts it on PATH after the command), and PATH is not given it first', () => {
    const spec = remoteLaunchSpec(FISH, { ...cli, pictures: 'programs' as const }, env, '/srv/app', 100, 30, '/home/dev/.aicc/s/abc', preLaunch)
    expect(spec.env[POST_CONNECT_HAND_ENV]).toBe(shWords([FISH.shell, '/srv/app', '/home/dev/.aicc/s/abc/bin', 'Claude Code', cli.program, ...cli.args]))
    expect(spec.env.PATH).toBe(FISH.path)
  })

  it('a login shell of the other kind: the machine\'s sh runs the sh family\'s CLI wrapper, with the login shell as its $0, the arguments as the sh family has them', () => {
    const spec = remoteLaunchSpec(NU, cli, env, '~/work', 100, 30, undefined, preLaunch)
    expect(spec.argv).toEqual(['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_CLI_WRAPPER, '/usr/bin/nu', '/home/dev/work', '', 'Claude Code', '/usr/bin/claude', '--model', 'opus', ...AWKWARD])
    expect(spec.cwd).toBe('/home/dev')
    expect(spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
    expect(spec.env).not.toHaveProperty(POST_CONNECT_TAIL_ENV)
    expect(spec.env).not.toHaveProperty(POST_CONNECT_HAND_ENV)
    expect(checkLaunch(spec, 'unix')).toBeNull()
  })

  it('a provider launch that names the tail\'s or the hand-over\'s variable is refused, as it is for the command\'s', () => {
    for (const name of [POST_CONNECT_ENV, POST_CONNECT_TAIL_ENV, POST_CONNECT_HAND_ENV]) {
      expect(() => remoteLaunchSpec(FISH, { ...cli, env: { [name]: 'x' } }, env, '~', 100, 30, undefined, preLaunch), name).toThrow(new RegExp(`sets ${name}`))
    }
    // With no command none of them is the helper's, so a provider's own is no clash (as the command's variable was before).
    expect(() => remoteLaunchSpec(FISH, { ...cli, env: { [POST_CONNECT_TAIL_ENV]: 'x' } }, env, '~', 100, 30)).not.toThrow()
  })

  it('a sudo answer is given to the other kind (its wrapper is sh text) and to no fish or csh tab (their sudo asks in the terminal)', () => {
    const sudoNames = Object.values(SUDO_ENV)
    const other = remoteLaunchSpec(NU, cli, env, '~/work', 100, 30, undefined, preLaunch, SUDO)
    for (const n of sudoNames) expect(other.env, n).toHaveProperty(n)
    for (const m of [FISH, TCSH]) {
      const spec = remoteLaunchSpec(m, cli, env, '~/work', 100, 30, undefined, preLaunch, SUDO)
      for (const n of sudoNames) expect(spec.env, `${m.shell} ${n}`).not.toHaveProperty(n)
      expect(JSON.stringify(spec)).not.toContain(SUDO.token)
    }
  })

  it('a command of spaces only, or none, is the launch without one (the program starts itself, as for a login shell outside the sh family before)', () => {
    for (const m of [FISH, TCSH, NU]) {
      const without = remoteLaunchSpec(m, cli, env, '~/work', 100, 30)
      expect(without.argv).toEqual(['/usr/bin/claude', '--model', 'opus', ...AWKWARD])
      expect(remoteLaunchSpec(m, cli, env, '~/work', 100, 30, undefined, { command: '  \t', name: 'Claude Code' })).toEqual(without)
    }
  })

  it('a session under tmux: the re-attach step runs in the machine\'s sh and ends the launch, so the command is never run and neither it nor the tail is carried (the sh family\'s wrapper keeps its own)', () => {
    for (const m of [FISH, TCSH, NU]) {
      const spec = remoteLaunchSpec(m, cli, env, '~/work', 100, 30, undefined, preLaunch, undefined, 'tab_1')
      expect(spec.argv, m.shell).toEqual(['/bin/sh', '-c', `${TMUX_REATTACH_STEP}; ${PLAIN_WRAPPER}`, '/usr/bin/claude', 'tab_1', '--model', 'opus', ...AWKWARD])
      expect(spec.env, m.shell).not.toHaveProperty(POST_CONNECT_ENV)
      expect(spec.env, m.shell).not.toHaveProperty(POST_CONNECT_TAIL_ENV)
      expect(spec.env, m.shell).not.toHaveProperty(POST_CONNECT_HAND_ENV)
    }
    const bash: RemoteMachineRecord = { ...BASE, shell: '/bin/bash', shellIsSh: true }
    expect(remoteLaunchSpec(bash, cli, env, '~/work', 100, 30, undefined, preLaunch, undefined, 'tab_1').env, 'the sh family').toHaveProperty(POST_CONNECT_ENV, COMMAND)
  })

  it('the sh family\'s launch is as it was (its argv names no new variable)', () => {
    const bash: RemoteMachineRecord = { ...BASE, shell: '/bin/bash', shellIsSh: true }
    const spec = remoteLaunchSpec(bash, cli, env, '~/work', 100, 30, undefined, preLaunch)
    expect(spec.argv.slice(0, 5)).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_CLI_WRAPPER, '/bin/bash'])
    expect(spec.env).not.toHaveProperty(POST_CONNECT_TAIL_ENV)
    expect(spec.env).not.toHaveProperty(POST_CONNECT_HAND_ENV)
  })
})

describe('LEG39 PR 2: a Terminal only tab with a command (remotePlainLaunchSpec)', () => {
  for (const [m, text] of [[FISH, FISH_POST_CONNECT], [TCSH, CSH_POST_CONNECT]] as const) {
    it(`${m.shell}: its own text in the session's folder, the tail that starts the login shell again, the shell alone as the hand-over`, () => {
      const spec = remotePlainLaunchSpec(m, { partner: false, postCommand: COMMAND }, env, '~/work', 100, 30)
      expect(spec.argv).toEqual(m === FISH ? [m.shell, '-il', '-c', text] : [m.shell, '-ic', text])
      expect(spec.cwd).toBe('/home/dev/work')
      expect(spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
      expect(spec.env[POST_CONNECT_TAIL_ENV]).toBe(LOGIN_PLAIN_TAIL)
      expect(spec.env[POST_CONNECT_HAND_ENV]).toBe(shWords([m.shell]))
      expect(spec.argv.join('\n')).not.toContain('/srv/app')
      expect(checkLaunch(spec, 'unix')).toBeNull()
    })
  }

  it('the other kind: the machine\'s sh runs the sh family\'s plain wrapper, which starts the login shell again with -l', () => {
    const spec = remotePlainLaunchSpec(NU, { partner: false, postCommand: COMMAND }, env, '~/work', 100, 30)
    expect(spec.argv).toEqual(['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_WRAPPER, '/usr/bin/nu'])
    expect(spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
    expect(spec.cwd).toBe('/home/dev/work')
  })

  it('no command: the login shell itself, as before (`-l` for a shell outside the sh family)', () => {
    for (const m of [FISH, TCSH, NU]) {
      const spec = remotePlainLaunchSpec(m, { partner: false }, env, '~/work', 100, 30)
      expect(spec.argv).toEqual([m.shell, '-l'])
      expect(spec.env).not.toHaveProperty(POST_CONNECT_TAIL_ENV)
    }
  })

  it('a sudo answer: the other kind has it, fish and csh have none', () => {
    const other = remotePlainLaunchSpec(NU, { partner: false, postCommand: 'sudo -v' }, env, '~/work', 100, 30, SUDO)
    for (const n of Object.values(SUDO_ENV)) expect(other.env, n).toHaveProperty(n)
    for (const m of [FISH, TCSH]) {
      const spec = remotePlainLaunchSpec(m, { partner: false, postCommand: 'sudo -v' }, env, '~/work', 100, 30, SUDO)
      for (const n of Object.values(SUDO_ENV)) expect(spec.env, `${m.shell} ${n}`).not.toHaveProperty(n)
    }
  })
})

describe('LEG39 PR 2: a container config\'s command, the step on the machine (machineStepLaunchSpec)', () => {
  it('fish and csh: the login shell with the step\'s own text, in the home folder, the command only in its variable', () => {
    for (const [m, kind, argv] of [
      [FISH, 'fish', [FISH.shell, '-il', '-c', FISH_STEP]], [TCSH, 'csh', [TCSH.shell, '-ic', CSH_STEP]], [CSH, 'csh', [CSH.shell, '-ic', CSH_STEP]],
    ] as const) {
      const { spec, files } = machineStepLaunchSpec(m, COMMAND, kind, env, 100, 30)
      expect(spec.argv, m.shell).toEqual(argv)
      expect(spec.cwd).toBe('/home/dev')
      expect(spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
      expect(spec.env).not.toHaveProperty(POST_CONNECT_TAIL_ENV)
      expect(spec.env).not.toHaveProperty(POST_CONNECT_HAND_ENV)
      expect(Object.keys(spec.env).filter((k) => k.startsWith('AICC_SUDO_'))).toEqual([])
      expect(files).toEqual([])
      expect(spec.argv.join('\n')).not.toContain('/srv/app')
      expect(checkLaunch(spec, 'unix')).toBeNull()
    }
  })

  it('the other kind: the machine\'s sh runs MACHINE_STEP_WRAPPER, the login shell its $0', () => {
    const { spec } = machineStepLaunchSpec(NU, COMMAND, 'other', env, 100, 30)
    expect(spec.argv).toEqual(['/bin/sh', '-il', '-c', MACHINE_STEP_WRAPPER, '/usr/bin/nu'])
    expect(spec.env[POST_CONNECT_ENV]).toBe(COMMAND)
  })

  it('the shell asked for must be the machine\'s own kind', () => {
    expect(() => machineStepLaunchSpec(FISH, COMMAND, 'csh', env, 100, 30)).toThrow(/runs a post-connect command in fish, which is not csh/)
    expect(() => machineStepLaunchSpec(TCSH, COMMAND, 'fish', env, 100, 30)).toThrow(/runs a post-connect command in csh, which is not fish/)
    expect(() => machineStepLaunchSpec(NU, COMMAND, 'sh', env, 100, 30)).toThrow(/runs a post-connect command in other, which is not sh/)
    expect(() => machineStepLaunchSpec(FISH, COMMAND, 'cmd', env, 100, 30)).toThrow()
  })
})
