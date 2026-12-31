#!/usr/bin/env node
// The tables of the skip ledger (WP1.65). Reads the vitest JSON reports one
// ci.yml run kept (its artifacts whose names begin `vitest-`) and writes, per
// system, every skipped, todo and expected-to-fail test by file and name, with
// its count, and the ones that differ between the systems.
//
//   gh run download <run> -p 'vitest-*' -D <folder>
//   node scripts/wp1/skip-ledger.mjs <folder> [--run <id>] [--out <file.md>]
//
// Exit 0: every report the run should have kept is there and whole. Exit 1: one
// is missing, unknown, unreadable, or holds a file that did not run through; the
// tables of what is there are still written, so a part of a run never reads as
// the whole of it. Exit 2: the arguments are wrong.
//
// An expected-to-fail test (`it.fails`) reads as passed in the report;
// tests/unit/setup.ts marks it (`meta.expectedFail`).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PARTS = [1, 2, 3, 4]
const windows = (system) => ({ system, reports: [...PARTS.map((p) => `vitest-${system}-${p}/vitest-part.json`), `vitest-${system}-native/vitest-native.json`] })
const posix = (system) => ({ system, reports: [`vitest-${system}/vitest-unit.json`, `vitest-${system}/vitest-native.json`] })

/** The systems ci.yml runs the suite on, and the reports each keeps, as
 *  `<artifact>/<file>`. tests/unit/scripts/skip-ledger.test.ts holds this to
 *  ci.yml. */
export const SYSTEMS = [windows('windows-2025'), windows('windows-11-arm'), posix('macos-latest'), posix('ubuntu-latest')]

/** The kinds the ledger names. */
export const NAMED = ['skipped', 'todo', 'expected fail']
const STATES = ['passed', 'failed', ...NAMED, 'unfinished']

/** What one test of a report did. */
export function stateOf(assertion) {
  if (assertion.status === 'skipped') return 'skipped'
  if (assertion.status === 'todo') return 'todo'
  if (assertion.status === 'failed') return 'failed'
  if (assertion.status === 'passed') return assertion.meta?.expectedFail ? 'expected fail' : 'passed'
  return 'unfinished'
}

/** A report's file path, from the repository's root: a runner's workspace
 *  folder is not part of the name. */
export function repoPath(path) {
  const p = String(path).replace(/\\/g, '/')
  const at = p.indexOf('/tests/')
  return at < 0 ? p : p.slice(at + 1)
}

/** `<artifact>/<file>` for every JSON file one level down in the folder. */
function reportsIn(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith('vitest-'))
    .flatMap((d) => readdirSync(join(folder, d.name)).filter((f) => f.endsWith('.json')).map((f) => `${d.name}/${f}`))
    .sort()
}

const zero = () => Object.fromEntries(STATES.map((s) => [s, 0]))

/** Reads a run's reports: per system its totals and its tests by file and name,
 *  and what keeps the run from being read whole. */
export function readRun(folder) {
  const found = reportsIn(folder)
  const known = SYSTEMS.flatMap((s) => s.reports)
  const problems = found.filter((f) => !known.includes(f)).map((f) => `${f} is no report this script knows`)
  const systems = SYSTEMS.map(({ system, reports }) => {
    const tests = new Map()
    const files = new Set()
    const totals = zero()
    let read = 0
    for (const report of reports) {
      if (!found.includes(report)) { problems.push(`${system}: ${report} is not there`); continue }
      let results
      try {
        results = JSON.parse(readFileSync(join(folder, report), 'utf8')).testResults
        if (!Array.isArray(results)) throw new Error('it has no testResults')
      } catch (e) {
        problems.push(`${system}: ${report} cannot be read (${e.message})`)
        continue
      }
      read++
      for (const result of results) {
        const file = repoPath(result.name)
        files.add(file)
        const assertions = result.assertionResults ?? []
        if (assertions.length === 0 && result.status === 'failed') problems.push(`${system}: ${file} failed with no test run, so its skips are not known`)
        for (const a of assertions) {
          const name = [...(a.ancestorTitles ?? []), a.title].filter(Boolean).join(' > ')
          const key = `${file}\n${name}`
          if (!tests.has(key)) tests.set(key, { file, name, counts: zero() })
          const state = stateOf(a)
          tests.get(key).counts[state]++
          totals[state]++
          if (state === 'unfinished') problems.push(`${system}: ${file}: "${name}" did not finish`)
        }
      }
    }
    return { system, read, of: reports.length, files: files.size, totals, tests }
  })
  return { systems, problems }
}

const byFileThenName = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
const named = (test) => NAMED.some((k) => test.counts[k] > 0)

/** The rows of one system: every test it names, with its counts. */
export function namedTests(system) {
  return [...system.tests.values()].filter(named).sort(byFileThenName)
}

/** What a system did with a test, in words. */
function did(test) {
  if (!test) return 'not there'
  return STATES.filter((s) => test.counts[s] > 0).map((s) => (test.counts[s] > 1 ? `${s} x${test.counts[s]}` : s)).join(', ')
}

/** The tests some system names and the systems did not all treat alike. Only
 *  systems with a report are compared. */
export function differences(systems) {
  const present = systems.filter((s) => s.read > 0)
  const all = new Map()
  for (const s of present) for (const [key, test] of s.tests) if (named(test)) all.set(key, test)
  const rows = [...all]
    .map(([key, test]) => ({ file: test.file, name: test.name, did: present.map((s) => did(s.tests.get(key))) }))
    .filter((r) => new Set(r.did).size > 1)
    .sort(byFileThenName)
  return { systems: present.map((s) => s.system), rows }
}

const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\|/g, '\\|')
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)]

/** The ledger's tables as Markdown. */
export function render({ systems, problems }, run) {
  const out = [
    `# Skipped, todo and expected-to-fail tests${run ? ` of run ${run}` : ''}`,
    '',
    'Written by `scripts/wp1/skip-ledger.mjs` from the JSON reports the run kept.',
    '',
    '## Reports read',
    '',
    ...table(['system', 'reports', 'test files', ...STATES], systems.map((s) => [s.system, `${s.read} of ${s.of}`, s.files, ...STATES.map((k) => s.totals[k])])),
  ]
  if (problems.length) out.push('', 'Not read whole:', '', ...problems.map((p) => `- ${cell(p)}`))
  for (const s of systems) {
    const rows = namedTests(s)
    out.push('', `## ${s.system}`, '')
    out.push(...(rows.length ? table(['file', 'test', ...NAMED], rows.map((r) => [r.file, r.name, ...NAMED.map((k) => r.counts[k])])) : ['None.']))
  }
  const diff = differences(systems)
  out.push('', '## Differences between the systems', '')
  out.push(...(diff.rows.length ? table(['file', 'test', ...diff.systems], diff.rows.map((r) => [r.file, r.name, ...r.did])) : ['None.']))
  return `${out.join('\n')}\n`
}

const USAGE = 'usage: node scripts/wp1/skip-ledger.mjs <folder> [--run <id>] [--out <file.md>]'

export function main(argv, { log = console.log, error = console.error } = {}) {
  const rest = []
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--run' || argv[i] === '--out') {
      if (argv[i + 1] === undefined) { error(USAGE); return 2 }
      opts[argv[i].slice(2)] = argv[++i]
    } else rest.push(argv[i])
  }
  if (rest.length !== 1 || rest[0].startsWith('--')) { error(USAGE); return 2 }
  let result
  try {
    result = readRun(rest[0])
  } catch (e) {
    error(`skip-ledger: ${rest[0]} cannot be read (${e.message})`)
    return 2
  }
  const text = render(result, opts.run)
  if (opts.out) writeFileSync(opts.out, text)
  else log(text)
  for (const p of result.problems) error(`skip-ledger: ${p}`)
  return result.problems.length ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
