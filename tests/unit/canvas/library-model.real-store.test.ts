// The Library model against a read-only COPY of the owner's own canvas store.
// LOCAL ONLY: it runs when CCC_CANVAS_REAL_STORE names the copy, and is skipped
// everywhere else (CI never has one). The same numbers are asserted on the
// committed anonymised fixture in library-model.fixture.test.ts; this file is how
// that fixture is shown to say what the real store says.
//
//   CCC_CANVAS_REAL_STORE=<copy of the store folder>   required to run
//   CCC_CANVAS_REAL_ASOF=<ISO time>                    override the as-of moment
//   CCC_CANVAS_REAL_SESSION=<session id>               override the asking session
//   CCC_CANVAS_REAL_OUT=<file outside the repo>        also write the numbers line there
//
// WHAT IT TOUCHES. It reads the copy with readdir and readFile (the store tools'
// readStoreCopy) and nothing else; it never writes, and never opens the live
// store. It FAILS, never skips, for a folder inside this repository or whose
// parent holds a CONFIG folder (the live resources folder has one).
//
// WHAT IT SAYS. Numbers only, on one line: no title, path, name, id or note text
// is read into an assertion message or printed. A number that differs from
// library-model-expected.ts is a FINDING to explain from the data; it is never
// edited there to make this pass.

import { describe, it, expect, beforeAll } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { EXPECTED, AS_OF } from './library-model-expected'
import { allNumbers, askingOfNewest, privacyNumbers, type AllNumbers, type StoreEntry } from './library-model-numbers'
import {
  anonymiseStore,
  asOfView,
  assertSafeSource,
  defaultRepoRoot,
  leakCheck,
  readStoreCopy,
} from '../../../scripts/canvas-store-tools.mjs'

const DIR = process.env.CCC_CANVAS_REAL_STORE
const ASOF = process.env.CCC_CANVAS_REAL_ASOF || AS_OF
const SESSION = process.env.CCC_CANVAS_REAL_SESSION
const OUT = process.env.CCC_CANVAS_REAL_OUT

describe.skipIf(!DIR)('the Library model on a copy of the real store', () => {
  let entries: StoreEntry[] = []
  let unreadable = 0
  let cuts: Record<string, number> = {}
  let numbers: AllNumbers
  let source: ReturnType<typeof readStoreCopy>

  beforeAll(() => {
    source = readStoreCopy(DIR as string, { repoRoot: defaultRepoRoot() })
    const view = asOfView(source, ASOF)
    entries = view.store.canvases as StoreEntry[]
    unreadable = source.unreadable
    cuts = view.cuts
    const asking = askingOfNewest(entries)
    if (SESSION) asking.sessionId = SESSION
    numbers = allNumbers(entries, unreadable, ASOF, asking)
    // One line, numbers only: what the run found, for the report.
    const line = `CANVAS-REAL-STORE-NUMBERS ${JSON.stringify({ asOf: ASOF, cuts, ...numbers })}`
    console.log(line)
    if (OUT) {
      const repo = path.resolve(defaultRepoRoot())
      const rel = path.relative(repo, path.resolve(OUT))
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('CCC_CANVAS_REAL_OUT must be outside the repo')
      fs.writeFileSync(OUT, `${line}\n`)
    }
  })

  it('reads a safe copy: outside the repo, not beside a CONFIG folder', () => {
    expect(() => assertSafeSource(DIR as string, defaultRepoRoot())).not.toThrow()
  })

  it('reads every canvas in the copy', () => {
    expect(entries.length).toBeGreaterThan(0)
    expect(unreadable).toBe(0)
  })

  it('STORE: the raw records count the way the data story says', () => {
    expect(numbers.store).toEqual(EXPECTED.store)
  })

  it('VIEW A: the session at work, the only one running', () => {
    expect(numbers.viewA).toEqual(EXPECTED.viewA)
  })

  it('VIEW B: a new session in the same project and config, nothing running', () => {
    expect(numbers.viewB).toEqual(EXPECTED.viewB)
  })

  it('VIEW C: another session running keeps its unfinished work off the page, and the count is right', () => {
    const p = privacyNumbers(entries, SESSION ? { ...askingOfNewest(entries), sessionId: SESSION } : askingOfNewest(entries), Date.parse(ASOF))
    expect(p.sessions).toBeGreaterThan(0)
    expect(p.leaked).toBe(0)
    expect(p.withheldRight).toBe(p.sessions)
  })

  it('the states of the canvases with no project are stated, not asserted, until they have been seen', () => {
    // EXPECTED.noProjectStates stays null until the numbers were looked at by a
    // person; the line above carries them.
    expect(EXPECTED.noProjectStates).toBeNull()
    expect(Object.values(numbers.noProjectStates.viewA).reduce((a, b) => a + b, 0)).toBe(EXPECTED.store.noProject)
    expect(Object.values(numbers.noProjectStates.viewB).reduce((a, b) => a + b, 0)).toBe(EXPECTED.store.noProject)
  })

  it.skipIf(!!SESSION)('the anonymiser keeps every number the model reads: the same figures on its output', () => {
    // Made in memory only; nothing is written.
    const view = asOfView(source, ASOF)
    const anon = anonymiseStore(JSON.parse(JSON.stringify(view.store)), { asOf: ASOF, random: Math.random })
    const check = leakCheck(view.store, anon)
    // Only the counts of problems may be said, never what leaked.
    expect({ ok: check.ok, problems: check.problems.map((p: { check: string; kind: string; count: number }) => `${p.check}:${p.kind}:${p.count}`) }).toEqual({ ok: true, problems: [] })
    const out = allNumbers(anon.fixture.canvases as StoreEntry[], 0, ASOF, SESSION ? undefined : askingOfNewest(anon.fixture.canvases as StoreEntry[]))
    expect(out.store).toEqual(numbers.store)
    expect(out.viewA).toEqual(numbers.viewA)
    expect(out.viewB).toEqual(numbers.viewB)
    expect(out.noProjectStates).toEqual(numbers.noProjectStates)
  })
})
