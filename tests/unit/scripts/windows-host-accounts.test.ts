// HOST QUARANTINE: starts real processes (node running tests/live/windows-host-accounts.mjs, which starts the ssh program its hosts file names once per account and writes an askpass helper). [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The Windows host legs' sign-in step (tests/live/windows-host-accounts.mjs;
 * plan 2.1.3-beta.30, step L7.2), when its ssh program cannot be started.
 *
 * Node reports a program that cannot be started (ENOENT and the like) as an
 * 'error' event on the child, not as a throw. With no listener for it the
 * script crashed on the first account ("Unhandled 'error' event"), before it
 * wrote any reading, and the job's summary said only that the sign-in step
 * did not run to its end. It must instead record each account as one that
 * did not sign in, say why, keep its readings, and fail the step.
 *
 * Red before the fix: no accounts.json, and Node's unhandled 'error' crash
 * on standard error. Nothing here reaches a host: the hosts file names an
 * ssh program that does not exist, in a folder of this test's own.
 */
import { describe, it, expect, afterAll, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../../..')
const SCRIPT = join(ROOT, 'tests/live/windows-host-accounts.mjs')
const dir = mkdtempSync(join(tmpdir(), 'aicc-accounts-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** The child's environment: only what the script reads, and a PATH with node (and System32 on Windows). */
function childEnv(out: string): Record<string, string> {
  const sys = process.env.SystemRoot || 'C:\\Windows'
  const win = process.platform === 'win32'
  return {
    PATH: [dirname(process.execPath), ...(win ? [join(sys, 'System32')] : [])].join(delimiter),
    ...(win ? { SystemRoot: sys } : {}),
    RUNNER_TEMP: dir,
    REMOTE_HELPER_OUT: out,
    ACCOUNT_BIN: join(dir, 'bin'),
    ACCOUNT_VARIABLES: '{}',
    ACCOUNT_COMMANDS: '[]',
    ACCOUNT_REAL_CLAUDE: join(dir, 'claude.exe'),
    ACCOUNT_REAL_VERSION: '9.9.9',
  }
}

describe('windows-host-accounts.mjs when ssh cannot be started', () => {
  it('records each account as not signed in, with the reason, keeps its readings and fails the step, rather than crashing', () => {
    const out = join(dir, 'out')
    mkdirSync(out)
    const missing = join(dir, 'no-such-ssh-program.exe')
    const key = join(dir, 'key')
    writeFileSync(join(out, 'windows-hosts.json'), JSON.stringify({
      host: '127.0.0.1', port: 22, passwordPort: 2223, ssh: missing,
      accounts: [
        { role: 'standard', user: 'aicc-std', key, passwordFile: join(dir, 'pw') },
        { role: 'administrator', user: 'aicc-admin', key },
      ],
    }))
    const r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, env: childEnv(out), encoding: 'utf8', timeout: 60_000, windowsHide: true })
    expect(r.stderr).not.toMatch(/Unhandled 'error' event/)
    expect(existsSync(join(out, 'accounts.json')), `no readings were kept: ${r.stderr.slice(0, 400)}`).toBe(true)
    const got = JSON.parse(readFileSync(join(out, 'accounts.json'), 'utf8')) as { results: Record<string, { key?: { ssh: unknown; line: unknown; err?: string } }>; problems: string[] }
    for (const role of ['standard', 'administrator']) {
      expect(got.results[role]?.key?.line, role).toBeNull()
      expect(got.results[role]?.key?.err, role).toMatch(/ssh did not start: .*ENOENT/)
      expect(got.problems.some((p) => p.startsWith(`${role} (`) && p.includes('did not sign in by key') && p.includes('ssh did not start')), role).toBe(true)
    }
    expect(got.problems.some((p) => p.startsWith('the password port did not take')), 'the password port').toBe(true)
    expect(r.stdout).toMatch(/^::error::standard \(aicc-std\) did not sign in by key/m)
    expect(r.status).toBe(1)
  })
})
