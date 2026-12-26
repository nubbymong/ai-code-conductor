/**
 * [host] Which recorded pictures the guide-page check builds with
 * (scripts/guide-walks/newest-fit.cjs): of each walk and theme the newest pack
 * that was recorded from the walk file of this tree, never one of another walk
 * with the same number of steps, and it names the walks that have none.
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
const tool = () => req('./newest-fit.cjs') as { newestFit: (of: { out: string; runs: string[]; walks: string; print: (line: string) => void }) => number }

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'guide-fit-')); made.push(d); return d }

const NOW = walkText('canvas', ['One', 'Two'])
const BEFORE = walkText('canvas', ['One', 'The same number of steps'])

/** A walks folder (canvas, memory, and one with no steps yet) and runs, newest first. */
function world(...runs: Array<Record<string, Buffer>>) {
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
  const code = tool().newestFit({ out, runs: dirs, walks, print: (line) => said.push(line) })
  return { code, said: said.join('\n'), out, taken: existsSync(out) ? readdirSync(out).sort() : [] }
}

const canvas = (walk: string, words: string, theme: 'dark' | 'light' = 'dark') => packOf({ feature: 'canvas', theme, walk, extra: { name: words } })
const memory = (theme: 'dark' | 'light') => packOf({ feature: 'memory', theme, walk: walkText('memory', ['One']) })

describe('the newest recording that fits', () => {
  it('passes over a newer one of another walk with as many steps, and takes the older one of this walk', () => {
    const fits = canvas(NOW, 'fits')
    const got = world({ 'canvas-dark.pack': canvas(BEFORE, 'newer') }, { 'canvas-dark.pack': fits }, { 'canvas-dark.pack': canvas(NOW, 'older') })
    expect(got.code).toBe(0)
    expect(got.taken).toEqual(['canvas-dark.pack'])
    expect(readFileSync(join(got.out, 'canvas-dark.pack')).equals(fits)).toBe(true)
  })

  it('says which walks had none, by name, with both values where one was recorded from another walk', () => {
    const got = world({ 'canvas-dark.pack': canvas(NOW, 'x'), 'canvas-light.pack': canvas(BEFORE, 'x', 'light'), 'memory-dark.pack': memory('dark') })
    expect(got.code).toBe(0)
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
