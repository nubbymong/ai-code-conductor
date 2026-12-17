// This repository is public: anything pushed is publication (AGENTS.md). The
// work is planned in a private repository, so a tracked file says its subject
// in plain words and names neither that repository nor a ticket filed there.
// This guard holds the line in one rule: no line of a tracked file holds a
// reference, but in the files listed below, each of which holds exactly its
// number of such lines, with its reason:
//
//   - the closed list: the few files that must address the repository to work;
//   - the frozen files, which are left as they are: another tracked file pins
//     their bytes, or the sweep that brought this rule was given no edit to
//     them, so the next change given one rewrites its lines and lowers its
//     count.
//
// So a new matching line anywhere else fails, a comment, a test title, a string,
// a workflow step name and a line of the running log or a decision record
// alike, and a listed file with one line more or one fewer fails too.
//
// A reference is the repository's name (the second half of PLANNING_REPO,
// written with an underscore or a hyphen, in any case), with or without a
// number; or the word planning followed by a number, as a hash number or as a
// ticket or an issue number. A bare hash number is not one: a public pull
// request or issue number has the same shape, and no pattern tells them apart.
//
// The name is never spelled here: the pattern is built from the PLANNING_REPO
// constant of the upstream watch, and the made-up references the cases below
// test are joined from parts, so this file passes its own rule. The tracked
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

type Listed = Readonly<Record<string, { lines: number; why: string }>>

/** The files that address the repository on purpose, each at its exact count. */
const CLOSED: Listed = {
  'AGENTS.md': { lines: 1, why: 'says where tickets live, with the link (the paragraph "Where tickets live")' },
  'scripts/ci/upstream-cli-watch.mjs': { lines: 7, why: 'notes a failed watch in that repository: the PLANNING_REPO constant this guard builds its pattern from, the token secret it reads (whose name holds the repository\'s), what that step says, and its log lines' },
  '.github/workflows/upstream-cli-watch.yml': { lines: 5, why: 'passes that token secret to the step that notes a failure there, and its step name and comments say so' },
  'tests/unit/scripts/upstream-cli-watch.test.ts': { lines: 10, why: 'holds the script to the repository and the secret by their names' },
  'tests/unit/scripts/upstream-cli-watch-workflow.test.ts': { lines: 3, why: 'holds the workflow to the secret by its name' },
}

/** The frozen files, left as they are, each at its exact count. */
const FROZEN: Listed = {
  'docs/wp1/evidence/ci-matrix.md': { lines: 2, why: 'pinned by its sha256 in tests/wp1/traceability.json, which tests/wp1/binding.ts checks' },
  'docs/wp1/evidence/claude-settings-isolation-2026-09-21.md': { lines: 15, why: 'the sweep\'s brief froze it as pinned evidence, but no tracked file records its hash; the next change given it rewrites these lines and lowers the count' },
  'helper/probes/p19-record.cjs': { lines: 2, why: 'its sha256 is written into the recorded screens under helper/fixtures/screens/' },
  'helper/probes/c7-scenarios.json': { lines: 1, why: 'its sha256 is written into two recorded screens under helper/fixtures/screens/' },
  'helper/probes/h74-scenarios.json': { lines: 1, why: 'its sha256 is written into six recorded screens under helper/fixtures/screens/' },
  'helper/probes/p11-probe.cjs': { lines: 1, why: 'its sha256 is written into ADR-030' },
  'src/main/statusline-watcher.ts': { lines: 5, why: 'the sweep was given no edit to this file; the next change given it rewrites these lines and lowers the count' },
  'src/main/providers/claude/ssh-shim.ts': { lines: 5, why: 'the sweep was given no edit to this file; the next change given it rewrites these lines and lowers the count' },
}

type Hit = { path: string; line: number; text: string }
type Lists = { closed: Listed; frozen: Listed }
const LISTS: Lists = { closed: CLOSED, frozen: FROZEN }

/** Every hit outside the lists, and what each listed file holds against its count. */
function judge(hits: readonly Hit[], lists: Lists) {
  const stray: string[] = []
  const listed: Record<string, number> = {}
  for (const p of [...Object.keys(lists.closed), ...Object.keys(lists.frozen)]) listed[p] = 0
  for (const h of hits) {
    if (h.path in listed) listed[h.path]++
    else stray.push(`${h.path}:${h.line}: ${h.text.trim()}`)
  }
  const expected: Record<string, number> = {}
  for (const [p, e] of [...Object.entries(lists.closed), ...Object.entries(lists.frozen)]) expected[p] = e.lines
  return { stray, listed, expected }
}

/** The listed files that give no reason for being listed. */
function unexplained(lists: Lists): string[] {
  return [...Object.entries(lists.closed), ...Object.entries(lists.frozen)].filter(([, e]) => e.why.trim() === '').map(([p]) => p)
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

describe('the private planning repository and its tickets are named in no tracked file, but for the listed ones', () => {
  const hits = trackedHits()
  const found = judge(hits, LISTS)

  it('git found the upstream watch\'s lines, and every line git found is one the pattern reads as a reference', () => {
    expect(found.listed['scripts/ci/upstream-cli-watch.mjs'], 'git grep found not one line of the upstream watch').toBeGreaterThan(0)
    expect(hits.filter((h) => !REFERENCE.test(h.text)).map((h) => `${h.path}:${h.line}`)).toEqual([])
  })

  it('no line of any other tracked file holds one: not a comment, a test title, a string, a workflow step name or a line of text', () => {
    expect(found.stray, 'say the subject in plain words instead').toEqual([])
  })

  it('each file on the closed list, and each frozen file, holds exactly its number of such lines', () => {
    expect(found.listed).toEqual(found.expected)
  })

  it('each file on the closed list, and each frozen file, gives the reason it is listed', () => {
    expect(unexplained(LISTS), 'say why the file is listed').toEqual([])
  })

  it('this file names no reference at all', () => {
    expect(hits.filter((h) => h.path === SELF).map((h) => `${h.line}: ${h.text.trim()}`)).toEqual([])
  })
})

describe('the rule, on made-up lines held in memory', () => {
  const words = PLANNING_REPO.split('/')[1].split(/[_-]/)
  const ref = `${words.join('_')}${'#'}12`
  const lists: Lists = {
    closed: { 'closed/one.mjs': { lines: 1, why: 'made up' } },
    frozen: { 'frozen/one.md': { lines: 1, why: 'made up' } },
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

  it('a line outside the lists fails whatever it is: a comment, a test title, a string, a workflow step name, a line of Markdown', () => {
    const lines = [
      hit('src/a.ts', `// the row (${ref})`),
      hit('src/a.ts', `const a = 1 // the row (${ref})`, 2),
      hit('tests/unit/a.test.ts', `it('reads the row (${ref})', () => {`),
      hit('src/b.ts', `log('${ref}')`),
      hit('.github/workflows/ci.yml', `      - name: Run the check (${ref})`),
      hit('.github/workflows/ci.yml', `  # the check (${ref})`, 2),
      hit('docs/a.md', `the row (${ref})`),
    ]
    const r = judge(lines, lists)
    expect(r.stray).toHaveLength(lines.length)
    expect(r.stray[2]).toBe(`tests/unit/a.test.ts:1: it('reads the row (${ref})', () => {`)
  })

  it('a closed-list or frozen file holds exactly its count, so one line more fails, and so does one fewer', () => {
    const exact = judge([hit('closed/one.mjs', ref), hit('frozen/one.md', ref)], lists)
    expect(exact.listed).toEqual(exact.expected)
    expect(exact.stray).toEqual([])
    const more = judge([hit('closed/one.mjs', ref), hit('closed/one.mjs', ref, 2), hit('frozen/one.md', ref)], lists)
    expect(more.listed).not.toEqual(more.expected)
    expect(more.stray).toEqual([])
    const fewer = judge([hit('closed/one.mjs', ref)], lists)
    expect(fewer.listed).not.toEqual(fewer.expected)
  })

  it('a listed file with no reason, or only spaces for one, fails', () => {
    expect(unexplained(lists)).toEqual([])
    expect(unexplained({ ...lists, frozen: { 'frozen/two.md': { lines: 1, why: '' }, 'frozen/three.md': { lines: 1, why: ' ' } } })).toEqual(['frozen/two.md', 'frozen/three.md'])
  })

  it('a listed file counts for its own number wherever it sits, a workflow included', () => {
    const watch = '.github/workflows/watch.yml'
    const r = judge([hit(watch, `  # ${ref}`)], { ...lists, closed: { [watch]: { lines: 1, why: 'made up' } } })
    expect(r.listed[watch]).toBe(1)
    expect(r.stray).toEqual([])
  })

  it('a dated record holds none either: a running-log fragment or a decision record with one fails', () => {
    const r = judge([hit('CONTEXT.d/2026-01-01-note.md', `the row (${ref})`), hit('architecture/decisions/2026-01-01-adr-001-note.md', `the row (${ref})`)], lists)
    expect(r.stray).toHaveLength(2)
  })

  it('git grep reads a pattern that starts with a dash as a pattern, not as an option', () => {
    expect(() => trackedHits(`--${['no', 'such', 'option'].join('-')}`)).not.toThrow()
  })
})
