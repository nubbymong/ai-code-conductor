/**
 * scripts/ci/update-target.cjs, the two readings the update-keeps-sessions job
 * (#871) takes before it installs anything: which release the installed old app
 * will take itself to, and whether a pinned installer's sum is the release's
 * own. Pure: lists and texts in, answers out.
 */
import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import { tmpdir } from 'os'
import { createRequire } from 'module'

type Release = { tag_name: string; draft: boolean; assets: Array<{ name: string }> }
const { checksumProblem, compareTags, installerPrefixes, main, newestFor, parseTag } = createRequire(__filename)('../../../scripts/ci/update-target.cjs') as {
  main: (argv: string[]) => void
  installerPrefixes: () => string[]
  parseTag: (tag: string) => number[] | null
  compareTags: (a: string, b: string) => number
  newestFor: (releases: Release[], from: string) => { version: string; installer: string }
  checksumProblem: (manifest: string, pin: { file: string; sha256: string }) => string | null
}

const rel = (tag: string, o: { draft?: boolean; assets?: string[] } = {}) => ({
  tag_name: tag,
  draft: o.draft ?? false,
  assets: (o.assets ?? [`AI-Code-Conductor-${tag.replace(/^v/, '')}.exe`, 'CHECKSUMS.txt']).map((name) => ({ name })),
})

describe('which release the installed app takes itself to', () => {
  it('orders beta below rc below final, and by number, as the app does', () => {
    const order = ['v2.1.2', 'v2.1.3-beta.2', 'v2.1.3-beta.39', 'v2.1.3-rc.1', 'v2.1.3']
    for (let i = 1; i < order.length; i++) expect(compareTags(order[i], order[i - 1]), `${order[i]} above ${order[i - 1]}`).toBe(1)
    expect(compareTags('v2.1.3', 'v2.1.3')).toBe(0)
    expect(parseTag('v2.1.3-dev')).toBeNull()
  })

  it('answers the order as text, never as a number through the console (the test runner colours those, and the spec reads the answer)', () => {
    const written = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const logged = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      main(['order', '--a', '2.1.3-beta.42', '--b', '2.1.3-beta.41'])
      main(['order', '--a', '2.1.3-beta.42', '--b', '2.1.3-beta.43'])
      main(['order', '--a', 'v2.1.3', '--b', '2.1.3'])
      expect(written.mock.calls.map((c) => c[0])).toEqual(['1\n', '-1\n', '0\n'])
      expect(logged).not.toHaveBeenCalled()
    } finally {
      written.mockRestore()
      logged.mockRestore()
    }
  })

  it('is the newest one above it, never a draft, and says so when nothing is newer', () => {
    const list = [
      rel('v2.1.3-beta.41'),
      rel('v2.1.3-beta.44', { draft: true }),
      rel('v2.1.3-beta.42'),
      rel('v2.1.2'),
    ]
    expect(newestFor(list, '2.1.3-beta.41')).toEqual({ version: '2.1.3-beta.42', installer: 'AI-Code-Conductor-2.1.3-beta.42.exe' })
    expect(newestFor(list, '2.1.3-beta.39').version).toBe('2.1.3-beta.42')
    expect(() => newestFor(list, '2.1.3-beta.42')).toThrow('no published release is newer than 2.1.3-beta.42: the installed app would not update, so this job cannot start from it')
  })

  it('offers nothing while the newest release has no Windows installer, as the app does: never the one below it', () => {
    const list = [rel('v2.1.3-beta.43', { assets: ['CHECKSUMS.txt'] }), rel('v2.1.3-beta.42'), rel('v2.1.3-beta.41')]
    expect(() => newestFor(list, '2.1.3-beta.41')).toThrow('the newest release, 2.1.3-beta.43, has no Windows installer yet, so the app offers nothing')
  })

  it('takes an installer under every name the app takes, the newest name first, and says which file it is', () => {
    const only = (tag: string, assets: string[]) => [rel(tag, { assets })]
    expect(newestFor(only('v2.1.3-beta.45', ['AI-Dev-Conductor-2.1.3-beta.45.exe', 'CHECKSUMS.txt']), '2.1.3-beta.44')).toEqual({ version: '2.1.3-beta.45', installer: 'AI-Dev-Conductor-2.1.3-beta.45.exe' })
    expect(newestFor(only('v2.1.3-beta.46', ['AI-Code-Conductor-2.1.3-beta.46.exe', 'AI-Dev-Conductor-2.1.3-beta.46.exe', 'other.exe']), '2.1.3-beta.44').installer).toBe('AI-Dev-Conductor-2.1.3-beta.46.exe')
    expect(newestFor(only('v2.1.3-beta.47', ['ClaudeCommandCenter-2.1.3-beta.47.exe']), '2.1.3-beta.44').installer).toBe('ClaudeCommandCenter-2.1.3-beta.47.exe')
    expect(() => newestFor(only('v2.1.3-beta.48', ["AI-Dev-Conductor-2.1.3-beta.48 it's.exe"]), '2.1.3-beta.44')).toThrow(/a name this job cannot hand on/)
  })

  it('reads the names from the app\'s own updater, so the two cannot part', () => {
    const app = readFileSync(resolve(__dirname, '../../../src/main/github-update.ts'), 'utf8')
    const declared = /const INSTALLER_PREFIXES = \[([^\]]*)\]/.exec(app)![1].match(/'[^']+'/g)!.map((s) => s.slice(1, -1))
    expect(installerPrefixes()).toEqual(declared)
    expect(declared).toContain('AI-Dev-Conductor-')
  })

  it('writes the version and the installer for the steps after it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'uks-target-'))
    const written = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const output = process.env.GITHUB_OUTPUT
    delete process.env.GITHUB_OUTPUT
    try {
      const file = join(dir, 'releases.json')
      writeFileSync(file, JSON.stringify([rel('v2.1.3-beta.42')]))
      main(['expect', '--from', '2.1.3-beta.41', '--releases', file])
      expect(written.mock.calls.map((c) => c[0])).toEqual(['expect=2.1.3-beta.42\ninstaller=AI-Code-Conductor-2.1.3-beta.42.exe\n'])
    } finally {
      if (output !== undefined) process.env.GITHUB_OUTPUT = output
      written.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('offers a final build only final releases', () => {
    const list = [rel('v2.1.3-beta.42'), rel('v2.1.2'), rel('v2.1.1')]
    expect(newestFor(list, '2.1.1').version).toBe('2.1.2')
    expect(() => newestFor(list, '2.1.2')).toThrow('no published release is newer than 2.1.2')
  })
})

describe('a pin against the release\'s own CHECKSUMS.txt', () => {
  const pin = { file: 'AI-Code-Conductor-2.1.3-beta.42.exe', sha256: 'a'.repeat(64) }
  it('accepts the same sum, and says what is wrong otherwise', () => {
    expect(checksumProblem(`${'A'.repeat(64)}  ${pin.file}\n${'b'.repeat(64)}  other.dmg\n`, pin)).toBeNull()
    expect(checksumProblem(`${'a'.repeat(64)} *${pin.file}\r\n`, pin)).toBeNull()
    expect(checksumProblem(`${'b'.repeat(64)}  ${pin.file}\n`, pin)).toMatch(/another SHA-256/)
    expect(checksumProblem(`${'a'.repeat(64)}  other.exe\n`, pin)).toMatch(/no line/)
  })

  it('has beta.42 pinned with its tag, file and sum', () => {
    const pins = JSON.parse(readFileSync(resolve(__dirname, '../../../scripts/perf/builds.json'), 'utf8')).builds
    expect(pins['2.1.3-beta.42']).toEqual({
      tag: 'v2.1.3-beta.42',
      file: 'AI-Code-Conductor-2.1.3-beta.42.exe',
      sha256: '42b604c7b15dd0c376286b7c9bf219cc7e7d40bdbf27352f787addb40cedafb9',
    })
  })

  it('has beta.43 pinned with its tag, file and sum, the base the memory measure compares with', () => {
    const pins = JSON.parse(readFileSync(resolve(__dirname, '../../../scripts/perf/builds.json'), 'utf8')).builds
    expect(pins['2.1.3-beta.43']).toEqual({
      tag: 'v2.1.3-beta.43',
      file: 'AI-Code-Conductor-2.1.3-beta.43.exe',
      sha256: '1c5da87d167ce70680022acc18e752ed1532e9ba930ae16221027970dd0d60a3',
    })
  })
})
