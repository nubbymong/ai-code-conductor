// The first show of the app's window (src/main/first-show.ts): at Electron's ready-to-show, or a set time after the page's load where that word
// has not come. A fake window and a fake clock: nothing here waits for real, and no window is made.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { readFileSync } from 'fs'
import { join } from 'path'
import { FIRST_SHOW_WAIT_MS, showWhenReady } from '../../../src/main/first-show'

class FakeWindow extends EventEmitter {
  webContents = new EventEmitter()
  destroyed = false
  visible = false
  isDestroyed(): boolean { return this.destroyed }
  isVisible(): boolean { return this.visible }
}

let win: FakeWindow
let shows: number
let closing: boolean
let lines: string[]
let withoutWord: number

beforeEach(() => {
  vi.useFakeTimers()
  win = new FakeWindow()
  shows = 0
  closing = false
  lines = []
  withoutWord = 0
  showWhenReady(win as never, { show: () => { shows++; win.visible = true }, mayShow: () => !closing, log: (m) => { lines.push(m) }, shownWithoutWord: () => { expect(win.visible).toBe(true); withoutWord++ } })
})
afterEach(() => { vi.useRealTimers() })

const loaded = () => { win.webContents.emit('did-finish-load') }
const word = () => { win.emit('ready-to-show') }

describe('the first show of the app window', () => {
  it('is at ready-to-show, at once, before or after the end of the load, and the limit then does nothing', () => {
    word()
    expect(shows).toBe(1)
    loaded()
    vi.advanceTimersByTime(60_000)
    expect(shows).toBe(1)
    expect(lines).toEqual([])
    expect(withoutWord).toBe(0)
  })

  it('is at the word that comes inside the limit, not at the limit', () => {
    loaded()
    vi.advanceTimersByTime(FIRST_SHOW_WAIT_MS - 1)
    expect(shows).toBe(0)
    word()
    expect(shows).toBe(1)
    vi.advanceTimersByTime(60_000)
    expect(shows).toBe(1)
    expect(lines).toEqual([])
  })

  it('is three seconds after the load where the word never comes, once, and the log says so', () => {
    loaded()
    vi.advanceTimersByTime(2_999)
    expect(shows).toBe(0)
    vi.advanceTimersByTime(1)
    expect(shows).toBe(1)
    // Mutant: shownWithoutWord called before the show, or at the word.
    expect(withoutWord).toBe(1)
    expect(lines).toHaveLength(1)
    loaded()
    vi.advanceTimersByTime(60_000)
    expect(shows).toBe(1)
  })

  it('the word that comes after the limit does not show it a second time; the word of a later load does what it always did', () => {
    loaded()
    vi.advanceTimersByTime(FIRST_SHOW_WAIT_MS)
    word()
    expect(shows).toBe(1)
    word()
    expect(shows).toBe(2)
  })

  it('a window the user has put away after its first show is not brought back by the limit, nor by a later load', () => {
    loaded()
    word()
    win.visible = false
    vi.advanceTimersByTime(60_000)
    expect(shows).toBe(1)

    const other = new FakeWindow()
    let n = 0
    showWhenReady(other as never, { show: () => { n++ }, mayShow: () => true, log: () => {}, shownWithoutWord: () => {} })
    other.webContents.emit('did-finish-load')
    vi.advanceTimersByTime(FIRST_SHOW_WAIT_MS)
    expect(n).toBe(1)
    other.webContents.emit('did-finish-load')
    vi.advanceTimersByTime(60_000)
    expect(n).toBe(1)
  })

  it('no limit runs before the page is loaded', () => {
    vi.advanceTimersByTime(60_000)
    expect(shows).toBe(0)
  })

  it('at the limit nothing is done to a window that is gone, one that is on the screen already, or one that is hidden for a close', () => {
    for (const how of ['gone', 'visible', 'closing'] as const) {
      const w = new FakeWindow()
      let n = 0
      showWhenReady(w as never, { show: () => { n++ }, mayShow: () => how !== 'closing', log: () => {}, shownWithoutWord: () => {} })
      w.webContents.emit('did-finish-load')
      if (how === 'gone') w.destroyed = true
      if (how === 'visible') w.visible = true
      vi.advanceTimersByTime(60_000)
      expect(n, how).toBe(0)
    }
  })
})

describe('the app', () => {
  // index.ts builds the window and cannot be imported here: its text is read, as other start-order tests do.
  const index = readFileSync(join(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')

  it('shows its window through this, and not through a listener of its own', () => {
    expect(index.match(/\bshowWhenReady\(mainWindow, \{/g)).toHaveLength(1)
    // Nothing else of the start hangs on the word alone: a line about a saved folder comes with the show.
    expect(index).not.toMatch(/\('ready-to-show'/)
    expect(index).toMatch(/if \(folderLine\) \{\n\s+[^\n]*\n?\s*mainWindow\?\.once\('show', \(\) => setImmediate\(/)
    expect(index.match(/\brevealAppWindow\(mainWindow/g)).toHaveLength(1)
  })

  it('leaves the window alone only while it is hidden for a close: a close that was asked and waits for an answer has its question in this window', () => {
    const from = index.indexOf('showWhenReady(mainWindow, {')
    expect(index.slice(from, index.indexOf('\n  })\n', from))).toMatch(/mayShow: \(\) => !windowHiddenForClose\(\),/)
  })

  it('writes the line of a show without the word into the app\'s log', () => {
    const from = index.indexOf('showWhenReady(mainWindow, {')
    expect(index.slice(from, index.indexOf('\n  })\n', from))).toMatch(/log: logInfo,/)
  })
})
