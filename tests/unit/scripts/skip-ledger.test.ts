// scripts/wp1/skip-ledger.mjs: the skip ledger's tables (WP1.65), on made-up
// JSON reports; ci.yml keeps the reports it reads; and tests/unit/setup.ts
// marks an expected-to-fail test in them. Nothing is spawned.
import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
// js-yaml comes in with electron-builder and is pinned in package.json's overrides.
import yaml from 'js-yaml'
import { SYSTEMS, differences, main, namedTests, readRun, repoPath, stateOf } from '../../../scripts/wp1/skip-ledger.mjs'

const ROOT = resolve(__dirname, '../../..')
const made: string[] = []
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

type Made = { title: string; status: string; suite?: string; meta?: Record<string, unknown> }
type Files = Record<string, Made[]>

/** A report as vitest writes it, with a runner's own folder before each path. */
const report = (files: Files, under: string) => JSON.stringify({
  testResults: Object.entries(files).map(([name, tests]) => ({
    name: `${under}${name}`,
    status: tests.some((t) => t.status === 'failed') ? 'failed' : 'passed',
    assertionResults: tests.map((t) => ({ ancestorTitles: t.suite ? ['', t.suite] : [''], title: t.title, status: t.status, meta: t.meta ?? {} })),
  })),
})

/** A downloaded run: every report SYSTEMS names, each made by `of`, or left out. */
function run(of: (system: string, report: string) => string | null, extra: Record<string, string> = {}): string {
  const folder = mkdtempSync(join(tmpdir(), 'skip-ledger-'))
  made.push(folder)
  const put = (path: string, text: string) => {
    mkdirSync(join(folder, path, '..'), { recursive: true })
    writeFileSync(join(folder, path), text)
  }
  for (const s of SYSTEMS) for (const r of s.reports) {
    const text = of(s.system, r)
    if (text !== null) put(r, text)
  }
  for (const [path, text] of Object.entries(extra)) put(path, text)
  return folder
}

const UNDER: Record<string, string> = {
  'windows-2025': 'D:\\a\\made-up\\made-up\\', 'windows-11-arm': 'D:\\a\\made-up\\made-up\\',
  'macos-latest': '/Users/runner/work/made-up/made-up/', 'ubuntu-latest': '/home/runner/work/made-up/made-up/',
}
const isWindows = (system: string) => system.startsWith('windows')

/** The made-up suite: the first report of a system holds the plain tests, the
 *  native one the native test, and every other report one test that runs. */
function suite(system: string, r: string): string {
  const win = isWindows(system)
  const first = r.endsWith('vitest-unit.json') || r.endsWith('-1/vitest-part.json')
  if (r.endsWith('vitest-native.json')) {
    return report({ 'tests/unit/made-up/db.native.test.ts': [{ title: 'opens', status: win ? 'passed' : 'skipped' }] }, UNDER[system])
  }
  if (!first) return report({ [`tests/unit/made-up/part-${r.slice(-'1/vitest-part.json'.length)[0]}.test.ts`]: [{ title: 'runs', status: 'passed' }] }, UNDER[system])
  return report({
    'tests/unit/made-up/paths.test.ts': [
      { suite: 'a path', title: 'keeps a | in its name', status: win ? 'skipped' : 'passed' },
      { title: 'is not written yet', status: 'todo' },
      { title: 'fails as expected', status: 'passed', meta: { expectedFail: true } },
      { title: 'runs', status: 'passed' },
      { title: 'a row of the same name', status: 'skipped' },
      { title: 'a row of the same name', status: 'skipped' },
    ],
    ...(win ? { 'tests/unit/made-up/windows-only.test.ts': [{ title: 'reads the registry', status: 'passed' }] } : {}),
  }, UNDER[system])
}

describe('skip-ledger: what a test of a report did', () => {
  it('names skipped, todo and expected-to-fail tests, and nothing else', () => {
    expect(stateOf({ status: 'skipped' })).toBe('skipped')
    expect(stateOf({ status: 'todo' })).toBe('todo')
    expect(stateOf({ status: 'passed', meta: { expectedFail: true } })).toBe('expected fail')
    expect(stateOf({ status: 'passed', meta: {} })).toBe('passed')
    // An expected-to-fail test that did not fail is a failure.
    expect(stateOf({ status: 'failed', meta: { expectedFail: true } })).toBe('failed')
    expect(stateOf({ status: 'pending' })).toBe('unfinished')
  })

  it('names a file from the repository root, whatever folder the runner used', () => {
    expect(repoPath('D:\\a\\made-up\\made-up\\tests\\unit\\x.test.ts')).toBe('tests/unit/x.test.ts')
    expect(repoPath('/home/runner/work/made-up/made-up/tests/wp1/x.test.ts')).toBe('tests/wp1/x.test.ts')
    expect(repoPath('tests/wp1/x.test.ts')).toBe('tests/wp1/x.test.ts')
  })
})

describe('skip-ledger: a whole run', () => {
  const folder = run(suite)
  const result = readRun(folder)

  it('reads every report of every system', () => {
    expect(result.problems).toEqual([])
    expect(result.systems.map((s) => [s.system, s.read, s.of])).toEqual(SYSTEMS.map((s) => [s.system, s.reports.length, s.reports.length]))
  })

  it('lists each skipped, todo and expected-to-fail test of a system by file and name, with its count', () => {
    const rows = (system: string) => namedTests(result.systems.find((s) => s.system === system)!)
      .map((r) => [r.file, r.name, r.counts.skipped, r.counts.todo, r.counts['expected fail']])
    const P = 'tests/unit/made-up/paths.test.ts'
    const N = 'tests/unit/made-up/db.native.test.ts'
    expect(rows('windows-2025')).toEqual([
      [P, 'a path > keeps a | in its name', 1, 0, 0],
      [P, 'a row of the same name', 2, 0, 0],
      [P, 'fails as expected', 0, 0, 1],
      [P, 'is not written yet', 0, 1, 0],
    ])
    expect(rows('ubuntu-latest')).toEqual([
      [N, 'opens', 1, 0, 0],
      [P, 'a row of the same name', 2, 0, 0],
      [P, 'fails as expected', 0, 0, 1],
      [P, 'is not written yet', 0, 1, 0],
    ])
  })

  it('lists the ones that differ between the systems, and only those', () => {
    const diff = differences(result.systems)
    expect(diff.systems).toEqual(['windows-2025', 'windows-11-arm', 'macos-latest', 'ubuntu-latest'])
    expect(diff.rows.map((r) => [r.file, r.name, r.did])).toEqual([
      ['tests/unit/made-up/db.native.test.ts', 'opens', ['passed', 'passed', 'skipped', 'skipped']],
      ['tests/unit/made-up/paths.test.ts', 'a path > keeps a | in its name', ['skipped', 'skipped', 'passed', 'passed']],
    ])
  })

  it('writes the tables, names escaped, to the file asked for', () => {
    const out = join(folder, 'ledger.md')
    const errors: string[] = []
    expect(main([folder, '--run', '123', '--out', out], { log: () => {}, error: (m: string) => errors.push(m) })).toBe(0)
    expect(errors).toEqual([])
    const text = readFileSync(out, 'utf8')
    expect(text).toContain('# Skipped, todo and expected-to-fail tests of run 123')
    // The totals: reports, test files, passed, failed, skipped, todo, expected fail, unfinished.
    expect(text).toContain('| system | reports | test files | passed | failed | skipped | todo | expected fail | unfinished |')
    expect(text).toContain('| windows-2025 | 5 of 5 | 6 | 6 | 0 | 3 | 1 | 1 | 0 |')
    expect(text).toContain('| macos-latest | 2 of 2 | 2 | 2 | 0 | 3 | 1 | 1 | 0 |')
    for (const s of SYSTEMS) expect(text).toContain(`\n## ${s.system}\n`)
    expect(text).toContain('| tests/unit/made-up/paths.test.ts | a path > keeps a \\| in its name | 1 | 0 | 0 |')
    expect(text).toContain('| file | test | windows-2025 | windows-11-arm | macos-latest | ubuntu-latest |')
    expect(text).not.toContain('runner')
  })
})

describe('skip-ledger: a run that is not whole', () => {
  const problemsOf = (folder: string) => readRun(folder).problems

  it('says which report is missing, and exits 1 with the tables of what is there', () => {
    const folder = run((system, r) => (r === 'vitest-windows-2025-3/vitest-part.json' ? null : suite(system, r)))
    expect(problemsOf(folder)).toEqual(['windows-2025: vitest-windows-2025-3/vitest-part.json is not there'])
    const logged: string[] = []
    expect(main([folder], { log: (m: string) => logged.push(m), error: () => {} })).toBe(1)
    expect(logged.join('')).toContain('| windows-2025 | 4 of 5 |')
    expect(logged.join('')).toContain('Not read whole:')
  })

  it('says an empty folder holds nothing', () => {
    const folder = run(() => null)
    expect(problemsOf(folder)).toHaveLength(SYSTEMS.flatMap((s) => s.reports).length)
    expect(differences(readRun(folder).systems)).toEqual({ systems: [], rows: [] })
  })

  it('refuses a report it does not know, one it cannot read, a file that did not run and a test that did not finish', () => {
    const folder = run((system, r) => {
      if (r === 'vitest-macos-latest/vitest-unit.json') return 'not JSON'
      if (r === 'vitest-ubuntu-latest/vitest-unit.json') {
        return JSON.stringify({ testResults: [
          { name: '/x/tests/unit/made-up/broken.test.ts', status: 'failed', assertionResults: [] },
          { name: '/x/tests/unit/made-up/stuck.test.ts', status: 'passed', assertionResults: [{ ancestorTitles: [], title: 'waits', status: 'pending' }] },
        ] })
      }
      return suite(system, r)
    }, { 'vitest-windows-2025-5/vitest-part.json': '{"testResults":[]}' })
    const problems = problemsOf(folder)
    expect(problems).toHaveLength(4)
    expect(problems[0]).toBe('vitest-windows-2025-5/vitest-part.json is no report this script knows')
    expect(problems[1]).toMatch(/^macos-latest: vitest-macos-latest\/vitest-unit\.json cannot be read \(/)
    expect(problems[2]).toBe('ubuntu-latest: tests/unit/made-up/broken.test.ts failed with no test run, so its skips are not known')
    expect(problems[3]).toBe('ubuntu-latest: tests/unit/made-up/stuck.test.ts: "waits" did not finish')
  })

  it('exits 2 on wrong arguments or a folder that is not there', () => {
    const quiet = { log: () => {}, error: () => {} }
    for (const argv of [[], ['a', 'b'], ['a', '--out'], ['--run', '1'], ['--made-up']]) expect(main(argv, quiet), argv.join(' ')).toBe(2)
    expect(main([join(tmpdir(), 'skip-ledger-no-such-folder')], quiet)).toBe(2)
  })
})

type Step = { name?: string; if?: string; uses?: string; run?: string; with?: Record<string, unknown> }
type Job = { steps: Step[]; strategy: { matrix: Record<string, unknown[]> } }

describe('ci.yml keeps every report the script reads', () => {
  const ci = yaml.load(readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n')) as { jobs: Record<string, Job> }
  const OUTPUT = /--outputFile\.json=\$\{\{ runner\.temp \}\}\/([\w.-]+)/
  const kept = ['test', 'test-windows-part', 'test-windows-build'].flatMap((id) => {
    const job = ci.jobs[id]
    const at = job.steps.findIndex((s) => /^actions\/upload-artifact@/.test(s.uses ?? '') && String(s.with?.name).startsWith('vitest-'))
    expect(at, `${id} keeps no report`).toBeGreaterThan(-1)
    const upload = job.steps[at]
    // Kept for 90 days, after a failed suite too, and only where the suite ran.
    expect(upload.with?.['retention-days'], id).toBe(90)
    expect(upload.if, id).toBe("${{ !cancelled() && steps.scope.outputs.suite != 'false' }}")
    const writers = job.steps.map((s, i) => ({ i, file: OUTPUT.exec(s.run ?? '')?.[1], run: s.run ?? '' })).filter((w) => w.file)
    for (const w of writers) {
      expect(w.i, `${id}: ${w.file} is written before it is kept`).toBeLessThan(at)
      expect(w.run, `${id}: ${w.file}`).toContain('--reporter=json')
      const path = String(upload.with?.path)
      expect([`\${{ runner.temp }}/${w.file}`, '${{ runner.temp }}/vitest-*.json'], `${id}: ${path} does not take ${w.file}`).toContain(path)
    }
    const { os, part } = job.strategy.matrix as { os: string[]; part?: number[] }
    return os.flatMap((o) => (part ?? [0]).flatMap((p) => writers.map((w) =>
      `${String(upload.with?.name).replace('${{ matrix.os }}', o).replace('${{ matrix.part }}', String(p))}/${w.file}`)))
  })

  it('the artifacts and files of ci.yml are the reports of SYSTEMS', () => {
    expect([...kept].sort()).toEqual(SYSTEMS.flatMap((s) => s.reports).sort())
  })

  it('every step that runs vitest over the suite writes a report', () => {
    for (const id of ['test', 'test-windows-part', 'test-windows-build']) {
      const runs = ci.jobs[id].steps.filter((s) => s.name?.startsWith('Unit tests'))
      expect(runs.length, id).toBeGreaterThan(0)
      for (const s of runs) expect(s.run, `${id}: ${s.name}`).toMatch(OUTPUT)
    }
  })
})

// tests/unit/setup.ts marks an expected-to-fail test; without the mark the
// report shows it as passed and the ledger would not name it.
describe('an expected-to-fail test is marked in the report', () => {
  const marks: unknown[] = []
  afterEach(({ task }) => { marks.push((task.meta as Record<string, unknown>).expectedFail) })

  it.fails('a test that is expected to fail', () => { throw new Error('as expected') })

  it('the one before it was marked, and a plain one is not', ({ task }) => {
    expect(marks).toEqual([true])
    expect((task.meta as Record<string, unknown>).expectedFail).toBeUndefined()
  })
})
