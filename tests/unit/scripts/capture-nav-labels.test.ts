/**
 * 2.1.3-beta.42 (WAIT42, review finding): the training screenshot tool finds a
 * page by the rail button's visible name (clickNav matches an aria-label or a
 * title, and a miss stops the run on purpose). Renaming a page, as Logs became
 * Transcripts (#824), broke it with no test red, because no CI job runs the
 * tool. The tool launches the app, so it never runs here: this reads it as
 * text and checks that every page it clicks to is a button the rail names.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

const read = (rel: string): string => readFileSync(resolve(__dirname, '../../..', rel), 'utf8')

const clicked = (src: string): string[] => Array.from(src.matchAll(/clickNav\(\s*window\s*,\s*'([^']+)'\s*\)/g), (m) => m[1])
const railLabels = (src: string): string[] => Array.from(src.matchAll(/^\s*label:\s*'([^']+)'/gm), (m) => m[1])

describe('the training screenshot tool names the rail pages as the rail does', () => {
  const tool = read('scripts/capture-training-screenshots.ts')
  const rail = railLabels(read('src/renderer/components/sidebar/SidebarNav.tsx'))

  it('finds the pages it clicks to, and the rail buttons it is checked against', () => {
    expect(clicked(tool).length).toBeGreaterThanOrEqual(6)
    expect(rail).toEqual(expect.arrayContaining(['Insights', 'Settings']))
  })

  it('every page it clicks to by name is a button of the rail (Transcripts, not the old Logs)', () => {
    const missing = clicked(tool).filter((name) => !rail.some((label) => label === name || label.startsWith(name)))
    expect(missing).toEqual([])
  })

  it('the reader sees a name that is not a rail button', () => {
    const rig = `await clickNav(window, 'Transcripts')\nawait clickNav(window, 'Logs')`
    expect(clicked(rig).filter((name) => !rail.includes(name))).toEqual(['Logs'])
  })
})
