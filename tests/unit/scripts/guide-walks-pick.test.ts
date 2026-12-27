/**
 * [host] The Feature Guide's walk files are the 32 features of
 * src/shared/guide, one file each, and a recording run is picked from them by
 * a branch's name (scripts/guide-walks/lib/pick.cjs): a name that is not a
 * walk's is refused, so the text of a branch reaches no command.
 *
 * Reads the checkout's own files; starts nothing.
 */
import { describe, it, expect } from 'vitest'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { GUIDE_GROUPS, GUIDE_NAMES, GUIDE_WALKS } from '../../../src/shared/guide'
import { STEP_RULES } from '../../../src/shared/guide/types'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'pick.cjs'))
const { lists, pick, matrix, checksGuide } = req('./pick.cjs') as {
  lists: (dir?: string) => { all: string[]; whole: string[] }
  pick: (ref: unknown, dir?: string) => string[]
  matrix: (walks: string[]) => { include: { shard: string; walks: string }[] }
  checksGuide: (ref: unknown) => boolean
}

describe('the walk files', () => {
  it('there is one file for each of the 32 features and no other', () => {
    const files = readdirSync(join(REPO, 'src', 'shared', 'guide', 'walks')).sort()
    expect(files).toEqual([...GUIDE_NAMES].map((n) => `${n}.json`).sort())
    expect(GUIDE_NAMES).toHaveLength(32)
    expect(Object.keys(GUIDE_WALKS)).toEqual([...GUIDE_NAMES])
  })

  it('each of the 32 has a name, a group, a line, a button and its steps, 4 to 12 of them', () => {
    const groups: string[] = GUIDE_GROUPS.map((g) => g.id)
    for (const key of GUIDE_NAMES) {
      const walk = GUIDE_WALKS[key]
      expect(walk.name, key).toBeTruthy()
      expect(groups, key).toContain(walk.group)
      expect(walk.line, key).toBeTruthy()
      expect(walk.button.label, key).toBeTruthy()
      expect(Object.keys(walk.button.opens), key).toHaveLength(1)
      expect(walk.steps.length, key).toBeGreaterThanOrEqual(STEP_RULES.fewest)
      expect(walk.steps.length, key).toBeLessThanOrEqual(STEP_RULES.most)
    }
  })

  it('the list keeps the features of a group together, in the order of the groups', () => {
    const order: string[] = GUIDE_GROUPS.map((g) => g.id)
    const groups = GUIDE_NAMES.map((n) => order.indexOf(GUIDE_WALKS[n].group))
    expect(groups).toEqual([...groups].sort((a, b) => a - b))
  })
})

describe('how a run shares the walks among its runners', () => {
  it('all 32: eight runners of at most four, and the two machine walks on a ninth of their own', () => {
    const { include } = matrix([...GUIDE_NAMES])
    expect(include.map((r) => r.shard)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', 'machines'])
    expect(include.at(-1)!.walks).toBe('machines,remote-sessions')
    for (const r of include.slice(0, -1)) expect(r.walks.split(',').length).toBeLessThanOrEqual(4)
    expect(include.flatMap((r) => r.walks.split(',')).sort()).toEqual([...GUIDE_NAMES].sort())
  })

  it('one walk takes one runner', () => {
    expect(matrix(['canvas'])).toEqual({ include: [{ shard: '1', walks: 'canvas' }] })
    expect(matrix(['machines'])).toEqual({ include: [{ shard: 'machines', walks: 'machines' }] })
  })
})

describe('which walks a branch name records', () => {
  it('all: every walk, each with its steps', () => {
    expect(pick('guide-walks/all')).toEqual([...GUIDE_NAMES].sort())
    expect(lists().all).toHaveLength(32)
  })

  it('one walk by its name', () => {
    expect(pick('guide-walks/status-line')).toEqual(['status-line'])
  })

  it('guide: no walk at all, only the check of the guide itself, which all runs too', () => {
    expect(pick('guide-walks/guide')).toEqual([])
    expect(matrix([])).toEqual({ include: [] })
    expect(lists().all).not.toContain('guide')
    for (const ref of ['guide-walks/guide', 'guide-walks/all']) expect(checksGuide(ref), ref).toBe(true)
    for (const ref of ['guide-walks/canvas', 'guide-walks/guides', 'main', undefined]) expect(checksGuide(ref), String(ref)).toBe(false)
  })

  it('refuses a whole run while a walk has no steps, so none is left out of one unsaid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'guide-walks-pick-'))
    try {
      writeFileSync(join(dir, 'whole.json'), JSON.stringify({ steps: [{}] }))
      writeFileSync(join(dir, 'bare.json'), JSON.stringify({ steps: [] }))
      expect(() => pick('guide-walks/all', dir)).toThrow('the walk bare has no steps')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('refuses a name that is no walk, a walk with no steps, and a name with anything else in it', () => {
    expect(() => pick('guide-walks/nothing-like-it')).toThrow(/names no walk/)
    const bare = mkdtempSync(join(tmpdir(), 'guide-walks-pick-'))
    writeFileSync(join(bare, 'bare.json'), JSON.stringify({ steps: [] }))
    try {
      expect(() => pick('guide-walks/bare', bare)).toThrow(/no steps yet/)
    } finally {
      rmSync(bare, { recursive: true, force: true })
    }
    for (const ref of ['guide-walks/', 'guide-walks/all;echo', 'guide-walks/$(all)', 'guide-walks/../all', 'guide-walks/a b', 'main', 'refs/heads/guide-walks/all', undefined]) {
      expect(() => pick(ref), String(ref)).toThrow(/branch called/)
    }
  })
})
