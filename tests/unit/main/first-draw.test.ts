// A window that was shown without Electron's ready-to-show and draws nothing (src/main/first-draw.ts, #1047). A fake window, a fake graphics process
// and a fake clock: nothing here waits for real, no window is made and no process is ended.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), on: vi.fn() } }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn() }))

import {
  DRAWN_CODE, DRAW_AGAIN_MS, DRAW_ANSWER_MS, DRAW_GRACE_MS, MAX_ASKS, YOUNG_PAGE_MS, drawAfterShow, type DrawWindow, type FirstDrawDeps,
} from '../../../src/main/first-draw'
import { FIRST_SHOW_WAIT_MS } from '../../../src/main/first-show'
import { EMPTY_LIMIT_MS, HEARING_WORLD_ID, LIMIT_MS, ROUND_MS, createWindowHearing, type HearingAnswer, type HearingWindow } from '../../../src/main/window-hears'

const ENDED = '[window] the page is loaded and has drawn nothing: the graphics process is ended and a new one starts by itself'
const DRAWS = '[window] the page draws since the graphics process was ended'

const never = (): Promise<unknown> => new Promise(() => {})

let answers: Array<() => Promise<unknown>>
let asked: number
let ended: number[]
let pid: number | undefined
let log: string[]
let warn: string[]
let gone: boolean
let pageGone: boolean

const says = (v: unknown) => () => Promise.resolve(v)
const win: DrawWindow = {
  isDestroyed: () => gone,
  webContents: {
    isDestroyed: () => pageGone,
    executeJavaScriptInIsolatedWorld: (world, scripts) => {
      expect(world).toBe(HEARING_WORLD_ID)
      expect(scripts).toEqual([{ code: DRAWN_CODE }])
      return (answers[asked++] ?? never)()
    },
  },
}
const deps = (over: Partial<FirstDrawDeps> = {}): FirstDrawDeps => ({
  platform: 'win32',
  graphicsProcess: () => pid,
  end: (p) => { ended.push(p); pid = p + 1 },
  log: (m) => { log.push(m) },
  warn: (m) => { warn.push(m) },
  ...over,
})
/** Runs the whole of it, however long it waits. */
async function run(over: Partial<FirstDrawDeps> = {}): Promise<void> {
  const done = drawAfterShow(win, deps(over))
  await vi.advanceTimersByTimeAsync(60_000)
  await done
}

beforeEach(() => {
  vi.useFakeTimers()
  answers = []; asked = 0; ended = []; pid = 100; log = []; warn = []; gone = false; pageGone = false
})
afterEach(() => { vi.useRealTimers() })

describe('a window that was shown without the word', () => {
  // Mutant: the graphics process ended without asking the page.
  it('that has drawn is left alone, and nothing is said', async () => {
    answers = [says('drawn')]
    await run()
    expect(asked).toBe(1)
    expect(ended).toEqual([])
    expect([...log, ...warn]).toEqual([])
  })

  it('that has drawn nothing: the graphics process is ended, and the page then draws', async () => {
    answers = [says('empty'), says('drawn')]
    await run()
    expect(ended).toEqual([100])
    expect(warn).toEqual([ENDED])
    expect(log).toEqual([DRAWS])
  })

  // Mutants: the page asked at once; asked again at once; the limit of an answer that came left running.
  it('has half a second to draw after its show, and two seconds before each further question', async () => {
    expect([DRAW_GRACE_MS, DRAW_AGAIN_MS, DRAW_ANSWER_MS]).toEqual([500, 2_000, 1_000])
    answers = [says('empty'), says('drawn')]
    const done = drawAfterShow(win, deps())
    await vi.advanceTimersByTimeAsync(499)
    expect(asked).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(asked).toBe(1)
    expect(ended).toEqual([100])
    await vi.advanceTimersByTimeAsync(1_999)
    expect(asked).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(asked).toBe(2)
    await done
    expect(vi.getTimerCount()).toBe(0)
  })

  // Mutant: ended at every question that finds it empty. Chromium counts the ends and gives up at the third.
  it('that never draws: the graphics process is ended once and no more', async () => {
    answers = Array.from({ length: 9 }, () => says('empty'))
    await run()
    expect(ended).toEqual([100])
    expect(asked).toBe(2)
    expect(warn).toEqual([ENDED, '[window] the page still draws nothing after the graphics process was ended'])
  })

  // Mutants: no answer, an odd one, a page just loaded or a hidden one taken for "drawn nothing"; the first such answer taken for the last word.
  it.each([
    ['does not answer', never],
    ['fails', () => Promise.reject(new Error('the page went'))],
    ['answers in other words', says({ drawn: false })],
    ['was loaded a moment ago', says('young')],
    ['is hidden', says('hidden')],
  ])('whose page %s is asked again: nothing is ended for it, and the next answer counts', async (_how, answer) => {
    answers = [answer, answer, says('drawn')]
    await run()
    expect([asked, ended]).toEqual([3, []])
    expect([...log, ...warn]).toEqual([])

    answers = [answer, says('empty'), answer, says('drawn')]
    asked = 0
    await run()
    expect([asked, ended]).toEqual([4, [100]])
    expect([...warn, ...log]).toEqual([ENDED, DRAWS])
  })

  // Mutant: no limit to the questions.
  it('whose page never says is asked five times, and the log says that it is not known', async () => {
    await run()
    expect(MAX_ASKS).toBe(5)
    expect([asked, ended]).toEqual([5, []])
    expect(warn).toEqual(['[window] whether the page has drawn is not known: it did not say in 5 questions'])

    answers = [says('empty')]
    asked = 0; warn = []
    await run()
    expect([asked, ended]).toEqual([5, [100]])
    expect(warn).toEqual([ENDED, '[window] whether the page has drawn is not known since the graphics process was ended: it did not say in 5 questions'])
    expect(log).toEqual([])
  })

  it('that is gone, or whose page is, is not asked; one that goes while it is asked ends nothing', async () => {
    gone = true
    await run()
    gone = false; pageGone = true
    await run()
    expect(asked).toBe(0)
    pageGone = false
    answers = [async () => { gone = true; return 'empty' }]
    await run()
    expect(ended).toEqual([])
    expect([...log, ...warn]).toEqual([])
  })

  it('with no graphics process, or one that cannot be ended, says so and stops', async () => {
    answers = [says('empty'), says('empty')]
    await run({ graphicsProcess: () => undefined })
    await run({ end: () => { throw new Error('kill EPERM') } })
    expect(asked).toBe(2)
    expect(warn).toEqual([
      '[window] the page is loaded and has drawn nothing, and there is no graphics process to end',
      ENDED,
      '[window] the page is loaded and has drawn nothing, and the graphics process could not be ended: kill EPERM',
    ])
  })

  // Mutant: a process that ended by itself a moment before taken for one that cannot be ended.
  it('whose graphics process had just ended by itself is asked again', async () => {
    answers = [says('empty'), says('drawn')]
    await run({ end: () => { throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' }) } })
    expect([...warn, ...log]).toEqual([ENDED, DRAWS])
  })

  it.each(['darwin', 'linux'] as const)('on %s nothing is asked', async (platform) => {
    await run({ platform })
    expect(asked).toBe(0)
  })
})

describe('what the page is asked', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const answer = (visibility: string, paints: unknown[], now = YOUNG_PAGE_MS): unknown => {
    vi.stubGlobal('document', { visibilityState: visibility })
    vi.stubGlobal('performance', { getEntriesByType: (type: string) => (type === 'paint' ? paints : ['other']), now: () => now })
    return (0, eval)(DRAWN_CODE)
  }

  it('is whether anything of it has been drawn, and if not whether it is hidden or only just loaded', () => {
    expect(answer('visible', [])).toBe('empty')
    expect(answer('visible', [], YOUNG_PAGE_MS - 1)).toBe('young')
    expect(answer('visible', [{ name: 'first-paint' }])).toBe('drawn')
    expect(answer('visible', [{ name: 'first-paint' }], 40)).toBe('drawn')
    expect(answer('hidden', [])).toBe('hidden')
    expect(answer('hidden', [{ name: 'first-paint' }])).toBe('drawn')
  })
})

/**
 * The two checks on one window, as index.ts runs them: a page that stays empty until the graphics process is ended, and that may hear nothing even then.
 * `answersAfter`: how long the page needs for the question whether it has drawn. `paintsAfter`: from the end of the graphics process; `paintsAfterLoad`:
 * from a load after that.
 */
describe('together with the check that the page hears (window-hears.ts)', () => {
  async function start(is: { answersAfter: number; paintsAfter: number; paintsAfterLoad: number; hearsAtFirst: boolean }) {
    const t0 = Date.now()
    const lines: string[] = []
    let shown = false
    let loadedAt = t0
    let paintsAt = Infinity
    let hears = is.hearsAtFirst
    let heard = false
    let loads = 0
    let answeredAt = NaN
    const painted = (): boolean => Date.now() >= paintsAt
    const later = <T,>(ms: number, v: () => T): Promise<T> => new Promise((resolve) => { setTimeout(() => resolve(v()), ms) })
    const question = (): void => { void hearing.beforeFirstAnswer().then(() => { answeredAt = Date.now() - t0 }) }
    const window: HearingWindow & DrawWindow = {
      isDestroyed: () => false,
      isVisible: () => shown,
      webContents: {
        isDestroyed: () => false,
        executeJavaScriptInIsolatedWorld: (_world, scripts) => {
          if (scripts[0].code === DRAWN_CODE) return later(is.answersAfter, () => (painted() ? 'drawn' : Date.now() - loadedAt < YOUNG_PAGE_MS ? 'young' : 'empty'))
          const say = (): HearingAnswer => ({ heard, drawn: shown && painted(), empty: !painted() })
          return heard || scripts[0].code.includes('|| 0 === 0') ? Promise.resolve(say()) : later(ROUND_MS, say)
        },
        sendInputEvent: () => { if (hears && painted()) heard = true },
        reload: () => { loads++; loadedAt = Date.now(); paintsAt = Date.now() + is.paintsAfterLoad; hears = true; heard = false; setTimeout(question, 20) },
      },
    }
    const hearing = createWindowHearing({
      platform: 'win32', getWindow: () => window, now: () => Date.now(),
      after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) },
      info: (l) => lines.push(l), warn: (l) => lines.push(l),
    })
    question()
    await vi.advanceTimersByTimeAsync(FIRST_SHOW_WAIT_MS)
    shown = true
    const done = drawAfterShow(window, deps({
      end: (p) => { ended.push(p); paintsAt = Date.now() + is.paintsAfter }, log: (l) => { lines.push(l) }, warn: (l) => { lines.push(l) },
    }))
    await vi.advanceTimersByTimeAsync(60_000)
    await done
    return { lines: lines.map((l) => l.replace(/\d+ ms/g, 'n ms')), loads, answeredAt }
  }

  // Mutant: the hearing check's five seconds run on while the window is empty: they are over before this page's keys are counted.
  it('a page that draws late and hears nothing is loaded again, and then draws and hears', async () => {
    const s = await start({ answersAfter: 750, paintsAfter: 1_000, paintsAfterLoad: 40, hearsAtFirst: false })
    expect([ended, s.loads]).toEqual([[100], 1])
    expect(s.lines).toEqual([
      ENDED,
      '[window] the page is drawn and heard none of 10 keys in n ms: it is loaded again (1 of 2)',
      expect.stringMatching(/^\[window\] the page hears keys: n ms after its first question, \d+ sent, loaded again 1 time\(s\)$/),
      DRAWS,
    ])
    expect(s.answeredAt).toBeGreaterThan(LIMIT_MS)
  })

  // Mutant: a page that was loaded again a moment ago taken for one that draws nothing.
  it('a page loaded again that needs its time to draw is not taken for an empty one', async () => {
    const s = await start({ answersAfter: 5, paintsAfter: 200, paintsAfterLoad: 1_800, hearsAtFirst: false })
    expect([ended, s.loads]).toEqual([[100], 1])
    expect(s.lines).toContain(DRAWS)
    expect(s.lines.join('\n')).not.toContain('still draws nothing')
  })

  it('a page that hears once it draws is not loaded again', async () => {
    const s = await start({ answersAfter: 5, paintsAfter: 300, paintsAfterLoad: 40, hearsAtFirst: true })
    expect([ended, s.loads]).toEqual([[100], 0])
    expect(s.lines).toContain(DRAWS)
  })

  it('a page that never draws has its first answer all the same, after the other check is done', async () => {
    const s = await start({ answersAfter: 5, paintsAfter: 1e9, paintsAfterLoad: 1e9, hearsAtFirst: false })
    expect([ended, s.loads]).toEqual([[100], 0])
    expect(s.lines).toContain('[window] the page still draws nothing after the graphics process was ended')
    expect(s.answeredAt).toBeLessThanOrEqual(EMPTY_LIMIT_MS + ROUND_MS)
    // The longest the other check can take, counted from the page's load.
    expect(EMPTY_LIMIT_MS).toBeGreaterThan(FIRST_SHOW_WAIT_MS + DRAW_GRACE_MS + MAX_ASKS * DRAW_ANSWER_MS + (MAX_ASKS - 1) * DRAW_AGAIN_MS)
  })
})

describe('the app', () => {
  // index.ts builds the window and cannot be imported here: its text is read, as other start-order tests do.
  const index = readFileSync(join(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
  const from = index.indexOf('showWhenReady(mainWindow, {')
  const call = index.slice(from, index.indexOf('\n  })\n', from))

  it('asks it of a window shown without the word, and only then', () => {
    expect(index.match(/\bdrawAfterShow\(/g)).toHaveLength(1)
    expect(call).toMatch(/shownWithoutWord: \(\) => \{\n\s+void drawAfterShow\(mainWindow!, \{/)
  })

  it('ends its own graphics process and no other', () => {
    expect(call).toContain("graphicsProcess: () => app.getAppMetrics().find((m) => m.type === 'GPU')?.pid,")
    expect(call).toMatch(/\n\s+end: \(pid\) => \{ process\.kill\(pid\) \},\n/)
  })
})
