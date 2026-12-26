// The app has one name, AI Dev Conductor (2.1.3-beta.45, NAME45). package.json's build.productName holds it,
// src/shared/app-name.ts hands it to the code, and no other place writes a name of its own.
//
// Before this it had been renamed twice and each rename left the former name standing: in a message here, in a comment
// there, in a sentence an assistant reads. This test reads every tracked file of the program, the installer, the helper,
// the scripts and the documents, and fails on an older name, unless the line is on the list below with its reason.
//
// WHAT IS LOOKED FOR (in any case): the former name, AI Code Conductor, and its halves where a line breaks it; the name
// before that, Claude Command Center, and Command Center alone; the first, Claude Conductor; and the former short form,
// AICC as a word of its own (the marker words AICC-RESULT and the like, and AICC_ variables, are not the word).
//
// WHAT IS NOT READ: the tests, the recorded screens of other programs, the lock files, and what is history
// (CONTEXT.d, architecture, docs/wp1, docs/wp2, the changelog). Files that are not text are not read.
//
// THE LIST ONLY SHRINKS. An entry that matches nothing any more fails ("stale"), and MAX_PLACES is the most entries it may
// hold: a new one raises it in the same commit, which a reviewer sees. An entry excuses a find only where its words
// cover the older name itself, never because they stand near it. The file and key names that must not move are held
// letter by letter by tests/unit/main/brand-identity-guard.test.ts.
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')

const OLDER = /\b(?:AI Code Conductor|Claude Command Center|Claude Conductor|AI Code|Code Conductor|Command Center)\b/gi
const SHORT = /\bAICC\b(?!-)/g

const HISTORY = /^(?:CONTEXT\.d\/|architecture\/|docs\/wp1\/|docs\/wp2\/)|^(?:CHANGELOG\.md|src\/renderer\/changelog\.ts)$/
const NOT_OURS = /^(?:tests\/|helper\/tests\/|helper\/fixtures\/)|(?:^|\/)(?:package-lock\.json|Cargo\.lock)$/
const NOT_TEXT = /\.(?:png|jpe?g|gif|webp|ico|bmp|icns|zip|gz|tgz|woff2?|ttf|otf|wasm|node|dll|exe|pdb|mp4|webm|db|sqlite|bin|pdf)$/i

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0').filter((f) => f !== '' && !HISTORY.test(f) && !NOT_OURS.test(f) && !NOT_TEXT.test(f) && existsSync(join(ROOT, f)))
}

interface Find { file: string; line: number; word: string; text: string; start: number }

/** The finds of one file. Each line is read with the start of the next one after it, so a name a line break cuts in two is
 *  still found; it counts on the line it starts on. */
function findsIn(source: string, file: string): Find[] {
  const lines = source.split(/\r?\n/)
  const out: Find[] = []
  lines.forEach((line, i) => {
    const next = (lines[i + 1] ?? '').replace(/^\s*(?:\/\/+|\*|;|#|rem\s|--)?\s*/i, '')
    const text = next === '' ? line : `${line} ${next}`
    for (const pattern of [OLDER, SHORT]) {
      for (const m of text.matchAll(pattern)) {
        const at = m.index ?? 0
        if (at >= line.length) continue
        out.push({ file, line: i + 1, word: m[0], text, start: at })
      }
    }
  })
  return out
}

/** A find is excused by words that cover the older name itself. */
function covers(f: Find, words: string | RegExp): boolean {
  const end = f.start + f.word.length
  if (typeof words === 'string') {
    for (let i = f.text.indexOf(words); i !== -1; i = f.text.indexOf(words, i + 1)) if (i <= f.start && i + words.length >= end) return true
    return false
  }
  for (const m of f.text.matchAll(new RegExp(words.source, words.flags.includes('g') ? words.flags : `${words.flags}g`))) {
    const i = m.index ?? 0
    if (i <= f.start && i + m[0].length >= end) return true
  }
  return false
}

// --- what may keep an older name -------------------------------------------------------------------------------

/** Names the app is found by on a disk or in the registry, wherever they are written. */
const KEPT: ReadonlyArray<readonly [RegExp, string]> = []

/** file -> [the words around the older name, why they keep it]. */
const PLACES: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {}
/** The most entries PLACES may hold: a new entry raises it here, where a reviewer sees it. */
const MAX_PLACES = 0

const excused = (f: Find): boolean => KEPT.some(([re]) => covers(f, re)) || (PLACES[f.file] ?? []).some(([words]) => covers(f, words))
const show = (f: Find): string => `${f.file}:${f.line}  ...${f.text.slice(Math.max(0, f.start - 40), f.start + f.word.length + 40).trim()}...`

function allFinds(): Find[] {
  return trackedFiles().flatMap((file) => {
    const source = readFileSync(join(ROOT, file), 'utf8')
    return source.includes('\0') ? [] : findsIn(source, file)
  })
}

describe('the app has one name', () => {
  it('reads the program, the installer, the helper, the scripts and the documents (a test that reads nothing proves nothing)', () => {
    const files = trackedFiles()
    expect(files.length).toBeGreaterThan(900)
    for (const known of ['src/main/index.ts', 'src/renderer/index.html', 'src/shared/app-knowledge.ts', 'build/installer.nsh', 'helper/src/tray.rs', 'scripts/resume-picker.js', 'docs/USER_GUIDE.md', 'AGENTS.md', 'package.json', '.github/copilot-instructions.md']) {
      expect(files, known).toContain(known)
    }
    expect(files).not.toContain('src/renderer/changelog.ts')
  })

  it('finds each older name, also where a line break cuts it, and not a marker word or a variable', () => {
    const words = (s: string) => findsIn(s, 'x').map((f) => `${f.line}:${f.word}`)
    expect(words('the AI Code Conductor app')).toEqual(['1:AI Code Conductor'])
    expect(words('// the AI Code\n// Conductor app')).toEqual(['1:AI Code Conductor'])
    expect(words('// the AI\n// Code Conductor app')).toEqual(['2:Code Conductor'])
    expect(words('once Claude Command Center; also Claude Conductor')).toEqual(['1:Claude Command Center', '1:Claude Conductor'])
    expect(words("label: 'Ask Command Center'")).toEqual(['1:Command Center'])
    expect(words('name === "ai code conductor.exe"')).toEqual(['1:ai code conductor'])
    expect(words('the AICC app and the AICC mark')).toEqual(['1:AICC', '1:AICC'])
    expect(words("'AICC-RESULT ' + $N; AICC_SESSION_ID; OpenAI Codex; ai-code-conductor; aicc-helper.exe")).toEqual([])
  })

  it('an entry excuses the name it covers, and no other near it', () => {
    const [first, second] = findsIn('formerly AI Code Conductor, open AI Code Conductor now', 'x')
    expect(covers(first, 'formerly AI Code Conductor')).toBe(true)
    expect(covers(second, 'formerly AI Code Conductor')).toBe(false)
    expect(covers(second, /open AI Code Conductor\b/)).toBe(true)
  })

  it('no tracked file holds an older name but on the list, with its reason', () => {
    const left = allFinds().filter((f) => !excused(f))
    expect(left.map(show), `${left.length} places still hold an older name of the app`).toEqual([])
  })

  it('keeps no entry that matches nothing, and no entry without a reason', () => {
    const finds = allFinds()
    const stale: string[] = []
    let count = 0
    for (const [re, why] of KEPT) {
      expect(why.trim().length, `${re} has a reason`).toBeGreaterThan(10)
      if (!finds.some((f) => covers(f, re))) stale.push(String(re))
    }
    for (const [file, entries] of Object.entries(PLACES)) {
      for (const [words, why] of entries) {
        count++
        expect(why.trim().length, `${file}: "${words}" has a reason`).toBeGreaterThan(10)
        if (!finds.some((f) => f.file === file && covers(f, words))) stale.push(`${file}: "${words}"`)
      }
    }
    expect(stale, 'entries that match nothing any more').toEqual([])
    expect(count, 'the list only shrinks: a new entry raises MAX_PLACES in the same commit').toBeLessThanOrEqual(MAX_PLACES)
  })
})
