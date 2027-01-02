/**
 * 2.1.3-beta.25: no fixed script reads a
 * character range by the host's locale.
 *
 * A range in a shell pattern's brackets (`[a-z]`, `[!0-9a-f]`) follows the
 * locale in bash before 5.0, where globasciiranges is off, and RHEL and
 * Rocky 8 run bash 4.4 as /bin/sh. Under a UTF-8 locale there, `[A-Za-z]`
 * also takes an e with an acute accent, `[a-f]` takes `B`, and `[0-9]` a
 * superscript two. So the Check's sweep removed a session folder whose name
 * the app does not read, and only counted it. Every bracket now writes its
 * characters out one by one (scripts.ts DIGITS, UPPER and LOWER), and a grep
 * given a range runs under LC_ALL=C, whose ranges go by the characters'
 * codes. sweep-earlier-helpers-sh.test.ts runs the sweep on a real bash with
 * globasciiranges off under such a locale (CI and VM only).
 */
import { describe, it, expect } from 'vitest'
import { SCRIPT_NAMES, scriptText } from '../../../src/main/remote-helper/scripts'
import { SID_RE } from '../../../src/main/session-helper/protocol'

/** A script's text without its greps run under LC_ALL=C (each with its pattern in double quotes). */
function outsideCLocale(text: string): string {
  return text.replace(/LC_ALL=C grep(?: -[A-Za-z]+)* "[^"]*"/g, '')
}

/** The bracket expressions in `text` that hold a range: a `-` with a
 *  character on each side of it inside the brackets. A `-` first or last is
 *  that character itself, and a test such as `[ -e "$A" ]` is not one. */
function ranges(text: string): string[] {
  return [...text.matchAll(/\[(?:!|\$\{nt\})?([^\s\]"]+)\]/g)].filter((m) => /.-./.test(m[1])).map((m) => m[0])
}

/** A shell pattern as a regular expression that reads each bracket as the
 *  list of characters it writes out, the one reading every shell and locale
 *  share: a `-` in it is that character, never a range. `*` is any run of
 *  characters, and `""` the empty name. */
function listReading(glob: string): RegExp {
  if (glob === '""') return /^$/u
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') re += '[^]*'
    else if (c === '[') {
      const end = glob.indexOf(']', i + 2)
      const body = glob.slice(i + 1, end)
      const not = body.startsWith('!')
      re += `[${not ? '^' : ''}${(not ? body.slice(1) : body).replace(/[\\\]^-]/g, '\\$&')}]`
      i = end
    } else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'u')
}

describe('the fixed scripts read no character range by the host\'s locale', () => {
  it('no script\'s pattern holds a range: each bracket writes its characters out, and only a grep run under LC_ALL=C is given one', () => {
    for (const name of SCRIPT_NAMES) {
      const text = scriptText(name)
      expect(ranges(outsideCLocale(text)), name).toEqual([])
      // tr's sets are ranges too (`tr A-Z a-z`); written out, they are not.
      expect(text, name).not.toMatch(/\btr (?:-\S+ )*[^\s;|)]*\w-\w/)
    }
  })

  it('the check finds a range wherever one is: in a case pattern and in a grep run without LC_ALL=C, but not in one run with it, a written-out list or a test', () => {
    expect(ranges('case "$X" in [!A-Za-z0-9]*|*[!A-Za-z0-9_-]*|"") continue;; esac')).toEqual(['[!A-Za-z0-9]', '[!A-Za-z0-9_-]'])
    expect(ranges('case "$V" in [0-9]*) ;; esac')).toEqual(['[0-9]'])
    expect(ranges(outsideCLocale('env | grep -E "^GIT_[A-Za-z0-9_]+$"'))).toEqual(['[A-Za-z0-9_]'])
    expect(ranges(outsideCLocale('env | LC_ALL=C grep -E "^GIT_[A-Za-z0-9_]+$"'))).toEqual([])
    expect(ranges('case "$X" in [!0123456789]*|*[!abc_-]*|"") ;; esac; [ -e "$A" ] || [ ${#X} -ge 8 ]')).toEqual([])
    expect('l=$(echo "$vl" | tr A-Z a-z)').toMatch(/\btr (?:-\S+ )*[^\s;|)]*\w-\w/)
  })

  // The recheck's finding: the sweep's name check is the one that decides
  // which folder under sessions/ may go. Read the only way that does not
  // depend on the locale, it takes exactly the names the app reads (SID_RE).
  it('the session folders\' sweep takes a name exactly when the session id pattern does, read character by character: an accented letter, another script\'s digit, a leading _ or - and a wrong length are all left', () => {
    const m = /case "\$X" in ([^)]*)\) continue;; esac; \[ \$\{#X\} -ge ([0-9]+) \] && \[ \$\{#X\} -le ([0-9]+) \] \|\| continue; pv "\$S\/\$X"/.exec(scriptText('sweep'))
    expect(m, 'the sweep\'s name check').not.toBeNull()
    const [, pattern, min, max] = m!
    // A script says a pattern's `!` by the variable nt (scripts.ts NEGATE).
    const skips = pattern.split('|').map((p) => listReading(p.replaceAll('[${nt}', '[!')))
    const takes = (name: string): boolean => !skips.some((re) => re.test(name)) && [...name].length >= Number(min) && [...name].length <= Number(max)
    const names = [
      'rm0123456789abcdef0123456789abcd', 'abcdefghijklmnopqrstuvwxyz012345', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ6789_-', 'a-------', '0_______', 'Z1234567',
      `rm\u00e9${'a'.repeat(12)}`, `\u00e9rm${'a'.repeat(12)}`, `rm\u00b2${'a'.repeat(12)}`, `rm\u0663${'a'.repeat(12)}`, `rm${'a'.repeat(12)}\u00c9`,
      '_rm0123456789', '-rm0123456789', 'rm01234', 'a'.repeat(33), 'rm.aaaaaaaa', 'rm aaaaaaaa', 'rm/aaaaaaaa', '',
    ]
    for (const name of names) expect(takes(name), JSON.stringify(name)).toBe(SID_RE.test(name))
    expect(names.filter(takes)).toHaveLength(6)
  })
})
