/**
 * 2.1.3-beta.43: the checks the start measure holds on a build (tests/e2e/start-measure.spec.ts): its start scripts hold none of the parts
 * that load when first opened, and they and the stylesheets stay under fixed ceilings. A build over one is told what to do.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join, relative, resolve } from 'path'
import { LATE_MARKERS, startFileProblems, type StartFiles } from '../../e2e/helpers/start-files'

const KB = 1024
const files = (over: Partial<StartFiles> = {}): StartFiles => ({ scripts: [], styles: [], scriptBytes: 8000 * KB, styleBytes: 450 * KB, holds: [], ...over })

describe('what the start measure holds on a build', () => {
  it('a build at both ceilings, holding no late part, has no problem', () => {
    expect(startFileProblems(files())).toEqual([])
  })

  it('start scripts over 8,000 KB are named with their size, the ceiling and what to do', () => {
    const said = startFileProblems(files({ scriptBytes: 8000 * KB + 1 }))
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/^the start scripts are 8,001 KB, over the ceiling of 8,000 KB\. /)
    expect(said[0]).toContain('latePanes.tsx')
    expect(said[0]).toContain('START_SCRIPT_CEILING_KB')
  })

  it('start stylesheets over 450 KB are too', () => {
    const said = startFileProblems(files({ styleBytes: 451 * KB }))
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/^the start stylesheets are 451 KB, over the ceiling of 450 KB\. /)
    expect(said[0]).toContain('START_STYLE_CEILING_KB')
  })

  it('a late part in the start scripts is named', () => {
    const said = startFileProblems(files({ holds: ['the canvas pane', 'the drawing library'] }))
    expect(said).toEqual(['the start scripts hold the canvas pane, the drawing library: load it when it is first opened (components/latePanes.tsx), not with the window.'])
  })
})

// The check finds a part in the start scripts by one word of its code, so nothing that loads with the window may write
// that word: a walk file of the Feature Guide that names the pane by that test id loads with the window, and did.
describe('the words the late parts are found by', () => {
  const REPO = resolve(__dirname, '..', '..', '..')
  /** The files of src that write each word: the part's own code, and none for the drawing library's. */
  const OWN: Record<string, string[]> = {
    'the drawing library': [],
    'the canvas pane': ['src/renderer/components/AgentCanvasPane.tsx'],
    'the browser pane': ['src/renderer/components/WebviewPane.tsx'],
  }

  it('stand in no file under src but the part’s own', () => {
    const files = readdirSync(join(REPO, 'src'), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
    const texts = files.map((file) => [relative(REPO, file).replace(/\\/g, '/'), readFileSync(file, 'utf8')] as const)
    const found = Object.fromEntries(Object.entries(LATE_MARKERS).map(([part, word]) => [part, texts.filter(([, text]) => text.includes(word)).map(([file]) => file).sort()]))
    expect(found).toEqual(OWN)
  }, 60000)
})
