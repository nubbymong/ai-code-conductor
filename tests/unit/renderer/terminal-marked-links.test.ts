/**
 * Plan 2.1.3-beta.32, lane L9.1 (D50, A10; planning #550): a link a program
 * marks itself (OSC 8) opens through the same door as a link the app finds,
 * https only, and never when its text shows another web address. These are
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

describe('the one door: https only (D50)', () => {
  it('an https address passes, parsed and normalised', () => {
    expect(terminalLinkHref(SIGN_IN)).toBe(SIGN_IN)
    expect(terminalLinkHref('HTTPS://Claude.AI/x')).toBe('https://claude.ai/x')
  })

  it('every other scheme, and text that does not parse, opens nothing', () => {
    for (const bad of ['http://claude.ai/x', 'file:///C:/Windows/system32/calc.exe', 'javascript:alert(1)', 'ms-msdt:/id', 'data:text/html,x', 'ftp://x.dev/a', 'not a url', '']) {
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
  ]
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
  ]
  for (const [shown, target] of honest) {
    it(`"${named(shown) || '(no text)'}" over ${target} does not mislead`, () => {
      expect(markedLinkMisleads(shown, target)).toBe(false)
    })
  }
})

/** A buffer of fixed rows, each `cols` wide, with xterm's wrapped flags. */
function buffer(rows: Array<{ text: string; wrapped?: boolean }>, cols: number): LinkTextBuffer {
  return {
    getLine: (y) => {
      const r = rows[y]
      if (!r) return undefined
      const padded = r.text.padEnd(cols, ' ')
      return {
        isWrapped: r.wrapped === true,
        translateToString: (trimRight?: boolean, start = 0, end = cols) => {
          const s = padded.slice(start, end)
          return trimRight ? s.replace(/\s+$/, '') : s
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

  it('a right or middle click, or macOS Ctrl + click, opens nothing (aicc_planning#126)', () => {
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

  it('a non-https target given to the door opens nothing', () => {
    const opener = vi.fn()
    const h = createMarkedLinkHandler({ open: (uri) => { openTerminalLink(uri, opener) }, onHover: () => {}, onLeave: () => {}, shownText: () => 'http://claude.ai/x' })
    h.activate(LEFT, 'http://claude.ai/x', ROW)
    expect(opener).not.toHaveBeenCalled()
  })
})
