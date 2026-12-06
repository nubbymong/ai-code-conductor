/**
 * 2.1.3-beta.30 (lane L7 part 2f; the owner's rule of 6 Dec 2026: any legal
 * Windows account name and folder works end to end): the shared rules every
 * gate asks (src/shared/remote-names.ts). A legal Windows user name forbids
 * only " / \ [ ] : ; | = , + * ? < > @ and names of dots or spaces alone; it
 * allows spaces, letters outside ASCII and the apostrophe. The two qualified
 * forms the app already took stay taken (DOMAIN\user, user@domain).
 */
import { describe, it, expect } from 'vitest'
import { REMOTE_USER_MAX, REMOTE_USER_RULE, launchFolderProblem, posixFolderOperand, remoteFolderProblem, remoteFolderRefusal, remoteUserNameProblem, usualPathUserNameProblem } from '../../../src/shared/remote-names'

const C = (n: number): string => String.fromCharCode(n)

describe('remoteUserNameProblem: any legal Windows account name', () => {
  it.each([
    "Sean O'Brien", 'Space Name', 'aicc sp', 'aicc O\'Brien', "O'Brien", 'Zo\u00eb Br\u00ebn', '\u7528\u6237 \u540d', 'Jose\u0301', 'a\u00a0b', 'a\u2019b',
    'a$b', 'a%b', 'a!b', 'a^b', 'a&b', 'a(b)', 'a{b}', 'a`b', 'a#b', 'a~b', "a''b", '.dev', 'dev.', 'a.b', 'dev-', 'dev- ops',
    'CORP\\dev', 'CORP\\Sean O\'Brien', 'dev@corp', 'a'.repeat(REMOTE_USER_MAX), '\u{20000}'.repeat(REMOTE_USER_MAX), 'a\u{1F600}b',
  ])('takes %j', (name) => {
    expect(remoteUserNameProblem(name)).toBeNull()
  })

  it.each([
    ['not a string', 42, 'it is empty'], ['empty', '', 'it is empty'], ['65 code points', 'a'.repeat(REMOTE_USER_MAX + 1), 'it is longer than 64 characters'],
    ['NUL', `a${C(0)}b`, 'it holds a control, invisible or direction character'], ['a tab', 'a\tb', 'it holds a control, invisible or direction character'],
    ['a line end', 'a\nb', 'it holds a control, invisible or direction character'], ['DEL', `a${C(127)}b`, 'it holds a control, invisible or direction character'],
    ['a C1 control', 'a\u0085b', 'it holds a control, invisible or direction character'], ['a zero-width space', 'a\u200bb', 'it holds a control, invisible or direction character'],
    ['a direction override', 'a\u202eb', 'it holds a control, invisible or direction character'], ['a line separator', 'a\u2028b', 'it holds a control, invisible or direction character'],
    ['a leading space', ' a', 'it starts or ends with white space'], ['a trailing space', 'a ', 'it starts or ends with white space'], ['a trailing no-break space', 'a\u00a0', 'it starts or ends with white space'],
    ['a leading dash', '-l', 'it starts with a dash'], ['an option', '-oProxyCommand=x', 'it starts with a dash'], ['a dash after a space', 'a -b', 'it has a dash right after white space'],
    ['"', 'a"b'], ['/', 'a/b'], ['[', 'a[b'], [']', 'a]b'], [':', 'a:b'], [';', 'a;b'], ['|', 'a|b'], ['=', 'a=b'], [',', 'a,b'], ['+', 'a+b'], ['*', 'a*b'], ['?', 'a?b'], ['<', 'a<b'], ['>', 'a>b'],
    ['two backslashes', 'A\\B\\c', 'it holds more than one backslash, or one at either end'], ['a leading backslash', '\\dev', 'it holds more than one backslash, or one at either end'],
    ['a trailing backslash', 'dev\\', 'it holds more than one backslash, or one at either end'], ['@ first', '@dev', 'it starts with @'], ['dots alone', '...', 'it is made of dots alone'],
    ['dots alone after a domain', 'CORP\\..', 'it is made of dots alone'],
  ] as Array<[string, unknown, string?]>)('refuses %s', (_what, name, why) => {
    expect(remoteUserNameProblem(name)).toBe(why ?? 'it holds a character Windows forbids in a user name (" / [ ] : ; | = , + * ? < >)')
  })

  it('says what a name may hold in one sentence', () => {
    expect(REMOTE_USER_RULE).toBe('a user name may hold up to 64 characters: letters of any script, digits, spaces inside it, an apostrophe and the other characters Windows allows in a user name; never a control or invisible character, white space at either end, a dash first or right after a space, more than one backslash or one at either end, @ first, a name of dots alone, or a character Windows forbids in one (" / [ ] : ; | = , + * ? < >)')
  })
})

// Lane L7 part 2f's fix round (the independent review: the usual SSH path's
// door narrowed without saying so). That path's door and argv builder take
// what they took before this lane (no dash first, no white space) on a
// machine its config does not name Windows, widened by white space inside;
// on a machine named Windows, the shared rule.
describe('usualPathUserNameProblem: the usual SSH path\'s user name rule', () => {
  it.each([
    'CORP+jdoe', 'a;b', 'a"b', 'a|b', 'a/b', 'a:b', 'a=b', 'a,b', 'a*b', 'a?b', 'a<b>', 'a[b]', 'A\\B\\c', '\\dev', 'dev\\', '@dev', '...', 'a'.repeat(REMOTE_USER_MAX + 1),
  ])('takes %j on a machine not named Windows, as its door did before this lane, and refuses it on one named Windows by the shared rule', (name) => {
    expect(usualPathUserNameProblem(name, false)).toBeNull()
    expect(usualPathUserNameProblem(name, true)).not.toBeNull()
    expect(usualPathUserNameProblem(name, true)).toBe(remoteUserNameProblem(name))
  })

  it.each(["Sean O'Brien", 'Space Name', 'aicc sp', 'Zoë Brën', 'CORP\\dev', 'dev@corp', 'a$b%c!d^e&f(g)h{i}j`k#l~m'])('takes %j on any machine', (name) => {
    for (const windows of [false, true]) expect(usualPathUserNameProblem(name, windows), String(windows)).toBeNull()
  })

  it.each([
    ['not a string', 42, 'it is empty'], ['empty', '', 'it is empty'], ['NUL', `a${C(0)}b`, 'it holds a control, invisible or direction character'],
    ['a line end', 'a\nb', 'it holds a control, invisible or direction character'], ['a direction override', 'a‮b', 'it holds a control, invisible or direction character'],
    ['a leading space', ' a', 'it starts or ends with white space'], ['a trailing space', 'a ', 'it starts or ends with white space'],
    ['a leading dash', '-oProxyCommand=x', 'it starts with a dash'], ['a dash after a space', 'a -oProxyCommand=x', 'it has a dash right after white space'],
  ] as Array<[string, unknown, string]>)('refuses %s on any machine', (_what, name, why) => {
    for (const windows of [false, true]) expect(usualPathUserNameProblem(name, windows), String(windows)).toBe(why)
  })
})

describe('remoteFolderProblem: letters, digits, spaces, an apostrophe and . _ - ~ / (lane L7 part 2g)', () => {
  const TAKES = 'letters, digits, spaces, an apostrophe and . _ - ~ / only'
  const WINDOWS_TAKES = 'letters, digits, spaces, an apostrophe, . _ - ~ / \\ and a drive such as C:\\ at its start only'

  it.each(['~', '/', '~/My Work', "~/Sean's work", '~/Zo\u00eb', '~/\u65e5\u672c\u8a9e', '~/\u0645\u062c\u0644\u062f', '/srv/a-b_c.d/~e', 'relative', '-x', 'a\u0301', '\u0663\u0664'])('takes %j on any machine', (folder) => {
    expect(remoteFolderProblem(folder, false)).toBeNull()
    expect(remoteFolderProblem(folder, true)).toBeNull()
  })

  it.each(['C:/Users/aicc sp/My Work', 'C:\\Users\\aicc sp\\My Work', "C:/Users/Sean O'Brien/x", '\\\\server\\share', '~\\x', 'C:/', 'C:\\', 'd:\\Zo\u00eb'])('takes %j on a Windows machine only', (folder) => {
    expect(remoteFolderProblem(folder, true)).toBeNull()
    expect(remoteFolderProblem(folder, false)).toMatch(/^the remote directory cannot hold [\\:] \(U\+00(5C|3A)\): it takes /)
  })

  it.each([...'$&;`%!^(){}[]<>|",=+*?#@'])('refuses %s on any machine, naming it', (ch) => {
    const u = `U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`
    expect(remoteFolderProblem(`~/a${ch}b`, false)).toBe(`the remote directory cannot hold ${ch} (${u}): it takes ${TAKES}`)
    expect(remoteFolderProblem(`C:/a${ch}b`, true)).toBe(`the remote directory cannot hold ${ch} (${u}): it takes ${WINDOWS_TAKES}`)
  })

  it.each([
    ['a tab (U+0009)', '\t'], ['a line end (U+000A)', '\n'], ['a line end (U+000D)', '\r'], ['NUL (U+0000)', C(0)], ['an invisible character (U+007F)', C(127)],
    ['an invisible character (U+0085)', '\u0085'], ['an invisible character (U+200B)', '\u200b'], ['an invisible character (U+00A0)', '\u00a0'], ['an invisible character (U+2028)', '\u2028'], ['an invisible character (U+D800)', '\ud800'],
  ])('refuses %s on any machine, naming it', (words, ch) => {
    expect(remoteFolderProblem(`~/a${ch}b`, false)).toBe(`the remote directory cannot hold ${words}: it takes ${TAKES}`)
    expect(remoteFolderProblem(`C:/a${ch}b`, true)).toBe(`the remote directory cannot hold ${words}: it takes ${WINDOWS_TAKES}`)
  })

  it('refuses a colon other than the drive letter\'s, and a drive letter outside A to Z, on a Windows machine', () => {
    expect(remoteFolderProblem('C:/a:b', true)).toBe(`the remote directory cannot hold : (U+003A): it takes ${WINDOWS_TAKES}`)
    expect(remoteFolderProblem('ab:c', true)).toBe(`the remote directory cannot hold : (U+003A): it takes ${WINDOWS_TAKES}`)
    expect(remoteFolderProblem('\u00c9:/x', true)).toBe(`the remote directory cannot hold : (U+003A): it takes ${WINDOWS_TAKES}`)
  })

  // Lane L7 part 2f's fix round (the independent review's NIT): a drive
  // letter with no \ or / after its colon (`C:` alone, the drive-relative
  // `C:work`) names no folder from the drive's root.
  it.each(['C:', 'c:', 'C:work', 'D:My Work'])('refuses the drive without its root %j on a Windows machine', (folder) => {
    expect(remoteFolderProblem(folder, true)).toBe('the remote directory names a drive with no \\ or / after its colon (C:\\ or C:/ is the drive\'s root)')
  })

  it.each([' ~/a', '~/a ', ' ', '  '])('refuses a space at either end of %j', (folder) => {
    for (const windows of [false, true]) expect(remoteFolderProblem(folder, windows)).toBe('the remote directory cannot start or end with a space')
  })

  it.each(['.', '..', '...'])('refuses %j, dots alone', (folder) => {
    for (const windows of [false, true]) expect(remoteFolderProblem(folder, windows)).toBe('the remote directory cannot be made of dots alone')
  })

  it('refuses empty, a value that is not a string, and one past 4096 characters', () => {
    expect(remoteFolderProblem('', false)).toBe('the remote directory is empty')
    expect(remoteFolderProblem(undefined, true)).toBe('the remote directory is empty')
    expect(remoteFolderProblem(`/${'a'.repeat(4096)}`, false)).toBe('the remote directory is longer than 4096 characters')
  })

  it('is told as one sentence (remoteFolderRefusal), the dialog\'s and the door\'s', () => {
    expect(remoteFolderRefusal('~/a&b', false)).toBe(`The remote directory cannot hold & (U+0026): it takes ${TAKES}.`)
    expect(remoteFolderRefusal('C:/a&b', true)).toBe(`The remote directory cannot hold & (U+0026): it takes ${WINDOWS_TAKES}.`)
    expect(remoteFolderRefusal('~/My Work', false)).toBeNull()
  })
})

describe('launchFolderProblem: the whole folder a launch starts in, the machine\'s home in it (part 2f\'s rule, the second layer)', () => {
  const HOSTILE = "/srv/a b/Sean's $HOME `x` & y; (z) %PATH% !e ^f {g} #h ~i Zo\u00eb"

  it.each(['~', HOSTILE, 'relative', '-x', 'C:/Users/aicc sp/My Work'])('takes %j on a POSIX machine', (folder) => {
    expect(launchFolderProblem(folder, false)).toBeNull()
  })

  it.each(['C:\\Users\\aicc sp\\My Work', "C:/Users/Sean O'Brien/x", 'D:\\a $b %c% !d ^e &f (g) {h} `i` ;j \'k\'', '\\\\server\\share', 'C:\\'])('takes %j on a Windows machine', (folder) => {
    expect(launchFolderProblem(folder, true)).toBeNull()
  })

  it.each([`~/a${C(0)}`, '~/a\nb', '~/a\rb', '~/a\tb', `~/a${C(127)}`, '~/a\u0085'])('refuses the control character in %j on any machine', (folder) => {
    for (const windows of [false, true]) expect(launchFolderProblem(folder, windows)).toBe('it holds a control character (a line end, a tab, NUL or the like)')
  })

  it.each(['C:/a<b', 'C:/a>b', 'C:/a"b', 'C:/a|b', 'C:/a?b', 'C:/a*b'])('refuses what Windows forbids in %j on a Windows machine only', (folder) => {
    expect(launchFolderProblem(folder, true)).toBe('it holds a character Windows forbids in a path (< > " | ? *)')
    expect(launchFolderProblem(folder, false)).toBeNull()
  })

  it('refuses a drive with no root and a second colon on a Windows machine', () => {
    expect(launchFolderProblem('C:work', true)).toBe('it names a drive with no \\ or / after its colon (C:\\ or C:/ is the drive\'s root)')
    expect(launchFolderProblem('C:/a:b', true)).toBe('it holds a colon other than the one after a drive letter')
  })
})

describe('posixFolderOperand: a folder of the rule\'s set as one operand of the usual SSH path\'s `cd --` (lane L7 part 2g, item F)', () => {
  it.each([
    ['~', '~'],
    ['~/', '~/'],
    ['~/repo', '~/repo'],
    ['/srv/app', '/srv/app'],
    ['./rel/path', './rel/path'],
    ['-dash', '-dash'],
    ['/srv/foo-bar_1.2', '/srv/foo-bar_1.2'],
  ])('leaves %j bare, as the old bare set wrote it', (folder, operand) => {
    expect(posixFolderOperand(folder)).toBe(operand)
  })

  it.each([
    ['~/My Work', "~/'My Work'"],
    ["~/Sean's work", "~/'Sean'\\''s work'"],
    // A character outside ASCII is given as printf's octal bytes, so the typed line is ASCII only (the fix round's MINOR 4).
    ['/home/zoë/x', "'/home/zo'\"$(printf '\\303\\253')\"'/x'"],
    ['~/日本語', "~/\"$(printf '\\346\\227\\245\\346\\234\\254\\350\\252\\236')\""],
    ["~/Zoë O'Brien", "~/'Zo'\"$(printf '\\303\\253')\"' O'\\''Brien'"],
    ['~/a\u0301 b', "~/'a'\"$(printf '\\314\\201')\"' b'"],
    ['~/\u{20000}', "~/\"$(printf '\\360\\240\\200\\200')\""],
    ['ë', "\"$(printf '\\303\\253')\""],
    ['~bob/work', "'~bob/work'"],
    ['~/a~b', "~/'a~b'"],
    ['my work', "'my work'"],
    ["'", "''\\'''"],
  ])('quotes %j as %s', (folder, operand) => {
    expect(posixFolderOperand(folder)).toBe(operand)
  })

  it('gives every folder of the rule\'s set (a POSIX machine) back whole when a shell reads it: a model of sh\'s quote removal and of printf\'s octal bytes', () => {
    /** sh's reading of one word made of bare characters, '...' runs and "$(printf '\ooo...')" runs (what printf writes is UTF-8 bytes, read back), with a leading ~ or ~/ left as the home. */
    const read = (w: string): string => {
      let out = ''
      for (let i = 0; i < w.length;) {
        if (w[i] === "'") { const j = w.indexOf("'", i + 1); expect(j, w).toBeGreaterThan(i); out += w.slice(i + 1, j); i = j + 1 }
        else if (w[i] === '"') {
          const open = "\"$(printf '"
          expect(w.startsWith(open, i), `${w}: a double-quoted run is a printf substitution`).toBe(true)
          const close = w.indexOf("')\"", i + open.length)
          expect(close, w).toBeGreaterThan(i)
          const escapes = w.slice(i + open.length, close)
          expect(escapes, w).toMatch(/^(?:\\[0-3][0-7]{2})+$/)
          out += new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(escapes.split('\\').slice(1).map((o) => parseInt(o, 8))))
          i = close + 3
        }
        else if (w[i] === '\\') { out += w[i + 1]; i += 2 }
        else { expect(/[A-Za-z0-9_./~-]/.test(w[i]), `${w}: ${w[i]} bare`).toBe(true); out += w[i]; i++ }
      }
      return out
    }
    // The BMP up to the CJK block, then some characters outside it (a letter, a digit, a mark's neighbour).
    const codePoints = [...Array.from({ length: 0x3100 - 0x20 }, (_, k) => 0x20 + k), 0x10400, 0x1d7ce, 0x20000, 0x2a6df]
    for (const c of codePoints) {
      if (c >= 0xd800 && c <= 0xdfff) continue
      for (const folder of [`~/a${String.fromCodePoint(c)}b`, `a${String.fromCodePoint(c)}b`, `/x/${String.fromCodePoint(c)}y`]) {
        if (remoteFolderProblem(folder, false) !== null) continue
        const op = posixFolderOperand(folder)
        // The line a person types, or the app types, holds ASCII only: no readline Meta key, no code page, no console conversion can change it.
        expect(/^[\x20-\x7e]*$/.test(op), `U+${c.toString(16)}: ${op} is not printable ASCII`).toBe(true)
        expect(read(op), `U+${c.toString(16)}`).toBe(folder)
        // `~` keeps its meaning only bare at the start, before a `/` or the end.
        if (folder.startsWith('~/')) expect(op.startsWith('~/'), folder).toBe(true)
        else expect(op.startsWith('~'), folder).toBe(false)
      }
    }
  })
})
