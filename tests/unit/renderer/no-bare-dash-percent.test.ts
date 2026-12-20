// PARI42 PR 2: a limit that has no figure says Not read or draws the waiting
// look; it never draws a bare "--%" (the meter used to, for a window past its
// reset or not yet read). This looks through the renderer's own code for the
// text. A comment may name it; a string, or text in markup, may not.
import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

const RENDERER = path.resolve(__dirname, '../../../src/renderer')
const NOT_CODE = /^\s*(\/\/|\/\*|\*)/

/** The lines of \`source\` that hold the text \`--%\` outside a comment line. */
export function dashPercentLines(source: string): number[] {
  const out: number[] = []
  source.split(/\r?\n/).forEach((line, i) => { if (line.includes('--%') && !NOT_CODE.test(line)) out.push(i + 1) })
  return out
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'assets' || e.name === 'node_modules') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...sourceFiles(p))
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
  }
  return out
}

describe('no meter draws a bare --%', () => {
  it('the scan finds one in made-up source (its control), and not in a comment', () => {
    expect(dashPercentLines('const a = 1\n<span>--%</span>\n')).toEqual([2])
    expect(dashPercentLines("const t = '--%'\n")).toEqual([1])
    expect(dashPercentLines('  // never "--%" for ever\n  * a "--%" in a doc comment\n')).toEqual([])
  })

  it('finds none in the renderer', () => {
    const found: string[] = []
    for (const file of sourceFiles(RENDERER)) {
      const lines = dashPercentLines(fs.readFileSync(file, 'utf8'))
      if (lines.length > 0) found.push(`${path.relative(RENDERER, file)}:${lines.join(',')}`)
    }
    expect(found).toEqual([])
  })
})
