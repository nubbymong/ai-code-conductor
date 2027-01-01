// A process number a program wrote to a file is read through writtenPid
// (tests/helpers/started-processes.ts), which waits until all of it is there.
// Read by hand, the file can be there and still empty (Number('') is 0, and
// signal 0 to 0 answers "there" whatever runs), or hold the first digits only.
//
// This reads every script under tests/ and fails on a read by hand, which it
// knows by three shapes: a file read whose path names a pid; a name that says pid
// (a variable, with its type or without, or a property) set to the number a file
// read gives; and the same with the file's text put into a variable first. It has
// no list of files it passes. It does not see a read under other names: a small
// reader function, an import given another name, a path and a variable that do not
// say pid, a type that is more than words (number[]). Nor a number made of the text
// in another way (String(), JSON.parse, Math.trunc, .then(Number)), made more than
// ten lines after the read, set without a name (an entry of a list) or behind a
// condition other than `there ? number : 0` on one line (the question turned round,
// &&, a comma in it). Nor one that arrives another way (a program's output, a field
// of a record, a command run on another machine).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const TESTS = join(__dirname, '..', '..')

/** `pid` as a word of a name or of a file name (`child.pid`, `pidFile`, `helperPid`), not as part of one (`rapid`). */
const NAMES_PID = /(?<![A-Za-z])pid|Pid|PID/

/** A type: one word, or several with | between them. */
const TYPE = '\\w+(?:\\s*\\|\\s*\\w+)*'
/**
 * The name of a variable (with its type or without) or of a property (in quotes or without) that is set to `value`, or to
 * it behind a question (`there ? value : 0`). The name is the match and the first group; what follows it, up to the end of
 * `value`, is the second, only looked at, so that a nearer name on the same line is tried too.
 */
const setTo = (value: string): RegExp =>
  new RegExp(`(?<![\\w$])([\\w$]+)(?=(['"]?\\s*(?::\\s*${TYPE}\\s*=(?![=>])|=(?![=>])|:)\\s*(?:[^\\n;,]{1,160}?\\?\\s*)?${value}))`, 'g')
/** What makes a number of a text, up to the text. */
const TO_NUMBER = '(?:Number\\.parseInt|Number|parseInt|\\+)\\s*(?:\\(\\s*)*'

/** The text of the first argument of the call whose `(` is at `open`. */
function firstArgument(text: string, open: number): string {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++
    } else if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') {
      if (--depth === 0) return text.slice(open + 1, i)
    } else if (c === ',' && depth === 1) return text.slice(open + 1, i)
  }
  return text.slice(open + 1)
}

/** The lines of `text`, numbered, that read a process number by hand. Comment lines are passed over. */
function byHand(text: string): string[] {
  const lines = text.split('\n')
  const found = new Map<number, string>()
  const note = (at: number): void => {
    const line = text.slice(0, at).split('\n').length
    const src = lines[line - 1].trim()
    if (!/^(\/\/|\/?\*)/.test(src)) found.set(line, `${line}: ${src}`)
  }
  // The path of a read whose own parenthesis is the last character of the match (or of what the match looked at).
  const pathOf = (read: RegExpExecArray): string => firstArgument(text, read.index + read[0].length + (read[2]?.length ?? 0) - 1)
  // A process's own files under /proc are not a number a program wrote.
  const ofProc = (read: RegExpExecArray): boolean => pathOf(read).includes('/proc/')
  // A file read whose path names a pid.
  for (const m of text.matchAll(/\breadFile(?:Sync)?\(/g)) {
    if (NAMES_PID.test(pathOf(m)) && !ofProc(m)) note(m.index)
  }
  // A name that says pid, set to the number a file read gives, whatever the file is called.
  for (const m of text.matchAll(setTo(`${TO_NUMBER}(?:await\\s+)?(?:\\(\\s*)*(?:await\\s+)?(?:[\\w$]+\\.)*readFile(?:Sync)?\\(`))) {
    if (NAMES_PID.test(m[1]) && !ofProc(m)) note(m.index)
  }
  // The same, with the file's text in a variable first: looked for in the ten lines after the read.
  for (const m of text.matchAll(new RegExp(`(?<![\\w$])([\\w$]+)(?:\\s*:\\s*${TYPE})?\\s*=\\s*(?:await\\s+)?(?:\\(\\s*)*(?:await\\s+)?(?:[\\w$]+\\.)*readFile(?:Sync)?\\(`, 'g'))) {
    if (ofProc(m)) continue
    const after = text.slice(m.index).split('\n').slice(0, 11).join('\n')
    for (const n of after.matchAll(setTo(`${TO_NUMBER}${m[1].replace(/\$/g, '\\$&')}\\b`))) {
      if (NAMES_PID.test(n[1])) note(m.index + n.index)
    }
  }
  return [...found.values()]
}

describe('a process number a program wrote is read through writtenPid', () => {
  // SYNC and ASYNC stand for the two file reads, so that this file holds none of the shapes it looks for.
  const code = (sample: string): string => sample.replace(/ASYNC\(/g, 'readFile(').replace(/SYNC\(/g, 'readFileSync(')

  it.each([
    'const pids = [seen().pid, Number(fs.SYNC(path.join(dir, \'child.pid\'), \'utf8\'))]',
    'return Number(SYNC(pidFile(), \'utf8\'))',
    'try { pid = Number(fsMod.SYNC(pidFile, \'utf8\')) } catch { /* not written yet */ }',
    'const text = SYNC(pidFile, \'utf-8\')\nreturn /^[1-9][0-9]*$/.test(text) ? Number(text) : undefined',
    'const again = Number(SYNC(pidFile, \'utf-8\').trim())',
    'const pid = Number(fs.SYNC(helperPid, \'utf8\'))',
    'const loginPid = Number(fs.SYNC(path.join(dir, \'login.pid\'), \'utf8\'))',
    'expect(await goneWithin(Number(fs.SYNC(path.join(homeOf(id), \'app-server.pid\'), \'utf8\')), 5_000)).toBe(true)',
    'const shellPid = Number(fs.SYNC(path.join(home, \'shell-pid\'), \'utf8\'))',
    'const childPid = Number(fs.SYNC(out, \'utf8\').trim())',
    'const pid = parseInt(await fs.promises.ASYNC(file, \'utf8\'), 10)',
    'const pid: number = Number(SYNC(file, \'utf8\'))',
    'let pid: number | undefined = Number(SYNC(file, \'utf8\'))',
    'let pid: number | null = Number(SYNC(file, \'utf8\'))',
    'const pid = fs.existsSync(file) ? Number(fs.SYNC(file, \'utf8\')) : 0',
    'const rec = { pid: there ? Number(SYNC(file, \'utf8\')) : 0 }',
    'const read = (f) => { const pid = existsSync(f) ? Number(SYNC(f, \'utf8\')) : 0 }',
    'if (mode === 1) pid = existsSync(file) ? Number(SYNC(file, \'utf8\')) : 0',
    'return { pid: Number(SYNC(file, \'utf8\')), name }',
    'return { \'pid\': Number(SYNC(file, \'utf8\')), name }',
    'const pid = Number((await ASYNC(file, \'utf8\')).trim())',
    'const text = SYNC(file, \'utf8\')\nconst pid = Number(text)',
    'const text: string | null = SYNC(file, \'utf8\')\nconst pid = text ? Number(text) : 0',
    'const text: string = await ASYNC(file, \'utf8\')\nif (!text) return null\nreturn { childPid: parseInt(text.trim(), 10) }',
  ])('finds the read by hand in: %s', (sample) => {
    expect(byHand(code(sample))).toHaveLength(1)
  })

  it('passes what is no read by hand', () => {
    expect(byHand(code([
      'const pid = await writtenPid(path.join(dir, \'child.pid\'))',
      'const state = fs.SYNC(`/proc/${pid}/stat`, \'utf8\')',
      'setTimeout(done, Number(fs.SYNC(path.join(home, \'HANG\'), \'utf8\')))',
      'fs.writeFileSync(path.join(dir, \'child.pid\'), String(child.pid) + \'\\n\')',
      'const stat = fs.SYNC(\'/proc/\' + child + \'/stat\', \'utf8\')\nconst parentPid = Number(stat.split(\' \')[3])',
      'const groupPid = Number(fs.SYNC(`/proc/${child}/stat`, \'utf8\').split(\' \')[4])',
      'return { pid: child.pid, lines: there ? Number(SYNC(count, \'utf8\')) : 0 }',
      'return child.pid === want ? Number(SYNC(count, \'utf8\')) : 0',
      'const count = SYNC(file, \'utf8\')\nreturn pids.map(pid => pid > 1 ? Number(count) : 0)',
      'const rapidly = Number(fs.SYNC(count, \'utf8\'))',
      'const text = fs.SYNC(count, \'utf8\')\nconst lines = Number(text)',
      '// const pid = Number(fs.SYNC(pidFile, \'utf8\'))',
    ].join('\n')))).toEqual([])
  })

  it('looks through a long run of spaces or of letters at once', () => {
    const from = performance.now()
    for (const start of ['a:', 'a', 'pid: number', 'pid = x']) expect(byHand(`${start}${' '.repeat(4000)}`)).toEqual([])
    expect(byHand('a'.repeat(400_000))).toEqual([])
    expect(performance.now() - from).toBeLessThan(5_000)
  })

  it('no test reads one by hand', () => {
    const offenders: string[] = []
    let looked = 0
    for (const entry of readdirSync(TESTS, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.(c|m)?[jt]sx?$/.test(entry.name)) continue
      const file = join(entry.parentPath, entry.name)
      if (file.split(sep).includes('node_modules')) continue
      looked++
      for (const hit of byHand(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))) offenders.push(`${relative(TESTS, file).split(sep).join('/')}:${hit}`)
    }
    expect(looked).toBeGreaterThan(1000)
    expect(offenders, 'read it with writtenPid (tests/helpers/started-processes.ts)').toEqual([])
  })
})
