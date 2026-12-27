/**
 * The two style sheets of the set-up and after-update pages style only what is drawn. A class of the pages' own (lk-,
 * setup-) is named by a screen of their folder; any other class is one of the app's own parts drawn inside them.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const renderer = path.resolve(__dirname, '../../../src/renderer')
const setup = path.join(renderer, 'setup')
const SHEETS = ['setup.css', 'look/look.css']

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [fs.readFileSync(path.join(dir, e.name), 'utf8')] : [])
}
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, ' ')
/** Every word of the code under `dir` that could be a class name, comments left out. */
const words = (dir: string) => new Set(sources(dir).flatMap((s) => bare(s).replace(/^\s*\/\/.*$/gm, ' ').split(/[^A-Za-z0-9_-]+/)))
const OWN = /^(lk|setup)-/

describe('the style sheets of the set-up and after-update pages', () => {
  it.each(SHEETS)('%s has no rule for a class none of the screens names', (sheet) => {
    const own = words(setup)
    const app = words(renderer)
    const css = bare(fs.readFileSync(path.join(setup, sheet), 'utf8'))
    const unset = new Set<string>()
    for (const m of css.matchAll(/([^{}]+)\{/g)) {
      const selectors = m[1].trim()
      if (selectors.startsWith('@')) continue
      for (const c of selectors.replace(/\[[^\]]*\]/g, '').matchAll(/\.([A-Za-z_][\w-]*)/g)) if (!(OWN.test(c[1]) ? own : app).has(c[1])) unset.add(c[1])
    }
    expect([...unset].sort()).toEqual([])
  })
})
