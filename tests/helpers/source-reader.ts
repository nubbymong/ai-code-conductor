// The one reader of the app's own source for the guards that count something in
// it: which files count, what is a comment and what is a string. Read by
// tests/unit/architecture/provider-name-ratchet.test.ts (names compared) and
// tests/unit/architecture/closed-harness-lists.test.ts (lists of the assistants
// written out), so both read the same files the same way. Reads source files
// only; nothing is started.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { PROVIDER_IDS } from '../../src/shared/providers/ids'

export const ROOT = resolve(__dirname, '..', '..')
export const readSource = (file: string): string => readFileSync(resolve(ROOT, ...file.split('/')), 'utf8')

/** The folders whose code is counted. */
export const SCOPES = ['src/main', 'src/renderer', 'src/shared', 'src/preload'] as const
/** Each provider's own package: read for the constants it exports, and never counted. */
export const LEFT_OUT: readonly string[] = ['src/main/providers/', ...PROVIDER_IDS.map((id) => `src/renderer/providers/${id}/`)]
const inScope = (file: string): boolean => SCOPES.some((s) => file.startsWith(`${s}/`))
export const isCounted = (file: string): boolean => inScope(file) && !LEFT_OUT.some((l) => file.startsWith(l))

export interface Source { file: string; text: string }

export const isProviderName = (s: string): boolean => (PROVIDER_IDS as readonly string[]).includes(s)

/** The words a regular expression may follow (after any other word, `/` divides). */
const BEFORE_A_REGEX = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await'])

/**
 * `text` as code alone: every comment blanked, and the text of every string
 * and template literal that is not exactly a word `keep` keeps (a provider
 * name, when not told otherwise). A blanked character becomes a space and line
 * breaks stay, so every line keeps its place. Strings, template literals
 * (with what their `${}` hold, which is code) and regular expressions are
 * stepped over whole: a `//` inside one starts no comment, and a quote inside
 * a comment or a regular expression opens no string.
 */
export function codeOf(text: string, keep: (s: string) => boolean = isProviderName): string {
  const out = text.split('')
  const n = text.length
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to && k < n; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
  }
  /** How far a backslash at `at` reaches: over the one character it escapes,
   *  or over a whole line break, so a checkout with either kind reads alike. */
  const escaped = (at: number): number => (text[at + 1] === '\r' && text[at + 2] === '\n' ? 3 : 2)
  /** One entry for each `${` that is open: how many `{` are open inside it. */
  const braces: number[] = []
  /** The last piece of code passed: a word, a punctuation mark, or `value`
   *  for the end of a string, a template literal or a regular expression. */
  let last = ''
  let lastAt = -1
  let i = 0
  /** From inside a template literal (`opened`: just past its backtick) to its
   *  closing backtick, or to the next `${`, where code starts again. */
  const templateText = (opened: boolean): void => {
    const from = i
    while (i < n) {
      const c = text[i]
      if (c === '\\') { i += escaped(i); continue }
      if (c === '`') {
        if (!(opened && keep(text.slice(from, i)))) blank(from, i)
        i++
        last = 'value'
        return
      }
      if (c === '$' && text[i + 1] === '{') {
        blank(from, i)
        i += 2
        braces.push(0)
        last = '{'
        lastAt = i - 1
        return
      }
      i++
    }
    blank(from, n)
  }
  /** Whether a `/` here starts a regular expression (and does not divide). */
  const regexMayStart = (): boolean => {
    if (last === '') return true
    if (last === 'value') return false
    if (/^[\w$]/.test(last)) return BEFORE_A_REGEX.has(last)
    if (last === ')' || last === ']') return false
    if ((last === '+' || last === '-') && text[lastAt - 1] === last) return false
    if (last === '!' && /[\w$)\]]/.test(text[lastAt - 1] ?? '')) return false
    return true
  }
  while (i < n) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      const to = end < 0 ? n : end
      blank(i, to)
      i = to
      continue
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      const to = end < 0 ? n : end + 2
      blank(i, to)
      i = to
      continue
    }
    if (c === '\'' || c === '"') {
      const from = ++i
      while (i < n && text[i] !== c && text[i] !== '\n') i += text[i] === '\\' ? escaped(i) : 1
      if (!keep(text.slice(from, i))) blank(from, i)
      if (text[i] === c) i++
      last = 'value'
      continue
    }
    if (c === '`') { i++; templateText(true); continue }
    if (c === '/') {
      if (regexMayStart()) {
        let j = i + 1
        let inClass = false
        let closed = false
        for (; j < n && text[j] !== '\n'; j++) {
          const r = text[j]
          if (r === '\\') { j++; continue }
          if (inClass) { if (r === ']') inClass = false; continue }
          if (r === '[') { inClass = true; continue }
          if (r === '/') { closed = true; break }
        }
        if (closed) {
          i = j + 1
          while (i < n && /[A-Za-z]/.test(text[i])) i++
          last = 'value'
          continue
        }
      }
      last = c
      lastAt = i
      i++
      continue
    }
    if (c === '{') {
      if (braces.length) braces[braces.length - 1]++
      last = c
      lastAt = i
      i++
      continue
    }
    if (c === '}') {
      if (braces.length && braces[braces.length - 1] === 0) { braces.pop(); i++; templateText(false); continue }
      if (braces.length) braces[braces.length - 1]--
      last = c
      lastAt = i
      i++
      continue
    }
    if (/[\w$]/.test(c)) {
      let j = i + 1
      while (j < n && /[\w$]/.test(text[j])) j++
      last = text.slice(i, j)
      lastAt = j - 1
      i = j
      continue
    }
    if (/\s/.test(c)) { i++; continue }
    last = c
    lastAt = i
    i++
  }
  return out.join('')
}

/** The line of `code` that `index` stands on, from 1. */
export function lineAt(code: string, index: number): number {
  let line = 1
  for (let at = code.indexOf('\n'); at >= 0 && at < index; at = code.indexOf('\n', at + 1)) line++
  return line
}

/** `sources` split into the files counted and the ones only read. */
export function select(sources: ReadonlyArray<Source>): { counted: Source[]; elsewhere: Source[] } {
  return { counted: sources.filter((s) => isCounted(s.file)), elsewhere: sources.filter((s) => !isCounted(s.file)) }
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) sourceFiles(full, out)
    else if (/\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

/** Every file in the folders counted, with its text: the ones counted and the ones only read. */
export function readSources(): Source[] {
  return SCOPES.flatMap((dir) => sourceFiles(join(ROOT, ...dir.split('/'))))
    .map((full) => ({ file: relative(ROOT, full).split(sep).join('/'), text: readFileSync(full, 'utf8') }))
}
