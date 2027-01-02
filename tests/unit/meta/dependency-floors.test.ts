// Dependency floors (beta.32, lane D32): the lowest version of each package the
// app may declare and the lowest one its lockfile may resolve. A floor is added
// when a bump is taken on purpose (a security fix, or the round of Dependabot
// updates a beta cut rolls in), so a later refresh or a merge that puts the old
// range or the old locked copy back turns this red instead of shipping. jsdom was
// not here in beta.32: its 30.1 move was left out of that round because it changed
// how four renderer tests see colours and focus. Beta.33 (lane DB) takes jsdom 31
// with those tests read the way 31 reports them, and holds it.
//
// Beta.33 (lane DB) adds two security floors, both build tooling held by an
// override with every copy in the lockfile checked: tar 7.5.24 (alert 255) and
// unzipper 0.12.4 (the audit's high on 0.12.3). It also holds the round's
// Dependabot bumps, top-level copy only: electron 45.6.1, vitest 5.1.2, jsdom
// 31.0.1 and marked 18.4.0 (mermaid keeps its own marked 16 on purpose).
//
// Beta.35 (lane DEP) moves both build-tooling floors up a major: tar 8.1.7 (the
// tar alerts fixed only in 8.0.0) and minimatch 11.0.12 (the alert fixed only in
// 11.0.8), each held by an override with every copy checked. node-gyp 13.2.0 is
// held with them, every copy, because node-gyp 12 cannot take tar 8; its override
// is an object, so its range is the one under ".". vite 8.4.2 and electron-vite
// 6.0.0 are the round's build moves, top-level copy only.
//
// dompurify is the security floor: 3.5.0 closes the SAFE_FOR_TEMPLATES bypasses
// fixed in 3.4.18 and 3.5.0. The app never sets SAFE_FOR_TEMPLATES, so they were
// not reachable, but the runtime copy the installer ships (and the one mermaid
// brings) must not be a flagged version. It is declared twice, as a dependency
// and as an override (the override is what holds mermaid's copy to it), and
// EVERY copy in the lockfile is held to the floor, nested ones too. The others
// are the routine bumps of the same round: only the copy at the top of
// node_modules is held, because tunnel-rat keeps its own zustand 4 and
// chrome-remote-interface its own ws 7 on purpose.
//
// Beta.39 (the Orchestration preview) holds three 0.187.0, top-level copy only.
// It is a runtime dependency the preview's WebGL renderer is written against;
// the renderer build bundles it into one lazy chunk, so the installer leaves
// its own copy out (three-packaging.test.ts).
//
// Beta.40 (lane ELEC40) takes electron back from 45.6.1 to 44.13.3 and refuses
// every 45 (issue #816: on 45 a few starts in a thousand give a window that
// takes no click and no key; 44.13.3 gave 1 in 7,159). A floor alone would let 45
// back in, so a refused major is read as well, in package.json, the lockfile and
// Dependabot's settings. 46 is let through on purpose.
//
// Beta.43 (lane LIBS43) moves four libraries. Three are held here, top-level copy
// only: marked 18.4.2, zustand 5.1.0 and better-sqlite3 13.2.0, the last a native
// runtime module that package.json pins exactly. The fourth, node-pty, is held by
// the version tests/unit/scripts/node-pty-close-on-exec.test.ts knows.
//
// 2.2.0 (issue #954) raises both copies of ws for four published advisories:
// 8.23.4 at the top, and 7.5.16 under chrome-remote-interface, held by the
// override written under that package. A floor with "under" reads that override
// and that one nested copy. It also raises electron to 44.13.4 (issue #956), whose
// Chromium backports come from Electron's own security job.
//
// The checker is a pure function of the two parsed files, and each way it can
// fail is run below on a copy put back to the old value, so the checks are
// shown able to go red, not only to pass.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'

const ROOT = resolve(__dirname, '..', '..', '..')

type Site = 'dependencies' | 'devDependencies' | 'overrides'
type Floor = {
  name: string
  floor: string
  /** The version before this round, put back by the proofs below. */
  was: string
  sites: Site[]
  allCopies: boolean
  /** The package whose own copy is meant: its override entry and its nested copy. */
  under?: string
}
type Manifest = Partial<Record<Site, Record<string, unknown>>>
type Lock = { packages: Record<string, { version: string }> }

const FLOORS: Floor[] = [
  { name: 'dompurify', floor: '3.5.0', was: '3.4.16', sites: ['dependencies', 'overrides'], allCopies: true },
  { name: 'zustand', floor: '5.1.0', was: '5.0.15', sites: ['dependencies'], allCopies: false }, // beta.43, LIBS43
  { name: 'zod', floor: '4.6.5', was: '4.5.4', sites: ['dependencies'], allCopies: false },
  { name: 'ws', floor: '8.23.4', was: '8.23.1', sites: ['dependencies'], allCopies: false }, // issue #954
  { name: 'ws', floor: '7.5.16', was: '7.5.14', sites: ['overrides'], allCopies: false, under: 'chrome-remote-interface' }, // issue #954
  { name: '@types/ws', floor: '8.18.2', was: '8.18.1', sites: ['devDependencies'], allCopies: false },
  { name: 'tar', floor: '8.1.7', was: '7.5.24', sites: ['overrides'], allCopies: true },
  { name: 'minimatch', floor: '11.0.12', was: '10.2.5', sites: ['overrides'], allCopies: true },
  { name: 'node-gyp', floor: '13.2.0', was: '12.4.0', sites: ['overrides'], allCopies: true },
  { name: 'vite', floor: '8.4.2', was: '7.3.8', sites: ['devDependencies'], allCopies: false },
  { name: 'electron-vite', floor: '6.0.0', was: '5.0.0', sites: ['devDependencies'], allCopies: false },
  { name: 'unzipper', floor: '0.12.4', was: '0.12.3', sites: ['overrides'], allCopies: true },
  { name: 'electron', floor: '44.13.4', was: '44.13.3', sites: ['devDependencies'], allCopies: false }, // issue #956
  { name: 'vitest', floor: '5.1.2', was: '4.1.12', sites: ['devDependencies'], allCopies: false },
  { name: 'jsdom', floor: '31.0.1', was: '30.0.1', sites: ['devDependencies'], allCopies: false },
  { name: 'marked', floor: '18.4.2', was: '18.4.0', sites: ['dependencies'], allCopies: false }, // beta.43, LIBS43
  { name: 'three', floor: '0.187.0', was: '0.186.0', sites: ['dependencies'], allCopies: false },
  { name: 'better-sqlite3', floor: '13.2.0', was: '13.0.3', sites: ['dependencies'], allCopies: false }, // beta.43, LIBS43
]

/** A major this repo does not take, above its floor: each with the issue that says why. */
const REFUSED: Array<{ name: string; site: Site; major: number; why: string }> = [
  { name: 'electron', site: 'devDependencies', major: 45, why: 'issue #816' },
]

const triple = (text: string): [number, number, number] | null => {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(text)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
const atLeast = (a: [number, number, number], b: [number, number, number]): boolean => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}
const label = (f: Floor): string => (f.under ? `${f.under}.${f.name}` : f.name)
const copiesOf = (lock: Lock, f: Floor): Array<[string, { version: string }]> =>
  Object.entries(lock.packages).filter(([key]) => {
    if (f.under) return key === `node_modules/${f.under}/node_modules/${f.name}`
    return key === `node_modules/${f.name}` || (f.allCopies && key.endsWith(`/node_modules/${f.name}`))
  })
/** The record a floor's range is written in: the site's own, or the one under another package. */
const recordOf = (pkg: Manifest, site: Site, f: Floor): Record<string, unknown> | undefined =>
  f.under ? (pkg[site]?.[f.under] as Record<string, unknown> | undefined) : pkg[site]

/** Every way package.json or the lockfile sits below a floor, one line each. */
function belowFloor(pkg: Manifest, lock: Lock): string[] {
  const out: string[] = []
  for (const f of FLOORS) {
    const floor = triple(f.floor)!
    for (const site of f.sites) {
      // An override can be an object: its own range then sits under ".".
      const raw = recordOf(pkg, site, f)?.[f.name]
      const range = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>)['.'] : raw
      const lo = typeof range === 'string' ? triple(range) : null
      if (!lo || !atLeast(lo, floor)) out.push(`package.json ${site}.${label(f)} is ${JSON.stringify(range)}, floor ${f.floor}`)
    }
    const copies = copiesOf(lock, f)
    if (copies.length === 0) out.push(`package-lock.json holds no ${label(f)}`)
    for (const [key, entry] of copies) {
      const v = triple(entry.version)
      if (!v || !atLeast(v, floor)) out.push(`package-lock.json ${key} is ${entry.version}, floor ${f.floor}`)
    }
  }
  return out
}

/** Every place package.json or the lockfile holds a refused major, one line each. A range that could reach it counts: only an exact version is taken. */
function refusedMajor(pkg: Manifest, lock: Lock): string[] {
  const out: string[] = []
  for (const r of REFUSED) {
    const range = String(pkg[r.site]?.[r.name] ?? '')
    if (!/^\d+\.\d+\.\d+$/.test(range)) out.push(`package.json ${r.site}.${r.name} is ${JSON.stringify(range)}, not one exact version (${r.why})`)
    if (triple(range)?.[0] === r.major) out.push(`package.json ${r.site}.${r.name} is ${range}, refused major ${r.major} (${r.why})`)
    const locked = lock.packages[`node_modules/${r.name}`]?.version ?? ''
    if (triple(locked)?.[0] === r.major) out.push(`package-lock.json ${r.name} is ${locked}, refused major ${r.major} (${r.why})`)
  }
  return out
}

type Dependabot = { updates: Array<{ 'package-ecosystem': string; ignore?: Array<{ 'dependency-name': string; versions?: string[]; 'update-types'?: string[] }> }> }
const dependabotText = readFileSync(resolve(ROOT, '.github/dependabot.yml'), 'utf8').replace(/\r\n/g, '\n')

const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as Manifest
const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as Lock
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('dependency floors', () => {
  it('package.json and the lockfile sit at or above every floor', () => {
    expect(belowFloor(pkg, lock)).toEqual([])
  })

  it('every floor is a real move up from the version it replaced', () => {
    for (const f of FLOORS) expect(atLeast(triple(f.floor)!, triple(f.was)!) && f.floor !== f.was, label(f)).toBe(true)
  })

  it('the lockfile holds the copies the floors speak about', () => {
    for (const f of FLOORS) expect(copiesOf(lock, f).length, label(f)).toBeGreaterThan(0)
  })

  for (const f of FLOORS) {
    for (const site of f.sites) {
      it(`goes red when ${site}.${label(f)} is put back to ${f.was}`, () => {
        const mutant = clone(pkg)
        recordOf(mutant, site, f)![f.name] = `^${f.was}`
        const found = belowFloor(mutant, lock)
        expect(found.some((line) => line.startsWith(`package.json ${site}.${label(f)} `))).toBe(true)
      })
    }
    it(`goes red when the locked ${label(f)} is put back to ${f.was}`, () => {
      const mutant = clone(lock)
      for (const [key] of copiesOf(mutant, f)) mutant.packages[key].version = f.was
      const found = belowFloor(pkg, mutant)
      expect(found.some((line) => line.startsWith('package-lock.json ') && line.includes(`${f.name} is ${f.was}`))).toBe(true)
    })
  }

  it('holds no refused major, and goes red when Electron 45 is put back in package.json or in the lockfile, or a range could reach it', () => {
    expect(refusedMajor(pkg, lock)).toEqual([])
    for (const v of ['45.6.1', '45.8.2']) {
      const declared = clone(pkg)
      declared.devDependencies!.electron = v
      expect(refusedMajor(declared, lock)).toEqual([`package.json devDependencies.electron is ${v}, refused major 45 (issue #816)`])
      const locked = clone(lock)
      locked.packages['node_modules/electron'].version = v
      expect(refusedMajor(pkg, locked)).toEqual([`package-lock.json electron is ${v}, refused major 45 (issue #816)`])
    }
    for (const range of ['^44.13.3', '>=44.13.3', '44.x || 45.x']) {
      const ranged = clone(pkg)
      ranged.devDependencies!.electron = range
      expect(refusedMajor(ranged, lock).some((l) => l.includes('not one exact version')), range).toBe(true)
    }
    // The move that comes next is not held back.
    const next = clone(pkg)
    next.devDependencies!.electron = '46.0.1'
    const nextLock = clone(lock)
    nextLock.packages['node_modules/electron'].version = '46.0.1'
    expect(refusedMajor(next, nextLock)).toEqual([])
    expect(belowFloor(next, nextLock)).toEqual([])
  })

  it('Dependabot proposes no Electron 45 again, and still proposes 46: only 45.x is ignored, with the issue named', () => {
    const npm = (yaml.load(dependabotText) as Dependabot).updates.filter((u) => u['package-ecosystem'] === 'npm')
    expect(npm).toHaveLength(1)
    const electron = (npm[0].ignore ?? []).filter((i) => i['dependency-name'] === 'electron')
    expect(electron).toEqual([{ 'dependency-name': 'electron', versions: ['45.x'] }])
    expect(dependabotText).toMatch(/#[^\n]*#816[^\n]*\n\s*- dependency-name: "electron"/)
  })

  it('holds a nested dompurify copy to the floor, and not a nested zustand', () => {
    const nestedDompurify = clone(lock)
    nestedDompurify.packages['node_modules/mermaid/node_modules/dompurify'] = { version: '3.4.17' }
    expect(belowFloor(pkg, nestedDompurify).some((line) => line.includes('mermaid/node_modules/dompurify'))).toBe(true)

    const nestedZustand = clone(lock)
    nestedZustand.packages['node_modules/tunnel-rat/node_modules/zustand'] = { version: '4.5.7' }
    expect(belowFloor(pkg, nestedZustand)).toEqual([])
  })

  it("holds each copy of ws by its own floor, and goes red when chrome-remote-interface's override or copy is gone", () => {
    const top = clone(lock)
    top.packages['node_modules/ws'].version = '8.23.1'
    expect(belowFloor(pkg, top)).toEqual(['package-lock.json node_modules/ws is 8.23.1, floor 8.23.4'])
    const nested = clone(lock)
    nested.packages['node_modules/chrome-remote-interface/node_modules/ws'].version = '7.5.14'
    expect(belowFloor(pkg, nested)).toEqual(['package-lock.json node_modules/chrome-remote-interface/node_modules/ws is 7.5.14, floor 7.5.16'])

    const noOverride = clone(pkg)
    delete noOverride.overrides!['chrome-remote-interface']
    expect(belowFloor(noOverride, lock)).toEqual(['package.json overrides.chrome-remote-interface.ws is undefined, floor 7.5.16'])
    const noCopy = clone(lock)
    delete noCopy.packages['node_modules/chrome-remote-interface/node_modules/ws']
    expect(belowFloor(pkg, noCopy)).toEqual(['package-lock.json holds no chrome-remote-interface.ws'])
  })

  it('reads an object override by its own range, and goes red when only that range is put back', () => {
    const nodeGyp = pkg.overrides?.['node-gyp'] as Record<string, unknown>
    expect(typeof nodeGyp).toBe('object')
    expect(typeof nodeGyp['.']).toBe('string')
    const mutant = clone(pkg)
    mutant.overrides!['node-gyp'] = { ...nodeGyp, '.': '^12.4.0' }
    expect(belowFloor(mutant, lock).some((line) => line.startsWith('package.json overrides.node-gyp '))).toBe(true)
    const noRange = clone(pkg)
    noRange.overrides!['node-gyp'] = { undici: nodeGyp.undici }
    expect(belowFloor(noRange, lock).some((line) => line.startsWith('package.json overrides.node-gyp '))).toBe(true)
  })
})
