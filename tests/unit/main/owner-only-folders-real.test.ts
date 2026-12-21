// P3.10 round 4 (P2): the real rights secureFoldersWindows leaves. In a temp
// folder whose rights let Everyone in (inherited by what is made inside it),
// a folder already there and a folder made by the call itself both end with
// exactly the user and SYSTEM, full control, inherited by what is inside,
// inheritance from above off, the user the owner (read with icacls /save,
// every entry's SID in full as Windows parses the SDDL, which writes some
// accounts as an abbreviation such as LA, and with Windows PowerShell). A
// link is refused and its target left as it was; a folder below a refused
// one is not made. Round 5 (G1, G2): folders
// with any Unicode name make the same round trip; a name ending in a dot is
// refused and nothing is made for it. Under Constrained Language Mode, where
// the script gives no read, the rule's fallback with Windows' own programs
// leaves the same rights, and refuses a link the same way -- also when the
// module path this process has names, first, a Microsoft.PowerShell.Security
// Windows PowerShell cannot load (as PowerShell 7 leaves it for every program
// it starts, CI's test step included). By either route, a folder already
// there that another account owns (SYSTEM stands in for one: only an
// administrator's elevated process can give a folder away, so those cases
// skip without one) is refused and left exactly as it was, while one the
// Administrators group owns (what an elevated process makes) is taken in place.
// 2.1.1-beta.3 (O6): under a parent whose rights give this user Modify alone
// (a second drive's root), a folder made there and one the rule makes both
// pass, by either route, and are left exactly the user and SYSTEM, owned by
// the user (a process that is not elevated only, as the app runs).
// 2.1.1-beta.3: the read-only owner-only check (readOwnerOnlyFoldersWindows)
// reads a folder the rule made as owner-only, by either route, and a folder
// that inherits from above or has another account's entry of its own as not,
// writing nothing; a file copied into a folder the rule made has only that
// folder's rights.
//
// HOST QUARANTINE: this suite writes a temp directory, changes rights on it
// and starts processes (Windows PowerShell and icacls). It runs in CI and on
// the VM, never on the owner's workstation.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  secureFoldersWindows, secureSignInFoldersWindows, secureOwnerOnlyFolders, runWindowsPowerShell, nativeOwnerOnlyTools,
  readOwnerOnlyFoldersWindows, OWNER_ONLY_INSIDE_SCRIPT, OWNER_ONLY_DIRS_ENV, OWNER_ONLY_SKIP_ENV, OWNER_ONLY_SHARED_ENV, ownerFromSddl,
} from '../../../src/main/owner-only-folders'
import type { PowerShellRunner } from '../../../src/main/owner-only-folders'

const IS_WIN = process.platform === 'win32'
const PREFIX = 'ccc-owner-only-real-'
const SYSROOT = process.env.SystemRoot || 'C:\\Windows'
const ICACLS = path.join(SYSROOT, 'System32', 'icacls.exe')
const made: string[] = []
const links: string[] = []

afterAll(() => {
  for (const l of links.splice(0)) { try { fs.rmdirSync(l) } catch { try { fs.unlinkSync(l) } catch { /* gone */ } } }
  // TEST CLEANUP GUARD: only this suite's own folders, by their prefix and parent.
  const tmpReal = fs.realpathSync.native(os.tmpdir())
  for (const d of made.splice(0)) {
    if (path.basename(d).startsWith(PREFIX) && path.dirname(d) === tmpReal) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  }
})

/** The DACL as SDDL, from icacls /save (SIDs, never localized names). */
function sddl(dir: string, scratch: string): string {
  const out = path.join(scratch, `acl-${Math.random().toString(16).slice(2)}.txt`)
  execFileSync(ICACLS, [dir, '/save', out], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
  const text = fs.readFileSync(out).toString('utf16le')
  fs.unlinkSync(out)
  return text.split(/\r?\n/)[1] ?? ''
}

/**
 * beta.34 (FL2): this worker's first Windows PowerShell starts and its first icacls, made here before any test, timed.
 * In CI they come in the unit step's opening burst, beside the files that start the most processes (the picker's
 * PowerShell file, the installer file), and the file's first test paid them: on windows-2025 it took 4.0 to 12.9 s in
 * 18 of the 20 runs before 2026-12-11 that ran it (median 5.4 s), and ran out its 30 s in the other two (runs
 * 48639817081 and 48680785804), while each later test of the file, the same rule and reads made warm, took 0.2 to 4.6 s
 * in those two jobs (windows-11-arm, whose bound is 120 s: 6.1 to 18.3 s for it). The rule bounds one Windows
 * PowerShell call at 30 s (owner-only-folders.ts POWERSHELL_TIMEOUT_MS): a cold start that takes most of that is within
 * its contract, but not within a test that makes six such calls in 30 s. So the cold start is made here, under the
 * rule's own bounds for what it runs (two Windows PowerShell calls and one icacls, 30 s each), and its times are
 * printed, so a run says what it cost; the first test then runs warm, in its own bound.
 */
const WARM_UP_MS = 3 * 30_000
/**
 * beta.35 (CXSB round 6, NIT 2): the room each case has. A case here makes up to six real Windows PowerShell calls with
 * the rule, and the rule bounds each call at 30 s. On a slow runner those calls can each end inside their own bound and
 * still add up past the 30 s a case gets by default (120 s on windows-11-arm): CI run 48680785804 (windows-2025) ended
 * this file's first case at 30000 ms on a slow start (TestTimeoutError), the precedent for giving the cases room. So a
 * case may take 150 s, as the realm isolation suite gives its cases that prepare folders with this rule (its
 * REAL_RULE_BUDGET). Every case here asks the rule directly (secureFoldersWindows, the Constrained Language route or
 * secureOwnerOnlyFolders), and each such ask is one Windows PowerShell call that is never asked again: a call ended at
 * its own 30 s bound still answers `unread`/`timedOut` and fails its case on its assertion, whatever this budget. The
 * ask-again belongs to the callers (the account folders' prepare, the hook folders' prepare, the scripts folders'
 * check), whose own tests cover it; and the cold start belongs to the warm-up above. The budget measures the runner,
 * not the code; this suite is host-quarantined and runs only in CI and on the VM.
 */
const REAL_RIGHTS_BUDGET = 150_000
vi.setConfig({ testTimeout: REAL_RIGHTS_BUDGET })
beforeAll(async () => {
  if (!IS_WIN) return
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
  made.push(top)
  const warm = path.join(top, 'warm')
  const t0 = performance.now()
  const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
  const t1 = performance.now()
  const out = await secureFoldersWindows([warm])
  const t2 = performance.now()
  // The call must have worked, not only made the folder the read below needs: a failure detail with the folder made
  // would be absorbed under this bound, and the first test would then run on a rule that had not.
  expect(out.map((r) => [r.ok, r.detail]), 'the rule\'s first call, on a new folder').toEqual([[true, 'owner-only']])
  sddl(warm, top)
  const t3 = performance.now()
  console.log(`[owner-only-real] warm-up: Windows PowerShell's first start ${Math.round(t1 - t0)} ms (${/^S-1-/.test(user) ? 'a SID' : 'no SID'}), the rule's first call ${Math.round(t2 - t1)} ms (${out.map((r) => r.detail).join(', ')}), icacls /save ${Math.round(t3 - t2)} ms`)
}, WARM_UP_MS)

/** Each entry of an SDDL DACL as `type|flags|mask|SID`, the SID in full.
 *  SDDL writes some accounts as a two-letter abbreviation (SY for SYSTEM; LA
 *  for the built-in Administrator, the account CI runs as), so Windows
 *  itself parses the SDDL (RawSecurityDescriptor) and each SID is compared
 *  whole, as the product compares them. Sorted. */
async function acesBySid(sddlText: string): Promise<string[]> {
  return (await acesBySidAll([sddlText]))[0]
}
/** acesBySid for several SDDLs in ONE Windows PowerShell start, in order.
 *  The type's own constructor, not New-Object: on the windows-11-arm CI
 *  runner each start that named a cmdlet by its bare name, which Windows
 *  PowerShell has to look up, cost about 20 s (from 2.1.3-beta.30, plan step
 *  L10.7: run 47528301969, where round 5 below, one start per folder, ran
 *  past 300 s; 2.1 s in run 47530801883). SDDL holds no `|`, so it
 *  separates them. */
async function acesBySidAll(sddlTexts: string[]): Promise<string[][]> {
  if (sddlTexts.some((s) => s.includes('|'))) throw new Error('an SDDL with | in it')
  const out = await runWindowsPowerShell([
    "$ErrorActionPreference = 'Stop'",
    "foreach ($s in $env:CCC_T_SDDLS.Split('|')) {",
    '  $d = [Security.AccessControl.RawSecurityDescriptor]::new($s)',
    "  '[' + (@($d.DiscretionaryAcl | ForEach-Object { '{0}|{1}|{2}|{3}' -f [int]$_.AceType, [int]$_.AceFlags, [int]$_.AccessMask, $_.SecurityIdentifier.Value }) -join ',') + ']'",
    '}',
  ].join('\n'), { CCC_T_SDDLS: sddlTexts.join('|') })
  const lines = out.split(/\r?\n/).filter((l) => l.startsWith('['))
  if (lines.length !== sddlTexts.length) throw new Error(`${sddlTexts.length} SDDLs, ${lines.length} reads: ${out}`)
  return lines.map((l) => l.trim().slice(1, -1).split(',').filter(Boolean).sort())
}
/** An allow entry (type 0), inherited by folders and files inside (flags 3),
 *  full control (FA, 0x1F01FF), for `sid`. */
const fullFor = (sid: string) => `0|3|2032127|${sid}`
const SYSTEM_SID = 'S-1-5-18'
const ADMINISTRATORS_SID = 'S-1-5-32-544'

/** Gives `dir` to `sid` (icacls /setowner, which needs the right to restore
 *  files that an administrator's elevated process has); false when this
 *  process cannot. */
function giveTo(dir: string, sid: string): boolean {
  try {
    execFileSync(ICACLS, [dir, '/setowner', `*${sid}`], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    return true
  } catch { return false }
}
/** A folder's owner by SID, read with Windows PowerShell. */
async function ownerOf(dir: string): Promise<string> {
  return (await runWindowsPowerShell('[IO.Directory]::GetAccessControl($env:CCC_T_DIR, [Security.AccessControl.AccessControlSections]::Owner).GetOwner([Security.Principal.SecurityIdentifier]).Value', { CCC_T_DIR: dir })).trim()
}

/** A folder already there that SYSTEM owns, inside a temp folder that lets
 *  Everyone in (so the rule could take it over if it would), and one the
 *  Administrators group owns; null when this process cannot give a folder
 *  away. */
function foldersOwnedByOthers(): { top: string; scratch: string; theirs: string; admins: string } | null {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
  made.push(top)
  const scratch = path.join(top, 'scratch')
  fs.mkdirSync(scratch)
  execFileSync(ICACLS, [top, '/grant', '*S-1-1-0:(OI)(CI)F'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
  const theirs = path.join(top, 'theirs')
  const admins = path.join(top, 'admins')
  fs.mkdirSync(theirs)
  fs.mkdirSync(admins)
  if (!giveTo(theirs, SYSTEM_SID) || !giveTo(admins, ADMINISTRATORS_SID)) return null
  return { top, scratch, theirs, admins }
}
const NEEDS_ELEVATION = 'giving a folder to another account needs an administrator\'s elevated process'

/** By `route`: the SYSTEM folder refused and left exactly as it was, nothing
 *  made in it; the Administrators group's taken in place. */
async function refusesTheirsTakesAdmins(f: NonNullable<ReturnType<typeof foldersOwnedByOthers>>, route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>): Promise<void> {
  // Control: each folder is the account's it was given to.
  expect(await ownerOf(f.theirs)).toBe(SYSTEM_SID)
  expect(await ownerOf(f.admins)).toBe(ADMINISTRATORS_SID)
  const before = sddl(f.theirs, f.scratch)
  expect(before).toMatch(/S-1-1-0|WD/)
  const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
  const out = await route([f.theirs, path.join(f.theirs, 'inside')])
  expect(out.map((r) => [r.ok, r.detail, r.unread])).toEqual([[false, 'its owner is not this user', undefined], [false, 'its parent was refused', undefined]])
  expect(await ownerOf(f.theirs)).toBe(SYSTEM_SID)
  expect(sddl(f.theirs, f.scratch)).toBe(before)
  expect(fs.existsSync(path.join(f.theirs, 'inside'))).toBe(false)
  const taken = await route([f.admins])
  expect(taken.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only']])
  expect(await ownerOf(f.admins)).toBe(user)
  expect(await acesBySid(sddl(f.admins, f.scratch))).toEqual([fullFor(user), fullFor(SYSTEM_SID)].sort())
}

describe.runIf(IS_WIN)('secureFoldersWindows: the real rights it leaves (P3.10 round 4)', () => {
  it('a folder already there and one it makes: exactly the user and SYSTEM, inheritance off, owned by the user', async () => {
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const scratch = path.join(top, 'scratch')
    fs.mkdirSync(scratch)
    // Everyone in, for everything made inside.
    execFileSync(ICACLS, [top, '/grant', '*S-1-1-0:(OI)(CI)F'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    const existing = path.join(top, 'existing')
    fs.mkdirSync(existing)
    expect(sddl(existing, scratch)).toMatch(/S-1-1-0|WD/)
    const fresh = path.join(existing, 'fresh')
    const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
    expect(user).toMatch(/^S-1-/)

    const out = await secureFoldersWindows([existing, fresh])
    expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only'], [true, 'owner-only']])
    expect(fs.existsSync(fresh)).toBe(true)
    for (const d of [existing, fresh]) {
      const s = sddl(d, scratch)
      expect(s.startsWith('D:P'), s).toBe(true)
      expect(await acesBySid(s), s).toEqual([fullFor(user), fullFor(SYSTEM_SID)].sort())
      const owner = (await runWindowsPowerShell('[IO.Directory]::GetAccessControl($env:CCC_T_DIR, [Security.AccessControl.AccessControlSections]::Owner).GetOwner([Security.Principal.SecurityIdentifier]).Value', { CCC_T_DIR: d })).trim()
      expect(owner).toBe(user)
    }
  })

  it('a link is refused and its target left as it was; a folder below a refused one is not made', async () => {
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const scratch = path.join(top, 'scratch')
    fs.mkdirSync(scratch)
    execFileSync(ICACLS, [top, '/grant', '*S-1-1-0:(OI)(CI)F'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    const target = path.join(top, 'target')
    fs.mkdirSync(target)
    const before = sddl(target, scratch)
    const link = path.join(top, 'link')
    fs.symlinkSync(target, link, 'junction')
    links.push(link)
    const out = await secureFoldersWindows([link, path.join(link, 'child')])
    expect(out.map((r) => r.ok)).toEqual([false, false])
    expect(sddl(target, scratch)).toBe(before)
    expect(fs.existsSync(path.join(target, 'child'))).toBe(false)
  })

  it('round 5: folders with any Unicode name come back exactly, owner-only; a name ending in a dot is refused and nothing is made', async () => {
    const U = (c: number) => String.fromCharCode(c)
    const names = [
      'caf' + U(0xe9), U(0x4e2d) + U(0x6587), String.fromCodePoint(0x1f600),
      U(0x2018) + 'x' + U(0x2019), U(0x201a) + 'x' + U(0x201b), U(0x201c) + 'x' + U(0x201d), U(0x201e) + 'x',
      'nel' + U(0x85) + 'next', 'ls' + U(0x2028) + 'next', "o'brien", 'a b  c', 'w[ab]{0}', 'p%x%#h~t!b',
      // Gate 3 (spec item 1, F1): the rest of the round-5 verifier's ASCII set,
      // each a literal name PowerShell would otherwise read as code.
      'sem;i', 'dollar$pwd$HOME', 'sub$(x)', 'tick`n', 'amp&(x)', "'+(x)+'", 'rng[a-z]x', 'at@(x)', '-Recurse',
    ]
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const scratch = path.join(top, 'scratch')
    fs.mkdirSync(scratch)
    const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
    const dirs = names.map((n) => path.join(top, n))
    const out = await secureFoldersWindows(dirs)
    expect(out.map((r) => [r.dir, r.ok, r.detail])).toEqual(dirs.map((d) => [d, true, 'owner-only']))
    for (const d of dirs) expect(fs.statSync(d).isDirectory(), d).toBe(true)
    // Every folder's rights read in one Windows PowerShell start (acesBySidAll).
    const read = dirs.map((d) => sddl(d, scratch))
    const aces = await acesBySidAll(read)
    dirs.forEach((d, i) => {
      expect(read[i].startsWith('D:P'), d).toBe(true)
      expect(aces[i], `${d}: ${read[i]}`).toEqual([fullFor(user), fullFor(SYSTEM_SID)].sort())
    })
    const dotted = await secureFoldersWindows([path.join(top, 'sub.')])
    expect(dotted.map((r) => r.ok)).toEqual([false])
    expect(fs.existsSync(path.join(top, 'sub'))).toBe(false)
  })

  it('a folder already there that another account owns is refused and left exactly as it was, nothing made in it; one the Administrators group owns is taken in place', async (ctx) => {
    const f = foldersOwnedByOthers()
    if (!f) return ctx.skip(NEEDS_ELEVATION)
    await refusesTheirsTakesAdmins(f, (dirs) => secureFoldersWindows(dirs))
  })

  it('the SDDL read gives each account its full SID, the built-in Administrator\'s abbreviation (LA) included', async () => {
    const aces = await acesBySid('D:PAI(A;OICI;FA;;;LA)(A;OICI;FA;;;SY)')
    expect(aces).toHaveLength(2)
    expect(aces).toContain(fullFor(SYSTEM_SID))
    expect(aces.find((a) => a !== fullFor(SYSTEM_SID))).toMatch(/^0\|3\|2032127\|S-1-5-21-\d+-\d+-\d+-500$/)
  })
})

/** Windows PowerShell restricted to Constrained Language Mode, as AppLocker
 *  or WDAC script enforcement leaves it: what the rule's own calls get. */
const constrained: PowerShellRunner = (script, env) =>
  runWindowsPowerShell("$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'\n" + script, env)

describe.runIf(IS_WIN)('secureFoldersWindows under Constrained Language Mode: the same real rights, with Windows\' own programs', () => {
  it('the script alone gives no read there (what the rule falls back from)', async () => {
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const out = await secureFoldersWindows([path.join(top, 'x')], constrained, null)
    expect(out.map((r) => [r.ok, r.unread])).toEqual([[false, true]])
  })

  it('a folder already there (another account\'s entries, a deny, inherited rights) and one it makes: exactly the user and SYSTEM, inheritance off, owned by the user', async () => {
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const scratch = path.join(top, 'scratch')
    fs.mkdirSync(scratch)
    execFileSync(ICACLS, [top, '/grant', '*S-1-1-0:(OI)(CI)F'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    const existing = path.join(top, 'existing')
    fs.mkdirSync(existing)
    execFileSync(ICACLS, [existing, '/grant', '*S-1-5-32-545:(R)', '/deny', '*S-1-5-32-546:(W)'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    const fresh = path.join(existing, 'fresh')
    const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()

    const out = await secureFoldersWindows([existing, fresh], constrained, nativeOwnerOnlyTools)
    expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only'], [true, 'owner-only']])
    for (const d of [existing, fresh]) {
      const s = sddl(d, scratch)
      expect(s.startsWith('D:P'), s).toBe(true)
      expect(await acesBySid(s), s).toEqual([fullFor(user), fullFor(SYSTEM_SID)].sort())
      const owner = (await runWindowsPowerShell('[IO.Directory]::GetAccessControl($env:CCC_T_DIR, [Security.AccessControl.AccessControlSections]::Owner).GetOwner([Security.Principal.SecurityIdentifier]).Value', { CCC_T_DIR: d })).trim()
      expect(owner).toBe(user)
    }
  })

  it('a folder already there that another account owns is refused and left exactly as it was, nothing made in it; one the Administrators group owns is taken in place', async (ctx) => {
    const f = foldersOwnedByOthers()
    if (!f) return ctx.skip(NEEDS_ELEVATION)
    await refusesTheirsTakesAdmins(f, (dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools))
  })

  it('a link is refused and its target left as it was; a folder below it is not made', async () => {
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const scratch = path.join(top, 'scratch')
    fs.mkdirSync(scratch)
    const target = path.join(top, 'target')
    fs.mkdirSync(target)
    const before = sddl(target, scratch)
    const link = path.join(top, 'link')
    fs.symlinkSync(target, link, 'junction')
    links.push(link)
    const out = await secureFoldersWindows([link, path.join(link, 'child')], constrained, nativeOwnerOnlyTools)
    expect(out.map((r) => [r.ok, r.detail])).toEqual([[false, 'a link'], [false, 'its parent was refused']])
    expect(sddl(target, scratch)).toBe(before)
    expect(fs.existsSync(path.join(target, 'child'))).toBe(false)
  })

  it('with a Microsoft.PowerShell.Security that cannot load first in this process\'s module path: the same rights for a folder already there and one it makes, and a link refused', async () => {
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const scratch = path.join(top, 'scratch')
    fs.mkdirSync(scratch)
    // A module folder whose Microsoft.PowerShell.Security names a library that is not there.
    const modules = path.join(top, 'modules')
    fs.mkdirSync(path.join(modules, 'Microsoft.PowerShell.Security'), { recursive: true })
    fs.writeFileSync(path.join(modules, 'Microsoft.PowerShell.Security', 'Microsoft.PowerShell.Security.psd1'),
      "@{\r\n  ModuleVersion = '99.0.0'\r\n  RootModule = 'missing-on-purpose.dll'\r\n  CmdletsToExport = @('Get-Acl', 'Set-Acl')\r\n}\r\n")
    const saved = { modules: process.env.PSModulePath, cache: process.env.PSModuleAnalysisCachePath }
    const broken = `${modules};${saved.modules ?? ''}`
    // What Windows PowerShell learns of the modules it looks at stays in this folder.
    const cache = path.join(top, 'module-analysis-cache')
    // Control: a Windows PowerShell handed that module path itself cannot load
    // Get-Acl. Every spelling of the two names is replaced: a test worker's
    // environment can spell them otherwise (PSMODULEPATH), and a child handed
    // two keeps the first in sort order, which would be the inherited one.
    const controlEnv: Record<string, string | undefined> = {}
    for (const [k, v] of Object.entries(process.env)) {
      if (!['PSMODULEPATH', 'PSMODULEANALYSISCACHEPATH'].includes(k.toUpperCase())) controlEnv[k] = v
    }
    controlEnv.PSModulePath = broken
    controlEnv.PSModuleAnalysisCachePath = cache
    let controlRefused = false
    try {
      execFileSync(path.join(SYSROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; $null = Get-Acl -LiteralPath $env:SystemRoot"],
        { stdio: 'ignore', windowsHide: true, timeout: 60_000, env: controlEnv })
    } catch { controlRefused = true }
    expect(controlRefused).toBe(true)

    const existing = path.join(top, 'existing')
    fs.mkdirSync(existing)
    execFileSync(ICACLS, [existing, '/grant', '*S-1-5-32-545:(R)'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    const fresh = path.join(existing, 'fresh')
    const target = path.join(top, 'target')
    fs.mkdirSync(target)
    const before = sddl(target, scratch)
    const link = path.join(top, 'link')
    fs.symlinkSync(target, link, 'junction')
    links.push(link)
    const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()

    process.env.PSModulePath = broken
    process.env.PSModuleAnalysisCachePath = cache
    let out: Awaited<ReturnType<typeof secureFoldersWindows>>
    let linked: Awaited<ReturnType<typeof secureFoldersWindows>>
    try {
      out = await secureFoldersWindows([existing, fresh], constrained, nativeOwnerOnlyTools)
      linked = await secureFoldersWindows([link, path.join(link, 'child')], constrained, nativeOwnerOnlyTools)
    } finally {
      if (saved.modules === undefined) delete process.env.PSModulePath
      else process.env.PSModulePath = saved.modules
      if (saved.cache === undefined) delete process.env.PSModuleAnalysisCachePath
      else process.env.PSModuleAnalysisCachePath = saved.cache
    }
    expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only'], [true, 'owner-only']])
    for (const d of [existing, fresh]) {
      const s = sddl(d, scratch)
      expect(s.startsWith('D:P'), s).toBe(true)
      expect(await acesBySid(s), s).toEqual([fullFor(user), fullFor(SYSTEM_SID)].sort())
    }
    expect(linked.map((r) => [r.ok, r.detail])).toEqual([[false, 'a link'], [false, 'its parent was refused']])
    expect(sddl(target, scratch)).toBe(before)
    expect(fs.existsSync(path.join(target, 'child'))).toBe(false)
  })
})

// What is already directly inside an account sign-in folder made owner-only
// in place (secureSignInFoldersWindows, or the rule asked for what is inside)
// gets exactly the folder's rights, by either route: every file and folder
// directly inside it is left with only the user's and SYSTEM's entries,
// inherited from the folder -- an entry of another account's own included,
// one with inheritance off, and one SYSTEM owns -- and the folder passes.
// Nothing deeper is read or reset: an entry there whose rights are all
// inherited takes the folder's rights as Windows passes them on with the
// write of the rights alone (this user may change its rights), and one with
// an entry of its own keeps it. A junction inside is not followed: what it
// points to keeps its rights. A sign-in file another account owns (LOCAL
// SERVICE stands in for one) refuses the folder and keeps its own entries;
// any other file or folder another account owns is made this user's, takes
// the folder's rights and is counted, and the folder passes. A sign-in file
// that is a link to a file refuses the folder; any other link this user or
// the Administrators group owns is passed over, and one another account owns
// refuses the folder; what each points to keeps its rights. The home
// mirror's link to one of the user's own files (a file with two names) is
// never reset: named as shared, it is left out and the user's file keeps its
// own entries. Every other caller of the rule (secureOwnerOnlyFolders) gets
// the folders' own rights only: what another folder inside holds keeps its
// rights exactly.
/** An inherited allow entry, full control, for `sid` (the inherited flag, 0x10, set; whether it is passed on to what
 *  is below -- 0x3, which icacls /reset leaves on a file's entries and Windows' own write does not -- not compared:
 *  a file has nothing below it). */
const inheritedFull = (sid: string) => `0|I|2032127|${sid}`
/** acesBySid's entries with their flags read as inherited (I) or not (-). */
const asInherited = (aces: string[]): string[] => aces.map((a) => { const [t, f, m, sid] = a.split('|'); return `${t}|${Number(f) & 16 ? 'I' : '-'}|${m}|${sid}` }).sort()
/** A file's or folder's owner by SID, read with Windows PowerShell. */
async function ownerOfEntry(p: string): Promise<string> {
  return (await runWindowsPowerShell("$s = if ([IO.Directory]::Exists($env:CCC_T_P)) { [IO.Directory]::GetAccessControl($env:CCC_T_P, 'Owner') } else { [IO.File]::GetAccessControl($env:CCC_T_P, 'Owner') }; $s.GetOwner([Security.Principal.SecurityIdentifier]).Value", { CCC_T_P: p })).trim()
}
const grant = (p: string, ...args: string[]) => execFileSync(ICACLS, [p, ...args], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })

/** A folder (inside a temp folder that lets Everyone in) holding what an earlier run may have left: a file inheriting
 *  Everyone; one with an entry of its own for the Users group; one with inheritance off and its own entries (Everyone
 *  among them); a folder two deep with a file with an entry of its own and a file inheriting Everyone; and a junction
 *  to a folder outside it. */
function folderWithInside() {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
  made.push(top)
  const scratch = path.join(top, 'scratch')
  fs.mkdirSync(scratch)
  grant(top, '/grant', '*S-1-1-0:(OI)(CI)F')
  const home = path.join(top, 'home')
  fs.mkdirSync(path.join(home, 'sub', 'deep'), { recursive: true })
  for (const f of ['a.json', 'b.json', 'c.json', path.join('sub', 'deep', 'd.json'), path.join('sub', 'deep', 'e.json')]) fs.writeFileSync(path.join(home, f), '{}')
  grant(path.join(home, 'b.json'), '/grant', '*S-1-5-32-545:(R)')
  grant(path.join(home, 'c.json'), '/inheritance:d')
  grant(path.join(home, 'c.json'), '/grant', '*S-1-5-32-545:(R)')
  grant(path.join(home, 'sub', 'deep', 'd.json'), '/grant', '*S-1-5-32-545:(R)')
  const target = path.join(top, 'target')
  fs.mkdirSync(target)
  fs.writeFileSync(path.join(target, 't.json'), '{}')
  grant(path.join(target, 't.json'), '/grant', '*S-1-5-32-545:(R)')
  const link = path.join(home, 'link')
  fs.symlinkSync(target, link, 'junction')
  links.push(link)
  return { top, scratch, home, target }
}

async function insideTakesTheFolderRights(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>): Promise<void> {
  const f = folderWithInside()
  const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
  const deep = path.join('sub', 'deep')
  // Control: each of them lets another account in before.
  for (const e of ['a.json', 'b.json', 'c.json', path.join(deep, 'd.json'), path.join(deep, 'e.json')]) expect(sddl(path.join(f.home, e), f.scratch), e).toMatch(/S-1-1-0|WD|BU|S-1-5-32-545/)
  const before = [sddl(f.target, f.scratch), sddl(path.join(f.target, 't.json'), f.scratch)]
  const out = await route([f.home])
  expect(out.map((r) => [r.ok, r.detail, r.takenOver])).toEqual([[true, 'owner-only', undefined]])
  // Directly inside, and two deep where every entry was inherited: only the folder's rights, inherited.
  for (const e of ['a.json', 'b.json', 'c.json', path.join(deep, 'e.json')]) {
    const s = sddl(path.join(f.home, e), f.scratch)
    expect(s.startsWith('D:AI'), `${e}: ${s}`).toBe(true)
    expect(asInherited(await acesBySid(s)), `${e}: ${s}`).toEqual([inheritedFull(user), inheritedFull(SYSTEM_SID)].sort())
    expect([user, ADMINISTRATORS_SID], e).toContain(await ownerOfEntry(path.join(f.home, e)))
  }
  // A folder's entries are passed on to what is inside it too (0x13).
  for (const d of ['sub', deep]) expect(await acesBySid(sddl(path.join(f.home, d), f.scratch)), d).toEqual([`0|19|2032127|${user}`, `0|19|2032127|${SYSTEM_SID}`].sort())
  // Two deep, an entry of its own: never read or reset, so it keeps it beside the folder's inherited rights.
  const d = asInherited(await acesBySid(sddl(path.join(f.home, deep, 'd.json'), f.scratch)))
  expect(d).toContain(inheritedFull(user))
  expect(d).toContain(inheritedFull(SYSTEM_SID))
  expect(d.some((a) => a.endsWith('|S-1-5-32-545') && a.split('|')[1] === '-')).toBe(true)
  // The junction was not followed.
  expect([sddl(f.target, f.scratch), sddl(path.join(f.target, 't.json'), f.scratch)]).toEqual(before)
}

/** LOCAL SERVICE: an account this user is not, which an administrator's elevated process can give a file to. */
const LOCAL_SERVICE_SID = 'S-1-5-19'

async function refusesASignInFileAnotherAccountOwns(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>, ctx: { skip: (note?: string) => void }): Promise<void> {
  const f = folderWithInside()
  const theirs = path.join(f.home, '.claude.json')
  fs.writeFileSync(theirs, '{}')
  grant(theirs, '/grant', '*S-1-5-32-545:(R)')
  if (!giveTo(theirs, LOCAL_SERVICE_SID)) return ctx.skip(NEEDS_ELEVATION)
  const out = await route([f.home])
  expect(out.map((r) => [r.ok, r.detail])).toEqual([[false, "a sign-in file inside it is another account's"]])
  expect(await ownerOfEntry(theirs)).toBe(LOCAL_SERVICE_SID)
  // Not reset: its own entry for the Users group is still there.
  expect(sddl(theirs, f.scratch)).toMatch(/\(A;;(?:FR|0x120089);;;(?:BU|S-1-5-32-545)\)/)
}

/** A file and a folder (holding a file) that LOCAL SERVICE owns, each with an entry of its own giving LOCAL SERVICE
 *  the right to change it: both are made this user's and take the folder's rights alone, the file inside the folder
 *  with them, and the folder passes with both counted. */
async function takesOverAnotherAccountsEntries(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>, ctx: { skip: (note?: string) => void }): Promise<void> {
  const f = folderWithInside()
  const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
  const theirs = path.join(f.home, 'theirs.json')
  fs.writeFileSync(theirs, '{}')
  grant(theirs, '/grant', `*${LOCAL_SERVICE_SID}:(M)`)
  const svc = path.join(f.home, 'svc')
  fs.mkdirSync(svc)
  fs.writeFileSync(path.join(svc, 'pre.ps1'), '#')
  grant(svc, '/grant', `*${LOCAL_SERVICE_SID}:(OI)(CI)(M)`)
  if (!giveTo(theirs, LOCAL_SERVICE_SID) || !giveTo(svc, LOCAL_SERVICE_SID)) return ctx.skip(NEEDS_ELEVATION)
  // Control: LOCAL SERVICE's, with an entry of its own.
  for (const p of [theirs, svc]) {
    expect(await ownerOfEntry(p), p).toBe(LOCAL_SERVICE_SID)
    expect(ownEntries(p, f.scratch).join(''), p).toMatch(/;;;(?:LS|S-1-5-19)\)/)
  }
  const out = await route([f.home])
  expect(out.map((r) => [r.ok, r.detail, r.takenOver])).toEqual([[true, 'owner-only', 2]])
  for (const p of [theirs, svc, path.join(svc, 'pre.ps1')]) {
    expect(asInherited(await acesBySid(sddl(p, f.scratch))), p).toEqual([inheritedFull(user), inheritedFull(SYSTEM_SID)].sort())
  }
  expect(await ownerOfEntry(theirs)).toBe(user)
  expect(await ownerOfEntry(svc)).toBe(user)
}

/** A junction that LOCAL SERVICE owns (its own owner, written on the link itself): it refuses the folder, is never
 *  given away or changed, and what it points to keeps its rights. */
async function refusesALinkAnotherAccountOwns(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>, ctx: { skip: (note?: string) => void }): Promise<void> {
  const f = folderWithInside()
  const theirs = path.join(f.home, 'todos')
  fs.symlinkSync(f.target, theirs, 'junction')
  links.push(theirs)
  try { execFileSync(ICACLS, [theirs, '/setowner', `*${LOCAL_SERVICE_SID}`, '/L'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 }) } catch { return ctx.skip(NEEDS_ELEVATION) }
  expect(await ownerOfEntry(theirs)).toBe(LOCAL_SERVICE_SID)
  const before = [sddl(f.target, f.scratch), sddl(path.join(f.target, 't.json'), f.scratch), await ownerOfEntry(f.target)]
  const out = await route([f.home])
  expect(out.map((r) => [r.ok, r.detail])).toEqual([[false, "an entry inside it is another account's"]])
  expect(await ownerOfEntry(theirs)).toBe(LOCAL_SERVICE_SID)
  expect([sddl(f.target, f.scratch), sddl(path.join(f.target, 't.json'), f.scratch), await ownerOfEntry(f.target)]).toEqual(before)
}

async function putsRightAnEntrySystemOwns(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>, ctx: { skip: (note?: string) => void }): Promise<void> {
  const f = folderWithInside()
  const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
  const sys = path.join(f.home, 'system.json')
  fs.writeFileSync(sys, '{}')
  grant(sys, '/grant', '*S-1-5-32-545:(R)')
  if (!giveTo(sys, SYSTEM_SID)) return ctx.skip(NEEDS_ELEVATION)
  const out = await route([f.home])
  expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only']])
  // Still SYSTEM's, its own entry for the Users group gone: the folder's rights alone.
  expect(await ownerOfEntry(sys)).toBe(SYSTEM_SID)
  expect(asInherited(await acesBySid(sddl(sys, f.scratch)))).toEqual([inheritedFull(user), inheritedFull(SYSTEM_SID)].sort())
}

/** The SDDL entries of `p` that are its own (not inherited), as written. */
const ownEntries = (p: string, scratch: string): string[] => (sddl(p, scratch).match(/\(([^()]*)\)/g) ?? []).filter((a) => !a.split(';')[1].includes('ID'))

/** A home holding a hard link (a second name) to a file of a "real home" beside it that has an entry of its own for
 *  the Users group, as the home mirror links the user's own dot-files. */
async function mirrorLinkKeepsItsRights(route: (dirs: string[], shared: string[]) => ReturnType<typeof secureFoldersWindows>): Promise<void> {
  const f = folderWithInside()
  const realHome = path.join(f.top, 'realhome')
  fs.mkdirSync(realHome)
  const real = path.join(realHome, '.gitconfig')
  fs.writeFileSync(real, '[user]')
  grant(real, '/grant', '*S-1-5-32-545:(R)')
  const link = path.join(f.home, '.gitconfig')
  fs.linkSync(real, link)
  expect(fs.statSync(link).nlink).toBe(2)
  const before = ownEntries(real, f.scratch)
  expect(before.join('')).toMatch(/;;;(?:BU|S-1-5-32-545)\)/)
  // Not named as shared: read, never reset, and the home is refused.
  const refused = await route([f.home], [])
  expect(refused.map((r) => [r.ok, r.detail])).toEqual([[false, 'an entry inside it is not owner-only']])
  expect(ownEntries(real, f.scratch)).toEqual(before)
  // Named as shared: left out; the home passes, the user's file keeps its own entries exactly.
  const out = await route([f.home], [link])
  expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only']])
  expect(ownEntries(real, f.scratch)).toEqual(before)
}

/** A root holding a folder an earlier call secured (owner-only, its own) whose sub-folder carries a read of its own
 *  for the Users group, passed on to a file inside it; the rule is then asked for the root and a new folder in it. */
async function leavesWhatIsInsideAlone(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>): Promise<void> {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
  made.push(top)
  const scratch = path.join(top, 'scratch')
  fs.mkdirSync(scratch)
  grant(top, '/grant', '*S-1-1-0:(OI)(CI)F')
  const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
  const root = path.join(top, 'root')
  const earlier = path.join(root, 'a')
  const kept = path.join(earlier, 'bin')
  fs.mkdirSync(kept, { recursive: true })
  fs.writeFileSync(path.join(kept, 'runner.json'), '{}')
  grant(earlier, '/inheritance:r', '/grant:r', `*${user}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F')
  grant(kept, '/grant', '*S-1-5-32-545:(OI)(CI)(RX)')
  const before = [sddl(earlier, scratch), sddl(kept, scratch), sddl(path.join(kept, 'runner.json'), scratch)]
  expect(before[1]).toMatch(/;;;(?:BU|S-1-5-32-545)\)/)
  const out = await route([root, path.join(root, 'b')])
  expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only'], [true, 'owner-only']])
  expect([sddl(earlier, scratch), sddl(kept, scratch), sddl(path.join(kept, 'runner.json'), scratch)]).toEqual(before)
}

async function refusesASignInFileLink(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>, ctx: { skip: (note?: string) => void }): Promise<void> {
  const f = folderWithInside()
  const cred = path.join(f.home, '.credentials.json')
  try { fs.symlinkSync(path.join(f.target, 't.json'), cred, 'file') } catch { return ctx.skip('a symbolic link to a file needs the right to make one') }
  links.push(cred)
  const before = sddl(path.join(f.target, 't.json'), f.scratch)
  const out = await route([f.home])
  expect(out.map((r) => [r.ok, r.detail])).toEqual([[false, 'a sign-in file inside it is a link']])
  expect(sddl(path.join(f.target, 't.json'), f.scratch)).toBe(before)
}

async function passesOverAnotherLinkToAFile(route: (dirs: string[]) => ReturnType<typeof secureFoldersWindows>, ctx: { skip: (note?: string) => void }): Promise<void> {
  const f = folderWithInside()
  const tool = path.join(f.home, 'tool.json')
  try { fs.symlinkSync(path.join(f.target, 't.json'), tool, 'file') } catch { return ctx.skip('a symbolic link to a file needs the right to make one') }
  links.push(tool)
  const before = sddl(path.join(f.target, 't.json'), f.scratch)
  const out = await route([f.home])
  expect(out.map((r) => [r.ok, r.detail, r.takenOver])).toEqual([[true, 'owner-only', undefined]])
  expect(sddl(path.join(f.target, 't.json'), f.scratch)).toBe(before)
}

describe.runIf(IS_WIN)('secureFoldersWindows: what is already directly inside a folder made owner-only in place', () => {
  it('every entry directly inside ends with the folder\'s rights alone, and so does a deeper one whose rights were all inherited; a deeper one with an entry of its own keeps it; a junction inside is not followed', async () => {
    await insideTakesTheFolderRights((dirs) => secureSignInFoldersWindows(dirs))
  })
  it('the same under Constrained Language Mode, with Windows\' own programs', async () => {
    await insideTakesTheFolderRights((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true }))
  })
  it('a sign-in file another account owns refuses the folder and keeps its own entries', async (ctx) => {
    await refusesASignInFileAnotherAccountOwns((dirs) => secureSignInFoldersWindows(dirs), ctx)
  })
  it('the same under Constrained Language Mode', async (ctx) => {
    await refusesASignInFileAnotherAccountOwns((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true }), ctx)
  })
  it('any other file or folder another account owns is made this user\'s and takes the folder\'s rights, and so does what is inside it; the folder passes with both counted', async (ctx) => {
    await takesOverAnotherAccountsEntries((dirs) => secureSignInFoldersWindows(dirs), ctx)
  })
  it('the same under Constrained Language Mode', async (ctx) => {
    await takesOverAnotherAccountsEntries((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true }), ctx)
  })
  it('a junction another account owns refuses the folder, is never changed, and what it points to keeps its rights', async (ctx) => {
    await refusesALinkAnotherAccountOwns((dirs) => secureSignInFoldersWindows(dirs), ctx)
  })
  it('the same under Constrained Language Mode', async (ctx) => {
    await refusesALinkAnotherAccountOwns((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true }), ctx)
  })
  it('an entry SYSTEM owns that lets another group in is put right, and the folder passes', async (ctx) => {
    await putsRightAnEntrySystemOwns((dirs) => secureSignInFoldersWindows(dirs), ctx)
  })
  it('the same under Constrained Language Mode', async (ctx) => {
    await putsRightAnEntrySystemOwns((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true }), ctx)
  })
  it('a sign-in file that is a link to a file refuses the folder; what it points to keeps its rights', async (ctx) => {
    await refusesASignInFileLink((dirs) => secureSignInFoldersWindows(dirs), ctx)
  })
  it('the same under Constrained Language Mode', async (ctx) => {
    await refusesASignInFileLink((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true }), ctx)
  })
  it('any other link to a file this user or the Administrators group owns is passed over: the folder passes, and what it points to keeps its rights', async (ctx) => {
    await passesOverAnotherLinkToAFile((dirs) => secureSignInFoldersWindows(dirs), ctx)
  })
  it('the same under Constrained Language Mode', async (ctx) => {
    await passesOverAnotherLinkToAFile((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true }), ctx)
  })
  it('the home mirror\'s link to one of the user\'s own files is never reset: named as shared, the home passes and the user\'s file keeps its own entries; not named, it refuses the home, never reset', async () => {
    await mirrorLinkKeepsItsRights((dirs, shared) => secureSignInFoldersWindows(dirs, shared))
  })
  it('the same under Constrained Language Mode', async () => {
    await mirrorLinkKeepsItsRights((dirs, shared) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools, { inside: true, shared }))
  })
})

// 2.1.1-beta.3, O6: a folder made under a parent whose rights give this user
// Modify alone -- a second drive's root as Windows sets it up (Administrators
// and SYSTEM full control, Authenticated Users Modify, Users read and run, no
// CREATOR OWNER entry), where a resources folder made there inherits just
// that -- is this user's own, but its owner cannot be written: that needs a
// right only full control gives. beta.2's rule wrote the owner of every
// folder first, so each such folder was refused ("Attempted to perform an
// unauthorized operation.") and every folder below it with it; the rule now
// writes the owner only to a folder this user does not already own. The case
// needs a process that is not elevated, as the app runs: an elevated one has
// the Administrators group's full control there (and on Windows Server the
// folders it makes are that group's), so it skips.
/** Whether this process runs elevated (the Administrators group enabled in its token). */
async function elevated(): Promise<boolean> {
  return (await runWindowsPowerShell('([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)', {})).trim() === 'True'
}
/** Whether this process may write the owner of `dir` (to itself), by the call the rule makes; the folder's owner is left as it was. */
async function ownerWritable(dir: string): Promise<boolean> {
  return (await runWindowsPowerShell([
    "$ErrorActionPreference = 'Stop'",
    '$o = New-Object Security.AccessControl.DirectorySecurity',
    '$o.SetOwner([Security.Principal.WindowsIdentity]::GetCurrent().User)',
    "try { [IO.Directory]::SetAccessControl($env:CCC_T_DIR, $o); 'written' } catch { 'refused' }",
  ].join('\n'), { CCC_T_DIR: dir })).trim() === 'written'
}
const MODIFY_ONLY_SKIP = 'an elevated process has full control under a second drive\'s root, so the parent cannot give it Modify alone; the case runs where the app does, not elevated'

/** A temp folder with exactly a second drive's root rights (inheritance off; Administrators and SYSTEM full control,
 *  Authenticated Users Modify, Users read and run, each passed to what is inside; no entry for this user and no
 *  CREATOR OWNER), read back to prove that shape; a scratch folder beside it with ordinary rights for the reads; and
 *  the control: this process may not write the owner of a folder it makes there. */
async function modifyOnlyParent(): Promise<{ top: string; scratch: string; user: string }> {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
  made.push(top)
  const scratch = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
  made.push(scratch)
  const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
  expect(user).toMatch(/^S-1-/)
  grant(top, '/inheritance:r', '/grant:r', `*${ADMINISTRATORS_SID}:(OI)(CI)F`, `*${SYSTEM_SID}:(OI)(CI)F`, '*S-1-5-11:(OI)(CI)M', '*S-1-5-32-545:(OI)(CI)RX')
  const s = sddl(top, scratch)
  expect(s.startsWith('D:P'), s).toBe(true)
  const aces = await acesBySid(s)
  expect(aces.map((a) => a.split('|')[3]).sort(), s).toEqual([ADMINISTRATORS_SID, SYSTEM_SID, 'S-1-5-11', 'S-1-5-32-545'].sort())
  expect(aces.some((a) => a.endsWith(`|${user}`) || a.endsWith('|S-1-3-0')), s).toBe(false)
  // Control: a folder made here is this user's, and its owner cannot be written (what refused beta.2's rule).
  const probe = path.join(top, 'probe')
  fs.mkdirSync(probe)
  expect(await ownerOf(probe)).toBe(user)
  expect(await ownerWritable(probe)).toBe(false)
  return { top, scratch, user }
}

/** Each folder exactly the user and SYSTEM, full control passed to what is inside, inheritance off, owned by the user. */
async function exactlyUserAndSystem(dirs: readonly string[], scratch: string, user: string): Promise<void> {
  for (const d of dirs) {
    const s = sddl(d, scratch)
    expect(s.startsWith('D:P'), `${d}: ${s}`).toBe(true)
    expect(await acesBySid(s), `${d}: ${s}`).toEqual([fullFor(user), fullFor(SYSTEM_SID)].sort())
    expect(await ownerOf(d), d).toBe(user)
  }
}

describe.runIf(IS_WIN)('a folder made under a parent that gives this user Modify alone (a second drive\'s root, O6)', () => {
  it('the folders\' own rights: a root and a folder in it, made beforehand as the app makes them, both pass and are left exactly the user and SYSTEM, owned by the user (red on beta.2)', async (ctx) => {
    if (await elevated()) return ctx.skip(MODIFY_ONLY_SKIP)
    const f = await modifyOnlyParent()
    const root = path.join(f.top, 'accounts-root')
    const home = path.join(root, 'account-a')
    fs.mkdirSync(root)
    fs.mkdirSync(home)
    const out = await secureOwnerOnlyFolders([root, home])
    expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only'], [true, 'owner-only']])
    await exactlyUserAndSystem([root, home], f.scratch, f.user)
  })

  it('the account sign-in folders: a ready home and its two folders, made by the rule itself, pass and are left exactly the user and SYSTEM, owned by the user (red on beta.2)', async (ctx) => {
    if (await elevated()) return ctx.skip(MODIFY_ONLY_SKIP)
    const f = await modifyOnlyParent()
    const profiles = path.join(f.top, 'account-profiles')
    fs.mkdirSync(profiles)
    const ready = path.join(profiles, '.owner-only-ready')
    const dirs = [ready, path.join(ready, '.claude'), path.join(ready, 'identity')]
    const out = await secureSignInFoldersWindows(dirs)
    expect(out.map((r) => [r.ok, r.detail])).toEqual(dirs.map(() => [true, 'owner-only']))
    await exactlyUserAndSystem(dirs, f.scratch, f.user)
  })

  it('the same under Constrained Language Mode, with Windows\' own programs (which wrote the rights first on beta.2 too)', async (ctx) => {
    if (await elevated()) return ctx.skip(MODIFY_ONLY_SKIP)
    const f = await modifyOnlyParent()
    const root = path.join(f.top, 'accounts-root')
    const home = path.join(root, 'account-a')
    fs.mkdirSync(root)
    const out = await secureFoldersWindows([root, home], constrained, nativeOwnerOnlyTools)
    expect(out.map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only'], [true, 'owner-only']])
    await exactlyUserAndSystem([root, home], f.scratch, f.user)
  })
})

describe.runIf(IS_WIN)('secureOwnerOnlyFolders: every caller but the account sign-in folders gets the folders\' own rights only', () => {
  it('a folder inside the root that an earlier call secured keeps every entry of its own, at any depth; both folders pass', async () => {
    await leavesWhatIsInsideAlone((dirs) => secureOwnerOnlyFolders(dirs))
  })
  it('the same under Constrained Language Mode, with Windows\' own programs', async () => {
    await leavesWhatIsInsideAlone((dirs) => secureFoldersWindows(dirs, constrained, nativeOwnerOnlyTools))
  })
})

describe.runIf(IS_WIN)('the read of what is inside under Constrained Language Mode', () => {
  it('lists only the entries directly inside the folder and reads each entry\'s rights, a link\'s own (never what it points to)', async () => {
    const f = folderWithInside()
    const out = await constrained(OWNER_ONLY_INSIDE_SCRIPT, { [OWNER_ONLY_DIRS_ENV]: f.home, [OWNER_ONLY_SKIP_ENV]: f.home, [OWNER_ONLY_SHARED_ENV]: '' })
    const read = JSON.parse(out.trim()) as unknown
    const folders = (Array.isArray(read) ? read : [read]) as Array<{ error: boolean; inside: Array<{ name: number[] | number; sddl: unknown }> | { name: number[] | number; sddl: unknown } }>
    expect(folders).toHaveLength(1)
    expect(folders[0].error).toBe(false)
    const entries = Array.isArray(folders[0].inside) ? folders[0].inside : [folders[0].inside]
    const names = entries.map((e) => String.fromCharCode(...(Array.isArray(e.name) ? e.name : [e.name])))
    // Nothing below the first level comes back; the junction comes back with its own SDDL, owned as it was made.
    expect(names.sort()).toEqual(['a.json', 'b.json', 'c.json', 'link', 'sub'])
    for (const e of entries) expect(typeof e.sddl, String(e.name)).toBe('string')
    const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
    const linkOwner = await ownerOfEntry(path.join(f.home, 'link'))
    expect([user, ADMINISTRATORS_SID]).toContain(linkOwner)
    const junction = entries.find((e) => String.fromCharCode(...(Array.isArray(e.name) ? e.name : [e.name])) === 'link')!
    expect(ownerFromSddl(String(junction.sddl), user)).toBe(linkOwner)
  })
})

// 2.1.1-beta.3: the read-only owner-only check (readOwnerOnlyFoldersWindows)
// that a sign in again asks of the account's folder in use before it links
// history in, on real rights: a folder the owner-only rule made reads back
// owner-only, by either route; a folder that inherits rights from above, or
// one that has an entry of its own for another account, does not. Then the
// copy itself (fs.promises.copyFile, with COPYFILE_EXCL, as the real folder
// filesystem does it): a copy made into a folder the rule made owner-only has
// only the rights it takes from there, none from where it was copied, while
// the source keeps its own (the control).
describe.runIf(IS_WIN)('the read-only owner-only check and the history copy, on real rights', () => {
  /** A temp folder that lets Everyone in, inherited by what is made inside it. */
  function everyoneParent(): { top: string; scratch: string } {
    const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
    made.push(top)
    const scratch = path.join(top, 'scratch')
    fs.mkdirSync(scratch)
    execFileSync(ICACLS, [top, '/grant', '*S-1-1-0:(OI)(CI)F'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    return { top, scratch }
  }
  const viaScript = (dirs: readonly string[]) => readOwnerOnlyFoldersWindows(dirs)
  const viaConstrained = (dirs: readonly string[]) => readOwnerOnlyFoldersWindows(dirs, nativeOwnerOnlyTools, constrained)

  it.each([['the script', viaScript], ['Constrained Language Mode', viaConstrained]] as const)(
    'by %s: a folder the rule made owner-only reads back owner-only; one that inherits from above, or has another account\'s entry of its own, does not; nothing is written',
    async (_route, read) => {
      const f = everyoneParent()
      const secured = path.join(f.top, 'secured')
      const widened = path.join(f.top, 'widened')
      const inheriting = path.join(f.top, 'inheriting')
      for (const d of [secured, widened, inheriting]) fs.mkdirSync(d)
      expect((await secureOwnerOnlyFolders([secured, widened])).map((r) => [r.ok, r.detail])).toEqual([[true, 'owner-only'], [true, 'owner-only']])
      // An entry of its own for Users, added after the rule ran.
      execFileSync(ICACLS, [widened, '/grant', '*S-1-5-32-545:(OI)(CI)RX'], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
      const before = [secured, widened, inheriting].map((d) => sddl(d, f.scratch))

      const out = await read([secured, widened, inheriting])

      expect(out.map((r) => [r.dir, r.ok])).toEqual([[secured, true], [widened, false], [inheriting, false]])
      expect(out.every((r) => r.unread === undefined), JSON.stringify(out)).toBe(true)
      // Read only: every folder's rights exactly as they were.
      expect([secured, widened, inheriting].map((d) => sddl(d, f.scratch))).toEqual(before)
    },
  )

  it('a copy into a folder the rule made owner-only takes only that folder\'s rights, none from the folder it came from', async () => {
    const f = everyoneParent()
    const user = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
    // The source: a folder that inherits Everyone, with a conversation file in it.
    const from = path.join(f.top, 'from')
    fs.mkdirSync(from)
    const file = path.join(from, 'rollout-1.jsonl')
    fs.writeFileSync(file, '{}\n')
    expect((await readOwnerOnlyFoldersWindows([from])).map((r) => r.ok), 'the source does not read back owner-only').toEqual([false])
    expect(await acesBySid(sddl(file, f.scratch)), 'fixture: the source file lets Everyone in').toContain('0|16|2032127|S-1-1-0')
    // The destination: a folder the rule made owner-only.
    const to = path.join(f.top, 'to')
    fs.mkdirSync(to)
    expect((await secureOwnerOnlyFolders([to])).map((r) => r.ok)).toEqual([true])

    const copy = path.join(to, 'rollout-1.jsonl')
    await fs.promises.copyFile(file, copy, fs.constants.COPYFILE_EXCL)
    expect(fs.readFileSync(copy, 'utf8')).toBe('{}\n')
    // Inherited (16) full control for the user and SYSTEM, and nothing else.
    expect(await acesBySid(sddl(copy, f.scratch))).toEqual([`0|16|2032127|${user}`, `0|16|2032127|${SYSTEM_SID}`].sort())
    // Control: the source still lets Everyone in, so there was an entry the
    // copy could have carried, and the copy left the source as it was.
    expect(await acesBySid(sddl(file, f.scratch)), 'control: the source file').toContain('0|16|2032127|S-1-1-0')
  })
})
