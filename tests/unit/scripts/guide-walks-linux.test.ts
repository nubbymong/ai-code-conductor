/**
 * [host] The Linux machine two walks of the Feature Guide add in the app
 * (scripts/guide-walks/before): what is fetched for it is named with its
 * address and its SHA-256, a wrong one stops the run before anything of it is
 * used, and nothing of it runs anywhere but on a GitHub-hosted runner.
 *
 * Nothing is fetched and no Linux is started here: the download and the
 * commands are stand-ins that only note what they were asked. The script for
 * the Linux side is run or read by bash only on a Linux or macOS machine: run,
 * it refuses at its first lines; read, one of its functions is called and none
 * of its steps runs.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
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
  const code = machine.forLinux(text).split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'))
  /** What the script does when it is run: its lines outside every function. */
  const main: string[] = []
  for (let i = 0; i < code.length; i++) {
    if (/^\w+\(\) \{$/.test(code[i])) { while (i < code.length && code[i] !== '}') i++ } else if (!/^\w+\(\) \{.*\}$/.test(code[i])) main.push(code[i])
  }
  /** A line that ends the script, with its refusal, when its question is answered no. */
  const ENDS_IN_REFUSAL = /\|\| refuse '[^']*'$/
  const SIGNS = ['GITHUB_ACTIONS', 'RUNNER_ENVIRONMENT', '/mnt/c/hostedtoolcache', '/proc/version', 'id -u']

  it('asks every sign, each ending in a refusal, before it does anything', () => {
    const at = (needle: string) => main.findIndex((l) => l.includes(needle))
    for (const sign of SIGNS) {
      expect(at(sign), sign).toBeGreaterThanOrEqual(0)
      expect(main[at(sign)], sign).toMatch(ENDS_IN_REFUSAL)
    }
    // Up to the last of them, the script does nothing but ask: its options, the
    // line that leaves a script that is only read by the test, and the signs.
    const last = Math.max(...SIGNS.map(at))
    for (const line of main.slice(0, last + 1)) {
      const asks = SIGNS.some((sign) => line.includes(sign))
      expect(asks || line === 'set -euo pipefail' || line === '[ "${BASH_SOURCE[0]}" = "$0" ] || return 0', line).toBe(true)
    }
  })

  it('checks each file by its SHA-256, ending in a refusal, before it uses one', () => {
    const sums = code.filter((l) => l.includes('sha256sum'))
    expect(sums).toHaveLength(1)
    expect(sums[0]).toContain('-c SHA256SUMS')
    expect(sums[0].trim()).toMatch(ENDS_IN_REFUSAL)
    const check = main.indexOf('check_files "$from"')
    expect(check).toBeGreaterThanOrEqual(0)
    // Both steps come after it, and nothing that is fetched is named before it.
    expect(check).toBeLessThan(main.indexOf('case $what in'))
    expect(main.slice(0, check).filter((l) => /\b(dpkg|tar|install_machine|reset_account)\b/.test(l))).toEqual([])
  })

  /** The script read by a bash of the test's own, which calls one of its functions: none of its steps runs. */
  const call = (body: string, ...args: string[]) => {
    try {
      const out = execFileSync('bash', ['-c', `source "$1"; shift; ${body}`, 'test', script, ...args], { env: { PATH: process.env.PATH || '' }, stdio: 'pipe' })
      return { code: 0, out: String(out), said: '' }
    } catch (e) {
      const err = e as { status?: number; stdout?: Buffer; stderr?: Buffer }
      return { code: err.status, out: String(err.stdout), said: String(err.stderr) }
    }
  }

  // Linux only: the script is for one, and its sha256sum is the GNU one.
  it.skipIf(process.platform !== 'linux')('refuses, with the code of a refusal, a folder with one file that is not what the list says', () => {
    const dir = folder()
    writeFileSync(join(dir, 'a'), 'right')
    writeFileSync(join(dir, 'b'), 'right')
    writeFileSync(join(dir, 'SHA256SUMS'), `${sha('right')}  a\n${sha('right')}  b\n`)
    expect(call('check_files "$1"; echo checked', dir)).toMatchObject({ code: 0, out: 'checked\n' })
    writeFileSync(join(dir, 'b'), 'wrong')
    const got = call('check_files "$1"; echo checked', dir)
    expect(got.code).toBe(3)
    expect(got.out).not.toContain('checked')
    expect(got.said).toContain("refusing: a file is not what SHA256SUMS says")
  })

  it('removes the account\u2019s home only once none of its processes is left, waited for with a bound', () => {
    const ended = code.findIndex((l) => l.trim() === 'end_processes "$user"')
    const removes = code.findIndex((l) => l.includes('rm -rf -- "${home:?}"'))
    expect(ended).toBeGreaterThanOrEqual(0)
    expect(ended).toBeLessThan(removes)
    // No wait of a fixed length stands for the condition.
    expect(code.filter((l) => /^\s*sleep [1-9]/.test(l))).toEqual([])
  })

  // The function is called with stand-ins for the three programs it runs, so no process is touched.
  it.skipIf(process.platform === 'win32')('asks until the account has no process left', () => {
    const got = call('pkill() { :; }; n=0; pgrep() { n=$((n+1)); [ "$n" -le 3 ]; }; sleep() { echo "slept $1"; }; end_processes dev; echo gone')
    expect(got).toMatchObject({ code: 0, out: 'slept 0.1\nslept 0.1\nslept 0.1\ngone\n' })
  })

  it.skipIf(process.platform === 'win32')('gives up after 10 seconds of asking, with a refusal that says why', () => {
    const got = call('pkill() { :; }; pgrep() { return 0; }; slept=0; sleep() { slept=$((slept+1)); }; trap \'echo "$slept"\' EXIT; end_processes dev; echo gone')
    expect(got.code).toBe(3)
    expect(got.out).toBe('100\n')
    expect(got.said).toContain('refusing: a process of dev was still there 10 seconds after it was ended')
  })

  // pgrep ends with 1 when it found none. Any other code but 0 says it could not ask (127: the program is not there).
  it.skipIf(process.platform === 'win32')('takes only that answer for none left, and refuses when it could not be asked', () => {
    for (const code of [2, 3, 127]) {
      const got = call(`pkill() { :; }; pgrep() { return ${code}; }; sleep() { :; }; end_processes dev; echo gone`)
      expect(got.code, String(code)).toBe(3)
      expect(got.out, String(code)).toBe('')
      expect(got.said, String(code)).toContain(`refusing: could not ask whether a process of dev was still there (pgrep ended with ${code})`)
    }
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

describe('the status line a session on the Linux machine sends', () => {
  const STAGE_DIR = join(REPO, 'scripts', 'readme-shots', 'stage')

  it('names a model as the stand-in does: its table is read, never copied', () => {
    // A stand-in whose table says another name, as the next model will.
    const dir = folder()
    const table = readFileSync(join(STAGE_DIR, 'fake-guide.js'), 'utf8')
    const raised = table.replace(/label: 'Opus [^']+', id: '[^']+'/, "label: 'Opus 9.9', id: 'claude-opus-9-9'")
    expect(raised).not.toBe(table)
    writeFileSync(join(dir, 'fake-guide.js'), raised)
    for (const f of ['content.js', 'fake-mode.js']) copyFileSync(join(STAGE_DIR, f), join(dir, f))
    copyFileSync(join(BEFORE, 'linux-statusline.js'), join(dir, 'linux-statusline.js'))
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ statusLine: { command: '/srv/guide/aicc-helper status --store /srv/guide/store' } }))
    // The session helper is a stand-in too: what it is given is printed, and nothing is started.
    writeFileSync(join(dir, 'run.js'), `
      const path = require('path')
      let sent = ''
      require('child_process').spawn = () => ({ on() {}, stdin: { on() {}, end(s) { sent = s } } })
      process.env.HOME = '/srv/guide'
      process.argv.push('--settings', path.join(__dirname, 'settings.json'), '--model', 'opus[1m]')
      require('./linux-statusline.js')
      setTimeout(() => { process.stdout.write(sent) }, 2000)
    `)
    const out = execFileSync(process.execPath, [join(dir, 'run.js')], { cwd: dir, env: { PATH: process.env.PATH || '', CCC_E2E_DATA_DIR: join(dir, 'data'), HOME: dir, USERPROFILE: dir, APPDATA: join(dir, 'appdata'), LOCALAPPDATA: join(dir, 'localappdata') }, stdio: 'pipe', timeout: 15000 })
    expect((JSON.parse(String(out)) as { model: unknown }).model).toEqual({ id: 'claude-opus-9-9', display_name: 'Opus 9.9' })
  })
})
