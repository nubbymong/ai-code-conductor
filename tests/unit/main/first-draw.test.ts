// A window that was shown without Electron's ready-to-show and draws nothing (src/main/first-draw.ts, #1047). A fake window, a fake graphics process
// and a fake clock: nothing here waits for real, no window is made and no process is ended.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { DRAWN_CODE, DRAW_AGAIN_MS, DRAW_ANSWER_MS, DRAW_GRACE_MS, MAX_ENDED, drawAfterShow, type DrawWindow, type FirstDrawDeps } from '../../../src/main/first-draw'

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
    executeJavaScriptInIsolatedWorld: (_world, scripts) => {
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
    answers = [says(true)]
    await run()
    expect(asked).toBe(1)
    expect(ended).toEqual([])
    expect([...log, ...warn]).toEqual([])
  })

  it('that has drawn nothing: the graphics process is ended, and the page then draws', async () => {
    answers = [says(false), says(true)]
    await run()
    expect(ended).toEqual([100])
    expect(warn).toEqual(['[window] the page is loaded and has drawn nothing: the graphics process is ended and a new one starts by itself (1 of 2)'])
    expect(log).toEqual(['[window] the page draws since the graphics process was ended (1 of 2)'])
  })

  // Mutants: the page asked at once; asked again at once.
  it('has half a second to draw after its show, and two seconds after each new graphics process', async () => {
    expect([DRAW_GRACE_MS, DRAW_AGAIN_MS, DRAW_ANSWER_MS]).toEqual([500, 2_000, 1_000])
    answers = [says(false), says(true)]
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
  })

  // Mutant: no limit to how often it is ended.
  it('that never draws: the graphics process is ended twice and no more, the new one the second time', async () => {
    answers = Array.from({ length: 9 }, () => says(false))
    await run()
    expect(MAX_ENDED).toBe(2)
    expect(ended).toEqual([100, 101])
    expect(asked).toBe(3)
    expect(warn[warn.length - 1]).toBe('[window] the page still draws nothing after the graphics process was ended 2 times')
  })

  // Mutant: no answer, or an odd one, taken for "drawn nothing".
  it.each([
    ['does not answer', never],
    ['fails', () => Promise.reject(new Error('the page went'))],
    ['answers in other words', says({ drawn: false })],
  ])('whose page %s is left alone', async (_how, answer) => {
    answers = [answer]
    await run()
    expect(asked).toBe(1)
    expect(ended).toEqual([])
    expect([...log, ...warn]).toEqual([])
  })

  it('whose page does not answer after the graphics process was ended says that much', async () => {
    answers = [says(false), never]
    await run()
    expect(ended).toEqual([100])
    expect(log).toEqual(['[window] the page did not say whether it draws now'])
  })

  it('that is gone, or whose page is, is not asked; one that goes while it is asked ends nothing', async () => {
    gone = true
    await run()
    gone = false; pageGone = true
    await run()
    expect(asked).toBe(0)
    pageGone = false
    answers = [async () => { gone = true; return false }]
    await run()
    expect(ended).toEqual([])
    expect([...log, ...warn]).toEqual([])
  })

  it('with no graphics process, or one that cannot be ended, says so and stops', async () => {
    answers = [says(false), says(false)]
    await run({ graphicsProcess: () => undefined })
    await run({ end: () => { throw new Error('kill EPERM') } })
    expect(asked).toBe(2)
    expect(warn).toEqual([
      '[window] the page is loaded and has drawn nothing, and there is no graphics process to end',
      '[window] the page is loaded and has drawn nothing: the graphics process is ended and a new one starts by itself (1 of 2)',
      '[window] the page is loaded and has drawn nothing, and the graphics process could not be ended: kill EPERM',
    ])
  })

  it.each(['darwin', 'linux'] as const)('on %s nothing is asked', async (platform) => {
    await run({ platform })
    expect(asked).toBe(0)
  })
})

describe('what the page is asked', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const answer = (visibility: string, paints: unknown[]): unknown => {
    vi.stubGlobal('document', { visibilityState: visibility })
    vi.stubGlobal('performance', { getEntriesByType: (type: string) => (type === 'paint' ? paints : ['other']) })
    return (0, eval)(DRAWN_CODE)
  }

  it('is whether it is visible and nothing of it has been drawn', () => {
    expect(answer('visible', [])).toBe(false)
    expect(answer('visible', [{ name: 'first-paint' }])).toBe(true)
    expect(answer('hidden', [])).toBe(true)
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
    expect(call).toContain('end: (pid) => { process.kill(pid) },')
  })
})
