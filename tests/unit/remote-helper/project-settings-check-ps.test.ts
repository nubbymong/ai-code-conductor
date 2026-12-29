// HOST QUARANTINE: starts the real powershell.exe, which reads the account's local application data folder and makes folders there and in the temporary folder. [CI] Windows legs only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The host reads' followed reads on a real powershell.exe (a Windows machine): a project's settings files read as Claude
 * Code reads them there, through a junction, up to 2 MiB; a file over that is said as not taken. The command is the one
 * the app sends, as windows-scripts-real-ps.test.ts runs it. Skipped off Windows.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import { randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { WINDOWS_COMMAND_PREFIX, windowsLoadedExec, windowsScriptCommand } from '../../../src/main/remote-helper/scripts-windows'
import { hostReadsInput, hostReadsOf } from '../../../src/main/remote-helper/session-files'
import { readScriptResult } from '../../../src/main/remote-helper/ssh-exec'
import type { RemoteHostRead } from '../../../src/main/providers/types'

const WIN = process.platform === 'win32'
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const DID = randomBytes(16).toString('hex')
const INSTALL = randomBytes(16).toString('hex')
const READS: RemoteHostRead[] = [
  { from: 'cwd', path: '.claude/settings.json' },
  { from: 'cwd-followed', path: '.claude/settings.json' },
  { from: 'cwd-followed', path: '.claude/settings.local.json' },
]
const BIG = `{"pad":"${'p'.repeat(300 * 1024)}"}`

/** One `reads` exec, as host-reads.ts makes it; what each read came to. */
function run(cwd: string): Promise<{ contents: Array<string | null>; skipped: string[] }> {
  const n = randomBytes(16).toString('hex')
  const exec = windowsLoadedExec('reads', [n, DID, INSTALL], hostReadsInput(cwd, READS, 'windows'))
  const command = windowsScriptCommand('reads', exec.values)
  expect(command.startsWith(WINDOWS_COMMAND_PREFIX)).toBe(true)
  return new Promise((resolve, reject) => {
    const child = spawn(POWERSHELL, command.slice('powershell.exe '.length).split(' '), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (b: Buffer) => out.push(b))
    child.stderr.on('data', (b: Buffer) => err.push(b))
    child.on('error', reject)
    child.on('close', () => {
      const result = readScriptResult(Buffer.concat(out).toString('utf8'), n)
      if (!result?.ok) { reject(new Error(`the reads did not end ok: ${Buffer.concat(err).toString('utf8')}`)); return }
      const answer = hostReadsOf(result, READS)
      resolve({ contents: answer.files.map((f) => f.content), skipped: answer.skipped.map((s) => `${s.read.from} ${s.read.path} ${s.why}`) })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(exec.stdin)
  })
}

describe.skipIf(!WIN)('the followed reads under the real powershell.exe', () => {
  let B = ''
  let A = ''
  let madeB = false
  let root = ''

  beforeAll(() => {
    const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', '[Environment]::GetFolderPath(28)'], { encoding: 'utf8', windowsHide: true })
    const local = r.stdout.trim()
    if (!local) throw new Error(`the local application data folder did not read: ${r.stderr}`)
    B = path.join(local, 'aicc')
    madeB = !fs.existsSync(B)
    A = path.join(B, DID)
    fs.mkdirSync(A, { recursive: true })
    fs.writeFileSync(path.join(A, 'owner'), `aicc-owner 1 ${DID} ${INSTALL}`)
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-followed-ps-')))
  })

  afterAll(() => {
    for (const p of [A, root]) if (p) fs.rmSync(p, { recursive: true, force: true })
    if (madeB && B && fs.existsSync(B) && fs.readdirSync(B).length === 0) fs.rmdirSync(B)
  })

  it('reads a settings folder through its junction, a file of 300 KiB too, and says one over 2 MiB was not taken', async () => {
    const proj = path.join(root, 'proj')
    const other = path.join(root, 'other')
    fs.mkdirSync(proj, { recursive: true })
    fs.mkdirSync(other, { recursive: true })
    fs.writeFileSync(path.join(other, 'settings.json'), BIG)
    fs.writeFileSync(path.join(other, 'settings.local.json'), 'q'.repeat(2 * 1024 * 1024 + 1))
    fs.symlinkSync(other, path.join(proj, '.claude'), 'junction')
    const r = await run(proj)
    expect(r.contents).toEqual([null, BIG, null])
    expect(r.skipped).toEqual(['cwd .claude/settings.json link', 'cwd-followed .claude/settings.local.json size'])
  }, 120_000)

  it('reads through a junction to the session folder itself, which the other project reads do not', async () => {
    const proj = path.join(root, 'proj2')
    fs.mkdirSync(path.join(proj, '.claude'), { recursive: true })
    fs.writeFileSync(path.join(proj, '.claude', 'settings.json'), '{"apiKeyHelper":"x"}')
    const link = path.join(root, 'proj2-link')
    fs.symlinkSync(proj, link, 'junction')
    const r = await run(link)
    expect(r.contents).toEqual([null, '{"apiKeyHelper":"x"}', null])
    expect(r.skipped).toEqual([])
  }, 120_000)
})
