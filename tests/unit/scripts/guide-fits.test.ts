/**
 * [host] The release gate's question about the Feature Guide's pictures
 * (scripts/guide-walks/fits.cjs): does the commit at hand show what was
 * recorded? It compares the two commits over the one list of what the app is
 * made of (lib/made-of.cjs), so the model list, the lock, the helper, the
 * version and the changelog stop a release, and a document or the list of
 * pictures itself does not. Pictures never accepted stop it as well.
 *
 * git and used-by are functions of this file, but for the tests at the end that
 * ask this checkout's own git, read only, and run used-by.mjs, so the real
 * answers have the form the gate reads: one of them in a copy of the tools with
 * no packages installed, where used-by cannot load what it needs.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { execFileSync } from 'child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { createRequire } from 'module'
import { pathToFileURL } from 'url'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'fits.cjs'))

type Git = { tree: (commit: string) => Map<string, string> | null; fetch?: (commit: string) => void }
type Fits = (of: { repo: string; git: Git; usedBy?: (files: string[]) => string[] | null; print: (line: string) => void; fetch?: boolean }) => number
const gate = () => req('./fits.cjs') as { fits: Fits; usedByLines: (files: string[]) => string[] | null }
const lib = () => req('./lib/recorded.cjs') as {
  RECORDED_FILE: string
  requiredPacks: () => string[]
  gitOf: (repo: string) => { tree: (commit: string) => Map<string, string> | null; fetch: (commit: string) => void }
}

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })

const COMMIT = 'a'.repeat(40)
const entry = (name: string) => ({ name, size: 100, sha256: 'b'.repeat(64) })
const accepted = () => ({ v: 1, run: 7, commit: COMMIT, version: '1.2.3', packs: lib().requiredPacks().map(entry) })

/** A checkout of the test's own: its recorded.json and the walks it names entries by. */
function checkout(recorded: unknown = accepted()) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-fits-')))
  made.push(root)
  const write = (file: string, text: string) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text) }
  write(lib().RECORDED_FILE, JSON.stringify(recorded))
  write('src/shared/guide/walks/canvas.json', '{ "name": "Agent Canvas", "steps": [] }')
  write('src/shared/guide/walks/command-buttons.json', '{ "name": "Command buttons", "steps": [] }')
  return root
}

const BASE: Record<string, string> = {
  'src/renderer/App.tsx': '100644 1', 'resources/model-registry.json': '100644 2', 'package.json': '100644 3', 'package-lock.json': '100644 4',
  'helper/src/main.rs': '100644 5', 'src/renderer/changelog.ts': '100644 6', 'src/shared/guide/walks/canvas.json': '100644 7',
  'docs/USER_GUIDE.md': '100644 8', 'README.md': '100644 9', 'CHANGELOG.md': '100644 10', 'src/shared/guide/recorded.json': '100644 11',
  'tests/unit/x.test.ts': '100644 12', '.github/workflows/ci.yml': '100644 13',
}

function ask(now: Record<string, string | undefined>, { root = checkout(), then = BASE as Record<string, string | undefined>, usedBy = (_f: string[]): string[] | null => [] } = {}) {
  const said: string[] = []
  const map = (t: Record<string, string | undefined>) => new Map(Object.entries(t).filter((e): e is [string, string] => e[1] !== undefined))
  const code = gate().fits({ repo: root, git: { tree: (c) => (c === COMMIT ? map(then) : c === 'HEAD' ? map(now) : null) }, usedBy, print: (line) => said.push(line) })
  return { code, said: said.join('\n') }
}

describe('a release with the accepted pictures', () => {
  it('goes on where nothing of the app differs', () => {
    const got = ask(BASE)
    expect(got.code).toBe(0)
    expect(got.said).toMatch(/belong to this commit/)
  })

  it.each([
    ['the model list', 'resources/model-registry.json'],
    ['the lock', 'package-lock.json'],
    ['the helper', 'helper/src/main.rs'],
    ['the version', 'package.json'],
    ['the changelog', 'src/renderer/changelog.ts'],
    ['a walk', 'src/shared/guide/walks/canvas.json'],
  ])('stops on a change to %s, and names the file', (_what, file) => {
    const got = ask({ ...BASE, [file]: '100644 other' })
    expect(got.code).toBe(1)
    expect(got.said).toContain(file)
  })

  it('stops on a file taken out, on one of a folder nobody had, and on a changed mode', () => {
    for (const now of [{ ...BASE, 'src/renderer/App.tsx': undefined }, { ...BASE, 'a-new-folder/part.js': '100644 n' }, { ...BASE, 'src/renderer/App.tsx': '100755 1' }]) {
      expect(ask(now).code).toBe(1)
    }
  })

  it.each([
    'docs/USER_GUIDE.md', 'README.md', 'CHANGELOG.md', 'src/shared/guide/recorded.json', 'tests/unit/x.test.ts', '.github/workflows/ci.yml',
  ])('goes on where only %s differs', (file) => {
    expect(ask({ ...BASE, [file]: '100644 other' }).code).toBe(0)
  })

  it('names the guide entries that differ or are pressed, and what to do', () => {
    const got = ask(
      { ...BASE, 'src/shared/guide/walks/canvas.json': '100644 other', 'src/renderer/App.tsx': '100644 other' },
      { usedBy: () => ['command-buttons: step 2 "Name the button", target, src/renderer/App.tsx (command-add-button)'] },
    )
    expect(got.code).toBe(1)
    expect(got.said).toContain('Guide entry "Agent Canvas": its walk file differs')
    expect(got.said).toContain('Guide entry "Command buttons", step 2 "Name the button", target, src/renderer/App.tsx (command-add-button)')
    expect(got.said).toContain('guide-walks/all')
    expect(got.said).toContain('accept.cjs')
  })

  it('still stops, and says how to ask, where used-by cannot run', () => {
    const got = ask({ ...BASE, 'src/renderer/App.tsx': '100644 other' }, { usedBy: () => null })
    expect(got.code).toBe(1)
    expect(got.said).toContain('node scripts/guide-walks/used-by.mjs')
  })
})

describe('pictures that are not accepted', () => {
  it('stop a release: never accepted', () => {
    const got = ask(BASE, { root: checkout({ v: 1, run: null, commit: null, version: null, packs: [] }) })
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/never accepted/)
  })

  it('stop a release: a list that is not whole', () => {
    const whole = accepted()
    const got = ask(BASE, { root: checkout({ ...whole, packs: whole.packs.filter((p) => p.name !== 'canvas-light.pack') }) })
    expect(got.code).toBe(1)
    expect(got.said).toContain('canvas-light.pack')
  })

  it('are not asked about where the commit they were taken from is not in the checkout', () => {
    const got = ask(BASE, { root: checkout({ ...accepted(), commit: 'c'.repeat(40) }) })
    expect(got.code).toBe(2)
    expect(got.said).toContain(`git fetch origin ${'c'.repeat(40)}`)
  })

  it('are not asked about where the list is not in its form', () => {
    expect(ask(BASE, { root: checkout({ packs: [] }) }).code).toBe(2)
  })

  it('stop no build that is no release: no script of the build asks', () => {
    const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    for (const [name, line] of Object.entries(pkg.scripts)) expect(line, name).not.toMatch(/guide-walks/)
  })
})

// release.yml's gate checks out one commit only, so it asks for the recorded one (fits.cjs --fetch).
describe('a checkout of one commit', () => {
  const map = (t: Record<string, string>) => new Map(Object.entries(t))
  function oneCommit({ fails = false } = {}) {
    let there = false
    const asked: string[] = []
    const git: Git = {
      tree: (c) => (c === 'HEAD' || there ? map(BASE) : null),
      fetch: (c) => { asked.push(c); if (fails) throw new Error('git fetch failed: no such ref'); there = true },
    }
    return { git, asked }
  }
  const run = (of: { git: Git }, fetch: boolean) => {
    const said: string[] = []
    const code = gate().fits({ repo: checkout(), git: of.git, usedBy: () => [], print: (line) => said.push(line), fetch })
    return { code, said: said.join('\n') }
  }

  it('asks for the recorded commit when told to, and answers', () => {
    const one = oneCommit()
    expect(run(one, true)).toMatchObject({ code: 0 })
    expect(one.asked).toEqual([COMMIT])
  })

  it('asks for nothing unless told to', () => {
    const one = oneCommit()
    expect(run(one, false)).toMatchObject({ code: 2 })
    expect(one.asked).toEqual([])
  })

  it('ends 2 where the commit cannot be had', () => {
    const got = run(oneCommit({ fails: true }), true)
    expect(got.code).toBe(2)
    expect(got.said).toContain('git fetch failed')
  })

  it('git’s own fetch brings a commit of the remote that a checkout of one commit has not', () => {
    const box = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-fits-remote-')))
    made.push(box)
    const origin = join(box, 'origin')
    const clone = join(box, 'clone')
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    mkdirSync(origin)
    git(origin, 'init', '--quiet')
    writeFileSync(join(origin, 'a.txt'), 'one')
    git(origin, 'add', 'a.txt')
    git(origin, 'commit', '--quiet', '-m', 'one')
    const first = git(origin, 'rev-parse', 'HEAD').trim()
    writeFileSync(join(origin, 'a.txt'), 'two')
    git(origin, 'commit', '--quiet', '-am', 'two')
    git(box, 'clone', '--quiet', '--depth=1', pathToFileURL(origin).href, clone)
    const asked = lib().gitOf(clone)
    expect(asked.tree(first)).toBeNull()
    asked.fetch(first)
    expect(asked.tree(first)!.has('a.txt')).toBe(true)
    expect(() => asked.fetch('0'.repeat(40))).toThrow(/git fetch failed/)
  }, 60_000)
})

describe('the real answers the gate reads', () => {
  it('git’s tree of a commit, file by file with its mode and content id', () => {
    const tree = lib().gitOf(REPO).tree('HEAD')!
    const row = execFileSync('git', ['-C', REPO, 'ls-tree', 'HEAD', '--', 'package.json'], { encoding: 'utf8' })
    const [mode, , id] = row.split(/\s+/)
    expect(tree.get('package.json')).toBe(`${mode} ${id}`)
    expect(tree.has('scripts/guide-walks/used-by.mjs')).toBe(true)
    expect(lib().gitOf(REPO).tree('0'.repeat(40))).toBeNull()
  }, 60_000)

  it('used-by’s lines: the walk, the step, how it is used and the part', () => {
    const lines = gate().usedByLines(['src/renderer/components/AgentCanvasButton.tsx'])!
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(line).toMatch(/^[a-z-]+: (step \d+ "|setup \d+|view )/)
    expect(lines.some((l) => l.startsWith('canvas: '))).toBe(true)
  }, 60_000)

  it('used-by’s answer for a file no walk uses is none, not a failure', () => {
    expect(gate().usedByLines(['src/main/index.ts'])).toEqual([])
  }, 60_000)

  it('where the packages are not installed used-by cannot say, and the gate says so and names no entry as unused', () => {
    // A copy of the tools in a checkout of its own with no node_modules: the real used-by.mjs, which cannot load
    // esbuild there.
    const bare = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-fits-bare-')))
    made.push(bare)
    const tools = join(bare, 'scripts', 'guide-walks')
    mkdirSync(join(tools, 'lib'), { recursive: true })
    for (const file of ['fits.cjs', 'used-by.mjs', 'unpack.cjs', 'lib/made-of.cjs', 'lib/recorded.cjs', 'lib/readme.cjs', 'lib/walk-hash.cjs', 'lib/map.cjs']) {
      copyFileSync(join(REPO, 'scripts', 'guide-walks', file), join(tools, file))
    }
    mkdirSync(join(bare, 'src', 'shared', 'guide'), { recursive: true })
    copyFileSync(join(REPO, 'src', 'shared', 'guide', 'types.ts'), join(bare, 'src', 'shared', 'guide', 'types.ts'))
    const copy = createRequire(join(tools, 'fits.cjs'))(join(tools, 'fits.cjs')) as ReturnType<typeof gate>
    expect(copy.usedByLines(['src/renderer/components/AgentCanvasButton.tsx'])).toBeNull()

    const root = checkout()
    const said: string[] = []
    const changed = { ...BASE, 'src/renderer/App.tsx': '100644 other' }
    const code = copy.fits({ repo: root, git: { tree: (c) => new Map(Object.entries(c === COMMIT ? BASE : changed)) }, print: (line) => said.push(line) })
    expect(code).toBe(1)
    expect(said.join('\n')).toContain('Which steps press the other files could not be asked here')
  }, 60_000)
})
