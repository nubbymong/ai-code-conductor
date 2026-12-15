// This repository is public: anything pushed is publication (AGENTS.md). The
// work is planned in a private repository, so a tracked file says its subject
// in plain words and names neither that repository nor a ticket filed there.
// This guard holds the line, in three rules:
//
//   1. None from here on. In a code file a line that holds a reference is a
//      comment line, or holds it after a // that no quoted string encloses
//      (1.1), so a test title, a table row, a log line or a string a user could
//      see fails. No line at all of a workflow, a shipped file, an instruction
//      file or a text a user reads holds one (1.2).
//   2. The closed list. The few files that must address the repository to work
//      hold exactly their number of matching lines, each with its reason; so do
//      the frozen files, whose bytes another tracked file pins. A new matching
//      line in any of them fails.
//   3. One ceiling. Every other tracked file together holds no more matching
//      lines than OTHER_LINES_CEILING: the comments that predate this guard,
//      which a later sweep rewrites. Lower it, never raise it, in the change
//      that removes some (as PTY_MANAGER_LINE_CAP in scripts/ci/pr-numbers.mjs
//      only goes down): the rule's title and its failure give the live count,
//      and a ceiling left above it is room a new reference would pass in.
//
// A reference is the repository's name (the second half of PLANNING_REPO,
// written with an underscore or a hyphen, in any case), with or without a
// number; or the word planning followed by a number, as a hash number or as a
// ticket or an issue number. A bare hash number is not one: a public pull
// request or issue number has the same shape, and no pattern tells them apart.
//
// The name is never spelled here: the pattern is built from the PLANNING_REPO
// constant of the upstream watch, and the made-up references the cases below
// test are joined from parts, so this file passes its own rules. The tracked
// files are listed by asking git, as tests/unit/scripts/mjs-eol.test.ts does:
// one git grep, which reads only tracked files, never an ignored or generated
// one.
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { escapeRegExp } from '../../helpers/escape-regexp'
import { PLANNING_REPO } from '../../../scripts/ci/upstream-cli-watch.mjs'

const ROOT = resolve(__dirname, '..', '..', '..')
const SELF = 'tests/unit/scripts/planning-references.test.ts'

/** The repository's name, its two words joined by an underscore or a hyphen. */
const NAME = PLANNING_REPO.split('/')[1].split(/[_-]/).map(escapeRegExp).join('[_-]')
/** The word planning with a number: a hash number, or a ticket or issue number. */
const NUMBERED = ['planning ?#[0-9]+', 'planning (ticket|issue)s? ?#?[0-9]+']
/** One source for git grep (-E -i) and for the cases here: it reads the same in both. */
const SOURCE = [NAME, ...NUMBERED].join('|')
const REFERENCE = new RegExp(SOURCE, 'i')

/** Rule 1.2: no line of these holds a reference (a folder ends with /). */
const NONE_AT_ALL: readonly string[] = [
  '.github/workflows/', 'src/renderer/tips-library.ts', 'src/renderer/training-steps.ts', 'src/shared/app-knowledge.ts',
  'src/renderer/changelog.ts', 'CHANGELOG.md', 'README.md', 'docs/USER_GUIDE.md', 'CONTRIBUTING.md', 'docs/versioning.md',
  '.claude/skills/', 'build/', 'resources/', 'package.json',
]

type Listed = Readonly<Record<string, { lines: number; why: string }>>

/** Rule 2: the files that address the repository on purpose, each at its exact count. */
const CLOSED: Listed = {
  'AGENTS.md': { lines: 1, why: 'says where tickets live, with the link (the paragraph "Where tickets live")' },
  'scripts/ci/upstream-cli-watch.mjs': { lines: 7, why: 'notes a failed watch in that repository: the PLANNING_REPO constant this guard builds its pattern from, the token secret it reads (whose name holds the repository\'s), what that step says, and its log lines' },
  '.github/workflows/upstream-cli-watch.yml': { lines: 5, why: 'passes that token secret to the step that notes a failure there, and its step name and comments say so' },
  'tests/unit/scripts/upstream-cli-watch.test.ts': { lines: 10, why: 'holds the script to the repository and the secret by their names' },
  'tests/unit/scripts/upstream-cli-watch-workflow.test.ts': { lines: 3, why: 'holds the workflow to the secret by its name' },
}

/** Rule 2: the frozen files, never edited, each at its exact count. */
const FROZEN: Listed = {
  'docs/wp1/evidence/ci-matrix.md': { lines: 2, why: 'pinned by its sha256 in tests/wp1/traceability.json, which tests/wp1/binding.ts checks' },
  'docs/wp1/evidence/claude-settings-isolation-2026-09-21.md': { lines: 15, why: 'a dated WP1 evidence record, kept as it was taken' },
  'helper/probes/p19-record.cjs': { lines: 2, why: 'its sha256 is written into the recorded screens under helper/fixtures/screens/' },
  'helper/probes/c7-scenarios.json': { lines: 1, why: 'its sha256 is written into two recorded screens under helper/fixtures/screens/' },
  'helper/probes/h74-scenarios.json': { lines: 1, why: 'its sha256 is written into six recorded screens under helper/fixtures/screens/' },
  'helper/probes/p11-probe.cjs': { lines: 1, why: 'its sha256 is written into ADR-030' },
}

/**
 * Rule 3: the most matching lines every other tracked file may hold together:
 * the count on the merge this guard landed with. It only goes down.
 */
const OTHER_LINES_CEILING = 1870

type Hit = { path: string; line: number; text: string }
type Rules = { closed: Listed; frozen: Listed; noneAtAll: readonly string[]; ceiling: number }
const RULES: Rules = { closed: CLOSED, frozen: FROZEN, noneAtAll: NONE_AT_ALL, ceiling: OTHER_LINES_CEILING }

const CODE_FILE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/
/** A comment's start: a line that opens with //, /* or *. */
const COMMENT_LINE = /^(\/\/|\/\*|\*)/

/**
 * Where a // comment starts on a code line, or -1: the first // outside a
 * quoted string (' " or `, a backslash escaping the next character) that sits at
 * the line's start or after a space. So neither the // of a URL nor a // inside
 * a string starts one, and a string that holds " // " before a reference is
 * still code.
 */
function commentStart(text: string): number {
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '\'' || c === '"' || c === '`') quote = c
    else if (c === '/' && text[i + 1] === '/' && (i === 0 || /\s/.test(text[i - 1]))) return i
  }
  return -1
}

/** Rule 1.1: whether every reference on a code line sits in a comment. */
function inComment(text: string): boolean {
  if (COMMENT_LINE.test(text.trim())) return true
  const from = commentStart(text)
  if (from < 0) return false
  const all = new RegExp(SOURCE, 'gi')
  for (let r = all.exec(text); r; r = all.exec(text)) if (r.index < from) return false
  return true
}

const inNoneAtAll = (path: string, list: readonly string[]): boolean => list.some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p))

/** What the hits say against each rule. */
function judge(hits: readonly Hit[], rules: Rules) {
  const notComment: string[] = []
  const noneAllowed: string[] = []
  const listed: Record<string, number> = {}
  for (const p of [...Object.keys(rules.closed), ...Object.keys(rules.frozen)]) listed[p] = 0
  let others = 0
  for (const h of hits) {
    const where = `${h.path}:${h.line}: ${h.text.trim()}`
    if (h.path in listed) listed[h.path]++
    else if (inNoneAtAll(h.path, rules.noneAtAll)) noneAllowed.push(where)
    else if (CODE_FILE.test(h.path) && !inComment(h.text)) notComment.push(where)
    else others++
  }
  const expected: Record<string, number> = {}
  for (const [p, e] of [...Object.entries(rules.closed), ...Object.entries(rules.frozen)]) expected[p] = e.lines
  return { notComment, noneAllowed, listed, expected, others, overCeiling: others > rules.ceiling }
}

/**
 * Every line of a tracked file that the pattern matches. git grep exits 1 when
 * none does. The pattern goes after -e, so one that starts with a dash is still
 * read as a pattern, never as an option.
 */
function trackedHits(source: string = SOURCE): Hit[] {
  let out: string
  try {
    out = execFileSync('git', ['-C', ROOT, 'grep', '-n', '-I', '-i', '-z', '--no-color', '-E', '-e', source, '--', '.'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  } catch (e) {
    if ((e as { status?: number }).status === 1) return []
    throw e
  }
  return out.split('\n').filter(Boolean).map((row) => {
    const [path, line, ...text] = row.split('\0')
    return { path, line: Number(line), text: text.join('\0') }
  })
}

describe('the private planning repository and its tickets are named in no tracked file, but for the closed list', () => {
  const hits = trackedHits()
  const found = judge(hits, RULES)

  it('git found the closed list\'s lines, each of which the pattern reads as a reference', () => {
    expect(found.listed['scripts/ci/upstream-cli-watch.mjs'], 'git grep found not one line of the upstream watch').toBeGreaterThan(0)
    expect(hits.filter((h) => !REFERENCE.test(h.text)).map((h) => `${h.path}:${h.line}`)).toEqual([])
  })

  it('rule 1.1: in a code file every line that holds a reference is a comment, so no test title, string or log line holds one', () => {
    expect(found.notComment, 'say the subject in plain words instead').toEqual([])
  })

  it('rule 1.2: no line of a workflow, a shipped file, an instruction file or a text a user reads holds one', () => {
    expect(found.noneAllowed, 'say the subject in plain words instead').toEqual([])
  })

  it('rule 2: each file on the closed list, and each frozen file, holds exactly its number of such lines', () => {
    expect(found.listed).toEqual(found.expected)
  })

  it(`rule 3: every other tracked file together holds no more than the ceiling (${found.others} of its ${OTHER_LINES_CEILING})`, () => {
    expect(found.others, `${found.others} lines against the ceiling's ${OTHER_LINES_CEILING}: a new reference is said in plain words instead, and the ceiling is never raised`).toBeLessThanOrEqual(OTHER_LINES_CEILING)
  })

  it('this file names no reference at all', () => {
    expect(hits.filter((h) => h.path === SELF).map((h) => `${h.line}: ${h.text.trim()}`)).toEqual([])
  })
})

describe('the rules, on made-up lines held in memory', () => {
  const words = PLANNING_REPO.split('/')[1].split(/[_-]/)
  const ref = `${words.join('_')}${'#'}12`
  const rules: Rules = {
    closed: { 'closed/one.mjs': { lines: 1, why: 'made up' } },
    frozen: { 'frozen/one.md': { lines: 1, why: 'made up' } },
    noneAtAll: ['.github/workflows/', 'README.md'],
    ceiling: 2,
  }
  const hit = (path: string, text: string, line = 1): Hit => ({ path, line, text })

  it('finds the name with an underscore, with a hyphen and in capitals, with or without a number', () => {
    for (const text of [words.join('_'), words.join('-'), words.join('_').toUpperCase(), `${words.join('-')} #7`, `see ${ref}`]) expect(REFERENCE.test(text), text).toBe(true)
  })

  it('finds the word planning with a hash number, a ticket number or an issue number', () => {
    for (const text of [['planning', '#12'].join(' '), ['planning', '#12'].join(''), ['planning', 'ticket', '12'].join(' '), ['planning', 'issue', '#12'].join(' '), ['Planning', 'tickets', '#12'].join(' ')]) {
      expect(REFERENCE.test(text), text).toBe(true)
    }
  })

  it('leaves a bare hash number and the word planning alone', () => {
    for (const text of ['#12', 'fixed in #12', 'the planning of a release', 'planning ahead', ['planning', 'issues'].join(' ')]) expect(REFERENCE.test(text), text).toBe(false)
  })

  it('rule 1.1: a test title with a reference fails; a comment with one passes and counts for rule 3', () => {
    const title = judge([hit('tests/unit/a.test.ts', `it('reads the row (${ref})', () => {`)], rules)
    expect(title.notComment).toEqual([`tests/unit/a.test.ts:1: it('reads the row (${ref})', () => {`])
    for (const text of [`// the row (${ref})`, ` * the row (${ref})`, `/* the row (${ref}) */`, `const a = 1 // the row (${ref})`]) {
      const c = judge([hit('src/a.ts', text)], rules)
      expect(c.notComment, text).toEqual([])
      expect(c.others, text).toBe(1)
    }
    // A // inside a URL starts no comment; a reference before a real // is still code.
    expect(judge([hit('src/a.ts', `const u = 'https://example.test/${ref}'`)], rules).notComment).toHaveLength(1)
    expect(judge([hit('src/a.ts', `log('${ref}') // a note`)], rules).notComment).toHaveLength(1)
    // Nor does the // of a URL outside any quote, as in JSX text: a comment's // stands first or after a space.
    expect(judge([hit('src/a.tsx', `<a>https://example.test/${ref}</a>`)], rules).notComment).toHaveLength(1)
    // A // inside a quoted string starts no comment either, whatever its quote.
    for (const text of [`const m = "x // ${ref}"`, `const m = 'x // ${ref}'`, `const m = ${'`'}x // ${ref}${'`'}`, `it('reads the row // (${ref})', () => {`]) {
      expect(judge([hit('tests/unit/a.test.ts', text)], rules).notComment, text).toHaveLength(1)
    }
    // A quote inside a string, or an escaped one, does not end it early: the // after the string is a comment.
    for (const text of [`const s = "a 'b'" // the row (${ref})`, `const s = 'it\\'s' // the row (${ref})`, `const s = ${'`'}a "b"${'`'} // the row (${ref})`]) {
      expect(judge([hit('src/a.ts', text)], rules).notComment, text).toEqual([])
    }
    // A line of a file that is not code (a Markdown note) counts for rule 3 alone.
    expect(judge([hit('docs/a.md', `the row (${ref})`)], rules)).toMatchObject({ notComment: [], others: 1 })
  })

  it('rule 1.2: a workflow step name, or any line of a listed file, fails, a comment included', () => {
    const r = judge([hit('.github/workflows/ci.yml', `      - name: Run the check (${ref})`), hit('.github/workflows/ci.yml', `  # the check (${ref})`, 2), hit('README.md', `see ${ref}`)], rules)
    expect(r.noneAllowed).toHaveLength(3)
    expect(r.others).toBe(0)
  })

  it('rule 2: a closed-list or frozen file holds exactly its count, so one line more fails, and so does one fewer', () => {
    const exact = judge([hit('closed/one.mjs', ref), hit('frozen/one.md', ref)], rules)
    expect(exact.listed).toEqual(exact.expected)
    const more = judge([hit('closed/one.mjs', ref), hit('closed/one.mjs', ref, 2), hit('frozen/one.md', ref)], rules)
    expect(more.listed).not.toEqual(more.expected)
    expect(more.others).toBe(0)
    const fewer = judge([hit('closed/one.mjs', ref)], rules)
    expect(fewer.listed).not.toEqual(fewer.expected)
  })

  it('rule 2 comes before rule 1.2: a closed-list file inside a folder rule 1.2 reads counts for its own exact number', () => {
    const watch = '.github/workflows/watch.yml'
    const r = judge([hit(watch, `  # ${ref}`)], { ...rules, closed: { [watch]: { lines: 1, why: 'made up' } } })
    expect(r.listed[watch]).toBe(1)
    expect(r.noneAllowed).toEqual([])
    expect(r.others).toBe(0)
  })

  it('git grep reads a pattern that starts with a dash as a pattern, not as an option', () => {
    expect(() => trackedHits(`--${['no', 'such', 'option'].join('-')}`)).not.toThrow()
  })

  it('rule 3: the ceiling holds, and one line more than it fails', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => hit('docs/a.md', `note ${ref}`, i + 1))
    expect(judge(lines(2), rules).overCeiling).toBe(false)
    expect(judge(lines(3), rules).overCeiling).toBe(true)
  })
})
