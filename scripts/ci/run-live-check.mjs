#!/usr/bin/env node
/**
 * One check of tests/live, run on a CI machine the way ci.yml runs them: under
 * vitest.live.config.ts, retries off, and red unless at least one test ran and
 * every one passed (vitest-ran.mjs's rule).
 *
 *   node scripts/ci/run-live-check.mjs tests/live/<name>.live.ts [report folder]
 *
 * The JSON report is written to the folder given, or to the runner's temp
 * folder.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { judge } from './vitest-ran.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const [file, folder] = process.argv.slice(2)
if (!file || !/^tests\/live\/[a-z0-9-]+\.live\.ts$/.test(file)) {
  console.error('usage: node scripts/ci/run-live-check.mjs tests/live/<name>.live.ts [report folder]')
  process.exit(2)
}
const report = join(folder || process.env.RUNNER_TEMP || tmpdir(), `vitest-${basename(file, '.live.ts')}.json`)
const run = spawnSync(process.execPath, [
  join(ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--config', 'vitest.live.config.ts', file,
  '--retry=0', '--reporter=default', '--reporter=json', `--outputFile.json=${report}`,
], { cwd: ROOT, stdio: 'inherit' })

let read
try {
  read = JSON.parse(readFileSync(report, 'utf8'))
} catch (err) {
  console.error(`run-live-check: the report cannot be read (${err.message})`)
  process.exit(2)
}
const verdict = judge(read)
console.log(`run-live-check: ${verdict.why}`)
process.exit(run.status === 0 && verdict.ok ? 0 : 1)
