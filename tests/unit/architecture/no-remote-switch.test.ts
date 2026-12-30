// No remote sessions switch (2.1.3-beta.38, the remote cutover, ADR-046).
//
// Every remote tab runs through the session helper, with no switch and no
// old path to choose. The switch's settings key, `remoteSessionsThroughHelper`,
// may stay in a settings file an earlier build wrote; nothing in the app reads
// it, so a value saved either way changes nothing (route-cutover.test.ts
// starts a tab with it saved false, saved true and absent, and gets the same
// route).
//
// WHAT IS READ: every source file under src (.ts, .tsx, .js, .cjs, .mjs),
// with its comments taken out, so a note that names the key for the record
// is not a read.
//
// WHAT FAILS: the key's text anywhere in code, or the constant that names it
// (REMOTE_SESSIONS_SETTING) anywhere but its one declaration in
// src/shared/remote-machines.ts and the upgrade migration's reader of old data
// (src/shared/upgrade/old-data.ts, 2.1.3-beta.38), which reads the value an
// earlier beta saved for the log and the tables, and changes no route.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const KEY = 'remoteSessionsThroughHelper'
const CONSTANT = 'REMOTE_SESSIONS_SETTING'
const DECLARED_IN = 'src/shared/remote-machines.ts'
const DECLARATION = `export const ${CONSTANT} = '${KEY}'`
/** The one reader of the old value (for the log and the tables, never a route). */
const OLD_DATA_READER = 'src/shared/upgrade/old-data.ts'

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) sources(p, out)
    else if (/\.(ts|tsx|js|cjs|mjs)$/.test(e.name)) out.push(p)
  }
  return out
}

/** The text with its comments taken out (a string that holds // or /* is
 *  kept: the scan steps over quoted text). */
function code(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; continue }
    if (c === '/' && next === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; continue }
    if (c === '\'' || c === '"' || c === '`') {
      const q = c
      out += c
      i++
      while (i < text.length && text[i] !== q) { if (text[i] === '\\') { out += text[i]; i++ } out += text[i] ?? ''; i++ }
      out += text[i] ?? ''
      i++
      continue
    }
    out += c
    i++
  }
  return out
}

describe('no remote sessions switch', () => {
  const files = sources(resolve(ROOT, 'src')).map((f) => ({ rel: relative(ROOT, f).split(sep).join('/'), text: code(readFileSync(f, 'utf8')) }))

  it('the scan reads the app\'s source', () => {
    expect(files.length).toBeGreaterThan(100)
    expect(files.some((f) => f.rel === DECLARED_IN)).toBe(true)
  })

  it('no file reads the key, or the constant that names it, but its one declaration', () => {
    const reads: string[] = []
    for (const f of files) {
      const text = f.rel === DECLARED_IN ? f.text.replace(DECLARATION, '') : f.text
      if (text.includes(KEY)) reads.push(`${f.rel}: ${KEY}`)
      if (f.rel !== OLD_DATA_READER && new RegExp(`\\b${CONSTANT}\\b`).test(text)) reads.push(`${f.rel}: ${CONSTANT}`)
    }
    expect(reads).toEqual([])
  })

  it('the declaration is still there, once, for the record', () => {
    const declared = files.find((f) => f.rel === DECLARED_IN)!
    expect(declared.text.split(DECLARATION).length - 1).toBe(1)
  })

  it('Settings shows no remote sessions switch', () => {
    const page = readFileSync(resolve(ROOT, 'src/renderer/components/SettingsPage.tsx'), 'utf8')
    expect(page).not.toContain('data-testid="setting-remote-sessions-helper"')
    expect(page).not.toContain('remoteSessionsThroughHelper')
  })
})

// The cutover's fix round (review MAJOR 1, MINOR 5 and 6): the words a user
// reads say what the app does with no switch. A line that names the switch's
// state (on, off, turned off), or a tab that keeps the usual SSH path for a
// reason that goes through the session helper all the same since the
// cutover (a saved sudo password, a machine whose logind gave the Check no
// answer), fails here. "A preview" as a maturity label is not the switch's
// state and is not read here; the history in the changelog is not either.
describe('no surface a user reads names the switch, or a fallback the cutover took away', () => {
  const SURFACES = ['src/shared/app-knowledge.ts', 'src/renderer/tips-library.ts', 'README.md', 'docs/features.md', 'docs/USER_GUIDE.md']
  const STALE = [
    'the remote sessions setting off',
    'turn the preview off',
    'remote sessions through the session helper on (',
    'ssh persistent tabs keep the usual ssh path, where tmux keeps them',
    'the usual ssh path types the saved password',
    'remove the saved sudo password or the post-connect command',
    // The recheck's NIT 1: the picture workaround offered the usual SSH path
    // as a path to choose; only the NOT-YET shapes take it now.
    'a tab on the usual ssh path (one that does not run through the session helper) still takes a picture',
  ]
  const flatText = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8').replace(/\\'/g, '\'').replace(/\s+/g, ' ').toLowerCase()

  it('none of the stale lines is in the Feature Guide, the tips, the README or the user guide', () => {
    const found: string[] = []
    for (const rel of SURFACES) {
      const text = flatText(rel)
      for (const s of STALE) if (text.includes(s)) found.push(`${rel}: ${s}`)
    }
    expect(found).toEqual([])
  })

  it('the remote sessions tip opens the Machines page, not Settings, where the switch stood', () => {
    const tips = readFileSync(resolve(ROOT, 'src/renderer/tips-library.ts'), 'utf8')
    const at = tips.indexOf('id: \'tip.remote-sessions-helper\'')
    const next = tips.indexOf('\n  {', at + 1)
    const tip = tips.slice(at, next < 0 ? undefined : next)
    expect(at).toBeGreaterThan(0)
    expect(tip).toContain('actionTarget: \'machines\'')
    expect(tip).not.toContain('Settings -- General, under Terminal')
  })
})
