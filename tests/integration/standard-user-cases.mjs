#!/usr/bin/env node
// What .github/workflows/standard-user-tests.yml judges after it ran two test
// files as a user who is not an administrator: vitest's JSON report in, the
// four cases that must have run out. The hosted Windows user is an
// administrator, so these four are skipped everywhere else in CI.
//
//   node tests/integration/standard-user-cases.mjs <report.json>
//
// Prints each of the four that ran and passed, and exits 1 when any of them did
// not (skipped, failed or not there), when anything else in the two files
// failed, or when the report is not of exactly those two files.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const FOLDERS = 'tests/unit/main/owner-only-folders-real.test.ts'
const REALMS = 'tests/wp1/codex-realm-isolation.test.ts'

/** The two files the job runs. */
export const FILES = [FOLDERS, REALMS]

/** The four cases, by the name each has in its file. Each needs a user who is not elevated. */
export const CASES = [
  { file: FOLDERS, name: "the folders' own rights: a root and a folder in it, made beforehand as the app makes them, both pass and are left exactly the user and SYSTEM, owned by the user (red on beta.2)" },
  { file: FOLDERS, name: 'the account sign-in folders: a ready home and its two folders, made by the rule itself, pass and are left exactly the user and SYSTEM, owned by the user (red on beta.2)' },
  { file: FOLDERS, name: "the same under Constrained Language Mode, with Windows' own programs (which wrote the rights first on beta.2 too)" },
  { file: REALMS, name: 'a managed account folder is prepared with the real owner-only rule: the root and the home are left owner-only, owned by the user (red on beta.2)' },
]

const slashed = (p) => String(p).replace(/\\/g, '/')
const firstLine = (messages) => String((messages ?? [])[0] ?? '').split('\n')[0]

/**
 * `ran`: the cases of CASES that passed. `skipped`: every other case the two
 * files skipped, for the log. `faults`: why the run does not count.
 */
export function judge(report) {
  const faults = []
  const ran = []
  const skipped = []
  const results = Array.isArray(report?.testResults) ? report.testResults : null
  if (!results) return { ran, skipped, faults: ['there is no report of a test run'] }
  const of = (file) => results.filter((r) => slashed(r.name).endsWith(`/${file}`))
  for (const r of results) if (!FILES.some((f) => slashed(r.name).endsWith(`/${f}`))) faults.push(`another file ran: ${slashed(r.name)}`)
  for (const file of FILES) {
    const found = of(file)
    if (found.length !== 1) { faults.push(`${file} is in the report ${found.length} times`); continue }
    const cases = found[0].assertionResults ?? []
    const failed = cases.filter((c) => c.status === 'failed')
    for (const c of failed) faults.push(`failed: ${c.title}: ${firstLine(c.failureMessages)}`)
    if (found[0].status === 'failed' && !failed.length) faults.push(`${file} failed outside its cases: ${String(found[0].message ?? '').split('\n')[0]}`)
    for (const c of cases) if (c.status !== 'passed' && c.status !== 'failed' && !CASES.some((k) => k.file === file && k.name === c.title)) skipped.push(c.title)
  }
  for (const k of CASES) {
    const cases = of(k.file).flatMap((r) => r.assertionResults ?? []).filter((c) => c.title === k.name)
    if (cases.length !== 1) faults.push(`not in the run ${cases.length === 0 ? '' : 'once '}(${cases.length}): ${k.name}`)
    else if (cases[0].status === 'passed') ran.push(k.name)
    else if (cases[0].status !== 'failed') faults.push(`still ${cases[0].status}: ${k.name}`)
  }
  if (report.success !== true && !faults.length) faults.push('vitest says the run did not succeed')
  return { ran, skipped, faults }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: node tests/integration/standard-user-cases.mjs <report.json>')
    process.exit(2)
  }
  let report = null
  try { report = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { console.error(`the report was not read: ${e.message}`) }
  const { ran, skipped, faults } = judge(report)
  for (const name of ran) console.log(`ran and passed, as a user who is not an administrator: ${name}`)
  console.log(`${ran.length} of ${CASES.length} cases ran; ${skipped.length} other cases of the two files were skipped`)
  for (const name of skipped) console.log(`skipped (not one of the four): ${name}`)
  for (const fault of faults) console.error(`::error::${fault}`)
  process.exit(faults.length ? 1 : 0)
}
