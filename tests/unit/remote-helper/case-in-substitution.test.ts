/**
 * 2.1.3-beta.25 CI (macOS): no shell text the app runs on a host holds a
 * `case` pattern without its leading `(` inside a command substitution.
 *
 * macOS runs bash 3.2 as /bin/sh. That bash finds the end of `$( ... )` by
 * counting `(` and `)` (past quotes and nested substitutions) and knows
 * nothing else, so a case pattern's bare `)` ends the substitution there and
 * the rest of the line is a syntax error. The Check's `sweep` held one (the
 * size of a session folder's files, FOLDER_BYTES):
 * `/bin/sh -c` on a Mac answered "syntax error near unexpected token `;;'"
 * and the Check failed outright, while every later bash (Linux CI, RHEL 8's
 * 4.4) read it as meant. A pattern written with its leading `(`, which POSIX
 * allows and every sh takes (`case $s in (a|b) ...;; esac`), keeps the
 * parentheses balanced, so the count ends the substitution where the parser
 * does. Backticks are held to the same rule as a policy, stricter than bash
 * 3.2 needs: it reads a backtick body without counting parentheses, so a bare
 * case directly inside backticks parses there; only a `$( )` nested inside one
 * is counted.
 *
 * The shell texts read here are every fixed script (scripts.ts), with the
 * text the probe and the sign-out hand a login shell (`${v}(`, where
 * `v="$"`), and the tmux stage script (ssh-tmux-stage.ts). A `case` needs
 * its `esac`, so a source file under src/ whose code (its comments aside)
 * holds an `esac` must have its texts on this list: a new one cannot be left
 * out. sweep-earlier-helpers-sh.test.ts runs the sweep on a real /bin/sh,
 * which on the macOS CI runner is that bash 3.2.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { SCRIPT_NAMES, scriptText } from '../../../src/main/remote-helper/scripts'
import { buildTmuxStageScript } from '../../../src/main/ssh-tmux-stage'
import { LOGIN_CLI_TAIL, OTHER_POST_CONNECT_CLI_WRAPPER, POST_CONNECT_CLI_WRAPPER } from '../../../src/main/remote-helper/session'

const ROOT = path.resolve(__dirname, '..', '..', '..')

/** From `i` (just past an opening `'`), the index just past its closing one. */
function pastSingle(t: string, i: number): number {
  const j = t.indexOf('\'', i)
  return j < 0 ? t.length : j + 1
}

/** From `i` (just past an opening `"`), the index just past its closing one;
 *  the substitutions in it go to `subs`. */
function pastDouble(t: string, i: number, subs: string[]): number {
  while (i < t.length) {
    const c = t[i]
    if (c === '\\') i += 2
    else if (c === '"') return i + 1
    else if (c === '`') i = pastBacktick(t, i + 1, subs)
    else if (c === '$' && t[i + 1] === '(') i = pastDollarParen(t, i + 2, subs)
    else i++
  }
  return i
}

/** From `i` (just past an opening backtick), the index just past its closing
 *  one; its text goes to `subs`, and the substitutions in it. */
function pastBacktick(t: string, i: number, subs: string[]): number {
  let j = i
  while (j < t.length && t[j] !== '`') j += t[j] === '\\' ? 2 : 1
  const inner = t.slice(i, Math.min(j, t.length))
  subs.push(inner)
  collect(inner, subs)
  return j + 1
}

/** From `i` (just past `$(`), the index just past the `)` bash 3.2 ends the
 *  substitution at: it counts `(` and `)`, past quotes and nested
 *  substitutions, and nothing else, so a case pattern's bare `)` ends it.
 *  Its text goes to `subs` (an arithmetic `$(( ))`'s does not). */
function pastDollarParen(t: string, i: number, subs: string[]): number {
  const arithmetic = t[i] === '('
  let depth = 1
  let j = i
  while (j < t.length) {
    const c = t[j]
    if (c === '\\') { j += 2; continue }
    if (c === '\'') { j = pastSingle(t, j + 1); continue }
    if (c === '"') { j = pastDouble(t, j + 1, subs); continue }
    if (c === '`') { j = pastBacktick(t, j + 1, subs); continue }
    if (c === '$' && t[j + 1] === '(') { j = pastDollarParen(t, j + 2, subs); continue }
    if (c === '(') depth++
    else if (c === ')' && --depth === 0) break
    j++
  }
  if (!arithmetic) subs.push(t.slice(i, Math.min(j, t.length)))
  return j + 1
}

/** Every command substitution's text in `t` (`$( )` and backticks, nested
 *  ones too), as bash 3.2 reads where each ends. */
function collect(t: string, subs: string[]): string[] {
  let i = 0
  while (i < t.length) {
    const c = t[i]
    if (c === '\\') i += 2
    else if (c === '\'') i = pastSingle(t, i + 1)
    else if (c === '"') i = pastDouble(t, i + 1, subs)
    else if (c === '`') i = pastBacktick(t, i + 1, subs)
    else if (c === '$' && t[i + 1] === '(') i = pastDollarParen(t, i + 2, subs)
    else i++
  }
  return subs
}

/** `t` with each quoted span and nested substitution blanked to `x`s, so
 *  only this level's words and operators are left to read. */
function blanked(t: string): string {
  let out = ''
  let i = 0
  while (i < t.length) {
    const c = t[i]
    let end = i + 1
    if (c === '\\') end = i + 2
    else if (c === '\'') end = pastSingle(t, i + 1)
    else if (c === '"') end = pastDouble(t, i + 1, [])
    else if (c === '`') end = pastBacktick(t, i + 1, [])
    else if (c === '$' && t[i + 1] === '(') end = pastDollarParen(t, i + 2, [])
    else { out += c; i++; continue }
    end = Math.min(end, t.length)
    out += 'x'.repeat(end - i)
    i = end
  }
  return out
}

/** The case patterns in a substitution's text that do not open with `(`:
 *  the first word after a `case <word> in`, and after each `;;`, that is
 *  neither `(...` nor `esac`. One cut short where bash 3.2 ends the
 *  substitution shows here as its first pattern. */
function barePatterns(sub: string): string[] {
  const b = blanked(sub)
  const bad: string[] = []
  const check = (from: number): void => {
    const rest = b.slice(from).replace(/^\s+/, '')
    if (rest.startsWith('(') || /^esac(?=[\s;&|)}]|$)/.test(rest)) return
    const at = b.length - rest.length
    bad.push(sub.slice(at, at + 40))
  }
  for (const m of b.matchAll(/(?:^|[\s;&|(){}])case\s+\S+\s+in(?=\s|$)/g)) check(m.index! + m[0].length)
  for (const m of b.matchAll(/;;/g)) check(m.index! + 2)
  return bad
}

/** The bare case patterns in every command substitution in `text`. A login
 *  shell's text a script builds with `v="$"` (`${v}(`) is read as the `$(`
 *  that shell gets. */
function bareInSubstitutions(text: string): string[] {
  const t = /(?:^|; )v="\$"/.test(text) ? text.replaceAll('${v}(', '$(') : text
  return collect(t, []).flatMap(barePatterns)
}

/** Every shell text the app runs on a host that holds a `case`, by the
 *  source file it is written in. */
const TEXTS: Record<string, Array<[string, string]>> = {
  'src/main/remote-helper/scripts.ts': SCRIPT_NAMES.map((n) => [n, scriptText(n)]),
  'src/main/ssh-tmux-stage.ts': [['tmux stage', buildTmuxStageScript('abc123')]],
  // 2.1.3-beta.26: a CLI tab's post-connect wrapper, run by the machine's login shell.
  // 2.1.3-beta.39 (lane LEG39, PR 2): the tail a fish or csh login shell hands to the machine's sh, and the wrapper a login shell of any other kind runs there.
  'src/main/remote-helper/session.ts': [['post-connect CLI wrapper', POST_CONNECT_CLI_WRAPPER], ['post-connect login-shell CLI tail', LOGIN_CLI_TAIL], ['post-connect CLI wrapper, other login shell', OTHER_POST_CONNECT_CLI_WRAPPER]],
}

/** A source file's text without its comment lines (`//`, `/*` and ` * `). A
 *  `/*` followed by anything other than a space, a `*` or the end of the line
 *  is template text (an absolute-path case pattern such as `/*)`), and so is
 *  a `*` followed by anything other than a space, a `/` or the end of the
 *  line, or by spaces and a `)` or a `|` (a case pattern such as `*)`, `* )`,
 *  `*.sh)` or `* | "")`), not a comment. */
function code(text: string): string {
  return text.split('\n').filter((l) => !/^\s*(\/\/|\/\*(?=[\s*]|$)|\*(?=\s|\/|$)(?!\s*[)|]))/.test(l)).join('\n')
}

describe('no shell text the app runs on a host holds a case pattern without its ( inside a command substitution (bash 3.2, macOS /bin/sh)', () => {
  it('every fixed script and the tmux stage script: each case pattern inside $( ) or backticks opens with (', () => {
    for (const [file, texts] of Object.entries(TEXTS)) {
      for (const [name, text] of texts) expect(bareInSubstitutions(text), `${file}: ${name}`).toEqual([])
    }
  })

  it('the Check\'s sweep, the script that failed on a Mac: its file sizes are summed by a case inside $( ), each of its patterns opening with (', () => {
    const sweep = scriptText('sweep')
    const sums = collect(sweep, []).filter((s) => s.includes('t=$((t+s))'))
    expect(sums).toHaveLength(1)
    expect(sums[0]).toContain('case "$s" in (')
    expect(sums[0].endsWith('echo $t; }')).toBe(true)
  })

  it('the check finds a bare pattern inside $( ) (where bash 3.2 misreads one) and, as a stricter policy, inside backticks, and none where the pattern is as meant', () => {
    // The sweep's line as it was: the pattern's ) ended the substitution.
    expect(bareInSubstitutions('z=$(ls | { t=0; while read -r s; do case "$s" in *[!0123456789]*|""|0?*) continue;; esac; t=$((t+s)); done; echo $t; }); z=$((z+0))')).toEqual(['*[!0123456789]*|""|0?*'])
    expect(bareInSubstitutions('z=$(ls | { t=0; while read -r s; do case "$s" in (*[!0123456789]*|""|0?*) continue;; esac; t=$((t+s)); done; echo $t; }); z=$((z+0))')).toEqual([])
    // A second pattern after ;; is held to it too, and a case nested in an arm.
    expect(bareInSubstitutions('x=$(case $a in (1) echo;; 2) echo;; esac)')).toHaveLength(1)
    expect(bareInSubstitutions('x=$(case $a in (1) case $b in 2) ;; esac;; esac)')).toHaveLength(1)
    expect(bareInSubstitutions('x=$(case $a in (1) case $b in (2) ;; esac;; (*) ;; esac)')).toEqual([])
    // Backticks (policy: bash 3.2 reads a bare case directly inside them as meant), and a substitution inside double quotes.
    expect(bareInSubstitutions('x=`case $a in a) echo;; esac`')).toHaveLength(1)
    expect(bareInSubstitutions('x="$(case $a in a) echo;; esac)"')).toHaveLength(1)
    // A login shell's text built with v="$".
    expect(bareInSubstitutions('v="$"; "$S" -ilc "echo ${v}(case $a in a) echo;; esac)"')).toHaveLength(1)
    expect(bareInSubstitutions('"$S" -ilc "echo ${v}(case $a in a) echo;; esac)"')).toEqual([])
    // A case outside any substitution, one whose word is a substitution, and a ) in quotes are all as meant.
    expect(bareInSubstitutions('case "$x" in a|b) ;; *) no x;; esac; y=$(echo "$x")')).toEqual([])
    expect(bareInSubstitutions('case "$(head -c 2 "$f")" in a*) return 0;; esac')).toEqual([])
    expect(bareInSubstitutions('x=$(echo ")" "a) b;;"; case $y in (a) ;; esac)')).toEqual([])
    expect(bareInSubstitutions('x=$(case $y in esac)')).toEqual([])
  })

  it('the source-file meta-check drops comment lines, and keeps a template line that opens with a case pattern (*) , * ) , * | "") , /*) , *.sh) , *[!0-9]*|"") )', () => {
    expect(code('/**\n * esac in a doc comment\n */\n// esac in a line comment\n/* esac in a block */')).toBe('')
    expect(code('/**\n * esac in a doc comment\n */\n  *) x;; esac\nconst y = 1')).toBe('  *) x;; esac\nconst y = 1')
    expect(/\besac\b/.test(code('const s = `\n*) x;; esac\n`'))).toBe(true)
    // A pattern that opens with * but is not the bare *) (the sweep's own shape) is template text too.
    expect(/\besac\b/.test(code('const s = `\n  *.sh) x;; esac\n`'))).toBe(true)
    expect(/\besac\b/.test(code('const s = `\n  *|"") x;; esac\n`'))).toBe(true)
    expect(/\besac\b/.test(code('const s = `\n  *[!0123456789]*|""|0?*) continue;; esac\n`'))).toBe(true)
    // A bare * with a space before its ), and an absolute-path pattern, are template text too.
    expect(code('/**\n * esac in a doc comment\n */\n  * ) x;; esac')).toBe('  * ) x;; esac')
    // A bare * with a space before its |, the spaced alternation (* | ""), is template text too.
    expect(code('/**\n * esac in a doc comment\n */\n  * | "") x;; esac')).toBe('  * | "") x;; esac')
    expect(code('/**\n * esac in a doc comment\n */\n  /*) x;; esac')).toBe('  /*) x;; esac')
  })

  it('every source file whose code holds a shell case has its texts on this guard\'s list, and each listed text holds one', () => {
    const files = (fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }) as string[])
      .map((f) => `src/${f.split(path.sep).join('/')}`)
      .filter((f) => /\.(ts|tsx|js|mjs|cjs|sh)$/.test(f))
    const withCase = files.filter((f) => /\besac\b/.test(code(fs.readFileSync(path.join(ROOT, f), 'utf8')))).sort()
    expect(withCase).toEqual(Object.keys(TEXTS).sort())
    for (const [file, texts] of Object.entries(TEXTS)) expect(texts.some(([, t]) => /\besac\b/.test(t)), file).toBe(true)
  })
})
