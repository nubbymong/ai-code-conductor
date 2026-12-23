/**
 * 2.1.3-beta.39 (SENT39): the list of upstream changes the app is proven to
 * handle (sentinel-handled.ts). Two things are held here:
 *  - the guard: every entry names a proof (a test, the case in it, a record,
 *    the ADR, a CI run) that still exists, so the list cannot rot silently;
 *  - the matcher: a Sentinel finding is of a handled change only when it is
 *    an analysis finding of the entry's assistant whose EVIDENCE is a passage
 *    of one of the entry's lines. The title is never read.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { HANDLED_UPSTREAM, handledBy, type HandledUpstream } from '../../../src/main/sentinel/sentinel-handled'
import { SENTINEL_PROVIDERS, type SentinelFinding } from '../../../src/shared/sentinel-types'

const ROOT = path.resolve(__dirname, '..', '..', '..')

// A file of the tree, read from the repository root. CI checks out the tracked files alone, so a file
// that is there is a tracked one (this suite starts no process, so it is safe to run anywhere).
const exists = (rel: string): boolean => fs.statSync(path.join(ROOT, rel), { throwIfNoEntry: false })?.isFile() === true

/** True when `source` holds a case whose title starts with `title`: an `it(` or `test(` at the start of a
 *  line whose first argument is a string that begins with it. The words in a comment, a skipped or pending
 *  case (it.skip, it.todo, test.skip), a commented-out case and a case table are not a case, and a case
 *  inside a block comment is one commented out: the proof of a handled change must be a case that runs.
 *  A block comment is blanked first, its lines kept, so a case inside one is not read. A `/*` inside a
 *  string is read as the start of a comment, which can make this guard refuse a real proof and, in a
 *  contrived case (the false comment closed by an end mark that sits in a later line comment, right before
 *  a commented-out case), accept one that is not there. A title with a quote or a backslash in its first
 *  words cannot be named here: name the start of it that has none. */
function caseIsTitled(source: string, title: string): boolean {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const code = source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
  return new RegExp(`^[ \\t]*(?:it|test)\\(\\s*['"\`]${escaped}`, 'm').test(code)
}

/** What is wrong with one entry's proof, in words; none when it holds. The
 *  guard below applies it to the real list and, to prove it can fail, to
 *  entries made wrong on purpose. */
function proofProblems(e: HandledUpstream): string[] {
  const out: string[] = []
  if (!exists(e.proof.test)) out.push(`the test file ${e.proof.test} is not in the tree`)
  else if (!caseIsTitled(fs.readFileSync(path.join(ROOT, e.proof.test), 'utf8'), e.proof.case)) out.push(`no case titled "${e.proof.case}" is in ${e.proof.test}`)
  if (e.proof.record !== undefined && !exists(e.proof.record)) out.push(`the record ${e.proof.record} is not in the tree`)
  if (!exists(e.proof.adr)) out.push(`the ADR ${e.proof.adr} is not in the tree`)
  if (e.proof.ci.trim().length === 0) out.push('no CI run is named')
  return out
}

// The upstream lines as Codex's 0.175.0 release notes print them (change
// #65357), and the change-list line with a made-up author's mention.
const HIGHLIGHT = 'Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)'
const CHANGE_LINE = '#65357 Deprecate `--config` and limit it to legacy keys'
const MENTION = '@example-dev'
const ENTRY_ID = 'config-overrides-legacy-keys'
const NOTICE_LINE = '#68347 Warn once per TUI launch about deprecated `-c` overrides'
const NOTICE_ID = 'startup-notice-on-config-overrides'

const analysis = (evidence: string, over: Partial<SentinelFinding> = {}): SentinelFinding => ({
  id: 'codex-update:0.177.4:0123456789ab', kind: 'compat', severity: 'warn', title: 'CLI configuration overrides restrict the keys', evidence,
  badgeText: 'Launch flags stop working.', surface: 1, provider: 'codex', status: 'open', createdAt: 1, ccVersionFrom: '0.177.1', ccVersionTo: '0.177.4', ...over,
})

describe('HANDLED_UPSTREAM: the guard', () => {
  it('the list is frozen and holds the two -c entries', () => {
    expect(Object.isFrozen(HANDLED_UPSTREAM)).toBe(true)
    expect(HANDLED_UPSTREAM.map((e) => e.id)).toEqual([ENTRY_ID, NOTICE_ID])
  })

  it('each entry has a unique id that names no assistant, an assistant the app has, and lines as the release notes print them', () => {
    const ids = HANDLED_UPSTREAM.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const e of HANDLED_UPSTREAM) {
      expect(e.id, e.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      for (const h of SENTINEL_PROVIDERS) expect(e.id.toLowerCase(), e.id).not.toContain(h)
      expect(SENTINEL_PROVIDERS as readonly string[], e.id).toContain(e.harness)
      expect(e.upstream.trim().length, e.id).toBeGreaterThan(0)
      expect(e.lines.length, e.id).toBeGreaterThan(0)
      for (const line of e.lines) {
        expect(line.trim().length, e.id).toBeGreaterThan(0)
        expect([...line].every((c) => c.charCodeAt(0) < 128), `${e.id}: ASCII`).toBe(true)
        expect(line, `${e.id}: no list mark`).not.toMatch(/^\s*(?:[-*+]|#{1,6})\s/)
        expect(line, `${e.id}: no trailing mention`).not.toMatch(/\s@[\w-]+\s*$/)
      }
    }
  })

  it('each entry\'s proof is there: a tracked test holding its case, a tracked record and ADR, a CI run named', () => {
    for (const e of HANDLED_UPSTREAM) expect(proofProblems(e), e.id).toEqual([])
  })

  it('a case is a running case with the title: the words in a comment, a skipped, pending or commented-out case are not one', () => {
    const title = 'every key the app keeps on -c loads'
    const only = (line: string) => `describe('x', () => {\n${line}\n})`
    for (const line of [
      `  it('${title}: \`a command\` exits 0', async () => {})`,
      `  it("${title} on each launch", async () => {})`,
      '  it(`' + title + '`, async () => {})',
      `  test('${title}', () => {})`,
      `\tit(\n    '${title}',\n    async () => {},\n  )`,
      // A block comment that ended before the case is no comment on it.
      `  /* the proof of #65357 */\n  it('${title}', () => {})`,
    ]) expect(caseIsTitled(only(line), title), line).toBe(true)
    for (const line of [
      `  // ${title}: the case that proves it`,
      `  /* ${title} */`,
      `  // it('${title}', async () => {})`,
      `  it.skip('${title}', async () => {})`,
      `  it.todo('${title}')`,
      `  test.skip('${title}', () => {})`,
      `  it('another case', async () => { /* ${title} */ })`,
      `  const CASES = ['${title}']`,
      `  it('${title.slice(0, 9)}', () => {})`,
      // A case inside a block comment, the comment opening at the start of a line, is commented out too.
      `  /*\n  it('${title}', async () => {})\n  */`,
      `/* it('${title}', async () => {}) */`,
      `  /**\n   * it('${title}', () => {})\n   */`,
    ]) expect(caseIsTitled(only(line), title), line).toBe(false)
    // The comment above a deleted case is not the case: the words are there twice, in a comment and in a title that is gone.
    expect(caseIsTitled(`  // 2.1.3: ${title}\n  it('a case that took its place', () => {})`, title)).toBe(false)
    // A title with a regular expression's own characters is read as written.
    expect(caseIsTitled("  it('keeps (a) or [b] on -c? loads', () => {})", 'keeps (a) or [b] on -c? loads')).toBe(true)
    expect(caseIsTitled("  it('keeps a or b on -c loads', () => {})", 'keeps (a) or [b] on -c? loads')).toBe(false)
  })

  it('the guard can fail: a missing case title, test file, record or ADR and an empty CI run are each found', () => {
    const real = HANDLED_UPSTREAM[0]
    expect(proofProblems({ ...real, proof: { ...real.proof, case: 'a case that is not in the file at all' } })).toHaveLength(1)
    expect(proofProblems({ ...real, proof: { ...real.proof, test: 'tests/integration/no-such-test.test.ts' } })).toHaveLength(1)
    expect(proofProblems({ ...real, proof: { ...real.proof, record: 'tests/fixtures/no-such-record.json' } })).toHaveLength(1)
    expect(proofProblems({ ...real, proof: { ...real.proof, adr: 'architecture/decisions/no-such-adr.md' } })).toHaveLength(1)
    expect(proofProblems({ ...real, proof: { ...real.proof, ci: '  ' } })).toHaveLength(1)
  })
})

describe('handledBy: a finding of a change the app is proven to handle', () => {
  it.each([
    ['the highlight line, whole, with its list mark', `- ${HIGHLIGHT}`],
    ['the highlight line without its list mark', HIGHLIGHT],
    ['the same without the change number', HIGHLIGHT.replace(' (#65357)', '')],
    ['its first sentence alone', 'Deprecated `-c` and `--config` and restricted them to legacy configuration keys.'],
    ['its first sentence with the list mark of the line', '- Deprecated `-c` and `--config` and restricted them to legacy configuration keys.'],
    ['its second sentence with the list mark of the line', '* Use dedicated flags or `config.toml` for other settings. (#65357)'],
    // The quote check's own list-mark rule serves both (sentinel-quote.ts, withoutListMark): every mark it knows.
    ['its first sentence with a plus mark', '+ Deprecated `-c` and `--config` and restricted them to legacy configuration keys.'],
    ['its first sentence under a heading mark', '## Deprecated `-c` and `--config` and restricted them to legacy configuration keys.'],
    ['with the backticks dropped', HIGHLIGHT.replace(/`/g, '')],
    ['with typographic quotes around it', `${String.fromCharCode(0x201c)}${HIGHLIGHT}${String.fromCharCode(0x201d)}`],
    ['the change-list line with its list mark and the author\'s mention', `- ${CHANGE_LINE} ${MENTION}`],
    ['the change-list line alone', CHANGE_LINE],
    ['a line stored as the analysis stores it (whitespace collapsed)', `-   ${HIGHLIGHT.replace(/ /g, '  ')}`],
  ])('matches %s', (_why, evidence) => {
    expect(handledBy(analysis(evidence))?.id).toBe(ENTRY_ID)
  })

  // 2.1.3-beta.42 (#845): Codex 0.179.0 warns at startup about the -c keys the app passes, which still load.
  it.each([
    ['the change-list line with its list mark and the author\'s mention', `- ${NOTICE_LINE} ${MENTION}`],
    ['the change-list line alone', NOTICE_LINE],
  ])('matches the startup notice of 0.179.0: %s', (_why, evidence) => {
    expect(handledBy(analysis(evidence))?.id).toBe(NOTICE_ID)
  })

  it('reads the evidence, never the title: an unrelated title with the quote matches', () => {
    expect(handledBy(analysis(HIGHLIGHT, { title: 'The resume flag was renamed' }))?.id).toBe(ENTRY_ID)
  })

  it('a muted or dismissed finding of the same change is matched too (the caller decides what to do with it)', () => {
    expect(handledBy(analysis(HIGHLIGHT, { status: 'muted' }))?.id).toBe(ENTRY_ID)
    expect(handledBy(analysis(HIGHLIGHT, { status: 'dismissed' }))?.id).toBe(ENTRY_ID)
  })

  it.each([
    ['the highlight line plus the next line of the notes', `- ${HIGHLIGHT}\n- ${CHANGE_LINE} ${MENTION}`],
    ['the highlight line plus words that are not in it', `${HIGHLIGHT} It also removes the --sandbox flag.`],
    ['another -c line', '- Removed `windows.sandbox` from the legacy configuration keys.'],
    ['a passage with the list mark that is not in the line', '- Deprecated `-c` and `--config` and removed them for good.'],
    ['a line of another change', '- Added a /plan command to the composer.'],
    ['a short passage that is no whole line', 'legacy keys'],
    ['empty evidence', '   '],
  ])('does not match %s', (_why, evidence) => {
    expect(handledBy(analysis(evidence))).toBeNull()
  })

  it('a matching title with unrelated evidence does not match', () => {
    expect(handledBy(analysis('- Removed `windows.sandbox` from the legacy configuration keys.', { title: 'Deprecated -c and --config and restricted them to legacy configuration keys' }))).toBeNull()
  })

  it('is the entry\'s assistant\'s only: the same text on a Claude Code analysis finding is not matched', () => {
    const claude: SentinelFinding = { ...analysis(HIGHLIGHT), id: 'cc:2.1.251:0123456789ab', provider: undefined, ccVersionTo: '2.1.251' }
    expect(handledBy(claude)).toBeNull()
  })

  it('is for analysis findings only: a check\'s own finding with the same text is not matched', () => {
    expect(handledBy(analysis(HIGHLIGHT, { id: 'codex-version:too-old:0.150.0', severity: 'high' }))).toBeNull()
    expect(handledBy(analysis(HIGHLIGHT, { id: 'minver:tool-floor', provider: undefined }))).toBeNull()
    expect(handledBy(analysis(HIGHLIGHT, { id: 'obs:model:x-1', kind: 'registry-proposal' }))).toBeNull()
  })

  it('a finding with no usable evidence or id is not matched and never throws', () => {
    expect(handledBy({ ...analysis(HIGHLIGHT), evidence: undefined as unknown as string })).toBeNull()
    expect(handledBy({ ...analysis(HIGHLIGHT), id: undefined as unknown as string })).toBeNull()
  })

  it('the trailing mention is set aside only at the very end: a mention in the middle of the quote is not', () => {
    expect(handledBy(analysis(`- ${CHANGE_LINE} ${MENTION} and more`))).toBeNull()
    expect(handledBy(analysis(`- ${CHANGE_LINE}${MENTION}`))).toBeNull()
  })
})
