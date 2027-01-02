/**
 * The sample's plain terminal asks nothing, yet the app takes its prompt for a question (public issue #893) and marks its
 * tab and card "needs you". The recorder goes to it as a person would, once each time the app has its sessions again, and
 * ends the run where a picture would still carry the mark. A stand-in window: the tabs, the cards and the terminals.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'

const REPO = process.cwd()
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'record.cjs'))
// A document of its own: the recorder itself is loaded in the plain test environment.
const { JSDOM } = createRequire(join(REPO, 'package.json'))('jsdom') as { JSDOM: new (html: string) => { window: { document: Document; Element: typeof Element } } }
const dom = new JSDOM('<!doctype html><body></body>').window
const plain = req('./lib/plain-terminal.cjs') as {
  PLAIN: { id: string; label: string }[]
  visit: (page: unknown, how: { press: (ref: { within: string }) => Promise<void>; rest: () => Promise<void>; within?: number; every?: number }) => Promise<void>
  check: (page: unknown) => Promise<void>
  owed: (page: unknown) => Promise<boolean>
}

const STORE = 'a4f0c2d19e7b6358a1c0d2e4'
const API = 'b7e1d3f40a8c2957b3d1e5f6'
const INFRA = 'e2c4a6b73f1d5c80e6a4b8c9'

interface App {
  front: string | null
  tabs: string[]
  cards: string[]
  asking: string[]
  prompt: string
  covered: boolean
  held: boolean
}

/** The window as the recorder reads it, drawn from `app`, with the app's own part played on a press: the tab pressed comes
 *  to the front, its mark goes and its terminal is drawn. */
function window_(over: Partial<App> = {}) {
  const app: App = { front: STORE, tabs: [STORE, API, INFRA], cards: [STORE, API, INFRA], asking: [], prompt: 'PS C:\\dev\\platform\\infra>', covered: false, held: false, ...over }
  const pressed: string[] = []
  const rested: number[] = []
  const document = dom.document
  const draw = () => {
    const mark = (id: string) => (app.asking.includes(id) ? ' data-state="waiting"' : ' data-state="idle"')
    document.body.innerHTML = `
      <div data-testid="app-behind"${app.held ? ' inert' : ''}>
        ${app.tabs.map((id) => `<div class="session-tab-shell" data-tab-key="${id}"${mark(id)}><button data-testid="session-tab"${app.front === id ? ' aria-current="true"' : ''}>tab</button></div>`).join('')}
        ${app.cards.map((id) => `<div data-testid="session-card" data-session-id="${id}"${mark(id)}></div>`).join('')}
        ${app.tabs.map((id) => `<div class="xterm-rows"${app.front === id ? '' : ' hidden'}><div>${id === INFRA ? app.prompt : 'accept edits on'}</div><div>  </div></div>`).join('')}
      </div>
      ${app.covered ? '<div data-testid="restoring-overlay"></div>' : ''}`
  }
  draw()
  dom.Element.prototype.checkVisibility = function (this: Element) { return !this.closest('[hidden]') } as Element['checkVisibility']
  // Where a tab stands, so that a point is answered by what is there: a tab is reachable whenever nothing lies over it,
  // the one pressed last or not.
  const at = (el: Element) => app.tabs.indexOf(el.closest('.session-tab-shell')?.getAttribute('data-tab-key') ?? '')
  dom.Element.prototype.getBoundingClientRect = function (this: Element) { return { x: at(this) * 100, y: 0, width: 80, height: 20 } as DOMRect }
  document.elementFromPoint = (x: number) => (app.covered
    ? document.querySelector('[data-testid="restoring-overlay"]')
    : document.querySelectorAll('[data-testid="session-tab"]')[Math.floor(x / 100)] ?? null)
  vi.stubGlobal('document', document)
  const page = { evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) => fn(arg) }
  const press = async (ref: { within: string }) => {
    const id = (document.querySelector(ref.within) as Element).getAttribute('data-tab-key') as string
    pressed.push(id)
    app.front = id
    app.asking = app.asking.filter((x) => x !== id)
    draw()
  }
  const rest = async () => { rested.push(pressed.length) }
  return { app, page, press, rest, pressed, rested, draw }
}

afterEach(() => { vi.unstubAllGlobals() })

describe('the sample’s plain terminals', () => {
  it('are the ones the sample names, and infra is one', () => {
    expect(plain.PLAIN.map((s) => s.label)).toContain('infra')
    expect(plain.PLAIN.find((s) => s.label === 'infra')?.id).toBe(INFRA)
  })
})

describe('the visit to the plain terminal', () => {
  const go = (w: ReturnType<typeof window_>, how: object = {}) => plain.visit(w.page, { press: w.press, rest: w.rest, within: 300, every: 5, ...how })

  it('goes to its tab, waits for its prompt, comes back to the tab that was in front and takes the pointer away', async () => {
    const w = window_({ asking: [INFRA] })
    await go(w)
    expect(w.pressed).toEqual([INFRA, STORE])
    expect(w.rested).toEqual([2])
    expect(w.app.front).toBe(STORE)
  })

  it('is made once for a start of the app, and again for the next one', async () => {
    const w = window_()
    await go(w)
    await go(w)
    expect(w.pressed).toEqual([INFRA, STORE])
    // A new start of the app is a new window.
    const again = window_()
    await go(again)
    expect(again.pressed).toEqual([INFRA, STORE])
  })

  it('is not made while the tab is under a cover, and is made once it can be reached', async () => {
    const w = window_({ covered: true })
    await go(w)
    expect(w.pressed).toEqual([])
    w.app.covered = false
    w.draw()
    await go(w)
    expect(w.pressed).toEqual([INFRA, STORE])
  })

  it('is not made while the window is held behind a panel of its own', async () => {
    const w = window_({ held: true })
    await go(w)
    expect(w.pressed).toEqual([])
  })

  it('waits for no tab at all: with no tab in front, or none for it, nothing is pressed', async () => {
    for (const over of [{ front: null }, { tabs: [STORE, API], cards: [STORE, API] }]) {
      const w = window_(over)
      await go(w)
      expect(w.pressed).toEqual([])
    }
  })

  it('has nothing to do where the plain terminal is in front already', async () => {
    const w = window_({ front: INFRA })
    await go(w)
    await go(w)
    expect(w.pressed).toEqual([])
  })

  it('says which terminal showed no prompt', async () => {
    const w = window_({ prompt: 'Starting' })
    await expect(go(w)).rejects.toThrow('the plain terminal "infra" showed no prompt')
  })

  it.each([
    ['changed the order of the cards', (w: ReturnType<typeof window_>) => { w.app.cards = [API, STORE, INFRA] }],
    ['changed the order of the tabs', (w: ReturnType<typeof window_>) => { w.app.tabs = [API, STORE, INFRA] }],
    ['took a needs-you mark away', (w: ReturnType<typeof window_>) => { w.app.asking = [] }],
  ])('stops the run where it %s', async (what, disturb) => {
    const w = window_({ asking: [API, INFRA] })
    const press = async (ref: { within: string }) => {
      await w.press(ref)
      if (w.pressed.length === 2) { disturb(w); w.draw() }
    }
    await expect(go(w, { press })).rejects.toThrow(`going to the plain terminal "infra" and back ${what}`)
  })
})

describe('a picture that shows a plain terminal asking', () => {
  const sentence = 'the plain terminal "infra" says needs you, and nothing was asked'

  it('ends the run, for its card', async () => {
    const w = window_({ cards: [STORE, INFRA], asking: [INFRA] })
    w.app.tabs = [STORE]
    w.draw()
    await expect(plain.check(w.page)).rejects.toThrow(sentence)
  })

  it('ends the run, for its tab', async () => {
    const w = window_({ cards: [], asking: [INFRA] })
    await expect(plain.check(w.page)).rejects.toThrow(sentence)
  })

  it('passes where no plain terminal asks, whoever else does', async () => {
    const w = window_({ asking: [API] })
    await expect(plain.check(w.page)).resolves.toBeUndefined()
  })

  it('passes under the cover of the sessions coming back, which hides the mark', async () => {
    const w = window_({ asking: [INFRA], covered: true })
    await expect(plain.check(w.page)).resolves.toBeUndefined()
  })

  // After a new start the sessions can stand behind the panel that greets an update: the mark is in no picture of it,
  // and no pointer reaches the tab to clear it yet.
  it('passes where the window is held behind a panel of its own, which hides the mark', async () => {
    const w = window_({ asking: [INFRA], held: true })
    await expect(plain.check(w.page)).resolves.toBeUndefined()
  })
})

// A cover can go between two looks at the screen. A frame that shows the mark the visit has still to clear is not kept.
describe('a mark the visit has still to clear', () => {
  const go = (w: ReturnType<typeof window_>) => plain.visit(w.page, { press: w.press, rest: w.rest, within: 300, every: 5 })

  it('is said of a plain terminal that asks where a picture can show it, until the visit', async () => {
    const w = window_({ asking: [INFRA] })
    expect(await plain.owed(w.page)).toBe(true)
    await go(w)
    expect(await plain.owed(w.page)).toBe(false)
    // Marked again after the visit: that is for the check to end the run on, not to drop.
    w.app.asking = [INFRA]
    w.draw()
    expect(await plain.owed(w.page)).toBe(false)
  })

  it('is not said under a cover, behind a panel, or where nothing asks', async () => {
    for (const over of [{ asking: [INFRA], covered: true }, { asking: [INFRA], held: true }, { asking: [API] }]) {
      expect(await plain.owed(window_(over).page)).toBe(false)
    }
  })
})

// The recorder's own wiring: what it runs before a picture, and when it makes the visit.
describe('the recorder and the plain terminal', () => {
  const rec = req('./record.cjs') as {
    contextOf: (given: { id: string; walk: unknown; theme: string; terms: string[]; aside: string }) => Record<string, any>
    recordWalk: (ctx: unknown, walk: unknown, dir: string) => Promise<{ steps: { acts: { tookMs: number }[] }[] }>
    runAct: (ctx: unknown, act: unknown) => Promise<void>
  }
  const made: string[] = []
  afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); vi.restoreAllMocks() })

  const folders = () => {
    const root = mkdtempSync(join(tmpdir(), 'guide-plain-'))
    made.push(root)
    const dir = join(root, 'rec', 'made-up', 'dark')
    mkdirSync(dir, { recursive: true })
    return { dir, aside: join(root, 'aside') }
  }
  const screen = { reset: () => {}, read: async () => {}, text: () => 'Sessions', joined: () => [], unread: () => [] }
  /** A page that shows `shown` to the recorder's own reading of it and nothing moving on it. */
  const recorded = (standing: object) => ({
    locator: () => ({ filter: () => ({ all: async () => [], count: async () => 0 }) }),
    keyboard: { press: async () => {} },
    evaluate: async (fn: unknown, args: unknown) => {
      if (String(fn).includes('session-tab-shell')) return standing
      return Array.isArray(args) && args.length === 3 ? Buffer.alloc(237 * 155 * 4, 7).map((_v, i) => (i * 7) % 256).toString('base64') : { full: '', part: null }
    },
  })
  const asking = { front: STORE, tabs: [STORE, INFRA], cards: [STORE, INFRA], asking: [INFRA], covered: false }
  const walkOf = (acts: object[]) => ({ name: 'Made up', views: { all: { parts: ['window'] } }, steps: [{ title: 'One', says: 'It is there.', view: ['all'], acts }] })

  it('looks for the mark and then reads the screen for private words, at each picture', async () => {
    const run = folders()
    const read = vi.fn(async () => {})
    const ctx = rec.contextOf({ id: 'ask', walk: walkOf([]), theme: 'dark', terms: [], aside: run.aside })
    ctx.screen = { ...screen, read }
    ctx.page = recorded(asking)
    await expect(ctx.read()).rejects.toThrow('the plain terminal "infra" says needs you')
    ctx.page = recorded({ ...asking, asking: [] })
    await ctx.read()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('ends the walk with the step it was at, and keeps the picture of the failure', async () => {
    const run = folders()
    const ctx = rec.contextOf({ id: 'ask', walk: walkOf([]), theme: 'dark', terms: [], aside: run.aside })
    const picture = async () => Buffer.from('a picture')
    ctx.screen = screen
    ctx.page = recorded(asking)
    ctx.cam = { still: picture, quick: picture }
    await expect(rec.recordWalk(ctx, walkOf([{ do: 'wait' }]), run.dir)).rejects.toThrow('WALK FAILED Made up: step 1 "One": the plain terminal "infra" says needs you, and nothing was asked')
    expect(existsSync(join(run.dir, '01-FAILED.webp'))).toBe(true)
  })

  it('makes the visit once an act that waits has been done, before the next picture, and its time is not the act’s', async () => {
    const run = folders()
    const said: string[] = []
    let n = 0
    const picture = async () => { said.push('picture'); return Buffer.from(`picture ${Math.min(n++, 5)}`) }
    let visited = false
    const ctx = {
      page: recorded({ front: null, tabs: [], cards: [], asking: [], covered: false }),
      cam: { still: picture, quick: picture },
      screen,
      read: async () => {},
      terms: [],
      aside: run.aside,
      visit: async () => {
        said.push('visit')
        if (!visited) { visited = true; await new Promise((r) => setTimeout(r, 1500)) }
      },
    }
    const act = { do: 'key', key: 'Enter', expect: { gone: { file: 'src/renderer/nowhere.tsx', testid: 'gone' } } }
    const out = await rec.recordWalk(ctx, walkOf([act]), run.dir)
    // In the film itself, not once it is over: its settling frames are taken after the visit.
    expect(said.indexOf('visit')).toBeGreaterThan(-1)
    expect(said.slice(said.indexOf('visit')).filter((x) => x === 'picture').length).toBeGreaterThan(4)
    expect(out.steps[0].acts[0].tookMs).toBeLessThan(1200)
  }, 30000)

  it('keeps no frame that shows the mark it has still to clear', async () => {
    const run = folders()
    const developed: string[] = []
    let n = 0
    let looks = 0
    let visited = false
    const page = recorded({ front: null, tabs: [], cards: [], asking: [], covered: false })
    const rest = page.evaluate
    page.evaluate = async (fn: unknown, args: unknown) => {
      if (Array.isArray(args) && args.length === 2) developed.push(Buffer.from(args[1] as string, 'base64').toString())
      return rest(fn, args)
    }
    const picture = async () => Buffer.from(`${visited ? 'clean' : 'marked'} ${Math.min(n++, 6)}`)
    const ctx = {
      page,
      cam: { still: picture, quick: picture },
      screen,
      read: async () => {},
      terms: [],
      aside: run.aside,
      // The tab can be reached only at the third look.
      visit: async () => { if (++looks >= 3) visited = true },
      owed: async () => !visited,
    }
    const act = { do: 'key', key: 'Enter', expect: { gone: { file: 'src/renderer/nowhere.tsx', testid: 'gone' } } }
    await rec.recordWalk(ctx, walkOf([act]), run.dir)
    expect(developed.length).toBeGreaterThan(0)
    expect(developed.filter((x) => x.startsWith('marked'))).toEqual([])
  }, 30000)

  // Every walk's setup comes before its first picture: that is where the sample's mark is taken away.
  it('makes the visit in the walk’s setup too, where an act waits', async () => {
    const visit = vi.fn(async () => {})
    const picture = async () => Buffer.from('a picture')
    const ctx = { page: recorded(asking), cam: { still: picture, quick: picture }, screen, read: async () => {}, visit }
    await rec.runAct(ctx, { do: 'key', key: 'Enter', expect: { gone: { file: 'src/renderer/nowhere.tsx', testid: 'gone' } } })
    expect(visit).toHaveBeenCalled()
  }, 20000)

  it('makes no visit for an act that waits for nothing', async () => {
    const run = folders()
    const visit = vi.fn(async () => {})
    const picture = async () => Buffer.from('a picture')
    const ctx = { page: recorded(asking), cam: { still: picture, quick: picture }, screen, read: async () => {}, terms: [], aside: run.aside, visit }
    await rec.recordWalk(ctx, walkOf([{ do: 'wait' }]), run.dir)
    expect(visit).not.toHaveBeenCalled()
  }, 20000)

  it('asks of the walk’s own page whether a mark is still to be cleared', async () => {
    const ctx = rec.contextOf({ id: 'ask', walk: walkOf([]), theme: 'dark', terms: [], aside: folders().aside })
    ctx.page = recorded(asking)
    expect(await ctx.owed()).toBe(true)
  })

  it('hands the walk’s own page and pointer to the visit', async () => {
    const ctx = rec.contextOf({ id: 'ask', walk: walkOf([]), theme: 'dark', terms: [], aside: folders().aside })
    const seen = vi.spyOn(plain, 'visit').mockResolvedValue(undefined)
    const moved: number[][] = []
    ctx.page = { mouse: { move: async (x: number, y: number) => { moved.push([x, y]) } } }
    await ctx.visit()
    expect(seen).toHaveBeenCalledTimes(1)
    expect(seen.mock.calls[0][0]).toBe(ctx.page)
    await seen.mock.calls[0][1].rest()
    expect(moved).toEqual([[750, 12]])
  })
})
