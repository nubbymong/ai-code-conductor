/**
 * [host] The Feature Guide's walk files are the 32 features of
 * src/shared/guide, one file each, and a recording run is picked from them by
 * a branch's name (scripts/guide-walks/lib/pick.cjs): a name that is not a
 * walk's is refused, so the text of a branch reaches no command.
 *
 * Reads the checkout's own files; starts nothing.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync } from 'fs'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { GUIDE_GROUPS, GUIDE_NAMES, GUIDE_WALKS, STILL_TO_COME } from '../../../src/shared/guide'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'pick.cjs'))
const { lists, pick } = req('./pick.cjs') as {
  lists: (dir?: string) => { all: string[]; whole: string[] }
  pick: (ref: unknown, dir?: string) => string[]
}

describe('the walk files', () => {
  it('there is one file for each of the 32 features and no other', () => {
    const files = readdirSync(join(REPO, 'src', 'shared', 'guide', 'walks')).sort()
    expect(files).toEqual([...GUIDE_NAMES].map((n) => `${n}.json`).sort())
    expect(GUIDE_NAMES).toHaveLength(32)
    expect(Object.keys(GUIDE_WALKS)).toEqual([...GUIDE_NAMES])
  })

  it('each has a name, a group, a line and a button, and only a feature still to come has no steps', () => {
    const groups: string[] = GUIDE_GROUPS.map((g) => g.id)
    for (const key of GUIDE_NAMES) {
      const walk = GUIDE_WALKS[key]
      expect(walk.name, key).toBeTruthy()
      expect(groups, key).toContain(walk.group)
      expect(walk.line, key).toBeTruthy()
      expect(walk.button.label, key).toBeTruthy()
      expect(Object.keys(walk.button.opens), key).toHaveLength(1)
      expect(walk.steps.length === 0, key).toBe(STILL_TO_COME.includes(key))
    }
  })

  it('the list keeps the features of a group together, in the order of the groups', () => {
    const order: string[] = GUIDE_GROUPS.map((g) => g.id)
    const groups = GUIDE_NAMES.map((n) => order.indexOf(GUIDE_WALKS[n].group))
    expect(groups).toEqual([...groups].sort((a, b) => a - b))
  })
})

describe('which walks a branch name records', () => {
  it('all: every walk that has steps', () => {
    expect(pick('guide-walks/all')).toEqual(GUIDE_NAMES.filter((n) => !STILL_TO_COME.includes(n)).sort())
    expect(lists().all).toHaveLength(32)
  })

  it('one walk by its name', () => {
    expect(pick('guide-walks/status-line')).toEqual(['status-line'])
  })

  it('refuses a name that is no walk, a walk with no steps, and a name with anything else in it', () => {
    expect(() => pick('guide-walks/nothing-like-it')).toThrow(/names no walk/)
    expect(() => pick(`guide-walks/${STILL_TO_COME[0]}`)).toThrow(/no steps yet/)
    for (const ref of ['guide-walks/', 'guide-walks/all;echo', 'guide-walks/$(all)', 'guide-walks/../all', 'guide-walks/a b', 'main', 'refs/heads/guide-walks/all', undefined]) {
      expect(() => pick(ref), String(ref)).toThrow(/branch called/)
    }
  })
})
