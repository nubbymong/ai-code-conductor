// 2.1.3-beta.29 (plan section 5.2, lane L3 step L3.4): a machine's row of the
// host helper table is its system and architecture together, never its
// architecture alone. manifest.ts keeps the Linux-only exports of before that
// table (by architecture), in place for the scripts and live files that still
// read them, and no file under src/ may name one: a caller there that goes
// back to an architecture-only lookup fails here, by file and line, even where
// the type checker would let it through (a comment, a string, a renamed
// import).
//
// Pure: it reads the source tree and nothing else.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const SRC = join(ROOT, 'src')
const MANIFEST = join(SRC, 'main', 'remote-helper', 'manifest.ts')

/** manifest.ts's Linux-only exports, by architecture: no src file names one.
 *  A lane that removes one from manifest.ts removes it here too. */
const OLD = [
  'LINUX_HELPER_PATH', 'LINUX_ARM64_HELPER_PATH', 'DEV_LINUX_HELPER', 'DEV_LINUX_ARM64_HELPER',
  'LinuxArch', 'LinuxHelperRow', 'LINUX_HELPER_ROWS', 'linuxHelperRow', 'BundledLinuxHelper',
  'manifestSha256For', 'bundledHelperPaths', 'NO_LINUX_HELPER', 'CHANGED_LINUX_HELPER',
  'readBundledLinuxHelper', 'readBundledLinuxHelpers',
] as const

/** Its other exports: the host table's, and the two the tables share. */
const KEPT = [
  'MANIFEST_NAME', 'DEV_MANIFEST', 'manifestEntry', 'BundledHelperPaths',
  'HostRowId', 'HostSystem', 'HostPair', 'HostFileCheck', 'HostHelperRow', 'HOST_HELPER_ROWS', 'hostHelperRow', 'hostHelperRowById',
  'manifestSha256ForHost', 'hostHelperFileFits', 'BundledHostHelper', 'NO_HOST_HELPER', 'CHANGED_HOST_HELPER',
  'bundledHostHelperPaths', 'readBundledHostHelper', 'readBundledHostHelpers',
] as const

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/

/** Every source file under src/, by its path from the repo root with `/`. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) sourceFiles(p, out)
    else if (e.isFile() && CODE.test(e.name)) out.push(p)
  }
  return out
}
const rel = (p: string) => relative(ROOT, p).split(sep).join('/')

/** An identifier of `names` as a whole word (a JavaScript identifier may hold `$`). */
function wordsOf(names: readonly string[]): RegExp {
  return new RegExp(`(?<![\\w$])(?:${names.join('|')})(?![\\w$])`, 'g')
}

/** Each place `text` names one of `names`: line, then the name. */
function namings(text: string, names: readonly string[]): Array<[number, string]> {
  const out: Array<[number, string]> = []
  text.split(/\r?\n/).forEach((line, i) => {
    for (const m of line.matchAll(wordsOf(names))) out.push([i + 1, m[0]])
  })
  return out
}

/** The names manifest.ts exports. */
function exportsOf(text: string): string[] {
  return [...text.matchAll(/^export\s+(?:async\s+)?(?:const|function|interface|type|class|enum)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1])
}

describe('no file under src/ names an old Linux-only export of manifest.ts (2.1.3-beta.29, plan section 5.2)', () => {
  it('every file under src/ but manifest.ts itself', () => {
    const files = sourceFiles(SRC).filter((p) => p !== MANIFEST)
    const found: string[] = []
    for (const p of files) for (const [line, name] of namings(readFileSync(p, 'utf8'), OLD)) found.push(`${rel(p)}:${line} names ${name}`)
    expect(found).toEqual([])
  })

  it('the walk reads the whole tree: main, shared and renderer files, .ts and .tsx, and leaves out manifest.ts only', () => {
    const all = sourceFiles(SRC).map(rel)
    expect(all.length).toBeGreaterThan(500)
    for (const p of ['src/main/remote-helper/machines.ts', 'src/main/remote-helper/route.ts', 'src/main/remote-helper/index.ts', 'src/main/ipc/remote-machines-handlers.ts', 'src/shared/remote-machines.ts', 'src/main/remote-helper/manifest.ts']) expect(all, p).toContain(p)
    expect(all.some((p) => p.startsWith('src/renderer/') && p.endsWith('.tsx'))).toBe(true)
    expect(all.filter((p) => p !== rel(MANIFEST))).toHaveLength(all.length - 1)
  })

  it('manifest.ts still exports each old name, and each of its exports is either old or kept', () => {
    const names = exportsOf(readFileSync(MANIFEST, 'utf8'))
    for (const n of OLD) expect(names, n).toContain(n)
    const unsorted = names.filter((n) => !(OLD as readonly string[]).includes(n) && !(KEPT as readonly string[]).includes(n))
    expect(unsorted, 'a new export of manifest.ts: add it to OLD or KEPT here').toEqual([])
    expect(OLD.filter((n) => (KEPT as readonly string[]).includes(n))).toEqual([])
  })

  it('the matcher finds an old name as a whole word anywhere on a line, and never a longer name that starts or ends with one', () => {
    const named = [
      "import { linuxHelperRow } from './manifest'",
      'const row = LINUX_HELPER_ROWS[0]',
      '  // readBundledLinuxHelpers(where), as before',
      'const t: BundledLinuxHelper | null = null',
      'x = manifestSha256For(json, arch)',
      'const p = bundledHelperPaths(where).manifest',
      'const $ = readBundledLinuxHelper',
      "const why = 'NO_LINUX_HELPER'",
    ]
    for (const line of named) expect(namings(line, OLD), line).toHaveLength(1)
    const not = [
      'manifestSha256ForHost(json, host)',
      'bundledHostHelperPaths(where, HOST_HELPER_ROWS[0])',
      'readBundledHostHelpers(where)',
      'import { bundledHelperPath } from "./install"',
      'hostHelperRow(os, arch)',
      'xlinuxHelperRow(arch)',
      'linuxHelperRows',
      '$LINUX_HELPER_PATH',
      'LINUX_HELPER_PATH_2',
      'NO_HOST_HELPER',
    ]
    for (const line of not) expect(namings(line, OLD), line).toEqual([])
    expect(namings('a\nb linuxHelperRow\r\nc LinuxArch', OLD)).toEqual([[2, 'linuxHelperRow'], [3, 'LinuxArch']])
  })

  it('the export reader finds each kind of export manifest.ts writes', () => {
    const text = [
      "export const A = 'x'",
      'export type B = 1',
      'export interface C {',
      'export function d(x: unknown) {',
      'export async function e() {',
      '  export const notTop = 1',
      '// export const F = 1',
    ].join('\n')
    expect(exportsOf(text)).toEqual(['A', 'B', 'C', 'd', 'e'])
  })
})
