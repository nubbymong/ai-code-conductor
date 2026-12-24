/**
 * 2.1.3-beta.42 (lane REACH41, PR 7): the words that were renamed stay renamed.
 *
 * The approved "Machine setup and Left running" v1 names the group of sessions left running Left running (it was Remote Resumable), and
 * the owner's answer to the plan's question 2 (its default) says a machine that does not answer reads Unreachable on the Machines page
 * too (it read Not reachable there, and Unreachable in the tab and the title bar). One word means one thing in every place that says it,
 * so a string of the app's, of Ask Conductor's own copy of the machine words, or of the user guide or the README that says either old
 * word fails here. Comments do not count (a comment may say what a word used to be), and old changelog entries stay as they were
 * written: src/renderer/changelog.ts is the one file left out, because it is the record of what each release said.
 *
 * Mutants this must catch: Remote Resumable (any case) in a string of any file under src; Not reachable in a string of any file under
 * src (the main process, the renderer, Ask Conductor's mjs); either in docs/USER_GUIDE.md or README.md.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { changelog } from '../../../src/renderer/changelog'

const ROOT = path.resolve(__dirname, '..', '..', '..')
const SRC = path.join(ROOT, 'src')
/** The record of what each release said: its old entries keep the words they were written in. */
const LEFT_OUT = new Set([path.join('src', 'renderer', 'changelog.ts')])
const CODE = /\.(ts|tsx|mjs|js|cjs)$/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (CODE.test(name)) out.push(full)
  }
  return out
}

/**
 * A source file with its comments left out, the rest as it is (its strings, its template text and its JSX text, which is what a user
 * reads). A small reader of quotes (single, double and backtick, with their escapes), line comments and block comments: a comment mark
 * inside a string is part of the string (a link), a quote cannot run over a line, so a stray apostrophe in a regular expression or in
 * JSX text cannot swallow the rest of the file, and a backtick string may.
 */
function withoutComments(source: string): string {
  let out = ''
  let i = 0
  const n = source.length
  while (i < n) {
    const c = source[i]
    const d = source[i + 1]
    if (c === '/' && d === '/') { while (i < n && source[i] !== '\n') i++; continue }
    if (c === '/' && d === '*') { const end = source.indexOf('*/', i + 2); i = end < 0 ? n : end + 2; out += ' '; continue }
    if (c === '\'' || c === '"' || c === '`') {
      let j = i + 1
      while (j < n) {
        const x = source[j]
        if (x === '\\') { j += 2; continue }
        if (x === c) break
        if (x === '\n' && c !== '`') break
        j++
      }
      out += source.slice(i, j + 1)
      i = j + 1
      continue
    }
    out += c
    i++
  }
  return out
}

const OLD_GROUP = /remote resumable/i
const OLD_MACHINE_WORD = /Not reachable/

describe('withoutComments (what the guard reads)', () => {
  it('leaves strings, template text and JSX text, and takes comments out', () => {
    const t = withoutComments(`const a = 'Not reachable' // Not reachable in a comment\n/* Remote Resumable */ const b = "x"`)
    expect(t).toContain("'Not reachable'")
    expect(t).not.toMatch(/in a comment|Remote Resumable/)
    expect(withoutComments('const a = `Remote Resumable ${x}`')).toContain('Remote Resumable')
    expect(withoutComments('<div>Remote Resumable 2</div> // note')).toContain('Remote Resumable 2')
    expect(withoutComments("const url = 'https://example.test/a' // Not reachable")).toContain('https://example.test/a')
    expect(withoutComments("const url = 'https://example.test/a' // Not reachable")).not.toContain('Not reachable')
    expect(OLD_MACHINE_WORD.test(withoutComments("const a = 'it\\'s Not reachable'"))).toBe(true)
  })

  it('a stray apostrophe on a line does not swallow the next line', () => {
    expect(OLD_MACHINE_WORD.test(withoutComments(`const re = /don't/\nconst a = 'Not reachable'`))).toBe(true)
  })
})

describe('Remote Resumable and Not reachable are gone from what a user reads', () => {
  const files = walk(SRC).filter((f) => !LEFT_OUT.has(path.relative(ROOT, f)))

  it('has files to read, and the app\'s main process, its renderer and Ask Conductor\'s copy are among them', () => {
    expect(files.length).toBeGreaterThan(500)
    const rel = files.map((f) => path.relative(ROOT, f).split(path.sep).join('/'))
    expect(rel).toContain('src/renderer/tips-library.ts')
    expect(rel).toContain('src/shared/app-knowledge.ts')
    expect(rel).toContain('src/main/ask-conductor/mod/view.mjs')
    expect(rel).not.toContain('src/renderer/changelog.ts')
  })

  it('nothing a user reads under src says Remote Resumable (strings, template text and JSX text; not comments)', () => {
    const bad: string[] = []
    for (const f of files) {
      const code = withoutComments(fs.readFileSync(f, 'utf8'))
      for (const m of code.matchAll(new RegExp(OLD_GROUP.source, 'gi'))) bad.push(`${path.relative(ROOT, f)}: ${code.slice(Math.max(0, m.index! - 30), m.index! + 50).replace(/\s+/g, ' ')}`)
    }
    expect(bad).toEqual([])
  })

  it('nothing a user reads under src says Not reachable as a machine\'s word', () => {
    const bad: string[] = []
    for (const f of files) {
      const code = withoutComments(fs.readFileSync(f, 'utf8'))
      for (const m of code.matchAll(new RegExp(OLD_MACHINE_WORD.source, 'g'))) bad.push(`${path.relative(ROOT, f)}: ${code.slice(Math.max(0, m.index! - 30), m.index! + 50).replace(/\s+/g, ' ')}`)
    }
    expect(bad).toEqual([])
  })

  it('the user guide and the README say neither', () => {
    for (const rel of ['docs/USER_GUIDE.md', 'README.md']) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8')
      expect(OLD_GROUP.test(text), `${rel} says Remote Resumable`).toBe(false)
      expect(OLD_MACHINE_WORD.test(text), `${rel} says Not reachable`).toBe(false)
    }
  })

  it('the changelog is the one record that keeps the old words, and the entry of this release uses the new ones', () => {
    const source = fs.readFileSync(path.join(SRC, 'renderer', 'changelog.ts'), 'utf8')
    expect(OLD_GROUP.test(source)).toBe(true) // old entries, as written
    expect(source).toContain('Left running')
  })

  it('the entry of this release, which has not shipped, names the old group only in the rename\'s own line and never says Not reachable', () => {
    const entry = changelog.find((e) => e.version === '2.1.3-beta.42')!
    expect(entry).toBeTruthy()
    const text = [entry.highlights ?? '', ...(entry.warnings ?? []), ...entry.changes.map((c) => c.description)].join('\n')
    // The rename's own line says what the group was called: that one mention is the whole allowance.
    const allowed = '(it was Remote Resumable)'
    expect(text.split(allowed).length - 1, 'the rename line says what the group was called, once').toBe(1)
    const rest = text.split(allowed).join('')
    expect(rest.match(new RegExp(OLD_GROUP.source, 'gi')) ?? [], 'Remote Resumable in the entry of this release').toEqual([])
    expect(rest.match(new RegExp(OLD_MACHINE_WORD.source, 'g')) ?? [], 'Not reachable in the entry of this release').toEqual([])
  })
})

describe('the surfaces say the group as it is drawn', () => {
  const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')

  it('the tip of the group is titled Left running, names its statuses and its buttons, and says nothing of a pill, a user name or an age', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.remote-resumable')!
    expect(tip).toBeTruthy()
    const v = tip.variants.primary
    expect(v.title).toBe('Left running')
    for (const must of ['**Left running** section', '**Ready**', '**Checking**', '**Unreachable**', '**Needs Check**', '**Ended**', '**Next try 4 min**', '**Open**', '**Continue**', '**Try now**', '**Shift+F10**', '**Remove**']) expect(v.body, must).toContain(must)
    expect(v.body).not.toMatch(/a pill|how long ago|Resumable/)
    expect(v.focusHint).toContain('Left running')
  })

  it('the tips that tell where a session you left running is say Left running; the Machines tips say Unreachable', () => {
    const body = (id: string): string => { const t = TIPS_LIBRARY.find((x) => x.id === id)!; return Object.values(t.variants).filter(Boolean).map((v) => (v as { body: string }).body).join('\n') }
    const all = TIPS_LIBRARY.map((t) => Object.values(t.variants).filter(Boolean).map((v) => (v as { body: string }).body).join('\n')).join('\n')
    expect(all).toContain('**Left running** section at the foot of the Running tab')
    expect(all).toContain('the session in Left running may not be reachable again')
    expect(all).toContain('**All**, **Reachable**, **Needs Check** and **Unreachable** choose which machines are listed')
    expect(all).toContain('or that it is **Unreachable**')
    expect(all).toContain('while a tab is open on it or a session you left running waits for it')
    expect(body('tip.remote-resumable')).toContain('Left running')
  })

  it('the training steps say Unreachable, and the title bar\'s lost machine is also the one a left-running card waits for', () => {
    const t = read('src/renderer/training-steps.ts')
    expect(t).toContain('**All**, **Reachable**, **Needs Check** and **Unreachable**, each with its count')
    expect(t).toContain('or that it is **Unreachable**')
    expect(t).toContain('while a tab is open on it or a session you left running waits for it')
  })

  it('the showcase page, its picture, the What\'s New item and the hover of the badge say Left running', () => {
    expect(read('src/renderer/onboarding/showcase-pages.ts')).toContain("em: 'Left running'")
    expect(read('src/renderer/onboarding/showcase-pages.ts')).toContain('its name, its machine and one status')
    expect(read('src/renderer/onboarding/ShowcaseVignette.tsx')).toContain('Left running 2')
    expect(read('src/renderer/onboarding/WhatsNewV2Step.tsx')).toContain("title: 'Left running.'")
    expect(read('src/renderer/components/sidebar/Badges.tsx')).toContain('resume from Left running, at the foot of the Running tab')
  })

  it('the user guide and the README describe the group as it is drawn', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('Sessions you left running (the Left running section)')
    for (const must of ['*Ready*', '*Checking*', '*Unreachable*', '*Needs Check*', '*Ended*', 'Next try 4 min', 'Open', 'Continue', 'Try now', 'Shift+F10']) expect(g, must).toContain(must)
    expect(g).toContain('**All**,\n**Reachable**, **Needs Check** and **Unreachable** choose which machines')
    expect(g).toContain('a machine that is out while a tab is open on')
    const r = read('README.md')
    expect(r).toContain('**Left running** section docked at the foot of the Running tab')
    expect(r).toContain('Needs Check and Unreachable choose which machines are listed')
  })

  it('the changelog says it in this release\'s entry: Left running, and Unreachable on the Machines page', () => {
    const c = read('src/renderer/changelog.ts')
    const entry = c.slice(c.indexOf("version: '2.1.3-beta.42'"), c.indexOf("version: '2.1.3-beta.41'"))
    expect(entry).toContain('now called Left running (it was Remote Resumable)')
    expect(entry).toContain('Next try 4 min')
    expect(entry).toContain('reads Unreachable on the Machines page')
    expect(entry).not.toMatch(/cards in Remote Resumable|Resumable \(the session/)
  })
})
