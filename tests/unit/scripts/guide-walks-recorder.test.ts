/**
 * [host] What the recorder keeps of one walk (scripts/guide-walks/record.cjs,
 * recordWalk), run with a stand-in page and camera: the lists that are open in
 * each step's picture at rest are written with the step, and one that the
 * picture cuts fails the step.
 *
 * No browser and no app: the page is a few functions that answer as told. The
 * run's folders are made in a folder of this test's own.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { isAbsolute, join, relative, resolve } from 'path'
import { createRequire } from 'module'
import { captureLaunchEnv } from '../../../scripts/capture-env'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const req = createRequire(join(WALKS, 'record.cjs'))
type Box = [number, number, number, number]
type List = { name: string; box: { x: number; y: number; width: number; height: number } }
type Recorded = { steps: { n: number; after: string; lists?: { name: string; box: Box }[] }[]; wrong: string[] }
const { recordWalk, heldDirOf } = req('./record.cjs') as {
  recordWalk: (ctx: unknown, walk: unknown, dir: string) => Promise<Recorded>
  heldDirOf: (out: string, id: string, theme: string) => string
}

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })

/** A picture whose pixels are of many colours, so no view of it is one colour. */
const manyColours = () => {
  const out = Buffer.alloc(237 * 155 * 4)
  for (let i = 0; i < out.length; i++) out[i] = (i * 7 + (i >> 9)) % 256
  return out.toString('base64')
}

/** A window that stands still, with `lists` open and `text` on it. */
function window_({ lists = [] as List[], text = () => 'Sessions', joined = () => [] as string[] } = {}) {
  const page = {
    locator: (css: string) => ({
      filter: () => ({
        all: async () => (css.includes('[role="menu"]') ? lists.map((l) => ({ boundingBox: async () => l.box, getAttribute: async () => l.name })) : []),
        count: async () => 0,
      }),
    }),
    // The recorder asks the page for two things on a walk like this: a frame's
    // parts (two pictures) and a picture's colours (a picture, a box, a scale).
    evaluate: async (_fn: unknown, args: unknown[]) => (args.length === 3 ? manyColours() : { full: '', part: null }),
  }
  const picture = Buffer.from('a picture of the window')
  const screen = { reset: () => {}, read: async () => {}, text, joined, unread: () => [] as string[] }
  return { page, cam: { still: async () => picture, quick: async () => picture }, screen, read: screen.read, terms: [] as string[] }
}

const WALK = {
  name: 'Made up',
  views: { all: { parts: ['window'] } },
  steps: [{ title: 'One', says: 'It is there.', view: ['all'], acts: [{ do: 'wait' }] }],
}

/** The folders of one run, in a folder of this test's own. */
function setUp() {
  const root = mkdtempSync(join(tmpdir(), 'guide-recorder-'))
  made.push(root)
  const dir = join(root, 'rec', 'made-up', 'dark')
  mkdirSync(dir, { recursive: true })
  return { root, dir, aside: join(root, 'aside') }
}

async function record(ctx: ReturnType<typeof window_>) {
  const run = setUp()
  return recordWalk({ ...ctx, aside: run.aside }, WALK, run.dir)
}

describe('the views the README’s pictures are cut by', () => {
  // The page may look through none of them; the recorder measures each on its step all the same (lib/readme.cjs).
  it('are measured on their step beside the step’s own, and are written with the walk’s views', async () => {
    const walk = { ...WALK, views: { all: { parts: ['window'] }, cut: { parts: ['window'], pad: 2 } } }
    const run = setUp()
    const out = await recordWalk({ ...window_(), aside: run.aside, pictures: [{ step: 1, view: 'cut', name: 'cut', file: 'guide-cut.png' }] }, walk, run.dir) as unknown as { views: Record<string, { b: number[]; pad?: number }> }
    expect(out.views.cut).toEqual({ b: [0, 0, 1500, 940], pad: 2 })
    const none = setUp()
    const without = await recordWalk({ ...window_(), aside: none.aside }, walk, none.dir) as unknown as { views: Record<string, unknown> }
    expect(Object.keys(without.views)).toEqual(['all'])
  }, 20000)
})

// The views the README's pictures are cut by: the recorder is handed them for its walk, and measures each as its step
// goes, after the acts as well as before them.
describe('the view a README picture is cut by', () => {
  const PICTURES = [{ step: 1, view: 'cut', name: 'cut-picture', file: 'guide-cut.png' }]
  const WHERE = '[data-testid="late"]'
  /** A window with one part that is there once `shown()` says so, as the recorder asks for it. */
  const withPart = (shown: () => boolean) => {
    const one = {
      waitFor: async () => {},
      evaluate: async (fn: { name: string }) => (fn.name === 'wordsOfRow' ? null : /disabled/.test(String(fn)) ? '' : { name: 'late', title: '' }),
      boundingBox: async () => ({ x: 300, y: 400, width: 50, height: 20 }),
    }
    const rows = { count: async () => (shown() ? 1 : 0), first: () => one, nth: () => one, filter: () => rows }
    const ctx = window_()
    const locator = ctx.page.locator
    ctx.page.locator = ((css: string) => (css === WHERE ? rows : locator(css))) as typeof locator
    return ctx
  }
  const walkOf = (act: object) => ({
    ...WALK,
    views: { all: { parts: ['window'] }, cut: { parts: [{ testid: 'late' }] } },
    steps: [{ ...WALK.steps[0], rest: 'after', acts: [act] }],
  })
  type Views = { views: Record<string, { b: Box }>; wrong: string[] }

  it('is measured after each act, so a part the act brings up is in it', async () => {
    let shown = false
    const ctx = withPart(() => shown)
    // Up once the act's first picture, the one before it, is taken.
    const still = ctx.cam.still
    ctx.cam.still = async () => { const out = await still(); shown = true; return out }
    const run = setUp()
    const out = (await recordWalk({ ...ctx, aside: run.aside, pictures: PICTURES }, walkOf({ do: 'wait' }), run.dir)) as unknown as Views
    expect(out.views.cut.b).toEqual([300, 400, 50, 20])
    expect(out.wrong).toEqual([])
  }, 20000)

  it('is measured after a step that scrolls, where its acts leave the parts', async () => {
    let scrolled = false
    const ctx = withPart(() => scrolled)
    Object.assign(ctx.page, { mouse: { move: async () => {}, wheel: async () => { scrolled = true } } })
    // The part that is scrolled stands before the scroll too; the view's own does not.
    const locator = ctx.page.locator
    const there = { count: async () => 1, first: () => still, nth: () => still, filter: () => there }
    const still = { waitFor: async () => {}, evaluate: async (fn: { name: string }) => (fn.name === 'wordsOfRow' ? null : /disabled/.test(String(fn)) ? '' : { name: 'list', title: '' }), boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 100 }) }
    ctx.page.locator = ((css: string) => (css === '[data-testid="list"]' ? there : locator(css))) as typeof locator
    const run = setUp()
    const out = (await recordWalk({ ...ctx, aside: run.aside, pictures: PICTURES }, walkOf({ do: 'scroll', target: { testid: 'list' }, by: [0, 100] }), run.dir)) as unknown as Views
    expect(out.views.cut.b).toEqual([300, 400, 50, 20])
    expect(out.wrong).toEqual([])
  }, 20000)

  it('is that of the walk’s own pictures in readme.json', () => {
    const { contextOf } = req('./record.cjs') as { contextOf: (of: object) => { pictures: { name: string; step: number; view: string }[] } }
    const of = (id: string) => contextOf({ id, walk: JSON.parse(readFileSync(resolve(WALKS, '..', '..', 'src', 'shared', 'guide', 'walks', `${id}.json`), 'utf8')), theme: 'dark', terms: [], aside: 'unused' })
    expect(of('status-line').pictures.map((p) => [p.name, p.step, p.view])).toEqual([['status-line', 1, 'line']])
    expect(of('canvas').pictures.map((p) => [p.name, p.step, p.view])).toEqual([['canvas', 4, 'review'], ['canvas-pane', 4, 'pane']])
    expect(of('tips').pictures).toEqual([])
  })
})

// A picture cut round less than it lists shows less than its words say, and nothing else would tell it.
describe('a part of a README picture that is not on the screen', () => {
  const walk = { ...WALK, views: { all: { parts: ['window'] }, cut: { parts: ['window', { file: 'src/renderer/nowhere.tsx', testid: 'gone' }] } } }
  const of = async (pictures: unknown[]) => {
    const run = setUp()
    return recordWalk({ ...window_(), aside: run.aside, pictures }, walk, run.dir)
  }

  it('ends the walk, naming the picture and the part', async () => {
    const out = await of([{ step: 1, view: 'cut', name: 'cut-picture', file: 'guide-cut.png' }])
    expect(out.wrong).toEqual(['the README’s picture cut-picture (guide-cut.png) lacks src/renderer/nowhere.tsx: testid gone, which is not on the screen at step 1 "One"'])
  }, 20000)

  it('so does a picture cut at a step the walk has not', async () => {
    const out = await of([{ step: 2, view: 'cut', name: 'cut-picture', file: 'guide-cut.png' }])
    expect(out.wrong).toEqual(['the README’s picture cut-picture (guide-cut.png) is cut at step 2, and the walk has 1'])
  }, 20000)
})

describe('a step’s pictures', () => {
  const pictures = (folder: string) => (existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.webp')) : [])

  it('wait outside the run’s folder, which is what is uploaded', () => {
    const out = join(setUp().root, 'rec')
    const way = relative(out, heldDirOf(out, 'made-up', 'dark'))
    expect(way.startsWith('..') || isAbsolute(way), way).toBe(true)
  })

  it('stand where no upload takes them until the step’s text has passed', async () => {
    const run = setUp()
    const whenJudged: string[][] = []
    const ctx = window_({ text: () => { whenJudged.push(pictures(run.dir)); return 'Sessions' } })
    await recordWalk({ ...ctx, aside: run.aside }, WALK, run.dir)
    expect(whenJudged).toEqual([[]])
    expect(pictures(run.dir)).toEqual(['01-1-before.webp'])
    expect(pictures(run.aside)).toEqual([])
  }, 20000)

  it('are never put into the run’s folder where the text is private', async () => {
    const run = setUp()
    const ctx = window_({ text: () => 'ssh 10.9.8.7' })
    await expect(recordWalk({ ...ctx, aside: run.aside }, WALK, run.dir)).rejects.toThrow(/private text/)
    expect(pictures(run.dir)).toEqual([])
    expect(pictures(run.aside)).toEqual([])
  }, 20000)
})

// What the camera says of a page beside the window that gives no picture, and
// what the recording then does (the camera's own rule is in
// guide-walks-surfaces.test.ts).
describe('a page beside the window that gives no picture', () => {
  it('leaves out the frames of a move, and the log counts them', async () => {
    const said: string[] = []
    const log = vi.spyOn(console, 'log').mockImplementation((line: unknown) => { said.push(String(line)) })
    try {
      const ctx = window_()
      const picture = await ctx.cam.quick()
      ctx.cam.quick = (async (how?: { frame?: boolean }) => (how?.frame ? null : picture)) as typeof ctx.cam.quick
      const recorded = await record(ctx) as unknown as { steps: { acts: { frames: unknown[] }[] }[] }
      expect(recorded.steps[0].acts[0].frames).toEqual([])
      expect(said.join('\n')).toMatch(/note: [1-9]\d* frame\(s\) left out: a page over or beside the window gave no picture/)
    } finally {
      log.mockRestore()
    }
  }, 20000)

  it('fails a step by its name where a still picture cannot be taken', async () => {
    const ctx = window_()
    ctx.cam.still = async () => { throw new Error('the page beside the window gave no picture') }
    await expect(record(ctx)).rejects.toThrow('WALK FAILED Made up: step 1 "One": the page beside the window gave no picture')
  }, 20000)
})

describe('a step’s text', () => {
  it('a private thing that only a terminal’s joined rows show fails the step, and the run keeps nothing of it', async () => {
    const ctx = window_({ text: () => '$ cd C:\\Use\nrs\\qrobertson', joined: () => ['$ cd C:\\Users\\qrobertson'] })
    const run = setUp()
    await expect(recordWalk({ ...ctx, aside: run.aside }, WALK, run.dir)).rejects.toThrow(/private text/)
    expect(readFileSync(join(run.dir, '01-text.txt'), 'utf8')).not.toMatch(/robertson/)
  }, 20000)

  it('a clean step keeps a terminal’s joined rows too, for the later check against the list of names', async () => {
    const out = setUp()
    await recordWalk({ ...window_({ joined: () => ['one long line of a terminal'] }), aside: out.aside }, WALK, out.dir)
    expect(readFileSync(join(out.dir, '01-text.txt'), 'utf8')).toContain('one long line of a terminal')
  }, 20000)
})

describe('a block of a terminal', () => {
  const ROWS = ['> /model sonnet', '  Set model to Sonnet', '', '> /effort high', '  Set effort level to high', 'later words']
  const rowBox = (i: number) => ({ x: 100, y: 200 + 20 * i, width: 10 * ROWS[i].trim().length, height: 20 })
  /** One row of the stand-in terminal, answering what the recorder asks a row. */
  const row = (i: number): Record<string, unknown> => ({
    waitFor: async () => {},
    evaluate: async (fn: { name: string }) => (fn.name === 'wordsOfRow' ? (ROWS[i].trim() ? rowBox(i) : null) : fn.name === 'rowIndex' ? i : { name: ROWS[i], title: '' }),
    boundingBox: async () => rowBox(i),
    locator: (step: string) => row(Number(/\[(\d+)\]/.exec(step)![1]) - 1),
  })
  const holding = (text: string) => {
    const found = ROWS.flatMap((r, i) => (r.includes(text) ? [i] : []))
    const none = { waitFor: async () => { throw new Error('nothing to wait for') } }
    const rows = { count: async () => found.length, all: async () => found.map(row), first: () => (found.length ? row(found[0]) : none), last: () => row(found[found.length - 1]), nth: (k: number) => row(found[k]), filter: () => rows }
    return rows
  }
  const shown = async (part: Record<string, unknown>) => {
    const ctx = window_()
    const locator = ctx.page.locator
    ctx.page.locator = ((css: string) => (css === '.xterm-rows > div' ? { filter: (o: { hasText: string }) => holding(o.hasText) } : locator(css))) as typeof locator
    const run = setUp()
    const walk = { ...WALK, steps: [{ ...WALK.steps[0], shows: [part] }] }
    return recordWalk({ ...ctx, aside: run.aside }, walk, run.dir)
  }

  // A terminal part is the last row that holds its words, in a view as where the part is shown or pressed: the prompt's
  // own row is the last of the rows that start as a message does.
  it('in a view is the last row that holds its words', async () => {
    const ctx = window_()
    const locator = ctx.page.locator
    ctx.page.locator = ((css: string) => (css === '.xterm-rows > div' ? { filter: (o: { hasText: string }) => holding(o.hasText) } : locator(css))) as typeof locator
    const run = setUp()
    const walk = { ...WALK, views: { all: { parts: ['window'] }, prompt: { parts: [{ terminal: '>' }] } } }
    const out = (await recordWalk({ ...ctx, aside: run.aside, pictures: [{ step: 1, view: 'prompt', name: 'p', file: 'guide-p.png' }] }, walk, run.dir)) as unknown as { views: Record<string, { b: Box }>; wrong: string[] }
    expect(out.wrong).toEqual([])
    expect(out.views.prompt.b).toEqual([100, 260, 140, 20])
  }, 20000)

  it('is one box round the words of its rows, from the first row through the last', async () => {
    const out = await shown({ terminal: '/model sonnet', through: 'Set effort level to high' })
    expect((out.steps[0] as unknown as { shows: { box: Box }[] }).shows[0].box).toEqual([100, 200, 240, 100])
  }, 20000)

  it('whose last row stands above its first fails the walk', async () => {
    await expect(shown({ terminal: 'Set effort level to high', through: '/model sonnet' })).rejects.toThrow(/stands above/)
  }, 20000)

  type Ringed = { steps: { shows: { box: Box; parts: { name: string; box: Box }[] }[]; atRest: { rings: Box[] } }[]; wrong: string[] }

  it('ringed with another part is one show and one ring, the common frame of the two', async () => {
    const out = (await shown({ terminal: '/model sonnet', with: [{ terminal: 'Set effort level to high' }] })) as unknown as Ringed
    expect(out.wrong).toEqual([])
    expect(out.steps[0].shows).toHaveLength(1)
    expect(out.steps[0].shows[0].box).toEqual([100, 200, 240, 100])
    expect(out.steps[0].shows[0].parts.map((p) => p.box)).toEqual([[100, 200, 150, 20], [100, 280, 240, 20]])
    expect(out.steps[0].atRest.rings).toEqual([[100, 200, 240, 100]])
  }, 20000)

  it('a part of a ring that is not on the screen fails the walk, and one far off fails the step', async () => {
    await expect(shown({ terminal: '/model sonnet', with: [{ terminal: 'no such words' }] })).rejects.toThrow(/terminal text "no such words" is not there/)
    const far = await shown({ terminal: '/model sonnet', with: [{ terminal: 'later words' }] })
    expect(far.wrong.join('; ')).toMatch(/"later words" is more than 64 px from the rest of its ring/)
  }, 20000)
})

describe('the lists open in a step’s picture at rest', () => {
  it('are written with the step, by their names and boxes', async () => {
    const out = await record(window_({ lists: [{ name: 'Model', box: { x: 400, y: 300, width: 150, height: 180 } }] }))
    expect(out.steps[0].lists).toEqual([{ name: 'Model', box: [400, 300, 150, 180] }])
    expect(out.wrong).toEqual([])
  }, 20000)

  it('one the picture cuts fails the step by its name', async () => {
    const out = await record(window_({ lists: [{ name: 'Effort', box: { x: 1400, y: 800, width: 200, height: 200 } }] }))
    expect(out.wrong.join('; ')).toMatch(/step 1 "One": the open list "Effort" is not wholly inside the picture/)
  }, 20000)

  it('are those of the picture the step rests on: a list a press closes is that of the press', async () => {
    const list: List = { name: 'Model', box: { x: 400, y: 300, width: 150, height: 180 } }
    // One row of the list, pressed: the list is open until the button is let go of.
    let open = true
    let on = false
    const row = {
      waitFor: async () => {},
      evaluate: async (fn: { name: string }) => (fn.name === 'wordsOfRow' ? null : /disabled/.test(String(fn)) ? '' : { name: 'Sonnet', title: '' }),
      boundingBox: async () => ({ x: 410, y: 330, width: 130, height: 30 }),
    }
    const rows = { count: async () => 1, first: () => row, nth: () => row, filter: () => rows }
    const ctx = window_()
    const lists = ctx.page.locator
    ctx.page.locator = ((css: string) => (css.startsWith('[data-testid=') ? rows : css.includes('[role="menu"]') ? { filter: () => ({ all: async () => (open ? [{ boundingBox: async () => list.box, getAttribute: async () => list.name }] : []) }) } : lists(css))) as typeof lists
    Object.assign(ctx.page, { mouse: { move: async () => { on = true }, down: async () => {}, up: async () => { open = false } } })
    const picture = async () => Buffer.from(`the window: ${open ? 'the list open' : 'the list gone'}, ${on ? 'the pointer on the row' : 'no pointer'}`)
    const run = setUp()
    const walk = { ...WALK, steps: [{ ...WALK.steps[0], acts: [{ do: 'press', target: { testid: 'model-menu-item' } }] }] }
    const out = await recordWalk({ ...ctx, cam: { still: picture, quick: picture }, aside: run.aside }, walk, run.dir)
    expect(out.steps[0].after).toBe('01-1-after.webp')
    expect(out.steps[0].lists).toEqual([{ name: 'Model', box: [400, 300, 150, 180] }])
    expect(out.wrong).toEqual([])
  }, 20000)
})

// A step that scrolls moves its parts: its view is measured where the acts leave
// them, and a part of a view that names one of several is that one.
describe('the views of a step that scrolls', () => {
  it('are measured after the acts only, of the part the view names by its place', async () => {
    let scrolled = false
    const rowAt = (i: number) => ({
      waitFor: async () => {},
      evaluate: async (fn: { name: string }) => (fn.name === 'wordsOfRow' ? null : /disabled/.test(String(fn)) ? '' : { name: 'Open logs folder', title: '' }),
      boundingBox: async () => ({ x: 100 + 200 * i, y: scrolled ? 700 : 900, width: 50, height: 20 }),
    })
    const rows = { count: async () => 2, first: () => rowAt(0), nth: (i: number) => rowAt(i), filter: () => rows }
    const ctx = window_()
    const lists = ctx.page.locator
    ctx.page.locator = ((css: string) => (css.startsWith('[data-testid=') ? rows : lists(css))) as typeof lists
    Object.assign(ctx.page, { mouse: { move: async () => {}, wheel: async () => { scrolled = true } } })
    const run = setUp()
    const walk = {
      name: 'Made up',
      views: { log: { parts: [{ testid: 'box', nth: 1 }], pad: 8 } },
      steps: [{ title: 'One', says: 'It is there.', view: ['log'], rest: 'after', acts: [{ do: 'scroll', target: { testid: 'box', nth: 1 }, by: [0, 100] }] }],
    }
    const out = (await recordWalk({ ...ctx, aside: run.aside }, walk, run.dir)) as unknown as { views: Record<string, { b: Box }> }
    expect(out.views.log.b).toEqual([300, 700, 50, 20])
  }, 20000)
})

// A panel's section has no test id: a walk rings the whole of one by the id the
// section carries (data-section-id).
describe('a part that is a section of a panel', () => {
  const { locate, nameOfRef } = req('./record.cjs') as {
    locate: (page: unknown, ref: object) => unknown
    nameOfRef: (ref: object) => string
  }
  const ref = { file: 'src/renderer/components/github/sections/CISection.tsx', section: 'ci' }

  it('is found by its id, inside what the walk says', () => {
    const asked: string[] = []
    const page = { locator: (css: string) => { asked.push(css); return { locator: (inner: string) => { asked.push(inner); return {} } } } }
    locate(page, ref)
    locate(page, { ...ref, within: '[aria-label="GitHub panel"]' })
    expect(asked).toEqual(['[data-section-id="ci"]', '[aria-label="GitHub panel"]', '[data-section-id="ci"]'])
  })

  it('is called by it in a failure line', () => {
    expect(nameOfRef(ref)).toBe('src/renderer/components/github/sections/CISection.tsx: section ci')
  })
})

// A session's card has a place on the map of its own, and a walk names it by that and the session.
describe('a session’s card named by its map id', () => {
  const { locate, nameOfRef } = req('./record.cjs') as { locate: (page: unknown, ref: object) => unknown; nameOfRef: (ref: object) => string }

  it('is called by its id and its session in a failure line', () => {
    expect(nameOfRef({ map: 'sidebar.cards.card', session: 'infra' })).toBe('sidebar.cards.card (session infra)')
  })

  it('is the card itself, not a part looked for inside it', () => {
    const asked: string[] = []
    const scope = (css: string) => { asked.push(css); return { locator: (inner: string) => { asked.push(`inside ${inner}`); return {} } } }
    locate({ locator: scope }, { map: 'sidebar.cards.card', session: 'infra' })
    expect(asked).toEqual(['[data-session-id="e2c4a6b73f1d5c80e6a4b8c9"][data-state]'])
    // A part of the card is still looked for inside it.
    asked.length = 0
    locate({ locator: scope }, { file: 'src/renderer/components/sidebar/SessionRow.tsx', session: 'infra', testid: 'card-state-pill' })
    expect(asked).toEqual(['[data-session-id="e2c4a6b73f1d5c80e6a4b8c9"][data-state]', 'inside [data-testid="card-state-pill"]'])
  })
})

// The drawing tool is a library's: its parts carry no test id of ours.
describe('a part of the drawing tool', () => {
  const { locate, nameOfRef } = req('./record.cjs') as {
    locate: (page: unknown, ref: object) => unknown
    nameOfRef: (ref: object) => string
  }
  const file = 'src/renderer/components/ExcalidrawModal.tsx'

  it.each([
    ['canvas', '.excalidraw canvas.interactive'],
    ['rectangle', '.excalidraw label:has(> [data-testid="toolbar-rectangle"])'],
    ['red', '.excalidraw [data-testid="color-top-pick-#e03131"]'],
  ])('is its %s', (sketch, css) => {
    const asked: string[] = []
    locate({ locator: (c: string) => { asked.push(c); return {} } }, { file, sketch })
    expect(asked).toEqual([css])
    expect(nameOfRef({ file, sketch })).toBe(`${file}: sketch ${sketch}`)
  })
})

// The app shows paths of the folder it was recorded in (the Memory page): one plain folder for both themes.
describe("a walk's folder and the sample person's home", () => {
  const { rootOf, stageEnv, clearRoot } = req('./record.cjs') as {
    rootOf: (id: string) => string
    stageEnv: (root: string) => Record<string, string>
    clearRoot: (root: string) => Promise<void>
  }
  const STAGE = createRequire(join(WALKS, 'record.cjs'))('../readme-shots/stage/stage-root.js') as {
    ensureMarker: (root: string, o: { create: boolean }) => string
    resolveStage: (env: Record<string, string>) => unknown
  }
  const LAUNCH = createRequire(join(WALKS, 'record.cjs'))('../readme-shots/stage/launch.js') as {
    planLaunch: (env: Record<string, string>, capture: typeof captureLaunchEnv) => { env: Record<string, string> }
  }

  it('is one folder for a walk in both themes, with a home in it named for the sample person', () => {
    expect(rootOf('memory')).toBe('C:\\guide\\memory')
    expect(stageEnv(rootOf('memory')).CCC_STAGE_HOME).toBe(join(rootOf('memory'), 'alex'))
  })

  it('the app is started with that home, so what it shows of its own folders reads as the sample person\'s', () => {
    const root = mkdtempSync(join(tmpdir(), 'guide-home-'))
    made.push(root)
    const home = join(root, 'alex')
    const DATA = join(root, 'data')
    // The stage's folders, resolved by hand: the real rules ask the registry, and nothing is started here.
    const resolved = vi.spyOn(STAGE, 'resolveStage').mockReturnValue({ ROOT: root, DATA, HOME: home, RUNNER: join(root, 'runner'), NPM_BIN: join(DATA, 'fake-bin'), RES: join(DATA, 'resources') })
    const marked = vi.spyOn(STAGE, 'ensureMarker').mockReturnValue('present')
    try {
      const plan = LAUNCH.planLaunch({ CCC_STAGE_ROOT: root, CCC_STAGE_HOME: home }, captureLaunchEnv)
      expect(plan.env.USERPROFILE).toBe(home)
      expect(plan.env.HOME).toBe(home)
      expect(plan.env.LOCALAPPDATA).toBe(join(home, 'AppData', 'Local'))
      expect(plan.env.APPDATA).toBe(join(home, 'AppData', 'Roaming'))
      for (const folder of ['.claude', join('AppData', 'Local'), join('AppData', 'Roaming')]) expect(existsSync(join(home, folder)), folder).toBe(true)
      // With no home asked for, the capture's own (the README shots and the performance harness).
      expect(LAUNCH.planLaunch({ CCC_STAGE_ROOT: root }, captureLaunchEnv).env.USERPROFILE).toBe(join(DATA, 'home'))
    } finally {
      resolved.mockRestore()
      marked.mockRestore()
    }
  })

  it("is cleared of the other theme's recording before a start, and only when the stage made it", async () => {
    const stood = mkdtempSync(join(tmpdir(), 'guide-root-'))
    made.push(stood)
    STAGE.ensureMarker(stood, { create: true })
    mkdirSync(join(stood, 'data', 'left'), { recursive: true })
    await clearRoot(stood)
    expect(existsSync(stood)).toBe(false)
    await clearRoot(stood)
    const other = mkdtempSync(join(tmpdir(), 'guide-other-'))
    made.push(other)
    mkdirSync(join(other, 'kept'))
    await expect(clearRoot(other)).rejects.toThrow(/no staging marker/)
    expect(existsSync(join(other, 'kept'))).toBe(true)
  })
})

// A walk draws a region by a drag from one part to another, each at a place of its own. The page's pointer is drawn
// where the step says it goes, so what is written must be where the recorder's own pointer went.
describe('a drag', () => {
  it('writes where it starts and where it ends, by the shares the walk gives', async () => {
    const boxes: Record<string, Box> = { '[data-testid="from"]': [100, 200, 40, 20], '[data-testid="to"]': [600, 500, 100, 50] }
    const moved: number[][] = []
    const found = (css: string) => {
      const [x, y, width, height] = boxes[css]
      const el = {
        parentElement: null, disabled: false, innerText: css, contains: () => false, closest: () => null, getAttribute: () => null,
        scrollIntoView: () => {}, getBoundingClientRect: () => ({ x, y, width, height }), ownerDocument: { elementFromPoint: (): unknown => el },
      }
      const one = { evaluate: async (fn: (e: unknown) => unknown) => fn(el), boundingBox: async () => ({ x, y, width, height }) }
      const all = { filter: () => all, first: () => ({ waitFor: async () => {} }), count: async () => 1, nth: () => one }
      return all
    }
    const run = setUp()
    const base = window_()
    const page = {
      ...base.page,
      locator: (css: string) => (css in boxes ? found(css) : base.page.locator(css)),
      mouse: { move: async (x: number, y: number) => { moved.push([x, y]) }, down: async () => {}, up: async () => {} },
    }
    const part = (testid: string) => ({ file: 'src/renderer/nowhere.tsx', testid })
    const walk = {
      name: 'Made up',
      views: { all: { parts: ['window'] } },
      steps: [{ title: 'One', says: 'It is drawn.', view: ['all'], acts: [{ do: 'drag', target: part('from'), at: [0, 0], to: part('to'), toAt: [1.5, 2] }] }],
    }
    const out = (await recordWalk({ ...base, page, aside: run.aside }, walk, run.dir)) as unknown as { steps: { acts: { toPoint: number[] }[] }[] }
    expect(out.steps[0].acts[0].toPoint).toEqual([750, 600])
    expect(moved).toEqual([[100, 200], [750, 600]])
  }, 20000)
})
