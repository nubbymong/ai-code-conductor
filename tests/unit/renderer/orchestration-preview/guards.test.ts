/**
 * What the Advanced Orchestration Preview's folder may and may not do
 * (2.1.3-beta.39). The pane draws mock data and reaches nothing: no network, no
 * storage, no bridge to the main process, no Node. It is the one place three is
 * imported (scene.ts, in a chunk loaded only when the page opens), it has one
 * public name, its stylesheet is tokens only, and the sample project carries a
 * neutral name. Each rule reads the folder's text, so a later round of the
 * preview that breaks one fails here and not in a user's window.
 */
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { accounts, project } from '../../../../src/renderer/components/orchestration-preview/scenario'

const ROOT = resolve(__dirname, '../../../..')
const FOLDER = join(ROOT, 'src/renderer/components/orchestration-preview')
const names = readdirSync(FOLDER)
const codeFiles = names.filter((f) => /\.tsx?$/.test(f))
const cssFiles = names.filter((f) => f.endsWith('.css'))
const read = (file: string) => readFileSync(join(FOLDER, file), 'utf8')
/** A file's code: its block and line comments blanked, so a word in prose is not a call. */
const codeOf = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

/** Every .ts, .tsx and .js file under `dir`. */
function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(path))
    else if (/\.(tsx?|[cm]?js)$/.test(entry.name)) out.push(path)
  }
  return out
}

describe('the pane reaches nothing outside itself', () => {
  const FORBIDDEN: ReadonlyArray<[string, RegExp]> = [
    ['fetch', /\bfetch\b/],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['WebSocket', /\bWebSocket\b/],
    ['EventSource', /\bEventSource\b/],
    ['localStorage', /\blocalStorage\b/],
    ['sessionStorage', /\bsessionStorage\b/],
    ['indexedDB', /\bindexedDB\b/],
    ['electronAPI', /\belectronAPI\b/],
    ['require(', /\brequire\s*\(/],
    ['process.', /\bprocess\./],
  ]
  it('has at least the ten source files to read', () => {
    expect(codeFiles.length).toBeGreaterThanOrEqual(9)
    expect(cssFiles).toEqual(['orchestration-preview.css'])
  })
  for (const [word, pattern] of FORBIDDEN) {
    it(`no file of the folder uses ${word}`, () => {
      expect(codeFiles.filter((f) => pattern.test(codeOf(f)))).toEqual([])
    })
  }
  it('writes no \\u{...} escape, which esbuild does not take in JSX', () => {
    expect([...codeFiles, ...cssFiles].filter((f) => /\\u\{/.test(read(f)))).toEqual([])
  })
})

describe('the stylesheet is tokens only', () => {
  it('has no hex colour, and no rgb, rgba, hsl or hsla colour', () => {
    for (const file of cssFiles) {
      const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
      expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], `${file}: hex colours`).toEqual([])
      expect(css.match(/\b(?:rgba?|hsla?)\(/g) ?? [], `${file}: function colours`).toEqual([])
    }
  })
})

describe('the folder has one public name and takes three in one place', () => {
  it('has no default export and no namespace import', () => {
    expect(codeFiles.filter((f) => /\bexport\s+default\b/.test(codeOf(f)))).toEqual([])
    expect(codeFiles.filter((f) => /\bimport\s+\*\s+as\b/.test(codeOf(f)))).toEqual([])
  })

  it('exports OrchestrationPreview from its pane file and nothing else', () => {
    const exported = [...codeOf('OrchestrationPreview.tsx').matchAll(/\bexport\s+(?:async\s+)?(?:function|const|class|let|var)\s+(\w+)/g)].map((m) => m[1])
    expect(exported).toEqual(['OrchestrationPreview'])
    expect(/\bexport\s*\{/.test(codeOf('OrchestrationPreview.tsx'))).toBe(false)
  })

  it('imports three in scene.ts alone, and in no file of the main process or the preload', () => {
    const THREE = /(?:from|import\s*\(|require\s*\()\s*['"]three(?:\/[^'"]*)?['"]/
    expect(codeFiles.filter((f) => THREE.test(codeOf(f)))).toEqual(['scene.ts'])
    const outside = [...walk(join(ROOT, 'src/main')), ...walk(join(ROOT, 'src/preload'))]
    expect(outside.length).toBeGreaterThan(50)
    expect(outside.filter((f) => THREE.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))).toEqual([])
  })

  it('imports three by name, and nothing of it beyond the scene', () => {
    const scene = codeOf('scene.ts')
    expect(scene).toMatch(/import\s*\{[^}]+\}\s*from\s*'three'/)
  })
})

describe('the sample project has a neutral name', () => {
  it('is exactly Sample project', () => {
    expect(project.name).toBe('Sample project')
  })

  it('draws the project key as KeyMark, defined once beside the other marks', () => {
    expect(codeOf('Icons.tsx')).toMatch(/export function KeyMark\(\)/)
    expect(codeOf('Board.tsx')).toMatch(/import \{[^}]*\bKeyMark\b[^}]*\} from '\.\/Icons'/)
    expect(codeOf('Board.tsx')).toMatch(/<KeyMark \/>/)
  })
})

describe('the pane compares no provider name', () => {
  // The data holds the app's harness ids and the app's parts name them. A branch on one of
  // those ids in the pane's own code would be one more place to touch when a harness is added.
  const ids = [...new Set(Object.values(accounts).map((a) => a.harness)), 'shell']
  const quoted = (id: string) => `['"\`]${id}['"\`]`
  const COMPARED = (id: string) =>
    new RegExp(
      [
        `[!=]==?\\s*${quoted(id)}`,
        `${quoted(id)}\\s*[!=]==?`,
        `\\bcase\\s+${quoted(id)}`,
        `\\?\\?\\s*${quoted(id)}`,
        `\\|\\|\\s*${quoted(id)}`,
        `\\.(?:includes|has|startsWith|endsWith|indexOf)\\(\\s*${quoted(id)}`,
      ].join('|'),
    )
  it('has the harness ids to look for', () => {
    expect(ids.length).toBeGreaterThanOrEqual(3)
  })
  for (const file of codeFiles.filter((f) => f !== 'scenario.ts')) {
    it(`${file} branches on no harness id`, () => {
      expect(ids.filter((id) => COMPARED(id).test(codeOf(file)))).toEqual([])
    })
  }
  it('scenario.ts holds the ids as values and keys, and compares none', () => {
    expect(ids.filter((id) => COMPARED(id).test(codeOf('scenario.ts')))).toEqual([])
  })
})
