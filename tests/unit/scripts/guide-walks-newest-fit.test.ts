/**
 * [host] Which recorded pictures the guide-page check builds with
 * (scripts/guide-walks/newest-fit.cjs): of each walk and theme the newest pack
 * that was recorded from the walk file of this tree, never one of another walk
 * with the same number of steps, and it names the walks that have none, in the
 * job's summary too. It fails only where a case of that check
 * (tests/e2e/guide-page-walks.json) has no walk to look at, and then
 * says how to record one.
 *
 * The runs, the walks and the packs are folders of each test's own.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { packOf, walkText, walkValue } from '../../helpers/guide-packs'

const req = createRequire(resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks', 'newest-fit.cjs'))
type Needs = Record<string, Array<[string, number]>>
const tool = () => req('./newest-fit.cjs') as {
  newestFit: (of: { out: string; runs: string[]; walks: string; needs: Needs; summary?: string; print: (line: string) => void }) => number
  ownRuns: (answer: unknown, repository: string) => number[]
}

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'guide-fit-')); made.push(d); return d }

const NOW = walkText('canvas', ['One', 'Two'])
const BEFORE = walkText('canvas', ['One', 'The same number of steps'])

/** A case that looks at canvas, or else memory. */
const NEEDS: Needs = { opens: [['canvas', 2], ['memory', 1]] }

/** A walks folder (canvas, memory, and one with no steps yet) and runs, newest first. */
function world(...runs: Array<Record<string, Buffer>>) {
  return worldOf(NEEDS, ...runs)
}

function worldOf(needs: Needs, ...runs: Array<Record<string, Buffer>>) {
  const root = folder()
  const walks = join(root, 'walks')
  mkdirSync(walks)
  writeFileSync(join(walks, 'canvas.json'), NOW)
  writeFileSync(join(walks, 'memory.json'), walkText('memory', ['One']))
  writeFileSync(join(walks, 'ask.json'), walkText('ask', []))
  const dirs = runs.map((packs, i) => {
    const dir = join(root, `run-${runs.length - i}`)
    mkdirSync(dir)
    for (const [name, data] of Object.entries(packs)) writeFileSync(join(dir, name), data)
    return dir
  })
  const out = join(root, 'out')
  const said: string[] = []
  const summary = join(root, 'summary.md')
  const code = tool().newestFit({ out, runs: dirs, walks, needs, summary, print: (line) => said.push(line) })
  return { code, said: said.join('\n'), out, taken: existsSync(out) ? readdirSync(out).sort() : [], summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '' }
}

const canvas = (walk: string, words: string, theme: 'dark' | 'light' = 'dark') => packOf({ feature: 'canvas', theme, walk, extra: { name: words } })
const memory = (theme: 'dark' | 'light') => packOf({ feature: 'memory', theme, walk: walkText('memory', ['One']) })

describe('the newest recording that fits', () => {
  it('passes over a newer one of another walk with as many steps, and takes the older one of this walk', () => {
    const fits = canvas(NOW, 'fits')
    const got = world({ 'canvas-dark.pack': canvas(BEFORE, 'newer') }, { 'canvas-dark.pack': fits }, { 'canvas-dark.pack': canvas(NOW, 'older'), 'canvas-light.pack': canvas(NOW, 'older', 'light') })
    expect(got.code).toBe(0)
    expect(got.taken).toEqual(['canvas-dark.pack', 'canvas-light.pack'])
    expect(readFileSync(join(got.out, 'canvas-dark.pack')).equals(fits)).toBe(true)
  })

  it('says which walks had none, by name, with both values where one was recorded from another walk', () => {
    const got = world({ 'canvas-dark.pack': canvas(NOW, 'x'), 'canvas-light.pack': canvas(BEFORE, 'x', 'light'), 'memory-dark.pack': memory('dark') })
    // Neither canvas nor memory is whole, so the case has nothing to look at.
    expect(got.code).toBe(1)
    expect(got.taken).toEqual(['canvas-dark.pack', 'memory-dark.pack'])
    expect(got.said).toMatch(new RegExp(`no recording fits: canvas-light .*${walkValue(NOW)}.*${walkValue(BEFORE)}`))
    expect(got.said).toMatch(/no recording fits: memory-light \(no run holds it\)/)
    expect(got.said).not.toMatch(/ask/)
    expect(got.said).toMatch(/2 of 4/)
  })

  it('takes no pack that stands under another name, or is no pack', () => {
    const got = world({ 'canvas-light.pack': canvas(NOW, 'x', 'dark'), 'memory-dark.pack': Buffer.from('not a pack'), 'memory-light.pack': memory('light') })
    expect(got.taken).toEqual(['memory-light.pack'])
    expect(got.said).toMatch(/no recording fits: canvas-light .*holds the pack of canvas dark/)
    expect(got.said).toMatch(/no recording fits: memory-dark .*not a guide pack/)
  })

  it('ends red where nothing fits any walk, and with no run at all', () => {
    expect(world({ 'canvas-dark.pack': canvas(BEFORE, 'x') }).code).toBe(1)
    expect(world().code).toBe(1)
  })
})

describe('the choice between a red job and a page without pictures', () => {
  const both = (walk: string) => ({ 'canvas-dark.pack': canvas(walk, 'x'), 'canvas-light.pack': canvas(walk, 'x', 'light') })
  const memories = () => ({ 'memory-dark.pack': memory('dark'), 'memory-light.pack': memory('light') })

  it('goes on where each case has a walk to look at, and names the walks without one in the summary', () => {
    const got = world(both(NOW))
    expect(got.code).toBe(0)
    expect(got.summary).toMatch(/- memory-dark \(no run holds it\)/)
    expect(got.summary).toMatch(/- memory-light \(no run holds it\)/)
    expect(got.summary).not.toMatch(/- canvas/)
  })

  it('goes on where the case is met by its second walk, whatever the first lacks', () => {
    const got = world(memories())
    expect(got.code).toBe(0)
    expect(got.said).not.toMatch(/cannot run/)
  })

  it.each<[string, Array<Record<string, Buffer>>, Needs]>([
    ['none of its walks has a recording', [both(BEFORE)], NEEDS],
    ['its walk has a recording in one theme only', [{ 'canvas-dark.pack': canvas(NOW, 'x') }], NEEDS],
    ['its walk has fewer steps than the case takes', [both(NOW)], { opens: [['canvas', 3]] }],
  ])('is red where %s, and says which and how to record it', (_what, runs, needs) => {
    const got = worldOf(needs, ...runs)
    expect(got.code).toBe(1)
    const line = got.said.split('\n').find((l) => l.includes('cannot run'))!
    expect(line).toContain('"opens"')
    expect(line).toContain('canvas')
    expect(line).toContain('push this commit to a branch guide-walks/all')
    expect(got.summary).toContain(line)
  })
})

describe('the runs recordings are taken from', () => {
  const run = (id: number, at: string, repository: string | null) => ({ id, created_at: at, head_repository: repository === null ? null : { full_name: repository } })

  it('are this repository’s own, newest first', () => {
    const answer = {
      workflow_runs: [
        run(1, '2026-12-01T00:00:00Z', 'owner/app'), run(2, '2026-12-03T00:00:00Z', 'someone/app'),
        run(3, '2026-12-04T00:00:00Z', 'owner/app'), run(4, '2026-12-05T00:00:00Z', null), run(5, '2026-12-02T00:00:00Z', 'owner/app'),
      ],
    }
    expect(tool().ownRuns(answer, 'owner/app')).toEqual([3, 5, 1])
  })

  it('are none where the answer lists none', () => {
    expect(tool().ownRuns({}, 'owner/app')).toEqual([])
    expect(tool().ownRuns({ workflow_runs: [] }, 'owner/app')).toEqual([])
  })
})

describe('the walks the guide page check looks at', () => {
  const REPO = resolve(__dirname, '..', '..', '..')
  const LIST = 'tests/e2e/guide-page-walks.json'
  const needs = () => JSON.parse(readFileSync(join(REPO, LIST), 'utf8')) as Needs

  it('stand with the check, so a change of them does not ask for a new recording of the app', () => {
    const { madeOf } = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'made-of.cjs'))('./made-of.cjs') as { madeOf: (file: string) => boolean }
    expect(existsSync(join(REPO, LIST))).toBe(true)
    expect(madeOf(LIST)).toBe(false)
  })

  it('are walks of this tree with the steps each case takes, so each case can be met', () => {
    const cases = Object.entries(needs()).filter(([k]) => k !== '$comment')
    expect(cases.length).toBeGreaterThan(0)
    for (const [name, choices] of cases) {
      expect(choices.length, name).toBeGreaterThan(0)
      for (const [walk, step] of choices) {
        const file = JSON.parse(readFileSync(join(REPO, 'src', 'shared', 'guide', 'walks', `${walk}.json`), 'utf8')) as { steps: unknown[] }
        expect(file.steps.length, `${name}: ${walk}`).toBeGreaterThanOrEqual(step)
      }
    }
  })

  it('are the ones the check itself takes: it picks from this list and names no walk of its own for it', () => {
    const spec = readFileSync(join(REPO, 'tests', 'e2e', 'guide-page.spec.ts'), 'utf8')
    expect(spec).toContain('guide-page-walks.json')
    expect(spec).not.toMatch(/pick\(\[/)
    for (const name of Object.keys(needs()).filter((k) => k !== '$comment')) expect(spec, name).toContain(`pick(NEEDS.${name})`)
  })

  it('are all it needs pictures of: any other feature it opens is taken from those this build draws', () => {
    const spec = readFileSync(join(REPO, 'tests', 'e2e', 'guide-page.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
    // What each call that opens a feature is given: a name written out, or a constant of the check.
    const opened = [...spec.matchAll(/(?:openFeature|midStep)\(([^,():]+)[,)]/g)].map((m) => m[1])
    // The one written out: its case presses the feature's button, which a feature without pictures has too.
    expect(opened.filter((a) => a.startsWith("'"))).toEqual(["'command-buttons'"])
    const constants = [...new Set(opened.filter((a) => !a.startsWith("'")))]
    expect(constants.length).toBeGreaterThan(0)
    // From the list, from the features that have pictures, or the one that is there to show a feature without.
    const allowed = /^(?:pick\(NEEDS\.\w+\)$|\[\.\.\.pictured\]|GUIDE_NAMES\.find\(\(n\) => !pictured\.has\(n\)\)$)/
    for (const constant of constants) {
      const sources = [...spec.matchAll(new RegExp(`const (?:\\[${constant}\\b[^\\]]*\\]|${constant}) = (.+)`, 'g'))].map((m) => m[1])
      expect(sources.length, constant).toBeGreaterThan(0)
      for (const source of sources) expect(source, constant).toMatch(allowed)
    }
  })
})
