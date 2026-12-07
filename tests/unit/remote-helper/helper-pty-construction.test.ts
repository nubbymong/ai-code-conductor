/**
 * Lane L6 (plan step L6.6; its second fix round's recheck, NIT): every tab
 * the app starts through the helper is built by index.ts helperPtyOf, which
 * wires `onJobReading` (a Windows hold's job reading that disagrees with the
 * machine's record ends the start and corrects the record).
 *
 * index.ts starts a tab in three places (the CLI, the plain terminal and the
 * sign-in). Lane L6 wrote this while the CLI start on a Windows machine was
 * still refused before any hold (windowsStartGap); lane L8 part 1 lifted
 * that (the Windows `files` and `reads` scripts), and lane L8 part 2 lifted
 * the sign-in's refusal there (the Windows account scripts), so all three
 * starts reach a Windows machine. A start that built RemoteHelperPty
 * itself, with no `onJobReading`, would run a hold whose reading nobody
 * takes, and a flow test sees only the starts it drives. This test pins the
 * shape instead: index.ts names the class
 * RemoteHelperPty as a value only inside helperPtyOf (its import apart), so
 * no start can bypass the wiring.
 *
 * Mutants this must catch: `new RemoteHelperPty(...)` at the CLI start, at the
 * plain-terminal start or at the sign-in start, instead of helperPtyOf; the
 * class held in a variable outside helperPtyOf; helperPtyOf built without
 * `onJobReading`.
 *
 * PURE: it reads index.ts as text and as esbuild prints it (comments gone).
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { transformSync } from 'esbuild'

const INDEX = path.resolve(__dirname, '..', '..', '..', 'src', 'main', 'remote-helper', 'index.ts')

interface Uses {
  /** The body of the function `fn`, as esbuild prints it; null when the module has none. */
  readonly body: string | null
  /** Every use of `name` inside that body. */
  readonly inside: number
  /** Every use of `name` outside it (an import apart), as the text around it. */
  readonly outside: readonly string[]
  /** The calls of `fn` outside its own definition. */
  readonly calls: number
}

/**
 * Where a TypeScript module's code names `name` (as an identifier) with
 * respect to the body of its function `fn`. Types, comments and an import's
 * own naming never count: esbuild prints the module as JavaScript with no
 * comments and no type, so only a use at run time is left.
 */
function usesOf(source: string, name: string, fn: string): Uses {
  const code = transformSync(source, { loader: 'ts', format: 'esm', target: 'esnext', legalComments: 'none' }).code
  // An import names the class and builds nothing: blank each statement, keeping every offset.
  const bare = code.replace(/^import\b[^;]*;/gm, (s) => ' '.repeat(s.length))
  const head = new RegExp(`\\bfunction\\s+${fn}\\s*\\(`).exec(bare)
  let from = -1
  let to = -1
  if (head) {
    from = bare.indexOf('{', head.index + head[0].length)
    let depth = 0
    for (let i = from; i < bare.length; i++) {
      if (bare[i] === '{') depth++
      else if (bare[i] === '}' && --depth === 0) { to = i; break }
    }
  }
  const outside: string[] = []
  let inside = 0
  for (const m of bare.matchAll(new RegExp(`\\b${name}\\b`, 'g'))) {
    if (from >= 0 && to > from && m.index > from && m.index < to) inside++
    else outside.push(bare.slice(Math.max(0, m.index - 30), m.index + name.length + 20).replace(/\s+/g, ' ').trim())
  }
  const calls = (bare.match(new RegExp(`\\b${fn}\\s*\\(`, 'g')) ?? []).length - (head ? 1 : 0)
  return { body: from >= 0 && to > from ? bare.slice(from, to + 1) : null, inside, outside, calls }
}

describe('index.ts builds RemoteHelperPty only inside helperPtyOf', () => {
  const source = fs.readFileSync(INDEX, 'utf8')

  it('names the class as a value nowhere else, and helperPtyOf wires onJobReading to the record', () => {
    const uses = usesOf(source, 'RemoteHelperPty', 'helperPtyOf')
    expect(uses.body, 'helperPtyOf is found').not.toBeNull()
    expect(uses.inside, 'helperPtyOf builds the class').toBe(1)
    expect(uses.body).toMatch(/new RemoteHelperPty\(\{[^]*\bonJobReading\b[^]*noteJobReading\(/)
    expect(uses.outside, 'a start that builds the class itself has no onJobReading').toEqual([])
    expect(uses.calls, 'every start of a tab goes through helperPtyOf').toBeGreaterThanOrEqual(1)
  })

  // The check can fail (verify the verifier): each way a start could slip past
  // helperPtyOf, on a module of the same shape, is found.
  const MODULE = (starts: string, helper = 'return new RemoteHelperPty({ ...o, onJobReading: (r) => { d.machines.noteJobReading(o.machine.did, r) } })'): string => `
import { RemoteHelperPty } from './session'
// new RemoteHelperPty({ a: 1 }) in a comment is no use of it.
function helperPtyOf(d: D, o: Omit<ConstructorParameters<typeof RemoteHelperPty>[0], 'onJobReading'>): RemoteHelperPty {
  ${helper}
}
function start(d: D): RemoteHelperPty {
  ${starts}
}`

  it('finds a module whose starts all go through the helper clean', () => {
    const u = usesOf(MODULE('return helperPtyOf(d, { appPtyId: 1 })'), 'RemoteHelperPty', 'helperPtyOf')
    expect(u.inside).toBe(1)
    expect(u.outside).toEqual([])
    expect(u.calls).toBe(1)
  })

  it('finds a start that builds the class itself', () => {
    const u = usesOf(MODULE('return new RemoteHelperPty({ appPtyId: 1 })'), 'RemoteHelperPty', 'helperPtyOf')
    expect(u.inside).toBe(1)
    expect(u.outside).toHaveLength(1)
    expect(u.outside[0]).toContain('new RemoteHelperPty({ appPtyId: 1 })')
    expect(u.calls).toBe(0)
  })

  it('finds the class held in a variable outside the helper', () => {
    const u = usesOf(MODULE('const Make = RemoteHelperPty; return new Make({ appPtyId: 1 })'), 'RemoteHelperPty', 'helperPtyOf')
    expect(u.outside).toHaveLength(1)
  })

  it('finds a helper that is not there', () => {
    const u = usesOf('import { RemoteHelperPty } from \'./session\'\nexport const make = () => new RemoteHelperPty({ appPtyId: 1 })\n', 'RemoteHelperPty', 'helperPtyOf')
    expect(u.body).toBeNull()
    expect(u.inside).toBe(0)
    expect(u.outside).toHaveLength(1)
  })

  it('finds a helper built with no onJobReading (the first test\'s pattern fails on it)', () => {
    const u = usesOf(MODULE('return helperPtyOf(d, { appPtyId: 1 })', 'return new RemoteHelperPty({ ...o })'), 'RemoteHelperPty', 'helperPtyOf')
    expect(u.body).not.toMatch(/\bonJobReading\b/)
  })
})
