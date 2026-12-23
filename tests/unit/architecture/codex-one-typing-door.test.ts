// One rule types a text into Codex (2.1.3-beta.42, #853):
// src/main/providers/codex/composer-submit.ts. The window asks main
// (pty:submitCommand, pty:submitPrompt); it reads Codex's footer to show the
// model, the level and Plan mode, and decides nothing about typing. Until
// beta.42 the window held a second rule of its own for Compact and /plan on
// this computer, and the two could part. In main, two named checks of Codex's
// screen stand beside the rule: the picture key is pressed only at a ready,
// empty prompt, and the Watchdog holds an automated line back before it hands
// it to the rule. No third reader of the screen's kind is let in unnamed.
//
// WHAT IS READ: every source file under src, with its comments taken out, so a
// note that names a reader for the record is not a use.
//
// WHAT FAILS:
//  - a reader that answers "does the composer hold exactly this" used anywhere
//    but that one module (and where it is defined);
//  - the submit rule called from anywhere but the session's screen module;
//  - the window or the preload using any reader of the composer;
//  - a file of main reading what kind of screen Codex shows that is not named
//    below with its reason;
//  - the window writing one of Codex's control lines into a session itself.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const RULE = 'src/main/providers/codex/composer-submit.ts'
const DEFINED_IN = 'src/shared/codex-screen.ts'
const CALLER = 'src/main/providers/codex/session-screen.ts'
/** What says whether a typed text is at the prompt, whole and alone. */
const VERDICTS = ['codexTextTyped', 'codexCommandTyped', 'codexPastedContentShown', 'codexPromptBoxText']
/** Every reader of the composer: none of them is the window's. */
const COMPOSER_READERS = [...VERDICTS, 'readCodexScreen', 'codexComposerDraft']
/** The files of main that may read what kind of screen Codex shows, each with
 *  its reason: any other one would be a gate of its own on what is typed. */
const SCREEN_READERS_IN_MAIN: Readonly<Record<string, string>> = {
  [RULE]: 'the one rule that types a text',
  [CALLER]: "the picture key's own check: the key is pressed only at a ready, empty prompt",
  'src/main/watchdog/codex-patterns.ts': "the Watchdog's own hold: whether an automated line may be sent at all, before the rule types it",
}
/** A write into a session with one of Codex's control lines in it. */
const WINDOW_TYPES_A_CONTROL_LINE = /(?:writeSessionInput|pty\.write)\s*\([^\n]*['"`]\/(?:compact|plan|model|permissions)\b/

/** The text with its comments taken out (quoted text is stepped over). */
function code(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; continue }
    if (c === '/' && next === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; continue }
    if (c === '\'' || c === '"' || c === '`') {
      out += c
      i++
      while (i < text.length && text[i] !== c) { if (text[i] === '\\') { out += text[i]; i++ } out += text[i] ?? ''; i++ }
      out += text[i] ?? ''
      i++
      continue
    }
    out += c
    i++
  }
  return out
}

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) sources(p, out)
    else if (/\.(ts|tsx|js|cjs|mjs)$/.test(e.name)) out.push(p)
  }
  return out
}

interface Source { rel: string; text: string }
const uses = (f: Source, name: string): boolean => new RegExp(`\\b${name}\\b`).test(f.text)

/** Every break of the rule in `files`, as "file: what". */
function breaks(files: readonly Source[]): string[] {
  const out: string[] = []
  for (const f of files) {
    const window = f.rel.startsWith('src/renderer/') || f.rel.startsWith('src/preload/')
    if (window) {
      for (const name of COMPOSER_READERS) if (uses(f, name)) out.push(`${f.rel}: the window uses ${name}`)
      if (WINDOW_TYPES_A_CONTROL_LINE.test(f.text)) out.push(`${f.rel}: the window types a control line`)
      continue
    }
    if (f.rel !== RULE && f.rel !== DEFINED_IN) for (const name of VERDICTS) if (uses(f, name)) out.push(`${f.rel}: uses ${name}`)
    if (f.rel !== RULE && f.rel !== CALLER && uses(f, 'submitToCodexComposer')) out.push(`${f.rel}: calls submitToCodexComposer`)
    if (f.rel.startsWith('src/main/') && !(f.rel in SCREEN_READERS_IN_MAIN) && uses(f, 'readCodexScreen')) out.push(`${f.rel}: reads Codex's screen`)
  }
  return out
}

describe('one place decides whether Codex may be typed into', () => {
  const files = sources(resolve(ROOT, 'src')).map((f) => ({ rel: relative(ROOT, f).split(sep).join('/'), text: code(readFileSync(f, 'utf8')) }))
  const at = (rel: string): Source => files.find((f) => f.rel === rel)!

  it('the scan reads the app\'s source, and the rule and its caller are where it says', () => {
    expect(files.length).toBeGreaterThan(100)
    for (const name of VERDICTS) expect(uses(at(RULE), name), name).toBe(true)
    expect(uses(at(CALLER), 'submitToCodexComposer')).toBe(true)
  })

  it('nothing else decides it, and the window types no control line', () => {
    expect(breaks(files)).toEqual([])
  })

  it('every file named as a reader of the screen still is one', () => {
    for (const rel of Object.keys(SCREEN_READERS_IN_MAIN)) expect(uses(at(rel), 'readCodexScreen'), rel).toBe(true)
  })

  it('control: a second rule, a second caller, a gate of its own and a window that types are each seen', () => {
    const made = (rel: string, text: string): string[] => breaks([{ rel, text: code(text) }])
    expect(made('src/main/x.ts', 'if (codexTextTyped(lines, text)) write(\'\\r\')')).toEqual(['src/main/x.ts: uses codexTextTyped'])
    expect(made('src/main/x.ts', 'await submitToCodexComposer(text, deps, {})')).toEqual(['src/main/x.ts: calls submitToCodexComposer'])
    expect(made('src/main/x.ts', 'if (readCodexScreen(lines).screen === \'ready\') write(text)')).toEqual(["src/main/x.ts: reads Codex's screen"])
    expect(made('src/renderer/x.ts', 'if (readCodexScreen(lines).screen === \'ready\') go()')).toEqual(['src/renderer/x.ts: the window uses readCodexScreen'])
    expect(made('src/renderer/x.ts', 'writeSessionInput(id, \'/compact\\r\')')).toEqual(['src/renderer/x.ts: the window types a control line'])
    expect(made('src/renderer/x.ts', 'window.electronAPI.pty.write(id, "/plan")')).toEqual(['src/renderer/x.ts: the window types a control line'])
    // A comment that names one is no use of it.
    expect(made('src/main/x.ts', '// codexTextTyped is the rule\'s\n/* submitToCodexComposer */')).toEqual([])
  })
})
