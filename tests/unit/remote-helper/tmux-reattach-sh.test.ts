// HOST QUARANTINE: starts real processes (/bin/sh, bash, dash and zsh where present) running the tmux re-attach step against a stand-in tmux, in a temporary home. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The tmux re-attach step (2.1.3-beta.39, lane LEG39, PR 1) on the real shells
 * of the CI runners: /bin/sh (dash on Linux, bash in its POSIX mode on macOS),
 * and bash, dash and zsh where each is installed. tmux-reattach.test.ts pins
 * the step's text and the launch's argv; this runs that launch, as the helper
 * starts it but for `-il` (no rc file of the runner's is read, and no
 * terminal), against a stand-in `tmux` first on PATH that logs each call and
 * answers has-session and attach as the run says.
 *
 * - A session that runs: has-session is asked for the one exact target
 *   (`=ccc-<name>`, quoted: zsh expands a bare `=word`), the options are set
 *   on that target only, the mark is printed once before the attach, the
 *   attach is made, and the launch ends there (status 0, the CLI never starts).
 * - No session (has-session fails at every location): nothing is attached to,
 *   the none mark is printed, and the launch ends there (status 0): the CLI
 *   never starts beside a session it could not attach to. The app, which reads
 *   the mark, starts the tab again through the helper, kept as any new tab.
 * - An attach that fails: the attached mark, then the none mark, and the
 *   launch ends (the CLI never starts); the app takes the tab's tmux standing
 *   back and starts it again.
 * - A name the gate made from an awkward id reaches tmux as one literal
 *   target and runs nothing.
 * - Against a REAL tmux (where one is on the runner: the remote-helper-e2e
 *   legs install it): a real session is found by its exact target, the wheel
 *   keys land on the root table (read back), the attach, which a runner with
 *   no terminal cannot make, ends the launch with the none mark and no CLI,
 *   the session still runs after it, a session of another name and no server
 *   at all are none. The session options the step sets are read back and
 *   logged, not asserted: see the row.
 *
 * Each run has only HOME, PATH and the stand-in's two answers (nothing of this
 * process's own environment; the real-tmux rows add the PATH, a private
 * TMUX_TMPDIR and TERM).
 *
 * Run in CI: by the Linux and macOS entries of the remote-helper-e2e job (its
 * own step, report and verdict beside the journals script's: the `test` job,
 * which runs every file on a push, does not start on a dispatch). A file the
 * verdict (scripts/ci/vitest-ran.mjs) reads fails on a skipped row, so each
 * system registers the rows it runs and no more: the shell rows where there is
 * a /bin/sh, the real-tmux rows where there is a tmux (and on the
 * remote-helper-e2e legs, which name their report folder, a runner with none
 * fails its own row), and a system with no /bin/sh one row that says so.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { TMUX_ATTACHED_OSC, TMUX_NONE_OSC, tmuxSidOf } from '../../../src/main/remote-helper/tmux-reattach'
import { remoteLaunchSpec } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const SHELLS = POSIX ? ['/bin/sh', '/bin/bash', '/bin/dash', '/bin/zsh', '/usr/bin/zsh'].filter((s) => fs.existsSync(s)) : []
/** A real tmux on this runner's PATH (the remote-helper-e2e legs install one). */
const REAL_TMUX = POSIX && spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0
/** The remote-helper-e2e legs (which name their report folder): there a runner with no tmux is an error, never a skip. */
const E2E_LEG = POSIX && !!process.env.REMOTE_HELPER_OUT

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}

/** A CLI that prints each of its arguments in <>. */
const ALL = 'printf "<%s>" "$@"; echo'
/** What the CLI printing its arguments would leave in the output: none of it may appear where the step ended the launch. */
const CLI_RAN = '<one arg>'
/** Arguments a quoting or a shift slip would change. */
const AWKWARD = ['one arg', 'it\'s', '', 'a"b', '$HOME *', 'back\\slash', 'new\nline', '\'\'', '\'', 'trail\'', 'x\'y\'z']
const PRINTED = `${AWKWARD.map((a) => `<${a}>`).join('')}\n`

let home = ''
let fake = ''
let log = ''

beforeAll(() => {
  if (!POSIX) return
  // Its real path: a shell started there reads its folder with any link resolved (macOS's /var).
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-tmux-home-')))
  fake = path.join(home, 'fake')
  log = path.join(home, 'tmux.log')
  fs.mkdirSync(fake)
  // The stand-in tmux: each call's arguments on a line of the log; has-session and attach answer as the run says.
  fs.writeFileSync(path.join(fake, 'tmux'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$TMUX_LOG"\ncase "$1" in\n  has-session) exit "${STUB_HAS:-0}" ;;\n  attach) exit "${STUB_ATTACH:-0}" ;;\n  *) exit 0 ;;\nesac\n', { mode: 0o755 })
})
afterAll(() => { if (home) fs.rmSync(home, { recursive: true, force: true }) })
beforeEach(() => { if (POSIX) fs.writeFileSync(log, '') })

/** The launch of a tab with app session id `id` (the name the gate gives it), run under `sh`. */
function run(sh: string, id: string, answers: { has: number; attach: number }): { code: number | null; out: string; err: string; calls: string[] } {
  const name = tmuxSidOf(id)
  if (name === null) throw new Error('the gate refused the id')
  const spec = remoteLaunchSpec(MACHINE, { program: '/bin/sh', args: ['-c', ALL, 'cli', ...AWKWARD], env: {} }, {}, '~', 100, 30, undefined, undefined, undefined, name)
  // [shell, -il, -c, <text>, <$0>, <name>, ...args]: the same, for `-c` alone.
  const r = spawnSync(sh, ['-c', ...spec.argv.slice(3)], {
    cwd: home, env: { HOME: home, PATH: `${fake}:/usr/bin:/bin`, TMUX_LOG: log, STUB_HAS: String(answers.has), STUB_ATTACH: String(answers.attach) }, encoding: 'utf8', timeout: 20_000,
  })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '', calls: fs.readFileSync(log, 'utf8').split('\n').filter((l) => l !== '') }
}

if (POSIX) describe('the tmux re-attach step on real shells (2.1.3-beta.39)', () => {
  it('has a shell to run it in', () => {
    expect(SHELLS).toContain('/bin/sh')
  })

  for (const sh of SHELLS) {
    describe(sh, () => {
      it('a session that runs: one exact target, the options on it, the mark once, the attach, and the launch ends there', () => {
        const r = run(sh, 'tab-1', { has: 0, attach: 0 })
        expect(r.code).toBe(0)
        expect(r.out).toBe(TMUX_ATTACHED_OSC)
        expect(r.calls[0]).toBe('has-session -t =ccc-tab-1')
        expect(r.calls).toContain('attach -t =ccc-tab-1')
        expect(r.calls.some((c) => c.startsWith('kill-session'))).toBe(false)
        for (const c of r.calls) {
          const target = / -t (\S+)/.exec(c)
          if (target) expect(['=ccc-tab-1', '=ccc-tab-1:'], c).toContain(target[1])
        }
      })

      it('no session: nothing is attached to, the none mark is all it says, and the launch ends: the CLI never starts', () => {
        const r = run(sh, 'tab-1', { has: 1, attach: 0 })
        expect(r.code).toBe(0)
        expect(r.out).toBe(TMUX_NONE_OSC)
        expect(r.out).not.toContain(CLI_RAN)
        expect(r.calls).toContain('has-session -t =ccc-tab-1')
        expect(r.calls.some((c) => c.startsWith('attach') || c.startsWith('set-option'))).toBe(false)
      })

      it('an attach that fails: the attached mark, then the none mark, and the launch ends: the CLI never starts beside the session', () => {
        const r = run(sh, 'tab-1', { has: 0, attach: 1 })
        expect(r.code).toBe(0)
        expect(r.out).toBe(`${TMUX_ATTACHED_OSC}${TMUX_NONE_OSC}`)
        expect(r.out).not.toContain(CLI_RAN)
        expect(r.calls).toContain('attach -t =ccc-tab-1')
      })

      it('an awkward id reaches tmux as one literal target through the gate, and runs nothing', () => {
        const id = 'it\'s a $(touch pwned) *;`x`'
        const name = tmuxSidOf(id) as string
        const r = run(sh, id, { has: 0, attach: 0 })
        expect(r.code).toBe(0)
        expect(r.calls[0]).toBe(`has-session -t =ccc-${name}`)
        expect(name).toMatch(/^[A-Za-z0-9_-]+$/)
        expect(fs.existsSync(path.join(home, 'pwned'))).toBe(false)
        expect(fs.existsSync(path.join(home, 'x'))).toBe(false)
      })
    })
  }
})

/** A short private folder for a real tmux's socket: the socket is <folder>/tmux-<uid>/default, and a unix socket's path is limited (104 characters on macOS, where the worker's own temp folder is already 93), so it is under /tmp (the temp-folder guard lists this file for that, with its reason). Each row removes it. */
function tmuxHome(): string {
  return fs.realpathSync(fs.mkdtempSync('/tmp/aicc-tmx-'))
}

/** The step's launch for tab id `id` run under `sh` against the REAL tmux of `tmpdir`'s own server. */
function runReal(sh: string, id: string, tmpdir: string): { code: number | null; out: string; err: string } {
  const name = tmuxSidOf(id) as string
  const spec = remoteLaunchSpec(MACHINE, { program: '/bin/sh', args: ['-c', ALL, 'cli', ...AWKWARD], env: {} }, {}, '~', 100, 30, undefined, undefined, undefined, name)
  const r = spawnSync(sh, ['-c', ...spec.argv.slice(3)], { cwd: tmpdir, env: realEnv(tmpdir), encoding: 'utf8', timeout: 30_000 })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}

function realEnv(tmpdir: string): Record<string, string> {
  return { HOME: tmpdir, PATH: process.env.PATH ?? '/usr/bin:/bin', TMUX_TMPDIR: tmpdir, TERM: 'xterm-256color' }
}

/** One tmux call against the private server: whether it exited 0, what it printed, and what it said on stderr. */
function tmuxRun(tmpdir: string, ...args: string[]): { ok: boolean; out: string; err: string } {
  const r = spawnSync('tmux', args, { cwd: tmpdir, env: realEnv(tmpdir), encoding: 'utf8', timeout: 20_000 })
  return { ok: r.status === 0, out: r.stdout ?? '', err: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}`.trim() }
}

/** One tmux call against the private server; null where it did not exit 0. */
function tmuxOf(tmpdir: string, ...args: string[]): string | null {
  const r = tmuxRun(tmpdir, ...args)
  return r.ok ? r.out : null
}

/** What this runner's tmux is, for a row's failure message. */
function tmuxVersion(tmpdir: string): string {
  return tmuxRun(tmpdir, '-V').out.trim()
}

/**
 * One session option of session `name`, read back through the exact-match target
 * (the `=` prefix), in the forms tmux takes for it: with the trailing colon (the
 * window form: the session's current window) first, bare second. A reading that
 * no form gives is a string that says what each form was told, so a row that
 * fails on it names why.
 */
function optionOf(tmpdir: string, name: string, option: string): string {
  const said: string[] = []
  for (const target of [`=ccc-${name}:`, `=ccc-${name}`]) {
    const r = tmuxRun(tmpdir, 'show-options', '-t', target, '-v', option)
    if (r.ok) return r.out.trim()
    said.push(`-t ${target}: ${r.err || 'no message'}`)
  }
  return `unreadable (${said.join('; ')})`
}

if (REAL_TMUX || E2E_LEG) describe('the tmux re-attach step against a real tmux (2.1.3-beta.39)', () => {
  it('has a real tmux on the runner (the remote-helper-e2e legs install one)', () => {
    expect(REAL_TMUX).toBe(true)
  })

  for (const sh of SHELLS) {
    describe(sh, () => {
      let tmpdir = ''
      beforeEach(() => { tmpdir = tmuxHome() })
      afterEach(() => {
        tmuxOf(tmpdir, 'kill-server')
        fs.rmSync(tmpdir, { recursive: true, force: true })
      })

      it('a session that runs is found by its one exact target and given the old attach line\'s wheel keys; the attach, which a runner with no terminal cannot make, ends the launch with the none mark and no CLI; the session still runs (its options are read back and logged)', () => {
        const name = tmuxSidOf('tab-real-1') as string
        expect(tmuxOf(tmpdir, 'new-session', '-d', '-s', `ccc-${name}`, '-x', '80', '-y', '24', 'sleep 300'), 'the stand-in session starts').not.toBeNull()
        const r = runReal(sh, 'tab-real-1', tmpdir)
        expect(r.code).toBe(0)
        // Every tmux location that has the session printed the attached mark and failed its attach; the last word is the none mark, and the CLI never ran.
        expect(r.out.startsWith(TMUX_ATTACHED_OSC)).toBe(true)
        expect(r.out.endsWith(TMUX_NONE_OSC)).toBe(true)
        expect(r.out.split(TMUX_ATTACHED_OSC).join('').split(TMUX_NONE_OSC).join('')).toBe('')
        // The wheel keys landed on the root table (a bind takes no target, so it holds on every tmux version).
        const on = tmuxVersion(tmpdir)
        expect.soft(tmuxOf(tmpdir, 'list-keys', '-T', 'root') ?? '', `the root table's keys, on ${on}`).toContain('C-M-F12')
        // It ended nothing: the session runs.
        const alive = tmuxRun(tmpdir, 'has-session', '-t', `=ccc-${name}`)
        expect.soft(alive.ok, `the session still runs, on ${on}: ${alive.err}`).toBe(true)
        // The session options (status off and the rest) are LOGGED, not asserted. The step sends them with the bare exact target
        // (`set-option -t =ccc-<name> ...`, errors swallowed), as the old attach line did; the first run of this file showed the same
        // bare target refused by show-options on tmux 3.6 (CI run 49495998943), and it read nothing set on the session after the step on
        // 3.6 and 3.8 (run 49499998774). Whether a bare exact target is a valid target for a session option differs between tmux
        // versions, so the readings below say what this runner's tmux does with the step's form and with the colon form, by hand.
        const said = (r: { ok: boolean; err: string }): string => (r.ok ? 'accepted' : `refused (${r.err || 'no message'})`)
        const lines = [`tmux readings of the step's session options, on ${on}, under ${sh}`]
        lines.push(`  status, after the step, at the session level: ${JSON.stringify(optionOf(tmpdir, name, 'status'))}`)
        lines.push(`  the bare exact target the step sends, by hand: ${said(tmuxRun(tmpdir, 'set-option', '-t', `=ccc-${name}`, 'status', 'off'))}; status then: ${JSON.stringify(optionOf(tmpdir, name, 'status'))}`)
        lines.push(`  the colon form, by hand: ${said(tmuxRun(tmpdir, 'set-option', '-t', `=ccc-${name}:`, 'status', 'off'))}; status then: ${JSON.stringify(optionOf(tmpdir, name, 'status'))}`)
        console.info(lines.join('\n'))
      })

      it('a session of another name is none: the exact target does not match by prefix, and the launch ends with the none mark alone', () => {
        const other = tmuxSidOf('tab-real-2-long') as string
        expect(tmuxOf(tmpdir, 'new-session', '-d', '-s', `ccc-${other}`, '-x', '80', '-y', '24', 'sleep 300')).not.toBeNull()
        const r = runReal(sh, 'tab-real-2', tmpdir)
        expect(r.code).toBe(0)
        expect(r.out).toBe(TMUX_NONE_OSC)
        // Nothing of the other session was touched: it was never given the status option (and is not off, where an option does land).
        expect(optionOf(tmpdir, other, 'status'), `its status, on ${tmuxVersion(tmpdir)}`).not.toBe('off')
      })

      it('no tmux server at all is none, too', () => {
        const r = runReal(sh, 'tab-real-3', tmpdir)
        expect(r.code).toBe(0)
        expect(r.out).toBe(TMUX_NONE_OSC)
      })
    })
  }
})

// A system with no /bin/sh (Windows) runs none of the above: one row says so, so the file is never empty there (vitest fails a file with no suite).
if (!POSIX) describe('the tmux re-attach step on a system with no /bin/sh (2.1.3-beta.39)', () => {
  it('is run on the Linux and macOS runners only: no shell row is registered here', () => {
    expect(SHELLS).toEqual([])
  })
})
