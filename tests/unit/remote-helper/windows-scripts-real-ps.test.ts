// HOST QUARANTINE: starts the real powershell.exe, git.exe and fsutil.exe, which read the account's profile folder and make folders in its local application data folder. [CI] Windows legs only -- never run on the owner's machine.
/**
 * Lane L8 part 1's fix round (review MINOR 3): the Windows table's scripts
 * that this lane wrote or changed (`files`, `cliread`, and the loaded `reads`
 * and `reviewread` with their fixed loader), run as a Windows machine runs
 * them: the exact command the app sends (C1), started with no shell, its
 * standard input as the app writes it. The unit tests read the texts; only a
 * real powershell.exe shows that they parse and do what they say. Runs on
 * the windows-2025 and windows-11-arm Test legs (ci.yml `windows_tests`, and
 * every pull request labelled ci-run); skipped everywhere else.
 *
 * The device folder is a throwaway one, `aicc\<random device id>\` in the
 * local application data folder every script finds (under the test's own
 * home, which tests/helpers/home-isolation.ts points the home variables
 * at), removed at the end with everything the scripts made in it. The
 * project folders are under the temporary folder. The profile folder is the
 * real one (.NET reads it from the logon, not the variables), so this test
 * writes nothing there: a home read reads only what is there anyway (its
 * AppData folder, which is not a file). The helper of `cliread` is a copy of this
 * Node (its three files' launch hash the one the script is given), which
 * runs a small script in place of the run mode and says what it was given.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  WINDOWS_COMMAND_PREFIX, WINDOWS_HELPER_FILES, WINDOWS_STATUS_MARKER,
  windowsLaunchHash, windowsLoadedExec, windowsScriptCommand, windowsUploadLines, type WindowsScriptName,
} from '../../../src/main/remote-helper/scripts-windows'

const WIN = process.platform === 'win32'
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const DID = randomBytes(16).toString('hex')
const INSTALL = randomBytes(16).toString('hex')
const SESSION = `rm${randomBytes(15).toString('hex')}`
const FOLDER = `0.1.0-${randomBytes(6).toString('hex')}`
const nonce = (): string => randomBytes(16).toString('hex')
const hex = (s: string | Buffer): string => Buffer.from(s).toString('hex')

interface Ran { code: number | null; stdout: string; stderr: string }

/** One exec: the command the app sends, started with no shell, with `stdin`. */
function ps(name: WindowsScriptName, values: readonly string[], stdin: Buffer | string = '', form: 1 | 2 = 1, cwd?: string): Promise<Ran> {
  const command = windowsScriptCommand(name, values, form)
  expect(command.startsWith(WINDOWS_COMMAND_PREFIX)).toBe(true)
  const args = command.slice('powershell.exe '.length).split(' ')
  return new Promise((resolve, reject) => {
    const child = spawn(POWERSHELL, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...(cwd ? { cwd } : {}) })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (b: Buffer) => out.push(b))
    child.stderr.on('data', (b: Buffer) => err.push(b))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }))
    child.stdin.on('error', () => {})
    child.stdin.end(stdin)
  })
}

/** A loaded script's exec (C3), as review.ts and host-reads.ts make it. */
function loaded(name: 'reads' | 'reviewread', n: string, input: string): Promise<Ran> {
  const exec = windowsLoadedExec(name, [n, DID, INSTALL], Buffer.from(input, 'utf8'))
  return ps(name, exec.values, exec.stdin)
}

/** The script's own result lines, with `AICC-RESULT <n> ` taken off. */
const results = (r: Ran, n: string): string[] => r.stdout.split(/\r?\n/).filter((l) => l.startsWith(`AICC-RESULT ${n} `)).map((l) => l.slice(`AICC-RESULT ${n} `.length))
/** The closing step's status (C1), or null when none was said. */
const statusOf = (r: Ran, n: string): number | null => { const m = new RegExp(`${WINDOWS_STATUS_MARKER} ${n} (-?\\d+)`).exec(r.stderr); return m ? Number(m[1]) : null }
const said = (r: Ran): string => `exit ${r.code}\n--- stdout\n${r.stdout}\n--- stderr\n${r.stderr}`

/** The folders a script finds by .NET, read by the same calls. */
function folders(): { local: string; profile: string } {
  const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', '[Environment]::GetFolderPath(28);[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)'], { encoding: 'utf8', windowsHide: true })
  const [local, profile] = r.stdout.split(/\r?\n/).map((l) => l.trim())
  if (!local || !profile) throw new Error(`the folders did not read: ${r.stdout} ${r.stderr}`)
  return { local, profile }
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}

function write(file: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

describe.skipIf(!WIN)('the Windows table\'s scripts under the real powershell.exe (lane L8 part 1)', () => {
  let B = ''
  let A = ''
  let madeB = false
  let root = ''
  /** The real profile folder, read only (the scripts' `$h`). */
  let PROFILE = ''
  const homeName = `.aicc-ps-${randomBytes(6).toString('hex')}`
  /** No run's own folder (cli-<N>, rv-<N>) is left in the device folder. */
  const noRunFolders = (): string[] => fs.readdirSync(A).filter((n) => /^(cli|rv)-/.test(n))

  beforeAll(() => {
    const { local, profile } = folders()
    B = path.join(local, 'aicc')
    madeB = !fs.existsSync(B)
    A = path.join(B, DID)
    fs.mkdirSync(A, { recursive: true })
    // The device folder's owner file, as install writes it (scripts-windows.ts W_MARK).
    fs.writeFileSync(path.join(A, 'owner'), `aicc-owner 1 ${DID} ${INSTALL}`)
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-ps-')))
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"commonjs"}\n')
    PROFILE = profile
  })

  afterAll(() => {
    for (const p of [A, root]) if (p) fs.rmSync(p, { recursive: true, force: true })
    if (madeB && B && fs.existsSync(B) && fs.readdirSync(B).length === 0) fs.rmdirSync(B)
  })

  // ── files ─────────────────────────────────────────────────────────────────
  describe('files: the session\'s own files', () => {
    const sessionDir = (): string => path.join(A, 'sessions', SESSION)
    const run = (files: Array<[string, string]>, cut = 0): Promise<Ran> => {
      const bytes = Buffer.concat(files.map(([, c]) => Buffer.from(c, 'utf8')))
      const layout = files.map(([n, c]) => `${n}:${Buffer.byteLength(c)}`).join(',')
      const n = nonce()
      return ps('files', [n, DID, INSTALL, SESSION, layout], windowsUploadLines(bytes.subarray(0, bytes.length - cut))).then((r) => Object.assign(r, { n }))
    }

    it('writes each file whole; a file there already is replaced in one step; no staging file is left', async () => {
      for (const content of [['{"a":"é"}\n', '{}\n'], ['{"b":2}\n', '{"mcp":{}}\n']]) {
        const r = await run([['settings.json', content[0]], ['mcp.json', content[1]]]) as Ran & { n: string }
        expect(results(r, r.n), said(r)).toEqual(['end ok'])
        expect(statusOf(r, r.n), said(r)).toBe(0)
        expect(fs.readFileSync(path.join(sessionDir(), 'settings.json'), 'utf8')).toBe(content[0])
        expect(fs.readFileSync(path.join(sessionDir(), 'mcp.json'), 'utf8')).toBe(content[1])
        expect(fs.readdirSync(sessionDir()).sort()).toEqual(['mcp.json', 'settings.json'])
      }
    }, 120_000)

    it('a short upload writes nothing; a folder by a file\'s name is refused', async () => {
      const short = await run([['short.json', '{"x":1}\n']], 2) as Ran & { n: string }
      expect(results(short, short.n), said(short)).toEqual(['end refused short-upload'])
      expect(fs.existsSync(path.join(sessionDir(), 'short.json'))).toBe(false)
      fs.mkdirSync(path.join(sessionDir(), 'folder.json'), { recursive: true })
      const folder = await run([['folder.json', '{}\n']]) as Ran & { n: string }
      expect(results(folder, folder.n), said(folder)).toEqual(['end refused file-is-a-folder'])
      expect(statusOf(folder, folder.n), said(folder)).toBe(0)
    }, 120_000)
  })

  // ── cliread ───────────────────────────────────────────────────────────────
  describe('cliread: a CLI read through the helper', () => {
    let H = ''
    let cwd = ''

    beforeAll(() => {
      const q = path.join(A, 'helper', FOLDER)
      // The helper: this Node, which runs `run` in its folder (cwd) as the run mode's stand-in.
      write(path.join(q, WINDOWS_HELPER_FILES[0]), fs.readFileSync(process.execPath))
      for (const f of WINDOWS_HELPER_FILES.slice(1)) write(path.join(q, f), `stand-in ${f}\n`)
      H = windowsLaunchHash(WINDOWS_HELPER_FILES.map((f) => createHash('sha256').update(fs.readFileSync(path.join(q, f))).digest('hex')))
      cwd = path.join(root, 'cli')
      write(path.join(cwd, 'run'), [
        "const fs = require('fs')",
        "const home = process.env.TOOL_HOME || ''",
        // Node takes the run mode's first word (`run`) as this script's name.
        "process.stdout.write('AICC-PS-ARGS ' + require('path').basename(process.argv[1]) + ' ' + process.argv.slice(2).join(' ') + '\\n')",
        "process.stdout.write('AICC-PS-HOME ' + (home && fs.existsSync(home) ? 'there' : 'gone') + ' ' + home + '\\n')",
        "let input = ''",
        "process.stdin.on('data', (b) => { input += b })",
        "process.stdin.on('end', () => { process.stdout.write('AICC-PS-STDIN ' + input.trim() + '\\n'); process.exit(7) })",
        '',
      ].join('\n'))
    })

    it('in both forms: the hash line, the helper started with the run mode\'s words, the variable naming its own private folder, the exec\'s standard input, its status; the folder gone after', async () => {
      for (const form of [1, 2] as const) {
        const n = nonce()
        const r = await ps('cliread', [n, DID, INSTALL, FOLDER, H, 'TOOL_HOME'], 'the input\n', form, cwd)
        const home = path.join(A, `cli-${n}`, 'home')
        expect(r.stdout, said(r)).toContain(`AICC-HASH ${n} ok ${H}`)
        expect(r.stdout, said(r)).toContain(`AICC-PS-ARGS run --nonce ${n} --timeout `)
        expect(r.stdout, said(r)).toContain(`AICC-PS-HOME there ${home}`)
        expect(r.stdout, said(r)).toContain('AICC-PS-STDIN the input')
        expect(statusOf(r, n), said(r)).toBe(7)
        expect(r.code, said(r)).toBe(7)
        expect(fs.existsSync(path.join(A, `cli-${n}`)), `form ${form}`).toBe(false)
      }
      expect(noRunFolders()).toEqual([])
    }, 180_000)

    it('a read of the same nonce under way is refused (busy) and its folder left alone; a launch hash that does not match starts nothing and makes no folder', async () => {
      const n = nonce()
      fs.mkdirSync(path.join(A, `cli-${n}`))
      const busy = await ps('cliread', [n, DID, INSTALL, FOLDER, H, 'TOOL_HOME'], '', 1, cwd)
      expect(results(busy, n), said(busy)).toEqual(['end refused busy'])
      expect(busy.stdout).not.toContain('AICC-PS-ARGS')
      expect(fs.existsSync(path.join(A, `cli-${n}`))).toBe(true)
      fs.rmdirSync(path.join(A, `cli-${n}`))
      const m = nonce()
      const wrong = await ps('cliread', [m, DID, INSTALL, FOLDER, 'f'.repeat(64), 'TOOL_HOME'], '', 1, cwd)
      expect(wrong.stdout, said(wrong)).toContain(`AICC-HASH ${m} mismatch ${H}`)
      expect(statusOf(wrong, m), said(wrong)).toBe(97)
      expect(wrong.stdout).not.toContain('AICC-PS-ARGS')
      expect(noRunFolders()).toEqual([])
    }, 120_000)
  })

  // ── reads (loaded) ────────────────────────────────────────────────────────
  describe('reads: a launch\'s host reads, through the fixed loader', () => {
    let proj = ''
    let repo = ''

    beforeAll(() => {
      proj = path.join(root, 'proj')
      write(path.join(proj, '.claude', 'settings.local.json'), '{"local":true}\n')
      write(path.join(root, 'elsewhere', 'x.json'), '{"elsewhere":true}\n')
      fs.symlinkSync(path.join(root, 'elsewhere'), path.join(proj, '.claude', 'linked'), 'junction')
      fs.mkdirSync(path.join(proj, '.claude', 'folder.json'))
      repo = path.join(root, 'repo')
      write(path.join(repo, '.claude', 'settings.json'), '{"checkout":true}\n')
      fs.mkdirSync(path.join(repo, 'sub'), { recursive: true })
      git(repo, 'init', '-q')
    })

    it('reads the cwd and checkout files the sh table reads; one through a junction or not a file is skipped with why (a home one too); one not there says nothing', async () => {
      const n = nonce()
      const input = [proj, 'home AppData', 'cwd .claude/settings.local.json', 'cwd .claude/linked/x.json', 'cwd .claude/folder.json', 'cwd .claude/none.json', `home ${homeName}/none.json`, ''].join('\n')
      const r = await loaded('reads', n, input)
      expect(results(r, n), said(r)).toEqual([
        'f0 skip type',
        `f1 ok ${hex('{"local":true}\n')}`,
        'f2 skip link',
        'f3 skip type',
        'end ok',
      ])
      expect(statusOf(r, n), said(r)).toBe(0)
      // The checkout root: the git top level above the session folder.
      const c = nonce()
      const checkout = await loaded('reads', c, [path.join(repo, 'sub'), 'checkout .claude/settings.json', ''].join('\n'))
      expect(results(checkout, c), said(checkout)).toEqual([`f0 ok ${hex('{"checkout":true}\n')}`, 'end ok'])
    }, 120_000)

    it('a session folder through a junction, or the profile folder, reads no cwd file; a text that does not hash to J is refused before any of it runs', async () => {
      fs.symlinkSync(proj, path.join(root, 'proj-link'), 'junction')
      const n = nonce()
      const linked = await loaded('reads', n, [path.join(root, 'proj-link'), 'cwd .claude/settings.local.json', ''].join('\n'))
      expect(results(linked, n), said(linked)).toEqual(['end ok'])
      const h = nonce()
      const home = await loaded('reads', h, [PROFILE, 'cwd AppData', ''].join('\n'))
      expect(results(home, h), said(home)).toEqual(['end ok'])
      // The loader with another text on standard input: refused, nothing read.
      const b = nonce()
      const exec = windowsLoadedExec('reads', [b, DID, INSTALL], Buffer.from([proj, 'cwd .claude/settings.local.json', ''].join('\n'), 'utf8'))
      const other = windowsLoadedExec('reads', [b, DID, INSTALL], Buffer.from([proj, 'home .ssh/id_ed25519', ''].join('\n'), 'utf8'))
      const bad = await ps('reads', exec.values, other.stdin)
      expect(results(bad, b), said(bad)).toEqual(['end refused bad-text'])
      expect(statusOf(bad, b), said(bad)).toBe(0)
    }, 120_000)

    it('a session folder on a share, with and without a trailing backslash, reads no cwd or checkout file; the home reads still run (lane L7 part 2b, from L8 part 1)', async () => {
      const lines = (folder: string): string => [folder, 'home AppData', 'cwd .claude/settings.local.json', 'checkout .claude/settings.json', `home ${homeName}/none.json`, ''].join('\n')
      // A share that is not there. These two rows prove only that the reads
      // end with no error and status 0: with no such share, a read that did
      // look at it would find nothing either (lane L7 part 2b's fix round,
      // review NIT 10). That a share's files are not read is proved by the
      // machine's own administrative share below, whose files are there.
      for (const share of ['\\\\server\\share\\proj', '\\\\server\\share\\proj\\']) {
        const n = nonce()
        const r = await loaded('reads', n, lines(share))
        expect(results(r, n), `${share}\n${said(r)}`).toEqual(['f0 skip type', 'end ok'])
        expect(statusOf(r, n), said(r)).toBe(0)
      }
      // The machine's own administrative share of this test's project
      // folder, which holds the files the drive paths read (the first
      // test): this process reads one through the share, the script reads
      // neither.
      const onShare = (p: string): string => {
        const d = /^([A-Za-z]):\\(.*)$/.exec(p)
        if (!d) throw new Error(`not a drive path: ${p}`)
        return `\\\\localhost\\${d[1]}$\\${d[2]}`
      }
      const viaShare = onShare(proj)
      expect(fs.readFileSync(path.join(viaShare, '.claude', 'settings.local.json'), 'utf8')).toBe('{"local":true}\n')
      for (const share of [viaShare, `${viaShare}\\`]) {
        const n = nonce()
        const r = await loaded('reads', n, lines(share))
        expect(results(r, n), `${share}\n${said(r)}`).toEqual(['f0 skip type', 'end ok'])
        expect(statusOf(r, n), said(r)).toBe(0)
      }
      const c = nonce()
      const checkout = await loaded('reads', c, [onShare(path.join(repo, 'sub')), 'checkout .claude/settings.json', ''].join('\n'))
      expect(results(checkout, c), said(checkout)).toEqual(['end ok'])
    }, 120_000)
  })

  // ── reviewread (loaded) ───────────────────────────────────────────────────
  describe('reviewread: a review\'s read of the change, through the fixed loader', () => {
    let repo = ''

    beforeAll(() => {
      repo = path.join(root, 'review')
      write(path.join(repo, 'src', 'a.ts'), 'export const a = 1\n')
      write(path.join(repo, 'README.md'), '# r\n')
      git(repo, 'init', '-q')
      git(repo, 'add', '-A')
      git(repo, 'commit', '-q', '-m', 'one')
      write(path.join(repo, 'src', 'a.ts'), 'export const a = 2\n')
      git(repo, 'commit', '-q', '-am', 'two')
      write(path.join(repo, 'src', 'a.ts'), 'export const a = 3\n')
      write(path.join(repo, 'bin.dat'), Buffer.from([1, 0, 2]))
      write(path.join(root, 'outside', 'x.txt'), 'x\n')
      fs.symlinkSync(path.join(root, 'outside'), path.join(repo, 'linked'), 'junction')
      fs.linkSync(path.join(repo, 'README.md'), path.join(repo, 'README-2.md'))
      fs.symlinkSync(repo, path.join(root, 'review-link'), 'junction')
    })

    const read = async (cwd: string, mode: string, ...more: string[]): Promise<{ r: Ran; n: string; lines: string[] }> => {
      const n = nonce()
      const r = await loaded('reviewread', n, [cwd, mode, ...more, ''].join('\n'))
      expect(statusOf(r, n), said(r)).toBe(0)
      return { r, n, lines: results(r, n) }
    }

    it('mode paths: a file\'s text, a binary file named as binary; its own folder gone after', async () => {
      const { r, lines } = await read(repo, 'paths', 'src/a.ts', 'bin.dat')
      expect(lines, said(r)).toEqual([`file ${hex('src/a.ts')} ${hex('export const a = 3\n')}`, `binary ${hex('bin.dat')}`, 'end ok'])
      expect(noRunFolders()).toEqual([])
    }, 120_000)

    it('mode paths refuses, naming the file: outside, through a junction, a hard link, a device name, a folder, a file not there', async () => {
      const cases: Array<[string, string]> = [
        ['../outside/x.txt', 'file-outside'], ['linked/x.txt', 'file-through-link'], ['README-2.md', 'file-hard-link'],
        ['nul', 'file-not-a-file'], ['src', 'file-folder'], ['src/none.ts', 'file-not-found'],
      ]
      for (const [name, word] of cases) {
        const { r, lines } = await read(repo, 'paths', name)
        expect(lines, `${name}\n${said(r)}`).toEqual([`path ${hex(name)}`, `end refused ${word}`])
      }
      expect(noRunFolders()).toEqual([])
    }, 240_000)

    it('mode working: the working tree against HEAD through its private git folder; mode range: tree against tree', async () => {
      const working = await read(repo, 'working')
      const diff = Buffer.from(working.lines.find((l) => l.startsWith('diff '))?.slice(5) ?? '', 'hex').toString('utf8')
      expect(working.lines.at(-1), said(working.r)).toBe('end ok')
      expect(diff, said(working.r)).toContain('-export const a = 2')
      expect(diff, said(working.r)).toContain('+export const a = 3')
      const range = await read(repo, 'range', 'HEAD~1..HEAD')
      const rdiff = Buffer.from(range.lines.find((l) => l.startsWith('diff '))?.slice(5) ?? '', 'hex').toString('utf8')
      expect(range.lines.at(-1), said(range.r)).toBe('end ok')
      expect(rdiff, said(range.r)).toContain('-export const a = 1')
      expect(rdiff, said(range.r)).toContain('+export const a = 2')
      expect(noRunFolders()).toEqual([])
    }, 180_000)

    it('a project folder through a junction, or the profile folder, is refused; a range that is not one, or a mode that is not one, too; no folder is left', async () => {
      expect((await read(path.join(root, 'review-link'), 'working')).lines).toEqual(['end refused project-through-link'])
      expect((await read(PROFILE, 'working')).lines).toEqual(['end refused project-is-home'])
      expect((await read(repo, 'range', '--output=x')).lines).toEqual(['end refused bad-range'])
      expect((await read(repo, 'blame')).lines).toEqual(['end refused bad-mode'])
      expect(noRunFolders()).toEqual([])
    }, 180_000)
  })
})
