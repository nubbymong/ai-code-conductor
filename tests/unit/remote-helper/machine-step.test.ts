/**
 * 2.1.3-beta.39 (lane CPC39): a container config's own post-connect command runs on its MACHINE first, as a one-shot step of
 * its own through the session helper (session.ts machineStepLaunchSpec). This file is the sh family's form (a login shell of
 * the sh family, Linux or Mac): `<shell> -il -c MACHINE_STEP_WRAPPER <shell>` in the machine's home folder, the command in
 * AICC_POST_CONNECT and never in an argument, no sudo answer of any kind, and the step ends with the command's own exit status
 * (130 for Ctrl-C). The Windows forms are windows-post-connect.test.ts's; the real shells' own runs are
 * machine-step-real-shell.test.ts's.
 *
 * PURE: launch specs, no machine.
 */
import { describe, it, expect } from 'vitest'
import { MACHINE_STEP_WRAPPER, POST_CONNECT_ENV, SUDO_ENV, SUDO_STEP, machineStepLaunchSpec, postConnectStopGuard } from '../../../src/main/remote-helper/session'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const MAC: RemoteMachineRecord = { ...LINUX, os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', path: '/opt/homebrew/bin:/usr/bin:/bin' }
const TERMINAL = { COLORFGBG: '15;0' }
/** A command with the characters a launch table could trip on, and one that calls sudo. */
const COMMANDS = ['cd /srv/app && docker compose up -d', 'echo "a b" \'c\' $HOME; true', 'sudo -v && cd /srv', 'x=1\nexport x\nfalse']

describe('CPC39: machineStepLaunchSpec on a machine whose login shell is of the sh family', () => {
  it('<shell> -il -c MACHINE_STEP_WRAPPER <shell>, in the home folder, the command only in AICC_POST_CONNECT', () => {
    for (const command of COMMANDS) {
      const { spec, files } = machineStepLaunchSpec(LINUX, command, 'sh', TERMINAL, 100, 30)
      expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', MACHINE_STEP_WRAPPER, '/bin/bash'])
      expect(spec.cwd).toBe('/home/dev')
      expect(spec.env[POST_CONNECT_ENV]).toBe(command)
      expect(spec.env.COLORFGBG).toBe('15;0')
      expect(spec.env.TERM).toBe('xterm-256color')
      expect(spec.line).toBeUndefined()
      expect(files).toEqual([])
      expect([spec.cols, spec.rows]).toEqual([100, 30])
      // Never an argument.
      expect(JSON.stringify(spec.argv)).not.toContain(command.split('\n')[0])
      expect(checkLaunch(spec, 'unix')).toBeNull()
    }
  })

  it('a Mac\'s zsh and a ksh, a zsh or a dash on Linux: the same text with that shell as $0 (the only difference between machines is the shell)', () => {
    for (const [m, shell] of [[MAC, '/bin/zsh'], [{ ...LINUX, shell: '/usr/bin/zsh' }, '/usr/bin/zsh'], [{ ...LINUX, shell: '/usr/bin/ksh' }, '/usr/bin/ksh'], [{ ...LINUX, shell: '/bin/dash' }, '/bin/dash']] as const) {
      const { spec } = machineStepLaunchSpec(m, 'cd /srv', 'sh', TERMINAL, 80, 24)
      expect(spec.argv, shell).toEqual([shell, '-il', '-c', MACHINE_STEP_WRAPPER, shell])
      expect(spec.cwd).toBe(m.home)
    }
  })

  it('no sudo answer of any kind: no AICC_SUDO variable and no token anywhere, whatever the command calls', () => {
    for (const command of COMMANDS) {
      const { spec, files } = machineStepLaunchSpec(LINUX, command, 'sh', TERMINAL, 100, 30)
      expect(Object.keys(spec.env).filter((k) => k.startsWith('AICC_SUDO_') || k === 'SUDO_ASKPASS')).toEqual([])
      expect(JSON.stringify({ argv: spec.argv, cwd: spec.cwd, env: { ...spec.env, [POST_CONNECT_ENV]: '' }, files })).not.toMatch(/AICC_SUDO|SUDO_ASKPASS/)
    }
    // The wrapper defines no sudo function and reads none of the variables (the plain tab's SUDO_STEP does).
    for (const name of Object.values(SUDO_ENV)) expect(MACHINE_STEP_WRAPPER).not.toContain(name)
    expect(MACHINE_STEP_WRAPPER).not.toContain(SUDO_STEP)
    expect(MACHINE_STEP_WRAPPER).not.toMatch(/sudo/i)
    // The signature has no sudo parameter: the machine, the command, the shell, the terminal's variables, the size, and the step's folder (Windows files).
    expect(machineStepLaunchSpec.length).toBeLessThanOrEqual(7)
  })

  it('the wrapper: takes the command from its variable and unsets it, runs it with eval, ends with its status; Ctrl-C ends it with 130', () => {
    expect(MACHINE_STEP_WRAPPER).toBe([
      'aicc_post_connect=$AICC_POST_CONNECT',
      'unset AICC_POST_CONNECT',
      postConnectStopGuard('exit 130'),
      'eval "$aicc_post_connect"',
      'aicc_status=$?',
      'trap - INT EXIT HUP',
      'exit $aicc_status',
    ].join('; '))
    // The same stop guard as the plain tab's wrapper (a trap on INT, or on EXIT for bash outside POSIX mode), with an `exit 130` as its action.
    expect(MACHINE_STEP_WRAPPER).toContain(postConnectStopGuard('exit 130'))
    // No exec of a shell afterwards: the step ends, and the tab goes on to the container.
    expect(MACHINE_STEP_WRAPPER).not.toMatch(/\bexec\b/)
    // One line, as a -c text of a launch is.
    expect(MACHINE_STEP_WRAPPER).not.toMatch(/[\r\n]/)
  })

  it('a login shell outside the sh family has the form of its own kind (post-connect-login-shells.test.ts), never the sh family\'s: the kind asked for is the machine\'s, and a Windows kind has none here', () => {
    expect(() => machineStepLaunchSpec({ ...LINUX, shell: '/usr/bin/fish', shellIsSh: false }, 'cd /srv', 'sh', TERMINAL, 100, 30)).toThrow(/runs a post-connect command in fish, which is not sh/)
    expect(() => machineStepLaunchSpec({ ...LINUX, shell: '/bin/tcsh', shellIsSh: false }, 'cd /srv', 'sh', TERMINAL, 100, 30)).toThrow(/runs a post-connect command in csh, which is not sh/)
    expect(() => machineStepLaunchSpec(LINUX, 'cd /srv', 'cmd', TERMINAL, 100, 30)).toThrow()
  })
})
