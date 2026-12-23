// @vitest-environment jsdom
/**
 * 2.1.3-beta.43 (#874): the wheel's one door through the REAL xterm (no mock).
 * A wheel event is dispatched on the screen and what xterm gives the program
 * (onData) is read: a Codex tab is given as many reports as the terminal's own
 * scroll moves rows, every other tab exactly what a terminal with no handler at
 * all is given. jsdom has no layout, so the cell is given a size: 17 px high.
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { Terminal } from '@xterm/xterm'
import { createWheelReports } from '../../../src/renderer/components/terminal/wheelReports'
import { codexDescriptor } from '../../../src/renderer/providers/codex'
import { claudeDescriptor } from '../../../src/renderer/providers/claude'
import { WRITE_CHUNK_SIZE } from '../../../src/main/pty-chunked-write'
import type { ProviderWheelScroll } from '../../../src/renderer/providers/core'

const COLS = 80
const ROWS = 24
const CELL = 17
/** The alternate screen with mouse tracking and SGR reports, as Codex asks. */
const TRACKING = '\u001b[?1049h\u001b[?1000h\u001b[?1006h'
const REPORT = /^\u001b\[<\d+;\d+;\d+M$/

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 9 * 32 } })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return CELL } })
  // As Chromium: an event a script makes has a wheelDeltaY too (its deltaY turned
  // round), so the handler's own events must be told from the user's.
  Object.defineProperty(WheelEvent.prototype, 'wheelDeltaY', { configurable: true, get(this: WheelEvent) { return -this.deltaY } })
})

const opened: Array<{ term: Terminal; host: HTMLElement }> = []
afterEach(() => {
  for (const { term, host } of opened.splice(0)) { term.dispose(); host.remove() }
})

interface Tab {
  term: Terminal
  data: string[]
  wheel(deltaY: number, over?: Partial<WheelEventInit>): WheelEvent
}

/** A real terminal, with the handler for `declared` at `version` (none: no
 *  handler at all, what xterm does by itself). */
async function tab(handler: { declared: ProviderWheelScroll | undefined; version?: string } | null, modes = TRACKING): Promise<Tab> {
  const host = document.body.appendChild(document.createElement('div'))
  const term = new Terminal({ cols: COLS, rows: ROWS })
  term.open(host)
  opened.push({ term, host })
  const screen = term.element!.querySelector<HTMLElement>('.xterm-screen')!
  screen.style.padding = '0px'
  screen.getBoundingClientRect = () => ({ left: 0, top: 0, right: 720, bottom: ROWS * CELL, width: 720, height: ROWS * CELL, x: 0, y: 0, toJSON() { return {} } }) as DOMRect
  if (handler) term.attachCustomWheelEventHandler(createWheelReports(term, handler.declared, () => handler.version))
  await new Promise<void>((done) => term.write(modes, done))
  const data: string[] = []
  term.onData((d) => { data.push(d) })
  return {
    term,
    data,
    wheel(deltaY, over = {}) {
      const event = new WheelEvent('wheel', { deltaY, clientX: 40, clientY: 90, bubbles: true, cancelable: true, ...over })
      Object.defineProperty(event, 'wheelDeltaY', { value: -deltaY * 1.2 })
      screen.dispatchEvent(event)
      return event
    },
  }
}

const codex = (version: string | undefined = '0.179.0') => ({ declared: codexDescriptor.wheelScroll, version })
const reportsIn = (data: readonly string[]): string[] => data.join('').match(/\u001b\[<\d+;\d+;\d+M/g) ?? []

describe('a tab whose assistant states how far its screen moves a report (Codex)', () => {
  it('is given the terminal\'s own distance for a notch, in two writes: xterm\'s report, then the rest', async () => {
    const t = await tab(codex())
    const event = t.wheel(100)
    // 50 px over a 17 px cell: 3 rows.
    expect(t.data).toHaveLength(2)
    const [first, rest] = t.data
    expect(first).toMatch(REPORT)
    expect(first.startsWith('\u001b[<65;')).toBe(true)
    expect(rest).toBe(first + first)
    expect(event.defaultPrevented).toBe(true)
  })

  it('reports up as up, at the cell the pointer is over, as xterm itself reports it', async () => {
    const mine = await tab(codex())
    const plain = await tab(null)
    mine.wheel(-100)
    plain.wheel(-100)
    expect(plain.data).toHaveLength(1)
    expect(plain.data[0].startsWith('\u001b[<64;')).toBe(true)
    expect(mine.data[0]).toBe(plain.data[0])
    expect(reportsIn(mine.data)).toEqual(Array(3).fill(plain.data[0]))
  })

  it('counts each report once over many events, and never types a key', async () => {
    const t = await tab(codex())
    for (let i = 0; i < 6; i++) t.wheel(100)
    for (let i = 0; i < 40; i++) t.wheel(4)
    // 600 px and 40 x 6 px: 840 px, 16.8 rows of the terminal's own.
    expect(Math.abs(reportsIn(t.data).length - (6 * 50 + 40 * 2) / CELL)).toBeLessThanOrEqual(1)
    for (const chunk of t.data) expect(reportsIn([chunk]).join('')).toBe(chunk)
  })

  it('sends a fast flick in writes main passes on whole, none cut through a report', async () => {
    const t = await tab(codex())
    t.wheel(2000, { clientX: 700, clientY: 400 })
    // A screenful at most, and more than one write of main's size holds.
    expect(reportsIn(t.data)).toHaveLength(ROWS)
    expect(t.data.join('').length).toBeGreaterThan(WRITE_CHUNK_SIZE)
    for (const chunk of t.data) {
      expect(chunk.length).toBeLessThanOrEqual(WRITE_CHUNK_SIZE)
      expect(reportsIn([chunk]).join('')).toBe(chunk)
    }
  })

  it('behaves the same with no version read (a tab on another machine, or one kept over an update)', async () => {
    const t = await tab({ declared: codexDescriptor.wheelScroll, version: undefined })
    t.wheel(100)
    expect(reportsIn(t.data)).toHaveLength(3)
  })
})

describe('every other tab is given what a terminal with no handler at all is given', () => {
  const same = async (handler: { declared: ProviderWheelScroll | undefined; version?: string }, drive: (t: Tab) => void, modes = TRACKING) => {
    const mine = await tab(handler, modes)
    const plain = await tab(null, modes)
    drive(mine)
    drive(plain)
    expect(mine.data).toEqual(plain.data)
    return mine.data
  }
  const some = (t: Tab): void => { t.wheel(100); t.wheel(-100); for (let i = 0; i < 8; i++) t.wheel(8) }

  it('Claude Code states nothing', async () => {
    expect((await same({ declared: claudeDescriptor.wheelScroll, version: '2.1.356' }, some)).length).toBeGreaterThan(0)
  })

  it('a plain terminal and the partner terminal have no assistant', async () => {
    await same({ declared: undefined }, some)
  })

  it('a Codex before the version that draws its screen', async () => {
    await same(codex('0.155.1'), some)
  })

  it('Shift, Ctrl and Alt with the wheel', async () => {
    for (const key of ['shiftKey', 'ctrlKey', 'altKey'] as const) await same(codex(), (t) => { t.wheel(100, { [key]: true }) })
  })

  it('no mouse tracking: xterm\'s own arrow keys on the alternate screen', async () => {
    const data = await same(codex(), (t) => { t.wheel(100) }, '\u001b[?1049h')
    expect(data).toEqual(['\u001b[B'])
  })

  it('the old X10 tracking, which reports no wheel', async () => {
    await same(codex(), some, '\u001b[?1049h\u001b[?9h')
  })
})
