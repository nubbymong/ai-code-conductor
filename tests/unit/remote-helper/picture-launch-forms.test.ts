/**
 * Lane MACP41, stage 6 (issue 813, 2.1.3-beta.42): a Linux tab's launch no longer asks the app's own writer for a stand-in. The
 * provider says how its assistant reads a picture (`pictures`: `programs` for Claude Code, `clipboard` for Codex) and the holder makes
 * the scripts and the socket. What stays with the app is only the PATH step, in every launch form that works today, and now it asks
 * nothing of the system: the text names `<session folder>/bin` on every POSIX machine and uses it only where it is a folder and no link (`[ -d ] && [ ! -L ]`, the holder's own check of the folder: a link there is `not-private`, so the holder wrote nothing through it).
 * Where no shell text runs (another login shell, no command: the program starts itself) nothing can look, so the launch asks the
 * holder (`programs-path`) and the app changes no PATH.
 *
 * Each form of the design's table (section 6, "What must not change"), with the folder given, with none given, and with a name the
 * scripts cannot hold (a colon, a quote, a backslash): the session starts in every one, without the folder on PATH where it cannot go.
 * The real shells' runs of the same texts, with the folder there, missing and with a colon, are the CI-only files' (picture-bin-real-shell,
 * post-connect-login-shells-real, post-connect-opens-real-shell, clip-stand-in-sh).
 *
 * Red on the base (f5c4aba5c): `remoteLaunchSpec` takes `clipStandIn`, asks the machine's system, and puts the folder on PATH with no
 * look at it; `LaunchSpec` has no `pictures`.
 */
import { describe, it, expect } from 'vitest'
import {
  CLIP_STAND_IN_WRAPPER, LOGIN_CLI_TAIL, OTHER_POST_CONNECT_CLI_WRAPPER, PLAIN_WRAPPER, POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_HAND_ENV,
  POST_CONNECT_OPENS_WRAPPER, POST_CONNECT_TAIL_ENV, remoteLaunchSpec, shWords,
} from '../../../src/main/remote-helper/session'
import { TMUX_REATTACH_STEP } from '../../../src/main/remote-helper/tmux-reattach'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const FISH: RemoteMachineRecord = { ...LINUX, shell: '/usr/bin/fish', shellIsSh: false }
const TCSH: RemoteMachineRecord = { ...LINUX, shell: '/usr/bin/tcsh', shellIsSh: false }
const NU: RemoteMachineRecord = { ...LINUX, shell: '/usr/bin/nu', shellIsSh: false }
const MAC: RemoteMachineRecord = { ...LINUX, os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', claudePath: '/opt/homebrew/bin/claude', path: '/opt/homebrew/bin:/usr/bin:/bin' }
const folderOf = (home: string): string => `${home}/.aicc/${LINUX.did}/sessions/tab-1`
const FOLDER = folderOf('/home/dev')
const BIN = `${FOLDER}/bin`
const CLI = { program: '/home/dev/.local/bin/claude', args: ['--model', 'opus', "it's"], env: { ONE: '1' } }
const PROGRAMS = { ...CLI, pictures: 'programs' as const }
const TERMINAL = { COLORFGBG: '15;0' }
const COMMAND = { command: 'echo hi', name: 'Claude Code' }
const launch = (m: RemoteMachineRecord, cli: object, folder: string | undefined = FOLDER, pre?: { command: string; name: string }, tmux?: string) =>
  remoteLaunchSpec(m, cli as never, TERMINAL, '~/work', 100, 30, folder, pre, undefined, tmux)
const q = (s: string): string => `'${s.split("'").join("'\\''")}'`
const unq = (t: string): string => t.slice(1, -1).split("'\\''").join("'")

/** The one PATH step every text form shares: used only where the folder is there. */
const ONLY_THERE = 'if [ -d "$1" ] && [ ! -L "$1" ]; then PATH="$1${PATH:+:$PATH}"; export PATH; fi'
const AFTER_COMMAND = 'case $aicc_bin in \'\') ;; *) if [ -d "$aicc_bin" ] && [ ! -L "$aicc_bin" ]; then PATH="$aicc_bin${PATH:+:$PATH}"; export PATH; fi ;; esac'

describe('the text of the PATH step: the folder, only where it is there', () => {
  it('the login shell\'s -c text looks at the folder first; nothing of a host path is in it', () => {
    expect(CLIP_STAND_IN_WRAPPER).toBe(`${ONLY_THERE}; shift; exec "$0" "$@"`)
    expect(CLIP_STAND_IN_WRAPPER.endsWith(`; ${PLAIN_WRAPPER}`)).toBe(true)
    expect(CLIP_STAND_IN_WRAPPER).not.toContain('/')
  })

  it('the wrappers that run after a post-connect command, and the tail of fish and csh, look at it too', () => {
    for (const text of [POST_CONNECT_CLI_WRAPPER, OTHER_POST_CONNECT_CLI_WRAPPER, LOGIN_CLI_TAIL]) expect(text).toContain(AFTER_COMMAND)
    // No bare put-first-on-PATH step is left in any of them.
    for (const text of [POST_CONNECT_CLI_WRAPPER, OTHER_POST_CONNECT_CLI_WRAPPER, LOGIN_CLI_TAIL]) {
      expect(text.split(AFTER_COMMAND).join('')).not.toContain('PATH="$aicc_bin')
    }
  })
})

describe('every launch form: bin first on PATH after the login files, and the picture reader the launch names', () => {
  it('the login shell of the sh family: the text, the folder an argument, the session helper told `programs`', () => {
    const spec = launch(LINUX, PROGRAMS)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', CLIP_STAND_IN_WRAPPER, CLI.program, BIN, '--model', 'opus', "it's"])
    expect(spec.env.PATH).toBe(LINUX.path)
    expect((spec as { pictures?: string }).pictures).toBe('programs')
    expect(checkLaunch(spec, 'unix')).toBeNull()
  })

  it('the sh family after a post-connect command: the folder is the wrapper\'s third argument, used after the command', () => {
    const spec = launch(LINUX, PROGRAMS, FOLDER, COMMAND)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_CLI_WRAPPER, '/bin/bash', '/home/dev/work', BIN, 'Claude Code', CLI.program, '--model', 'opus', "it's"])
    expect(spec.env.PATH).toBe(LINUX.path)
    expect((spec as { pictures?: string }).pictures).toBe('programs')
  })

  it('another login shell after a post-connect command: the machine\'s sh runs the sh family\'s wrapper with the folder as its argument', () => {
    const spec = launch(NU, PROGRAMS, FOLDER, COMMAND)
    expect(spec.argv).toEqual(['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_CLI_WRAPPER, '/usr/bin/nu', '/home/dev/work', BIN, 'Claude Code', CLI.program, '--model', 'opus', "it's"])
    expect(spec.env.PATH).toBe(LINUX.path)
    expect((spec as { pictures?: string }).pictures).toBe('programs')
  })

  it.each([['fish', FISH], ['tcsh', TCSH]] as const)('%s by its own login text: the folder is a word of the hand-over, the tail looks at it, PATH is the account\'s', (_name, m) => {
    const spec = launch(m, PROGRAMS, FOLDER, COMMAND)
    expect(spec.env[POST_CONNECT_HAND_ENV]).toBe(shWords([m.shell, '/home/dev/work', BIN, 'Claude Code', CLI.program, '--model', 'opus', "it's"]))
    expect(spec.env[POST_CONNECT_TAIL_ENV]).toBe(LOGIN_CLI_TAIL)
    expect(spec.env.PATH).toBe(LINUX.path)
    expect((spec as { pictures?: string }).pictures).toBe('programs')
  })

  it('the shell the command opened: the start text looks at the folder before it puts it first on PATH', () => {
    const spec = launch(LINUX, PROGRAMS, FOLDER, { command: 'nix develop', name: 'Claude Code' })
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', POST_CONNECT_OPENS_WRAPPER, '/bin/bash'])
    const head = 'nix develop -c sh -c '
    expect(spec.env[POST_CONNECT_ENV].startsWith(head)).toBe(true)
    const start = unq(spec.env[POST_CONNECT_ENV].slice(head.length))
    expect(start).toContain(`; if [ -d ${q(BIN)} ] && [ ! -L ${q(BIN)} ]; then PATH=${q(BIN)}"\${PATH:+:$PATH}"; export PATH; fi; exec `)
    expect(spec.env.PATH).toBe(LINUX.path)
    expect((spec as { pictures?: string }).pictures).toBe('programs')
  })

  it.each([['fish', FISH], ['tcsh', TCSH], ['another login shell', NU]] as const)('%s, no command: the program starts itself, so the holder puts the folder first (`programs-path`) and the app leaves PATH as the account has it', (_name, m) => {
    const spec = launch(m, PROGRAMS)
    expect(spec.argv).toEqual([CLI.program, '--model', 'opus', "it's"])
    expect(spec.env.PATH).toBe(LINUX.path)
    expect((spec as { pictures?: string }).pictures).toBe('programs-path')
    expect(checkLaunch(spec, 'unix')).toBeNull()
  })
})

describe('the same forms under tmux: the step first, then the form\'s own text, the folder after the name', () => {
  it('the sh family', () => {
    const spec = launch(LINUX, PROGRAMS, FOLDER, undefined, 'tab-1')
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`, CLI.program, 'tab-1', BIN, '--model', 'opus', "it's"])
    expect((spec as { pictures?: string }).pictures).toBe('programs')
  })

  it('the sh family with a post-connect command (the command is not run under tmux; the wrapper is the sh family\'s)', () => {
    const spec = launch(LINUX, PROGRAMS, FOLDER, COMMAND, 'tab-1')
    expect(spec.argv.slice(0, 8)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${POST_CONNECT_CLI_WRAPPER}`, '/bin/bash', 'tab-1', '/home/dev/work', BIN])
    expect((spec as { pictures?: string }).pictures).toBe('programs')
  })

  it.each([['fish', FISH], ['another login shell', NU]] as const)('%s, no command: the machine\'s sh runs the step and the plain wrapper, and the holder puts the folder first', (_name, m) => {
    const spec = launch(m, PROGRAMS, FOLDER, undefined, 'tab-1')
    expect(spec.argv).toEqual(['/bin/sh', '-c', `${TMUX_REATTACH_STEP}; ${PLAIN_WRAPPER}`, CLI.program, 'tab-1', '--model', 'opus', "it's"])
    expect(spec.env.PATH).toBe(LINUX.path)
    expect((spec as { pictures?: string }).pictures).toBe('programs-path')
  })
})

describe('a folder the scripts cannot hold still starts the session, without the folder on PATH', () => {
  const HOMES = ['/home/a:b', "/home/o'brien", '/home/back\\slash']

  it.each(HOMES)('%s: the plain wrapper, no folder argument, the account\'s PATH, in every form; the holder is asked for none of its own PATH step', (home) => {
    const folder = folderOf(home)
    const m = { ...LINUX, home }
    expect(launch(m, PROGRAMS, folder).argv).toEqual(['/bin/bash', '-il', '-c', PLAIN_WRAPPER, CLI.program, '--model', 'opus', "it's"])
    expect(launch(m, PROGRAMS, folder, COMMAND).argv.slice(4, 8)).toEqual(['/bin/bash', `${home}/work`, '', 'Claude Code'])
    expect(launch({ ...NU, home }, PROGRAMS, folder, COMMAND).argv.slice(4, 8)).toEqual(['/usr/bin/nu', `${home}/work`, '', 'Claude Code'])
    expect(launch({ ...FISH, home }, PROGRAMS, folder, COMMAND).env[POST_CONNECT_HAND_ENV]).toBe(shWords(['/usr/bin/fish', `${home}/work`, '', 'Claude Code', CLI.program, '--model', 'opus', "it's"]))
    const nothing = launch({ ...FISH, home }, PROGRAMS, folder)
    expect(nothing.env.PATH).toBe(LINUX.path)
    expect(nothing.argv).toEqual([CLI.program, '--model', 'opus', "it's"])
    expect((nothing as { pictures?: string }).pictures).toBe('programs')
    expect(launch(m, PROGRAMS, folder, undefined, 'tab-1').argv.slice(3, 6)).toEqual([`${TMUX_REATTACH_STEP}; ${PLAIN_WRAPPER}`, CLI.program, 'tab-1'])
  })

  // Stage 6 fix (review NIT): a control character in the session's own folder (the account's home holds one) is held by BIN_UNSAFE_RE too. The
  // work folder is elsewhere here: a control character in the work folder is refused whole, before any picture word (launchFolderProblem), which
  // is why the cases above, whose work folder is under the home, name none.
  it.each([['a newline', '\n'], ['a tab', '\t'], ['a DEL', '\u007f'], ['an escape', '\u001b']])('a home with %s in it: the session starts, the plain wrapper, no folder on PATH, in the forms that carry one', (_name, c) => {
    const home = `/home/ctl${c}dev`
    const folder = folderOf(home)
    const at = (m: RemoteMachineRecord, command?: { command: string; name: string }, tmux?: string) =>
      remoteLaunchSpec({ ...m, home }, PROGRAMS as never, TERMINAL, '/srv/work', 100, 30, folder, command, undefined, tmux)
    expect(at(LINUX).argv).toEqual(['/bin/bash', '-il', '-c', PLAIN_WRAPPER, CLI.program, '--model', 'opus', "it's"])
    expect(at(LINUX, COMMAND).argv.slice(4, 8)).toEqual(['/bin/bash', '/srv/work', '', 'Claude Code'])
    expect(at(NU, COMMAND).argv.slice(4, 8)).toEqual(['/usr/bin/nu', '/srv/work', '', 'Claude Code'])
    expect(at(FISH, COMMAND).env[POST_CONNECT_HAND_ENV]).toBe(shWords(['/usr/bin/fish', '/srv/work', '', 'Claude Code', CLI.program, '--model', 'opus', "it's"]))
    expect(at(LINUX, undefined, 'tab-1').argv.slice(3, 6)).toEqual([`${TMUX_REATTACH_STEP}; ${PLAIN_WRAPPER}`, CLI.program, 'tab-1'])
    const nothing = at(FISH)
    expect(nothing.env.PATH).toBe(LINUX.path)
    expect(nothing.argv).toEqual([CLI.program, '--model', 'opus', "it's"])
    expect((nothing as { pictures?: string }).pictures).toBe('programs')
    // Nothing of the session's folder reached the launch's argv or its hand-over (the account's own HOME is the one place its home goes).
    for (const spec of [at(LINUX), at(LINUX, COMMAND), at(FISH, COMMAND), at(NU, COMMAND)]) expect(JSON.stringify([spec.argv, spec.env[POST_CONNECT_HAND_ENV] ?? ''])).not.toContain('sessions/tab-1')
  })

  it('no session folder named (a start with no folder of its own): the plain wrapper and no folder, as a launch that names none', () => {
    // (`launch` fills a missing folder with the usual one, so these call the function itself.)
    const none = (m: RemoteMachineRecord) => remoteLaunchSpec(m, PROGRAMS as never, TERMINAL, '~/work', 100, 30, undefined)
    expect(none(LINUX).argv.slice(3, 5)).toEqual([PLAIN_WRAPPER, CLI.program])
    expect(none(FISH).env.PATH).toBe(LINUX.path)
  })

  it('a plain space, an accent and a trailing slash are fine', () => {
    expect(launch({ ...LINUX, home: '/home/my name' }, PROGRAMS, `${folderOf('/home/my name')}/`).argv[5]).toBe(`${folderOf('/home/my name')}/bin`)
    expect(launch({ ...LINUX, home: '/home/j\u00e9' }, PROGRAMS, folderOf('/home/j\u00e9')).argv[5]).toBe(`${folderOf('/home/j\u00e9')}/bin`)
  })
})

describe('what the launch asks is the provider\'s, never the machine\'s system', () => {
  // Stage 6 fix (review NIT): the search of picture-reads-no-system.test.ts is lexical; this is the behaviour it cannot see. A Mac
  // record that differs from the Linux one in its system alone (os, arch) gets the same spec in every form: argv, folder, environment
  // (the account's LANG given, so it is not the Mac's default) and `pictures`.
  const MAC_ONLY_BY_SYSTEM: RemoteMachineRecord = { ...LINUX, lang: 'C.UTF-8', os: 'Darwin', arch: 'arm64' }
  const LINUX_LANG: RemoteMachineRecord = { ...LINUX, lang: 'C.UTF-8' }
  const READERS = [['Claude Code', PROGRAMS], ['Codex', { ...CLI, pictures: 'clipboard' }], ['no pictures', CLI]] as const
  const SHELLS = [['sh family', {}], ['fish', { shell: '/usr/bin/fish', shellIsSh: false }], ['another login shell', { shell: '/usr/bin/nu', shellIsSh: false }]] as const
  const FORMS = [
    ['no command', undefined, undefined],
    ['a post-connect command', COMMAND, undefined],
    ['the shell the command opens', { command: 'nix develop', name: 'Claude Code' }, undefined],
    ['no command, under tmux', undefined, 'tab-1'],
    ['a post-connect command, under tmux', COMMAND, 'tab-1'],
  ] as const

  it.each(READERS.flatMap(([reader, cli]) => SHELLS.flatMap(([shell, over]) => FORMS.map(([form, command, tmux]) => [reader, shell, form, cli, over, command, tmux] as const))))(
    'the same launch on a Linux and a Mac record is the same: %s, %s, %s',
    (_reader, _shell, _form, cli, over, command, tmux) => {
      // A form the launch refuses (fish or csh with a command that opens a shell) is refused for both, in the same words.
      const made = (m: RemoteMachineRecord): unknown => { try { return launch(m, cli, FOLDER, command, tmux) } catch (e) { return { refused: (e as Error).message } } }
      const linux = made({ ...LINUX_LANG, ...over })
      const mac = made({ ...MAC_ONLY_BY_SYSTEM, ...over })
      expect(mac).toEqual(linux)
      expect((mac as { pictures?: string }).pictures).toBe((linux as { pictures?: string }).pictures)
    },
  )

  it('a Mac is given the same text: there the folder is not there, and the look says so', () => {
    expect(launch(MAC, PROGRAMS).argv).toEqual(['/bin/zsh', '-il', '-c', CLIP_STAND_IN_WRAPPER, CLI.program, BIN, '--model', 'opus', "it's"])
    expect((launch(MAC, PROGRAMS) as { pictures?: string }).pictures).toBe('programs')
  })

  it('a launch that reads the clipboard itself (Codex) has no PATH step and says `clipboard`; the app names no variable of a socket', () => {
    const spec = launch(LINUX, { ...CLI, pictures: 'clipboard' })
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', PLAIN_WRAPPER, CLI.program, '--model', 'opus', "it's"])
    expect((spec as { pictures?: string }).pictures).toBe('clipboard')
    expect(Object.keys(spec.env).filter((k) => /^(WAYLAND_DISPLAY|DBUS_SESSION_BUS_ADDRESS)$/i.test(k))).toEqual([])
    const fish = launch(FISH, { ...CLI, pictures: 'clipboard' })
    expect((fish as { pictures?: string }).pictures).toBe('clipboard')
    expect(fish.env.PATH).toBe(LINUX.path)
  })

  it('a launch that asks for no pictures says none: the plain wrapper, no `pictures` in the spec', () => {
    const spec = launch(LINUX, CLI)
    expect(spec.argv[3]).toBe(PLAIN_WRAPPER)
    expect(spec).not.toHaveProperty('pictures')
    expect(launch(FISH, CLI)).not.toHaveProperty('pictures')
  })

  it('the old fields are gone: a launch that still names `clipStandIn` gets no stand-in from the app', () => {
    const spec = launch(LINUX, { ...CLI, clipStandIn: true })
    expect(spec.argv[3]).toBe(PLAIN_WRAPPER)
    expect(spec.env.PATH).toBe(LINUX.path)
  })
})
