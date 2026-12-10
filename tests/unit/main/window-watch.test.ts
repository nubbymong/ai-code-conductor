// beta.34 freeze tracking, item 3: the window's own freezes. Electron's
// 'unresponsive' and 'responsive' on the window make a span (a stand-in
// window and a fake clock here); one line is logged when it answers again,
// and the span goes to the freeze record's listener. A main stall asks
// whether the window was unresponsive in it, and the page's long tasks in
// its minutes are read back bounded and checked.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'

const logs = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { logs.push(m) }, logWarn: () => {}, logError: () => {} }))
const W = await import('../../../src/main/window-watch')

let now = 10_000
beforeEach(() => {
  logs.length = 0
  now = 10_000
  W._resetWindowWatchForTest(() => now)
})

describe('unresponsive spans', () => {
  it('a span from unresponsive to responsive is logged once and handed on', () => {
    const win = new EventEmitter()
    const heard: unknown[] = []
    W.onWindowAnsweredAgain((s) => heard.push(s))
    W.watchWindowResponsiveness(win as never)
    win.emit('unresponsive')
    now += 6_500
    win.emit('unresponsive')
    now += 500
    win.emit('responsive')
    win.emit('responsive')
    expect(heard).toEqual([{ fromMs: 10_000, toMs: 17_000, ms: 7_000 }])
    expect(logs).toEqual(['[freeze] the window is not answering', '[freeze] the window answered again after 7000 ms (counted from when Electron said it was not answering)'])
  })

  it('a main stall says whether the window was unresponsive in it, and how long of it', () => {
    const win = new EventEmitter()
    W.watchWindowResponsiveness(win as never)
    win.emit('unresponsive')
    now += 3_000
    win.emit('responsive')
    expect(W.windowStateDuring(11_000, 20_000)).toEqual({ unresponsive: true, unresponsiveMs: 2_000 })
    expect(W.windowStateDuring(14_000, 20_000)).toEqual({ unresponsive: false, unresponsiveMs: 0 })
    // One still open counts up to now.
    now = 30_000
    win.emit('unresponsive')
    now = 31_000
    expect(W.windowStateDuring(29_000, 40_000)).toEqual({ unresponsive: true, unresponsiveMs: 1_000 })
  })

  it('a window closed while unresponsive ends its span', () => {
    const win = new EventEmitter()
    const heard: unknown[] = []
    W.onWindowAnsweredAgain((s) => heard.push(s))
    W.watchWindowResponsiveness(win as never)
    win.emit('unresponsive')
    now += 2_000
    win.emit('closed')
    expect(heard).toEqual([{ fromMs: 10_000, toMs: 12_000, ms: 2_000 }])
  })
})

describe('reading the page\'s long tasks', () => {
  it('asks for the span\'s minutes and keeps the figures only', async () => {
    const asked: string[] = []
    const contents = { executeJavaScript: async (code: string) => { asked.push(code); return { fromMinute: 1, toMinute: 2, count: 3, totalMs: 812.4, longestMs: 500, extra: 'dropped' } } }
    expect(await W.readRendererLongTasks(contents, 1_000.4, 9_000.6)).toEqual({ count: 3, totalMs: 812, longestMs: 500 })
    expect(asked[0]).toContain('(1000, 9001)')
  })

  it('a page that does not answer in time reads "no answer"; a bad answer or a throw reads null', async () => {
    vi.useFakeTimers()
    try {
      const hung = { executeJavaScript: () => new Promise<unknown>(() => {}) }
      const p = W.readRendererLongTasks(hung, 1, 2, 1_500)
      await vi.advanceTimersByTimeAsync(1_600)
      expect(await p).toBe('no answer')
    } finally {
      vi.useRealTimers()
    }
    expect(await W.readRendererLongTasks({ executeJavaScript: async () => ({ count: 'x' }) }, 1, 2)).toBeNull()
    expect(await W.readRendererLongTasks({ executeJavaScript: async () => { throw new Error('gone') } }, 1, 2)).toBeNull()
    expect(await W.readRendererLongTasks({ executeJavaScript: async () => null, isDestroyed: () => true }, 1, 2)).toBeNull()
    expect(await W.readRendererLongTasks(null, 1, 2)).toBeNull()
  })
})
