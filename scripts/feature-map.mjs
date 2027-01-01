#!/usr/bin/env node
/**
 * The feature map's tools (2.1.3-beta.42, lane FMAP).
 *
 *   node scripts/feature-map.mjs page [--out <file>]
 *   node scripts/feature-map.mjs sides
 *
 * `page` draws the whole map (src/shared/feature-map) as one self-contained file,
 * by default .ccc-canvas/feature-map/index.html (ignored by git: the folder the
 * Agent Canvas serves), for the release sweep to render. `sides` prints what each
 * assistant does with each feature as plain text, with the counts at the end.
 * Each is plain Node that starts vitest on tests/release/feature-map-page.test.ts,
 * because the map imports the screens' own word tables (.tsx), which Node alone
 * cannot load. Nothing is fetched. FEATURE_MAP_CODE_URL (the public repository's
 * file URL at the release commit) makes each file name on the page a link to its
 * line.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [command, ...rest] = process.argv.slice(2)
const USAGE = 'usage: node scripts/feature-map.mjs page [--out <file>] | sides'

if (command !== 'page' && command !== 'sides') {
  console.error(USAGE)
  process.exit(2)
}

const TEST = 'tests/release/feature-map-page.test.ts'
if (!existsSync(join(root, TEST))) {
  console.error(`feature map: ${TEST} is not there`)
  process.exit(1)
}
const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
const runTest = (extra, options) => spawnSync(process.execPath, [vitest, 'run', '--no-cache', '--maxWorkers=2', TEST, ...extra], { cwd: root, ...options })

if (command === 'page') {
  const flag = rest.indexOf('--out')
  const out = flag >= 0 && rest[flag + 1] ? resolve(rest[flag + 1]) : join(root, '.ccc-canvas', 'feature-map', 'index.html')
  const run = runTest([], { stdio: 'inherit', env: { ...process.env, FEATURE_MAP_PAGE: out } })
  if (run.status === 0) console.log(`feature map page: ${out}`)
  process.exitCode = run.status ?? 1
} else {
  const own = mkdtempSync(join(tmpdir(), 'feature-map-'))
  const file = join(own, 'sides.txt')
  try {
    const run = runTest(['-t', 'writes the sides'], { encoding: 'utf8', env: { ...process.env, FEATURE_MAP_SIDES: file } })
    if (run.status === 0 && existsSync(file)) process.stdout.write(readFileSync(file, 'utf8'))
    else {
      process.stderr.write(`${run.stdout ?? ''}${run.stderr ?? ''}`)
      process.exitCode = run.status || 1
    }
  } finally {
    rmSync(own, { recursive: true, force: true })
  }
}
