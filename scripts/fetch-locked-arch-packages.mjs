#!/usr/bin/env node
// 2.1.3-beta.30 (plan step L10.2, choice C13, fact F23, planning #530): put
// into node_modules the npm packages another architecture of the app needs
// and this machine's install skipped, each exactly as package-lock.json pins
// it.
//
// The Windows installer carries two apps, x64 and arm64, and both are
// packaged on the x64 build job from one node_modules. node-pty and
// better-sqlite3 ship every architecture's native files in their own
// package, so the arm64 app gets its files from them. A package that ships
// one optional package per architecture (today node-screenshots, whose
// node-screenshots-win32-arm64-msvc carries the arm64 module) is skipped by
// `npm ci` on an x64 machine: its lock entry names `cpu: ["arm64"]`. This
// script fetches each such package for the architecture asked for:
//
//   node scripts/fetch-locked-arch-packages.mjs --os win32 --cpu arm64
//
// It selects every entry of package-lock.json (lockfile version 3) that is
// an optional package of the app's own tree (not a development one: no
// `dev` or `devOptional`) for that system and architecture, and for each:
//
//   - the lock's `resolved` must be exactly the public registry's tarball
//     for that name and version (https://registry.npmjs.org/<name>/-/<file>-<version>.tgz),
//     the registry every other entry of the lock names: no other host, no
//     other path, no unpinned version;
//   - the lock's `integrity` must be one SHA-512 (`sha512-<base64>`);
//   - when the package's folder is already there (npm ci put it there on a
//     machine of that architecture), its package.json must name the same
//     package and version, and it is left as it is;
//   - otherwise the tarball is downloaded, its SHA-512 must equal the lock's
//     (a mismatch is refused and nothing is written), it is unpacked into a
//     folder of its own beside the package's, holding regular files and
//     folders only (an absolute path, a `..`, a link or any other kind of
//     entry is refused), its package.json must name the lock's name and
//     version, and for Windows every .node, .dll and .exe in it must be a
//     64-bit Windows file of that architecture; only then is the folder
//     moved to where npm would have put it.
//
// It never runs anything it fetched, adds no registry, reads no npm
// configuration and changes no lock file. Exit 0: every selected package is
// in place (or none is selected). Exit 1: one was refused; the reason is
// printed and nothing of that package is left. Exit 2: the arguments are not
// ones it takes.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { isEntryPoint } from './check-pe-imports.mjs'
import { pe64Problems } from './verify-bundled-helper.mjs'

/** The one registry the lock's tarballs may come from. */
export const REGISTRY = 'https://registry.npmjs.org/'
/** The systems and architectures it fetches for, by npm's names. */
export const OSES = Object.freeze(['win32'])
export const CPUS = Object.freeze({ x64: 0x8664, arm64: 0xaa64 })
/** The largest tarball it takes; node-screenshots-win32-arm64-msvc 0.2.8 is about 0.5 MB. */
export const MAX_TARBALL_BYTES = 64 * 1024 * 1024
/** The files of a fetched Windows package that must be of its architecture. */
const NATIVE_FILE = /\.(?:node|dll|exe)$/i

const USAGE = 'usage: node scripts/fetch-locked-arch-packages.mjs --os win32 --cpu x64|arm64'

/** `--os <os> --cpu <cpu>`, each once and nothing else. */
export function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a !== '--os' && a !== '--cpu') return { problem: `it takes no argument ${JSON.stringify(a)}` }
    const key = a.slice(2)
    if (key in out) return { problem: `${a} is given more than once` }
    const v = argv[++i]
    if (v === undefined) return { problem: `${a} needs a value` }
    out[key] = v
  }
  if (!OSES.includes(out.os)) return { problem: `--os takes ${OSES.join(' or ')}, not ${JSON.stringify(out.os ?? null)}` }
  if (!Object.hasOwn(CPUS, out.cpu ?? '')) return { problem: `--cpu takes ${Object.keys(CPUS).join(' or ')}, not ${JSON.stringify(out.cpu ?? null)}` }
  return { os: out.os, cpu: out.cpu }
}

/** The package name a lock key names: `node_modules/a` is `a`, `node_modules/@s/a` is `@s/a`, nested keys their last part. */
export function nameOfKey(key) {
  const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(key)
  return m ? m[1] : null
}

/** The registry tarball URL npm publishes `name`@`version` at. */
export function registryTarball(name, version) {
  const file = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name
  return `${REGISTRY}${name}/-/${file}-${version}.tgz`
}

/**
 * The lock entries for `os` and `cpu`: optional packages of the app's own
 * tree (not development ones) whose `os` names `os` and whose `cpu` names
 * `cpu`, each with what is wrong with its pinning (an empty list when it is
 * pinned as it must be).
 * @param {{ lockfileVersion?: number, packages?: Record<string, Record<string, unknown>> }} lock
 */
export function selectPackages(lock, os, cpu) {
  if (!lock || lock.lockfileVersion !== 3 || !lock.packages || typeof lock.packages !== 'object') throw new Error('package-lock.json is not a version 3 lock file with a packages map')
  const out = []
  for (const [key, e] of Object.entries(lock.packages)) {
    if (!key || !e || typeof e !== 'object') continue
    if (e.optional !== true || e.dev === true || e.devOptional === true) continue
    if (!Array.isArray(e.os) || !e.os.includes(os) || !Array.isArray(e.cpu) || !e.cpu.includes(cpu)) continue
    const name = nameOfKey(key)
    const problems = []
    if (!name) problems.push(`its key ${JSON.stringify(key)} does not name a package folder`)
    if (typeof e.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(e.version)) problems.push(`its version ${JSON.stringify(e.version)} is not an exact version`)
    if (name && problems.length === 0 && e.resolved !== registryTarball(name, e.version)) problems.push(`it resolves to ${JSON.stringify(e.resolved)}, not the registry's tarball ${registryTarball(name, e.version)}`)
    if (typeof e.integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(e.integrity)) problems.push(`its integrity ${JSON.stringify(e.integrity)} is not one SHA-512`)
    out.push({ key, name, version: e.version, resolved: e.resolved, integrity: e.integrity, problems })
  }
  return out
}

/** `sha512-<base64>` of `bytes`, as npm writes an integrity. */
export const integrityOf = (bytes) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`

/**
 * The regular files of an npm tarball (gzip'd tar), by their path under its
 * `package/` folder, refusing anything else: an absolute path or a `..`, a
 * path outside `package/`, a link, a device, or a header that does not add up.
 * POSIX (pax) path records and GNU long names are honoured.
 * @param {Uint8Array} tgz
 * @returns {Map<string, Buffer>}
 */
export function unpackTarball(tgz) {
  const tar = gunzipSync(tgz, { maxOutputLength: MAX_TARBALL_BYTES * 4 })
  const files = new Map()
  let at = 0
  let nextName = null
  const field = (off, len) => {
    const raw = tar.subarray(at + off, at + off + len)
    const end = raw.indexOf(0)
    return raw.subarray(0, end < 0 ? len : end).toString('utf8')
  }
  const octal = (off, len) => {
    const s = field(off, len).trim()
    if (!/^[0-7]*$/.test(s)) throw new Error(`a tar header at ${at} has a size that is not octal`)
    return s === '' ? 0 : parseInt(s, 8)
  }
  while (at + 512 <= tar.length) {
    if (tar.subarray(at, at + 512).every((b) => b === 0)) break
    const sum = tar.subarray(at, at + 512).reduce((n, b, i) => n + (i >= 148 && i < 156 ? 32 : b), 0)
    if (octal(148, 8) !== sum) throw new Error(`the tar header at ${at} fails its checksum`)
    const size = octal(124, 12)
    const type = String.fromCharCode(tar[at + 156] || 0x30)
    const dataAt = at + 512
    if (dataAt + size > tar.length) throw new Error(`the tar entry at ${at} runs past the end of the archive`)
    const data = tar.subarray(dataAt, dataAt + size)
    const prefix = field(345, 155)
    let name = nextName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100))
    at = dataAt + Math.ceil(size / 512) * 512
    if (type === 'x') {
      const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8'))
      nextName = m ? m[1] : nextName
      continue
    }
    if (type === 'L') {
      nextName = data.toString('utf8').replace(/\0+$/, '')
      continue
    }
    if (type === 'g') continue
    nextName = null
    name = name.replace(/\\/g, '/')
    if (isAbsolute(name) || /^[A-Za-z]:/.test(name) || name.split('/').includes('..')) throw new Error(`the tarball holds ${JSON.stringify(name)}, a path outside its folder`)
    if (!name.startsWith('package/')) throw new Error(`the tarball holds ${JSON.stringify(name)}, outside its package/ folder`)
    const rel = name.slice('package/'.length).replace(/\/+$/, '')
    if (type === '5') continue
    if (type !== '0' && type !== '7') throw new Error(`the tarball holds ${JSON.stringify(name)} of tar type ${JSON.stringify(type)}: only regular files and folders are taken (no links)`)
    if (rel === '' || rel.split('/').some((p) => p === '' || p === '.' || /[<>:"|?*\x00-\x1f]/.test(p))) throw new Error(`the tarball holds a file with no usable name (${JSON.stringify(name)})`)
    if ([...files.keys()].some((k) => k.toLowerCase() === rel.toLowerCase())) throw new Error(`the tarball holds ${JSON.stringify(rel)} twice`)
    files.set(rel, Buffer.from(data))
  }
  return files
}

/**
 * What is wrong with an unpacked package (`files`, by path) against its lock
 * entry: its package.json must name the lock's name and version, and for a
 * Windows package every .node, .dll and .exe must be a 64-bit Windows file
 * of `cpu`. An empty list when it is right.
 */
export function unpackedProblems(files, pkg, os, cpu) {
  const problems = []
  let meta
  try {
    meta = JSON.parse(files.get('package.json')?.toString('utf8') ?? '')
  } catch {
    return ['has no package.json that can be read']
  }
  if (meta?.name !== pkg.name || meta?.version !== pkg.version) problems.push(`names itself ${JSON.stringify(meta?.name)}@${JSON.stringify(meta?.version)}, not ${pkg.name}@${pkg.version}`)
  if (os === 'win32') {
    const natives = [...files.keys()].filter((p) => NATIVE_FILE.test(p))
    if (natives.length === 0) problems.push(`holds no .node, .dll or .exe file, so it is not the ${cpu} module it is fetched for`)
    for (const p of natives) for (const why of pe64Problems(files.get(p), CPUS[cpu])) problems.push(`${p} ${why}`)
  }
  return problems
}

/** What is in `dir` as its package: its package.json's name and version, or null. */
function installedMeta(dir) {
  try {
    const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    return { name: meta?.name, version: meta?.version }
  } catch {
    return null
  }
}

/** Download `url`'s bytes (https only), at most MAX_TARBALL_BYTES, one more try on a network failure. */
async function download(url) {
  if (!url.startsWith(REGISTRY)) throw new Error(`refusing to download ${url}: not the registry`)
  let last
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(120_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.length > MAX_TARBALL_BYTES) throw new Error(`${bytes.length} bytes, more than ${MAX_TARBALL_BYTES}`)
      return bytes
    } catch (err) {
      last = err
    }
  }
  throw new Error(`could not download ${url}: ${last?.message ?? last}`)
}

/**
 * Put each selected package in place under `root` (the repo, holding
 * package-lock.json and node_modules). Returns the exit status; `log` and
 * `error` take the lines it prints, `fetchBytes` downloads a URL.
 */
export async function fetchLocked({ root, os, cpu, fetchBytes = download, log = console.log, error = console.error }) {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
  const selected = selectPackages(lock, os, cpu)
  if (selected.length === 0) {
    log(`[fetch-locked] package-lock.json pins no optional ${os}-${cpu} package of the app: nothing to fetch`)
    return 0
  }
  let failed = 0
  for (const pkg of selected) {
    const named = `${pkg.name ?? pkg.key}@${pkg.version}`
    if (pkg.problems.length > 0) {
      for (const p of pkg.problems) error(`[fetch-locked] REFUSED ${named}: ${p}`)
      failed++
      continue
    }
    const dest = resolve(root, ...pkg.key.split('/'))
    const nm = resolve(root, 'node_modules')
    if (relative(nm, dest).startsWith('..') || isAbsolute(relative(nm, dest))) {
      error(`[fetch-locked] REFUSED ${named}: ${pkg.key} is outside node_modules`)
      failed++
      continue
    }
    if (existsSync(dest)) {
      const meta = installedMeta(dest)
      if (meta?.name === pkg.name && meta?.version === pkg.version) {
        log(`[fetch-locked] ${named}: already in ${pkg.key} with that name and version (npm installs it on a machine of that architecture), left as it is`)
        continue
      }
      error(`[fetch-locked] REFUSED ${named}: ${pkg.key} already holds ${JSON.stringify(meta?.name)}@${JSON.stringify(meta?.version)}`)
      failed++
      continue
    }
    let files
    try {
      const bytes = await fetchBytes(pkg.resolved)
      const got = integrityOf(bytes)
      if (got !== pkg.integrity) throw new Error(`the tarball's SHA-512 is ${got}, not the lock's ${pkg.integrity}: nothing was written`)
      files = unpackTarball(bytes)
      const problems = unpackedProblems(files, pkg, os, cpu)
      if (problems.length > 0) throw new Error(`the tarball ${problems.join('; ')}: nothing was written`)
    } catch (err) {
      error(`[fetch-locked] REFUSED ${named}: ${err?.message ?? err}`)
      failed++
      continue
    }
    // Unpacked beside its place first, then moved there whole.
    const partial = `${dest}.partial-${process.pid}`
    try {
      for (const [rel, data] of files) {
        const out = join(partial, ...rel.split('/'))
        if (!out.startsWith(partial + sep)) throw new Error(`${rel} would be written outside ${partial}`)
        mkdirSync(dirname(out), { recursive: true })
        writeFileSync(out, data, { mode: 0o644 })
      }
      mkdirSync(dirname(dest), { recursive: true })
      renameSync(partial, dest)
    } catch (err) {
      if (existsSync(partial) && statSync(partial).isDirectory()) rmSync(partial, { recursive: true, force: true })
      error(`[fetch-locked] REFUSED ${named}: could not write it: ${err?.message ?? err}`)
      failed++
      continue
    }
    const natives = [...files.keys()].filter((p) => NATIVE_FILE.test(p))
    log(`[fetch-locked] ${named}: fetched ${pkg.resolved}, its SHA-512 is the lock's, put in ${pkg.key} (${files.size} files; ${natives.join(', ')} ${natives.length === 1 ? 'is' : 'are'} ${cpu})`)
  }
  return failed > 0 ? 1 : 0
}

/** Every file under `dir`, by its path from `dir` with forward slashes (tests and callers that list what was put in place). */
export function listFiles(dir) {
  const out = []
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name)
      if (e.isDirectory()) walk(full)
      else out.push(relative(dir, full).split(sep).join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  if ('problem' in args) {
    console.error(`[fetch-locked] ${args.problem}. ${USAGE}`)
    return 2
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  return fetchLocked({ root, ...args })
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = await main()

