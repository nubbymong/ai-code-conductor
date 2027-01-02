import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/**
 * 2.1.3-beta.39 (the Orchestration preview): the pane draws with three, which
 * the renderer build bundles into one lazy chunk. Nothing in the main process
 * or the preload loads it, so the installer has no use for node_modules/three
 * (its sources, builds and examples are several megabytes of an asar that is
 * read at every start). Three things keep that true:
 *  - build.files names `!node_modules/three` (electron-builder adds `/**` to a
 *    pattern with no dot and no wildcard, so the folder and all it holds);
 *  - no file the packaged app runs outside the renderer (src/main,
 *    src/preload, src/shared, and the scripts build.files names) imports it:
 *    the main bundle keeps its dependencies external and would find nothing
 *    at run time;
 *  - NOTICE names the version package.json pins, beside the splash's r160,
 *    because the renderer chunk carries its licence line.
 * The checks are one pure function of three inputs, and each is run red on a
 * copy put back the way it was.
 */
const ROOT = resolve(__dirname, '..', '..', '..')

type Manifest = { dependencies: Record<string, string>; build: { files: string[] } }

const importsThree = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"]three(?:\/[^'"]*)?['"]/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|js|cjs|mjs)$/.test(name)) out.push(full)
  }
  return out
}

/** Every way the packaging of three is not as it is meant to be, one line each. */
export function threeProblems(pkg: Manifest, notice: string, outsideRenderer: ReadonlyMap<string, string>): string[] {
  const out: string[] = []
  if (!pkg.build.files.includes('!node_modules/three')) out.push('package.json build.files does not leave out node_modules/three')
  for (const [file, text] of outsideRenderer) {
    if (importsThree.test(text)) out.push(`${file}: imports three, which the installer does not carry`)
  }
  const pinned = /(\d+\.\d+\.\d+)/.exec(pkg.dependencies.three ?? '')?.[1]
  const named = new RegExp(`^- three\\.js \\(${(pinned ?? 'none').replace(/\./g, '\\.')}\\)`, 'm')
  if (!pinned) out.push('package.json dependencies has no three')
  else if (!named.test(notice)) out.push(`NOTICE has no line for three.js (${pinned}), the version package.json pins`)
  return out
}

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Manifest
const notice = readFileSync(join(ROOT, 'NOTICE'), 'utf8')

function outsideRenderer(): Map<string, string> {
  const files = [
    ...['src/main', 'src/preload', 'src/shared'].flatMap((d) => walk(join(ROOT, d))),
    ...pkg.build.files.filter((f) => /^scripts\/.+\.(js|cjs|mjs)$/.test(f)).map((f) => join(ROOT, f)),
  ]
  return new Map(files.map((f) => [relative(ROOT, f).replace(/\\/g, '/'), readFileSync(f, 'utf8')]))
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('three in the installer (the Orchestration preview)', () => {
  const sources = outsideRenderer()

  it('is left out of the package, imported by nothing outside the renderer, and named in NOTICE', () => {
    expect(sources.size).toBeGreaterThan(100)
    expect(threeProblems(pkg, notice, sources)).toEqual([])
  })

  it('red: the pattern put back out of build.files', () => {
    const mutant = clone(pkg)
    mutant.build.files = mutant.build.files.filter((f) => f !== '!node_modules/three')
    expect(threeProblems(mutant, notice, sources)).toEqual(['package.json build.files does not leave out node_modules/three'])
  })

  it('red: a main-process or preload file that imports three, in each way of writing it', () => {
    for (const line of [
      "import { WebGLRenderer } from 'three'",
      'import * as THREE from "three"',
      "const t = require('three')",
      "const t = await import('three')",
      "import { Mesh } from 'three/src/objects/Mesh.js'",
    ]) {
      const mutant = new Map(sources).set('src/main/index.ts', `${sources.get('src/main/index.ts') ?? ''}\n${line}\n`)
      expect(threeProblems(pkg, notice, mutant), line).toEqual(['src/main/index.ts: imports three, which the installer does not carry'])
    }
    const bundled = new Map(sources).set('scripts/vision-cli.js', "// the word three in a sentence, and 'threes' as a name\nconst threesome = 3\n")
    expect(threeProblems(pkg, notice, bundled)).toEqual([])
  })

  it('red: NOTICE with another version of three, or none', () => {
    const pinned = /(\d+\.\d+\.\d+)/.exec(pkg.dependencies.three)![1]
    expect(notice).toContain(`three.js (${pinned})`)
    expect(threeProblems(pkg, notice.replace(`three.js (${pinned})`, 'three.js (0.186.0)'), sources))
      .toEqual([`NOTICE has no line for three.js (${pinned}), the version package.json pins`])
    expect(threeProblems(pkg, notice.replace(/^- three\.js \(\d+\.\d+\.\d+\).*$/m, ''), sources)).toHaveLength(1)
  })

  it('red: a package.json that no longer lists three', () => {
    const mutant = clone(pkg)
    delete mutant.dependencies.three
    expect(threeProblems(mutant, notice, sources)).toEqual(['package.json dependencies has no three'])
  })
})
