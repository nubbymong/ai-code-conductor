// 2.1.3-beta.43 (SWEP43): what the start removes, and from where. It deletes files of the user's installation, so each place has
// what goes and, beside it, what stays. A real folder; the app's own resources folder is this test's.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'

const h = vi.hoisted(() => ({ root: '', logged: [] as string[] }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { h.logged.push(m) }, logWarn: (m: string) => { h.logged.push(m) }, logError: (m: string) => { h.logged.push(m) },
}))

import { composeProviders } from '../../../src/main/providers/compose'
import { startLeftoverSweep, sweepLeftovers } from '../../../src/main/leftover-sweep'

const DAY = 86_400_000
const made: string[] = []
const put = (...at: string[]): string => {
  mkdirSync(join(h.root, ...at.slice(0, -1)), { recursive: true })
  const file = join(h.root, ...at)
  writeFileSync(file, 'x')
  return file
}
const names = (...at: string[]): string[] => readdirSync(join(h.root, ...at)).sort()
/** A name of a copy set aside `days` ago, as the app writes it. */
const aside = (file: string, days: number, suffix = ''): string => `${file}.corrupt-${Date.now() - days * DAY}${suffix}`
/** Past the thirty days: every file this test writes is then old enough where age is read from the file. */
const later = (): number => Date.now() + 31 * DAY

const TEMP = '.claude.json.tmp.4242.0123456789ab'
const TEMP_OLDER_FORM = '.claude.json.tmp.4242.1766500000000'

beforeAll(() => { composeProviders() })
beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'sweep-'))
  made.push(base)
  h.root = join(base, 'resources')
  mkdirSync(h.root)
  h.logged.length = 0
})
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

describe('account homes', () => {
  it('unfinished writes thirty days old go, from added accounts and session homes; the account\'s own files stay', async () => {
    const stays = ['.claude.json', '.claude.json.backup', '.credentials.json', 'notes.txt']
    for (const n of [...stays, TEMP, TEMP_OLDER_FORM]) put('account-profiles', 'p1', n)
    put('account-homes', 's1', TEMP)
    // Deeper is the program's own folder: nothing there is looked at.
    put('account-profiles', 'p1', '.claude', TEMP)
    put('account-profiles', 'p1', '.claude', 'projects', 'conversation.jsonl')
    // Beside the homes, not in one.
    put('account-profiles', TEMP)

    await sweepLeftovers(later())

    expect(names('account-profiles', 'p1')).toEqual([...stays, '.claude'].sort())
    expect(names('account-homes', 's1')).toEqual([])
    expect(existsSync(join(h.root, 'account-profiles', 'p1', '.claude', TEMP))).toBe(true)
    expect(existsSync(join(h.root, 'account-profiles', 'p1', '.claude', 'projects', 'conversation.jsonl'))).toBe(true)
    expect(existsSync(join(h.root, 'account-profiles', TEMP))).toBe(true)
    expect(h.logged).toEqual(['[leftovers] removed 3 files'])
  })

  // The program can leave the only copy of its new settings there after a write that failed, so it is kept as long as a copy the app
  // sets aside.
  // The age is what keeps the removal away from the file of a session that is running, so it is read from both sides.
  it('a minute short of thirty days it stays, and a minute past them it goes', async () => {
    put('account-profiles', 'p1', TEMP)
    put('account-homes', 's1', TEMP)
    await sweepLeftovers(Date.now() + 30 * DAY - 60_000)
    expect(names('account-profiles', 'p1')).toEqual([TEMP])
    expect(names('account-homes', 's1')).toEqual([TEMP])
    expect(h.logged).toEqual([])
    await sweepLeftovers(Date.now() + 30 * DAY + 60_000)
    expect(names('account-profiles', 'p1')).toEqual([])
    expect(names('account-homes', 's1')).toEqual([])
  })
})

describe('copies set aside because they could not be read', () => {
  it('saved files: older than 30 days by the time in the name go; younger, other names and the recovery mirror stay', async () => {
    const old = [aside('configs.json', 31), aside('session-state.json', 40), aside('app-meta.json', 400)]
    const stays = [
      aside('configs.json', 29), aside('settings.json', -1), 'configs.json', 'session-state.json.bak', 'app-meta.json.bak',
      'configs.json.corrupt-old', `configs.json.corrupt-${Date.now() - 40 * DAY}.keep`, 'configs.json.corrupt-1000000000', 'tokenomics.json',
    ]
    for (const n of [...old, ...stays]) put('CONFIG', n)
    await sweepLeftovers()
    expect(names('CONFIG')).toEqual(stays.sort())
  })

  it('channel files: both forms of the name go once old', async () => {
    const old = [aside('rules.json', 31, '-0123abcd'), aside('feature-state.json', 31)]
    const stays = [aside('rules.json', 2, '-0123abcd'), 'rules.json', '2026-01-01.jsonl']
    for (const n of [...old, ...stays]) put('conductor-channels', n)
    await sweepLeftovers()
    expect(names('conductor-channels')).toEqual(stays.sort())
  })

  // A web sign-in's records that could not be read are set aside, and the start then clears no sign-in while that copy is
  // there (session-store.ts and its like, through quarantinedCopyOf). So those copies are kept, however old.
  it('the copy a start still reads is kept: every caller of quarantinedCopyOf', async () => {
    const main = join(__dirname, '..', '..', '..', 'src', 'main')
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []))
    const read: string[] = []
    for (const file of files(main)) {
      if (relative(main, file).split(sep).join('/') === 'channel-storage.ts') continue
      const src = readFileSync(file, 'utf8')
      for (const call of src.matchAll(/\bquarantinedCopyOf\(([A-Za-z_]+)\)/g)) {
        const name = new RegExp(`const ${call[1]} = '([^']+)'`).exec(src)?.[1]
        expect(name, `${file}: the file name quarantinedCopyOf is asked about`).toBeTruthy()
        read.push(name!)
      }
    }
    expect(read.length).toBeGreaterThanOrEqual(2)
    const copies = read.map((n) => aside(n, 400, '-0123abcd'))
    for (const n of copies) put('conductor-channels', n)
    await sweepLeftovers()
    expect(names('conductor-channels')).toEqual(copies.sort())
  })
})

describe('the skills folder of the resources folder', () => {
  it('goes when it is empty, and stays with anything in it', async () => {
    mkdirSync(join(h.root, 'skills'))
    await sweepLeftovers()
    expect(names()).toEqual([])
    expect(h.logged).toEqual(['[leftovers] removed 0 files and the empty skills folder'])

    put('skills', 'mine', 'SKILL.md')
    await sweepLeftovers()
    expect(existsSync(join(h.root, 'skills', 'mine', 'SKILL.md'))).toBe(true)
  })

  // data-paths.ts and the installer's folder page made it at every start and install; nothing reads it.
  it('is made by neither the app nor the installer', () => {
    const root = join(__dirname, '..', '..', '..')
    expect(readFileSync(join(root, 'src', 'main', 'data-paths.ts'), 'utf8')).not.toContain("'skills'")
    expect(readFileSync(join(root, 'build', 'installer.nsh'), 'utf8')).not.toContain('CreateDirectory "$0\\skills"')
  })
})

// 2.1.3-beta.44: the file ssh reads a user name from, left in the temp folder by an app or a computer that stopped first.
describe('a configuration file for one ssh left in the temp folder', () => {
  /** A folder of `temp` holding `files`, last written `days` ago. */
  const left = (temp: string, name: string, files: string[], days: number): string => {
    const dir = join(temp, name)
    mkdirSync(dir)
    for (const f of files) writeFileSync(join(dir, f), 'x')
    const then = new Date(Date.now() - days * DAY)
    utimesSync(dir, then, then)
    return dir
  }
  const tempFolder = (): string => { const t = join(h.root, 'temp'); mkdirSync(t); return t }

  it('goes a day after it was written, with its folder; a fresh one, another name and a folder with more in it stay', async () => {
    const temp = tempFolder()
    left(temp, 'aicc-ssh-AbC123', ['config'], 2)
    left(temp, 'aicc-ssh-Xy9999', [], 2)
    const fresh = left(temp, 'aicc-ssh-Fr3sh0', ['config'], 0)
    const more = left(temp, 'aicc-ssh-M0re00', ['config', 'notes'], 2)
    const other = left(temp, 'aicc-ssh-toolong1', ['config'], 2)
    writeFileSync(join(temp, 'aicc-ssh-aFile1'), 'x')

    const sum = await sweepLeftovers(Date.now(), temp)

    expect(readdirSync(temp).sort()).toEqual(['aicc-ssh-Fr3sh0', 'aicc-ssh-M0re00', 'aicc-ssh-aFile1', 'aicc-ssh-toolong1'])
    expect(readdirSync(fresh)).toEqual(['config'])
    expect(readdirSync(more)).toEqual(['notes'])
    expect(readdirSync(other)).toEqual(['config'])
    expect(sum).toEqual({ files: 2, folders: 2, failed: 0 })
  })

  // The age is the only thing that keeps the folder of a session that is starting now.
  it('keeps a fresh, empty folder and takes one a day old', async () => {
    const temp = tempFolder()
    left(temp, 'aicc-ssh-Fr3sh1', [], 0)
    left(temp, 'aicc-ssh-D4y0ld', [], 1.1)

    const sum = await sweepLeftovers(Date.now(), temp)

    expect(readdirSync(temp)).toEqual(['aicc-ssh-Fr3sh1'])
    expect(sum).toEqual({ files: 0, folders: 1, failed: 0 })
  })

  it('is looked for in the system\'s temp folder at the start', async () => {
    const temp = tempFolder()
    const old = left(temp, 'aicc-ssh-St4rt0', ['config'], 2)
    const before = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR }
    try {
      for (const k of Object.keys(before)) process.env[k] = temp
      startLeftoverSweep()
      await vi.waitFor(() => expect(existsSync(old)).toBe(false))
    } finally {
      for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    }
  })
})

describe('the start', () => {
  it('a resources folder with none of these is left as it is, and nothing is logged', async () => {
    await sweepLeftovers(later())
    expect(names()).toEqual([])
    expect(h.logged).toEqual([])
  })

  // index.ts builds the window and cannot be imported here: its text is read, as other start-order tests do.
  it('runs at the window\'s first draw, and nowhere earlier', () => {
    const index = readFileSync(join(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const from = index.indexOf("mainWindow.on('ready-to-show'")
    expect(from).toBeGreaterThan(0)
    const handler = index.slice(from, index.indexOf('\n  })\n', from))
    expect(handler).toMatch(/^\s*startLeftoverSweep\(\)$/m)
    expect(index.match(/\bstartLeftoverSweep\(\)/g)).toHaveLength(1)
  })
})
