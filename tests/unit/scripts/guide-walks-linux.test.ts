/**
 * [host] The Linux machine two walks of the Feature Guide add in the app
 * (scripts/guide-walks/before): what is fetched for it is named with its
 * address and its SHA-256, a wrong one stops the run before anything of it is
 * used, and nothing of it runs anywhere but on a GitHub-hosted runner.
 *
 * Nothing is fetched and no Linux is started here: the download and the
 * commands are stand-ins that only note what they were asked. The script for
 * the Linux side runs only on a Linux or macOS machine, where it refuses.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const REPO = resolve(__dirname, '..', '..', '..')
const BEFORE = join(REPO, 'scripts', 'guide-walks', 'before')
const req = createRequire(join(BEFORE, 'linux-machine.cjs'))

type Item = { name: string; url: string; sha256: string; use: string }
type Signs = { platform: string; env: Record<string, string | undefined>; exists: (p: string) => boolean }
const packages = JSON.parse(readFileSync(join(BEFORE, 'linux-packages.json'), 'utf8')) as { files: Item[] }
const machine = req('./linux-machine.cjs') as {
  refusal: (signs: Signs) => string | null
  fetchAll: (files: Item[], dir: string, download: (url: string, to: string) => void) => string[]
  sumsOf: (files: Item[]) => string
  bringUp: (given: { theme: string }, deps: Record<string, unknown>) => Promise<unknown>
  toLinuxPath: (windows: string) => string
  forLinux: (text: string) => string
  NAME: string
  USER: string
}

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'guide-linux-')); made.push(d); return d }
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

const HOSTED: Signs = { platform: 'win32', env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }, exists: () => true }

describe('what is fetched for the Linux machine', () => {
  it('is each a file of an https address with its SHA-256, the image, node and the ssh server', () => {
    for (const f of packages.files) {
      expect(f.url.startsWith('https://'), f.name).toBe(true)
      expect(f.url.endsWith(`/${f.name}`), f.name).toBe(true)
      expect(f.sha256, f.name).toMatch(/^[0-9a-f]{64}$/)
      expect(['image', 'node', 'package'], f.name).toContain(f.use)
    }
    const uses = packages.files.map((f) => f.use)
    expect(uses.filter((u) => u === 'image')).toHaveLength(1)
    expect(uses.filter((u) => u === 'node')).toHaveLength(1)
    expect(packages.files.filter((f) => f.use === 'package').map((f) => f.name.split('_')[0]).sort()).toEqual(['libwrap0', 'openssh-server', 'openssh-sftp-server'])
    expect(new Set(packages.files.map((f) => f.name)).size).toBe(packages.files.length)
  })

  it('takes the same Linux image, at the same SHA-256, as the CI job that runs the helper on one', () => {
    const ci = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8')
    const image = packages.files.find((f) => f.use === 'image')!
    expect(ci).toContain(image.url)
    expect(ci).toContain(image.sha256)
  })

  it('keeps a file that is what the list says, and fetches it once', () => {
    const dir = folder()
    const file = { name: 'a.bin', url: 'https://example.com/a.bin', sha256: sha('right'), use: 'package' }
    const asked: string[] = []
    const download = (url: string, to: string) => { asked.push(url); writeFileSync(to, 'right') }
    expect(machine.fetchAll([file], dir, download)).toEqual([join(dir, 'a.bin')])
    machine.fetchAll([file], dir, download)
    expect(asked).toEqual([file.url])
  })

  it('stops at a file of another SHA-256, and does not keep it', () => {
    const dir = folder()
    const file = { name: 'a.bin', url: 'https://example.com/a.bin', sha256: sha('right'), use: 'package' }
    expect(() => machine.fetchAll([file], dir, (_u, to) => writeFileSync(to, 'wrong'))).toThrow(/a\.bin is not what the list says/)
    expect(existsSync(join(dir, 'a.bin'))).toBe(false)
  })

  it('writes the list the Linux side checks the files against', () => {
    const files = [
      { name: 'i.tar.gz', url: 'https://example.com/i.tar.gz', sha256: 'a'.repeat(64), use: 'image' },
      { name: 'n.tar.xz', url: 'https://example.com/n.tar.xz', sha256: 'b'.repeat(64), use: 'node' },
    ]
    // The image is read by Windows, which imports it: the Linux side is given the rest.
    expect(machine.sumsOf(files)).toBe(`${'b'.repeat(64)}  n.tar.xz\n`)
  })

  it('names a Windows path as the Linux sees it', () => {
    expect(machine.toLinuxPath('D:\\a\\repo\\in')).toBe('/mnt/d/a/repo/in')
  })

  it('gives the machine an address under a name reserved for examples', () => {
    expect(machine.NAME).toMatch(/^[a-z]+\.example$/)
    expect(`${machine.USER}@${machine.NAME}`).toMatch(/^[a-z]+@[a-z]+\.example$/)
  })
})

describe('where the Linux machine may be made', () => {
  it('only on a GitHub-hosted Windows runner, told by more than one sign', () => {
    expect(machine.refusal(HOSTED)).toBeNull()
    const without: Array<[string, Signs]> = [
      ['another system', { ...HOSTED, platform: 'linux' }],
      ['a Mac', { ...HOSTED, platform: 'darwin' }],
      ['no CI', { ...HOSTED, env: { RUNNER_ENVIRONMENT: 'github-hosted' } }],
      ['a self-hosted runner', { ...HOSTED, env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'self-hosted' } }],
      ['no hosted image', { ...HOSTED, exists: () => false }],
      ['nothing at all', { platform: 'win32', env: {}, exists: () => false }],
    ]
    for (const [which, signs] of without) expect(machine.refusal(signs), which).toBeTruthy()
  })

  it('refused, it fetches nothing and starts nothing', async () => {
    const asked: string[] = []
    const deps = {
      platform: 'win32', env: {}, exists: () => true, work: folder(),
      download: (u: string) => { asked.push(u) },
      run: (program: string) => { asked.push(program); return '' },
    }
    await expect(machine.bringUp({ theme: 'dark' }, deps)).rejects.toThrow(/refusing/)
    expect(asked).toEqual([])
  })

  it('a file that is not what the list says stops it before any command runs', async () => {
    const ran: string[] = []
    const deps = {
      ...HOSTED, work: folder(),
      download: (_u: string, to: string) => writeFileSync(to, 'not the file'),
      run: (program: string) => { ran.push(program); return '' },
    }
    await expect(machine.bringUp({ theme: 'dark' }, deps)).rejects.toThrow(/is not what the list says/)
    expect(ran).toEqual([])
  })
})

describe('the script that puts node and the stand-ins on the Linux machine', () => {
  const script = join(BEFORE, 'linux-assistants.sh')
  const text = readFileSync(script, 'utf8')
  const code = text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'))

  it('asks every sign before it does anything', () => {
    const at = (needle: string) => code.findIndex((l) => l.includes(needle))
    const firstAct = code.findIndex((l) => /^\s*(dpkg|tar|useradd|rm|pkill|mkdir|cp)\b/.test(l))
    for (const sign of ['GITHUB_ACTIONS', 'RUNNER_ENVIRONMENT', '/mnt/c/hostedtoolcache', '/proc/version', 'id -u']) {
      expect(at(sign), sign).toBeGreaterThanOrEqual(0)
      expect(at(sign), sign).toBeLessThan(firstAct)
    }
  })

  it('checks each file by its SHA-256 before it uses one', () => {
    const check = code.findIndex((l) => l.includes('sha256sum') && l.includes('-c'))
    const use = code.findIndex((l) => /\b(dpkg|tar)\b/.test(l))
    expect(check).toBeGreaterThanOrEqual(0)
    expect(check).toBeLessThan(use)
  })

  it('is handed to Linux with LF line ends, whatever the checkout gave it', () => {
    expect(machine.forLinux('set -e\r\nexit 0\r\n')).toBe('set -e\nexit 0\n')
    expect(machine.forLinux(text)).not.toContain('\r')
  })

  it.skipIf(process.platform === 'win32')('refuses, run anywhere else, even told it is on a hosted runner', () => {
    const run = (env: Record<string, string>) => {
      try {
        execFileSync('bash', [script, 'install', '/nowhere'], { env: { PATH: process.env.PATH || '', ...env }, stdio: 'pipe' })
        return { code: 0, said: '' }
      } catch (e) {
        const err = e as { status?: number; stderr?: Buffer }
        return { code: err.status, said: String(err.stderr) }
      }
    }
    for (const env of [{}, { GITHUB_ACTIONS: 'true' }, { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }]) {
      const got = run(env as Record<string, string>)
      expect(got.code, JSON.stringify(env)).toBe(3)
      expect(got.said, JSON.stringify(env)).toMatch(/refusing/)
    }
  })
})
