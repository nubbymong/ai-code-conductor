// 2.1.3-beta.43 (held output): a terminal the window says is off screen gets at most four sends a second, every byte in
// order. A terminal the window has not said that of is on screen and gets each piece at once. What the window orders
// against the output (an exit, a line of the app's own, a replay, a word about the tab's link) comes after what is held.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  MAIN_LINE, dropHeldOutput, emitSessionOutput, releaseHeldOutput, sendAfterOutput, setSessionOutputCopy,
  setSessionOutputScreenWatch, setSessionOutputWatchdog, setTerminalsOffScreen,
} from '../../../src/main/session-output'
import { openSession } from '../../../src/main/sessions/session-directory'
import { ptyDataChannel } from '../../../src/shared/ipc-channels'
import { HELD_OUTPUT_MAX_CHARS, HELD_OUTPUT_MS } from '../../../src/shared/held-output'

let sends: Array<[string, ...unknown[]]>
let gone: boolean
const win = { isDestroyed: () => gone, webContents: { send: (channel: string, ...args: unknown[]) => { sends.push([channel, ...args]) } } }

let n = 0
/** A tab that has its record, as a spawn opens it. */
function tab(): string {
  const id = `held-${++n}`
  openSession(id)
  return id
}
const out = (id: string): string[] => sends.filter((s) => s[0] === ptyDataChannel(id)).map((s) => s[1] as string)
const say = (id: string, data: string): void => { emitSessionOutput(win, id, data) }

beforeEach(() => {
  vi.useFakeTimers()
  sends = []
  gone = false
})
afterEach(() => {
  setTerminalsOffScreen([])
  setSessionOutputCopy(null)
  setSessionOutputScreenWatch(null)
  setSessionOutputWatchdog(null)
  vi.useRealTimers()
})

describe('a terminal on screen', () => {
  it('gets each piece at once, and so does one the window never spoke of', () => {
    const shown = tab()
    const unheard = tab()
    setTerminalsOffScreen(['some-other-terminal'])
    say(shown, 'a'); say(shown, 'b'); say(unheard, 'c'); say(unheard, 'd')
    expect(out(shown)).toEqual(['a', 'b'])
    expect(out(unheard)).toEqual(['c', 'd'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a tab with no record is not held, whatever the window says', () => {
    setTerminalsOffScreen(['no-record'])
    say('no-record', 'a'); say('no-record', 'b')
    expect(out('no-record')).toEqual(['a', 'b'])
  })
})

describe('a terminal nobody sees', () => {
  it('gets the first piece at once and then at most four sends a second, every byte in order', () => {
    const id = tab()
    setTerminalsOffScreen([id])
    const pieces = Array.from({ length: 80 }, (_, i) => `<${i}>`)
    for (const p of pieces.slice(0, 40)) { say(id, p); vi.advanceTimersByTime(25) }
    expect(out(id)[0]).toBe('<0>')
    // One second of output, forty pieces: the first and one a quarter second.
    expect(out(id).length).toBeLessThanOrEqual(5)
    for (const p of pieces.slice(40)) { say(id, p); vi.advanceTimersByTime(25) }
    expect(out(id).length).toBeLessThanOrEqual(9)
    vi.advanceTimersByTime(2 * HELD_OUTPUT_MS)
    expect(out(id).join('')).toBe(pieces.join(''))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('joins an escape sequence and a surrogate pair split across pieces unchanged', () => {
    const id = tab()
    setTerminalsOffScreen([id])
    const face = String.fromCodePoint(0x1f600)
    say(id, 'x')
    for (const p of ['\x1b[3', '1mred', face.slice(0, 1), face.slice(1)]) say(id, p)
    vi.advanceTimersByTime(HELD_OUTPUT_MS)
    expect(out(id).join('')).toBe(`x\x1b[31mred${face}`)
    expect(out(id)).toHaveLength(2)
  })

  it('sends at once when 64 KB is held', () => {
    const id = tab()
    setTerminalsOffScreen([id])
    say(id, 'first')
    const big = 'y'.repeat(HELD_OUTPUT_MAX_CHARS)
    say(id, 'a')
    say(id, big)
    expect(out(id)).toEqual(['first', `a${big}`])
  })

  it('is heard by the Watchdog, the screen watch and the copy piece by piece, as before', () => {
    const id = tab()
    const fed: string[] = []; const copied: string[] = []; const watched: string[] = []
    setSessionOutputWatchdog((_s, d) => fed.push(d))
    setSessionOutputCopy((_s, d) => copied.push(d))
    setSessionOutputScreenWatch((s) => watched.push(s))
    setTerminalsOffScreen([id])
    say(id, 'a'); say(id, 'b'); say(id, 'c')
    expect(fed).toEqual(['a', 'b', 'c'])
    expect(copied).toEqual(['a', 'b', 'c'])
    expect(watched).toEqual([id, id, id])
    expect(out(id)).toEqual(['a'])
  })

  it('gets what is held as soon as the window says it is shown, and then each piece at once', () => {
    const id = tab()
    const other = tab()
    setTerminalsOffScreen([id, other])
    say(id, 'a'); say(id, 'b'); say(id, 'c'); say(other, 'd'); say(other, 'e')
    setTerminalsOffScreen([other])
    expect(out(id)).toEqual(['a', 'bc'])
    expect(out(other)).toEqual(['d'])
    say(id, 'f'); say(id, 'g')
    expect(out(id)).toEqual(['a', 'bc', 'f', 'g'])
  })

  it('takes only ids from the window', () => {
    const id = tab()
    setTerminalsOffScreen([id])
    setTerminalsOffScreen('everything' as never)
    say(id, 'a'); say(id, 'b')
    expect(out(id), 'a word that is no list leaves what was said').toEqual(['a'])
    setTerminalsOffScreen([7, null, {}, 'x'.repeat(10_000)] as never)
    expect(out(id), 'a new list without it shows it').toEqual(['a', 'b'])
  })
})

describe('what comes after the output', () => {
  const held = (): string => {
    const id = tab()
    setTerminalsOffScreen([id])
    say(id, 'a'); say(id, 'b')
    return id
  }

  it('an exit', () => {
    const id = held()
    sendAfterOutput(win, id, `pty:exit:${id}`, 3)
    expect(sends).toEqual([[ptyDataChannel(id), 'a'], [ptyDataChannel(id), 'b'], [`pty:exit:${id}`, 3]])
    vi.advanceTimersByTime(2 * HELD_OUTPUT_MS)
    expect(sends).toHaveLength(3)
  })

  it('a line of the app\'s own, which goes at once', () => {
    const id = held()
    emitSessionOutput(win, id, 'ended', MAIN_LINE)
    expect(out(id)).toEqual(['a', 'b', 'ended'])
  })

  it('a replay: its chunk goes alone and at once, after the word that says it comes', () => {
    const id = held()
    sendAfterOutput(win, id, `pty:replayAt:${id}`, { length: 6 })
    say(id, 'replay')
    say(id, 'after')
    expect(sends.map((s) => s[1])).toEqual(['a', 'b', { length: 6 }, 'replay'])
    vi.advanceTimersByTime(HELD_OUTPUT_MS)
    expect(out(id)).toEqual(['a', 'b', 'replay', 'after'])
  })

  it('the end of the hold: a release sends it now', () => {
    const id = held()
    releaseHeldOutput(id)
    expect(out(id)).toEqual(['a', 'b'])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a tab that is closed or restarted', () => {
  it('lets go of what is held and of its timer, so none of it reaches the next run', () => {
    const id = tab()
    setTerminalsOffScreen([id])
    say(id, 'old-1'); say(id, 'old-2')
    dropHeldOutput(id)
    expect(vi.getTimerCount()).toBe(0)
    openSession(id)
    say(id, 'new')
    vi.advanceTimersByTime(2 * HELD_OUTPUT_MS)
    expect(out(id)).toEqual(['old-1', 'new'])
  })

  it('a window that goes takes nothing and throws nothing', () => {
    const id = tab()
    setTerminalsOffScreen([id])
    say(id, 'a'); say(id, 'b')
    gone = true
    expect(() => vi.advanceTimersByTime(2 * HELD_OUTPUT_MS)).not.toThrow()
    expect(out(id)).toEqual(['a'])
  })
})

describe('where the window speaks and where a tab ends', () => {
  const text = (file: string): string => readFileSync(resolve(__dirname, '../../..', file), 'utf8').replace(/\r\n/g, '\n')

  it('the call is answered for the app\'s own window only', () => {
    const src = text('src/main/ipc/pty-handlers.ts')
    expect(src.includes('ipcMain.on(IPC.PTY_OFF_SCREEN, (event, ids: unknown) => {\n    if (fromApp(event)) setTerminalsOffScreen(ids)')).toBe(true)
  })

  it('a kill from the window drops what is held, unless the tab stays on screen', () => {
    const src = text('src/main/ipc/pty-handlers.ts')
    const at = src.indexOf("ipcMain.on('pty:kill'")
    const handler = src.slice(at, src.indexOf("if (reason === 'restart') killPty(", at))
    expect(handler.includes("if (reason !== 'stop') dropHeldOutput(sessionId)")).toBe(true)
  })

  it('a window that loads again is one that has said nothing', () => {
    expect(text('src/main/index.ts').includes("mainWindow.webContents.on('did-start-loading', () => setTerminalsOffScreen([]))")).toBe(true)
  })
})
