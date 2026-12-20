#!/usr/bin/env node
/**
 * The feature map's tools (2.1.3-beta.42, lane FMAP).
 *
 *   node scripts/feature-map.mjs page [--out <file>]
 *
 * `page` draws the whole map (src/shared/feature-map) as one self-contained file,
 * by default .ccc-canvas/feature-map/index.html (ignored by git: the folder the
 * Agent Canvas serves), for the release sweep to render. It is plain Node that
 * starts vitest on tests/release/feature-map-page.test.ts, because the map
 * imports the screens' own word tables (.tsx), which Node alone cannot load.
 * Nothing is fetched. FEATURE_MAP_CODE_URL (the public repository's file URL at
 * the release commit) makes each file name a link to its line.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [command, ...rest] = process.argv.slice(2)

if (command !== 'page') {
  console.error('usage: node scripts/feature-map.mjs page [--out <file>]')
  process.exit(2)
}

const flag = rest.indexOf('--out')
const out = flag >= 0 && rest[flag + 1] ? resolve(rest[flag + 1]) : join(root, '.ccc-canvas', 'feature-map', 'index.html')
const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
const run = spawnSync(process.execPath, [vitest, 'run', '--no-cache', '--maxWorkers=2', 'tests/release/feature-map-page.test.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, FEATURE_MAP_PAGE: out },
})
if (run.status === 0) console.log(`feature map page: ${out}`)
process.exit(run.status ?? 1)
