// @vitest-environment jsdom
/**
 * The letter under the cursor is always drawn in an agent tab, and the terminal's own cursor is never seen there
 * (2.2.0-rc.1). The real xterm, made as TerminalView makes it: terminalLooks and keepAgentCursorHidden, with the
 * app's own stylesheet (terminalTheme.ts puts it in the page as it is imported). xterm's DOM renderer puts the
 * character under a focused cursor INSIDE the cursor's own span, so a rule that hides that span takes the letter with
 * it: a row's text is read here from the spans that are not hidden. The WebGL renderer has no canvas here: the
 * terminal's cursor-hidden mode, which both renderers go by, is asked of it (DECRQM), and the picture is read in the
 * terminal-graphics e2e spec.
 *
 * Cell measured 9 by 17, as tests/integration/b32-capture-xterm.ts does.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Terminal, type ITerminalOptions } from '@xterm/xterm'
import { terminalLooks, keepAgentCursorHidden } from '../../../src/renderer/components/terminal/terminalLooks'
import { getTerminalTheme, injectGlobalStyles } from '../../../src/renderer/components/terminal/terminalTheme'
import { DEFAULT_TERMINAL_SETTINGS, type CursorStyle, type TerminalSettings } from '../../../src/renderer/stores/settingsStore'

const CELL_W = 9
const CELL_H = 17
/** The row the report was about: a hint whose first letter is under the cursor. */
const HINT = '> Ask Codex to do anything'
const AT_A = '\x1b[1;3H'
/** The screen as an assistant leaves it: it shows its cursor, writes the row, and puts the cursor on the A. */
const DRAWN = '\x1b[?25h\x1b[H\x1b[2J' + HINT + AT_A

type Restore = () => void
function stub(proto: object, key: string, value: PropertyDescriptor, undo: Restore[]): void {
  const was = Object.getOwnPropertyDescriptor(proto, key)
  Object.defineProperty(proto, key, { configurable: true, ...value })
  undo.push(() => { if (was) Object.defineProperty(proto, key, was); else delete (proto as Record<string, unknown>)[key] })
}
let restore: Restore = () => {}
beforeAll(() => {
  const undo: Restore[] = []
  stub(HTMLElement.prototype, 'offsetWidth', { get: () => CELL_W * 32 }, undo)
  stub(HTMLElement.prototype, 'offsetHeight', { get: () => CELL_H }, undo)
  stub(HTMLCanvasElement.prototype, 'getContext', { value: () => null, writable: true }, undo)
  if (!window.matchMedia) stub(window, 'matchMedia', { value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }), writable: true }, undo)
  restore = () => { for (const u of undo.reverse()) u() }
  injectGlobalStyles()
})
afterAll(() => restore())

const write = (term: Terminal, s: string) => new Promise<void>((done) => term.write(s, done))
/** Long enough for the renderer's next frame. */
const frame = () => new Promise<void>((done) => setTimeout(done, 40))

interface Tab { term: Terminal; host: HTMLElement; close(): void }

/** A tab's terminal as TerminalView makes it. */
async function openTab(o: { shellOnly?: boolean; settings?: Partial<TerminalSettings> } = {}): Promise<Tab> {
  const shellOnly = o.shellOnly === true
  const host = document.createElement('div')
  // The class the app's stylesheet once hid an agent tab's cursor by: no rule may take a letter under it.
  if (!shellOnly) host.className = 'claude-session'
  document.body.appendChild(host)
  const options: ITerminalOptions = terminalLooks({ ts: { ...DEFAULT_TERMINAL_SETTINGS, ...o.settings }, scrollback: 100 })
  const term = new Terminal({ ...options, cols: 40, rows: 10 })
  keepAgentCursorHidden(term, shellOnly)
  term.open(host)
  return { term, host, close: () => { term.dispose(); host.remove() } }
}

const rowElement = (tab: Tab, y: number): Element => tab.host.querySelectorAll('.xterm-rows > div')[y]
const hidden = (el: Element): boolean => {
  const style = getComputedStyle(el)
  return style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0'
}
/** The row's text as a person sees it: from the spans that are not hidden. */
const shown = (tab: Tab, y: number): string => Array.from(rowElement(tab, y).querySelectorAll('span'))
  .filter((s) => !hidden(s)).map((s) => s.textContent ?? '').join('').replace(/\u00a0/g, ' ').trimEnd()
/** The elements of a row that xterm draws as its cursor. */
const cursors = (tab: Tab, y: number): number => rowElement(tab, y).querySelectorAll('[class*="xterm-cursor"]').length

/** What the terminal answers about its own cursor (DECRQM of mode 25): 1 shown, 2 hidden. Both renderers draw nothing
 *  at the cursor while it is hidden. The question goes in the same write as `before`. */
async function cursorMode(term: Terminal, before = ''): Promise<number> {
  const replies: string[] = []
  const listening = term.onData((d) => { replies.push(d) })
  await write(term, before + '\x1b[?25$p')
  listening.dispose()
  const answer = /\x1b\[\?25;(\d)\$y/.exec(replies.join(''))
  if (!answer) throw new Error(`the terminal did not answer: ${JSON.stringify(replies)}`)
  return Number(answer[1])
}

/** The row is whole and nothing in it is drawn as a cursor. */
async function whole(tab: Tab, when: string): Promise<void> {
  await frame()
  expect(shown(tab, 0), `${when}: the row as written`).toBe(HINT)
  expect(cursors(tab, 0), `${when}: nothing drawn as a cursor`).toBe(0)
}

/** The terminal holds its own cursor hidden, which is what the WebGL renderer goes by too. */
const heldHidden = async (tab: Tab, when: string): Promise<void> => {
  expect(await cursorMode(tab.term), `${when}: the terminal's cursor mode`).toBe(2)
}

/** The row drawn, then looked at as it stands, focused, and after the focus has gone. */
async function throughFocus(tab: Tab, when: string): Promise<void> {
  await write(tab.term, DRAWN)
  await whole(tab, `${when}, as drawn`)
  tab.term.focus()
  await whole(tab, `${when}, focused`)
  tab.term.blur()
  await whole(tab, `${when}, after a blur`)
  await heldHidden(tab, when)
}

const STYLES: CursorStyle[] = ['bar', 'block', 'underline']

describe('an agent tab draws every letter, and no cursor of the terminal\'s own', () => {
  for (const cursorStyle of STYLES) {
    for (const cursorBlink of [true, false]) {
      it(`Cursor Style ${cursorStyle}, blink ${cursorBlink ? 'on' : 'off'}`, async () => {
        const tab = await openTab({ settings: { cursorStyle, cursorBlink } })
        try {
          await throughFocus(tab, `${cursorStyle}/${cursorBlink}`)
        } finally {
          tab.close()
        }
      })
    }
  }

  it('the block shape a program asks for (DECSCUSR), steady and blinking', async () => {
    const tab = await openTab()
    try {
      for (const shape of ['\x1b[2 q', '\x1b[1 q']) {
        await write(tab.term, shape)
        await throughFocus(tab, `shape ${JSON.stringify(shape)}`)
      }
    } finally {
      tab.close()
    }
  })

  it('a theme flip, to light and back', async () => {
    const tab = await openTab({ settings: { cursorStyle: 'block' } })
    const root = document.documentElement.style
    const LIGHT = { '--surface-stage': '#ffffff', '--terminal-foreground': '#1b1f24' }
    try {
      await throughFocus(tab, 'before the flip')
      const backgrounds: unknown[] = [tab.term.options.theme?.background]
      for (const theme of ['light', 'dark']) {
        for (const [name, value] of Object.entries(LIGHT)) {
          if (theme === 'light') root.setProperty(name, value); else root.removeProperty(name)
        }
        tab.term.options.theme = { ...getTerminalTheme() }
        backgrounds.push(tab.term.options.theme?.background)
        await throughFocus(tab, `after the flip to ${theme}`)
      }
      expect(new Set(backgrounds).size, 'premise: the two themes differ').toBe(2)
    } finally {
      for (const name of Object.keys(LIGHT)) root.removeProperty(name)
      tab.close()
    }
  })

  for (const [name, reset] of [['a full reset (ESC c)', '\x1bc'], ['a soft reset (ESC [ ! p)', '\x1b[!p']] as const) {
    it(`${name}: still no cursor when the program shows it again`, async () => {
      const tab = await openTab({ settings: { cursorStyle: 'block' } })
      try {
        await throughFocus(tab, 'before the reset')
        await write(tab.term, reset)
        await throughFocus(tab, `after ${name}`)
      } finally {
        tab.close()
      }
    })
  }

  it('terminal.reset()', async () => {
    const tab = await openTab()
    try {
      await throughFocus(tab, 'before')
      tab.term.reset()
      await throughFocus(tab, 'after terminal.reset()')
    } finally {
      tab.close()
    }
  })

  const SHOWS = ['\x1b[?25h', '\x1b[?12;25h', '\x1b[?1049;25h', '\x1b[?25;2004h', '\x1b[!p', '\x1bc\x1b[?25h']
  it.each(SHOWS)('%j never turns the cursor on, not even for the rest of the same write', async (show) => {
    const tab = await openTab()
    try {
      expect(await cursorMode(tab.term, show)).toBe(2)
    } finally {
      tab.close()
    }
  })

  it.each(SHOWS)('%j, and then a sequence cut between two writes: it is read as it was sent', async (show) => {
    const tab = await openTab()
    try {
      // The second piece comes after the first has been read, as output does.
      await write(tab.term, show + '\x1b[H\x1b[2J\x1b[4;')
      await write(tab.term, '6HX')
      await frame()
      expect(shown(tab, 3)).toBe('     X')
      expect(shown(tab, 0)).toBe('')
    } finally {
      tab.close()
    }
  })

  // The modes named beside the show are still set: only the cursor's state is held.
  it.each([
    ['the alternate screen before it', '\x1b[?1049;25h', (t: Terminal) => expect(t.buffer.active.type).toBe('alternate')],
    ['the alternate screen after it', '\x1b[?25;1049h', (t: Terminal) => expect(t.buffer.active.type).toBe('alternate')],
    ['bracketed paste', '\x1b[?2004;25h', (t: Terminal) => expect(t.modes.bracketedPasteMode).toBe(true)],
    ['the blink mode', '\x1b[?12;25h', (t: Terminal) => expect(t.options.cursorBlink).toBe(true)],
  ])('a show that names %s as well: that mode is set, and no cursor is drawn', async (_name, sequence, set) => {
    const tab = await openTab({ settings: { cursorBlink: false, cursorStyle: 'block' } })
    try {
      tab.term.focus()
      await write(tab.term, sequence)
      set(tab.term)
      await write(tab.term, '\x1b[H\x1b[2J' + HINT + AT_A)
      await whole(tab, `after ${JSON.stringify(sequence)}`)
      await heldHidden(tab, `after ${JSON.stringify(sequence)}`)
    } finally {
      tab.close()
    }
  })

  it('a list that does not name the cursor is left alone', async () => {
    const tab = await openTab()
    try {
      await write(tab.term, '\x1b[?2004h\x1b[?1049h')
      expect(tab.term.modes.bracketedPasteMode).toBe(true)
      expect(tab.term.buffer.active.type).toBe('alternate')
    } finally {
      tab.close()
    }
  })

  it('the cursor\'s place stays the program\'s: the screen\'s readers, and the box an input method types into', async () => {
    const tab = await openTab()
    try {
      tab.term.focus()
      await write(tab.term, DRAWN)
      await frame()
      expect([tab.term.buffer.active.cursorX, tab.term.buffer.active.cursorY]).toEqual([2, 0])
      expect([tab.term.textarea!.style.left, tab.term.textarea!.style.top]).toEqual([`${2 * CELL_W}px`, '0px'])
      // One row's height, with the line height the app asks for.
      const row = parseFloat(tab.term.textarea!.style.height)
      expect(row).toBeGreaterThanOrEqual(CELL_H)
      await write(tab.term, '\x1b[4;6H')
      await frame()
      expect([tab.term.textarea!.style.left, tab.term.textarea!.style.top]).toEqual([`${5 * CELL_W}px`, `${3 * row}px`])
    } finally {
      tab.close()
    }
  })
})

describe('a plain terminal keeps its own cursor', () => {
  it('draws it on the letter, and the program hides and shows it as before', async () => {
    const tab = await openTab({ shellOnly: true, settings: { cursorStyle: 'block', cursorBlink: false } })
    try {
      tab.term.focus()
      await write(tab.term, DRAWN)
      await frame()
      expect(shown(tab, 0)).toBe(HINT)
      expect(rowElement(tab, 0).querySelector('.xterm-cursor')?.textContent).toBe('A')
      expect(await cursorMode(tab.term)).toBe(1)
      await write(tab.term, '\x1b[?25l')
      await frame()
      expect(cursors(tab, 0)).toBe(0)
      expect(await cursorMode(tab.term)).toBe(2)
      await write(tab.term, '\x1b[?25h')
      await frame()
      expect(cursors(tab, 0)).toBeGreaterThan(0)
    } finally {
      tab.close()
    }
  })
})
