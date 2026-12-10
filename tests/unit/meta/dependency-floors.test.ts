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
// The checker is a pure function of the two parsed files, and each way it can
// fail is run below on a copy put back to the old value, so the checks are
// shown able to go red, not only to pass.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')

type Site = 'dependencies' | 'devDependencies' | 'overrides'
type Floor = {
  name: string
  floor: string
  /** The version before this round, put back by the proofs below. */
  was: string
  sites: Site[]
  allCopies: boolean
}
type Manifest = Partial<Record<Site, Record<string, unknown>>>
type Lock = { packages: Record<string, { version: string }> }

const FLOORS: Floor[] = [
  { name: 'dompurify', floor: '3.5.0', was: '3.4.16', sites: ['dependencies', 'overrides'], allCopies: true },
  { name: 'zustand', floor: '5.0.15', was: '5.0.14', sites: ['dependencies'], allCopies: false },
  { name: 'zod', floor: '4.6.5', was: '4.5.4', sites: ['dependencies'], allCopies: false },
  { name: 'ws', floor: '8.22.0', was: '8.21.3', sites: ['dependencies'], allCopies: false },
  { name: '@types/ws', floor: '8.18.2', was: '8.18.1', sites: ['devDependencies'], allCopies: false },
  { name: 'tar', floor: '7.5.24', was: '7.5.22', sites: ['overrides'], allCopies: true },
  { name: 'unzipper', floor: '0.12.4', was: '0.12.3', sites: ['overrides'], allCopies: true },
  { name: 'electron', floor: '45.6.1', was: '44.11.3', sites: ['devDependencies'], allCopies: false },
  { name: 'vitest', floor: '5.1.2', was: '4.1.12', sites: ['devDependencies'], allCopies: false },
  { name: 'jsdom', floor: '31.0.1', was: '30.0.1', sites: ['devDependencies'], allCopies: false },
  { name: 'marked', floor: '18.4.0', was: '18.0.11', sites: ['dependencies'], allCopies: false },
]

const triple = (text: string): [number, number, number] | null => {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(text)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
const atLeast = (a: [number, number, number], b: [number, number, number]): boolean => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}
const copiesOf = (lock: Lock, f: Floor): Array<[string, { version: string }]> =>
  Object.entries(lock.packages).filter(([key]) =>
    f.allCopies
      ? key === `node_modules/${f.name}` || key.endsWith(`/node_modules/${f.name}`)
      : key === `node_modules/${f.name}`,
  )

/** Every way package.json or the lockfile sits below a floor, one line each. */
function belowFloor(pkg: Manifest, lock: Lock): string[] {
  const out: string[] = []
  for (const f of FLOORS) {
    const floor = triple(f.floor)!
    for (const site of f.sites) {
      const range = pkg[site]?.[f.name]
      const lo = typeof range === 'string' ? triple(range) : null
      if (!lo || !atLeast(lo, floor)) out.push(`package.json ${site}.${f.name} is ${JSON.stringify(range)}, floor ${f.floor}`)
    }
    const copies = copiesOf(lock, f)
    if (copies.length === 0) out.push(`package-lock.json holds no ${f.name}`)
    for (const [key, entry] of copies) {
      const v = triple(entry.version)
      if (!v || !atLeast(v, floor)) out.push(`package-lock.json ${key} is ${entry.version}, floor ${f.floor}`)
    }
  }
  return out
}

const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as Manifest
const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as Lock
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('dependency floors', () => {
  it('package.json and the lockfile sit at or above every floor', () => {
    expect(belowFloor(pkg, lock)).toEqual([])
  })

  it('every floor is a real move up from the version it replaced', () => {
    for (const f of FLOORS) expect(atLeast(triple(f.floor)!, triple(f.was)!) && f.floor !== f.was, f.name).toBe(true)
  })

  it('the lockfile holds the copies the floors speak about', () => {
    for (const f of FLOORS) expect(copiesOf(lock, f).length, f.name).toBeGreaterThan(0)
  })

  for (const f of FLOORS) {
    for (const site of f.sites) {
      it(`goes red when ${site}.${f.name} is put back to ${f.was}`, () => {
        const mutant = clone(pkg)
        mutant[site]![f.name] = `^${f.was}`
        const found = belowFloor(mutant, lock)
        expect(found.some((line) => line.startsWith(`package.json ${site}.${f.name} `))).toBe(true)
      })
    }
    it(`goes red when the locked ${f.name} is put back to ${f.was}`, () => {
      const mutant = clone(lock)
      for (const [key] of copiesOf(mutant, f)) mutant.packages[key].version = f.was
      const found = belowFloor(pkg, mutant)
      expect(found.some((line) => line.startsWith('package-lock.json ') && line.includes(`${f.name} is ${f.was}`))).toBe(true)
    })
  }

  it('holds a nested dompurify copy to the floor, and not a nested zustand', () => {
    const nestedDompurify = clone(lock)
    nestedDompurify.packages['node_modules/mermaid/node_modules/dompurify'] = { version: '3.4.17' }
    expect(belowFloor(pkg, nestedDompurify).some((line) => line.includes('mermaid/node_modules/dompurify'))).toBe(true)

    const nestedZustand = clone(lock)
    nestedZustand.packages['node_modules/tunnel-rat/node_modules/zustand'] = { version: '4.5.7' }
    expect(belowFloor(pkg, nestedZustand)).toEqual([])
  })
})
