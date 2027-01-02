/**
 * The check that the app's window hears keys at the start of its page (window-hears.ts, issue 816): what it judges, what it never judges, and what the
 * page's first question is held for. The window is a stand-in whose page answers as asked; its clock is the test's own. The code the page runs is run
 * here as the text it is, in a window of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import vm from 'node:vm'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), on: vi.fn() } }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn() }))

import {
  EMPTY_LIMIT_MS, HEARING_KEY, HEARING_WORLD_ID, LIMIT_MS, LISTENER_STAYS_MS, MAX_RELOADS, RELOAD_WAIT_MS, ROUNDS_TO_BE_SURE, ROUND_MS,
  createWindowHearing, hearingCode, windowHearing, type HearingAnswer, type HearingWindow,
} from '../../../src/main/window-hears'
import { DEFAULT_SHORTCUTS } from '../../../src/renderer/utils/shortcuts'

/** A page: whether it hears, from when it is drawn, whether it answers (or until when), whether it is hidden. A page loaded again is the next of `pages`. */
interface PageIs { hears: boolean; drawnAfterMs?: number; answers?: boolean; silentAfterMs?: number; throws?: boolean; hidden?: boolean }

function standIn(pages: PageIs[], opts: { platform?: NodeJS.Platform; shown?: boolean } = {}) {
  const at = { page: 0, since: Date.now() }
  const sent: Array<{ type: string; keyCode: string; page: number }> = []
  const lines: string[] = []
  let heard = false
  let destroyed = false
  const is = (): PageIs => pages[Math.min(at.page, pages.length - 1)]
  const painted = (): boolean => Date.now() - at.since >= (is().drawnAfterMs ?? 0)
  const drawn = (): boolean => !is().hidden && painted()
  const win: HearingWindow = {
    isDestroyed: () => destroyed,
    isVisible: () => opts.shown !== false,
    webContents: {
      isDestroyed: () => destroyed,
      executeJavaScriptInIsolatedWorld: (world, scripts) => {
        expect(world).toBe(HEARING_WORLD_ID)
        if (is().throws) return Promise.reject(new Error('the page is gone'))
        if (is().answers === false || Date.now() - at.since >= (is().silentAfterMs ?? Infinity)) return new Promise(() => { /* never */ })
        const waits = !scripts[0].code.includes('|| 0 === 0')
        const say = (): HearingAnswer => ({ heard, drawn: drawn(), empty: !is().hidden && !painted() })
        return waits && !heard ? new Promise((resolve) => setTimeout(() => resolve(say()), ROUND_MS)) : Promise.resolve(say())
      },
      sendInputEvent: (e) => {
        sent.push({ ...e, page: at.page })
        // A page that has not drawn drops its keys, as Chromium does.
        if (is().hears && drawn()) heard = true
      },
      reload: () => { at.page++; at.since = Date.now(); heard = false; reloaded.push(Date.now()) },
    },
  }
  const reloaded: number[] = []
  const hearing = createWindowHearing({
    platform: opts.platform ?? 'win32',
    getWindow: () => (destroyed ? null : win),
    now: () => Date.now(),
    after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) },
    info: (l) => lines.push(`info ${l}`),
    warn: (l) => lines.push(`warn ${l}`),
  })
  /** The page's first question: `done.at` is when it was answered. */
  const ask = (): { at: number | null } => {
    const done: { at: number | null } = { at: null }
    const t0 = Date.now()
    void hearing.beforeFirstAnswer().then(() => { done.at = Date.now() - t0 })
    return done
  }
  /** The page is loaded again for a reason that is not the check's: the next of `pages` is on screen. */
  const loadAgain = (): void => { at.page++; at.since = Date.now(); heard = false }
  return { ask, sent, lines, reloaded, loadAgain, destroy: () => { destroyed = true } }
}

describe('the window is asked whether it hears a key, at the start of its page', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('a page that hears has its answer after one key, and is not loaded again', async () => {
    const w = standIn([{ hears: true }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS)
    expect(q.at).not.toBeNull()
    expect(w.sent.map((s) => `${s.type} ${s.keyCode}`)).toEqual([`keyDown ${HEARING_KEY}`, `keyUp ${HEARING_KEY}`])
    expect(w.reloaded).toEqual([])
    expect(w.lines).toHaveLength(1)
    expect(w.lines[0]).toMatch(/^info \[window\] the page hears keys: \d+ ms after its first question, 1 sent$/)
  })

  it('keys sent before the page has drawn are not counted against it: a page that draws late is not loaded again', async () => {
    const w = standIn([{ hears: true, drawnAfterMs: ROUND_MS * (ROUNDS_TO_BE_SURE + 5) }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS * (ROUNDS_TO_BE_SURE + 8))
    expect(q.at).not.toBeNull()
    expect(w.reloaded).toEqual([])
  })

  it('a key sent before the page had drawn is not counted, though the page has drawn by the time it is answered', async () => {
    const w = standIn([{ hears: false, drawnAfterMs: ROUND_MS / 2 }])
    w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS * (ROUNDS_TO_BE_SURE + 1) + 1)
    expect(w.reloaded).toHaveLength(1)
    expect(w.sent.filter((s) => s.type === 'keyDown')).toHaveLength(ROUNDS_TO_BE_SURE + 1)
  })

  it('a drawn page that hears none of the keys is loaded again, and its own question is not answered before the new page has asked', async () => {
    const w = standIn([{ hears: false }, { hears: true }])
    const old = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS * ROUNDS_TO_BE_SURE)
    expect(w.reloaded).toHaveLength(1)
    expect(w.sent.filter((s) => s.type === 'keyDown')).toHaveLength(ROUNDS_TO_BE_SURE)
    await vi.advanceTimersByTimeAsync(RELOAD_WAIT_MS - 500)
    expect(old.at).toBeNull()
    const fresh = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS)
    expect(old.at).not.toBeNull()
    expect(fresh.at).not.toBeNull()
    expect(w.reloaded).toHaveLength(1)
    expect(w.lines[0]).toMatch(/^warn \[window\] the page is drawn and heard none of 10 keys in \d+ ms: it is loaded again \(1 of 2\)$/)
    expect(w.lines[1]).toMatch(/^info \[window\] the page hears keys: .*, loaded again 1 time\(s\)$/)
  })

  it('a page that never hears is loaded again twice and then has its answer', async () => {
    const w = standIn([{ hears: false }])
    for (let i = 0; i <= MAX_RELOADS; i++) {
      const q = w.ask()
      await vi.advanceTimersByTimeAsync(ROUND_MS * ROUNDS_TO_BE_SURE + 1)
      if (i < MAX_RELOADS) expect(q.at).toBeNull()
      else expect(q.at).not.toBeNull()
    }
    expect(w.reloaded).toHaveLength(MAX_RELOADS)
    expect(w.lines.at(-1)).toMatch(/^warn \[window\] the page still hears no key after it was loaded again 2 time\(s\)$/)
  })

  it('the count of loads starts again once a page has heard: a later deaf page is loaded twice again', async () => {
    const w = standIn([{ hears: false }, { hears: true }, { hears: false }])
    const round = ROUND_MS * ROUNDS_TO_BE_SURE + 1
    w.ask()
    await vi.advanceTimersByTimeAsync(round)
    w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS)
    expect(w.reloaded).toHaveLength(1)
    w.loadAgain()
    for (let i = 0; i <= MAX_RELOADS; i++) {
      w.ask()
      await vi.advanceTimersByTimeAsync(round)
    }
    expect(w.reloaded).toHaveLength(1 + MAX_RELOADS)
  })

  it('a load that never comes does not leave the page waiting', async () => {
    const w = standIn([{ hears: false }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS * ROUNDS_TO_BE_SURE + RELOAD_WAIT_MS + 1)
    expect(q.at).not.toBeNull()
    expect(w.reloaded).toHaveLength(1)
  })

  it.each<[string, PageIs, { shown?: boolean }]>([
    ['a page that is hidden', { hears: false, hidden: true }, {}],
    ['a hidden page that never draws', { hears: false, hidden: true, drawnAfterMs: 1e9 }, {}],
    ['a window that is not shown', { hears: false }, { shown: false }],
    ['a window that is not shown and whose page never draws', { hears: false, drawnAfterMs: 1e9 }, { shown: false }],
    ['a page that does not answer', { hears: false, answers: false }, {}],
  ])('%s is not judged: no load, and the answer comes at the limit', async (_name, page, opts) => {
    const w = standIn([page], opts)
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(LIMIT_MS - ROUND_MS)
    expect(q.at).toBeNull()
    await vi.advanceTimersByTimeAsync(ROUND_MS * 2)
    expect(q.at).not.toBeNull()
    expect(w.reloaded).toEqual([])
    expect(w.lines).toHaveLength(1)
    expect(w.lines[0]).toMatch(/^info \[window\] whether the page hears keys is not known: /)
  })

  // Mutant: the limit runs on while the shown window is empty.
  it('a shown page that draws only after the limit still has its keys counted: a deaf one is loaded again', async () => {
    const w = standIn([{ hears: false, drawnAfterMs: LIMIT_MS + 3_000 }, { hears: true }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(LIMIT_MS + 3_000)
    expect(q.at).toBeNull()
    expect(w.reloaded).toEqual([])
    await vi.advanceTimersByTimeAsync(ROUND_MS * (ROUNDS_TO_BE_SURE + 1))
    expect(w.reloaded).toHaveLength(1)
    expect(q.at).toBeNull()
    w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS)
    expect(q.at).not.toBeNull()
  })

  // Mutant: one empty answer holds the longer limit to its end.
  it('a shown page that was empty and then does not answer has its answer the usual time after it was last empty', async () => {
    const w = standIn([{ hears: false, drawnAfterMs: 1e9, silentAfterMs: 4_000 }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(LIMIT_MS + ROUND_MS * 2)
    expect(q.at).toBeNull()
    await vi.advanceTimersByTimeAsync(4_000)
    expect(q.at).not.toBeNull()
    expect(q.at!).toBeGreaterThan(4_000 + LIMIT_MS - ROUND_MS * 2)
    expect(q.at!).toBeLessThanOrEqual(4_000 + LIMIT_MS + ROUND_MS)
    expect(w.reloaded).toEqual([])
  })

  // Mutant: no limit at all for an empty page.
  it('a shown page that never draws is not judged, and has its answer at the longer limit', async () => {
    expect(EMPTY_LIMIT_MS).toBe(20_000)
    const w = standIn([{ hears: false, drawnAfterMs: 1e9 }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(EMPTY_LIMIT_MS - ROUND_MS)
    expect(q.at).toBeNull()
    await vi.advanceTimersByTimeAsync(ROUND_MS * 2)
    expect(q.at).not.toBeNull()
    expect(w.reloaded).toEqual([])
    expect(w.lines).toHaveLength(1)
    expect(w.lines[0]).toMatch(/^info \[window\] whether the page hears keys is not known: /)
  })

  it('a page whose world cannot be read has its answer at once and is not loaded again', async () => {
    const w = standIn([{ hears: false, throws: true }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(1)
    expect(q.at).not.toBeNull()
    expect(w.reloaded).toEqual([])
  })

  it('a page that asks twice shares one check and one load', async () => {
    const w = standIn([{ hears: false }, { hears: true }])
    const a = w.ask()
    const b = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS * ROUNDS_TO_BE_SURE + 1)
    expect(w.reloaded).toHaveLength(1)
    expect([a.at, b.at]).toEqual([null, null])
    const fresh = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS)
    expect([a.at, b.at, fresh.at].every((x) => x !== null)).toBe(true)
  })

  it('a window closed meanwhile is left alone', async () => {
    const w = standIn([{ hears: false }])
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(ROUND_MS * 3)
    w.destroy()
    await vi.advanceTimersByTimeAsync(ROUND_MS * 2)
    expect(q.at).not.toBeNull()
    expect(w.reloaded).toEqual([])
  })

  it.each<NodeJS.Platform>(['darwin', 'linux'])('%s: nothing is sent and nothing waits', async (platform) => {
    const w = standIn([{ hears: false }], { platform })
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(0)
    expect(q.at).toBe(0)
    expect(w.sent).toEqual([])
    expect(w.lines).toEqual([])
  })
})

describe('the code the page runs', () => {
  interface Listener { type: string; fn: (e: unknown) => void; capture: boolean }
  function pageWindow(state: { drawn: boolean; visible: boolean }) {
    const listeners: Listener[] = []
    const window: Record<string, unknown> = {
      addEventListener: (type: string, fn: (e: unknown) => void, capture: boolean) => { listeners.push({ type, fn, capture }) },
      removeEventListener: (type: string, fn: (e: unknown) => void) => {
        const i = listeners.findIndex((l) => l.type === type && l.fn === fn)
        if (i >= 0) listeners.splice(i, 1)
      },
    }
    const context = vm.createContext({
      window, setTimeout, clearTimeout, Promise,
      document: { get visibilityState() { return state.visible ? 'visible' : 'hidden' } },
      performance: { getEntriesByType: (t: string) => (t === 'paint' && state.drawn ? [{}] : []) },
    })
    const run = (waitMs: number): unknown => vm.runInContext(hearingCode(waitMs), context)
    const press = (e: { type: string; key?: string; isTrusted?: boolean }) => {
      const seen = { stopped: false, prevented: false }
      for (const l of [...listeners]) if (l.type === e.type) l.fn({ isTrusted: true, ...e, stopImmediatePropagation: () => { seen.stopped = true }, preventDefault: () => { seen.prevented = true } })
      return seen
    }
    return { run, press, listeners }
  }
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('says at once what it has, and sets its listener once', async () => {
    const p = pageWindow({ drawn: false, visible: true })
    expect(await p.run(0)).toEqual({ heard: false, drawn: false, empty: true })
    const n = p.listeners.length
    expect(await p.run(0)).toEqual({ heard: false, drawn: false, empty: true })
    expect(p.listeners).toHaveLength(n)
    expect(p.listeners.every((l) => l.capture)).toBe(true)
  })

  it('answers the moment the key comes, and the key ends there', async () => {
    const p = pageWindow({ drawn: true, visible: true })
    await p.run(0)
    const answer = p.run(ROUND_MS) as Promise<unknown>
    expect(p.press({ type: 'keydown', key: HEARING_KEY })).toEqual({ stopped: true, prevented: true })
    expect(await answer).toEqual({ heard: true, drawn: true, empty: false })
    expect(await p.run(ROUND_MS)).toEqual({ heard: true, drawn: true, empty: false })
  })

  it('a key or a pointer of the user\'s says so too, and goes on to the app', async () => {
    for (const e of [{ type: 'keydown', key: 'a' }, { type: 'pointermove' }, { type: 'pointerdown' }]) {
      const p = pageWindow({ drawn: true, visible: true })
      await p.run(0)
      expect(p.press(e)).toEqual({ stopped: false, prevented: false })
      expect(await p.run(0)).toEqual({ heard: true, drawn: true, empty: false })
    }
  })

  it('an event a script made says nothing', async () => {
    const p = pageWindow({ drawn: true, visible: true })
    await p.run(0)
    p.press({ type: 'keydown', key: 'a', isTrusted: false })
    expect(await p.run(0)).toEqual({ heard: false, drawn: true, empty: false })
  })

  it('without a key it answers after its time; a hidden page is neither drawn nor empty', async () => {
    const p = pageWindow({ drawn: true, visible: false })
    await p.run(0)
    const answer = p.run(ROUND_MS) as Promise<unknown>
    await vi.advanceTimersByTimeAsync(ROUND_MS)
    expect(await answer).toEqual({ heard: false, drawn: false, empty: false })
    expect(await pageWindow({ drawn: false, visible: false }).run(0)).toEqual({ heard: false, drawn: false, empty: false })
  })

  it('its listener is gone a moment after a key was heard: a real F24 is the user\'s', async () => {
    const p = pageWindow({ drawn: true, visible: true })
    await p.run(0)
    p.press({ type: 'keydown', key: HEARING_KEY })
    expect(p.press({ type: 'keyup', key: HEARING_KEY }).stopped).toBe(true)
    await vi.advanceTimersByTimeAsync(LISTENER_STAYS_MS)
    expect(p.listeners).toEqual([])
  })
})

describe('the key itself', () => {
  // The listener of the app that is set up before the check's one (the shortcuts', on the window) hears the key first: it must have nothing to do with it.
  it('is no shortcut of the app', () => {
    expect(Object.values(DEFAULT_SHORTCUTS).flatMap((s) => s.split('+'))).not.toContain(HEARING_KEY)
  })
})

describe('the check as index.ts wires it', () => {
  const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
  beforeEach(() => { vi.useFakeTimers(); Object.defineProperty(process, 'platform', { value: 'win32', configurable: true }) })
  afterEach(() => { vi.useRealTimers(); Object.defineProperty(process, 'platform', hostPlatform) })

  it('holds the answer no longer than its limit, also where the computer\'s clock is set back meanwhile', async () => {
    const mainFrame = {}
    const webContents = {
      mainFrame, isDestroyed: () => false, sendInputEvent: vi.fn(), reload: vi.fn(),
      // A hidden page: it is never counted, so only the limit ends its check.
      executeJavaScriptInIsolatedWorld: () => new Promise((r) => setTimeout(() => r({ heard: false, drawn: false, empty: false }), ROUND_MS)),
    }
    const win = { isDestroyed: () => false, isVisible: () => true, webContents } as unknown as BrowserWindow
    let answered = false
    void windowHearing(() => win)({ sender: webContents, senderFrame: mainFrame } as unknown as IpcMainInvokeEvent).then(() => { answered = true })
    await vi.advanceTimersByTimeAsync(ROUND_MS * 3)
    vi.setSystemTime(Date.now() - 60 * 60_000)
    await vi.advanceTimersByTimeAsync(LIMIT_MS)
    expect(answered).toBe(true)
  })
})
