// One rule gives every terminal its width (#848, 2.1.3-beta.43, MEM43 PR 4):
// src/renderer/components/terminal/terminalSize.ts.
//
// Before it the window had several senders of a session's size (the view's own
// first fit, its resize observer, the replay at a holder's size, two rows-only
// nudges, the restore run's handed-over size), a FitAddon fitted from three
// places and a second store of the sizes sent. A tab could be told a width no
// pane had. A new sender would start that drift again, so any is a failure.
//
// WHAT IS READ: every .ts and .tsx file under src/renderer, with its comments
// taken out.
//
// WHAT COUNTS: a call of pty.resize (optional chaining too); a call of fit()
// (a FitAddon's: a property or a variable named `fit` that is not called does
// not count); a name a second store of sizes would go by.
//
// SetupDialog fits its own terminal, which has no tab, and is the one other
// file that may call fit().
//
// Reads source files only; nothing is started.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const RENDERER = join(ROOT, 'src', 'renderer')
const THE_RULE = 'src/renderer/components/terminal/terminalSize.ts'
const SETUP = 'src/renderer/components/SetupDialog.tsx'

const SENDS = /\bpty\s*\??\.\s*resize\s*(?:\?\.\s*)?\(/
const FITS = /\.fit\s*(?:\?\.\s*)?\(\s*\)/
const KEEPS = /\b(?:lastSent(?:Cols|Rows|Size)|shownSizes|shownSizeListeners|onShownSize|noteShownSize|lastShownSize)\b|new\s+Map\s*<[^>]*\{\s*cols\b/

/** The text with its comments out: block comments, and line comments that
 *  start a line or follow a space (a `//` inside a string such as a URL has no
 *  space before it). */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/.*$/gm, '$1')
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...sourceFiles(p))
    else if (e.isFile() && /\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}

const repoPath = (abs: string): string => relative(ROOT, abs).split(sep).join('/')

describe('one rule gives every terminal its size', () => {
  const files = sourceFiles(RENDERER)
  const read = (re: RegExp): string[] => files.filter((f) => re.test(code(readFileSync(f, 'utf-8')))).map(repoPath).sort()

  it('reads the renderer\'s source (the terminal view and the setup dialog are among it)', () => {
    const names = files.map(repoPath)
    expect(names.length).toBeGreaterThan(200)
    expect(names).toContain('src/renderer/components/TerminalView.tsx')
    expect(names).toContain(SETUP)
  })

  it('a session\'s size is sent in one file of the window', () => {
    expect(read(SENDS)).toEqual([THE_RULE])
  })

  it('a FitAddon is fitted by that file, and by the setup dialog for its own terminal', () => {
    expect(read(FITS)).toEqual([SETUP, THE_RULE])
  })

  it('no other file of the window keeps a terminal\'s size', () => {
    expect(read(KEEPS).filter((f) => f !== THE_RULE)).toEqual([])
  })

  it('the terminal view observes no size of its own', () => {
    const view = code(readFileSync(join(RENDERER, 'components', 'TerminalView.tsx'), 'utf-8'))
    expect(/\bResizeObserver\b/.test(view)).toBe(false)
  })

  it('the finders see what they look for and nothing else', () => {
    expect(SENDS.test('window.electronAPI.pty.resize(a, b, c)')).toBe(true)
    expect(SENDS.test('window.electronAPI.pty?.resize?.(a, b, c)')).toBe(true)
    expect(SENDS.test('term.resize(b, c)')).toBe(false)
    expect(FITS.test('fitAddon.fit()')).toBe(true)
    expect(FITS.test('entry.fitAddon.fit?.()')).toBe(true)
    expect(FITS.test('prev.fit === next.fit')).toBe(false)
    expect(FITS.test('fit={fit.fit}')).toBe(false)
    expect(KEEPS.test('let lastSentCols: number | null = null')).toBe(true)
    expect(KEEPS.test('const sizes = new Map<string, { cols: number; rows: number }>()')).toBe(true)
    expect(KEEPS.test('const xs = new Map<string, number>()')).toBe(false)
    expect(KEEPS.test('let lastSent: string | null = null')).toBe(false)
    expect(code('// window.electronAPI.pty.resize(x)\nconst url = "https://x"')).toBe('\nconst url = "https://x"')
  })
})
