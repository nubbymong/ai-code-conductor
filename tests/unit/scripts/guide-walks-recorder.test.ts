/**
 * [host] What the recorder keeps of one walk (scripts/guide-walks/record.cjs,
 * recordWalk), run with a stand-in page and camera: the lists that are open in
 * each step's picture at rest are written with the step, and one that the
 * picture cuts fails the step.
 *
 * No browser and no app: the page is a few functions that answer as told. The
 * run's folders are made in a folder of this test's own.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const req = createRequire(join(WALKS, 'record.cjs'))
type Box = [number, number, number, number]
type List = { name: string; box: { x: number; y: number; width: number; height: number } }
type Recorded = { steps: { n: number; after: string; lists?: { name: string; box: Box }[] }[]; wrong: string[] }
const { recordWalk } = req('./record.cjs') as { recordWalk: (ctx: unknown, walk: unknown, dir: string) => Promise<Recorded> }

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

describe('a step’s pictures', () => {
  const pictures = (folder: string) => (existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.webp')) : [])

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
})
