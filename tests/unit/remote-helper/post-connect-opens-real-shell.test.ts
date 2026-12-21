// HOST QUARANTINE: starts real processes (/bin/sh, bash, dash, ksh and zsh where present, as the login shell, and bash, zsh and sh as the shell a post-connect command opens; small stand-in nix, nix-shell, poetry, pipenv, scl and CLI scripts written to a temporary folder) and sends SIGINT to a process group. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.39 (lane LEG39, PR 4): a CLI tab whose post-connect command opens a shell of the closed table (nix develop,
 * nix-shell, poetry shell, pipenv shell, scl enable, a plain bash, zsh or sh) has the CLI made that shell's own command
 * (session.ts remoteLaunchSpec, POST_CONNECT_OPENS_WRAPPER). This file runs the launch as the helper's holder starts it
 * (the login shell, interactive, `-c`, the wrapper as its text, the rewritten command in AICC_POST_CONNECT only) on the REAL
 * shells of the CI runners, in a temporary home with empty start-up files. The programs the command names are stand-ins that
 * do what the real ones do with their command (run it, from the folder the command started in; nix-shell --pure clears the environment
 * but for HOME, TERM and PATH, and nix develop -i but for HOME and PATH: it drops TERM too, as the real ones do, and runs its command with
 * the `sh` of a nix shell, which is bash, where bash is present on the runner: bash gives itself TERM=dumb where its environment has none;
 * scl hands a lone word on as the command text and
 * joins several after a `--` as its own three joins do: the 1.x line with bare spaces, 2.0.x with the first bare and each later
 * word in double quotes, and 20130529 to 20140815 (RHEL 7's package) with EVERY word in double quotes, the first too); the CLI is a stand-in
 * that prints what it was started with. For each login shell present (sh, dash, bash, ksh, zsh) and each tool of the table:
 *
 * - the CLI runs INSIDE the shell the command opened: in the session's folder, with its program and every argument whole
 *   (spaces, quotes, a dollar sign, a backtick, a newline), the clipboard stand-in's folder first on PATH, and
 *   AICC_POST_CONNECT and every AICC_SUDO_ name unset;
 * - a shell that clears its environment (nix-shell --pure, nix develop -i) still gives the CLI the launch's own variables (the
 *   account's folder, the terminal's colours, TERM, COLORTERM), which the start sets inside it; a TERM that nix develop -i dropped and bash
 *   made `dumb` is the account's, not `dumb` (the start reads `dumb` as none); and a LANG, TERM or COLORTERM the
 *   user's own command exported before the shell is the one the CLI gets (the start sets the account's only where the shell has none);
 * - the CLI's status is the tab's (0, 3), a SIGINT to the process group ends the tab with 130, and a folder that cannot be
 *   opened ends it with 1 before the CLI starts;
 * - on bash under an rc file's `set -a` no function of the wrapper is exported into the CLI (BASH_FUNC_ in its environment).
 *
 * The three plain shells (bash, zsh, sh) are real shells opened by the command, registered where each is present and takes
 * `-lc`. A command the table does not take is refused at the launch on every system (the one row the Windows parts run).
 *
 * The pair with PR 2 (a login shell outside the sh family AND a command that opens a shell): a login shell that is not fish or csh (nu) has the
 * machine's own /bin/sh run the same wrapper (rows run on the real /bin/sh, the login shell being a name in the record: the opens wrapper never
 * starts it); fish and the csh family refuse every command that opens a shell, the table's included (rows that run on every system).
 *
 * MUTANTS (each turns the row named): scl given the start as `sh -c <start>` in several words (the scl rows, on the joins: the
 * 1.x join runs a bare `cd` and starts the CLI in the home folder, the 2.0.x join changes the arguments); scl given the user's `--`
 * (the third join quotes the whole start as one command name, so nothing starts); the account's LANG, TERM and COLORTERM exported
 * outright (the "user's own command exported" row); TERM tested for empty only, so `dumb` stays (the "clears its environment" row on
 * nix develop -i, and the `dumb` row); the start without its variables (the --pure rows); the CLI start not quoted (the argument row); the start run after the command, not in it
 * (the "inside the shell" row: the stand-in tool's own marker is missing); `exit $aicc_status` as `exit 0` (the status rows);
 * the stop guard dropped (the SIGINT row on bash); the `set +a` guard dropped (the BASH_FUNC row); the folder not entered
 * (the folder row).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { POST_CONNECT_ENV, POST_CONNECT_OPENS_WRAPPER, SUDO_ENV, remoteLaunchSpec } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const WIN = process.platform === 'win32'
const POSIX = !WIN && fs.existsSync('/bin/sh')

/** The absolute path of a shell by name, or '' where this system has none. */
function shellPath(name: string): string {
  if (!POSIX) return ''
  if (name === 'sh') return '/bin/sh'
  const r = spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8', timeout: 10_000 })
  const p = r.status === 0 ? r.stdout.trim() : ''
  return p.startsWith('/') ? p : ''
}
const SHELLS: Array<[string, string]> = ['sh', 'dash', 'bash', 'ksh', 'zsh'].map((n): [string, string] => [n, shellPath(n)]).filter(([, p]) => p !== '')
/** A shell the command can open: present, and it takes `-lc` and runs the text. */
const OPENABLE = ['bash', 'zsh', 'sh'].filter((n) => {
  const p = shellPath(n)
  if (p === '') return false
  const r = spawnSync(p, ['-lc', 'exit 0'], { encoding: 'utf8', timeout: 10_000, env: { PATH: '/usr/bin:/bin', HOME: os.tmpdir() } })
  return r.status === 0
})

const SHA = 'a'.repeat(64)
const POSIX_RECORD: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/sh', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}

/** What the stand-in CLI is started with: awkward on purpose, each reaches it whole. */
const CLI_ARGS = ['--settings', 'a b/settings.json', "it's", '$HOME', '`id`', 'x"y', 'two\nlines', '']

let base = ''
let bin = ''
let cli = ''
let folder = ''
let sess = ''
beforeAll(() => {
  if (!POSIX) return
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-opens-')))
  // Empty start-up files: an interactive zsh with none offers its new-user set-up, which reads a terminal.
  for (const f of ['.zshrc', '.bashrc', '.kshrc', '.profile', '.bash_profile', '.zprofile']) fs.writeFileSync(path.join(base, f), '')
  bin = path.join(base, 'stand-ins')
  folder = path.join(base, 'work')
  sess = path.join(base, 'session')
  fs.mkdirSync(bin)
  fs.mkdirSync(folder)
  fs.mkdirSync(path.join(sess, 'bin'), { recursive: true })
  const write = (name: string, text: string): string => {
    const p = path.join(bin, name)
    fs.writeFileSync(p, `#!/bin/sh\n${text}\n`, { mode: 0o755 })
    return p
  }
  // What each does with its command, as the real one does: runs it (nix's -c takes a program and its arguments; nix-shell's --run a text for a shell).
  // nix-shell --pure clears the environment but for what nix keeps (HOME, TERM, PATH here); nix develop -i erases every variable not named with
  // --keep-env-var, so TERM goes too (HOME and PATH stay here). The command a nix shell runs finds `sh` in the shell's own PATH, which is bash:
  // under -i the stand-in runs the command's `sh` as bash (a link named sh in nix-bin) where the runner has bash. Bash sets TERM=dumb for itself
  // when it is started with none, so a start that tests TERM for empty only hands the CLI `dumb`.
  const bashHere = shellPath('bash')
  if (bashHere !== '') {
    fs.mkdirSync(path.join(bin, 'nix-bin'))
    fs.symlinkSync(bashHere, path.join(bin, 'nix-bin', 'sh'))
  }
  write('nix', [
    '[ "$1" = develop ] || { echo "stand-in nix: not develop" >&2; exit 9; }', 'shift', 'pure=0',
    'for a in "$@"; do case $a in -i|--ignore-environment) pure=1 ;; esac; done',
    'while [ $# -gt 0 ] && [ "$1" != -c ]; do shift; done', '[ "$1" = -c ] || exit 9', 'shift', 'echo "TOOL=nix"',
    'if [ $pure = 1 ]; then',
    '  nixsh="$(dirname "$0")/nix-bin/sh"',
    '  if [ "$1" = sh ] && [ -x "$nixsh" ]; then shift; set -- "$nixsh" "$@"; fi',
    '  exec env -i HOME="$HOME" PATH="$PATH" "$@"',
    'fi', 'exec "$@"',
  ].join('\n'))
  write('nix-shell', [
    'pure=0', 'for a in "$@"; do case $a in --pure) pure=1 ;; esac; done',
    'while [ $# -gt 0 ] && [ "$1" != --run ]; do shift; done', '[ "$1" = --run ] || exit 9', 'echo "TOOL=nix-shell"',
    'if [ $pure = 1 ]; then exec env -i HOME="$HOME" TERM="$TERM" PATH="$PATH" /bin/sh -c "$2"; fi', 'exec /bin/sh -c "$2"',
  ].join('\n'))
  write('poetry', '[ "$1" = run ] || exit 9\nshift\necho "TOOL=poetry"\nexec "$@"')
  write('pipenv', '[ "$1" = run ] || exit 9\nshift\necho "TOOL=pipenv"\nexec "$@"')
  // scl's own reading of the words after the collections (scl-utils args.c, extract_command): with a `--`, the command is the words after it
  // joined into ONE text, the first bare and each later one wrapped in double quotes with nothing escaped (2.0.x), or all joined with bare spaces
  // (1.x), or EVERY word wrapped in double quotes, the first too (20130529 to 20140815, RHEL 7's package); with none, the last word. That text
  // is run by a shell. The join is the one the row names, in the file scl-join.
  write('scl', [
    '[ "$1" = enable ] || exit 9', 'shift', 'dashed=0',
    'for a in "$@"; do [ "$a" = -- ] && dashed=1; done',
    'if [ $dashed = 1 ]; then',
    '  while [ "$1" != -- ]; do shift; done',
    '  shift; join=$(cat "$(dirname "$0")/scl-join")',
    '  if [ "$join" = all-quoted ]; then cmd="\\"$1\\""; else cmd=$1; fi; shift',
    '  for a in "$@"; do if [ "$join" = bare ]; then cmd="$cmd $a"; else cmd="$cmd \\"$a\\""; fi; done',
    'else',
    '  for a in "$@"; do cmd=$a; done',
    'fi',
    'echo "TOOL=scl"', 'exec /bin/sh -c "$cmd"',
  ].join('\n'))
  // The stand-in CLI: prints where and how it was started; a file in the home folder sets its status or has it wait to be interrupted.
  cli = write('cli', [
    'echo "CLI=started"',
    'echo "CWD=$(pwd)"',
    'echo "N=$#"',
    'i=0; for a in "$@"; do i=$((i+1)); printf "ARG%s=[%s]\\n" "$i" "$a"; done',
    `echo "PC=\${${POST_CONNECT_ENV}-unset}"`,
    ...Object.values(SUDO_ENV).map((n) => `echo "${n}=\${${n}-unset}"`),
    'echo "PATH0=${PATH%%:*}"',
    'echo "CONFIG_DIR=${CLAUDE_CONFIG_DIR-unset}"', 'echo "FGBG=${COLORFGBG-unset}"', 'echo "TERMV=${TERM-unset}"', 'echo "CTERM=${COLORTERM-unset}"', 'echo "LANGV=${LANG-unset}"',
    'echo "FUNCS=$(env | grep -c "^BASH_FUNC_")"',
    'if [ -f "$HOME/cli-wait" ]; then echo ready; exec sleep 30; fi',
    'if [ -f "$HOME/cli-status" ]; then exit "$(cat "$HOME/cli-status")"; fi',
    'exit 0',
  ].join('\n'))
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

interface Ended { code: number | null; signal: NodeJS.Signals | null; out: string }

/** Signals the process GROUP a launch's shell leads (it was started detached, so its pid is its group's). */
function signalGroup(leader: number, signal: 'INT' | 'KILL'): void {
  spawnSync('/bin/bash', ['-c', `kill -${signal} -- "-$0"`, String(leader)], { stdio: 'ignore' })
}

interface Run {
  /** The login shell (for `other`, the program that runs the wrapper: /bin/sh). */
  sh: string
  /** The machine's login shell is outside the sh family and is not fish or csh (nu): PR 2's `other`, whose wrapper the machine's own /bin/sh runs. */
  other?: true
  /** The post-connect command, as saved. */
  command: string
  /** What the stand-in CLI does: its status, or to wait to be interrupted. */
  status?: number
  wait?: true
  /** The session's folder as the launch names it, under the home folder. */
  remotePath?: string
  /** A stand-in folder on the CLI's PATH, as the launch has it for Claude Code. */
  standIn?: boolean
  /** Text for the login shell's own rc file (.bashrc). */
  rc?: string
  /** The provider's own variables for the launch, and the terminal's. */
  env?: Record<string, string>
  terminal?: Record<string, string>
  /** How the stand-in scl joins several words after a `--`. */
  scl?: 'bare' | 'quoted' | 'all-quoted'
  during?: (pid: number) => void
}

/** The launch as the helper's holder starts it (an interactive shell, `-c`), the home folder `base`, nothing of this process's environment but what the launch gives and HOME. */
function runOpens(o: Run): Promise<Ended & { argv: string[] }> {
  const m: RemoteMachineRecord = { ...POSIX_RECORD, home: base, shell: o.other ? '/usr/bin/nu' : o.sh, ...(o.other ? { shellIsSh: false } : {}) }
  const spec = remoteLaunchSpec(
    m, { program: cli, args: CLI_ARGS, env: o.env ?? {}, clipStandIn: o.standIn === true }, o.terminal ?? {}, o.remotePath ?? '~/work', 80, 24,
    o.standIn === true ? sess : undefined, { command: o.command, name: 'Claude Code' },
  )
  expect(spec.argv).toEqual([o.other ? '/bin/sh' : o.sh, '-il', '-c', POST_CONNECT_OPENS_WRAPPER, m.shell])
  expect(spec.cwd).toBe(base)
  fs.writeFileSync(path.join(base, '.bashrc'), o.rc ?? '')
  fs.writeFileSync(path.join(bin, 'scl-join'), o.scl ?? 'quoted')
  for (const f of ['cli-wait', 'cli-status']) fs.rmSync(path.join(base, f), { force: true })
  if (o.wait) fs.writeFileSync(path.join(base, 'cli-wait'), '')
  if (o.status !== undefined) fs.writeFileSync(path.join(base, 'cli-status'), String(o.status))
  return new Promise((resolve, reject) => {
    // `-il` as the launch has it would read /etc/profile and the runner's own login files; `-i` reads the empty rc files above.
    const child = spawn(spec.argv[0], ['-i', ...spec.argv.slice(2)], {
      cwd: spec.cwd,
      env: { ...spec.env, HOME: base, PATH: `${bin}:/usr/bin:/bin`, ZDOTDIR: base, ENV: path.join(base, '.kshrc') },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    let out = ''
    let signalled = false
    const timer = setTimeout(() => { signalGroup(child.pid!, 'KILL'); reject(new Error(`the tab did not end: ${out}`)) }, 60_000)
    const take = (b: Buffer): void => {
      out += b.toString('utf8')
      if (o.during && !signalled && out.includes('ready')) { signalled = true; o.during(child.pid!) }
    }
    child.stdout.on('data', take)
    child.stderr.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, out, argv: spec.argv }) })
  })
}

/** The value of a `NAME=value` line the stand-in CLI printed (the first). */
const lineOf = (out: string, name: string): string | undefined => out.split('\n').find((l) => l.startsWith(`${name}=`))?.slice(name.length + 1).replace(/\r$/, '')

/** The table's tools, each with the command a config saves for it, and the stand-in's marker line. */
const TOOLS: Array<[string, string, string, ('bare' | 'quoted' | 'all-quoted')?]> = [
  ['nix develop', 'nix develop', 'TOOL=nix'],
  ['nix develop with a flake and a step before it', 'cd work && nix develop .#dev', 'TOOL=nix'],
  ['nix-shell', 'nix-shell -p git', 'TOOL=nix-shell'],
  ['poetry shell', 'poetry shell', 'TOOL=poetry'],
  ['pipenv shell', 'cd work && pipenv shell', 'TOOL=pipenv'],
  ['scl enable', 'scl enable rh-python38 bash', 'TOOL=scl'],
  ['scl enable with its -- (1.x join)', 'scl enable devtoolset-9 rh-python38 -- bash', 'TOOL=scl', 'bare'],
  ['scl enable with its -- (2.0 join)', 'scl enable devtoolset-9 rh-python38 -- bash', 'TOOL=scl', 'quoted'],
  ['scl enable with its -- (20130529 to 20140815 join)', 'scl enable devtoolset-9 rh-python38 -- bash', 'TOOL=scl', 'all-quoted'],
]

if (POSIX) describe('a CLI tab whose command opens a shell of the table, on the real sh family (LEG39 PR 4: POST_CONNECT_OPENS_WRAPPER)', () => {
  it('has a shell to run it in', () => {
    expect(SHELLS.map(([n]) => n)).toContain('sh')
  })

  for (const [name, sh] of SHELLS) {
    for (const [what, command, marker, scl] of TOOLS) {
      it(`${name}: ${what}: the CLI runs inside the opened shell, in the session's folder, with its arguments whole and the wrapper's variables gone`, async () => {
        const r = await runOpens({ sh, command, scl })
        expect(r.code, r.out).toBe(0)
        // The stand-in tool ran the command, and the CLI ran in it: the tool's marker comes before the CLI's.
        expect(r.out.indexOf(marker), r.out).toBeGreaterThanOrEqual(0)
        expect(r.out.indexOf(marker)).toBeLessThan(r.out.indexOf('CLI=started'))
        expect(lineOf(r.out, 'CWD'), r.out).toBe(folder)
        expect(lineOf(r.out, 'N')).toBe(String(CLI_ARGS.length))
        // The five awkward arguments, whole (the one with a newline is two lines: its first and its tail).
        expect(r.out).toContain('ARG1=[--settings]')
        expect(r.out).toContain('ARG2=[a b/settings.json]')
        expect(r.out).toContain("ARG3=[it's]")
        expect(r.out).toContain('ARG4=[$HOME]')
        expect(r.out).toContain('ARG5=[`id`]')
        expect(r.out).toContain('ARG6=[x"y]')
        expect(r.out).toContain('ARG7=[two\nlines]')
        expect(r.out).toContain('ARG8=[]')
        expect(lineOf(r.out, 'PC')).toBe('unset')
        for (const n of Object.values(SUDO_ENV)) expect(lineOf(r.out, n), n).toBe('unset')
      }, 90_000)
    }

    it(`${name}: a shell that clears its environment still gives the CLI the account's folder and the terminal's own variables`, async () => {
      for (const command of ['nix-shell --pure -p git', 'nix develop -i', 'nix develop --ignore-environment', 'nix develop']) {
        const r = await runOpens({ sh, command, env: { CLAUDE_CONFIG_DIR: path.join(base, 'acct b') }, terminal: { COLORFGBG: '15;0' } })
        expect(r.code, r.out).toBe(0)
        expect(lineOf(r.out, 'CONFIG_DIR'), `${command}: ${r.out}`).toBe(path.join(base, 'acct b'))
        expect(lineOf(r.out, 'FGBG'), command).toBe('15;0')
        expect(lineOf(r.out, 'TERMV'), command).toBe('xterm-256color')
        expect(lineOf(r.out, 'CTERM'), command).toBe('truecolor')
        expect(lineOf(r.out, 'LANGV'), command).toBe('C.UTF-8')
      }
    }, 120_000)

    it(`${name}: a LANG, TERM or COLORTERM the user's own command exported is the one the CLI gets, the account's only where the shell has none`, async () => {
      // Kept by the opened shell's environment (nix develop, nix-shell, a plain bash): the command's own value, not the account's.
      for (const command of ['export LANG=de_DE.UTF-8 COLORTERM=24bit TERM=screen && nix develop', 'export LANG=de_DE.UTF-8 COLORTERM=24bit TERM=screen && nix-shell -p git']) {
        const r = await runOpens({ sh, command })
        expect(r.code, r.out).toBe(0)
        expect(lineOf(r.out, 'LANGV'), `${command}: ${r.out}`).toBe('de_DE.UTF-8')
        expect(lineOf(r.out, 'CTERM'), command).toBe('24bit')
        expect(lineOf(r.out, 'TERMV'), command).toBe('screen')
      }
      // A shell that clears what the command exported: nix-shell --pure keeps TERM (the command's own), drops the other two (the account's);
      // nix develop -i drops all three, so all three are the account's, and TERM is not the `dumb` bash gives itself.
      const pure = await runOpens({ sh, command: 'export LANG=de_DE.UTF-8 COLORTERM=24bit TERM=screen && nix-shell --pure -p git' })
      expect(pure.code, pure.out).toBe(0)
      expect(lineOf(pure.out, 'TERMV'), pure.out).toBe('screen')
      expect(lineOf(pure.out, 'LANGV'), pure.out).toBe('C.UTF-8')
      expect(lineOf(pure.out, 'CTERM'), pure.out).toBe('truecolor')
      const cleared = await runOpens({ sh, command: 'export LANG=de_DE.UTF-8 COLORTERM=24bit TERM=screen && nix develop -i' })
      expect(cleared.code, cleared.out).toBe(0)
      expect(lineOf(cleared.out, 'TERMV'), cleared.out).toBe('xterm-256color')
      expect(lineOf(cleared.out, 'LANGV'), cleared.out).toBe('C.UTF-8')
      expect(lineOf(cleared.out, 'CTERM'), cleared.out).toBe('truecolor')
    }, 120_000)

    it(`${name}: a TERM of dumb is read as none: nix develop -i drops TERM and bash makes it dumb, the CLI gets the account's; a dumb the command exported is the account's too`, async () => {
      for (const command of ['nix develop -i', 'export TERM=dumb && nix develop', 'export TERM=dumb && nix-shell -p git']) {
        const r = await runOpens({ sh, command })
        expect(r.code, r.out).toBe(0)
        expect(lineOf(r.out, 'TERMV'), `${command}: ${r.out}`).toBe('xterm-256color')
      }
    }, 120_000)

    it(`${name}: the CLI's status is the tab's: 0, 3 and 1`, async () => {
      expect((await runOpens({ sh, command: 'nix develop', status: 0 })).code).toBe(0)
      const three = await runOpens({ sh, command: 'nix develop', status: 3 })
      expect(three.code, three.out).toBe(3)
      expect(three.out).toContain('CLI=started')
      expect((await runOpens({ sh, command: 'poetry shell', status: 1 })).code).toBe(1)
    }, 120_000)

    it(`${name}: the clipboard stand-in's folder is first on the CLI's PATH, after what the shell had`, async () => {
      const r = await runOpens({ sh, command: 'nix develop', standIn: true })
      expect(r.code, r.out).toBe(0)
      expect(lineOf(r.out, 'PATH0'), r.out).toBe(path.join(sess, 'bin'))
    }, 60_000)

    it(`${name}: a session folder that cannot be opened ends the tab with 1 before the CLI starts`, async () => {
      const r = await runOpens({ sh, command: 'nix develop', remotePath: '~/no-such-folder' })
      expect(r.code, r.out).toBe(1)
      expect(r.out).not.toContain('CLI=started')
    }, 60_000)

    it(`${name}: a SIGINT to the process group (Ctrl-C) while the CLI runs ends the tab with 130`, async () => {
      const r = await runOpens({ sh, command: 'nix develop', wait: true, during: (pid) => signalGroup(pid, 'INT') })
      expect(r.out).toContain('CLI=started')
      expect(r.code, `${r.out} (signal ${r.signal})`).toBe(130)
    }, 90_000)
  }

  // The three plain shells: a real shell the command opens, which runs the CLI as its `-lc` text.
  for (const [name, sh] of SHELLS) {
    for (const opened of OPENABLE) {
      it(`${name}: a plain ${opened} opened by the command runs the CLI as its own command, in the session's folder`, async () => {
        const r = await runOpens({ sh, command: opened, status: 5 })
        expect(r.code, r.out).toBe(5)
        expect(r.out).toContain('CLI=started')
        expect(lineOf(r.out, 'CWD'), r.out).toBe(folder)
        expect(r.out).toContain("ARG3=[it's]")
        expect(r.out).toContain('ARG7=[two\nlines]')
        expect(lineOf(r.out, 'PC')).toBe('unset')
      }, 90_000)
    }
  }

  // 2.1.3-beta.39 (lane LEG39, PR 2 with PR 4): a login shell outside the sh family that is not fish or csh (nu, xonsh and the like): the command is read
  // as sh text and run by the machine's own /bin/sh, with the same wrapper and the same rewritten command as on the sh family. The login shell itself
  // is never started (the opens wrapper has no shell to start again after the command), so the machine needs no such shell: its name is a record's.
  for (const [what, command, marker, scl] of TOOLS) {
    it(`a login shell outside the sh family (nu), run by /bin/sh: ${what}: the CLI runs inside the opened shell, in the session's folder, with its arguments whole`, async () => {
      const r = await runOpens({ sh: '/bin/sh', other: true, command, scl })
      expect(r.code, r.out).toBe(0)
      expect(r.out.indexOf(marker), r.out).toBeGreaterThanOrEqual(0)
      expect(r.out.indexOf(marker)).toBeLessThan(r.out.indexOf('CLI=started'))
      expect(lineOf(r.out, 'CWD'), r.out).toBe(folder)
      expect(lineOf(r.out, 'N')).toBe(String(CLI_ARGS.length))
      expect(r.out).toContain("ARG3=[it's]")
      expect(r.out).toContain('ARG7=[two\nlines]')
      expect(lineOf(r.out, 'PC')).toBe('unset')
      for (const n of Object.values(SUDO_ENV)) expect(lineOf(r.out, n), n).toBe('unset')
    }, 90_000)
  }

  it('a login shell outside the sh family (nu), run by /bin/sh: the CLI\'s status is the tab\'s, and a shell that clears its environment still gives the CLI the launch\'s variables', async () => {
    const three = await runOpens({ sh: '/bin/sh', other: true, command: 'nix develop', status: 3 })
    expect(three.code, three.out).toBe(3)
    expect(three.out).toContain('CLI=started')
    for (const command of ['nix-shell --pure -p git', 'nix develop -i']) {
      const r = await runOpens({ sh: '/bin/sh', other: true, command, env: { CLAUDE_CONFIG_DIR: path.join(base, 'acct b') }, terminal: { COLORFGBG: '15;0' } })
      expect(r.code, r.out).toBe(0)
      expect(lineOf(r.out, 'CONFIG_DIR'), `${command}: ${r.out}`).toBe(path.join(base, 'acct b'))
      expect(lineOf(r.out, 'FGBG'), command).toBe('15;0')
      expect(lineOf(r.out, 'TERMV'), command).toBe('xterm-256color')
    }
  }, 120_000)

  const bash = shellPath('bash')
  if (bash !== '') {
    it('bash under an rc file\'s `set -a`: no function of the wrapper reaches the CLI\'s environment', async () => {
      const r = await runOpens({ sh: bash, command: 'nix develop', rc: 'set -a\n' })
      expect(r.code, r.out).toBe(0)
      expect(lineOf(r.out, 'FUNCS'), r.out).toBe('0')
    }, 60_000)
  }
})

// Fish and the csh family read the command as their own text and have no wrapper that gives the CLI to the shell it opens: every command that opens a
// shell is refused there, a shell of the table too (LEG39 PR 2 with PR 4), at the launch, before any shell runs; on every system (the Windows parts run it).
describe('a login shell of fish or the csh family: a command that opens a shell is refused, the table\'s too (LEG39 PR 4 with PR 2)', () => {
  it.each(['/usr/bin/fish', '/bin/tcsh', '/bin/csh', '/usr/bin/csh'])('%s', (shell) => {
    const m: RemoteMachineRecord = { ...POSIX_RECORD, home: '/home/dev', shell, shellIsSh: false }
    for (const command of ['nix develop', 'cd /srv && bash', 'poetry shell', 'zsh', 'scl enable rh-python38 bash', 'su - app', 'tmux attach -t main']) {
      expect(() => remoteLaunchSpec(m, { program: '/usr/bin/claude', args: [], env: {}, clipStandIn: false }, {}, '~/work', 80, 24, undefined, { command, name: 'Claude Code' }), command).toThrow(/opens a shell/)
    }
  })
})

describe('a command the table does not take is refused at the launch, on every system (LEG39 PR 4)', () => {
  it('su, sudo -i, ssh, a tmux attach, a pipe into a shell and a shell outside the table throw, and nothing is built for the helper to start', () => {
    const m: RemoteMachineRecord = { ...POSIX_RECORD, home: '/home/dev', shell: '/bin/bash' }
    for (const command of ['su - app', 'sudo -i', 'cd /srv && ssh inner', 'tmux attach -t main', 'echo x | bash', 'fish', 'nix develop; echo done']) {
      expect(() => remoteLaunchSpec(m, { program: '/usr/bin/claude', args: [], env: {}, clipStandIn: false }, {}, '~/work', 80, 24, undefined, { command, name: 'Claude Code' }), command).toThrow(/opens a shell/)
    }
  })
})
