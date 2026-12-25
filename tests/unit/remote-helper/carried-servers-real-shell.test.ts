// HOST QUARANTINE: starts real processes (/bin/sh running the carryservers script with the system's awk; on Windows powershell.exe running its loaded text) in temporary homes, makes a link there, and makes a device folder in the account's local application data folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.44: the `carryservers` script on a real sh and awk and on the real
 * powershell.exe, as a machine runs it before a tab's program starts on another
 * sign-in (remote-helper/carried-servers.ts):
 *
 * - a server the new sign-in's file does not have is added to it, at the top
 *   level and under the session's folder; one it has keeps its own entry;
 *   another folder's entry and the app's own entries are not carried;
 * - every other byte of the file stays, a missing file is made, and no staged
 *   file is left behind;
 * - a file that is not JSON, a link and a folder that is not marked as the
 *   account's are left as they are;
 * - the answer holds words and names, never an entry's text.
 *
 * Homes and the Windows profile swap are as journals-real-shell.test.ts makes
 * them, and each system's block is registered on that system only.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import { randomBytes } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { CARRY_SERVERS_MAX_BYTES, accountMarker, scriptText } from '../../../src/main/remote-helper/scripts'
import { CARRY_SERVERS_AWK } from '../../../src/main/remote-helper/carried-servers-awk'
import { windowsCommandOf, windowsInputValue, windowsLoadedHash, windowsLoadedText, windowsScriptSpec, windowsScriptText, windowsUploadLines } from '../../../src/main/remote-helper/scripts-windows'
import { IS_JSON, NOT_JSON, settingsOfSize } from './carried-servers-cases'

const WIN = process.platform === 'win32'
const POSIX = !WIN && fs.existsSync('/bin/sh')
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && !BASE) throw new Error('RUNNER_TEMP is needed: the carryservers script\'s tests make their homes there, and a run with none would say nothing about the script')

const DID = randomBytes(16).toString('hex')
const INSTALL = randomBytes(16).toString('hex')
const TARGET = 'profile-b'
const SECRET = 'not-to-be-printed-0123'
const FILE = '.claude.json'
const nonce = (): string => randomBytes(16).toString('hex')

interface Answer { lines: string[]; said: string }
/** The script's result lines after their marker and nonce, up to and with `end`. */
function answerOf(stdout: string, n: string): string[] {
  const out: string[] = []
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith(`AICC-RESULT ${n} `)) continue
    out.push(line.slice(`AICC-RESULT ${n} `.length))
    if (out[out.length - 1].startsWith('end ')) break
  }
  return out
}
const namesOf = (lines: readonly string[], key: string): string[] =>
  lines.filter((l) => l.startsWith(`${key} `)).map((l) => JSON.parse(Buffer.from(l.slice(key.length + 1), 'hex').toString('utf8')) as string).sort()

/** The source sign-in's file, for a session in `folder`. */
const sourceOf = (folder: string): Record<string, unknown> => ({
  numStartups: 4,
  mcpServers: {
    mine: { command: 'm', env: { TOKEN: `${SECRET} {[,:]} "quoted" \\ back` } },
    both: { command: 'from-source' },
    conductor: { type: 'sse' },
    'conductor-vision': { type: 'sse' },
  },
  projects: {
    [folder]: { mcpServers: { here: { command: 'h', args: ['a,b', ']', '}'] } }, enabledMcpjsonServers: ['yes', 'refused-there'], disabledMcpjsonServers: ['no'], enableAllProjectMcpServers: true, hasTrustDialogAccepted: true },
    [`${folder}-other`]: { mcpServers: { elsewhere: { command: 'e' } } },
  },
})
const targetOf = (folder: string): Record<string, unknown> => ({
  userID: 'b', mcpServers: { both: { command: 'from-target' } }, projects: { [folder]: { disabledMcpjsonServers: ['refused-there'], history: ['q'] } }, last: 1.5,
})
/** What the target holds after a carry of sourceOf into targetOf. */
const mergedOf = (folder: string): Record<string, unknown> => ({
  userID: 'b',
  mcpServers: { both: { command: 'from-target' }, mine: (sourceOf(folder).mcpServers as Record<string, unknown>).mine },
  projects: {
    [folder]: { disabledMcpjsonServers: ['no', 'refused-there'], history: ['q'], mcpServers: { here: { command: 'h', args: ['a,b', ']', '}'] } }, enabledMcpjsonServers: ['yes'], enableAllProjectMcpServers: true },
  },
  last: 1.5,
})
const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'))
/** Each case's two places: the file that is read (the machine's own) and the one written (the account's). */
const bothWays = (bad: Buffer, repo: string): ReadonlyArray<readonly [Buffer, Buffer]> =>
  [[Buffer.from(JSON.stringify(sourceOf(repo))), bad], [bad, Buffer.from(JSON.stringify(targetOf(repo)))]]
/** The answer for a file that is not JSON: no name, and unreadable. */
function unreadable(r: Answer): void {
  expect(r.lines.filter((l) => /^(added|kept) /.test(l)), r.said).toEqual([])
  expect(r.lines.slice(-3), r.said).toEqual(['carried nothing', 'why unreadable', 'end ok'])
}
/** A file that is JSON, read and then written: the servers go as they do from any file. */
const ONE_SERVER = Buffer.from('{"mcpServers":{"here":{"command":"h"}}}')

if (POSIX) describe('the carryservers script on a real sh and awk', () => {
  let root = ''
  let k = 0
  beforeAll(() => { root = fs.mkdtempSync(path.join(BASE, 'aicc-carry-sh-')) })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-carry-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** A home with this install's device folder, its accounts folder, and a repository the session runs in. */
  function home(): { h: string; account: string; repo: string; folder: string } {
    const h = path.join(root, `h${k++}`)
    const device = path.join(h, '.aicc', DID)
    const accounts = path.join(h, '.aicc', 'accounts')
    const account = path.join(accounts, TARGET)
    for (const d of [h, path.join(h, '.aicc'), device, accounts, account]) { fs.mkdirSync(d, { recursive: true }); fs.chmodSync(d, 0o700) }
    fs.writeFileSync(path.join(device, 'owner'), `aicc-owner 1 ${DID} ${INSTALL}\n`)
    fs.writeFileSync(path.join(account, '.aicc-account'), `${accountMarker(TARGET, INSTALL)}\n`)
    const repo = fs.realpathSync(h) + '/repo'
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
    fs.mkdirSync(path.join(repo, 'sub'))
    return { h, account, repo, folder: `${repo}/sub` }
  }

  function run(h: string, folder: string, from = '-', to = TARGET, first = '', ms = 30_000): Answer {
    const n = nonce()
    const r = spawnSync('/bin/sh', ['-c', scriptText('carryservers'), 'aicc', n, DID, INSTALL, from, to, FILE], {
      cwd: h, env: { HOME: h, PATH: `${first ? `${first}:` : ''}${process.env.PATH || '/usr/bin:/bin'}` }, input: `${folder}\n${CARRY_SERVERS_AWK}`, encoding: 'utf8', timeout: ms,
    })
    const said = `exit ${r.status}\n--- stdout\n${r.stdout}\n--- stderr\n${r.stderr}`
    expect(`${r.stdout}${r.stderr}`).not.toContain(SECRET)
    return { lines: answerOf(r.stdout ?? '', n), said }
  }

  it('adds what the new sign-in lacks, by name, at the top and under the repository\'s entry; keeps its own; keeps every other byte', () => {
    const { h, account, repo, folder } = home()
    fs.writeFileSync(path.join(h, FILE), JSON.stringify(sourceOf(repo), null, 2))
    const before = JSON.stringify(targetOf(repo), null, 2)
    fs.writeFileSync(path.join(account, FILE), before)
    const r = run(h, folder)
    expect(r.lines.slice(-2), r.said).toEqual(['carried yes', 'end ok'])
    expect(namesOf(r.lines, 'added'), r.said).toEqual(['here', 'mine'])
    expect(namesOf(r.lines, 'kept'), r.said).toEqual(['both'])
    expect(read(path.join(account, FILE))).toEqual(mergedOf(repo))
    // What the file held is still there, in order, as it was written.
    const after = fs.readFileSync(path.join(account, FILE), 'utf8')
    let at = 0
    for (const line of before.split('\n')) { const i = after.indexOf(line.trim().replace(/[[{]$/, ''), at); expect(i, line).toBeGreaterThanOrEqual(0); at = i }
    expect(fs.statSync(path.join(account, FILE)).mode & 0o077).toBe(0)
    expect(fs.readdirSync(account).sort()).toEqual(['.aicc-account', FILE])
    expect(read(path.join(h, FILE))).toEqual(sourceOf(repo))
    // Once more: nothing left to add.
    const again = run(h, folder)
    expect(again.lines.slice(-2), again.said).toEqual(['carried nothing', 'end ok'])
    expect(fs.readFileSync(path.join(account, FILE), 'utf8')).toBe(after)
  })

  it('makes a missing file, and carries back to the machine\'s own sign-in', () => {
    const { h, account, repo, folder } = home()
    fs.writeFileSync(path.join(h, FILE), JSON.stringify(sourceOf(repo)))
    const made = run(h, folder)
    expect(made.lines.slice(-2), made.said).toEqual(['carried yes', 'end ok'])
    expect(Object.keys((read(path.join(account, FILE)) as { mcpServers: object }).mcpServers).sort()).toEqual(['both', 'mine'])
    fs.writeFileSync(path.join(account, FILE), JSON.stringify({ mcpServers: { added: { command: 'z' } } }))
    const back = run(h, folder, TARGET, '-')
    expect(namesOf(back.lines, 'added'), back.said).toEqual(['added'])
    expect((read(path.join(h, FILE)) as { mcpServers: Record<string, unknown> }).mcpServers.added).toEqual({ command: 'z' })
  })

  it.each(NOT_JSON.map((c) => [c.what, c.bytes] as const))('names nothing and changes nothing for %s, read or written', (_what, bytes) => {
    const { h, account, repo, folder } = home()
    for (const [source, target] of bothWays(bytes, repo)) {
      fs.writeFileSync(path.join(h, FILE), source)
      fs.writeFileSync(path.join(account, FILE), target)
      unreadable(run(h, folder))
      expect(fs.readFileSync(path.join(account, FILE)).equals(target)).toBe(true)
      expect(fs.readdirSync(account).sort()).toEqual(['.aicc-account', FILE])
    }
  })

  it.each(IS_JSON.map((c) => [c.what, c.bytes] as const))('carries from and into a file with %s', (_what, bytes) => {
    const { h, account, folder } = home()
    fs.writeFileSync(path.join(h, FILE), bytes)
    fs.writeFileSync(path.join(account, FILE), '{"mcpServers":{}}')
    const from = run(h, folder)
    expect(namesOf(from.lines, 'added'), from.said).toEqual(['odd'])
    fs.writeFileSync(path.join(h, FILE), ONE_SERVER)
    fs.writeFileSync(path.join(account, FILE), bytes)
    const into = run(h, folder)
    expect(namesOf(into.lines, 'added'), into.said).toEqual(['here'])
    expect(Object.keys((read(path.join(account, FILE)) as { mcpServers: object }).mcpServers).sort()).toEqual(['here', 'odd'])
  })

  it('merges two files as large as the limit, and leaves one a byte larger as it is', () => {
    const { h, account, folder } = home()
    const source = path.join(h, FILE)
    const target = path.join(account, FILE)
    fs.writeFileSync(source, settingsOfSize(CARRY_SERVERS_MAX_BYTES, 'mine'))
    fs.writeFileSync(target, settingsOfSize(CARRY_SERVERS_MAX_BYTES, 'other'))
    const at = Date.now()
    const r = run(h, folder, '-', TARGET, '', 200_000)
    console.log(`carryservers reading: ${process.platform}-${process.arch}, sh, two files at the limit of ${CARRY_SERVERS_MAX_BYTES} bytes, ${Date.now() - at} ms`)
    expect(r.lines.slice(-2), r.said).toEqual(['carried yes', 'end ok'])
    const over = settingsOfSize(CARRY_SERVERS_MAX_BYTES + 1, 'more')
    for (const [from, to] of [[over, '{}'], [ONE_SERVER, over]]) {
      fs.writeFileSync(source, from)
      fs.writeFileSync(target, to)
      const left = run(h, folder)
      expect(left.lines.slice(-3), left.said).toEqual(['carried nothing', 'why too-large', 'end ok'])
      expect(fs.readFileSync(target, 'utf8') === to).toBe(true)
    }
  }, 500_000)

  it('answers changed, and writes nothing, when the account\'s file is taken away or made while it merges', () => {
    const awk = spawnSync('/bin/sh', ['-c', 'command -v awk'], { encoding: 'utf8' }).stdout.trim()
    expect(awk).toMatch(/^\//)
    for (const [had, act] of [[true, 'rm -f -- "$T"'], [false, 'echo "{}" > "$T"']] as const) {
      const { h, account, repo, folder } = home()
      const target = path.join(account, FILE)
      fs.writeFileSync(path.join(h, FILE), JSON.stringify(sourceOf(repo)))
      if (had) fs.writeFileSync(target, JSON.stringify(targetOf(repo)))
      // An awk of the test's own first on the path: it does the other thing just before the merge runs.
      const bin = path.join(h, 'bin')
      fs.mkdirSync(bin)
      fs.writeFileSync(path.join(bin, 'awk'), `#!/bin/sh\nT='${target}'\ncase "$*" in *p.awk*) ${act};; esac\nexec '${awk}' "$@"\n`, { mode: 0o755 })
      const r = run(h, folder, '-', TARGET, bin)
      expect(r.lines.slice(-2), r.said).toEqual(['carried changed', 'end ok'])
      expect(fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null).toBe(had ? null : '{}\n')
    }
  })

  it('leaves alone a file that is not JSON, a link, an account folder that is not marked, and refuses values of another shape', () => {
    const { h, account, repo, folder } = home()
    fs.writeFileSync(path.join(h, FILE), JSON.stringify(sourceOf(repo)))
    fs.writeFileSync(path.join(account, FILE), '{oops')
    const bad = run(h, folder)
    expect(bad.lines.slice(-3), bad.said).toEqual(['carried nothing', 'why unreadable', 'end ok'])
    expect(fs.readFileSync(path.join(account, FILE), 'utf8')).toBe('{oops')
    fs.rmSync(path.join(account, FILE))
    const outside = path.join(h, 'outside.json')
    fs.writeFileSync(outside, '{}')
    fs.symlinkSync(outside, path.join(account, FILE))
    const link = run(h, folder)
    expect(link.lines.slice(-3), link.said).toEqual(['carried nothing', 'why link', 'end ok'])
    expect(fs.readFileSync(outside, 'utf8')).toBe('{}')
    fs.rmSync(path.join(account, FILE))
    fs.rmSync(path.join(account, '.aicc-account'))
    const unmarked = run(h, folder)
    expect(unmarked.lines.slice(-3), unmarked.said).toEqual(['carried nothing', 'why no-account-folder', 'end ok'])
    for (const [from, to] of [['..', TARGET], ['-', 'a/b'], ['-', 'UPPER']]) {
      expect(run(h, folder, from, to).lines.join(' '), `${from} ${to}`).toMatch(/^end refused /)
    }
    expect(run(h, 'not/absolute').lines).toEqual(['end refused bad-folder'])
  })
})

if (WIN) describe('the carryservers script under the real powershell.exe', () => {
  const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const PROFILE_CALL = '[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)'
  let B = ''
  let A = ''
  let madeB = false
  let SBX = ''
  let k = 0

  beforeAll(() => {
    const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', '[Environment]::GetFolderPath(28)'], { encoding: 'utf8', windowsHide: true })
    const local = r.stdout.trim()
    if (!local) throw new Error(`the local application data folder did not read: ${r.stderr}`)
    B = path.join(local, 'aicc')
    madeB = !fs.existsSync(B)
    A = path.join(B, DID)
    fs.mkdirSync(A, { recursive: true })
    fs.writeFileSync(path.join(A, 'owner'), `aicc-owner 1 ${DID} ${INSTALL}`)
    SBX = path.join(local, `aicc-cs-${randomBytes(4).toString('hex')}`)
    fs.mkdirSync(SBX)
  })

  afterAll(() => {
    for (const p of [A, SBX]) if (p) fs.rmSync(p, { recursive: true, force: true })
    if (madeB && B && fs.existsSync(B) && fs.readdirSync(B).length === 0) fs.rmdirSync(B)
  })

  function home(): { h: string; account: string; repo: string; folder: string; key: string } {
    const h = path.join(SBX, `p${k++}`)
    const account = path.join(h, '.aicc', 'accounts', TARGET)
    fs.mkdirSync(account, { recursive: true })
    fs.writeFileSync(path.join(account, '.aicc-account'), `${accountMarker(TARGET, INSTALL)}\r\n`)
    const repo = path.join(h, 'repo')
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
    fs.mkdirSync(path.join(repo, 'sub'))
    return { h, account, repo, folder: path.join(repo, 'sub'), key: repo.replace(/\\/g, '/') }
  }

  function run(h: string, folder: string, from = '-', to = TARGET): Promise<Answer> {
    const n = nonce()
    const values = [n, DID, INSTALL, from, to, FILE, windowsInputValue(folder)]
    const text = windowsLoadedText('carryservers', windowsScriptSpec('carryservers'), values)
    expect(text).toContain(PROFILE_CALL)
    const swapped = text.split(PROFILE_CALL).join(`'${h}'`)
    const loader = windowsScriptText('carryservers', values).replace(/\$J = '[0-9a-f]{64}'/, `$J = '${windowsLoadedHash(swapped)}'`)
    const args = windowsCommandOf(loader).slice('powershell.exe '.length).split(' ')
    return new Promise((resolve, reject) => {
      const child = spawn(POWERSHELL, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
      const out: Buffer[] = []
      const err: Buffer[] = []
      child.stdout.on('data', (b: Buffer) => out.push(b))
      child.stderr.on('data', (b: Buffer) => err.push(b))
      child.on('error', reject)
      child.on('close', (code) => {
        const stdout = Buffer.concat(out).toString('utf8')
        const said = `exit ${code}\n--- stdout\n${stdout}\n--- stderr\n${Buffer.concat(err).toString('utf8')}`
        expect(said).not.toContain(SECRET)
        resolve({ lines: answerOf(stdout, n), said })
      })
      child.stdin.on('error', () => {})
      child.stdin.end(windowsUploadLines(Buffer.from(swapped, 'ascii')))
    })
  }

  it('adds what the new sign-in lacks, by name, at the top and under the repository\'s entry; keeps its own; then nothing more', async () => {
    const { h, account, key, folder } = home()
    fs.writeFileSync(path.join(h, FILE), JSON.stringify(sourceOf(key), null, 2))
    fs.writeFileSync(path.join(account, FILE), JSON.stringify(targetOf(key), null, 2))
    const r = await run(h, folder)
    expect(r.lines.slice(-2), r.said).toEqual(['carried yes', 'end ok'])
    expect(namesOf(r.lines, 'added'), r.said).toEqual(['here', 'mine'])
    expect(namesOf(r.lines, 'kept'), r.said).toEqual(['both'])
    expect(read(path.join(account, FILE))).toEqual(mergedOf(key))
    expect(fs.readdirSync(account).sort()).toEqual(['.aicc-account', FILE])
    const after = fs.readFileSync(path.join(account, FILE))
    const again = await run(h, folder)
    expect(again.lines.slice(-2), again.said).toEqual(['carried nothing', 'end ok'])
    expect(fs.readFileSync(path.join(account, FILE)).equals(after)).toBe(true)
  }, 120_000)

  it.each(NOT_JSON.map((c) => [c.what, c.bytes] as const))('names nothing and changes nothing for %s, read or written', async (_what, bytes) => {
    const { h, account, key, folder } = home()
    for (const [source, target] of bothWays(bytes, key)) {
      fs.writeFileSync(path.join(h, FILE), source)
      fs.writeFileSync(path.join(account, FILE), target)
      unreadable(await run(h, folder))
      expect(fs.readFileSync(path.join(account, FILE)).equals(target)).toBe(true)
      expect(fs.readdirSync(account).sort()).toEqual(['.aicc-account', FILE])
    }
  }, 120_000)

  it.each(IS_JSON.map((c) => [c.what, c.bytes] as const))('carries from and into a file with %s', async (_what, bytes) => {
    const { h, account, folder } = home()
    fs.writeFileSync(path.join(h, FILE), bytes)
    fs.writeFileSync(path.join(account, FILE), '{"mcpServers":{}}')
    const from = await run(h, folder)
    expect(namesOf(from.lines, 'added'), from.said).toEqual(['odd'])
    fs.writeFileSync(path.join(h, FILE), ONE_SERVER)
    fs.writeFileSync(path.join(account, FILE), bytes)
    const into = await run(h, folder)
    expect(namesOf(into.lines, 'added'), into.said).toEqual(['here'])
    expect(Object.keys((read(path.join(account, FILE)) as { mcpServers: object }).mcpServers).sort()).toEqual(['here', 'odd'])
  }, 120_000)

  it('merges two files as large as the limit, and leaves one a byte larger as it is', async () => {
    const { h, account, folder } = home()
    const source = path.join(h, FILE)
    const target = path.join(account, FILE)
    fs.writeFileSync(source, settingsOfSize(CARRY_SERVERS_MAX_BYTES, 'mine'))
    fs.writeFileSync(target, settingsOfSize(CARRY_SERVERS_MAX_BYTES, 'other'))
    const at = Date.now()
    const r = await run(h, folder)
    console.log(`carryservers reading: ${process.platform}-${process.arch}, powershell, two files at the limit of ${CARRY_SERVERS_MAX_BYTES} bytes, ${Date.now() - at} ms`)
    expect(r.lines.slice(-2), r.said).toEqual(['carried yes', 'end ok'])
    const over = settingsOfSize(CARRY_SERVERS_MAX_BYTES + 1, 'more')
    for (const [from, to] of [[over, '{}'], [ONE_SERVER, over]]) {
      fs.writeFileSync(source, from)
      fs.writeFileSync(target, to)
      const left = await run(h, folder)
      expect(left.lines.slice(-3), left.said).toEqual(['carried nothing', 'why too-large', 'end ok'])
      expect(fs.readFileSync(target, 'utf8') === to).toBe(true)
    }
  }, 500_000)

  it('makes a missing file, carries back to the machine\'s own sign-in, and leaves alone a file that is not JSON', async () => {
    const { h, account, key, folder } = home()
    fs.writeFileSync(path.join(h, FILE), JSON.stringify(sourceOf(key)))
    const made = await run(h, folder)
    expect(made.lines.slice(-2), made.said).toEqual(['carried yes', 'end ok'])
    fs.writeFileSync(path.join(account, FILE), JSON.stringify({ mcpServers: { added: { command: 'z' } } }))
    const back = await run(h, folder, TARGET, '-')
    expect(namesOf(back.lines, 'added'), back.said).toEqual(['added'])
    fs.writeFileSync(path.join(account, FILE), '{oops')
    const bad = await run(h, folder)
    expect(bad.lines.slice(-3), bad.said).toEqual(['carried nothing', 'why unreadable', 'end ok'])
    expect(fs.readFileSync(path.join(account, FILE), 'utf8')).toBe('{oops')
  }, 120_000)
})
