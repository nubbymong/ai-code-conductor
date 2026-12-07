#!/usr/bin/env node
// 2.1.3-beta.30 (plan step L10.5, choice C13, planning #530): electron-builder
// for a local Windows package, packed with the 7z filter every Windows
// installer of this app needs.
//
//   node scripts/with-7z-filter.mjs electron-builder <electron-builder arguments>
//
// The one installer carries an x64 app and an arm64 app, each packed as 7z.
// The 7-Zip electron-builder packs with (24.09) gives arm64 programs and
// libraries its ARM64 filter by itself, which the installer's own extractor
// (Nsis7z) cannot undo: it leaves every arm64 .exe and .dll out of the
// install, and the install still reports success (run 47524548245).
// electron-builder passes ELECTRON_BUILDER_7Z_FILTER to 7-Zip as -mf=<filter>;
// BCJ is a filter the extractor undoes, and loses nothing on an arm64 file.
// release.yml and ci.yml set the variable on their packaging steps; this sets
// it for npm run package and package:win, and refuses any other value rather
// than override it quietly. It changes nothing else: electron-builder's own
// CLI runs with node, with the rest of the line as it is.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { isEntryPoint } from './check-pe-imports.mjs'

export const FILTER_VAR = 'ELECTRON_BUILDER_7Z_FILTER'
export const FILTER = 'BCJ'

/**
 * The environment electron-builder runs with: `env`, with FILTER_VAR set to
 * FILTER (`{ env }`), or `{ problem }` when it already names another filter.
 * Windows variable names are not case-sensitive, so any spelling of the name
 * counts, and the result holds one.
 */
export function builderEnv(env) {
  const out = {}
  const given = []
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() === FILTER_VAR) {
      if (typeof v === 'string' && v !== '') given.push(v)
      continue
    }
    out[k] = v
  }
  const other = given.find((v) => v !== FILTER)
  if (other !== undefined) return { problem: `${FILTER_VAR} is ${JSON.stringify(other)}: a Windows package is packed with ${FILTER}, the one filter the installer's extractor (Nsis7z) undoes for every program; unset it or set it to ${FILTER}` }
  return { env: { ...out, [FILTER_VAR]: FILTER } }
}

/** The program and arguments for `argv` (electron-builder and its arguments): `{ file, args }`, or `{ problem }`. */
export function commandOf(argv) {
  const [tool, ...rest] = argv
  if (tool !== 'electron-builder') return { problem: `the command is electron-builder <arguments>, not ${JSON.stringify(tool ?? null)}` }
  const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js')
  return { file: process.execPath, args: [cli, ...rest] }
}

function main(argv = process.argv.slice(2)) {
  const cmd = commandOf(argv)
  if ('problem' in cmd) {
    console.error(`[with-7z-filter] ${cmd.problem}`)
    return 2
  }
  const built = builderEnv(process.env)
  if ('problem' in built) {
    console.error(`[with-7z-filter] ${built.problem}`)
    return 2
  }
  console.log(`[with-7z-filter] ${FILTER_VAR}=${FILTER}: electron-builder ${cmd.args.slice(1).join(' ')}`)
  const r = spawnSync(cmd.file, cmd.args, { stdio: 'inherit', env: built.env })
  if (r.error) console.error(`[with-7z-filter] electron-builder did not start: ${r.error.message}`)
  return r.status ?? 1
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = main()
