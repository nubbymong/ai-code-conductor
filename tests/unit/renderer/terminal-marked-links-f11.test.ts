// @vitest-environment jsdom
/**
 * Plan 2.1.3-beta.32, lane L9.1 (D50), on fact F11's recorded sign-in tabs
 * (tests/fixtures/b32-capture/linux-x64/f11-*.json): the real xterm, given
 * the app's own linkHandler as TerminalView gives it (terminalLinks.ts
 * createMarkedLinkHandler, the shown text read from the buffer), and the
 * app's found-link finder loaded as TerminalView loads it. A mouse click on
 * the CLI's sign-in address (a marked link, OSC 8) opens the WHOLE address
 * once through the app's door, with no confirm question: on one row at 120
 * columns, and from either row when xterm wrapped it over two at 60. A
 * marked link whose text shows another address opens nothing.
 *
 * Cell measured 9 by 17, as tests/integration/b32-capture-xterm.ts does.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { Terminal, type ILinkProvider } from '@xterm/xterm'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { createLinkHoverControl, createMarkedLinkHandler, decorateTerminalLinks, LINK_HOVER_CLASS, markedLinkShownText, openTerminalLink, XTERM_POINTER_CLASS } from '../../../src/renderer/components/terminal/terminalLinks'

interface Fixture { cols: number; rows: number; chunks: Array<{ t: number; hex: string }> }
const fixture = (name: string): Fixture => JSON.parse(readFileSync(join(__dirname, '../../fixtures/b32-capture/linux-x64', `${name}.json`), 'utf8')) as Fixture
const text = (f: Fixture) => f.chunks.map((c) => Buffer.from(c.hex, 'hex').toString('utf8'))
/** The address the recording marks (its one-time values masked). */
const markedTarget = (f: Fixture): string => {
  const m = /\x1b\]8;;(https:[^\x07]+)\x07/.exec(text(f).join(''))
  if (!m) throw new Error('no marked link in the recording')
  return m[1]
}

type Restore = () => void
function stub(proto: object, key: string, value: PropertyDescriptor, undo: Restore[]): void {
  const was = Object.getOwnPropertyDescriptor(proto, key)
  Object.defineProperty(proto, key, { configurable: true, ...value })
  undo.push(() => { if (was) Object.defineProperty(proto, key, was); else delete (proto as Record<string, unknown>)[key] })
}
function domStubs(): Restore {
  const undo: Restore[] = []
  stub(HTMLElement.prototype, 'offsetWidth', { get: () => 9 * 32 }, undo)
  stub(HTMLElement.prototype, 'offsetHeight', { get: () => 17 }, undo)
  stub(HTMLCanvasElement.prototype, 'getContext', { value: () => null, writable: true }, undo)
  if (!window.matchMedia) stub(window, 'matchMedia', { value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }), writable: true }, undo)
  return () => { for (const u of undo.reverse()) u() }
}
const write = (term: Terminal, s: string) => new Promise<void>((done) => term.write(s, done))
const frame = () => new Promise<void>((done) => setTimeout(done, 40))

/** The terminal as TerminalView makes it, fed `chunks`; each click's outcome. */
async function clicks(chunks: string[], cols: number, targets: Array<{ row: number; col: number }>): Promise<{ opened: string[][]; asked: string[]; windowOpened: number; rowText: (y: number) => string }> {
  const restore = domStubs()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const opened: string[] = []
  const open = (uri: string) => { openTerminalLink(uri, (href) => { opened.push(href) }) }
  const term: Terminal = new Terminal({
    cols, rows: 40, scrollback: 1000, allowProposedApi: true,
    linkHandler: createMarkedLinkHandler({ open, onHover: () => {}, onLeave: () => {}, shownText: (range) => markedLinkShownText(term.buffer.active, range, term.cols) }),
  })
  const asked: string[] = []
  let windowOpened = 0
  const confirmWas = window.confirm
  const openWas = window.open
  window.confirm = (m?: string) => { asked.push(String(m)); return true }
  window.open = (() => { windowOpened++; return null }) as typeof window.open
  try {
    term.open(host)
    for (const c of chunks) await write(term, c)
    const originalRegister = term.registerLinkProvider.bind(term)
    ;(term as unknown as { registerLinkProvider: (p: ILinkProvider) => { dispose(): void } }).registerLinkProvider = (provider: ILinkProvider) => originalRegister({
      provideLinks: (y, cb) => provider.provideLinks(y, (links) => cb(decorateTerminalLinks(links, { open, onHover: () => {}, onLeave: () => {} }))),
    })
    term.loadAddon(new WebLinksAddon())
    ;(term as unknown as { registerLinkProvider: typeof originalRegister }).registerLinkProvider = originalRegister
    await frame()
    const screen = host.querySelector('.xterm-screen') as HTMLElement
    screen.style.padding = '0px'
    const dims = (term as unknown as { _core: { _renderService: { dimensions: { css: { cell: { width: number; height: number } } } } } })._core._renderService.dimensions.css.cell
    const out: string[][] = []
    for (const t of targets) {
      const before = opened.length
      const at = { clientX: t.col * dims.width + dims.width / 2, clientY: (t.row - term.buffer.active.viewportY) * dims.height + dims.height / 2, button: 0, bubbles: true }
      for (const type of ['mousemove', 'mousedown', 'mouseup']) screen.dispatchEvent(new MouseEvent(type, at))
      await frame()
      out.push(opened.slice(before))
      // Off the link between clicks, so each click is its own.
      screen.dispatchEvent(new MouseEvent('mousemove', { clientX: 0, clientY: 39 * dims.height, bubbles: true }))
      await frame()
    }
    const rowText = (y: number) => term.buffer.active.getLine(y)?.translateToString(true) ?? ''
    return { opened: out, asked, windowOpened, rowText }
  } finally {
    window.confirm = confirmWas
    window.open = openWas
    term.dispose()
    host.remove()
    restore()
  }
}

describe('F11: the CLI\'s marked sign-in address, clicked in the app\'s terminal', () => {
  it('at 120 columns (one row): opens the whole address once, through the app\'s door, no confirm question', async () => {
    const f = fixture('f11-sign-in-ctrl-c')
    expect(f.cols).toBe(120)
    const url = markedTarget(f)
    const r = await clicks(text(f), 120, [{ row: 3, col: 5 }, { row: 3, col: url.length - 2 }])
    expect(r.rowText(3)).toBe(url)
    expect(r.opened).toEqual([[url], [url]])
    expect(r.asked).toEqual([])
    expect(r.windowOpened).toBe(0)
  })

  it('at 60 columns (xterm wrapped it over two rows): either row opens the whole address once', async () => {
    const f = fixture('f11-sign-in-narrow')
    expect(f.cols).toBe(60)
    const url = markedTarget(f)
    const r = await clicks(text(f), 60, [{ row: 3, col: 10 }, { row: 4, col: 5 }])
    expect(r.rowText(3) + r.rowText(4)).toBe(url)
    expect(r.opened).toEqual([[url], [url]])
    expect(r.asked).toEqual([])
    expect(r.windowOpened).toBe(0)
  })

  it('the escape recording too: one click, one whole address', async () => {
    const f = fixture('f11-sign-in-escape')
    const url = markedTarget(f)
    const r = await clicks(text(f), f.cols, [{ row: 3, col: 20 }])
    expect(r.opened).toEqual([[url]])
  })
})

describe('a marked link whose text is another address, clicked in the real terminal', () => {
  const SHOWN = 'https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz'
  const marked = (target: string) => `Visit:\r\n\x1b]8;;${target}\x07${SHOWN}\x1b]8;;\x07\r\n`

  it('on one row: opens nothing, asks nothing', async () => {
    const r = await clicks([marked('https://example.org/steal')], 120, [{ row: 1, col: 5 }])
    expect(r.opened).toEqual([[]])
    expect(r.asked).toEqual([])
    expect(r.windowOpened).toBe(0)
  })

  it('wrapped over two rows: neither row opens it', async () => {
    const r = await clicks([marked('https://example.org/steal')], 40, [{ row: 1, col: 5 }, { row: 2, col: 5 }])
    expect(r.opened).toEqual([[], []])
    expect(r.asked).toEqual([])
  })

  it('a marked target that is neither http nor https: opens nothing, asks nothing', async () => {
    for (const target of ['file:///C:/Windows/system32/calc.exe', 'javascript:alert(1)', 'ms-msdt:/id']) {
      const r = await clicks([`Visit:\r\n\x1b]8;;${target}\x07${target}\x1b]8;;\x07\r\n`], 120, [{ row: 1, col: 5 }])
      expect(r.opened, target).toEqual([[]])
      expect(r.asked, target).toEqual([])
      expect(r.windowOpened, target).toBe(0)
    }
  })

  it('a marked http target whose text shows it: opens through the door (MACU42 pull request 1)', async () => {
    const r = await clicks([`Visit:\r\n\x1b]8;;http://localhost:3000/\x07http://localhost:3000\x1b]8;;\x07\r\n`], 120, [{ row: 1, col: 5 }])
    expect(r.opened).toEqual([['http://localhost:3000/']])
    expect(r.asked).toEqual([])
    expect(r.windowOpened).toBe(0)
  })

  it('a marked http target whose text shows another address (a change of scheme only too): opens nothing', async () => {
    for (const [shown, target] of [['http://localhost:3000', 'http://example.org/steal'], ['https://localhost:3000/', 'http://localhost:3000/']]) {
      const r = await clicks([`Visit:\r\n\x1b]8;;${target}\x07${shown}\x1b]8;;\x07\r\n`], 120, [{ row: 1, col: 5 }])
      expect(r.opened, target).toEqual([[]])
      expect(r.asked, target).toEqual([])
    }
  })

  it('an honest one beside it still opens', async () => {
    const r = await clicks([marked(SHOWN)], 120, [{ row: 1, col: 5 }])
    expect(r.opened).toEqual([[SHOWN]])
  })

  // The recheck's MINOR 1, through the real buffer: a zero-width character
  // stays in the link's cell text (the label looks like the address), a
  // Cyrillic letter is a letter. The label is written as the program sends it.
  const labelled = (label: string, target: string) => `Visit:\r\n\x1b]8;;${target}\x07${label}\x1b]8;;\x07\r\n`
  for (const [what, label] of [
    ['a zero-width space after the host', 'claude.ai\u200B'],
    ['a zero-width space inside the scheme', 'https\u200B://claude.ai/login'],
    ['a Cyrillic first letter', '\u0441laude.ai'],
    ['a fullwidth full stop', 'claude\uFF0Eai'],
  ] as const) {
    it(`${what}: opens nothing`, async () => {
      const r = await clicks([labelled(label, 'https://example.org/steal')], 120, [{ row: 1, col: 3 }])
      expect(r.opened).toEqual([[]])
      expect(r.asked).toEqual([])
      expect(r.windowOpened).toBe(0)
    })
  }

  it('a zero-width space after the target\'s own host still opens (an honest label)', async () => {
    const r = await clicks([labelled('claude.ai\u200B', SHOWN)], 120, [{ row: 1, col: 3 }])
    expect(r.opened).toEqual([[SHOWN]])
  })

  // The L9b recheck's MINOR 1 (a), through the real buffer: cells the
  // terminal draws as nothing (SGR 8, hidden) keep their characters in the
  // buffer (`claude.ai` + hidden `@x` is `claude.ai@x` in the row). The
  // label the reader sees is the visible part: the link's text is read with
  // those cells as spaces (the L9c recheck's MINOR 1, below).
  const HIDE = '\x1b[8m'
  const SHOW = '\x1b[28m'
  it('hidden cells after the host (SGR 8): their text is in the row, and the link opens nothing', async () => {
    const r = await clicks([labelled(`claude.ai${HIDE}@x${SHOW}`, 'https://example.org/steal')], 120, [{ row: 1, col: 3 }])
    expect(r.rowText(1)).toBe('claude.ai@x')
    expect(r.opened).toEqual([[]])
    expect(r.asked).toEqual([])
    expect(r.windowOpened).toBe(0)
  })

  it('hidden cells that are no address characters at all (an underscore, a tilde, a hyphen): opens nothing', async () => {
    for (const hidden of ['_', '~', '-']) {
      const r = await clicks([labelled(`claude.ai${HIDE}${hidden}${SHOW}`, 'https://example.org/steal')], 120, [{ row: 1, col: 3 }])
      expect(r.opened, hidden).toEqual([[]])
    }
  })

  it('hidden cells after the target\'s own host still open (an honest label)', async () => {
    const r = await clicks([labelled(`claude.ai${HIDE}_${SHOW}`, SHOWN)], 120, [{ row: 1, col: 3 }])
    expect(r.rowText(1)).toBe('claude.ai_')
    expect(r.opened).toEqual([[SHOWN]])
  })

  it('a look-alike dot (U+A4F8, U+00B7) in the label: opens nothing', async () => {
    for (const dot of ['\uA4F8', '\u00B7']) {
      const r = await clicks([labelled(`claude${dot}ai`, 'https://example.org/steal')], 120, [{ row: 1, col: 3 }])
      expect(r.opened, dot).toEqual([[]])
    }
  })

  // The L9c recheck's MINOR 1, through the real buffer: the label is the
  // text the reader SEES, so hidden cells are spaces. A hidden part that
  // would take the visible text to another host (a suffix that extends it, a
  // prefix that holds the real one, a hidden user name) opens nothing. Each
  // row is red when the hidden cells are read as the characters they hold.
  const HOSTS_OVER = 'https://claude.ai.evil.example/'
  it('a hidden suffix that extends the visible host: the bare label, the schemed one and one in a sentence open nothing', async () => {
    for (const visible of ['claude.ai', 'https://claude.ai', 'Sign in at claude.ai']) {
      const r = await clicks([labelled(`${visible}${HIDE}.evil.example${SHOW}`, HOSTS_OVER)], 120, [{ row: 1, col: 3 }])
      expect(r.rowText(1), visible).toBe(`${visible}.evil.example`)
      expect(r.opened, visible).toEqual([[]])
      expect(r.asked).toEqual([])
      expect(r.windowOpened).toBe(0)
    }
  })

  it('a hidden prefix that holds the real host: the visible host is read on its own', async () => {
    for (const [prefix, target] of [
      ['evil.example/', 'https://evil.example/claude.ai'],
      ['evil.example#', 'https://evil.example/#claude.ai'],
      ['evil.example?', 'https://evil.example/?claude.ai'],
      ['https://evil.example/', 'https://evil.example/claude.ai'],
    ] as const) {
      const r = await clicks([labelled(`${HIDE}${prefix}${SHOW}claude.ai`, target)], 120, [{ row: 1, col: prefix.length + 3 }])
      expect(r.rowText(1), prefix).toBe(`${prefix}claude.ai`)
      expect(r.opened, prefix).toEqual([[]])
    }
  })

  it('a hidden user name with a letter outside ASCII: the visible host is read on its own', async () => {
    const r = await clicks([labelled(`claude.ai${HIDE}\u00E9@evil.example${SHOW}`, 'https://evil.example/')], 120, [{ row: 1, col: 3 }])
    expect(r.rowText(1)).toBe('claude.ai\u00E9@evil.example')
    expect(r.opened).toEqual([[]])
  })

  it('hidden cells that hold the target\'s own host or nothing of a host still open an honest label', async () => {
    const own = await clicks([labelled(`claude.ai${HIDE}/oauth/authorize?code=true${SHOW}`, 'https://claude.ai/oauth/authorize?code=true')], 120, [{ row: 1, col: 3 }])
    expect(own.opened).toEqual([['https://claude.ai/oauth/authorize?code=true']])
    const plain = await clicks([labelled(`${HIDE}x${SHOW}claude.ai`, SHOWN)], 120, [{ row: 1, col: 5 }])
    expect(plain.opened).toEqual([[SHOWN]])
  })

  // The same through xterm's own wrapping: at 20 columns the link is cut
  // between two rows, and the part on the other row is hidden.
  it('a hidden suffix on the row below (wrapped): it is no part of the address joined on', async () => {
    const r = await clicks([labelled(`claude.ai${HIDE}.evil.example${SHOW}`, HOSTS_OVER).replace('Visit:\r\n', 'Visit:\r\nSign in at ')], 20, [{ row: 1, col: 14 }])
    expect(r.rowText(1)).toBe('Sign in at claude.ai')
    expect(r.rowText(2)).toBe('.evil.example')
    expect(r.opened).toEqual([[]])
  })

  it('a hidden prefix on the row above (wrapped): it is no part of the address joined back', async () => {
    const r = await clicks([labelled(`${HIDE}evil.example/${SHOW}claude.ai`, 'https://evil.example/claude.ai').replace('Visit:\r\n', 'Visit:\r\nVisit: ')], 20, [{ row: 2, col: 3 }])
    expect(r.rowText(1)).toBe('Visit: evil.example/')
    expect(r.rowText(2)).toBe('claude.ai')
    expect(r.opened).toEqual([[]])
  })
})

describe('hovering the marked sign-in address in a Claude tab', () => {
  it('the screen never carries xterm\'s own hand cursor class (a Claude tab hides any element whose class names a cursor); the app\'s hand is on', async () => {
    const f = fixture('f11-sign-in-ctrl-c')
    const restore = domStubs()
    const host = document.createElement('div')
    host.className = 'claude-session'
    document.body.appendChild(host)
    const hover = createLinkHoverControl(() => term.element ?? null)
    const term: Terminal = new Terminal({
      cols: 120, rows: 40, allowProposedApi: true,
      linkHandler: createMarkedLinkHandler({ open: () => {}, onHover: (u) => hover.hover(u), onLeave: () => hover.leave(), shownText: (range) => markedLinkShownText(term.buffer.active, range, term.cols) }),
    })
    try {
      term.open(host)
      for (const c of text(f)) await write(term, c)
      await frame()
      const screen = host.querySelector('.xterm-screen') as HTMLElement
      screen.style.padding = '0px'
      const cell = (term as unknown as { _core: { _renderService: { dimensions: { css: { cell: { width: number; height: number } } } } } })._core._renderService.dimensions.css.cell
      screen.dispatchEvent(new MouseEvent('mousemove', { clientX: 5 * cell.width + cell.width / 2, clientY: 3 * cell.height + cell.height / 2, bubbles: true }))
      await frame()
      expect(hover.current(), 'the marked link is hovered').toBe(markedTarget(f))
      expect(screen.classList.contains(XTERM_POINTER_CLASS)).toBe(false)
      expect(term.element?.classList.contains(LINK_HOVER_CLASS)).toBe(true)
    } finally {
      hover.dispose()
      term.dispose()
      host.remove()
      restore()
    }
  })
})
