// HOST QUARANTINE: starts the real powershell.exe, pwsh.exe, Git for Windows' bash.exe, git.exe, fsutil.exe and cmd.exe, which read the account's profile folder and make folders in its local application data folder. [CI] Windows legs only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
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
 * AppData folder, which is not a file), and lane L8 part 2's account
 * scripts run with that one call made a throwaway folder under the test's
 * own home (their describe says how). The helper of `cliread` is a copy of this
 * Node (its three files' launch hash the one the script is given), which
 * runs a small script in place of the run mode and says what it was given.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  WINDOWS_COMMAND_PREFIX, WINDOWS_HELPER_FILES, WINDOWS_PRIVATE_DROP, WINDOWS_PRIVATE_LEFT, WINDOWS_STATUS_MARKER,
  buildWindowsScript, windowsCommandOf, windowsLaunchHash, windowsLoadedExec, windowsLoadedHash, windowsScriptLoaded, windowsLoadedText, windowsScriptCommand, windowsScriptSpec, windowsScriptText,
  windowsUploadLines, type WindowsScriptName,
} from '../../../src/main/remote-helper/scripts-windows'
import { PLUGIN_FLAT_NAMES, PLUGIN_TREE, pluginFlatFiles } from '../../../src/main/canvas/canvas-plugin-text'
import { helperHookCommand, helperHookCommandForPowerShell, helperStatusCommand, type HelperHookTarget } from '../../../src/main/hooks/helper-hook-commands'

const WIN = process.platform === 'win32'
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const DID = randomBytes(16).toString('hex')
const INSTALL = randomBytes(16).toString('hex')
const SESSION = `rm${randomBytes(15).toString('hex')}`
const FOLDER = `0.1.0-${randomBytes(6).toString('hex')}`
/** The budget of a hook that copies this Node (about 90 MB) and hashes it, as each test here has: under the
 *  10 s default, the cliread hook ran out on windows-2025 (run 49104814261, the beta.38 harness contract lane). */
const COPIES_NODE_MS = 120_000
const nonce = (): string => randomBytes(16).toString('hex')
const hex = (s: string | Buffer): string => Buffer.from(s).toString('hex')

interface Ran { code: number | null; stdout: string; stderr: string }

/** One exec: the command the app sends, started with no shell, with `stdin`. */
function ps(name: WindowsScriptName, values: readonly string[], stdin: Buffer | string = '', form: 1 | 2 = 1, cwd?: string): Promise<Ran> {
  return psCommand(windowsScriptCommand(name, values, form), stdin, cwd)
}

/** One exec of a command the app's builder made, or one made from a script text on purpose (a value the app would not send). */
function psCommand(command: string, stdin: Buffer | string = '', cwd?: string): Promise<Ran> {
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

  // ── plugin (2.1.3-beta.42, PARI42 PR 6, D45) ──────────────────────────────
  describe('plugin: the session\'s plugin tree, from the files the files script wrote flat', () => {
    const sessionDir = (): string => path.join(A, 'sessions', SESSION)
    const ALL = PLUGIN_FLAT_NAMES.join(',')
    const FILES: Array<[string, string]> = [['settings.json', '{}\n'], ...pluginFlatFiles('text').map((f): [string, string] => [f.name, f.content])]
    const upload = (files: Array<[string, string]>): Promise<Ran & { n: string }> => {
      const n = nonce()
      const layout = files.map(([name, c]) => `${name}:${Buffer.byteLength(c)}`).join(',')
      return ps('files', [n, DID, INSTALL, SESSION, layout], windowsUploadLines(Buffer.concat(files.map(([, c]) => Buffer.from(c, 'utf8'))))).then((r) => Object.assign(r, { n }))
    }
    const plugin = (names: string, sid = SESSION): Promise<Ran & { n: string }> => {
      const n = nonce()
      return ps('plugin', [n, DID, INSTALL, sid, names]).then((r) => Object.assign(r, { n }))
    }

    it('moves the four into plugin\\ with their text, the flat names gone; run again it replaces them; the session\'s end takes the tree with the folder', async () => {
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      const up = await upload(FILES)
      expect(results(up, up.n), said(up)).toEqual(['end ok'])
      const r = await plugin(ALL)
      expect(results(r, r.n), said(r)).toEqual(['end ok'])
      expect(statusOf(r, r.n), said(r)).toBe(0)
      for (const [flat, rel] of PLUGIN_TREE) {
        expect(fs.readFileSync(path.join(sessionDir(), 'plugin', ...rel.split('/')), 'utf8')).toBe(FILES.find(([n]) => n === flat)![1])
        expect(fs.existsSync(path.join(sessionDir(), flat)), `${flat} is moved`).toBe(false)
      }
      expect(fs.readdirSync(sessionDir()).sort()).toEqual(['plugin', 'settings.json'])
      const newer = FILES.map(([n, c]): [string, string] => (n === 'sk-plan.md' ? [n, `${c}more\n`] : [n, c]))
      const again = await upload(newer)
      expect(results(again, again.n), said(again)).toEqual(['end ok'])
      const second = await plugin(ALL)
      expect(results(second, second.n), said(second)).toEqual(['end ok'])
      expect(fs.readFileSync(path.join(sessionDir(), 'plugin', 'skills', 'canvas-plan', 'SKILL.md'), 'utf8')).toBe(newer.find(([n]) => n === 'sk-plan.md')![1])
      const n = nonce()
      const end = await ps('unsession', [n, DID, INSTALL, SESSION])
      expect(results(end, n), said(end)).toEqual(['end ok'])
      expect(fs.existsSync(sessionDir())).toBe(false)
    }, 180_000)

    it('a name outside the closed four is not sent at all (the value\'s pattern), and moves nothing; a missing file, a folder in a file\'s place and no session folder are each said', async () => {
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      const up = await upload([...FILES, ['evil.md', 'x']])
      expect(results(up, up.n), said(up)).toEqual(['end ok'])
      // The Windows command is not built for a name outside the four (the sh script's own refusal of one is tried in plugin-folder-sh.test.ts).
      for (const names of ['evil.md', 'plugin.json,evil.md', 'settings.json']) expect(() => windowsScriptCommand('plugin', [nonce(), DID, INSTALL, SESSION, names], 1), names).toThrow()
      for (const flat of ['evil.md', 'settings.json', 'plugin.json']) expect(fs.existsSync(path.join(sessionDir(), flat)), flat).toBe(true)
      expect(fs.existsSync(path.join(sessionDir(), 'plugin'))).toBe(false)
      fs.rmSync(path.join(sessionDir(), 'sk-vision.md'))
      const missing = await plugin('sk-vision.md')
      expect(results(missing, missing.n), said(missing)).toEqual(['end refused plugin-file-missing'])
      fs.mkdirSync(path.join(sessionDir(), 'plugin', '.claude-plugin', 'plugin.json'), { recursive: true })
      const folder = await plugin('plugin.json')
      expect(results(folder, folder.n), said(folder)).toEqual(['end refused file-is-a-folder'])
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      const none = await plugin(ALL)
      expect(results(none, none.n), said(none)).toEqual(['end refused no-session-folder'])
    }, 180_000)

    // Found by the review of the pull request: the sh script's test tries a link where a folder of the tree goes, the Windows one did
    // not, and nothing here read the access list of the tree the script makes. A junction is a reparse point: AiccPv refuses it, so
    // the script says the folder is not private and writes nothing through it. The same order of the tree as the script makes it:
    // plugin\, then each name's folders from the outside in.
    const TREE_FOLDERS = ['plugin', ...new Set(PLUGIN_TREE.flatMap(([, rel]) => { const parts = rel.split('/').slice(0, -1); return parts.map((_, i) => `plugin\\${parts.slice(0, i + 1).join('\\')}`) }))]

    it('a junction where plugin\\ or a folder of its tree goes is refused as not private, and nothing is written through it', async () => {
      expect(TREE_FOLDERS.length, TREE_FOLDERS.join(' ')).toBeGreaterThanOrEqual(4)
      for (const [i, place] of TREE_FOLDERS.entries()) {
        fs.rmSync(sessionDir(), { recursive: true, force: true })
        const up = await upload(FILES)
        expect(results(up, up.n), said(up)).toEqual(['end ok'])
        const outside = path.join(root, `plugin-outside-${i}`)
        fs.mkdirSync(outside, { recursive: true })
        const at = path.join(sessionDir(), place)
        fs.mkdirSync(path.dirname(at), { recursive: true })
        fs.symlinkSync(outside, at, 'junction')
        const r = await plugin(ALL)
        expect(results(r, r.n), `${place}: ${said(r)}`).toEqual(['end refused plugin-folder-not-private'])
        expect(statusOf(r, r.n), said(r)).toBe(0)
        expect(fs.readdirSync(outside), `${place}: nothing is written through the junction`).toEqual([])
      }
      fs.rmSync(sessionDir(), { recursive: true, force: true })
    }, 240_000)

    it('the tree it makes is private: each folder of it passes the access-list check the script itself makes (AiccPv\'s two patterns over its SDDL)', async () => {
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      const up = await upload(FILES)
      expect(results(up, up.n), said(up)).toEqual(['end ok'])
      const r = await plugin(ALL)
      expect(results(r, r.n), said(r)).toEqual(['end ok'])
      const folders = TREE_FOLDERS.map((p) => path.join(sessionDir(), p))
      for (const p of folders) expect(fs.statSync(p).isDirectory(), p).toBe(true)
      const read = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', "[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;foreach($p in $env:AICC_TREE.Split('|')){([IO.DirectoryInfo]$p).GetAccessControl().GetSecurityDescriptorSddlForm(6)}"], { encoding: 'utf8', windowsHide: true, env: { ...process.env, AICC_TREE: folders.join('|') } })
      const [sid, ...sddl] = read.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '')
      expect(sddl.length, `${read.stdout} ${read.stderr}`).toBe(folders.length)
      for (const [i, one] of sddl.entries()) {
        const left = one.split(sid).join('LA').replace(new RegExp(WINDOWS_PRIVATE_DROP, 'g'), '')
        expect(new RegExp(WINDOWS_PRIVATE_LEFT).test(left), `${folders[i]} is not private: ${one}`).toBe(true)
      }
      fs.rmSync(sessionDir(), { recursive: true, force: true })
    }, 180_000)

    it('the script\'s own table refuses a name outside the four when the value is let through (the app\'s pattern is not the only gate); nothing is made or moved', async () => {
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      const up = await upload([...FILES, ['evil.md', 'x']])
      expect(results(up, up.n), said(up)).toEqual(['end ok'])
      const spec = windowsScriptSpec('plugin')
      const loose = { ...spec, values: [...spec.values.slice(0, -1), { ...spec.values[spec.values.length - 1], re: /^[a-z.,-]+$/ }] }
      for (const names of ['evil.md', `${ALL},evil.md`, 'settings.json']) {
        const n = nonce()
        const r = await psCommand(windowsCommandOf(buildWindowsScript('plugin', loose, [n, DID, INSTALL, SESSION, names])))
        expect(results(r, n), `${names}: ${said(r)}`).toEqual(['end refused bad-plugin-name'])
        expect(fs.existsSync(path.join(sessionDir(), 'plugin')), names).toBe(false)
      }
      for (const flat of PLUGIN_FLAT_NAMES) expect(fs.existsSync(path.join(sessionDir(), flat)), `${flat} is not moved`).toBe(true)
      fs.rmSync(sessionDir(), { recursive: true, force: true })
    }, 180_000)
  })

  // ── LEFT44 (c): a skill not sent leaves the tree; homeskills ──────────────
  // `homeskills` writes under the profile folder, which .NET reads from the logon: as the account scripts below, its text runs with
  // that one call made a throwaway folder. Every other line is the app's.
  describe('the skills at a later start (LEFT44 (c))', () => {
    const sessionDir = (): string => path.join(A, 'sessions', SESSION)
    const FILES: Array<[string, string]> = [['settings.json', '{}\n'], ...pluginFlatFiles('text').map((f): [string, string] => [f.name, f.content]), ['sk-mark', 'mark\n']]
    const upload = async (files: Array<[string, string]>): Promise<void> => {
      const n = nonce()
      const layout = files.map(([name, c]) => `${name}:${Buffer.byteLength(c)}`).join(',')
      const r = await ps('files', [n, DID, INSTALL, SESSION, layout], windowsUploadLines(Buffer.concat(files.map(([, c]) => Buffer.from(c, 'utf8')))))
      expect(results(r, n), said(r)).toEqual(['end ok'])
    }
    const run = async (name: 'plugin' | 'homeskills', values: string[], profile?: string): Promise<string[]> => {
      const n = nonce()
      const all = [n, DID, INSTALL, SESSION, ...values]
      const sandboxed = (text: string): string => {
        if (!profile) return text
        const call = '[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)'
        expect(text).toContain(call)
        return text.split(call).join(`'${profile}'`)
      }
      if (!windowsScriptLoaded(name)) return results(await psCommand(windowsCommandOf(sandboxed(windowsScriptText(name, all)))), n)
      // A loaded script: its text on standard input, that text's hash in the loader.
      const text = sandboxed(windowsLoadedText(name, windowsScriptSpec(name), all))
      const loader = windowsScriptText(name, all).replace(/\$J = '[0-9a-f]{64}'/, `$J = '${windowsLoadedHash(text)}'`)
      return results(await psCommand(windowsCommandOf(loader), windowsUploadLines(Buffer.from(text, 'ascii'))), n)
    }

    it('plugin: the file of a skill this start was not sent is deleted from the tree an earlier start made', async () => {
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      await upload(FILES.slice(0, -1))
      expect(await run('plugin', [PLUGIN_FLAT_NAMES.join(',')])).toEqual(['end ok'])
      await upload(FILES.slice(0, -1).filter(([name]) => name !== 'sk-vision.md'))
      expect(await run('plugin', ['plugin.json,sk-canvas.md,sk-plan.md'])).toEqual(['end ok'])
      const skills = path.join(sessionDir(), 'plugin', 'skills')
      expect(fs.existsSync(path.join(skills, 'conductor-vision', 'SKILL.md'))).toBe(false)
      expect(fs.existsSync(path.join(skills, 'canvas-plan', 'SKILL.md'))).toBe(true)
      fs.rmSync(sessionDir(), { recursive: true, force: true })
    }, 180_000)

    it('homeskills: each skill into the CLI\'s own folder with the mark; a folder without the mark is left; `-` takes the app\'s away', async () => {
      const profile = fs.mkdtempSync(path.join(root, 'profile-'))
      const dir = path.join(profile, '.codex', 'skills')
      write(path.join(dir, 'agent-canvas', 'SKILL.md'), 'mine\n')
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      await upload(FILES)
      expect(await run('homeskills', ['.codex', 'sk-canvas.md,sk-plan.md,sk-vision.md'], profile)).toEqual(['own skill', 'end ok'])
      expect(fs.readFileSync(path.join(dir, 'agent-canvas', 'SKILL.md'), 'utf8')).toBe('mine\n')
      expect(fs.readFileSync(path.join(dir, 'canvas-plan', 'SKILL.md'), 'utf8')).toBe(FILES.find(([name]) => name === 'sk-plan.md')![1])
      expect(fs.readFileSync(path.join(dir, 'conductor-vision', '.ai-code-conductor-skill'), 'utf8')).toBe('mark\n')
      expect(await run('homeskills', ['.codex', '-'], profile)).toEqual(['end ok'])
      expect(fs.readdirSync(dir)).toEqual(['agent-canvas'])
      fs.rmSync(sessionDir(), { recursive: true, force: true })
    }, 180_000)

    it('homeskills: a skill that cannot be placed keeps no skill that is not named from being taken away', async () => {
      const profile = fs.mkdtempSync(path.join(root, 'profile-'))
      const dir = path.join(profile, '.codex', 'skills')
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      await upload(FILES)
      expect(await run('homeskills', ['.codex', 'sk-canvas.md,sk-plan.md,sk-vision.md'], profile)).toEqual(['end ok'])
      // The first of the three cannot be written: a folder is where its file goes.
      const blocked = path.join(dir, 'agent-canvas', 'SKILL.md')
      fs.rmSync(blocked)
      fs.mkdirSync(blocked)
      await upload(FILES)
      expect(await run('homeskills', ['.codex', 'sk-canvas.md'], profile)).toEqual(['end refused cannot-place'])
      expect(fs.readdirSync(dir)).toEqual(['agent-canvas'])
      fs.rmSync(sessionDir(), { recursive: true, force: true })
    }, 180_000)

    it('homeskills: a junction at the skills folder is left alone and said so', async () => {
      const profile = fs.mkdtempSync(path.join(root, 'profile-'))
      const elsewhere = fs.mkdtempSync(path.join(root, 'elsewhere-'))
      fs.mkdirSync(path.join(profile, '.codex'))
      fs.symlinkSync(elsewhere, path.join(profile, '.codex', 'skills'), 'junction')
      fs.rmSync(sessionDir(), { recursive: true, force: true })
      await upload(FILES)
      expect(await run('homeskills', ['.codex', 'sk-plan.md'], profile)).toEqual(['skills linked', 'end ok'])
      expect(fs.readdirSync(elsewhere)).toEqual([])
      fs.rmSync(sessionDir(), { recursive: true, force: true })
    }, 180_000)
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
    }, COPIES_NODE_MS)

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

  // ── field, accounts, account, signout (lane L8 part 2) ────────────────────
  // The account scripts find the profile folder by .NET, which reads the
  // logon's, never the variables; this test writes nothing there. So each of
  // their texts runs with one change: that call is a throwaway folder under
  // the test's own home (beside the local application data folder the
  // scripts find, so it carries the same access list), and the loader's `J`
  // is that text's hash. Every other line is the app's.
  describe('the account scripts: field, accounts, account and signout (lane L8 part 2)', () => {
    let H = ''
    let cwd = ''
    let bin = ''
    let SBX = ''
    const PROFILE_CALL = '[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)'
    const ID = (s: string): string => `t${randomBytes(6).toString('hex')}-${s}`
    const P1 = ID('one'), P2 = ID('two'), P3 = ID('three')
    const CONF = `.aicc-ps-conf-${randomBytes(4).toString('hex')}`
    const CLI = `zz${randomBytes(4).toString('hex')}`
    const accountsDir = (): string => path.join(SBX, '.aicc', 'accounts')

    /** A loaded account script, its profile folder the sandbox's. */
    function sandboxed(name: 'accounts' | 'account' | 'signout', values: readonly string[], env?: NodeJS.ProcessEnv): Promise<Ran> {
      const text = windowsLoadedText(name, windowsScriptSpec(name), values)
      expect(text).toContain(PROFILE_CALL)
      const swapped = text.split(PROFILE_CALL).join(`'${SBX}'`)
      const loader = windowsScriptText(name, values).replace(/\$J = '[0-9a-f]{64}'/, `$J = '${windowsLoadedHash(swapped)}'`)
      const args = windowsCommandOf(loader).slice('powershell.exe '.length).split(' ')
      return new Promise((resolve, reject) => {
        const child = spawn(POWERSHELL, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd, ...(env ? { env } : {}) })
        const out: Buffer[] = []
        const err: Buffer[] = []
        child.stdout.on('data', (b: Buffer) => out.push(b))
        child.stderr.on('data', (b: Buffer) => err.push(b))
        child.on('error', reject)
        child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }))
        child.stdin.on('error', () => {})
        child.stdin.end(windowsUploadLines(Buffer.from(swapped, 'ascii')))
      })
    }
    const fieldLines = (r: Ran, n: string): string[] => r.stdout.split(/\r?\n/).filter((l) => l.startsWith(`AICC-FIELD ${n} `) || l.startsWith('{')).map((l) => l.replace(`AICC-FIELD ${n} `, ''))
    const accountVals = (n: string, id: string, mode: string, settings = 'keep', bytes = '-', held = 'any', firstRun = '-'): string[] => [n, DID, INSTALL, id, mode, CONF, 'projects,memory', 'CLAUDE.md', 'settings.json', settings, held, bytes, firstRun]
    const withCli = (): NodeJS.ProcessEnv => {
      const env: NodeJS.ProcessEnv = { ...process.env }
      for (const k of Object.keys(env)) if (k.toLowerCase() === 'path') delete env[k]
      return { ...env, Path: `${bin};${path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')}` }
    }

    beforeAll(() => {
      const q = path.join(A, 'helper', FOLDER)
      // The helper: this Node, which runs `field` in its folder (cwd) as the field mode's stand-in.
      write(path.join(q, WINDOWS_HELPER_FILES[0]), fs.readFileSync(process.execPath))
      for (const f of WINDOWS_HELPER_FILES.slice(1)) write(path.join(q, f), `stand-in ${f}\n`)
      H = windowsLaunchHash(WINDOWS_HELPER_FILES.map((f) => createHash('sha256').update(fs.readFileSync(path.join(q, f))).digest('hex')))
      cwd = path.join(root, 'acct')
      write(path.join(cwd, 'field'), "process.stdout.write(JSON.stringify({ args: process.argv.slice(2) }) + '\\n')\n")
      write(path.join(cwd, 'package.json'), '{"type":"commonjs"}\n')
      bin = path.join(root, 'bin')
      write(path.join(bin, `${CLI}.cmd`), `@echo off\r\necho %CLAUDE_CONFIG_DIR%^|%*>> "${path.join(root, 'cli.log')}"\r\nexit /b 3\r\n`)
      SBX = path.join(path.dirname(B), `aicc-ps-profile-${randomBytes(4).toString('hex')}`)
      fs.mkdirSync(SBX)
      write(path.join(SBX, CONF, 'projects', 'shared.txt'), 'shared conversation')
    }, COPIES_NODE_MS)

    afterAll(() => {
      // Each link first, as a link (never what it leads to), then the sandbox.
      if (SBX && fs.existsSync(accountsDir())) {
        for (const id of fs.readdirSync(accountsDir())) {
          for (const e of fs.readdirSync(path.join(accountsDir(), id))) {
            const p = path.join(accountsDir(), id, e)
            if (fs.lstatSync(p).isSymbolicLink()) fs.rmdirSync(p)
          }
        }
      }
      if (SBX) fs.rmSync(SBX, { recursive: true, force: true })
    })

    it('field, in both forms: the hash line, then the helper started with the field mode\'s words and its status; a launch hash that does not match starts nothing', async () => {
      for (const form of [1, 2] as const) {
        const n = nonce()
        const r = await ps('field', [n, DID, INSTALL, FOLDER, H, '.aicc/accounts/p/.claude.json', 'oauthAccount.emailAddress'], '', form, cwd)
        expect(r.stdout, said(r)).toContain(`AICC-HASH ${n} ok ${H}`)
        expect(r.stdout, said(r)).toContain('{"args":["--file",".aicc/accounts/p/.claude.json","--key","oauthAccount.emailAddress"]}')
        expect(statusOf(r, n), said(r)).toBe(0)
      }
      const m = nonce()
      const wrong = await ps('field', [m, DID, INSTALL, FOLDER, 'f'.repeat(64), '.claude.json', 'a'], '', 1, cwd)
      expect(wrong.stdout, said(wrong)).toContain(`AICC-HASH ${m} mismatch ${H}`)
      expect(wrong.stdout).not.toContain('"args"')
      expect(statusOf(wrong, m), said(wrong)).toBe(97)
    }, 120_000)

    it('account make: the folder, its marker, a junction for each shared folder, no copy of a shared file that is not there, its settings copy; refresh keeps it; a short upload writes nothing', async () => {
      const n = nonce()
      const settings = Buffer.from('{"a":1}\n')
      const r = await sandboxed('account', accountVals(n, P1, 'make', String(settings.length), settings.toString('base64url')))
      expect(results(r, n), said(r)).toEqual(['end ok'])
      expect(fs.existsSync(path.join(accountsDir(), P1, 'CLAUDE.md'))).toBe(false)
      expect(statusOf(r, n), said(r)).toBe(0)
      const dir = path.join(accountsDir(), P1)
      expect(fs.readFileSync(path.join(dir, '.aicc-account'), 'utf8')).toBe(`aicc-account 1 ${P1} ${INSTALL}`)
      expect(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).toBe('{"a":1}\n')
      for (const f of ['projects', 'memory']) expect(fs.lstatSync(path.join(dir, f)).isSymbolicLink(), f).toBe(true)
      expect(fs.readFileSync(path.join(dir, 'projects', 'shared.txt'), 'utf8')).toBe('shared conversation')
      expect(fs.existsSync(path.join(SBX, CONF, 'memory'))).toBe(true)
      const k = nonce()
      const kept = await sandboxed('account', accountVals(k, P1, 'refresh'))
      expect(results(kept, k), said(kept)).toEqual(['end ok'])
      const s = nonce()
      const short = await sandboxed('account', accountVals(s, P1, 'refresh', '9', settings.toString('base64url')))
      expect(results(short, s), said(short)).toEqual(['end refused short-upload'])
      expect(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).toBe('{"a":1}\n')
      expect(fs.readdirSync(dir).filter((e) => e.includes(s))).toEqual([])
      // 2.1.3-beta.44: the first run mark, only where no file for it stands, as a setup token's start asks.
      const mark = path.join(dir, '.claude.json')
      for (const firstRun of ['.claude.json:hasCompletedOnboarding', '.claude.json:otherKey']) {
        const m = nonce()
        expect(results(await sandboxed('account', accountVals(m, P1, 'make', 'keep', '-', 'any', firstRun)), m)).toEqual(['end ok'])
        expect(fs.readFileSync(mark, 'utf8')).toBe('{"hasCompletedOnboarding":true}\n')
      }
      fs.rmSync(mark)
      const g = nonce()
      const gone = await sandboxed('account', accountVals(g, P3, 'refresh'))
      expect(results(gone, g), said(gone)).toEqual(['gone yes', 'end ok'])
      expect(fs.existsSync(path.join(accountsDir(), P3))).toBe(false)
    }, 180_000)

    // Lane L8 part 2's fix round (review MAJOR): each shared file (Claude
    // Code's CLAUDE.md, the second CLI's AGENTS.md) reaches the account's
    // folder as a copy, written again at each refresh once the shared file
    // changed, an editor's replace included; the account's own change is
    // kept and named; with the shared file gone, the copy goes.
    it('account: each shared file is a copy, written again when the shared one changes, the account\'s own kept and named, and gone with the shared one', async () => {
      const id = ID('copy')
      const shared = path.join(SBX, CONF, 'CLAUDE.md')
      const dir = path.join(accountsDir(), id)
      const copy = path.join(dir, 'CLAUDE.md')
      const record = path.join(dir, '.aicc-copy.CLAUDE.md')
      write(shared, 'shared one\n')
      try {
        const n = nonce()
        const r = await sandboxed('account', accountVals(n, id, 'make'))
        expect(results(r, n), said(r)).toEqual(['end ok'])
        expect(fs.readFileSync(copy, 'utf8')).toBe('shared one\n')
        expect(fs.lstatSync(copy).isSymbolicLink()).toBe(false)
        expect(fs.existsSync(record)).toBe(true)
        // Saved as an editor saves it (a new file moved over the old one): the next refresh writes the copy again.
        fs.writeFileSync(`${shared}.new`, 'shared two\n')
        fs.renameSync(`${shared}.new`, shared)
        const k = nonce()
        const kept = await sandboxed('account', accountVals(k, id, 'refresh'))
        expect(results(kept, k), said(kept)).toEqual(['end ok'])
        expect(fs.readFileSync(copy, 'utf8')).toBe('shared two\n')
        // The account's own line goes into its copy, never into the shared file; the copy is its own from then on.
        fs.appendFileSync(copy, 'the account\'s own line\n')
        expect(fs.readFileSync(shared, 'utf8')).toBe('shared two\n')
        fs.writeFileSync(shared, 'shared three\n')
        const o = nonce()
        const own = await sandboxed('account', accountVals(o, id, 'refresh'))
        expect(results(own, o), said(own)).toEqual(['own CLAUDE.md', 'end ok'])
        expect(fs.readFileSync(copy, 'utf8')).toBe('shared two\nthe account\'s own line\n')
        // Its own file removed there: a copy again, at once.
        fs.rmSync(copy)
        const a = nonce()
        const again = await sandboxed('account', accountVals(a, id, 'refresh'))
        expect(results(again, a), said(again)).toEqual(['end ok'])
        expect(fs.readFileSync(copy, 'utf8')).toBe('shared three\n')
        // The shared file removed: the copy and its record go, and nothing is left of the writes.
        fs.rmSync(shared)
        const g = nonce()
        const gone = await sandboxed('account', accountVals(g, id, 'refresh'))
        expect(results(gone, g), said(gone)).toEqual(['end ok'])
        expect(fs.existsSync(copy)).toBe(false)
        expect(fs.existsSync(record)).toBe(false)
        expect(fs.readdirSync(dir).filter((e) => e.startsWith('.aicc-copy.'))).toEqual([])
      } finally {
        fs.rmSync(shared, { force: true })
        // Its folder goes, each link first as a link, so Remove's list below names only the folders it is about.
        if (fs.existsSync(dir)) {
          for (const e of fs.readdirSync(dir)) if (fs.lstatSync(path.join(dir, e)).isSymbolicLink()) fs.rmdirSync(path.join(dir, e))
          fs.rmSync(dir, { recursive: true, force: true })
        }
      }
    }, 180_000)

    it('account: the settings file is written or removed only while it is still what was read (ADR-068)', async () => {
      const id = ID('held')
      const dir = path.join(accountsDir(), id)
      try {
        const made = nonce()
        const r = await sandboxed('account', accountVals(made, id, 'make'))
        expect(results(r, made), said(r)).toEqual(['end ok'])
        const file = path.join(dir, 'settings.json')
        const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
        const now = (): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)
        /** One refresh writing `text` (null: removing), over a file that must still be `held`. */
        const write = async (held: string, text: string | null = 'new\n'): Promise<string[]> => {
          const n = nonce()
          const bytes = text === null ? null : Buffer.from(text)
          const ran = await sandboxed('account', accountVals(n, id, 'refresh', bytes ? String(bytes.length) : '0', bytes ? bytes.toString('base64url') : '-', held))
          expect(statusOf(ran, n), said(ran)).toBe(0)
          expect(fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith('.settings.json.'))).toEqual([])
          return results(ran, n)
        }
        // A file expected and none there; then none expected and none there.
        expect(await write(sha('old\n'))).toEqual(['settings changed', 'end ok'])
        expect(now()).toBeNull()
        expect(await write('-')).toEqual(['end ok'])
        expect(now()).toBe('new\n')
        // Over one expected absent, or another than the one read: left as it is. Over the one read: written.
        fs.writeFileSync(file, 'old\n')
        expect(await write('-')).toEqual(['settings changed', 'end ok'])
        expect(await write(sha('other\n'))).toEqual(['settings changed', 'end ok'])
        expect(now()).toBe('old\n')
        expect(await write(sha('old\n'))).toEqual(['end ok'])
        expect(now()).toBe('new\n')
        // A removal, as a write: only what was read.
        expect(await write(sha('old\n'), null)).toEqual(['settings changed', 'end ok'])
        expect(now()).toBe('new\n')
        expect(await write(sha('new\n'), null)).toEqual(['end ok'])
        expect(now()).toBeNull()
      } finally {
        // Its folder goes, each link first as a link: Remove's list below names every folder left here.
        if (fs.existsSync(dir)) {
          for (const e of fs.readdirSync(dir)) if (fs.lstatSync(path.join(dir, e)).isSymbolicLink()) fs.rmdirSync(path.join(dir, e))
          fs.rmSync(dir, { recursive: true, force: true })
        }
      }
    }, 240_000)

    it('accounts: the machine\'s own, then each folder with this install\'s marker through the field mode; an earlier build\'s marked old, another install\'s elsewhere and not read', async () => {
      fs.mkdirSync(path.join(accountsDir(), P2))
      fs.writeFileSync(path.join(accountsDir(), P2, '.aicc-account'), `aicc-account 1 ${P2}`)
      fs.mkdirSync(path.join(accountsDir(), P3))
      fs.writeFileSync(path.join(accountsDir(), P3, '.aicc-account'), `aicc-account 1 ${P3} ${'e'.repeat(32)}`)
      const n = nonce()
      const r = await sandboxed('accounts', [n, DID, INSTALL, FOLDER, H, '.claude.json', '.claude/.credentials.json', '.claude.json', '.credentials.json', 'oauthAccount.emailAddress', 'claudeAiOauth.expiresAt'])
      expect(r.stdout, said(r)).toContain(`AICC-HASH ${n} ok ${H}`)
      const all = fieldLines(r, n).join('\n')
      // The folder scan names the old and the elsewhere folders as it finds them; then each read, the machine's own first.
      expect(all, said(r)).toContain('own id\n{"args":["--file",".claude.json","--keys","oauthAccount.emailAddress"]}\nown cr\n{"args":["--file",".claude/.credentials.json","--keys","claudeAiOauth.expiresAt"]}')
      expect(all.indexOf('own id'), said(r)).toBeLessThan(all.indexOf(`${P1} id`))
      expect(all, said(r)).toContain(`${P1} id\n{"args":["--file",".aicc/accounts/${P1}/.claude.json","--keys","oauthAccount.emailAddress"]}`)
      expect(all, said(r)).toContain(`${P2} old`)
      expect(all, said(r)).toContain(`${P2} id\n{"args":["--file",".aicc/accounts/${P2}/.claude.json"`)
      expect(all, said(r)).toContain(`${P3} elsewhere`)
      expect(all, said(r)).not.toContain(`.aicc/accounts/${P3}/`)
      expect(results(r, n), said(r)).toEqual(['end ok'])
      expect(statusOf(r, n), said(r)).toBe(0)
    }, 180_000)

    it('signout: a folder\'s sign-out runs the CLI with the folder as its config folder, then removes the folder and only it; the machine\'s own; Remove\'s list; a CLI not found', async () => {
      const n = nonce()
      const r = await sandboxed('signout', [n, DID, INSTALL, 'folder', P1, 'CLAUDE_CONFIG_DIR', CLI, 'auth,logout'], withCli())
      expect(results(r, n), said(r)).toEqual([`out ${P1} 3`, `removed ${P1}`, 'end ok'])
      expect(fs.existsSync(path.join(accountsDir(), P1))).toBe(false)
      expect(fs.readFileSync(path.join(SBX, CONF, 'projects', 'shared.txt'), 'utf8')).toBe('shared conversation')
      expect(fs.readFileSync(path.join(root, 'cli.log'), 'utf8').trim()).toBe(`${path.join(accountsDir(), P1)}|auth logout`)
      const o = nonce()
      const own = await sandboxed('signout', [o, DID, INSTALL, 'own', '-', 'CLAUDE_CONFIG_DIR', CLI, 'logout'], withCli())
      expect(results(own, o), said(own)).toEqual(['logout 3', 'end ok'])
      const l = nonce()
      const list = await sandboxed('signout', [l, DID, INSTALL, 'list', `${P2},${P3}`, 'CLAUDE_CONFIG_DIR', `${CLI}x`, 'logout'], withCli())
      // P2 (an earlier build's) is signed out (no CLI there: 127) and removed; P3 (another install's) is left and named.
      expect(results(list, l), said(list)).toEqual([`out ${P2} 127`, `removed ${P2}`, `elsewhere ${P3}`, 'end ok'])
      expect(fs.existsSync(path.join(accountsDir(), P3))).toBe(true)
    }, 180_000)

    // Lane L8 part 2's fix round (review MINOR): a `.cmd` CLI starts through
    // cmd.exe only when its path holds none of the characters the host
    // launch refuses (session.ts WINDOWS_CMD_ACTS_ON: `" % & ^` or a control
    // character); a path with `&` or `^` (a legal folder name) is refused
    // with 126, as one with `%` is, and the CLI never runs.
    it('signout: a .cmd CLI whose path holds & or ^ is not started (126), as the host launch refuses it', async () => {
      for (const ch of ['&', '^']) {
        const odd = path.join(root, `bin${ch}x`)
        const log = path.join(root, `odd-${ch === '&' ? 'amp' : 'caret'}.log`)
        write(path.join(odd, `${CLI}.cmd`), `@echo off\r\necho ran>> "${log}"\r\nexit /b 3\r\n`)
        const o = nonce()
        const own = await sandboxed('signout', [o, DID, INSTALL, 'own', '-', 'CLAUDE_CONFIG_DIR', CLI, 'logout'], { ...withCli(), Path: `${odd};${path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')}` })
        expect(results(own, o), `${ch}\n${said(own)}`).toEqual(['logout 126', 'end ok'])
        expect(fs.existsSync(log), ch).toBe(false)
      }
    }, 120_000)
  })
})

// ── the session helper's hook and status commands (lane L7 part 2b's second fix round, fact F10) ──
/**
 * Claude Code on Windows runs a hook and its status line in PowerShell when
 * Git for Windows is not there, and in Git Bash when it is (its hooks
 * reference; fact F10, run 47622189604: "SessionStart:startup hook failed"
 * with a ParserError, the command a quoted path and its arguments). The
 * commands the app writes for the Git Bash launcher
 * (hooks/helper-hook-commands.ts) are run here by each shell, started as a
 * hook launcher starts one (an argument list, the payload on standard
 * input): Windows PowerShell, PowerShell 7 and Git for Windows' bash. The
 * helper is a copy of this Node named aicc-helper.exe in a folder whose name
 * holds what a Windows user name may hold that either shell reads (a space,
 * letters outside ASCII, $ % & ^ ( ) { } @ # ` ~ !); the mode word is the
 * name of a script in the working folder, which this Node runs in its place
 * and which says what it was given. A control row runs the PowerShell call
 * operator's own form, so a shell that does not pass standard input on is
 * told apart from a command it does not read.
 */
describe.skipIf(!WIN)('the session helper\'s hook and status commands under PowerShell and Git Bash (fact F10)', () => {
  const SID = `ag${randomBytes(15).toString('hex')}`
  const PAYLOAD = JSON.stringify({ hook_event_name: 'Stop', session_id: 'payload-session', cwd: 'C:\\work' })
  let root = ''
  let exe = ''
  let store = ''
  // Lane L7 part 2f: a second copy in a folder whose name holds an apostrophe and a curly one.
  let exe2 = ''
  let store2 = ''
  const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files'
  const PWSH = path.join(programFiles, 'PowerShell', '7', 'pwsh.exe')
  const GIT_BASH = path.join(programFiles, 'Git', 'bin', 'bash.exe')

  beforeAll(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-hookps-')))
    const weird = path.join(root, 'Zoë Brien $HOME %PATH% & ^z (1) {2} @a #b `c ~d !e', 'helper')
    exe = path.join(weird, 'aicc-helper.exe')
    store = path.join(weird, 'store')
    fs.mkdirSync(store, { recursive: true })
    fs.copyFileSync(process.execPath, exe)
    const apostrophe = path.join(root, "Sean O'Brien Zo\u00eb \u2019s $HOME %PATH% & (1)", 'helper')
    exe2 = path.join(apostrophe, 'aicc-helper.exe')
    store2 = path.join(apostrophe, 'store')
    fs.mkdirSync(store2, { recursive: true })
    fs.copyFileSync(process.execPath, exe2)
    const says = "let input = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (c) => { input += c }); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({ program: process.execPath, mode: require('path').basename(process.argv[1]), words: process.argv.slice(2), input })) })\n"
    write(path.join(root, 'hook'), says)
    write(path.join(root, 'status'), says)
    write(path.join(root, 'package.json'), '{"type":"commonjs"}\n')
  }, COPIES_NODE_MS)

  afterAll(() => {
    // Run 47633141639 (windows-2025): the copy of Node the shells ran was
    // not yet let go of when this ran (EPERM on the folder); rmSync tries
    // again, as the Git Bash file beside this one does.
    if (root && path.basename(root).startsWith('aicc-hookps-')) fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  })

  /** One shell's run of `command`, the payload on its standard input. */
  function run(shell: string, command: string): { code: number | null; got: { program?: string; mode?: string; words?: string[]; input?: string } | null; said: string } {
    const args = /bash\.exe$/i.test(shell) ? ['-c', command] : ['-NoProfile', '-NonInteractive', '-Command', command]
    const r = spawnSync(shell, args, { cwd: root, input: PAYLOAD, encoding: 'utf8', windowsHide: true, timeout: 60_000 })
    let got: { program?: string; mode?: string; words?: string[]; input?: string } | null = null
    try { got = JSON.parse(r.stdout) } catch { got = null }
    return { code: r.status, got, said: `${path.basename(shell)} exit ${r.status} ${String(r.error ?? '')}\n--- command\n${command}\n--- stdout\n${r.stdout}\n--- stderr\n${r.stderr}` }
  }

  const shells = (): string[] => [POWERSHELL, PWSH, GIT_BASH]

  it('each shell is on this runner', () => {
    for (const s of shells()) expect(fs.existsSync(s), s).toBe(true)
  })

  for (const mode of ['hook', 'status'] as const) {
    it(`the ${mode} mode's command: each shell runs the helper with exactly ${mode} --store <store> --session <sid>, the payload on its standard input`, () => {
      const target: HelperHookTarget = { helperPath: exe, store, sid: SID, launcher: 'git-bash' }
      const command = mode === 'hook' ? helperHookCommand(target) : helperStatusCommand(target)
      expect(command).not.toBeNull()
      for (const shell of shells()) {
        const r = run(shell, command!)
        expect(r.code, r.said).toBe(0)
        expect(r.got?.mode, r.said).toBe(mode)
        expect(r.got?.words, r.said).toEqual(['--store', store.replace(/\\/g, '/'), '--session', SID])
        expect(r.got?.input, r.said).toBe(PAYLOAD)
        expect(path.resolve(r.got?.program ?? '').toLowerCase(), r.said).toBe(path.resolve(exe).toLowerCase())
      }
    }, 180_000)
  }

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows
  // account name works end to end; Sean O'Brien's profile folder): a helper
  // in a folder whose name holds an apostrophe and a curly one. Claude Code's
  // form gives each mark in double quotes, which Git Bash (started as Claude
  // Code starts it, the command one argument Node quotes) and each PowerShell
  // read alike; before, such a path kept the Git Bash form alone, a
  // ParserError in PowerShell. The second CLI's form escapes each mark with a backtick
  // (no double quote, for its cmd.exe line and TOML), for PowerShell alone.
  for (const mode of ['hook', 'status'] as const) {
    it(`an apostrophe in the helper's folder (lane L7 part 2f), the ${mode} mode's command: each shell runs the helper with exactly ${mode} --store <store> --session <sid>`, () => {
      const target: HelperHookTarget = { helperPath: exe2, store: store2, sid: SID, launcher: 'git-bash' }
      const command = mode === 'hook' ? helperHookCommand(target) : helperStatusCommand(target)
      expect(command).toContain(`"'"`)
      expect(command).toMatch(/^[A-Za-z]:\//)
      for (const shell of shells()) {
        const r = run(shell, command!)
        expect(r.code, r.said).toBe(0)
        expect(r.got?.mode, r.said).toBe(mode)
        expect(r.got?.words, r.said).toEqual(['--store', store2.replace(/\\/g, '/'), '--session', SID])
        expect(r.got?.input, r.said).toBe(PAYLOAD)
        expect(path.resolve(r.got?.program ?? '').toLowerCase(), r.said).toBe(path.resolve(exe2).toLowerCase())
      }
    }, 180_000)
  }

  it('an apostrophe in the helper\'s folder (lane L7 part 2f): the second CLI\'s PowerShell form runs the helper with exactly hook under each PowerShell, and holds no double quote', () => {
    const command = helperHookCommandForPowerShell(exe2)!
    expect(command).not.toBeNull()
    expect(command).not.toContain('"')
    for (const shell of [POWERSHELL, PWSH]) {
      const r = run(shell, command)
      expect(r.code, r.said).toBe(0)
      expect(r.got?.mode, r.said).toBe('hook')
      expect(r.got?.words, r.said).toEqual([])
      expect(r.got?.input, r.said).toBe(PAYLOAD)
      expect(path.resolve(r.got?.program ?? '').toLowerCase(), r.said).toBe(path.resolve(exe2).toLowerCase())
    }
  }, 120_000)

  it('the control: PowerShell\'s call operator form passes the payload on to the program', () => {
    const q = (s: string): string => `'${s.replace(/'/g, "''")}'`
    const command = `& ${q(exe)} hook --store ${q(store)} --session ${SID}`
    for (const shell of [POWERSHELL, PWSH]) {
      const r = run(shell, command)
      expect(r.code, r.said).toBe(0)
      expect([r.got?.mode, r.got?.input], r.said).toEqual(['hook', PAYLOAD])
    }
  }, 120_000)
})
