// HOST QUARANTINE: starts real Windows PowerShell 5.1 (with this machine's own profile, and with a test script dot-sourced). [CI] only -- never run on the owner's machine.
// beta.32 lane L3, F8: the profile capture's command, run by
// the real Windows PowerShell 5.1, read back by the app's own reader. A script
// standing in for a profile prints before the block and after it, sets a
// value with a newline, an accent, an apostrophe, brackets and `$`, puts a
// folder in front of PATH and removes a variable: the difference is exactly
// that. Then the app's own run (captureProfileEnvironment) on this runner,
// with whatever profile it has, gives a whole reading; the F8 line says what
// it printed (sizes and counts, the names PowerShell itself changes; never a
// value). And a reading given no time is timed out. Windows only. Pure
// model of the same: login-env.test.ts.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, afterAll, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { PROFILE_READ_TIMED_OUT, captureProfileEnvironment, newProfileNonce, parseProfileEnvironment, profileCaptureCommand, profileChanges } from '../../../src/main/login-env'
import { isolatedProbeEnv } from '../../helpers/home-guard-core.mjs'

const BS = String.fromCharCode(92)
const SYSROOT = process.env.SystemRoot || process.env.SYSTEMROOT || `C:${BS}Windows`
const POWERSHELL = path.join(SYSROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const onWindows = process.platform === 'win32' && fs.existsSync(POWERSHELL)
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-login-env-ps-'))
afterAll(() => { fs.rmSync(ROOT, { recursive: true, force: true }) })

/** A made-up value, as a profile might set it. */
const MULTI = `line one\r\nline two O'Neil café [x] (y) 100% $notavar ${BS}trail${BS}`
const PREFIX = `C:${BS}ccc-profile-prefix`

describe.skipIf(!onWindows)('the profile capture on real Windows PowerShell 5.1', () => {
  it('a script standing in for a profile: text before and after, a value with a newline, PATH put in front, a variable removed', () => {
    const script = path.join(ROOT, "pro file O'k.ps1")
    // The value is built from character codes in the script, so no quoting in it is under test here but the capture's.
    // Bypass for this stand-in only (a runner may keep scripts off); the app's own run passes no policy, as a user's PowerShell.
    const codes = [...MULTI].map((c) => c.codePointAt(0)).join(',')
    // Each cmdlet is named with its module: a bare name sends Windows PowerShell 5.1 through every module of the runner first.
    fs.writeFileSync(script, [
      `Microsoft.PowerShell.Utility${BS}Write-Host 'Loading personal profile...'`,
      `$env:CCC_T_MULTI = -join ([int[]](${codes}) | ForEach-Object { [char]$_ })`,
      `$env:Path = '${PREFIX};' + $env:Path`,
      `Microsoft.PowerShell.Management${BS}Remove-Item Env:CCC_T_GONE`,
      "[Console]::Out.Write('noise before the block')",
    ].join('\r\n'), 'utf8')
    const env = { ...isolatedProbeEnv(path.join(ROOT, 'home')), CCC_T_GONE: 'x' }
    const nonce = newProfileNonce()
    const command = `. '${script.replace(/'/g, "''")}'; ${profileCaptureCommand(nonce)}; [Console]::Out.Write('noise after the block')`
    const r = spawnSync(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { env, encoding: 'utf8', timeout: 60_000, windowsHide: true, cwd: ROOT })
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toContain('noise after the block')
    const after = parseProfileEnvironment(r.stdout, nonce)
    expect(after, r.stdout.slice(0, 400)).not.toBeNull()
    const changes = profileChanges(env, after!)
    const byName = new Map(changes.map((c) => [c.upper, c.value]))
    expect(byName.get('CCC_T_MULTI')).toBe(MULTI)
    expect(byName.get('CCC_T_GONE')).toBeNull()
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH')!
    expect(byName.get('PATH')).toBe(`${PREFIX};${env[pathKey as keyof typeof env]}`)
    const others = changes.filter((c) => !['CCC_T_MULTI', 'CCC_T_GONE', 'PATH'].includes(c.upper)).map((c) => c.name)
    // What Windows PowerShell changes by itself besides PSModulePath and its
    // processor architecture (left out of every difference): reported, not
    // assumed. This start's environment is the test's small one, so names
    // Node itself adds to a child's (USERNAME, USERDOMAIN, LOGONSERVER) show
    // here; the app passes its own whole environment, which has them.
    expect(changes.map((c) => c.upper)).not.toContain('PROCESSOR_ARCHITECTURE')
    console.log(`F8 script: stdout ${Buffer.byteLength(r.stdout)} bytes, ${after!.size} variables in the block, ${changes.length} changed, besides the script's own: ${others.length} [${others.join(', ')}]`)
  }, 90_000)

  it('the app\'s own run on this runner (its own profile, if any): a whole reading, and a count', async () => {
    const env = isolatedProbeEnv(path.join(ROOT, 'home2'))
    const got = await captureProfileEnvironment(env, 30_000)
    expect(got.ok, got.ok ? '' : got.why).toBe(true)
    if (!got.ok) return
    const changes = profileChanges(got.startedWith, got.after)
    // The processor architecture an Arm runner gives PowerShell is never the
    // profile's (the first run's F8 line on windows-11-arm listed it).
    expect(changes.map((c) => c.upper)).not.toContain('PROCESSOR_ARCHITECTURE')
    console.log(`F8 runner, PowerShell's architecture: ${got.after.get('PROCESSOR_ARCHITECTURE')?.value ?? 'none'}; started with: ${got.startedWith.PROCESSOR_ARCHITECTURE ?? 'none'}`)
    const documents = spawnSync(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "[Environment]::GetFolderPath('MyDocuments')"], { env, encoding: 'utf8', timeout: 60_000, windowsHide: true }).stdout.trim()
    const files = [path.join(path.dirname(POWERSHELL), 'profile.ps1'), path.join(path.dirname(POWERSHELL), 'Microsoft.PowerShell_profile.ps1'), path.join(documents, 'WindowsPowerShell', 'profile.ps1'), path.join(documents, 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1')]
    console.log(`F8 runner: ${files.filter((f) => fs.existsSync(f)).length} profile files, ${got.after.size} variables in the block, ${changes.length} changed [${changes.map((c) => c.name).join(', ')}]`)
  }, 60_000)

  it('no time to answer: timed out, never a throw', async () => {
    expect(await captureProfileEnvironment(isolatedProbeEnv(path.join(ROOT, 'home3')), 1)).toEqual({ ok: false, why: PROFILE_READ_TIMED_OUT })
  }, 30_000)
})
