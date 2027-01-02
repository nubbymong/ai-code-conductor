// The app has one name, AI Dev Conductor (2.1.3-beta.45, NAME45). package.json's build.productName holds it,
// src/shared/app-name.ts hands it to the code, and no other place writes a name of its own.
//
// Before this it had been renamed twice and each rename left the former name standing: in a message here, in a comment
// there, in a sentence an assistant reads. This test reads every tracked file of the program, the installer, the helper,
// the scripts and the documents, and fails on an older name, unless the line is on the list below with its reason.
//
// WHAT IS LOOKED FOR: in any case, the former name, AI Code Conductor, and its halves where a line breaks it; the name
// before that, Claude Command Center, and Command Center alone; and the first, Claude Conductor. In capitals only, the
// former short form, AICC as a word of its own: in small letters aicc is an id in many places (aicc-helper and the
// like). The marker words AICC-RESULT and the like, and AICC_ variables, are not the word.
//
// THE OLDER LETTERS, CCC as a word of their own in capitals (CCC_ variables, the ccc command, ccc- files and .ccc-canvas
// are not the word), are looked for in the documents and in the two files that hold, inside code, a text a person or an
// assistant is shown: the canvas skills' text and what scripts/session-guard.mjs prints. CODE COMMENTS ARE NOT READ FOR
// THEM: in those two files a line that begins as a comment is passed over. The other strings of the program and the
// scripts are not read for these letters, because telling a string from a comment there needs a parser.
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
const LETTERS = /\bCCC\b/g

/** Where the older letters are looked for, and in a code file which lines are a comment's. */
const LETTERS_IN = /\.md$|^src\/main\/canvas\/canvas-plugin-text\.ts$|^scripts\/session-guard\.mjs$/
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*(?:\s|\/|$))/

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
    const letters = LETTERS_IN.test(file) && (file.endsWith('.md') || !COMMENT_LINE.test(line))
    for (const pattern of letters ? [OLDER, SHORT, LETTERS] : [OLDER, SHORT]) {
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

/** Names the app, or a program that speaks with it, is found by: on a disk, in the registry or on the wire, wherever they
 *  are written. */
const KEPT: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:AI Code Conductor|Claude Command Center|Claude Conductor)\\?\.(?:exe|app)\b/i, 'a program file or app file, whose name an update and the system find it by'],
  [/[\\/](?:AI Code Conductor|Claude Command Center|Claude Conductor)\b/i, 'a folder on a disk or a registry key: an install and its data are found by it'],
  [/\bX-CCC-Hook-Token\b/, 'the name of a header the hooks send, which both ends match letter by letter'],
]

const OLD = 'a former name said as a former name, so a person who knew the app by it finds it'
const FOLDER = 'the name of a folder on the disk, which an install and its data keep'
const SEEN = 'a name an earlier install, its programs or its uninstall record are recognised by'
const WRITTEN = 'a marker an earlier release wrote into a file, found by it letter by letter'
const PROC = 'the program file name a process is told by'
const SET45 = 'goes with SET45 PR 5, which replaces the file'

/** file -> [the words around the older name, why they keep it]. */
const PLACES: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  'README.md': [
    ['Formerly AI Code Conductor, and before that Claude Command Center', OLD],
    ['The file still has the old name, AI Code Conductor', 'the name the installer file on the releases page still has'],
  ],
  'docs/features.md': [
    ['Formerly **AI Code Conductor**, and before that **Claude Command Center**', OLD],
    ['open-sourced in April 2026 as Claude Command Center', 'the name the project had when it was opened, said as history'],
  ],
  'SECURITY.md': [
    ['still carry the earlier name, AI Code Conductor', 'the security policy says that the repository and the installer files keep the former name'],
  ],
  'build/installer.nsh': [
    ['CccNameIs "Claude Command Center', SEEN],
    ['CccNameIs "Claude Conductor', SEEN],
    ['CccNameIs "AI Code Conductor"', FOLDER],
    ['" "Claude Command Center', SEEN],
    ['" "Claude Conductor', SEEN],
    ['"Claude Command Center" is a name this sweep looks for', SEEN],
    ['formerly AI Code Conductor', OLD],
    ['AI Code Conductor in the local app data folder', FOLDER],
    ['AI Code Conductor or a name the app had before', FOLDER],
    ['removes AI Code Conductor and claude-conductor', FOLDER],
    ['never makes AI Code Conductor in the roaming folder', FOLDER],
    ['does not have the app\'s own folder name, AI Code Conductor', FOLDER],
  ],
  'docs/USER_GUIDE.md': [
    ['named after AI Code Conductor', FOLDER],
    ['before the app was called AI Code Conductor', OLD],
    ['can use `Claude Conductor` (macOS)', FOLDER],
  ],
  'docs/remote/helper-protocol.md': [
    ['AI Code Conductor is updating, try again shortly', 'the words a helper kept from an earlier release still says, quoted as it says them'],
  ],
  'helper/probes/p11-probe.cjs': [
    ['\'AI Code Conductor\', \'resources\'', FOLDER],
  ],
  'helper/probes/p16-windows-hook-cost.ps1': [
    ['-like \'AI Code Conductor*\'', SEEN],
    ['\'AI Code Conductor\\helper\'', FOLDER],
  ],
  'helper/probes/p18-windows-tool-server-start.ps1': [
    ['("AI Code Conductor")', FOLDER],
  ],
  'package.json': [
    ['"executableName": "AI Code Conductor"', 'the program file name, which the updater and the permission lists find'],
    ['"CFBundleDisplayName": "AI Code Conductor"', 'the name macOS must match against the app file to show the translated name'],
  ],
  'scripts/ccc.cmd': [
    ['\'Claude Command Center\\resources\'', FOLDER],
  ],
  'scripts/ci/held-session.mjs': [
    ['\'AI Code Conductor\', \'helper\'', FOLDER],
  ],
  'scripts/ci/windows-install-check.mjs': [
    ['FORMER_NAME = \'AI Code Conductor\'', SEEN],
  ],
  'scripts/gen-changelog.js': [
    ['(formerly AI Code Conductor and Claude Command Center)', OLD],
  ],
  'scripts/node-pty-close-on-exec.mjs': [
    ['// AI Code Conductor, scripts/node-pty-close-on-exec.mjs', 'the text of a patch already applied to an installed module, compared letter by letter'],
  ],
  'scripts/perf/ci-measure.cjs': [
    ['PRODUCT = \'AI Code Conductor\'', PROC],
  ],
  'scripts/perf/lib/classify-process.cjs': [
    ['name === \'ai code conductor\'', PROC],
    ['/^(ai code conductor', PROC],
  ],
  'scripts/perf/run-matrix.cjs': [
    ['^"(AI Code Conductor|electron)', PROC],
    ['^(AI Code Conductor|aicc-helper', PROC],
  ],
  'scripts/readme-shots/stage/launch.js': [
    ['\'Programs\', \'AI Code Conductor\'', FOLDER],
  ],
  'scripts/readme-shots/stage/stage-root.js': [
    ['\'AI Code Conductor\', \'Claude Command Center\', \'Claude Conductor\'', FOLDER],
    ['P.join(\'Programs\', \'AI Code Conductor\')', FOLDER],
  ],
  'scripts/seed-dev-accounts.mjs': [
    ['\'Claude Command Center\', \'resources\'', FOLDER],
    ['\'Claude Command Center\', \'dev\'', FOLDER],
  ],
  'src/main/account-profiles.ts': [
    ['<!-- Generated by AI Code Conductor from', WRITTEN],
  ],
  'src/main/canvas/canvas-plugin-text.ts': [
    ['AI Code Conductor staged this skill folder', WRITTEN],
  ],
  'src/main/data-paths.ts': [
    ['\'AI Code Conductor\')', FOLDER],
    ['\'Claude Command Center\')', FOLDER],
    ['\'Claude Conductor\')', FOLDER],
  ],
  'src/main/help-workspace.ts': [
    ['(formerly AI Code Conductor, and before that Claude Command Center)', OLD],
  ],
  'src/main/index.ts': [
    ['\'Claude Conductor\')', FOLDER],
    ['\'Claude Command Center\')', FOLDER],
    ['from old "Claude Conductor" → new "Claude Command Center"', 'the history of the registry keys, which the code below still reads'],
  ],
  'src/main/providers/codex/mcp-config.ts': [
    ['# Managed by Claude Command Center -- do not edit directly.', WRITTEN],
  ],
  'src/main/providers/codex/settings.ts': [
    ['# AI Code Conductor: from your own Codex settings.', WRITTEN],
  ],
  'src/main/registry.ts': [
    ['rename from "Claude Conductor" → "Claude Command Center"', 'the history of the registry keys, which the code still reads'],
    ['"Claude Command Center" key stays', 'a registry key an upgraded install may be rolled back to'],
  ],
  'src/main/session-helper/install.ts': [
    ['\'AI Code Conductor\', \'helper\'', FOLDER],
  ],
  'src/renderer/lib/askConductor.ts': [
    ['\'Ask Command Center\'', 'a label an earlier release wrote into a saved config, read so that config is still ours'],
  ],
  'src/renderer/setup/update-words.ts': [
    ['APP_WAS = \'AI Code Conductor\'', 'What is new after an update says the former name to a person who knows the app by it'],
    ['APP_WAS_FIRST = \'Claude Command Center\'', 'What is new after an update says the first name to a person who comes from it'],
  ],
  'src/renderer/utils/configHydration.ts': [
    ['"Ask Command Center"', 'the history of that saved label, beside the code that reads it'],
  ],
  'src/shared/app-knowledge.ts': [
    ['(formerly AI Code Conductor, and before that Claude Command Center)', OLD],
    ['It was called AI Code Conductor before, and Claude Command Center before that.', OLD],
    ['Some things still carry the name AI Code Conductor', 'the guide says which files and folders keep the former name'],
    ['may be named Claude Command Center or Claude Conductor', FOLDER],
    ['(AI Code Conductor in your local app data folder)', FOLDER],
    ['named after AI Code Conductor', FOLDER],
    ['they are AI Code Conductor and claude-conductor', FOLDER],
    ['can use Claude Conductor (on a Mac)', FOLDER],
    ['before the app was called AI Code Conductor', OLD],
  ],
  'src/shared/app-name.ts': [
    ['MAC_FILE_NAME = \'AI Code Conductor\'', 'the app file on a Mac, which the permission lists of macOS go on showing'],
  ],
}
/** The most entries PLACES may hold: a new entry raises it here, where a reviewer sees it. */
const MAX_PLACES = 70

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
    expect(words('// the AI\n// Code Conductor app')).toEqual(['1:AI Code Conductor', '2:Code Conductor'])
    expect(words('once Claude Command Center; also Claude Conductor')).toEqual(['1:Claude Command Center', '1:Claude Conductor'])
    expect(words("label: 'Ask Command Center'")).toEqual(['1:Command Center'])
    expect(words('name === "ai code conductor.exe"')).toEqual(['1:ai code conductor'])
    expect(words('the AICC app and the AICC mark')).toEqual(['1:AICC', '1:AICC'])
    expect(words("'AICC-RESULT ' + $N; AICC_SESSION_ID; OpenAI Codex; ai-code-conductor; aicc-helper.exe")).toEqual([])
  })

  it('finds the older letters in a document and in the text two code files show, and not in a comment or a name kept', () => {
    const words = (file: string, s: string) => findsIn(s, file).map((f) => `${f.line}:${f.word}`)
    expect(words('docs/x.md', 'CCC asks you once. Under CCC, CCC-maintained.')).toEqual(['1:CCC', '1:CCC', '1:CCC'])
    expect(words('docs/x.md', 'run `ccc`, set CCC_WT_ROOT, render under .ccc-canvas/ or ccc-wt')).toEqual([])
    for (const file of ['scripts/session-guard.mjs', 'src/main/canvas/canvas-plugin-text.ts']) {
      expect(words(file, "  print(`note: CCC designated ${dir}`)"), file).toEqual(['1:CCC'])
      expect(words(file, "**Under CCC** the app chooses"), file).toEqual(['1:CCC'])
      expect(words(file, '  // the directory CCC designated\n/** CCC designated */\n * of this CCC session'), file).toEqual([])
    }
    expect(words('src/main/index.ts', "const x = 'CCC'")).toEqual([])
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
