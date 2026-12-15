// HOST QUARANTINE: starts real processes (/bin/sh, bash, dash and zsh where present) running the tmux re-attach step against a stand-in tmux, in a temporary home. [CI] only -- never run on the owner's machine.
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
 * - No session (has-session fails): nothing is attached to, no mark is
 *   printed, and the CLI starts with its arguments whole (the name is the
 *   step's own argument and is gone from them).
 * - An attach that fails: the launch falls through to the CLI (fail-open toward
 *   running, as the old attach line did), after the mark.
 * - A name the gate made from an awkward id reaches tmux as one literal
 *   target and runs nothing.
 *
 * Each run has only HOME, PATH and the stand-in's two answers (nothing of this
 * process's own environment). All of it is skipped where there is no /bin/sh
 * (Windows).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { TMUX_ATTACHED_OSC, tmuxSidOf } from '../../../src/main/remote-helper/tmux-reattach'
import { remoteLaunchSpec } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const SHELLS = POSIX ? ['/bin/sh', '/bin/bash', '/bin/dash', '/bin/zsh', '/usr/bin/zsh'].filter((s) => fs.existsSync(s)) : []

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}

/** A CLI that prints each of its arguments in <>. */
const ALL = 'printf "<%s>" "$@"; echo'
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

describe.skipIf(!POSIX)('the tmux re-attach step on real shells (2.1.3-beta.39)', () => {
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

      it('no session: nothing is attached to, no mark, and the CLI starts with its arguments whole', () => {
        const r = run(sh, 'tab-1', { has: 1, attach: 0 })
        expect(r.code).toBe(0)
        expect(r.out).toBe(PRINTED)
        expect(r.calls).toContain('has-session -t =ccc-tab-1')
        expect(r.calls.some((c) => c.startsWith('attach'))).toBe(false)
      })

      it('an attach that fails falls through to the CLI, after the mark', () => {
        const r = run(sh, 'tab-1', { has: 0, attach: 1 })
        expect(r.code).toBe(0)
        expect(r.out).toBe(`${TMUX_ATTACHED_OSC}${PRINTED}`)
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
