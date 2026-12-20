// The page of conversations is called Transcripts, and the switch behind it Indexing (2.1.3-beta.42, #824).
//
// Before this, one thing had four names: the page, its tab, the sidebar row, the session's button and the Settings
// group said Logs; the switch said Logging; Services said Session logging; the tips said transcripts. And the app has
// a real log of its own, for diagnosing the app, so the word pointed at the wrong thing. Now no screen, tip or guide
// says Logs, Log or Logging of conversations. The app's OWN log keeps the word (ALLOWED below, each with its reason).
//
// WHAT IS READ, from text (@babel/parser through the scan the architecture tests share, renderer-scan.ts; nothing runs):
//  - every .ts and .tsx file under src/renderer and src/shared (the changelog is history and is not read), and the five
//    main files that write a word a user reads: the hook feed's too-large line, the export folder's name, the
//    transcripts worker's divider ("Not indexed while ..."), which is drawn in an open conversation, the
//    supervisor's event log lines and errors, which the Services overlay draws as written, and the handlers' own error
//    when there is no supervisor at all;
//  - each JSX text, and each string or template that has a space in it or starts with a capital letter (a user-read
//    string, not an id: `logs`, `logs-view` and `logging-off` are ids and stay), but not a line for the app's own log (a
//    console call, or a string that starts with its [tag]) and not a class, a selector or an import;
//  - README.md, PRIVACY.md and docs/USER_GUIDE.md, line by line.
// It fails on the words Logs, Log, Logging (any case; `log in` and `log out` are not the noun) unless the find is in
// ALLOWED with its reason. A find is the word with 40 characters either side of it, so one long string (the app's
// knowledge is one line of 430 KB) is judged word by word, and a failure prints 80 characters, never the line. An
// ALLOWED phrase excuses the find only where it covers the word itself: a phrase that merely stands near another
// Logs excuses nothing.
//
// THE LIST ONLY SHRINKS. An entry that matches nothing any more fails ("stale"), and MAX_ALLOWED is the most entries it may
// hold: a new one raises it in the same commit, which a reviewer sees.
//
// WHAT STAYS UNDER THE OLD NAME, and why it is pinned below: nothing stored and nothing another part reads by name
// changes, so an update from any version (2.1.2 or any beta) needs no step. The view id `logs` and PAGE_ORDER (saved
// pinned pages), the tool id `logs` (a saved tool bar that hid or moved it), the pane kind, the settings keys
// loggingEnabled / loggingOffProviders / loggingSubagents / loggingKeepDays and a config's loggingEnabled, the
// logs2:* and logsdb channels, the service id `logging`, the settings section `logs` that app:openSettings names, and
// the places row `session-logs`. Renaming the code would be a large change nobody sees.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { ROOT, RENDERER, parseSource, walk, sourceFiles, type N } from './renderer-scan'
import { PAGE_ORDER } from '../../../src/renderer/page-tabs'
import { SERVICE_ID, SERVICE_LABEL } from '../../../src/shared/service-health'

/** The noun, in any case. `log in` and `log out` (and `logs in`) are the verb. */
const WORD = /\b(?:logs?(?!\s+(?:in|out)\b)|logging)\b/gi

/** A find: where it is, the text around it, and where the word starts in that text. */
interface Find { file: string; line: number; around: string; word: string; start: number }

/** Why a text is not user-read: an attribute that holds names for the code, a call that takes a selector or writes the app's own log. */
const CODE_ATTRS = new Set(['className', 'class', 'id', 'htmlFor', 'key', 'ref', 'role', 'type', 'href', 'src', 'rel', 'target', 'viewBox', 'd', 'points', 'fill', 'stroke', 'transform', 'labelledBy', 'describedBy', 'titleId', 'testId'])
const isCodeAttr = (name: string): boolean => CODE_ATTRS.has(name) || name.startsWith('data-') || name === 'aria-labelledby' || name === 'aria-describedby' || name === 'aria-controls'
const SELECTOR_CALLS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches', 'getElementById'])

function textOf(n: N): string | null {
  if (n.type === 'StringLiteral') return n.value
  if (n.type === 'TemplateLiteral') return n.quasis.map((q: N) => q.value.cooked ?? '').join('${}')
  if (n.type === 'JSXText') { const t = (n.value as string).replace(/\s+/g, ' ').trim(); return t === '' ? null : t }
  return null
}
const readsAsWords = (s: string): boolean => /\s/.test(s) || /^[A-Z]/.test(s)

function consoleCall(parent: N | null): boolean {
  const c = parent?.type === 'CallExpression' ? parent.callee : null
  return !!c && c.type === 'MemberExpression' && c.object?.type === 'Identifier' && c.object.name === 'console'
}
function selectorCall(parent: N | null): boolean {
  const c = parent?.type === 'CallExpression' ? parent.callee : null
  return !!c && c.type === 'MemberExpression' && c.property?.type === 'Identifier' && SELECTOR_CALLS.has(c.property.name)
}

/** The app's OWN log, by the words that name it: it keeps the word log wherever it is written. A pattern counts only where it
 *  overlaps the find, so "the app log and the Logs page" still fails on the Logs. A menu's words that are NOT named by a phrase
 *  of this kind ("Open logs", "Show log") are not here: a hover that borrows them would pass in any file. They are ALLOWED
 *  entries of the files that own them. */
const OWN_LOG: readonly RegExp[] = [
  /\bapp(?:'s| own|'s own)? logs?\b/i,                    // the app log, the app's log, the app's own log
  /\bapp\.log\b/i,                                         // the file
  /\b[\w-]+\.log\b/,                                       // a log file by its name (sign-in.log)
  /\b(?:debug|verbose|start|event|freeze) logs?\b/i,       // the debug log, the start log, the event log
  /\b(?:Debug|Verbose) Logging\b/,                         // Settings, General: the app's own logging switches
  /\blogs? folders?\b|\blogs folder\b/i,                   // where the app's log is kept
  /\bthe log (?:says|names|has|line)\b|\blog line\b/i,     // "the log says...", after the app log was named
]
function ownLog(text: string, at: number, len: number): boolean {
  const from = Math.max(0, at - 30)
  const window = text.slice(from, at + len + 30)
  return OWN_LOG.some((re) => {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')
    for (const m of window.matchAll(g)) {
      const s = from + (m.index ?? 0)
      if (s < at + len && s + m[0].length > at) return true
    }
    return false
  })
}

function findsIn(text: string, file: string, line: number): Find[] {
  const out: Find[] = []
  for (const m of text.matchAll(WORD)) {
    const at = m.index ?? 0
    if (ownLog(text, at, m[0].length)) continue
    const before = text.slice(Math.max(0, at - 40), at).replace(/\s+/g, ' ')
    const after = text.slice(at + m[0].length, at + m[0].length + 40).replace(/\s+/g, ' ')
    out.push({ file, line, word: m[0], start: before.length, around: before + m[0] + after })
  }
  return out
}

/** Every find of one source file: the words of its user-read strings and JSX texts. */
function sourceFinds(code: string, file: string): Find[] {
  const finds: Find[] = []
  const program = parseSource(code, file)
  walk(program, (n, parent) => {
    const text = textOf(n)
    if (text === null) return
    const p = parent?.type
    if (p === 'ImportDeclaration' || p === 'ExportNamedDeclaration' || p === 'ExportAllDeclaration' || p === 'TSLiteralType' || p === 'TSImportType') return
    if (p === 'JSXAttribute' && parent?.name?.type === 'JSXIdentifier' && isCodeAttr(parent.name.name)) return
    if (p === 'ObjectProperty' && parent?.key === n) return
    if (consoleCall(parent) || selectorCall(parent)) return
    // A line for the app's own log starts with its tag in brackets ([logs] an export failed ...): written to the log, never drawn.
    if (/^\[[\w .:-]+\] /.test(text)) return
    if (n.type !== 'JSXText' && !readsAsWords(text)) return
    finds.push(...findsIn(text, file, n.loc?.start.line ?? 0))
  })
  return finds
}

/** Every find of a markdown file, line by line. An HTML comment is a note to the maintainers, not text a reader sees. */
function markdownFinds(text: string, file: string): Find[] {
  const finds: Find[] = []
  const visible = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '))
  visible.split(/\r?\n/).forEach((line, i) => finds.push(...findsIn(line, file, i + 1)))
  return finds
}

// --- what is read ----------------------------------------------------------------------------------------------

const rel = (full: string): string => relative(ROOT, full).split(sep).join('/')
const SOURCE_FILES = [
  ...sourceFiles(RENDERER),
  ...sourceFiles(join(ROOT, 'src', 'shared')),
  join(ROOT, 'src/main/hooks/bound-feed-payload.ts'),
  join(ROOT, 'src/main/ipc/logs2-actions.ts'),
  join(ROOT, 'src/main/ipc/logs2-handlers.ts'),
  join(ROOT, 'src/main/logging/transcripts-worker.ts'),
  join(ROOT, 'src/main/logging/log-supervisor.ts'),
].filter((f) => !f.endsWith(`${sep}changelog.ts`))
const MARKDOWN_FILES = ['README.md', 'PRIVACY.md', 'docs/USER_GUIDE.md']

/** The app's own log, and history. file -> [the words around the find, why it keeps the word]. */
const OWN = 'the app\'s own log or its data folder, not a conversation'
const OLD_NAME = 'the old name once, beside the new, so the Feature Guide, the tips and Ask Conductor find the page by it'
const HISTORY = 'a dated What\'s New line: history, as the changelog is'
const MENU = 'the word of the Services and Sentinel menus (Open logs, Show log): the app\'s own log, not a conversation'
const ALLOWED: Record<string, Array<[string, string]>> = {
  'src/renderer/components/CapturedRunModal.tsx': [['Stop showing this log', 'the output of a command the user ran, not a conversation']],
  'src/renderer/components/SetupDialog.tsx': [['session configs, logs, debug captures', OWN], ['Terminal logs', OWN]],
  'src/renderer/components/SettingsPage.tsx': [['Logs PTY input/output', 'the Debug Logging switch\'s own text: Logs is the verb, into the app\'s own log']],
  'src/shared/feature-map/settings.ts': [['Logs before 2.1.3', 'the feature map\'s name for the Settings group\'s hover: the old name once']],
  'src/renderer/components/ui/menuWords.ts': [['Open logs', MENU], ['Show log', MENU]],
  'src/renderer/components/services/servicesCss.ts': [['svc-sec--log', 'the class of the Event log section, CSS'], ['the log last', 'a CSS comment about the Event log section']],
  'src/renderer/components/settings/LogsSettings.tsx': [['Logs before 2.1.3', 'the Settings group\'s hover: the old name once, so a search for logs finds where the group went']],
  'src/renderer/components/settings/AccountLogFoldersPanel.tsx': [
    ['keeps its own logs', 'an assistant\'s own log files, in the account\'s log folder'],
    ['sign-in log', 'an assistant\'s own log file'],
    ['session log', 'an assistant\'s own log file'],
    ['writes a log there', 'an assistant\'s own log file'],
  ],
  'src/renderer/components/github/config/github-feature-meta.tsx': [['Workflow runs, logs', 'a GitHub Actions run\'s logs']],
  'src/renderer/onboarding/GitHubStep.tsx': [['Workflow runs and logs', 'a GitHub Actions run\'s logs']],
  'src/renderer/onboarding/showcase-pages.ts': [['not a stale log', 'a terminal\'s old output, which the Watchdog does not read']],
  'src/renderer/onboarding/WhatsNewV2Step.tsx': [
    ['Compact and Logs work', HISTORY], ['Logs open at once', HISTORY], ['Logs by conversation', HISTORY], ['Logs lists your conversations', HISTORY],
  ],
  'src/renderer/tips-library.ts': [['Tail a log file', 'a log file of the user\'s own, tailed in a shell'], ['the log tailer', 'a log tailer of the user\'s own, in a shell'], ['called Logs before 2.1.3', OLD_NAME], ['Open logs', MENU]],
  'src/renderer/training-steps.ts': [['watch logs', 'a user\'s own logs, watched in a side shell'], ['called Logs before 2.1.3', OLD_NAME], ['called Logging before 2.1.3', OLD_NAME]],
  'src/shared/app-knowledge.ts': [
    ['sign-in log', 'an assistant\'s own log file'], ['its session log', 'an assistant\'s own log file'],
    ['called Logs before 2.1.3', OLD_NAME], ['called Logging before 2.1.3', OLD_NAME], ['Open logs', MENU], ['Show log', MENU],
    ['logs nothing from it', 'the verb: the app writes nothing of it to its log'], ['now logs the rule', 'the verb: the app writes it to its own log'],
    ['(sessions, logs and configuration', OWN], ['sessions and logs from before', OWN], ['(sessions, logs, CONFIG', OWN], ['sessions, logs and resources folders', OWN],
  ],
  'docs/USER_GUIDE.md': [['logs nothing from it', 'the verb: the app writes nothing of it to its log'], ['sessions and logs from before', OWN], ['`logs`, `CONFIG`', OWN], ['called Logs before 2.1.3', OLD_NAME], ['called Logging before 2.1.3', OLD_NAME], ['**Open logs**', MENU], ['**Show log**', MENU]],
  'README.md': [['called Logs before 2.1.3', OLD_NAME]],
  'PRIVACY.md': [['logs nothing from that file', 'the verb: the app writes nothing of it to its log'], ['logs nothing from it', 'the verb: the app writes nothing of it to its log'], ['- application logs', 'the app\'s own log files'], ['writes it to disk or to a log', 'the app\'s own log: the sign-in secret is never written to it']],
}
/** The most entries ALLOWED may hold: a new entry raises it here, where a reviewer sees it. */
const MAX_ALLOWED = 52

function allFinds(): Find[] {
  const out: Find[] = []
  for (const full of SOURCE_FILES) out.push(...sourceFinds(readFileSync(full, 'utf8'), rel(full)))
  for (const file of MARKDOWN_FILES) out.push(...markdownFinds(readFileSync(join(ROOT, file), 'utf8'), file))
  return out
}
/** An allowed phrase excuses the find it CONTAINS: it must cover the word itself, not merely stand within 40 characters of it. */
function excuses(f: Find, phrase: string): boolean {
  for (let i = f.around.indexOf(phrase); i !== -1; i = f.around.indexOf(phrase, i + 1)) {
    if (i < f.start + f.word.length && i + phrase.length > f.start) return true
  }
  return false
}
const allowedBy = (f: Find): [string, string] | undefined => (ALLOWED[f.file] ?? []).find(([phrase]) => excuses(f, phrase))
const show = (f: Find): string => `${f.file}:${f.line}  ...${f.around.length > 80 ? f.around.slice(0, 80) : f.around}...  <- ${f.word}`

describe('no screen, tip or guide calls conversations logs', () => {
  it('reads the app (a test that reads nothing proves nothing)', () => {
    expect(SOURCE_FILES.length).toBeGreaterThan(400)
    expect(SOURCE_FILES.map(rel)).toContain('src/shared/app-knowledge.ts')
    expect(SOURCE_FILES.map(rel)).toContain('src/renderer/tips-library.ts')
    expect(SOURCE_FILES.map(rel)).toContain('src/main/ipc/logs2-handlers.ts')
    expect(SOURCE_FILES.map(rel)).not.toContain('src/renderer/changelog.ts')
  })

  it('finds the word in a string and a JSX text of its own, and not an id, a class, a selector, an import or a console line', () => {
    const src = [
      "import x from './logs/Skeleton'",
      "const id = 'logs-view'",
      "const label = 'Open the Logs page'",
      "const tpl = `Logging is ${what}`",
      "const key = { 'Logs': 1 }",
      "console.warn('a log line')",
      "document.querySelector('[data-testid=\"log-hit\"] x')",
      "export const t = <div className=\"logs-view flex\" title=\"Session logs\">Logs here <b>Logging</b></div>",
    ].join('\n')
    const finds = sourceFinds(src, 'x.tsx').map((f) => `${f.line}:${f.word}`)
    expect(finds).toEqual(['3:Logs', '4:Logging', '8:logs', '8:Logs', '8:Logging'])
    expect(markdownFinds('You can log in. Then open the Logs page.\nNo log out here.', 'x.md').map((f) => `${f.line}:${f.word}`)).toEqual(['1:Logs'])
  })

  // Two ways a guard like this lets a wrong word through, each tried with a text a person could write.
  const leftOf = (text: string, file: string): Find[] => findsIn(text, file, 1).filter((f) => !allowedBy(f))

  it('"Open logs" and "Show log" are words of the app\'s own menus: only the files that own them may say them', () => {
    // the session's button hover, written as the menus' words: the guard must not let it by
    expect(leftOf('Open logs', 'src/renderer/components/LogsButton.tsx').map((f) => f.word)).toEqual(['logs'])
    expect(leftOf('Show log', 'src/renderer/components/LogsPane.tsx').map((f) => f.word)).toEqual(['log'])
    expect(leftOf('Open logs', 'src/renderer/components/ui/menuWords.ts')).toEqual([])
    expect(leftOf('Show log', 'src/renderer/components/ui/menuWords.ts')).toEqual([])
  })

  it('an allowed phrase excuses the word it contains and no other near it', () => {
    expect(leftOf('Transcripts (called Logs before 2.1.3) keeps each', 'src/renderer/tips-library.ts')).toEqual([])
    expect(leftOf('(called Logs before 2.1.3) and Logs keeps each', 'src/renderer/tips-library.ts').map((f) => f.word)).toEqual(['Logs'])
  })

  it('every user-read find is the app\'s own log or history, with its reason', () => {
    const left = allFinds().filter((f) => !allowedBy(f))
    expect(left.map(show), `${left.length} places still say Logs, Log or Logging of conversations`).toEqual([])
  })

  it('keeps no entry that matches nothing, and no entry without a reason', () => {
    const finds = allFinds()
    const stale: string[] = []
    let count = 0
    for (const [file, entries] of Object.entries(ALLOWED)) {
      for (const [phrase, why] of entries) {
        count++
        expect(why.trim().length, `${file}: "${phrase}" has a reason`).toBeGreaterThan(10)
        if (!finds.some((f) => f.file === file && excuses(f, phrase))) stale.push(`${file}: "${phrase}"`)
      }
    }
    expect(stale, 'entries that match nothing any more').toEqual([])
    expect(count, 'the list only shrinks: a new entry raises MAX_ALLOWED in the same commit').toBeLessThanOrEqual(MAX_ALLOWED)
  })
})

// --- what keeps its old name ---------------------------------------------------------------------------------

const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8')

describe('nothing stored or read by name changes, so no update needs a step', () => {
  it('the pinned page, the tool and the service keep their ids', () => {
    expect(PAGE_ORDER).toContain('logs')
    expect(SERVICE_ID.logging).toBe('logging')
    expect(read('src/renderer/stores/commandBarStore.ts')).toMatch(/CORE_TOOL_IDS = \[[^\]]*'logs'/)
    expect(read('src/renderer/stores/altPane.ts')).toMatch(/'logs'/)
    expect(read('src/renderer/components/config-editor/places.ts')).toContain("'session-logs'")
  })

  it('the settings keys, the config\'s key and the channels keep their names', () => {
    const types = [read('src/shared/types.ts'), read('src/renderer/stores/settingsStore.ts')].join('\n')
    for (const key of ['loggingEnabled', 'loggingOffProviders', 'loggingSubagents', 'loggingKeepDays']) expect(types, key).toContain(key)
    const channels = read('src/shared/ipc-channels.ts')
    expect(channels).toContain("'logs2:")
    expect(read('src/preload/index.ts')).toContain('logsdb: {')
    expect(read('src/shared/types.ts')).toMatch(/loggingEnabled\?: boolean/)
  })

  it('the settings section a deep link names is still logs', () => {
    expect(read('src/renderer/components/SettingsPage.tsx')).toContain("initialSection === 'logs'")
  })
})

describe('the words, once, with the name that stays', () => {
  it('the Services row reads Transcripts', () => {
    expect(SERVICE_LABEL.logging).toBe('Transcripts')
  })

  it('a stretch that was not indexed is drawn in an open conversation as "Not indexed while Indexing was off"; rows stored before keep their old words, and no screen compares them', () => {
    expect(read('src/main/logging/transcripts-worker.ts')).toContain("NOT_INDEXED_DIVIDER = 'Not indexed while Indexing was off'")
    // the page draws a row's own text (shared/logs-plain.ts dividerOf): nothing in the app's screens or shared code names these words
    const holders = SOURCE_FILES.filter((f) => /Not indexed while/.test(readFileSync(f, 'utf8'))).map(rel)
    expect(holders).toEqual(['src/main/logging/transcripts-worker.ts'])
  })
})
