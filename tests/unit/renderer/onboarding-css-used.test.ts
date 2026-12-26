/**
 * The onboarding stylesheet styles only what its screens set (2.1.3-beta.45: the pages of the old setup are gone, and
 * their rules went with them). A class in a selector that no screen of the folder puts in a className is left from a
 * page that is not there.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const dir = path.resolve(__dirname, '../../../src/renderer/onboarding')

/** Every class name written into a className in `source`, the ones inside its expressions included. */
function classNames(source: string): string[] {
  const out: string[] = []
  const mark = 'className='
  for (let i = source.indexOf(mark); i >= 0; i = source.indexOf(mark, i + 1)) {
    const at = i + mark.length
    let value = ''
    if (source[at] === '"') value = source.slice(at, source.indexOf('"', at + 1) + 1)
    else if (source[at] === '{') {
      let depth = 0
      let end = at
      for (; end < source.length; end++) {
        if (source[end] === '{') depth++
        else if (source[end] === '}' && --depth === 0) break
      }
      value = source.slice(at, end + 1)
    }
    for (const m of value.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`\\]*)`/g)) out.push(...(m[1] ?? m[2] ?? m[3]).split(/[\s${}]+/).filter(Boolean))
  }
  return out
}

/** Set outside the folder: the wrapper the install commands are also drawn in (BottomBar, Settings). */
const SET_ELSEWHERE = ['install-recipes']

describe('the onboarding stylesheet', () => {
  it('has no rule for a class none of its screens sets', () => {
    const set = new Set(SET_ELSEWHERE)
    for (const file of fs.readdirSync(dir)) {
      if (file.endsWith('.tsx')) for (const name of classNames(fs.readFileSync(path.join(dir, file), 'utf8'))) set.add(name)
    }
    const css = fs.readFileSync(path.join(dir, 'onboarding.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')
    const unset = new Set<string>()
    for (const m of css.matchAll(/([^{}]+)\{/g)) {
      const selectors = m[1].trim()
      if (selectors.startsWith('@')) continue
      for (const c of selectors.matchAll(/\.([A-Za-z_][\w-]*)/g)) if (!set.has(c[1])) unset.add(c[1])
    }
    expect([...unset].sort()).toEqual([])
  })
})
