// HOST QUARANTINE: starts real processes (/bin/sh, bash, dash and zsh where present; on Windows cmd.exe, powershell.exe and pwsh.exe, and node; a stand-in node script on POSIX) in temporary folders whose names hold spaces, quotes and the characters shells act on. [CI] only -- never run on the owner's machine.
/**
 * 2.1.3-beta.30 (lane L7 part 2f; the owner's rule of 6 Dec 2026: every
 * launch, hook, helper path and session field works with any legal Windows
 * account name and folder): the session's folder reaches the CLI byte for
 * byte through each shell line the session helper's launch puts it in, run
 * by the real shell, with folder names that hold a space, an apostrophe,
 * `$`, a backtick, `& ; ( ) % ! ^ { } # ~` and a letter outside ASCII.
 *
 * - The sh family (POST_CONNECT_CLI_WRAPPER, a CLI tab with a post-connect
 *   command): the folder is the wrapper's argument, `cd -- "$aicc_dir"`.
 *   Every sh-family shell at hand runs it, started as the launch starts it
 *   but for `-il` (as post-connect-sh.test.ts does). Registered on a POSIX
 *   system only.
 * - cmd.exe (windowsCmdCliLine): the launch's exact line, as the holder
 *   starts it, the folder in AICC_SESSION_FOLDER (CMD_FOLDER_ENV) and never
 *   on the line; an .exe and a command file (an npm shim).
 * - Windows PowerShell and PowerShell 7 (powershellCliScript, its
 *   -EncodedCommand): the folder as a single-quoted literal, an .exe by `&`
 *   and a shim through .NET's start (powershellShimStart). PowerShell 7 is
 *   skipped where it is not installed.
 *
 * The CLI is this Node, running a script that writes its working folder to a
 * file the test names (AICC_E2E_OUT); the test compares that file's text
 * with the folder it made. Windows legs only for the Windows shells.
 *
 * Lane L7 part 2f's fix round (the independent review): each system's block
 * is registered on that system only, so a run on one has no skipped row
 * (scripts/ci/vitest-ran.mjs counts one as not passed): the Linux and Mac
 * legs of the remote helper e2e jobs run this file for the sh family, which
 * no dispatch ran before (the `test` job does not start on one). And a
 * folder that is there but cannot be entered starts no CLI on cmd.exe and
 * the two PowerShells, and says why.
 *
 * Lane L7 part 2g (the orchestrator's decision of 6 Dec 2026): a config's
 * folder takes letters of any script, digits, spaces, an apostrophe and
 * `. _ - ~ /` (on a Windows machine `\` and a drive) only
 * (shared/remote-names.ts remoteFolderProblem). A name of that set is the
 * config's folder in its row; a name with what a shell acts on is the
 * machine's own HOME (the record's, as Add and Check read it), which may hold
 * what its account's name holds and reaches the same sinks: the quoting is
 * the second layer, proved here for both.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { CMD_FOLDER_ENV, POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, POST_CONNECT_FILE, postConnectFileOf, remoteLaunchSpec, remotePlainLaunchSpec } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { remoteFolderProblem } from '../../../src/shared/remote-names'
import { SETUP_SHELL_WORD_JS, getRemoteSetupCommand, posixStatusLineCommandJs } from '../../../src/main/providers/claude/ssh-shim'
import { partnerFolderLine } from '../../../src/main/ssh-partner-folder'

const WIN = process.platform === 'win32'
const POSIX = !WIN && fs.existsSync('/bin/sh')
const SHELLS = POSIX ? ['/bin/sh', '/bin/bash', '/bin/dash', '/bin/zsh', '/usr/bin/zsh'].filter((s) => fs.existsSync(s)) : []

/** A name every system allows, with what each shell acts on. */
const HOSTILE = "Sean's $HOME `x` & y; (z) %PATH% !e ^f {g} #h ~i Zo\u00eb"
/** Lane L7 part 2g: names a config's folder may be (letters of any script, digits, spaces, an apostrophe, . _ - ~ /). */
const TAKEN = ["Zo\u00eb O'Brien \u65e5\u672c\u8a9e", "Sean's work_1.2 ~x", '\u0645\u062c\u0644\u062f a\u0301']
/** Names a POSIX system allows and Windows does not (a space at the end is not one: remoteCwd trims the config's folder). */
const POSIX_ONLY = ['a "q" \\b *c ?d [e] |f <g> :h', '-dash first', ' a space first']
/** Names Windows allows, as a Windows account's folders may be named. */
const WINDOWS_NAMES = [HOSTILE, 'aicc sp', 'My Work', "Zo\u00eb O'Brien", "a %b% !c ^d &e (f) [g] ,h =i +j ;k 'l'", ...TAKEN]

/** Lane L7 part 2g: where a row's name goes. A config's folder when the
 *  door's rule takes it (`asked`, the config's folder as typed); else the
 *  machine's own home, which may hold what its account's name holds. */
function placeOf(name: string, asked: string, windowsHost: boolean): 'folder' | 'home' {
  return remoteFolderProblem(asked, windowsHost) === null ? 'folder' : 'home'
}

/** A name with a letter the OEM code pages (437, 850) turn into ANOTHER letter (\u0141 into L): read back through the console's code page it names no folder (the review of 16 Dec 2026). */
const LETTERS = 'Jos\u00e9 \u0141ukasz'
const SHA = 'a'.repeat(64)
const POSIX_RECORD: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/sh', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const POWERSHELL = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const PWSH = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe')
const HAS_PWSH = WIN && fs.existsSync(PWSH)
// Git Bash, as its record keeps it (outerShellPath): the live rounds run it on windows-x64 only, so does this file.
const GIT_BASH = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
const HAS_GIT_BASH = WIN && process.arch === 'x64' && fs.existsSync(GIT_BASH)

let base = ''
let out = ''
let script = ''
let shim = ''
/** The CLI's program on a POSIX system: a copy of this Node in the test's
 *  folder. A runner's own Node can live in its account's home (the macOS
 *  runners' tool cache does), and the test home guard refuses a real home's
 *  path in a spawned program's arguments, where the wrapper takes it. */
let posixNode = ''

beforeAll(() => {
  if (!POSIX && !WIN) return
  // Its real path, long names on Windows (the runner's temporary folder can be an 8.3 one): a shell started there reads its folder that way.
  base = WIN ? fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-folder-'))) : fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-folder-')))
  out = path.join(base, 'cwd.txt')
  script = path.join(base, 'print-cwd.js')
  fs.writeFileSync(script, "require('fs').writeFileSync(process.env.AICC_E2E_OUT, process.cwd(), 'utf8')\n")
  if (POSIX) {
    posixNode = path.join(base, 'node')
    fs.copyFileSync(process.execPath, posixNode)
    fs.chmodSync(posixNode, 0o755)
  }
  if (WIN) {
    shim = path.join(base, 'print-cwd.cmd')
    fs.writeFileSync(shim, `@echo off\r\n"${process.execPath}" "${script}"\r\n`)
  }
  for (const name of WIN ? WINDOWS_NAMES : [HOSTILE, ...POSIX_ONLY, ...TAKEN]) fs.mkdirSync(path.join(base, name))
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

/** What the CLI wrote of its folder, or a sentence for none. */
function readOut(): string {
  try { return fs.readFileSync(out, 'utf8') } catch { return '(the CLI wrote nothing)' } finally { fs.rmSync(out, { force: true }) }
}

if (POSIX) describe('the session\'s folder through the sh family\'s wrapper, on real shells (lane L7 part 2f)', () => {
  it('has a shell to run it in', () => {
    expect(SHELLS).toContain('/bin/sh')
  })

  for (const sh of SHELLS) {
    for (const name of [HOSTILE, ...POSIX_ONLY, ...TAKEN]) {
      const place = placeOf(name, `~/${name}`, false)
      it(`${sh}: ${JSON.stringify(name)} (the ${place === 'folder' ? 'config\'s folder' : 'machine\'s home'}) is the wrapper's argument byte for byte, and the CLI starts in it`, () => {
        const folder = path.join(base, name)
        const m: RemoteMachineRecord = { ...POSIX_RECORD, home: place === 'folder' ? base : folder, shell: sh }
        const spec = remoteLaunchSpec(m, { program: posixNode, args: [script], env: {} }, {}, place === 'folder' ? `~/${name}` : '~', 80, 24, undefined, { command: 'true', name: 'Claude Code' })
        expect(spec.argv.slice(0, 6)).toEqual([sh, '-il', '-c', POST_CONNECT_CLI_WRAPPER, sh, folder])
        const r = spawnSync(spec.argv[0], spec.argv.slice(2), { cwd: spec.cwd, env: { HOME: base, PATH: '/usr/bin:/bin', [POST_CONNECT_ENV]: spec.env[POST_CONNECT_ENV], AICC_E2E_OUT: out }, input: '', encoding: 'utf8', timeout: 30_000 })
        expect(readOut(), `${r.stdout}${r.stderr}`).toBe(folder)
        expect(r.status).toBe(0)
      }, 60_000)
    }
  }
})

if (WIN) describe('the session\'s folder through cmd.exe and PowerShell on a Windows machine, on the real shells (lane L7 part 2f)', () => {
  /** A Windows record whose home is the test's folder, its ssh shell `outer`. */
  const windowsRecord = (outer: 'cmd' | 'powershell' | 'pwsh' | 'git-bash', home = base): RemoteMachineRecord => ({
    ...POSIX_RECORD, host: 'win.lan', user: 'ops', os: 'Windows', arch: 'AMD64', home, logind: undefined,
    shell: POWERSHELL, shellIsSh: false, claudePath: process.execPath, path: '', lang: null,
    helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
    flavour: 'windows', outerShell: outer, systemRoot: SYSTEM_ROOT, jobReading: 'left', ...(outer === 'pwsh' ? { outerShellPath: PWSH } : {}), ...(outer === 'git-bash' ? { outerShellPath: GIT_BASH } : {}),
  })
  /** The few variables a Windows logon has that the shells and Node need, then the launch's own. */
  const envOf = (own: Record<string, string>): Record<string, string> => {
    const keep: Record<string, string> = {}
    for (const k of ['SystemRoot', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramData', 'PATHEXT', 'ComSpec']) {
      const v = process.env[k]
      if (v !== undefined) keep[k] = v
    }
    return { ...keep, Path: `${path.join(SYSTEM_ROOT, 'System32')};${path.dirname(process.execPath)}`, AICC_E2E_OUT: out, ...own }
  }
  /** The launch as the holder starts it: its exact line when it has one (cmd.exe's), else its argument list. */
  const start = (spec: Pick<ReturnType<typeof remoteLaunchSpec>, 'argv' | 'cwd' | 'env' | 'line'>, input = '') => {
    const options = { cwd: spec.cwd, env: envOf(spec.env), input, encoding: 'utf8' as const, timeout: 90_000, windowsHide: true }
    if (spec.line !== undefined) {
      const program = `"${spec.argv[0]}" `
      expect(spec.line.startsWith(program)).toBe(true)
      return spawnSync(spec.argv[0], [spec.line.slice(program.length)], { ...options, argv0: program.trimEnd(), windowsVerbatimArguments: true })
    }
    return spawnSync(spec.argv[0], spec.argv.slice(1), options)
  }
  const shells: Array<['cmd' | 'powershell' | 'pwsh', boolean]> = [['cmd', true], ['powershell', true], ['pwsh', HAS_PWSH]]
  /** 2.1.3-beta.39 (lane LEG39, PR 3): a cmd.exe post-connect command is a file of the session's folder, which the launch names and the driver writes. */
  const stepFolderOf = (outer: 'cmd' | 'powershell' | 'pwsh' | 'git-bash', command: string, named?: string): string | undefined => {
    if (outer !== 'cmd' && outer !== 'git-bash') return undefined
    // `named`: the folder's own name (the fix round 2: a name a shell acts on); else a fresh one.
    const dir = named === undefined ? fs.mkdtempSync(path.join(base, 'step-')) : path.join(base, named)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, POST_CONNECT_FILE), postConnectFileOf(windowsRecord(outer), command, outer).content)
    return dir
  }

  for (const [outer, present] of shells) {
    for (const via of ['an .exe', 'a command file'] as const) {
      for (const name of WINDOWS_NAMES) {
        // Lane L7 part 2g: the config's folder when the door takes it (by its drive path), else the machine's home.
        const place = placeOf(name, `C:/x/${name}`, true)
        // Each row's time is above its shell's 90 s: Windows PowerShell starts slowly on a busy
        // runner (in the mutation run 47675119948 rows on plain names ran past the default 30 s).
        it.skipIf(!present)(`${outer}, ${via}: ${JSON.stringify(name)} (the ${place === 'folder' ? 'config\'s folder' : 'machine\'s home'}) is where the CLI starts, byte for byte`, () => {
          const cli = via === 'an .exe' ? { program: process.execPath, args: [script], env: {} } : { program: shim, args: [], env: {} }
          const folder = path.join(base, name)
          // The config names it by its drive path with forward slashes, as a user may type it.
          const command = outer === 'cmd' ? 'set AICC_E2E_RAN=1' : '$env:AICC_E2E_RAN = 1'
          const stepFolder = stepFolderOf(outer, command)
          const spec = place === 'folder'
            ? remoteLaunchSpec(windowsRecord(outer), cli, {}, folder.replace(/\\/g, '/'), 80, 24, stepFolder, { command, name: 'Claude Code' })
            : remoteLaunchSpec(windowsRecord(outer, folder), cli, {}, '~', 80, 24, stepFolder, { command, name: 'Claude Code' })
          if (outer === 'cmd') {
            expect(spec.env[CMD_FOLDER_ENV]).toBe(folder)
            expect(spec.line).not.toContain(name)
          }
          const r = start(spec)
          expect(readOut(), `${r.stdout}${r.stderr}${r.error ? String(r.error) : ''}`).toBe(folder)
          expect(r.status).toBe(0)
        }, 120_000)
      }
    }
  }

  it('cmd.exe: a folder that is not there starts no CLI and says why', () => {
    // Lane L7 part 2g: a config's folder takes no `%`; the name keeps a space and a letter outside ASCII.
    const spec = remoteLaunchSpec(windowsRecord('cmd'), { program: process.execPath, args: [script], env: {} }, {}, path.join(base, 'not there Zoë'), 80, 24, stepFolderOf('cmd', 'set AICC_E2E_RAN=1'), { command: 'set AICC_E2E_RAN=1', name: 'Claude Code' })
    const r = start(spec)
    expect(readOut()).toBe('(the CLI wrote nothing)')
    expect(r.stdout).toContain("[The session's folder could not be opened, so Claude Code was not started.")
  }, 120_000)

  // 2.1.3-beta.39 (lane LEG39, PR 3; its fix round, the independent review of 15 Dec 2026): a cmd.exe post-connect command that
  // the one-line form cannot carry (a `%`) is a file the step runs, here by the real cmd.exe, as the holder starts the launch's
  // line. A first line of `chcp` in the file once made cmd.exe drop every later line when it read the file as its input, so the
  // step never wrote its environment and the CLI never started (the live round's E13); a `chcp` the command itself holds must not.
  describe('a cmd.exe post-connect command that holds % runs from its file (the step)', () => {
    let report = ''
    // The fix round 2 (the independent review of 16 Dec 2026): a variable the launch inherits and the command never touches reaches the CLI
    // byte for byte, with a letter the console's code page lacks (a profile folder of an account with one). The step once read every
    // variable back through the console's code page, so an inherited value of that kind arrived as other letters.
    const HOME_VALUE = 'C:\\Users\\Jos\u00e9 \u0141ukasz \u65e5\u672c \u00ebx'
    const envScript = (): string => {
      const file = path.join(base, 'print-env.js')
      report = path.join(base, 'env.json')
      // The report of an earlier case must not read as this one's: a case that starts no CLI leaves none.
      fs.rmSync(report, { force: true })
      fs.writeFileSync(file, "const e = process.env; require('fs').writeFileSync(e.AICC_E2E_REPORT, JSON.stringify({ cwd: process.cwd(), pct: e.AICC_E2E_PCT, after: e.AICC_E2E_AFTER, home: e.AICC_E2E_HOME, left: e.AICC_STEP_FOLDER ?? null, done: e.AICC_DONE ?? null }), 'utf8')\n")
      return file
    }
    const run = (command: string, folder = path.join(base, WINDOWS_NAMES[0]), outer: 'cmd' | 'git-bash' = 'cmd', stepName?: string) => {
      const cli = { program: process.execPath, args: [envScript()], env: {} }
      const dir = stepFolderOf(outer, command, stepName)!
      const spec = remoteLaunchSpec(windowsRecord(outer, folder), cli, {}, '~', 80, 24, dir, { command, name: 'Claude Code' })
      // AICC_E2E_NAME: a variable the launch defines, which a folder named `%AICC_E2E_NAME%` would show a second reading of.
      const r = start({ ...spec, env: { ...spec.env, AICC_E2E_REPORT: report, AICC_E2E_HOME: HOME_VALUE, AICC_E2E_NAME: 'READ-AGAIN' } })
      return { spec, dir, r, said: (): Record<string, unknown> | undefined => { try { return JSON.parse(fs.readFileSync(report, 'utf8')) as Record<string, unknown> } catch { return undefined } } }
    }

    it('a lone % stays, a %NAME% expands once, and the lines after a chcp of the command\'s own run; the CLI starts in the folder with what it set; the files are emptied', () => {
      const { dir, r, said } = run('set AICC_E2E_PCT=100%\r\nchcp 437>nul\r\nset "AICC_E2E_AFTER=ran-after-chcp"')
      const got = said()
      expect(got, `${r.stdout}${r.stderr}`).toEqual({ cwd: path.join(base, WINDOWS_NAMES[0]), pct: '100%', after: 'ran-after-chcp', home: HOME_VALUE, left: null, done: null })
      expect(r.status).toBe(0)
      // The command and the environment it left do not stay on the disk (they may hold secrets).
      expect(fs.statSync(path.join(dir, POST_CONNECT_FILE)).size).toBe(0)
      expect(fs.statSync(path.join(dir, 'post-env.txt')).size).toBe(0)
      expect(fs.statSync(path.join(dir, 'pre-env.txt')).size).toBe(0)
    }, 120_000)

    // Every letter outside ASCII of an inherited value, with the code page changed by the command: the line takes back the step's changes only.
    it('a command that changes the code page to UTF-8 (chcp 65001) hands an inherited value with letters outside ASCII back unchanged, and its later lines run', () => {
      const { r, said } = run('chcp 65001>nul\r\nset AICC_E2E_PCT=100%\r\nset "AICC_E2E_AFTER=ran-after-chcp-65001"')
      expect(said(), `${r.stdout}${r.stderr}`).toEqual({ cwd: path.join(base, WINDOWS_NAMES[0]), pct: '100%', after: 'ran-after-chcp-65001', home: HOME_VALUE, left: null, done: null })
    }, 120_000)

    it('a command that ends the tab (exit 3) starts no CLI and ends with its status; its files are emptied', () => {
      const { dir, r, said } = run('set AICC_E2E_PCT=50%\r\nexit 3')
      expect(said()).toBeUndefined()
      expect(r.status).toBe(3)
      expect(fs.statSync(path.join(dir, POST_CONNECT_FILE)).size).toBe(0)
      expect(fs.statSync(path.join(dir, 'post-env.txt')).size).toBe(0)
      expect(fs.statSync(path.join(dir, 'pre-env.txt')).size).toBe(0)
    }, 120_000)

    it('a command that fails starts no CLI and says why', () => {
      const { r, said } = run('echo 50%\r\ncmd /c exit 7')
      expect(said()).toBeUndefined()
      expect(r.stdout).toContain('[The post-connect command failed, so Claude Code was not started.')
    }, 120_000)

    it('a command with a letter outside ASCII runs its lines and starts the CLI (read under code page 65001), an inherited value unchanged', () => {
      const { r, said } = run('set AICC_E2E_PCT=Zo\u00eb%\r\nset "AICC_E2E_AFTER=ran-after-wide"')
      const got = said()
      expect(got, `${r.stdout}${r.stderr}`).toEqual(expect.objectContaining({ cwd: path.join(base, WINDOWS_NAMES[0]), after: 'ran-after-wide', home: HOME_VALUE, left: null }))
    }, 120_000)

    // The second fix round's class search: the folder the step leaves is read back through the code page too. A Terminal only tab starts in the
    // machine's home; a home with a letter the page lacks (the account's own name) was read back as another folder, and `cd /d` printed
    // "The system cannot find the path specified." at every start. The folder is entered only when the command moved it.
    // The third round (the review of 16 Dec 2026): the first case's name read back as `?`, which cmd.exe's `cd` takes as a wildcard that matches the real
    // folder, so it was green before the fix. LETTERS has a letter the page turns into ANOTHER letter (Ł into L under 437 and 850), which names no folder.
    for (const name of [LETTERS, TAKEN[0]]) {
      it(`a Terminal only tab whose home folder is named ${JSON.stringify(name)} (letters outside the console code page) ends in that folder, and prints no error`, () => {
        const home = path.join(base, name)
        fs.mkdirSync(home, { recursive: true })
        const command = 'set AICC_E2E_PCT=100%'
        const spec = remotePlainLaunchSpec(windowsRecord('cmd', home), { partner: false, postCommand: command }, {}, undefined, 80, 24, undefined, stepFolderOf('cmd', command)!)
        expect(spec.cwd).toBe(home)
        // The tab's shell reads the lines the test types: the stand-in CLI writes the folder it runs in, then the shell ends.
        const r = start(spec, `"${process.execPath}" "${script}"\r\nexit\r\n`)
        expect(readOut(), `${r.stdout}${r.stderr}`).toBe(home)
        expect(r.stderr + r.stdout).not.toMatch(/cannot find the path|syntax is incorrect|is not recognized/)
      }, 120_000)
    }

    // The review's MINOR: cmd.exe runs a pipe's left side in a child cmd.exe that reads its text again, so a %NAME% in the session's folder was
    // read twice there ("The system cannot find the path specified."). The folder's name is the account's, and any legal name works.
    for (const [why, named] of [['a %NAME% of a variable that is set', 'x%AICC_E2E_NAME%y'], ['what a shell acts on', '%PATH% a&b ^\u005e !c! (d) Zo\u00eb']] as const) {
      it(`the session's folder named with ${why} (${JSON.stringify(named)}): the step reads the command from it, once, and the CLI starts`, () => {
        const { r, said } = run('set AICC_E2E_PCT=100%\r\nset "AICC_E2E_AFTER=ran-in-named-folder"', path.join(base, WINDOWS_NAMES[0]), 'cmd', named)
        expect(said(), `${r.stdout}${r.stderr}`).toEqual({ cwd: path.join(base, WINDOWS_NAMES[0]), pct: '100%', after: 'ran-in-named-folder', home: HOME_VALUE, left: null, done: null })
      }, 120_000)
    }
  })

  // The fix round 2: Git Bash's step, with the baseline as the file's first line. Registered where Git Bash is installed, so no row is skipped.
  // The fix round 3 (the review of 16 Dec 2026): that first line is written while bash is NOT interactive, so what the account's ~/.bashrc exports is not in
  // the baseline and reaches the CLI (the step once ran `bash -i FILE`, which reads ~/.bashrc first, and the CLI never got a proxy, a CA bundle or an
  // endpoint set there); and the dump leaves out an exported function and a value of more than one line (each made the take fail and the tab say the command failed).
  if (HAS_GIT_BASH) describe('a Git Bash post-connect command runs from its file (the step)', () => {
    const HOME_VALUE = 'C:\\Users\\Jos\u00e9 \u0141ukasz \u65e5\u672c \u00ebx'
    /** A PATH entry with a letter the console's code page turns into another, as an account's own npm folder may hold. */
    const PATH_ENTRY = 'C:\\Users\\Jos\u00e9 \u0141ukasz\\AppData\\Roaming\\npm'
    /** What an account's ~/.bashrc exports: a plain value and one the shells act on. */
    const BASHRC_VALUES = ['export AICC_E2E_RC=from-bashrc', "export AICC_E2E_RC_HOSTILE='a^b&c\"d%e!f|g<h>i;j=k (l)'"]
    /** The same, and an exported function and values of two lines (named to sort first and last in `set`'s output). */
    const BASHRC = [...BASHRC_VALUES, 'c_fn() { echo hi; }', 'export -f c_fn', "export AAAA_E2E_ML=$'line1\\nline2'", "export ZZZZ_E2E_ML=$'line3\\nline4'"].join('\n') + '\n'
    const REPORT_SCRIPT = "const e = process.env; require('fs').writeFileSync(e.AICC_E2E_REPORT, JSON.stringify({ cwd: process.cwd(), after: e.AICC_E2E_AFTER, home: e.AICC_E2E_HOME, rc: e.AICC_E2E_RC, hostile: e.AICC_E2E_RC_HOSTILE, path: e.PATH, left: e.AICC_STEP_FOLDER ?? null, done: e.AICC_DONE ?? null, leak: e.aicc_n }), 'utf8')\n"
    /** The step by the real Git Bash, as the holder starts the launch's line. `bashrc`: the account's ~/.bashrc (none: an empty home). */
    const run = (command: string, bashrc?: string, named?: string) => {
      const report = path.join(base, 'env-gb.json')
      fs.rmSync(report, { force: true })
      const reporter = path.join(base, 'print-env-gb.js')
      fs.writeFileSync(reporter, REPORT_SCRIPT)
      const home = fs.mkdtempSync(path.join(base, 'gb-home-'))
      if (bashrc !== undefined) fs.writeFileSync(path.join(home, '.bashrc'), bashrc)
      const dir = stepFolderOf('git-bash', command, named)!
      const spec = remoteLaunchSpec(windowsRecord('git-bash', path.join(base, WINDOWS_NAMES[0])), { program: process.execPath, args: [reporter], env: {} }, {}, '~', 80, 24, dir, { command, name: 'Claude Code' })
      // HOME: the account's own folder, which Git Bash reads ~/.bashrc from. Path: an entry the console's code page cannot carry, that no command or start-up file touches.
      const r = start({ ...spec, env: { ...spec.env, AICC_E2E_REPORT: report, AICC_E2E_HOME: HOME_VALUE, HOME: home, Path: `${path.join(SYSTEM_ROOT, 'System32')};${path.dirname(process.execPath)};${PATH_ENTRY}` } })
      let got: Record<string, unknown> | undefined
      try { got = JSON.parse(fs.readFileSync(report, 'utf8')) as Record<string, unknown> } catch { got = undefined }
      return { dir, r, got, home }
    }
    const emptied = (dir: string): void => { for (const name of [POST_CONNECT_FILE, 'post-env.txt', 'pre-env.txt']) expect(fs.statSync(path.join(dir, name)).size, name).toBe(0) }
    const PATH_WANT = `${path.join(SYSTEM_ROOT, 'System32')};${path.dirname(process.execPath)};${PATH_ENTRY}`

    it('the command runs in Git Bash\'s bash, the CLI starts in the folder with what it set, an inherited value with letters outside ASCII unchanged; the files are emptied', () => {
      const { dir, r, got } = run('export AICC_E2E_AFTER=ran-in-git-bash')
      expect(got, `${r.stdout}${r.stderr}`).toEqual(expect.objectContaining({ cwd: path.join(base, WINDOWS_NAMES[0]), after: 'ran-in-git-bash', home: HOME_VALUE, left: null, done: null }))
      expect(r.status).toBe(0)
      emptied(dir)
    }, 120_000)

    it('what the account\'s ~/.bashrc exports reaches the CLI (a plain value and one the shells act on), and a PATH nothing touched arrives byte for byte', () => {
      const { dir, r, got } = run('export AICC_E2E_AFTER=ran-after-bashrc', `${BASHRC_VALUES.join('\n')}\n`)
      expect(got, `${r.stdout}${r.stderr}`).toEqual({ cwd: path.join(base, WINDOWS_NAMES[0]), after: 'ran-after-bashrc', home: HOME_VALUE, rc: 'from-bashrc', hostile: 'a^b&c"d%e!f|g<h>i;j=k (l)', path: PATH_WANT, left: null, done: null })
      expect(r.status).toBe(0)
      emptied(dir)
    }, 120_000)

    it('a command that exports a function starts the CLI, and nothing of the function is printed into the tab', () => {
      const { dir, r, got } = run('c_fn() { echo hi; }\nexport -f c_fn\nexport AICC_E2E_AFTER=ran-after-function')
      expect(got, `${r.stdout}${r.stderr}`).toEqual(expect.objectContaining({ after: 'ran-after-function', left: null, done: null }))
      expect(r.stdout + r.stderr).not.toMatch(/not defined|failed/)
      emptied(dir)
    }, 120_000)

    // The review of 16 Dec 2026, the recheck after round 3: the step's interactive bash wrote the whole file (the command, which may hold a secret, and
    // the step's own lines) to the account's ~/.bash_history when it exited, and a command that left allexport on handed the CLI the dump loop's variable.
    it('the step keeps no history (no ~/.bash_history is written), and a command that leaves allexport on gives the CLI no variable of the step\'s own', () => {
      const { dir, r, got, home } = run('set -a\nexport AICC_E2E_AFTER=ran-hist-SECRET', `${BASHRC_VALUES.join('\n')}\n`)
      expect(got, `${r.stdout}${r.stderr}`).toEqual(expect.objectContaining({ after: 'ran-hist-SECRET', rc: 'from-bashrc', left: null, done: null }))
      expect(got, 'the dump loop\'s variable').not.toHaveProperty('leak')
      expect(fs.existsSync(path.join(home, '.bash_history')), 'a history file written at exit').toBe(false)
      emptied(dir)
    }, 120_000)

    // The file is run by its own path twice (the script, then `exec "$BASH" -i "$0"`): the session's folder is the account's, and any legal name must work.
    for (const named of ['x%AICC_E2E_NAME%y', '%PATH% a&b ^\u005e !c! (d) Zo\u00eb', "Sean's $HOME `x` (z) \u65e5\u672c Zo\u00eb"]) {
      it(`the session's folder named ${JSON.stringify(named)}: the file runs twice by that path, and the CLI starts with what ~/.bashrc and the command set`, () => {
        const { dir, r, got } = run('export AICC_E2E_AFTER=ran-in-named-folder', `${BASHRC_VALUES.join('\n')}\n`, named)
        expect(got, `${r.stdout}${r.stderr}`).toEqual({ cwd: path.join(base, WINDOWS_NAMES[0]), after: 'ran-in-named-folder', home: HOME_VALUE, rc: 'from-bashrc', hostile: 'a^b&c"d%e!f|g<h>i;j=k (l)', path: PATH_WANT, left: null, done: null })
        emptied(dir)
      }, 120_000)
    }

    it('a ~/.bashrc that exports a function and values of two lines (sorted first and last) starts the CLI with the one-line exports beside them, and prints nothing into the tab', () => {
      const { dir, r, got } = run('export AICC_E2E_AFTER=ran-after-multiline', BASHRC)
      expect(got, `${r.stdout}${r.stderr}`).toEqual(expect.objectContaining({ after: 'ran-after-multiline', rc: 'from-bashrc', left: null, done: null }))
      expect(r.stdout + r.stderr, 'no continuation line is read as a name').not.toMatch(/not defined|failed|line1|line2|line3|line4/)
      emptied(dir)
    }, 120_000)
  })

  // Lane L7 part 2f's fix round (the independent review): a folder that is there but cannot be
  // entered. Its access list denies everyone the right to go in (traverse, icacls `X`), so
  // `if exist` and Test-Path see it and `cd /d` fails. Before the fix, cmd.exe's line went on
  // to start the CLI in the home folder (its `cd /d ... &`), and PowerShell's Set-Location took
  // the folder, so the CLI started with a working folder the account cannot enter (each seen in
  // the fix round's mutation run, 47686520175). The fixture is checked first: the folder is
  // seen, and plain cmd.exe cannot enter it.
  describe('a folder that is there but cannot be entered', () => {
    const CMD = path.join(SYSTEM_ROOT, 'System32', 'cmd.exe')
    /** cmd.exe's own reading of one line, as `/d /s /c "<line>"`. */
    const cmdSays = (line: string) => spawnSync(CMD, [`/d /s /c "${line}"`], { encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true, argv0: `"${CMD}"`, timeout: 30_000 })
    let shut = ''
    beforeAll(() => {
      shut = path.join(base, "no entry Sean's")
      fs.mkdirSync(shut)
      const deny = spawnSync('icacls', [shut, '/deny', '*S-1-1-0:(X)'], { encoding: 'utf8', windowsHide: true })
      expect(deny.status, `${deny.stdout}${deny.stderr}`).toBe(0)
    })
    // The deny goes before the outer cleanup removes the folder.
    afterAll(() => { if (shut) spawnSync('icacls', [shut, '/remove:d', '*S-1-1-0'], { windowsHide: true }) })

    it('the fixture: cmd.exe sees the folder there, and cannot make it its current one', () => {
      expect(cmdSays(`if exist "${shut}\\" (echo there) else (echo not there)`).stdout.trim()).toBe('there')
      const cd = cmdSays(`cd /d "${shut}\\"`)
      expect(cd.status, `${cd.stdout}${cd.stderr}`).not.toBe(0)
    })

    for (const [outer, present] of shells) {
      it.skipIf(!present)(`${outer}: starts no CLI there, and says why`, () => {
        const spec = remoteLaunchSpec(windowsRecord(outer), { program: process.execPath, args: [script], env: {} }, {}, shut.replace(/\\/g, '/'), 80, 24, stepFolderOf(outer, 'set AICC_E2E_RAN=1'), { command: outer === 'cmd' ? 'set AICC_E2E_RAN=1' : '$env:AICC_E2E_RAN = 1', name: 'Claude Code' })
        const r = start(spec)
        expect(readOut(), `${r.stdout}${r.stderr}`).toBe('(the CLI wrote nothing)')
        expect(r.stdout, r.stderr).toContain("[The session's folder could not be opened, so Claude Code was not started.")
      }, 120_000)
    }
  })
})

// Lane L7 part 2g (items B and F): the usual SSH path's own shell lines, on the real sh family.
// Item B: the status line command the remote setup writes (posixStatusLineCommandJs), whose
// paths are under the remote home: each a single-quoted word, so the shim and its URL file reach
// `node` byte for byte, whatever the home holds. A stand-in `node` first on PATH writes its first
// argument and the two variables the command sets.
if (POSIX) describe('the usual SSH path\'s lines on the real sh family (lane L7 part 2g)', () => {
  let bin = ''
  beforeAll(() => {
    bin = path.join(base, 'usual-bin')
    fs.mkdirSync(bin)
    const node = path.join(bin, 'node')
    fs.writeFileSync(node, '#!/bin/sh\nif [ -n "$AICC_NODE_OUT" ]; then printf \'%s\\n%s\\n%s\' "$1" "$CCC_STATUS_URL_FILE" "$CLAUDE_MULTI_SESSION_ID" > "$AICC_NODE_OUT"; else cat > /dev/null; fi\n')
    fs.chmodSync(node, 0o755)
  })

  const statusCommand = new Function('tmuxPath', 'urlPath', 'shimPath', `${SETUP_SHELL_WORD_JS};return ${posixStatusLineCommandJs('s1', true)}`) as (t: string, u: string, s: string) => string

  for (const sh of SHELLS) {
    // The fix round: a plain home is the bytes the command always had, bare; the others are one quoted word.
    for (const name of ['plain_home-1.2', HOSTILE, ...POSIX_ONLY, ...TAKEN]) {
      it(`${sh}: the status line command under a home named ${JSON.stringify(name)} gives node the shim's path byte for byte`, () => {
        const home = path.join(base, name)
        const shim = path.join(home, '.claude', 'conductor-ssh-statusline.js')
        const url = path.join(home, '.claude', 'ccc-status-s1.url')
        const r = spawnSync(sh, ['-c', statusCommand('', url, shim)], { cwd: base, env: { PATH: `${bin}:/usr/bin:/bin`, AICC_NODE_OUT: out }, input: '', encoding: 'utf8', timeout: 30_000 })
        expect(readOut(), `${r.stdout}${r.stderr}`).toBe(`${shim}\n${url}\ns1`)
        expect(r.status).toBe(0)
      }, 60_000)
    }
  }
})

// Lane L7 part 2g (item F): the usual SSH path's setup line (getRemoteSetupCommand), exactly as the
// app types it, and its partner shell's folder line (partnerFolderLine), on the real sh family. A
// stand-in `node` reads the decoded script and drops it; a stand-in `clear` writes the folder the
// shell is in. HOME is the test's folder, so `~` is it. A name of the folder rule's set reaches
// `cd` byte for byte, as `~/<name>`, as a name under the home and as a whole path; a name outside
// it is refused before any line is made.
if (POSIX) describe('the usual SSH path\'s cd on the real sh family (lane L7 part 2g)', () => {
  let bin = ''
  beforeAll(() => {
    bin = path.join(base, 'usual-cd-bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'node'), '#!/bin/sh\ncat > /dev/null\n')
    // The folder alone, with no line end after it (`$(...)` drops pwd's own).
    fs.writeFileSync(path.join(bin, 'clear'), '#!/bin/sh\nprintf \'%s\' "$(pwd)" > "$AICC_CLEAR_OUT"\n')
    fs.chmodSync(path.join(bin, 'node'), 0o755)
    fs.chmodSync(path.join(bin, 'clear'), 0o755)
  })
  const run = (sh: string, line: string): { status: number | null; why: string } => {
    const r = spawnSync(sh, ['-c', line], { cwd: base, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: base, AICC_CLEAR_OUT: out }, input: '', encoding: 'utf8', timeout: 30_000 })
    return { status: r.status, why: `${r.stdout}${r.stderr}` }
  }
  const NAMES = [HOSTILE, ...POSIX_ONLY, ...TAKEN]
  const taken = NAMES.filter((n) => remoteFolderProblem(n, false) === null)

  it('takes the names of the rule\'s set, and they are not all ASCII', () => {
    expect(taken).toEqual([...POSIX_ONLY.filter((n) => n === '-dash first'), ...TAKEN])
  })

  for (const sh of SHELLS) {
    for (const name of taken) {
      for (const form of [`~/${name}`, name, `<base>/${name}`]) {
        it(`${sh}: ${JSON.stringify(form)} through the setup line and the partner's line reaches cd byte for byte`, () => {
          const folder = form.replace('<base>', base)
          const want = path.join(base, name)
          const setupLine = getRemoteSetupCommand('s1', folder, null, { includeConductorMcp: false }, 'n1')
          // Both lines are typed into the remote's line editor: ASCII only, whatever the folder's script (the fix round's MINOR 4).
          expect(setupLine).toMatch(/^[\x20-\x7e]+$/)
          const setup = run(sh, setupLine)
          expect(readOut(), setup.why).toBe(want)
          expect(setup.status).toBe(0)
          const partner = partnerFolderLine('s1-partner', { shellOnly: true }, { remotePath: folder })
          expect(partner).not.toBeNull()
          expect(partner).toMatch(/^[\x20-\x7e]+\r$/)
          const typed = run(sh, `${partner!.slice(0, -1)} && clear`)
          expect(readOut(), typed.why).toBe(want)
        }, 60_000)
      }
    }
  }

  for (const name of NAMES.filter((n) => !taken.includes(n))) {
    it(`${JSON.stringify(name)}: refused before a line is made, by the setup line and by the partner's`, () => {
      expect(() => getRemoteSetupCommand('s1', name, null, { includeConductorMcp: false }, 'n1')).toThrow(/^Refusing to build SSH setup command: the remote directory cannot /)
      expect(partnerFolderLine('s1-partner', { shellOnly: true }, { remotePath: name })).toBeNull()
    })
  }
})
