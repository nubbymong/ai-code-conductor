// 2.1.3-beta.34 (lane NS): a tab's name as Claude Code is handed it and as
// the app reads it back (src/shared/session-name.ts). Cleaning keeps every
// printable character (quotes, apostrophes, accents, shell and cmd.exe
// characters) and turns controls into spaces; the Windows shells' form takes
// out only what a double-quoted value there cannot hold; two names are the
// same name when one transport's form of one is the other. Pure.
import { describe, it, expect } from 'vitest'
import { SESSION_NAME_MAX, cleanSessionName, sameSessionName, sessionNameForWindowsShell } from '../../../src/shared/session-name'

const BS = String.fromCharCode(92)

describe('cleanSessionName', () => {
  it('keeps every printable character as it is', () => {
    for (const name of [
      'fix login bug',
      "Zoë O'Neil's \"big\" fix",
      '$(touch pwned) `id` ; rm -rf ~ && echo $HOME | cat > out < in',
      '100% done ^& !x! (paren) [glob*?]',
      `C:${BS}temp${BS}`,
      '中文 名前 🚀',
    ]) expect(cleanSessionName(name), name).toBe(name)
  })

  // Mutation to prove this can fail: drop the control class from the cleaner.
  it('turns control, format and separator characters into one space, and trims', () => {
    expect(cleanSessionName('  a\tb\r\nc\u001b[31md\u0007e\u0000f‮g h i  ')).toBe('a b c [31md e f g h i')
  })

  // Review finding 8 (fixer round): every format character went, so the
  // zero-width joiner and non-joiner (inside emoji sequences, and inside
  // Persian and Indic words) were spaces. Mutation to prove this can fail:
  // turn every format character into a space again.
  it('keeps the zero-width joiner and non-joiner; the direction controls and the byte order mark are spaces', () => {
    const family = [0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467].map((c) => String.fromCodePoint(c)).join('')
    const persian = ['\u0645\u06cc', '\u200c', '\u062e\u0648\u0627\u0647\u0645'].join('')
    expect(cleanSessionName(`${family} team`)).toBe(`${family} team`)
    expect(cleanSessionName(persian)).toBe(persian)
    for (const c of ['\u061c', '\u200e', '\u200f', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069', '\ufeff']) {
      expect(cleanSessionName(`a${c}b`), c.codePointAt(0)!.toString(16)).toBe('a b')
    }
  })

  it('is null for nothing left, and for what is not a string', () => {
    for (const v of ['', '   ', '\t\r\n', '‮', undefined, null, 42, {}, ['a']]) expect(cleanSessionName(v), String(v)).toBeNull()
  })

  it('cuts at `max` code points, never inside a surrogate pair, and trims the cut', () => {
    expect(cleanSessionName('abcdef', 3)).toBe('abc')
    expect(cleanSessionName('ab def', 3)).toBe('ab')
    expect(cleanSessionName('🚀🚀🚀', 2)).toBe('🚀🚀')
    expect(cleanSessionName('x'.repeat(200), SESSION_NAME_MAX)).toHaveLength(SESSION_NAME_MAX)
  })
})

describe('sessionNameForWindowsShell', () => {
  // Mutation to prove this can fail: keep the straight double quote.
  it('a double quote as U+201D, a percent sign as U+FF05, and no backslash at the end', () => {
    expect(sessionNameForWindowsShell('say "hi"')).toBe('say ”hi”')
    expect(sessionNameForWindowsShell('100% %PATH%')).toBe('100％ ％PATH％')
    expect(sessionNameForWindowsShell(`C:${BS}temp${BS}${BS}`)).toBe(`C:${BS}temp`)
    expect(sessionNameForWindowsShell(`a${BS}b`)).toBe(`a${BS}b`)
  })

  it('keeps what is text inside double quotes to every reader', () => {
    const name = "& | < > ^ ( ) ' $ ; Zoë"
    expect(sessionNameForWindowsShell(name)).toBe(name)
  })

  // Mutation to prove this can fail: keep the exclamation mark whatever starts.
  it('an exclamation mark as U+FF01, unless the name goes to an .exe', () => {
    expect(sessionNameForWindowsShell('done! !x!')).toBe('done！ ！x！')
    expect(sessionNameForWindowsShell('done! !x!', true)).toBe('done! !x!')
    expect(sessionNameForWindowsShell('"5%"!', true)).toBe('”5％”!')
  })

  // Review finding 3 (fixer round): a backslash, whitespace, a backslash
  // left `a\` once the last backslash and the space were taken off, and the
  // closing quote after it was escaped. Mutation to prove this can fail:
  // take off the backslashes, then the whitespace, once each.
  it('never ends in a backslash, whatever whitespace and backslashes the name ends in', () => {
    const ideographicSpace = String.fromCharCode(0x3000)
    for (const name of [`a${BS} ${BS}`, `a${BS}${ideographicSpace}${BS}`, `x${BS}  ${BS}${BS}`, `a${BS} `, `a ${BS}${BS} ${BS}\t`]) {
      const got = sessionNameForWindowsShell(name)
      expect(got, JSON.stringify(name)).not.toBeNull()
      expect(got!.endsWith(BS), JSON.stringify(got)).toBe(false)
      expect(got).toBe(got!.trimEnd())
    }
    expect(sessionNameForWindowsShell(`a${BS} ${BS}`)).toBe('a')
  })

  it('is null when nothing is left', () => {
    expect(sessionNameForWindowsShell(BS)).toBeNull()
    expect(sessionNameForWindowsShell(`${BS}${BS}`)).toBeNull()
    expect(sessionNameForWindowsShell(`${BS} ${BS}`)).toBeNull()
  })
})

describe('sameSessionName', () => {
  it('a name is the same as its Windows shells\' form and as its cleaned form', () => {
    expect(sameSessionName('say "hi" 100%', 'say ”hi” 100％')).toBe(true)
    expect(sameSessionName(`C:${BS}temp${BS}`, `C:${BS}temp`)).toBe(true)
    expect(sameSessionName('a\tb', 'a b')).toBe(true)
    expect(sameSessionName('done! 5%', 'done！ 5％')).toBe(true)
    expect(sameSessionName('done! 5%', 'done! 5％')).toBe(true)
  })

  it('an apostrophe is itself (every route hands it over exactly)', () => {
    expect(sameSessionName("it's", "it's")).toBe(true)
    expect(sameSessionName("it's", 'it\u2019s')).toBe(false)
  })

  it('compares the first SESSION_NAME_MAX characters', () => {
    const long = 'n'.repeat(SESSION_NAME_MAX)
    expect(sameSessionName(`${long}tail`, long)).toBe(true)
  })

  it('two different names, or anything that is not a name, are not the same', () => {
    expect(sameSessionName('alpha', 'beta')).toBe(false)
    expect(sameSessionName('Alpha', 'alpha')).toBe(false)
    expect(sameSessionName(undefined, undefined)).toBe(false)
    expect(sameSessionName('', '')).toBe(false)
    expect(sameSessionName('a', null)).toBe(false)
  })
})
