import { describe, it, expect, afterAll } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, relative, resolve, sep } from 'path'
import { gzipSync } from 'zlib'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { buildPe } from './pe-image'
import {
  REGISTRY,
  fetchLocked,
  integrityOf,
  parseArgs,
  registryTarball,
  selectPackages,
  unpackTarball,
  unpackedProblems,
} from '../../../scripts/fetch-locked-arch-packages.mjs'

/**
 * Every entry under `dir` that is not a folder (a file, or a link the
 * script should never have left), by its path from `dir` with forward
 * slashes: what the script put in place.
 */
function listFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name)
      if (e.isDirectory()) walk(full)
      else out.push(relative(dir, full).split(sep).join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

/**
 * 2.1.3-beta.30 (plan step L10.2, choice C13, planning #530): the x64 build
 * job packages the arm64 app too, so it puts into node_modules each optional
 * package of the app's tree that npm skipped for being arm64 (today only
 * node-screenshots-win32-arm64-msvc), exactly as package-lock.json pins it:
 * the public registry's tarball for its locked version, its SHA-512 the
 * lock's, unpacked as regular files only, its package.json and its native
 * module checked. No unpinned download, no new registry, a mismatch refused.
 */

const ROOT = resolve(__dirname, '../../..')
const LOCK = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf-8'))
const ARM64 = 0xaa64

/** One ustar header and its data, as `npm pack` writes them. */
function tarEntry(name: string, data: Buffer, { type = '0', prefix = '' }: { type?: string; prefix?: string } = {}): Buffer {
  const h = Buffer.alloc(512)
  h.write(name, 0, 100, 'utf8')
  h.write('0000644\0', 100)
  h.write('0000000\0', 108)
  h.write('0000000\0', 116)
  h.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124)
  h.write('00000000000\0', 136)
  h.write('        ', 148)
  h.write(type, 156)
  h.write('ustar\0', 257)
  h.write('00', 263)
  if (prefix) h.write(prefix, 345, 155, 'utf8')
  let sum = 0
  for (const b of h) sum += b
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  return Buffer.concat([h, data, Buffer.alloc((512 - (data.length % 512)) % 512)])
}
const tgz = (...entries: Buffer[]) => gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))
const meta = (name: string, version: string) => Buffer.from(JSON.stringify({ name, version }))
const armModule = () => Buffer.from(buildPe({ machine: ARM64 }).bytes)
const x64Module = () => Buffer.from(buildPe({ machine: 0x8664 }).bytes)

const NAME = 'node-screenshots-win32-arm64-msvc'
const VERSION = '0.2.8'
const MODULE = 'node-screenshots.win32-arm64-msvc.node'
const goodTarball = () => tgz(tarEntry('package/package.json', meta(NAME, VERSION)), tarEntry(`package/${MODULE}`, armModule()), tarEntry('package/README.md', Buffer.from('hi')))

const made: string[] = []
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true })
})
/** A repo root holding a lock with one entry for `NAME` pinned to `bytes`, and an empty node_modules. */
function repo(bytes: Uint8Array, entry: Record<string, unknown> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'ccc-fetch-locked-'))
  made.push(root)
  mkdirSync(join(root, 'node_modules'))
  const lock = {
    lockfileVersion: 3,
    packages: {
      '': { name: 'app' },
      [`node_modules/${NAME}`]: { version: VERSION, resolved: registryTarball(NAME, VERSION), integrity: integrityOf(bytes), cpu: ['arm64'], optional: true, os: ['win32'], ...entry },
    },
  }
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify(lock))
  return root
}
async function run(root: string, fetchBytes: (url: string) => Promise<Uint8Array>) {
  const out: string[] = []
  const urls: string[] = []
  const code = await fetchLocked({ root, os: 'win32', cpu: 'arm64', fetchBytes: async (u: string) => { urls.push(u); return fetchBytes(u) }, log: (l: string) => out.push(l), error: (l: string) => out.push(l) })
  return { code, out: out.join('\n'), urls }
}

describe('fetch-locked-arch-packages: the arm64 app\'s optional native packages, as the lock pins them (L10.2)', () => {
  it('the lock pins exactly one optional arm64 Windows package of the app (node-screenshots\' module), from the public registry by its version, by SHA-512', () => {
    const arm = selectPackages(LOCK, 'win32', 'arm64')
    expect(arm.map((p: { key: string; version: string; problems: string[] }) => [p.key, p.version, p.problems])).toEqual([[`node_modules/${NAME}`, VERSION, []]])
    expect(arm[0].resolved).toBe(`${REGISTRY}${NAME}/-/${NAME}-${VERSION}.tgz`)
    expect(arm[0].integrity).toMatch(/^sha512-/)
    // Its x64 twin is the one npm installs on the x64 runner.
    expect(selectPackages(LOCK, 'win32', 'x64').map((p: { key: string }) => p.key)).toEqual(['node_modules/node-screenshots-win32-x64-msvc'])
    // The version is the one node-screenshots asks for.
    expect(LOCK.packages['node_modules/node-screenshots'].optionalDependencies[NAME]).toBe(VERSION)
  })

  it('selects only optional packages of the app for that system and architecture, and finds what is wrong with one pinned any other way', () => {
    const base = { version: '1.0.0', resolved: registryTarball('a', '1.0.0'), integrity: `sha512-${'A'.repeat(86)}==`, os: ['win32'], cpu: ['arm64'], optional: true }
    const lock = {
      lockfileVersion: 3,
      packages: {
        '': {},
        'node_modules/a': base,
        'node_modules/dev': { ...base, dev: true },
        'node_modules/devopt': { ...base, devOptional: true },
        'node_modules/required': { ...base, optional: undefined },
        'node_modules/x64': { ...base, cpu: ['x64'] },
        'node_modules/linux': { ...base, os: ['linux'] },
        'node_modules/@s/b': { ...base, resolved: registryTarball('@s/b', '1.0.0') },
        'node_modules/elsewhere': { ...base, resolved: 'https://example.invalid/elsewhere-1.0.0.tgz' },
        'node_modules/plainhttp': { ...base, resolved: 'http://registry.npmjs.org/plainhttp/-/plainhttp-1.0.0.tgz' },
        'node_modules/sha1': { ...base, resolved: registryTarball('sha1', '1.0.0'), integrity: 'sha1-abc=' },
        'node_modules/range': { ...base, version: '^1.0.0', resolved: registryTarball('range', '1.0.0') },
        'node_modules/otherver': { ...base, resolved: registryTarball('otherver', '1.0.1') },
      },
    }
    const got = Object.fromEntries(selectPackages(lock, 'win32', 'arm64').map((p: { key: string; problems: string[] }) => [p.key, p.problems.length]))
    expect(got).toEqual({ 'node_modules/a': 0, 'node_modules/@s/b': 0, 'node_modules/elsewhere': 1, 'node_modules/plainhttp': 1, 'node_modules/sha1': 1, 'node_modules/range': 1, 'node_modules/otherver': 1 })
    expect(registryTarball('@s/b', '1.0.0')).toBe(`${REGISTRY}@s/b/-/b-1.0.0.tgz`)
    expect(() => selectPackages({ lockfileVersion: 2, packages: {} }, 'win32', 'arm64')).toThrow(/version 3/)
  })

  it('takes --os win32 and --cpu x64 or arm64, once each, and nothing else', () => {
    expect(parseArgs(['--os', 'win32', '--cpu', 'arm64'])).toEqual({ os: 'win32', cpu: 'arm64' })
    for (const bad of [[], ['--os', 'win32'], ['--os', 'linux', '--cpu', 'arm64'], ['--os', 'win32', '--cpu', 'ia32'], ['--os', 'win32', '--cpu', 'arm64', '--cpu', 'x64'], ['--registry', 'x'], ['--os']]) expect(parseArgs(bad), bad.join(' ')).toHaveProperty('problem')
  })

  it('unpacks an npm tarball as regular files under package/, honouring pax and prefix names, and refuses links, escapes and anything outside package/', () => {
    expect([...unpackTarball(goodTarball()).keys()]).toEqual(['package.json', MODULE, 'README.md'])
    const long = 'a'.repeat(120)
    const pax = Buffer.from(`${(` path=package/${long}.txt\n`.length + 3)} path=package/${long}.txt\n`)
    expect([...unpackTarball(tgz(tarEntry('PaxHeader', pax, { type: 'x' }), tarEntry('package/short', Buffer.from('x')), tarEntry('deep/file.js', Buffer.from('y'), { prefix: 'package/lib' }))).keys()]).toEqual([`${long}.txt`, 'lib/deep/file.js'])
    expect([...unpackTarball(tgz(tarEntry('package/lib/', Buffer.alloc(0), { type: '5' }), tarEntry('package/lib/x.js', Buffer.from('x')))).keys()]).toEqual(['lib/x.js'])
    for (const [what, archive] of [
      ['a symbolic link', tgz(tarEntry('package/link', Buffer.alloc(0), { type: '2' }))],
      ['a hard link', tgz(tarEntry('package/link', Buffer.alloc(0), { type: '1' }))],
      ['a device', tgz(tarEntry('package/dev', Buffer.alloc(0), { type: '3' }))],
      ['a ..', tgz(tarEntry('package/../evil.js', Buffer.from('x')))],
      ['an absolute path', tgz(tarEntry('/package/evil.js', Buffer.from('x')))],
      ['a drive path', tgz(tarEntry('C:/package/evil.js', Buffer.from('x')))],
      ['a path outside package/', tgz(tarEntry('other/evil.js', Buffer.from('x')))],
      ['a stream name', tgz(tarEntry('package/a.js:evil', Buffer.from('x')))],
      ['a name twice', tgz(tarEntry('package/a.js', Buffer.from('x')), tarEntry('package/A.js', Buffer.from('y')))],
    ] as const) expect(() => unpackTarball(archive), what).toThrow()
    // A header whose checksum does not add up.
    const broken = Buffer.concat([tarEntry('package/a.js', Buffer.from('x')), Buffer.alloc(1024)])
    broken[0] = 'q'.charCodeAt(0)
    expect(() => unpackTarball(gzipSync(broken))).toThrow(/checksum/)
  })

  it('checks the unpacked package: its name and version are the lock\'s, and its native module is of the architecture asked for', () => {
    const pkg = { name: NAME, version: VERSION }
    const files = (mod: Buffer | null, m = meta(NAME, VERSION)) => new Map<string, Buffer>([['package.json', m], ...(mod ? [[MODULE, mod] as [string, Buffer]] : [])])
    expect(unpackedProblems(files(armModule()), pkg, 'win32', 'arm64')).toEqual([])
    // An x64 native module where the arm64 app loads it.
    expect(unpackedProblems(files(x64Module()), pkg, 'win32', 'arm64').join('\n')).toMatch(/node-screenshots\.win32-arm64-msvc\.node is built for x64, not arm64/)
    expect(unpackedProblems(files(armModule(), meta(NAME, '0.2.7')), pkg, 'win32', 'arm64').join('\n')).toMatch(/not node-screenshots-win32-arm64-msvc@0\.2\.8/)
    expect(unpackedProblems(files(null), pkg, 'win32', 'arm64').join('\n')).toMatch(/holds no \.node/)
    expect(unpackedProblems(new Map(), pkg, 'win32', 'arm64')).toEqual(['has no package.json that can be read'])
  })

  it('fetches only the lock\'s URL, puts the package where npm would, and refuses (writing nothing) a tarball whose SHA-512 is not the lock\'s', async () => {
    const bytes = goodTarball()
    const root = repo(bytes)
    const ok = await run(root, async () => bytes)
    expect(ok.code, ok.out).toBe(0)
    expect(ok.urls).toEqual([registryTarball(NAME, VERSION)])
    expect(listFiles(join(root, 'node_modules', NAME))).toEqual(['README.md', MODULE, 'package.json'].sort())
    expect(ok.out).toMatch(/its SHA-512 is the lock's/)
    expect(listFiles(join(root, 'node_modules'))).toEqual(['README.md', MODULE, 'package.json'].sort().map((f) => `${NAME}/${f}`))
    // Run again: it is there, with that name and version, and is left alone.
    const again = await run(root, async () => { throw new Error('no download expected') })
    expect(again.code, again.out).toBe(0)
    expect(again.urls).toEqual([])

    // One byte changed in transit: refused, nothing written.
    const tampered = Buffer.from(bytes)
    tampered[tampered.length - 1] ^= 1
    const root2 = repo(bytes)
    const bad = await run(root2, async () => tampered)
    expect(bad.code).toBe(1)
    expect(bad.out).toMatch(/REFUSED node-screenshots-win32-arm64-msvc@0\.2\.8: the tarball's SHA-512 is sha512-.*, not the lock's/)
    expect(listFiles(join(root2, 'node_modules'))).toEqual([])
  })

  it('refuses a lock entry pinned off the registry without downloading it, a package of the wrong architecture, and a folder already holding another version', async () => {
    const bytes = goodTarball()
    const off = await run(repo(bytes, { resolved: 'https://example.invalid/x.tgz' }), async () => bytes)
    expect(off.code).toBe(1)
    expect(off.urls).toEqual([])
    expect(off.out).toMatch(/not the registry's tarball/)

    const x64 = tgz(tarEntry('package/package.json', meta(NAME, VERSION)), tarEntry(`package/${MODULE}`, x64Module()))
    const root = repo(x64)
    const wrong = await run(root, async () => x64)
    expect(wrong.code).toBe(1)
    expect(wrong.out).toMatch(/is built for x64, not arm64: nothing was written/)
    expect(existsSync(join(root, 'node_modules', NAME))).toBe(false)

    const root3 = repo(bytes)
    mkdirSync(join(root3, 'node_modules', NAME))
    writeFileSync(join(root3, 'node_modules', NAME, 'package.json'), meta(NAME, '0.2.7'))
    const other = await run(root3, async () => bytes)
    expect(other.code).toBe(1)
    expect(other.urls).toEqual([])
    expect(other.out).toMatch(/already holds/)
  })

  it('runs in the Windows release job and the release/* test installer after the tests and before the package is made, for arm64 (and nowhere else)', () => {
    const LINE = 'node scripts/fetch-locked-arch-packages.mjs --os win32 --cpu arm64'
    type Step = { name?: string; run?: string; if?: unknown }
    const jobs = (file: string) => (yaml.load(readFileSync(resolve(ROOT, file), 'utf-8').replace(/\r\n/g, '\n')) as { jobs: Record<string, { steps?: Step[] }> }).jobs
    const release = jobs('.github/workflows/release.yml')
    const ci = jobs('.github/workflows/ci.yml')
    const runsOf = (all: Record<string, { steps?: Step[] }>) => Object.entries(all).flatMap(([id, j]) => (j.steps ?? []).filter((s) => (s.run ?? '').includes('fetch-locked-arch-packages')).map((s) => [id, s.run!.trim()]))
    expect(runsOf(release)).toEqual([['build-windows', LINE]])
    expect(runsOf(ci)).toEqual([['release-windows-installer', LINE]])
    for (const [steps, pack, tests] of [
      [release['build-windows'].steps!, /npx electron-builder --win --publish never/, 'npx vitest run'],
      [ci['release-windows-installer'].steps!, /npx electron-builder --win --publish never --config\.npmRebuild=false/, null],
    ] as const) {
      const at = steps.findIndex((s) => s.run?.trim() === LINE)
      const pk = steps.findIndex((s) => pack.test(s.run ?? ''))
      expect(at).toBeGreaterThan(-1)
      expect(pk).toBeGreaterThan(at)
      expect(steps[at].if).toBeUndefined()
      if (tests) expect(steps.findIndex((s) => (s.run ?? '').includes(tests))).toBeLessThan(at)
    }
    // The Store package (release.yml, a second electron-builder run after the
    // installer's) packs node_modules as it stands, the fetched arm64 module
    // included, so its certification note names it.
    const bw = release['build-windows'].steps!
    expect(bw.findIndex((s) => s.name === 'Package Microsoft Store MSIX')).toBeGreaterThan(bw.findIndex((s) => s.run?.trim() === LINE))
    const lines = readFileSync(resolve(ROOT, '.github/workflows/release.yml'), 'utf-8').replace(/\r\n/g, '\n').split('\n')
    const msix = lines.findIndex((l) => l.trim() === '- name: Package Microsoft Store MSIX')
    let top = msix
    while (top > 0 && lines[top - 1].trim().startsWith('#')) top--
    const note = lines.slice(top, msix).map((l) => l.trim().replace(/^#\s?/, '')).join(' ')
    expect(note).toContain('node-screenshots-win32-arm64-msvc')
    expect(note).toContain('certification question')
  })
})
