// Which parts of the app are still called a preview. Remote sessions are not one: every remote session goes through the
// session helper and there is no other way, so no sentence calls remote sessions, the Machines page or the helper as a
// whole a preview. A part that has been tried only in part keeps the word, and only these four: Codex on another
// machine, containers, the setup token, and a code review on another machine.
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import * as path from 'node:path'

const ROOT = path.resolve(__dirname, '../../..')

/** A file as one line: what a sentence says, wherever it wraps. */
const flat = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8').replace(/\r?\n\s*/g, ' ')

type Part = 'Codex on another machine' | 'containers' | 'the setup token' | 'a code review on another machine'

/** The guide's three texts, the front page and the features page, and every statement in them that may call something a preview, each under its part. */
const GUIDE: Readonly<Record<string, ReadonlyArray<readonly [Part, string]>>> = {
  'src/shared/app-knowledge.ts': [
    ['the setup token', 'Setup token (Claude Code accounts, a preview)'],
    ['the setup token', 'Setup token (preview):'],
    ['Codex on another machine', 'Codex on another machine is a preview'],
    ['containers', 'Containers are a preview'],
  ],
  'src/renderer/tips-library.ts': [
    ['the setup token', 'tick the machines it signs in. It is a preview.'],
    ['Codex on another machine', 'As a preview, add the machine on the **Machines** page, install Codex there'],
    ['a code review on another machine', 'on a Linux x86-64 machine (a preview), ask for a **Codex review**'],
  ],
  // The front page calls nothing a preview.
  'README.md': [],
  'docs/features.md': [
    ['the setup token', 'can have a setup token (a preview), and Claude Code signs in with it on the machines you tick'],
    ['a code review on another machine', 'A Claude Code tab through the session helper on a Linux x86-64 machine (a preview) can ask for a Codex review'],
    ['Codex on another machine', 'through the session helper (a preview, on a Codex account signed in on that machine or on its own Codex sign-in)'],
  ],
  'docs/USER_GUIDE.md': [
    ['the setup token', 'use its setup token there, a preview (see Setup token below)'],
    ['the setup token', "the account's setup token (a preview, see Setup token below)"],
    ['the setup token', 'without signing in on each one. It is a preview.'],
    ['a code review on another machine', 'A Codex review asked for from a Claude Code tab through the session helper on a Linux x86-64 machine (a preview)'],
    ['Codex on another machine', 'Codex on another machine is a preview.'],
  ],
}

/** The word in another sense: a page whose own name it is, an excerpt, a thing an agent shows. */
const OTHER_SENSE: readonly RegExp[] = [
  /orchestration[- ]preview/gi,
  /in the preview's header/gi,
  /a short preview of each tool call/gi,
  /such as a preview, a pull request/gi,
  /a preview surface/gi,
]

/** The words that call a thing unfinished, wherever else in the source they could be written. */
const UNFINISHED = /\(a preview\b|\ba preview\)|\b(?:is|are|as) a preview\b|\bin this preview\b|\bsessions preview\b/gi

/** Files that another piece of this release removes: it takes their words with them. */
const GOES_WITH_ANOTHER: Readonly<Record<string, string>> = {
}

const spans = (text: string, words: RegExp): Array<[number, number]> =>
  [...text.matchAll(words)].map((m) => [m.index, m.index + m[0].length])

const covered = (at: number, ranges: Array<[number, number]>): boolean => ranges.some(([a, b]) => a <= at && at < b)

const said = (text: string, phrase: string): Array<[number, number]> => {
  const out: Array<[number, number]> = []
  for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1)) out.push([at, at + phrase.length])
  return out
}

/** Whether a source file calls something unfinished, the word in another sense aside. */
const callsUnfinished = (file: string): boolean => {
  const text = flat(file)
  const other = OTHER_SENSE.flatMap((words) => spans(text, words))
  return spans(text, UNFINISHED).some(([at, end]) => !other.some(([a, z]) => a < end && at < z))
}

describe('the word "preview" stays only on the four parts tried in part', () => {
  for (const [file, statements] of Object.entries(GUIDE)) {
    it(`${file}: every use is one of the listed statements, or the word in another sense`, () => {
      const text = flat(file)
      const listed = statements.flatMap(([, phrase]) => said(text, phrase))
      const other = OTHER_SENSE.flatMap((words) => spans(text, words))
      const loose = [...text.matchAll(/\bpreview\b/gi)]
        .filter((m) => !covered(m.index, listed) && !covered(m.index, other))
        .map((m) => text.slice(Math.max(0, m.index - 90), m.index + 40))
      expect(loose).toEqual([])
    })

    it(`${file}: every listed statement is still said, so no entry outlives its sentence`, () => {
      const text = flat(file)
      expect(statements.filter(([, phrase]) => !text.includes(phrase))).toEqual([])
    })
  }

  it('no other source file calls a thing unfinished', () => {
    const files = execFileSync('git', ['ls-files', '-z', 'src'], { cwd: ROOT, maxBuffer: 32 * 1024 * 1024 })
      .toString('utf8').split('\0')
      .filter((f) => /\.(?:ts|tsx|mjs|json)$/.test(f) && f !== 'src/renderer/changelog.ts' && !(f in GUIDE) && !(f in GOES_WITH_ANOTHER))
      .filter((f) => existsSync(path.join(ROOT, f)))
    expect(files.length).toBeGreaterThan(500)
    expect(files.filter(callsUnfinished)).toEqual([])
  })

  it('keeps no file on the list that is gone or no longer calls anything unfinished, so no entry outlives its file', () => {
    const stale = Object.keys(GOES_WITH_ANOTHER).filter((f) => !existsSync(path.join(ROOT, f)) || !callsUnfinished(f))
    expect(stale).toEqual([])
  })

  it('the Machines page carries no such word beside its title', () => {
    expect(flat('src/renderer/components/machines/words.ts')).not.toMatch(/\bpreview\b/i)
  })
})
