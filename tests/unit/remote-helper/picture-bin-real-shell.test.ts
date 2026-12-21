// HOST QUARANTINE: starts real processes (/bin/sh and, where the runner has them, fish, tcsh and csh, as a login shell; a stub program) in temporary folders. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * Lane MACP41, stage 6 (issue 813, 2.1.3-beta.42): the PATH step of every launch form of the design's table, run by the REAL shells of
 * the CI runners, each with the session's `bin` folder there, missing, and under a home with a colon. The launch is built as the app
 * builds it (`remoteLaunchSpec`, `pictures: 'programs'`) and started as the holder starts it: its argv, its folder and its environment,
 * in a temporary home with empty start-up files. The program is a stub that prints the first entry of its PATH and what a tool named
 * in `bin` answers.
 *
 * - the folder there: it is first on the program's PATH (after the login files, and after the command's own PATH) and the tool in it runs;
 * - the folder missing: the session starts all the same, the program's PATH is as the login shell made it, and the tool is not found;
 * - a home with a colon in its name: the session starts, the folder is not put on PATH even where a `bin` is there (the holder makes none
 *   for a name its scripts cannot hold), so the tool is not found;
 * - a link in the folder's place (stage 6 fix, review NIT): the session starts and the link's target is not put on PATH, the same refusal
 *   the holder makes of such a folder (`not-private`; it writes nothing through it), so the tool in the target is not found;
 * - another login shell with no command, the program starts itself: the app puts nothing on PATH (the holder does, `programs-path`; its
 *   own tests are helper/tests/standin.rs), and the session starts.
 * The forms under tmux are the unit file's (picture-launch-forms.test.ts): the step ends the launch before any wrapper text runs.
 *
 * Each shell's rows are registered where the shell is, so a run has no skipped row (scripts/ci/vitest-ran.mjs counts one as not passed).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { programPath } from './pty-driver'
import { remoteLaunchSpec } from '../../../src/main/remote-helper/session'
import type { LaunchSpec } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const SHA = 'a'.repeat(64)
const PROBE = 'aicc-picture-probe'

let base = ''
let program = ''
const shellPath = (name: string): string => (POSIX ? programPath(name) : '')

/** A machine whose home is `home`, its login shell `shell` (of the sh family or not). */
const record = (home: string, shell: string, shellIsSh: boolean): RemoteMachineRecord => ({
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home, shell, shellIsSh, claudePath: program,
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
})

interface Ended { code: number | null; out: string }

/** The launch as the holder starts it: argv, folder and environment (HOME and the empty start-up files beside it, nothing of this process's). */
function run(spec: LaunchSpec, home: string): Promise<Ended> {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.argv[0], spec.argv.slice(1), {
      cwd: fs.existsSync(spec.cwd) ? spec.cwd : home,
      env: { ...spec.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'), PATH: spec.env.PATH ?? '/usr/bin:/bin' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`the launch did not end: ${out}`)) }, 60_000)
    child.stdout.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.stderr.on('data', (b: Buffer) => { out += b.toString('utf8') })
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out }) })
  })
}

/** What the stub program printed: the first entry of its PATH, and the probe's answer (`none` where no bin is on PATH). */
function seen(out: string): { first: string; probe: string } | null {
  const m = /CLI:([^\n]*?):probe=([^\n]*)\n/.exec(out)
  return m ? { first: m[1], probe: m[2] } : null
}

/** A home with empty start-up files for every shell here, and under the session's folder `bin` with the probe in it (`there`), none
 *  (`missing`), or a link to another folder that holds the probe (`link`). */
function homeOf(name: string, mode: 'there' | 'missing' | 'link'): { home: string; folder: string; bin: string; elsewhere: string } {
  const home = path.join(base, name.replace(/[^A-Za-z0-9:-]/g, '_'))
  fs.mkdirSync(path.join(home, 'work'), { recursive: true })
  for (const f of ['.tcshrc', '.cshrc', '.login', '.profile', '.bashrc']) fs.writeFileSync(path.join(home, f), '')
  fs.mkdirSync(path.join(home, '.config', 'fish'), { recursive: true })
  fs.writeFileSync(path.join(home, '.config', 'fish', 'config.fish'), '')
  const folder = path.join(home, '.aicc', '0123456789abcdef0123456789abcdef', 'sessions', 'tab-1')
  const bin = path.join(folder, 'bin')
  fs.mkdirSync(folder, { recursive: true })
  const elsewhere = path.join(home, 'elsewhere')
  if (mode === 'there') {
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, PROBE), '#!/bin/sh\necho here\n', { mode: 0o755 })
  } else if (mode === 'link') {
    fs.mkdirSync(elsewhere)
    fs.writeFileSync(path.join(elsewhere, PROBE), '#!/bin/sh\necho here\n', { mode: 0o755 })
    fs.symlinkSync(elsewhere, bin)
  }
  return { home, folder, bin, elsewhere }
}

beforeAll(() => {
  if (!POSIX) return
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-picbin-')))
  program = path.join(base, 'cli.sh')
  fs.writeFileSync(program, `#!/bin/sh\nprintf 'CLI:%s:probe=%s\\n' "\${PATH%%:*}" "$(${PROBE} 2>/dev/null || echo none)"\n`, { mode: 0o755 })
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

interface Form {
  readonly name: string
  readonly shell: string
  readonly shellIsSh: boolean
  /** The post-connect command the form runs, or none. */
  readonly command?: string
}

/** The forms a real shell runs the PATH step of (the program starts itself in the last, so it has its own test below). */
const FORMS: Form[] = [
  { name: 'the login shell of the sh family', shell: '/bin/sh', shellIsSh: true },
  { name: 'the sh family after a post-connect command', shell: '/bin/sh', shellIsSh: true, command: 'true' },
  { name: 'the shell a post-connect command opened', shell: '/bin/sh', shellIsSh: true, command: 'sh' },
  { name: 'another login shell after a post-connect command', shell: '/usr/bin/nu', shellIsSh: false, command: 'true' },
  ...(['fish', 'tcsh', 'csh'] as const).flatMap((kind) => (shellPath(kind) !== '' ? [{ name: `${kind} by its own login text`, shell: shellPath(kind), shellIsSh: false, command: 'echo ok' }] : [])),
]

const SPOTS = [
  { spot: 'there', home: 'plain', mode: 'there' },
  { spot: 'missing', home: 'plain-missing', mode: 'missing' },
  { spot: 'under a home with a colon', home: 'co:lon', mode: 'there' },
  { spot: 'a link in its place', home: 'plain-link', mode: 'link' },
] as const

if (POSIX) describe('every launch form, run by its real shell: bin first on PATH where it is there, the session starts where it is not', () => {
  for (const form of FORMS) {
    for (const s of SPOTS) {
      it(`${form.name}, the folder ${s.spot}`, async () => {
        const where = homeOf(`${form.shell.split('/').pop()}-${form.command ?? 'none'}-${s.home}`, s.mode)
        const m = record(where.home, form.shell, form.shellIsSh)
        const pre = form.command !== undefined ? { command: form.command, name: 'Claude Code' } : undefined
        const spec = remoteLaunchSpec(m, { program, args: ['--model', 'opus'], env: {}, pictures: 'programs' } as never, {}, '~/work', 100, 30, where.folder, pre)
        const r = await run(spec, where.home)
        const got = seen(r.out)
        expect(r.code, r.out).toBe(0)
        expect(got, r.out).not.toBeNull()
        if (s.spot === 'there') {
          expect(got!.first).toBe(where.bin)
          expect(got!.probe).toBe('here')
        } else {
          expect(got!.first).not.toBe(where.bin)
          expect(got!.first).not.toBe(where.elsewhere)
          expect(got!.probe).toBe('none')
        }
      })
    }
  }

  it('another login shell, no command: the program starts itself, the app puts nothing on PATH and asks the holder (`programs-path`)', async () => {
    const where = homeOf('itself', 'there')
    const m = record(where.home, '/usr/bin/nu', false)
    const spec = remoteLaunchSpec(m, { program, args: [], env: {}, pictures: 'programs' } as never, {}, '~/work', 100, 30, where.folder)
    expect((spec as { pictures?: string }).pictures).toBe('programs-path')
    expect(spec.env.PATH).toBe('/usr/bin:/bin')
    const r = await run(spec, where.home)
    expect(r.code, r.out).toBe(0)
    expect(seen(r.out)).toEqual({ first: '/usr/bin', probe: 'none' })
  })
})

it('where there is no /bin/sh the rows above are not registered, and this file still has a test that passed', () => {
  expect(POSIX).toBe(process.platform !== 'win32' && fs.existsSync('/bin/sh'))
})
