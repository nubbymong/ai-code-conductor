/**
 * Plan 2.1.3-beta.32, lane L9.1 (D50, A10): a link a program
 * marks itself (OSC 8) opens through the same door as a link the app finds,
 * http and https only (https only until 2.1.3-beta.42, MACU42 pull request 1:
 * a dev server's http://localhost:3000 opens), and never when its text shows
 * another web address. These are
 * the pure rules in terminalLinks.ts; TerminalView's wiring is in
 * terminalview-marked-links.test.tsx, the recorded sign-in screens (fact F11)
 * in terminal-marked-links-f11.test.ts.
 */
import { describe, it, expect, vi } from 'vitest'
import type { IBufferRange } from '@xterm/xterm'
import {
  createMarkedLinkHandler,
  markedLinkMisleads,
  markedLinkShownText,
  openTerminalLink,
  terminalLinkHref,
  type LinkTextBuffer,
} from '../../../src/renderer/components/terminal/terminalLinks'

const SIGN_IN = 'https://claude.ai/oauth/authorize?x-abcdefghijklmnopqrstuvw_xyzabcdefghijklm_nopq'
const click = (button: number, ctrlKey = false) => ({ button, ctrlKey }) as MouseEvent
const LEFT = click(0)
const ROW: IBufferRange = { start: { x: 1, y: 1 }, end: { x: SIGN_IN.length, y: 1 } }

describe('the one door: http and https only (D50, MACU42 pull request 1)', () => {
  it('an https address passes, parsed and normalised', () => {
    expect(terminalLinkHref(SIGN_IN)).toBe(SIGN_IN)
    expect(terminalLinkHref('HTTPS://Claude.AI/x')).toBe('https://claude.ai/x')
  })

  it('an http address passes too, parsed and normalised (the address a dev server prints)', () => {
    expect(terminalLinkHref('http://localhost:3000')).toBe('http://localhost:3000/')
    expect(terminalLinkHref('HTTP://Claude.AI/x')).toBe('http://claude.ai/x')
    const opener = vi.fn()
    expect(openTerminalLink('http://localhost:3000/app?x=1', opener)).toBe(true)
    expect(opener).toHaveBeenCalledExactlyOnceWith('http://localhost:3000/app?x=1')
  })

  it('every other scheme, and text that does not parse, opens nothing', () => {
    for (const bad of ['file:///C:/Windows/system32/calc.exe', 'javascript:alert(1)', 'ms-msdt:/id', 'data:text/html,x', 'ftp://x.dev/a', 'ws://localhost:3000/', 'vscode://file/x', 'not a url', '', 'http://user:pass@localhost:3000/']) {
      const opener = vi.fn()
      expect(openTerminalLink(bad, opener), bad).toBe(false)
      expect(opener, bad).not.toHaveBeenCalled()
    }
  })

  it('an https address reaches the opener once', () => {
    const opener = vi.fn()
    expect(openTerminalLink(SIGN_IN, opener)).toBe(true)
    expect(opener).toHaveBeenCalledExactlyOnceWith(SIGN_IN)
  })

  it('an address the door refuses is said to the one that asked, once, and never opened (never silence)', () => {
    for (const bad of ['file:///C:/x', 'javascript:alert(1)', 'not a url', 'http://user:pass@localhost:3000/']) {
      const opener = vi.fn()
      const refused = vi.fn()
      expect(openTerminalLink(bad, opener, refused), bad).toBe(false)
      expect(opener, bad).not.toHaveBeenCalled()
      expect(refused, bad).toHaveBeenCalledExactlyOnceWith(bad)
    }
  })

  it('an address the door passes is not said to be refused', () => {
    const refused = vi.fn()
    expect(openTerminalLink('http://localhost:3000/', vi.fn(), refused)).toBe(true)
    expect(refused).not.toHaveBeenCalled()
  })
})

describe('a marked link whose text shows another web address is not opened (A10)', () => {
  const misleads: Array<[string, string]> = [
    ['https://claude.ai/login', 'https://example.org/steal'],
    ['https://claude.ai', 'https://claude.ai.example.org/'],
    ['claude.ai', 'https://claude.ai.example.org/oauth/authorize'],
    ['www.claude.ai', 'https://example.org/'],
    ['claude.ai/settings', 'https://claude.ai/oauth/authorize?x'],
    ['Open https://claude.ai/login now', 'https://example.org/'],
    ['https://claude.ai/settings', 'https://claude.ai/oauth/authorize?x'],
    ['https://claude.ai/oauth/authorize?x', 'http://claude.ai/oauth/authorize?x'],
    // MACU42 pull request 1: http is a target now, so the rule reads it as it
    // reads https. A change of scheme only is misleading, both ways round.
    ['http://claude.ai/oauth/authorize?x', 'https://claude.ai/oauth/authorize?x'],
    ['https://localhost:3000/', 'http://localhost:3000/'],
    ['http://localhost:3000/', 'https://localhost:3000/'],
    ['http://localhost:3000/', 'http://example.org/steal'],
    ['http://localhost/', 'http://localhost.example.org/'],
    ['http://example.org/a', 'http://example.org/b'],
    ['Open http://localhost:3000 now', 'http://example.org/'],
    ['example.org', 'http://example.org.evil.example/'],
    ['http://127.0.0.1:3000/', 'http://127.0.0.2:3000/'],
    // Fail closed: a label that reads as a host is taken for one, even where
    // the target's path holds it (else `claude.ai` over
    // `https://example.org/claude.ai` would pass).
    ['README.md', 'https://example.org/repo/blob/main/README.md'],
    ['claude.ai', 'https://example.org/claude.ai'],
    // A bare address INSIDE a label is read too (the fixer round's MINOR 3).
    ['Sign in at claude.ai', 'https://example.org/'],
    ['Go to (www.claude.ai).', 'https://example.org/'],
    ['Sign in at claude.ai/login', 'https://claude.ai/oauth/authorize?x'],
    ['https://claude.ai/oauth/authorize?x or example.net', 'https://claude.ai/oauth/authorize?x'],
    // `.sh` is a real domain (unlike `.js`), so it still reads as a host.
    ['Docs at bun.sh', 'https://example.org/'],
    // The recheck's MINOR 1: a character the eye does not see, or one that
    // only looks like the one an address has, is read as the address it shows.
    // Invisible (Unicode category Cf: zero-width space, soft hyphen, word joiner).
    ['claude.ai\u200B', 'https://example.org/'],
    ['\u200Bclaude.ai', 'https://example.org/'],
    ['claude.ai\u00AD', 'https://example.org/'],
    ['claude.ai\u2060', 'https://example.org/'],
    ['https\u200B://claude.ai/login', 'https://example.org/'],
    ['Sign in at claude.ai\u200B', 'https://example.org/'],
    // Another letter for one of the address's (a Cyrillic es is no Latin c):
    // the browser goes to the host that spells, so that is the host compared.
    ['\u0441laude.ai', 'https://example.org/'],
    ['\u0441laude.ai/login', 'https://example.org/'],
    // A full stop, or a colon or slash, written as its look-alike.
    ['claude\u2024ai', 'https://example.org/'],
    ['claude\uFF0Eai', 'https://example.org/'],
    ['claude\u3002ai', 'https://example.org/'],
    ['https\uFF1A//claude.ai/login', 'https://example.org/'],
    ['claude.ai\uFF0Flogin', 'https://example.org/'],
    // A quote or bracket around the address is no part of it.
    ['\u201Cclaude.ai\u201D', 'https://example.org/'],
    ['\u300Cclaude.ai\u300D', 'https://example.org/'],
    // The L9b recheck's MINOR 1 (a): the host is IN the word, with a
    // character beside it that is no address character. A terminal draws a
    // cell with the hidden attribute (SGR 8) as nothing, and its text is
    // still in the buffer: `claude.ai` + hidden `@x` reads `claude.ai@x`.
    ['claude.ai_', 'https://example.org/'],
    ['claude.ai~', 'https://example.org/'],
    ['claude.ai@x', 'https://example.org/'],
    ['claude.ai-', 'https://example.org/'],
    ['-claude.ai', 'https://example.org/'],
    ['x_claude.ai', 'https://example.org/'],
    // A symbol the browser's own parse of the host refuses (U+FFFC): no host there, the text has one.
    ['claude.ai\uFFFC', 'https://example.org/'],
    ['Sign in at claude.ai_', 'https://example.org/'],
    // Every host in the word is read: the first is the target's, the second not.
    ['claude.ai@example.net', SIGN_IN],
    // A word with a scheme in it is not skipped with its token: what is round
    // the token is read too.
    ['claude.ai_https://example.org/', 'https://example.org/'],
    // (b) a look-alike dot that is a letter or a symbol, which neither NFKC
    // nor the browser's host mapping turns into a full stop.
    ['claude\uA4F8ai', 'https://example.org/'],
    ['claude\u00B7ai', 'https://example.org/'],
    ['claude\u2027ai/login', 'https://example.org/'],
    ['Sign in at claude\u00B7ai', 'https://example.org/'],
    // A look-alike slash or colon makes the path and the scheme read as drawn.
    ['claude.ai\u2215settings', SIGN_IN],
    ['https\u2236//claude.ai/settings', SIGN_IN],
    // The L9c recheck's MINOR 2: the browser's parse of a word with a
    // character outside ASCII drops the user name, so the host before the at
    // sign is read on its own (its ASCII twin, claude.ai@example.net, is above).
    ['claude.ai@\u00E9vil.example', 'https://\u00E9vil.example/'],
    ['claude.ai@\u00E9vil.example', 'https://xn--vil-9la.example/'],
    ['Sign in at claude.ai@\u00E9vil.example', 'https://\u00E9vil.example/'],
    ['claude.ai:x@\u00E9vil.example/login', 'https://\u00E9vil.example/login'],
    // The user name is everything before the LAST at sign.
    ['x@claude.ai@\u00E9vil.example', 'https://\u00E9vil.example/'],
    // The L9c recheck's NIT 3, bounded: a label that shows another path than
    // the one the target holds still misleads, look-alike or not.
    ['https://example.org/a\u00B7b', 'https://example.org/a%C2%B7c'],
    ['https://example.org/a\u2215b', 'https://example.org/a%E2%88%95c'],
  ]
  // Each look-alike of the lists, alone: `claude` + it + `ai` is the address
  // the reader sees, over another host. The first is a letter, the rest are
  // symbols and punctuation.
  const DOT_LOOKALIKES: Array<[string, string]> = [
    ['U+A4F8 Lisu letter tone mya ti', '\uA4F8'],
    ['U+00B7 middle dot', '\u00B7'],
    ['U+0387 Greek ano teleia', '\u0387'],
    ['U+2027 hyphenation point', '\u2027'],
    ['U+2219 bullet operator', '\u2219'],
    ['U+22C5 dot operator', '\u22C5'],
    ['U+0701 Syriac supralinear full stop', '\u0701'],
    ['U+0702 Syriac sublinear full stop', '\u0702'],
    ['U+16EB runic single punctuation', '\u16EB'],
    ['U+2E31 word separator middle dot', '\u2E31'],
  ]
  for (const [what, ch] of DOT_LOOKALIKES) {
    it(`a dot drawn as ${what}: "claude${ch}ai" over another host misleads`, () => {
      expect(markedLinkMisleads(`claude${ch}ai`, 'https://example.org/')).toBe(true)
    })
  }
  // A slash or a colon as its look-alike, over the target's own host with
  // another path or address: read as the slash or colon the reader sees.
  const SLASH_LOOKALIKES: Array<[string, string]> = [
    ['U+2215 division slash', '\u2215'],
    ['U+2044 fraction slash', '\u2044'],
    ['U+29F8 big solidus', '\u29F8'],
  ]
  for (const [what, ch] of SLASH_LOOKALIKES) {
    it(`a slash drawn as ${what}: "claude.ai${ch}settings" misleads over the sign-in address`, () => {
      expect(markedLinkMisleads(`claude.ai${ch}settings`, SIGN_IN)).toBe(true)
    })
  }
  const COLON_LOOKALIKES: Array<[string, string]> = [
    ['U+2236 ratio', '\u2236'],
    ['U+A789 modifier letter colon', '\uA789'],
    ['U+02D0 modifier letter triangular colon', '\u02D0'],
  ]
  for (const [what, ch] of COLON_LOOKALIKES) {
    it(`a colon drawn as ${what}: "https${ch}//claude.ai/settings" misleads over the sign-in address`, () => {
      expect(markedLinkMisleads(`https${ch}//claude.ai/settings`, SIGN_IN)).toBe(true)
    })
  }
  /** A label as its test is named: what is not plain ASCII shown as its escape. */
  const named = (s: string) => s.replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
  for (const [shown, target] of misleads) {
    it(`"${named(shown)}" over ${target} misleads`, () => {
      expect(markedLinkMisleads(shown, target)).toBe(true)
    })
  }

  const honest: Array<[string, string]> = [
    [SIGN_IN, SIGN_IN],
    // A piece of the address on a wrapped row, without the join.
    [SIGN_IN.slice(60), SIGN_IN],
    [SIGN_IN.slice(0, 60), SIGN_IN],
    ['claude.ai', SIGN_IN],
    ['www.claude.ai', SIGN_IN],
    ['HTTPS://CLAUDE.AI/oauth/authorize?x', 'https://claude.ai/oauth/authorize?x'],
    ['(see https://claude.ai/oauth/authorize?x).', 'https://claude.ai/oauth/authorize?x'],
    ['Sign in', SIGN_IN],
    // MACU42 pull request 1: an http target whose label shows the same address.
    ['http://localhost:3000', 'http://localhost:3000/'],
    ['http://localhost:3000/app', 'http://localhost:3000/app?x=1'],
    ['HTTP://LOCALHOST:3000/', 'http://localhost:3000/'],
    ['Open http://localhost:3000 in your browser', 'http://localhost:3000/'],
    ['localhost:3000', 'http://localhost:3000/'],
    ['example.org', 'http://example.org/x'],
    ['Docs at example.org/x', 'http://example.org/x'],
    // The fail-closed scope, pinned: a dotted name whose last part is a file
    // type no domain has is a name, not an address, in a label or alone.
    ['Node.js docs', 'https://nodejs.org/en/docs'],
    ['Open package.json', 'https://example.org/repo/blob/main/package.json'],
    ['index.js', 'https://example.org/repo/blob/main/index.js'],
    // A bare address in a label that names the target's own host.
    ['Sign in at claude.ai', SIGN_IN],
    ['Sign in (claude.ai).', SIGN_IN],
    // Dotted words that are not hosts.
    ['v1.2.3 notes, e.g. this', 'https://example.org/releases'],
    ['#123', 'https://example.org/repo/pull/123'],
    ['src/app/main', 'https://example.org/repo/tree/main/src/app/main'],
    ['', SIGN_IN],
    // The same look-alike rules, honest: the text IS the target's host.
    ['claude.ai\u200B', SIGN_IN],
    ['https\u200B://claude.ai/oauth/authorize?x-abcdefghijklmnopqrstuvw_xyzabcdefghijklm_nopq', SIGN_IN],
    ['claude\uFF0Eai', SIGN_IN],
    ['\u201Cclaude.ai\u201D', SIGN_IN],
    ['\u300Cclaude.ai\u300D', SIGN_IN],
    ['\u0441laude.ai', 'https://xn--laude-0ye.ai/'],
    // Words outside ASCII that are no address stay words.
    ['Caf\u00E9 menu', 'https://example.org/'],
    ['\u30ED\u30B0\u30A4\u30F3', 'https://example.org/'],
    ['\u30ED\u30B0\u30A4\u30F3\u3002', 'https://example.org/'],
    ['\u30D5\u30A1\u30A4\u30EB.json', 'https://example.org/repo/blob/main/x.json'],
    // The L9b recheck's NIT: a bare label whose path is not ASCII is honest
    // over the same path percent-encoded (the schemed form already was).
    ['ja.wikipedia.org/wiki/\u6771\u4EAC', 'https://ja.wikipedia.org/wiki/%E6%9D%B1%E4%BA%AC'],
    ['https://ja.wikipedia.org/wiki/\u6771\u4EAC', 'https://ja.wikipedia.org/wiki/%E6%9D%B1%E4%BA%AC'],
    // The L9c recheck's NIT 3: a label that shows exactly what the target
    // holds is honest, its dot, slash or colon drawn as a look-alike or not.
    ['https://example.org/a\u00B7b', 'https://example.org/a%C2%B7b'],
    ['https://example.org/a\u2215b', 'https://example.org/a%E2%88%95b'],
    ['https://example.org/a\u2236b', 'https://example.org/a%E2%88%B6b'],
    // The L9c recheck's MINOR 2, bounded: an honest name with a character
    // outside ASCII is no host in pieces, and an at sign in its path is no
    // user name.
    ['b\u00FCcher.de', 'https://xn--bcher-kva.de/'],
    ['b\u00FCcher.de', 'https://b\u00FCcher.de/'],
    ['Sign in at b\u00FCcher.de', 'https://b\u00FCcher.de/'],
    ['user@b\u00FCcher.de', 'https://b\u00FCcher.de/'],
    ['b\u00FCcher.de/x@claude.ai', 'https://xn--bcher-kva.de/x@claude.ai'],
    // The same hidden or stray characters beside an address that IS the
    // target's: honest, the host is the one the target goes to.
    ['claude.ai_', SIGN_IN],
    ['claude.ai~', SIGN_IN],
    ['claude.ai@x', SIGN_IN],
    ['claude.ai-', SIGN_IN],
    ['-claude.ai', SIGN_IN],
    ['claude.ai\uFFFC', SIGN_IN],
    // An address with a scheme is read as a whole: a host in its query is no
    // word of the label.
    ['https://claude.ai/login?next=docs.example.org', 'https://claude.ai/login?next=docs.example.org'],
    ['Sign in at https://claude.ai/login?next=docs.example.org now', 'https://claude.ai/login?next=docs.example.org'],
    // Words that hold no host: an underscore name, a version, a separator dot
    // between spaces, the end of a sentence.
    ['snake_case_name and node_modules', 'https://example.org/'],
    ['v2.1.3-beta.32 notes', 'https://example.org/'],
    ['Sign in \u00B7 Settings', 'https://example.org/'],
    ['Done.\u00A0Next', 'https://example.org/'],
    ['a_b.c_d', 'https://example.org/'],
  ]
  for (const [shown, target] of honest) {
    it(`"${named(shown) || '(no text)'}" over ${target} does not mislead`, () => {
      expect(markedLinkMisleads(shown, target)).toBe(false)
    })
  }
  // The same look-alikes, honest: the label IS the target's address, its dot,
  // slash or colon drawn as another character. Read as the one it looks like,
  // the label names the target's host and path; read as the browser parses
  // the raw characters, a slash or a colon look-alike gives another host.
  for (const [what, ch] of DOT_LOOKALIKES) {
    it(`a dot drawn as ${what}: "claude${ch}ai" over the sign-in address does not mislead`, () => {
      expect(markedLinkMisleads(`claude${ch}ai`, SIGN_IN)).toBe(false)
    })
  }
  for (const [what, ch] of SLASH_LOOKALIKES) {
    it(`a slash drawn as ${what}: "claude.ai${ch}oauth/authorize?x" over the sign-in address does not mislead`, () => {
      expect(markedLinkMisleads(`claude.ai${ch}oauth/authorize?x`, SIGN_IN)).toBe(false)
    })
  }
  for (const [what, ch] of COLON_LOOKALIKES) {
    it(`a colon drawn as ${what}: "https${ch}//claude.ai/oauth/authorize?x" over the sign-in address does not mislead`, () => {
      expect(markedLinkMisleads(`https${ch}//claude.ai/oauth/authorize?x`, SIGN_IN)).toBe(false)
    })
  }

  // The scan for a host inside a word is linear in the word: a program can
  // draw a label of any length, and the click reads it.
  it('a very long label with no address in it is read at once (no runaway backtracking)', () => {
    for (const shown of ['a'.repeat(100_000), 'a.'.repeat(50_000) + 'b', 'a-'.repeat(50_000), 'a_'.repeat(50_000), 'ab.'.repeat(30_000) + '_', '-'.repeat(100_000) + 'a']) {
      const t0 = performance.now()
      markedLinkMisleads(shown, 'https://example.org/')
      expect(performance.now() - t0, shown.slice(0, 8)).toBeLessThan(1_000)
    }
  })
})

/** A buffer of fixed rows, each `cols` wide, with xterm's wrapped flags. A
 *  row's `hidden` columns (from, up to) are cells drawn as nothing (SGR 8):
 *  their characters stay in the cells, as xterm keeps them. */
function buffer(rows: Array<{ text: string; wrapped?: boolean; hidden?: Array<[number, number]> }>, cols: number): LinkTextBuffer {
  return {
    getLine: (y) => {
      const r = rows[y]
      if (!r) return undefined
      const padded = r.text.padEnd(cols, ' ')
      return {
        isWrapped: r.wrapped === true,
        length: cols,
        getCell: (x) => x < 0 || x >= cols ? undefined : {
          getChars: () => (padded[x] === ' ' ? '' : padded[x]),
          getWidth: () => 1,
          isInvisible: () => ((r.hidden ?? []).some(([from, to]) => x >= from && x < to) ? 1 : 0),
        },
      }
    },
  }
}

describe('the text a marked link shows: wrapped rows joined, never past the address\'s own end', () => {
  const COLS = 60
  const rows = [
    { text: 'If the browser didn\'t open, visit:' },
    { text: SIGN_IN.slice(0, COLS) },
    { text: SIGN_IN.slice(COLS), wrapped: true },
    { text: 'Paste code here if prompted >' },
  ]
  it('the first row of two: its own cells, and the row xterm wrapped below joined on', () => {
    const r: IBufferRange = { start: { x: 1, y: 2 }, end: { x: COLS, y: 2 } }
    expect(markedLinkShownText(buffer(rows, COLS), r, COLS)).toBe(SIGN_IN)
  })

  it('the second row: the row above joined on, the address whole', () => {
    const r: IBufferRange = { start: { x: 1, y: 3 }, end: { x: SIGN_IN.length - COLS, y: 3 } }
    expect(markedLinkShownText(buffer(rows, COLS), r, COLS)).toBe(SIGN_IN)
  })

  it('a row that is not wrapped joins nothing (the line below is the CLI\'s own)', () => {
    const r: IBufferRange = { start: { x: 1, y: 2 }, end: { x: COLS, y: 2 } }
    const flat = [rows[0], rows[1], { text: SIGN_IN.slice(COLS) }, rows[3]]
    expect(markedLinkShownText(buffer(flat, COLS), r, COLS)).toBe(SIGN_IN.slice(0, COLS))
  })

  it('the join stops at a space: a word after the address is never part of it', () => {
    const cols = 20
    const text = 'https://claude.ai/ab'
    const r: IBufferRange = { start: { x: 1, y: 1 }, end: { x: cols, y: 1 } }
    const b = buffer([{ text }, { text: 'cd and more', wrapped: true }], cols)
    expect(markedLinkShownText(b, r, cols)).toBe('https://claude.ai/abcd')
  })

  it('the join back stops at a space too', () => {
    const cols = 20
    const r: IBufferRange = { start: { x: 1, y: 2 }, end: { x: 3, y: 2 } }
    const b = buffer([{ text: 'see https://claude.a' }, { text: 'i/x', wrapped: true }], cols)
    expect(markedLinkShownText(b, r, cols)).toBe('https://claude.ai/x')
  })

  // The L9c recheck's MINOR 1: a cell drawn as nothing (SGR 8) is a space to
  // the eye, so what it holds is no part of the label, whether it sits in the
  // link's range or in a row joined on. Each row below is red when its own
  // reading is taken out (the range, the row above, the row below).
  it('a hidden suffix in the range reads as spaces: the label is the visible part', () => {
    const cols = 40
    const b = buffer([{ text: 'claude.ai.evil.example', hidden: [[9, 22]] }], cols)
    const r: IBufferRange = { start: { x: 1, y: 1 }, end: { x: 22, y: 1 } }
    expect(markedLinkShownText(b, r, cols)).toBe('claude.ai'.padEnd(22, ' '))
    expect(markedLinkMisleads(markedLinkShownText(b, r, cols), 'https://claude.ai.evil.example/')).toBe(true)
  })

  it('a hidden prefix in the range reads as spaces too', () => {
    const cols = 40
    const b = buffer([{ text: 'evil.example/claude.ai', hidden: [[0, 13]] }], cols)
    const r: IBufferRange = { start: { x: 1, y: 1 }, end: { x: 22, y: 1 } }
    expect(markedLinkShownText(b, r, cols)).toBe('             claude.ai')
    expect(markedLinkMisleads(markedLinkShownText(b, r, cols), 'https://evil.example/claude.ai')).toBe(true)
  })

  it('hidden cells at the head of the row below are no part of the address joined on', () => {
    const cols = 20
    const b = buffer([{ text: 'Sign in at claude.ai' }, { text: '.evil.example', wrapped: true, hidden: [[0, 13]] }], cols)
    const r: IBufferRange = { start: { x: 12, y: 1 }, end: { x: 20, y: 1 } }
    expect(markedLinkShownText(b, r, cols)).toBe('claude.ai')
  })

  it('hidden cells at the tail of the row above are no part of the address joined back', () => {
    const cols = 20
    const b = buffer([{ text: 'Visit: evil.example/', hidden: [[7, 20]] }, { text: 'claude.ai', wrapped: true }], cols)
    const r: IBufferRange = { start: { x: 1, y: 2 }, end: { x: 9, y: 2 } }
    expect(markedLinkShownText(b, r, cols)).toBe('claude.ai')
  })

  it('visible cells join as before, and a hidden cell inside a word cuts it', () => {
    const cols = 20
    const b = buffer([{ text: 'Sign in at claude.ai' }, { text: '/login and', wrapped: true }], cols)
    expect(markedLinkShownText(b, { start: { x: 12, y: 1 }, end: { x: 20, y: 1 } }, cols)).toBe('claude.ai/login')
    const cut = buffer([{ text: 'claude.ai', hidden: [[3, 4]] }], cols)
    expect(markedLinkShownText(cut, { start: { x: 1, y: 1 }, end: { x: 9, y: 1 } }, cols)).toBe('cla de.ai')
  })

  it('the second cell of a wide character is skipped, an empty cell is a space', () => {
    const wide: LinkTextBuffer = {
      getLine: () => ({
        isWrapped: false,
        length: 5,
        getCell: (x) => [
          { getChars: () => 'a', getWidth: () => 1, isInvisible: () => 0 },
          { getChars: () => '\u754C', getWidth: () => 2, isInvisible: () => 0 },
          { getChars: () => '', getWidth: () => 0, isInvisible: () => 0 },
          { getChars: () => '', getWidth: () => 1, isInvisible: () => 0 },
          { getChars: () => 'b', getWidth: () => 1, isInvisible: () => 0 },
        ][x],
      }),
    }
    expect(markedLinkShownText(wide, { start: { x: 1, y: 1 }, end: { x: 5, y: 1 } }, 5)).toBe('a\u754C b')
  })

  it('honest: hidden cells after the target\'s own host leave it whole', () => {
    const cols = 40
    const b = buffer([{ text: 'claude.ai_', hidden: [[9, 10]] }], cols)
    const r: IBufferRange = { start: { x: 1, y: 1 }, end: { x: 10, y: 1 } }
    expect(markedLinkMisleads(markedLinkShownText(b, r, cols), SIGN_IN)).toBe(false)
  })

  it('a deceptive address over two rows is read whole, so its second row misleads too', () => {
    const cols = 30
    const shown = 'https://claude.ai/oauth/authorize?abc'
    const b = buffer([{ text: shown.slice(0, cols) }, { text: shown.slice(cols), wrapped: true }], cols)
    const second: IBufferRange = { start: { x: 1, y: 2 }, end: { x: shown.length - cols, y: 2 } }
    const text = markedLinkShownText(b, second, cols)
    expect(text).toBe(shown)
    expect(markedLinkMisleads(text, 'https://example.org/oauth/authorize?abc')).toBe(true)
    // The piece alone would not have shown it.
    expect(markedLinkMisleads(shown.slice(cols), 'https://example.org/oauth/authorize?abc')).toBe(false)
  })
})

describe('the marked-link handler (xterm\'s linkHandler option)', () => {
  const make = (shown = SIGN_IN) => {
    const open = vi.fn()
    const onHover = vi.fn()
    const onLeave = vi.fn()
    const shownText = vi.fn(() => shown)
    const h = createMarkedLinkHandler({ open, onHover, onLeave, shownText })
    return { h, open, onHover, onLeave, shownText }
  }

  it('a plain left click opens the link\'s target through the door it is given', () => {
    const { h, open, shownText } = make()
    h.activate(LEFT, SIGN_IN, ROW)
    expect(open).toHaveBeenCalledExactlyOnceWith(SIGN_IN)
    expect(shownText).toHaveBeenCalledWith(ROW)
  })

  it('a right or middle click, or macOS Ctrl + click, opens nothing', () => {
    const { h, open } = make()
    h.activate(click(2), SIGN_IN, ROW)
    h.activate(click(1), SIGN_IN, ROW)
    vi.stubGlobal('window', { electronPlatform: 'darwin' })
    try {
      h.activate(click(0, true), SIGN_IN, ROW)
      expect(open).not.toHaveBeenCalled()
      // A plain left click on macOS still opens.
      h.activate(LEFT, SIGN_IN, ROW)
      expect(open).toHaveBeenCalledExactlyOnceWith(SIGN_IN)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a link whose text shows another web address is not opened', () => {
    const { h, open } = make('https://claude.ai/login')
    h.activate(LEFT, 'https://example.org/steal', ROW)
    expect(open).not.toHaveBeenCalled()
  })

  it('the hover records the real target (what Copy link address copies), even under a misleading text', () => {
    const { h, onHover, onLeave } = make('https://claude.ai/login')
    h.hover?.(LEFT, 'https://example.org/steal', ROW)
    expect(onHover).toHaveBeenCalledExactlyOnceWith('https://example.org/steal')
    h.leave?.(LEFT, 'https://example.org/steal', ROW)
    expect(onLeave).toHaveBeenCalledTimes(1)
  })

  it('asks xterm for http and https links only', () => {
    expect(make().h.allowNonHttpProtocols).toBe(false)
  })

  it('a target that is neither http nor https, given to the door, opens nothing', () => {
    const opener = vi.fn()
    const h = createMarkedLinkHandler({ open: (uri) => { openTerminalLink(uri, opener) }, onHover: () => {}, onLeave: () => {}, shownText: () => 'file:///C:/x' })
    h.activate(LEFT, 'file:///C:/x', ROW)
    expect(opener).not.toHaveBeenCalled()
  })

  it('an http target opens through the door, as an https one does', () => {
    const opener = vi.fn()
    const h = createMarkedLinkHandler({ open: (uri) => { openTerminalLink(uri, opener) }, onHover: () => {}, onLeave: () => {}, shownText: () => 'http://localhost:3000' })
    h.activate(LEFT, 'http://localhost:3000/', ROW)
    expect(opener).toHaveBeenCalledExactlyOnceWith('http://localhost:3000/')
  })

  it('a link whose text shows another address is said to be refused, once, never silently dropped', () => {
    const open = vi.fn()
    const refused = vi.fn()
    const h = createMarkedLinkHandler({ open, refused, onHover: () => {}, onLeave: () => {}, shownText: () => 'http://localhost:3000/' })
    h.activate(LEFT, 'http://example.org/steal', ROW)
    expect(open).not.toHaveBeenCalled()
    expect(refused).toHaveBeenCalledExactlyOnceWith('http://example.org/steal')
  })

  it('a right or middle click is no refusal: nothing was asked, so nothing is said', () => {
    const refused = vi.fn()
    const h = createMarkedLinkHandler({ open: vi.fn(), refused, onHover: () => {}, onLeave: () => {}, shownText: () => 'http://localhost:3000/' })
    h.activate(click(2), 'http://example.org/steal', ROW)
    h.activate(click(1), 'http://example.org/steal', ROW)
    expect(refused).not.toHaveBeenCalled()
  })
})
