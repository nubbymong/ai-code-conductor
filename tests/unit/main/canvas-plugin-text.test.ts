/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D45): the Agent Canvas plugin's text is built in one pure file (canvas/canvas-plugin-text.ts)
 * from one value, how a page is given to the canvas: a path of a file the app can read ('path', this computer), or the page's own
 * text ('text', a session on another machine, whose files the app cannot read). The app's own plugin folder is made of the 'path'
 * text (pinned below by the SHA-256 of each file); the 'text' form differs only in the
 * passages that say how a page is given.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'crypto'
import {
  PLUGIN_FILE_RELS, PLUGIN_FLAT_NAMES, PLUGIN_TREE, pluginFileTexts, pluginFlatFiles,
} from '../../../src/main/canvas/canvas-plugin-text'
import { SESSION_FILE_NAME_RE } from '../../../src/main/remote-helper/session-files'

const sha = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex')

/** The SHA-256 of each file's text (beta.41's, when the text moved, but for what was changed on purpose since); the manifest's is that of
 *  version 1.5.2 (PARI42 PR 8: the form for a session on another machine no longer tells it to render a built site; NAME45:
 *  the three texts that named the app by a former name say "the app" or need no name, and agent-canvas says "the app" where it
 *  had the older letters). */
const PATH_HASHES: Record<string, string> = {
  '.claude-plugin/plugin.json': '6943ffbc066e3dff8ebea297f3c4ccc153f7251297418c32a6c481df64845be9',
  'skills/agent-canvas/SKILL.md': '9cc4dbda01b7facf610576a28028437e3350e5582e654c86399411b08e620bc8',
  'skills/canvas-plan/SKILL.md': '880c66af645b0b954e7c912320ca3d51e9a3e1d1f3b71593d2b6482ac0f164fc',
  'skills/conductor-vision/SKILL.md': '133c55bcdb91cffee3889af7640adbbeb3db29d63045c044225b47006213b845',
}

describe('the plugin\'s files: one list, one builder', () => {
  it('the list is the four files, and both forms build exactly those, in that order', () => {
    expect(PLUGIN_FILE_RELS).toEqual(Object.keys(PATH_HASHES))
    for (const page of ['path', 'text'] as const) expect(pluginFileTexts(page).map(([rel]) => rel), page).toEqual([...PLUGIN_FILE_RELS])
  })

  it('the form with a path is, byte for byte, what is pinned here', () => {
    for (const [rel, text] of pluginFileTexts('path')) expect(sha(text), rel).toBe(PATH_HASHES[rel])
  })

  it('the form with the page\'s text differs from it only in the two skills that say how a page is given', () => {
    const path = new Map(pluginFileTexts('path'))
    const text = new Map(pluginFileTexts('text'))
    expect(text.get('.claude-plugin/plugin.json')).toBe(path.get('.claude-plugin/plugin.json'))
    expect(text.get('skills/conductor-vision/SKILL.md')).toBe(path.get('skills/conductor-vision/SKILL.md'))
    expect(text.get('skills/agent-canvas/SKILL.md')).not.toBe(path.get('skills/agent-canvas/SKILL.md'))
    expect(text.get('skills/canvas-plan/SKILL.md')).not.toBe(path.get('skills/canvas-plan/SKILL.md'))
  })

  it('the form with the page\'s text never tells the agent to write a file or pass a path, and every render it shows sends the page in html', () => {
    for (const rel of ['skills/agent-canvas/SKILL.md', 'skills/canvas-plan/SKILL.md']) {
      const body = String(new Map(pluginFileTexts('text')).get(rel))
      expect(body, rel).not.toMatch(/htmlPath: "/)
      expect(body, rel).not.toMatch(/\.ccc-canvas\//)
      expect(body, rel).not.toMatch(/render BY PATH|render by path|Write the file/i)
      // A page of a design or a plan; a built site's render (mode uat) names a folder of the app's, and is not a page.
      const renders = (body.match(/canvas_render \{[^}]*\}/g) ?? []).filter((r) => /mode: "(design|plan)"/.test(r))
      expect(renders.length, rel).toBeGreaterThan(0)
      for (const r of renders) expect(r, rel).toContain('html: "')
    }
    // The form with a path is as it was: it still says so.
    expect(String(new Map(pluginFileTexts('path')).get('skills/agent-canvas/SKILL.md'))).toContain('htmlPath: "<absolute path>"')
  })
})

describe('the built site (mode uat) in each form (PARI42 PR 8)', () => {
  const skill = (page: 'path' | 'text'): string => String(new Map(pluginFileTexts(page)).get('skills/agent-canvas/SKILL.md'))

  it('the form with the page\'s text says it is not available to a session on another machine yet, and asks for the page as html', () => {
    const text = skill('text')
    expect(text).toContain('Not available to a session on another machine yet')
    expect(text).toContain('Send the page itself as `html`')
    // Nothing tells it to call the refused mode, or to move a build and try again.
    expect(text.match(/canvas_render \{[^}]*mode: "uat"[^}]*\}/g)).toBeNull()
    expect(text).not.toMatch(/distRoot|move the build and retry/)
    expect(text).toContain('## How a decision reaches you')
  })

  it('the form with a path still renders a built site as it did', () => {
    expect(skill('path')).toContain('canvas_render { mode: "uat", distRoot: "<absolute dist path>"')
  })
})

describe('the flat names a session\'s files go by', () => {
  it('one plain name for each file, in the list\'s order, none given twice', () => {
    expect(PLUGIN_FLAT_NAMES).toHaveLength(PLUGIN_FILE_RELS.length)
    expect(new Set(PLUGIN_FLAT_NAMES).size).toBe(PLUGIN_FLAT_NAMES.length)
    for (const n of PLUGIN_FLAT_NAMES) expect(SESSION_FILE_NAME_RE.test(n), n).toBe(true)
    expect(PLUGIN_TREE.map(([flat, rel]) => [flat, rel])).toEqual(PLUGIN_FLAT_NAMES.map((n, i) => [n, PLUGIN_FILE_RELS[i]]))
  })

  it('each name says its file: the manifest, and a skill by its folder', () => {
    for (const [flat, rel] of PLUGIN_TREE) {
      if (rel.endsWith('plugin.json')) expect(flat).toBe('plugin.json')
      else expect(flat).toBe(`sk-${({ 'agent-canvas': 'canvas', 'canvas-plan': 'plan', 'conductor-vision': 'vision' } as Record<string, string>)[rel.split('/')[1]]}.md`)
    }
  })

  it('pluginFlatFiles is the page-as-text form under those names; four files, a whole upload well inside the limits', () => {
    const files = pluginFlatFiles('text')
    expect(files.map((f) => f.name)).toEqual([...PLUGIN_FLAT_NAMES])
    expect(files.map((f) => f.content)).toEqual(pluginFileTexts('text').map(([, t]) => t))
    // Two more files are the settings and the tools' own, and a session takes eight; four megabytes in all.
    expect(files.length + 2).toBeLessThanOrEqual(8)
    expect(files.reduce((n, f) => n + Buffer.byteLength(f.content), 0)).toBeLessThan(1024 * 1024)
  })
})
