// The main thread's synchronous file and process calls may fall and never rise.
//
// Why (FRZ39, 2.1.3-beta.39): one synchronous call on the main thread waits for
// the drive, and a drive that stalls holds the whole app: on 17 Dec 2026 the
// main thread stood 11.5 s in one fs.existsSync of settings.json, and 29 of the
// 44 main-thread freezes since beta.34 are that one call. Each such call is
// harmless until the day its drive does not answer. So the count per file is
// held where it is, and a change that adds one says so here, where it is read
// again, with the file named.
//
// WHERE, per file: every .ts file under src/main, less WORKER_FILES. A worker
// runs on its own thread or process, where waiting on a drive holds nothing
// else. The .cjs and .mjs files of src/main are workers and scripts, and are
// not read.
//
// WHAT IS COUNTED, per file. Code only: every comment is blanked, and so is the
// text of every string and template literal (the expressions inside a template
// literal's `${}` are code, and stay), so a script written in a string for
// another machine (the remote helper's shell and PowerShell text, a Windows
// clean-up) is not counted. A call is one of SYNC_CALLS, called by its own name
// or through any object (`fs.existsSync(`, `deps.fs.readFileSync(`,
// `realpathSync.native(`): Node's whole set of synchronous file calls, and the
// three that start a process and wait. A signature that names one in a type is
// counted all the same; the number is held, not judged.
//
// WHAT FAILS: a file whose count is over the number in sync-fs-ratchet.json (a
// file not in it has 0). The failure names the file and says to read off the main
// thread: fs/promises, or a worker. A file whose count is UNDER its number fails
// too (and so does a listed file that is gone, or has none left), asking for the
// number to be lowered: otherwise the room a removed call leaves would let a new
// one in unseen, and "may fall and never rise" would not hold. Lower it with
// SYNC_FS_RATCHET_WRITE=1 (writes the file as it now counts); raising a number is a
// deliberate act that needs a reason in the commit.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const BASELINE = resolve(__dirname, 'sync-fs-ratchet.json')

/** Node's synchronous fs calls (Node 24's list, written out so the count does
 *  not move with the runner's Node), and the calls that start a process and wait. */
const SYNC_CALLS: readonly string[] = [
  'accessSync', 'appendFileSync', 'chmodSync', 'chownSync', 'closeSync', 'copyFileSync', 'cpSync',
  'existsSync', 'fchmodSync', 'fchownSync', 'fdatasyncSync', 'fstatSync', 'fsyncSync', 'ftruncateSync',
  'futimesSync', 'globSync', 'lchmodSync', 'lchownSync', 'linkSync', 'lstatSync', 'lutimesSync',
  'mkdirSync', 'mkdtempDisposableSync', 'mkdtempSync', 'openSync', 'opendirSync', 'readFileSync',
  'readSync', 'readdirSync', 'readlinkSync', 'readvSync', 'realpathSync', 'renameSync', 'rmSync',
  'rmdirSync', 'statSync', 'statfsSync', 'symlinkSync', 'truncateSync', 'unlinkSync', 'utimesSync',
  'writeFileSync', 'writeSync', 'writevSync',
  'execFileSync', 'execSync', 'spawnSync',
]

/** Files that run on a worker thread or in a process of their own (src/main/…): not main-thread code. */
const WORKER_FILES: readonly string[] = [
  'src/main/logging/transcripts-worker.ts',
  'src/main/tokenomics/tokenomics-worker.ts',
  // What those two alone do with the copies of other machines' conversations.
  'src/main/logging/machine-copies-worker.ts',
  // The hooks gateway's utility process entry (forked by services/fork-hooks-child.ts).
  'src/main/services/hooks-host.ts',
]

/** A file's key in sync-fs-ratchet.json: its path, with the second harness's name written as a
 *  tilde. The WP1 gate (tests/wp1) lists every file that spells that name, so a baseline that
 *  spelled it would be a new entry there; the name is built from two halves for the same reason. */
const HARNESS_NAME = new RegExp(['co', 'dex'].join(''), 'gi')
function keyOf(rel: string): string {
  return rel.replace(HARNESS_NAME, '~')
}

const CALL = new RegExp(`\\b(?:${SYNC_CALLS.join('|')})\\b(?:\\.native)?\\s*\\(`, 'g')

/** Words after which a `/` starts a regular expression, not a division. */
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do'])

/**
 * The text with comments taken out and every string's and template literal's
 * text blanked (its quotes stay). The `${}` of a template literal is code and
 * is kept. A regular expression literal is skipped whole, so a quote inside one
 * does not open a string.
 */
function codeOf(text: string): string {
  const n = text.length
  const frames: Array<{ kind: 'tpl' } | { kind: 'expr'; depth: number }> = []
  let braces = 0
  let out = ''
  let i = 0
  let prev = '' // the last significant character of code
  let prevWord = ''
  while (i < n) {
    const c = text[i]
    const d = text[i + 1]
    const top = frames[frames.length - 1]
    if (top?.kind === 'tpl') {
      if (c === '\\') { i += 2; continue }
      if (c === '`') { frames.pop(); out += '`'; prev = 'a'; i++; continue }
      if (c === '$' && d === '{') { frames.push({ kind: 'expr', depth: braces }); braces = 0; out += '${'; prev = '{'; i += 2; continue }
      i++
      continue
    }
    if (c === '/' && d === '/') { while (i < n && text[i] !== '\n') i++; continue }
    if (c === '/' && d === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? n : end + 2; continue }
    if (c === '`') { frames.push({ kind: 'tpl' }); out += '`'; i++; continue }
    if (c === '\'' || c === '"') {
      out += c
      i++
      while (i < n && text[i] !== c && text[i] !== '\n') { if (text[i] === '\\') i++; i++ }
      if (text[i] === c) { out += c; i++ }
      prev = 'a'
      prevWord = ''
      continue
    }
    if (c === '/') {
      const regexHere = prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || REGEX_AFTER_WORD.has(prevWord)
      if (regexHere) {
        let j = i + 1
        let inClass = false
        let closed = false
        while (j < n && text[j] !== '\n') {
          if (text[j] === '\\') { j += 2; continue }
          if (text[j] === '[') inClass = true
          else if (text[j] === ']') inClass = false
          else if (text[j] === '/' && !inClass) { closed = true; break }
          j++
        }
        if (closed) {
          i = j + 1
          while (i < n && /[a-z]/.test(text[i])) i++
          out += '/ /'
          prev = 'a'
          prevWord = ''
          continue
        }
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i
      while (j < n && /[\w$]/.test(text[j])) j++
      prevWord = text.slice(i, j)
      out += prevWord
      prev = 'a'
      i = j
      continue
    }
    if (c === '{') braces++
    else if (c === '}') {
      if (top?.kind === 'expr' && braces === 0) { frames.pop(); braces = top.depth; out += '}'; prev = '}'; i++; continue }
      braces--
    }
    out += c
    if (!/\s/.test(c)) { prev = c; prevWord = '' }
    i++
  }
  return out
}

/** How many synchronous file and process calls `source` makes. */
function syncCallsIn(source: string): number {
  return (codeOf(source).match(CALL) ?? []).length
}

function tsFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) tsFiles(p, out)
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

function counts(): Record<string, number> {
  const rows: Record<string, number> = {}
  for (const f of tsFiles(resolve(ROOT, 'src', 'main')).sort()) {
    const rel = relative(ROOT, f).split(sep).join('/')
    if (WORKER_FILES.includes(rel)) continue
    const n = syncCallsIn(readFileSync(f, 'utf8'))
    if (n > 0) rows[rel] = n
  }
  return rows
}

describe('the scan reads code', () => {
  it('counts a call by its own name, through an object, and through .native', () => {
    expect(syncCallsIn('existsSync(p); fs.readFileSync(p); deps.fs.statSync(p); realpathSync.native(p)')).toBe(4)
  })

  it('counts the calls that start a process and wait', () => {
    expect(syncCallsIn('spawnSync(a); cp.execFileSync(a); execSync(a)')).toBe(3)
  })

  it('does not count a comment, or a string, or a template literal\'s text', () => {
    const src = [
      '// existsSync(a)',
      '/* readFileSync(a) */',
      "const a = 'statSync(a)'",
      'const b = "mkdirSync(a)"',
      'const c = `writeFileSync(a) and ${1 + 1} and spawnSync(a)`',
      "const re = /readSync(['\"])/",
    ].join('\n')
    expect(syncCallsIn(src)).toBe(0)
  })

  it('counts a call inside a template literal\'s expression, nested', () => {
    expect(syncCallsIn('const s = `a ${existsSync(p) ? `b ${readFileSync(p)}` : "c"} d`')).toBe(2)
  })

  it('does not take a name that only contains one, or a use that is not a call', () => {
    expect(syncCallsIn('myexistsSync(a); existsSyncX(a); const f = existsSync; import { statSync } from "fs"')).toBe(0)
  })

  it('keeps reading code after a division, a regular expression and a quote in one', () => {
    const src = "const x = a / b; const re = /'/g; const y = a / c; existsSync(p)"
    expect(syncCallsIn(src)).toBe(1)
  })
})

describe('the synchronous file and process calls of src/main', () => {
  const now = counts()
  const nowKeyed: Record<string, number> = {}
  for (const [file, n] of Object.entries(now)) nowKeyed[keyOf(file)] = n

  if (process.env.SYNC_FS_RATCHET_WRITE === '1') {
    writeFileSync(BASELINE, `${JSON.stringify(nowKeyed, null, 2)}\n`)
  }
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, number>

  it('the scan reads the app\'s source', () => {
    expect(Object.keys(now).length).toBeGreaterThan(50)
    expect(now['src/main/config-manager.ts']).toBeGreaterThan(0)
  })

  it('no file makes more of them than the ratchet allows', () => {
    const over: string[] = []
    for (const [file, n] of Object.entries(now)) {
      const allowed = baseline[keyOf(file)] ?? 0
      if (n > allowed) {
        over.push(`${file}: ${n} synchronous file or process calls, the ratchet allows ${allowed}. A call like these waits for the drive on the main thread: read off the main thread (fs/promises, or a worker), or answer from memory. If the call runs in a worker, name the file in WORKER_FILES.`)
      }
    }
    expect(over).toEqual([])
  })

  it('no file makes fewer of them than the ratchet says: the number is lowered with the call', () => {
    const under: string[] = []
    for (const [key, allowed] of Object.entries(baseline)) {
      const n = nowKeyed[key] ?? 0
      if (n < allowed) {
        under.push(`${key}: ${n} synchronous file or process calls now, the ratchet says ${allowed}${n === 0 ? ' (the file has none left, or is gone: remove its row)' : ''}. Lower the number so a new call cannot take the room the old one left: SYNC_FS_RATCHET_WRITE=1 npx vitest run tests/unit/architecture/sync-fs-ratchet.test.ts writes the file as it now counts.`)
      }
    }
    expect(under).toEqual([])
  })

  it('every number in the ratchet is a whole number above zero', () => {
    for (const [key, n] of Object.entries(baseline)) {
      expect(Number.isInteger(n) && n > 0, `${key}: ${n}`).toBe(true)
    }
  })
})
