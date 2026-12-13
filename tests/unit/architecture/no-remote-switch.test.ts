// No remote sessions switch (2.1.3-beta.38, the remote cutover, ADR-045).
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
// src/shared/remote-machines.ts.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const KEY = 'remoteSessionsThroughHelper'
const CONSTANT = 'REMOTE_SESSIONS_SETTING'
const DECLARED_IN = 'src/shared/remote-machines.ts'
const DECLARATION = `export const ${CONSTANT} = '${KEY}'`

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
      if (new RegExp(`\\b${CONSTANT}\\b`).test(text)) reads.push(`${f.rel}: ${CONSTANT}`)
    }
    expect(reads).toEqual([])
  })

  it('the declaration is still there, once, for the record', () => {
    const declared = files.find((f) => f.rel === DECLARED_IN)!
    expect(declared.text.split(DECLARATION).length - 1).toBe(1)
  })
})
