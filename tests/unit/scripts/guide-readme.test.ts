/**
 * [host] The pictures of the app's own screens on README.md and on
 * docs/features.md, cut out of the recordings: the list in
 * scripts/guide-walks/readme.json against the walk files, each page's image
 * lines against the list, and the pictures in docs/screenshots against
 * recorded.json. Green before the take, when the list names pictures that are
 * not in the tree yet, and after it, when each is there with the size and
 * SHA-256 the accepting run wrote.
 *
 * Reads the checkout's own files; starts nothing.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { dirname, join, posix, resolve } from 'path'
import { GUIDE_NAMES, GUIDE_WALKS, type GuideName, type PartRef, type WalkAct } from '../../../src/shared/guide'

const ROOT = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(ROOT, 'scripts', 'guide-walks', 'accept.cjs'))
type Entry = { name: string; page: 'README.md' | 'docs/features.md'; walk: GuideName; step: number; theme: 'dark' | 'light'; view: string; pad: number | number[]; file: string; width?: number; round?: number; alt: string }
type Recorded = { packs: unknown[]; readme?: { name: string; size: number; sha256: string }[] }
const readme = () => req('./lib/readme.cjs') as {
  PICTURES: string
  readList: (repo?: string) => Entry[]
  imageLine: (entry: Entry) => string
  boxOf: (entry: Partial<Entry>, header: unknown) => number[]
  picturesOf: (walk: string) => Entry[]
  cutPictures: (of: object) => unknown
}
const recordedLib = () => req('./lib/recorded.cjs') as { RECORDED_FILE: string; parseRecorded: (text: string) => Recorded }

const text = (file: string) => readFileSync(join(ROOT, file), 'utf8')
const recorded = () => recordedLib().parseRecorded(text(recordedLib().RECORDED_FILE))
const key = (part: PartRef | string) => (typeof part === 'string' ? part : JSON.stringify([part.map, part.file, part.testid, part.session]))

describe('the list of the pages’ pictures', () => {
  it('names what each page shows, in the order it shows it', () => {
    const of = (page: Entry['page']) => readme().readList().filter((e) => e.page === page).map((e) => e.name)
    expect(of('README.md')).toEqual(['window', 'session-cards', 'accounts', 'tokenomics', 'canvas', 'kept-running'])
    expect(of('docs/features.md')).toEqual(['every-session-card', 'status-line', 'command-button', 'machines', 'canvas-pane', 'transcripts'])
  })

  it.each(readme().readList())('$name: its walk has the step and the view, and the step shows that part', (e) => {
    expect(GUIDE_NAMES).toContain(e.walk)
    const walk = GUIDE_WALKS[e.walk]
    const step = walk.steps[e.step - 1]
    expect(step, `step ${e.step} of ${e.walk}`).toBeTruthy()
    const view = walk.views?.[e.view]
    expect(view, `view ${e.view} of ${e.walk}`).toBeTruthy()
    // Either the page looks at the step through that view, or the step shows or acts on a part the view holds.
    const acted = step.acts.flatMap((a: WalkAct) => (a.target ? [a.target] : []))
    const shown = (step.shows ?? []).flatMap((t) => [t, ...(t.with ?? [])])
    const held = new Set((view?.parts ?? []).map(key))
    expect(step.view.includes(e.view) || [...acted, ...shown].some((p) => held.has(key(p)))).toBe(true)
  })

  // The status line's picture is the start of the line, where the text beside it speaks of it, with where it stands.
  it('cuts the status line round the account, the context, both limits and the two rows above them, at a step that opens no menu', () => {
    const e = readme().readList().find((x) => x.name === 'status-line')!
    const walk = GUIDE_WALKS[e.walk]
    const named = (part: PartRef | string) => (typeof part === 'string' ? part : (part.testid ?? part.terminal))
    expect(walk.views![e.view].parts.map(named)).toEqual(['strip-account-pill', 'strip-context', 'limit-meter-5h', 'limit-meter-weekly', '>', 'accept edits on'])
    expect(walk.steps[e.step - 1].acts.map((a) => a.do).filter((d) => d !== 'wait')).toEqual([])
    expect(e.theme).toBe('dark')
  })

  it('widens a view by its pad, the same on every side or one for each', () => {
    const header = { views: { v: { b: [10, 20, 30, 40] } }, steps: [{ n: 1 }] }
    expect(readme().boxOf({ view: 'v', step: 1, pad: 4 }, header)).toEqual([6, 16, 38, 48])
    expect(readme().boxOf({ view: 'v', step: 1, pad: [1, 2, 3, 4] }, header)).toEqual([6, 19, 36, 44])
  })

  it('gives the recorder each walk’s own pictures, with the step and the view each is cut at', () => {
    for (const e of readme().readList()) expect(readme().picturesOf(e.walk), e.name).toContainEqual(e)
    expect(readme().picturesOf('ask')).toEqual([])
  })

  // The Close the app dialog is a part with round corners: its picture is see-through outside them.
  it('hands the cutter the radius of a part with round corners, with its box', () => {
    const into = mkdtempSync(join(tmpdir(), 'guide-round-'))
    try {
      const e = readme().readList().find((x) => x.name === 'kept-running')!
      expect(e.round).toBeGreaterThan(0)
      const header = { views: { [e.view]: { b: [10, 20, 30, 40] } }, steps: [{ n: e.step }] }
      const name = `${e.walk}-${e.theme}.pack`
      const jobs: object[] = []
      readme().cutPictures({ list: [e], packs: new Map([[name, Buffer.from('a pack')]]), headers: new Map([[name, header]]), into, sha256: () => 'h', cut: (job: { out: string }[]) => { jobs.push(...job); writeFileSync(job[0].out, 'a picture') } })
      expect(jobs).toMatchObject([{ step: e.step, box: [10, 20, 30, 40], round: e.round }])
    } finally {
      rmSync(into, { recursive: true, force: true })
    }
  })
})

// accept.cjs writes files by the names the list gives and the pages show them by its words: a list that is not in its
// form is refused before anything is made of it.
describe('a list that is not in its form', () => {
  const GOOD: Entry = { name: 'first', page: 'README.md', walk: 'canvas', step: 1, theme: 'dark', view: 'seen', pad: 4, file: 'guide-first.png', alt: 'The first' }
  const OTHER: Entry = { ...GOOD, name: 'second', file: 'guide-second.png' }

  /** readList of a checkout of this test's own whose list is `content` (a text as it is). */
  const read = (content: unknown) => {
    const root = mkdtempSync(join(tmpdir(), 'guide-list-'))
    try {
      const file = join(root, 'scripts', 'guide-walks', 'readme.json')
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
      return readme().readList(root)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }

  it('takes one that is', () => {
    expect(read([GOOD, { ...OTHER, page: 'docs/features.md', width: 300, pad: [1, 2, 3, 4], round: 8 }])).toHaveLength(2)
  })

  const without = ({ alt: _alt, ...rest }: Entry) => rest
  const pageless = ({ page: _page, ...rest }: Entry) => rest

  it.each<[string, unknown, RegExp]>([
    ['is not JSON', '{', /cannot be read/],
    ['lists nothing', [], /lists no picture/],
    ['is no list', { one: GOOD }, /lists no picture/],
    ['has an entry without its words', [without(GOOD)], /without its/],
    ['has an entry without its page', [pageless(GOOD)], /without its/],
    ['gives a page that shows no pictures', [{ ...GOOD, page: 'docs/other.md' }], /no page/],
    ['gives a round that is none', [{ ...GOOD, round: 0 }], /no round/],
    ['has an entry with a key of its own', [{ ...GOOD, note: 'x' }], /without its/],
    ['names a file in another folder', [{ ...GOOD, file: '../guide-first.png' }], /names a file that is none/],
    ['names a file under a folder', [{ ...GOOD, file: 'guide-a/first.png' }], /names a file that is none/],
    ['names a file of another kind', [{ ...GOOD, file: 'guide-first.svg' }], /names a file that is none/],
    ['names a file that is not one of the guide’s', [{ ...GOOD, file: 'README.md' }], /names a file that is none/],
    ['gives no theme', [{ ...GOOD, theme: 'mauve' }], /no theme/],
    ['gives no step', [{ ...GOOD, step: 0 }], /no step/],
    ['gives a pad below nothing', [{ ...GOOD, pad: -1 }], /no pad/],
    ['gives a pad of three sides', [{ ...GOOD, pad: [1, 2, 3] }], /no pad/],
    ['gives words that end the alt', [{ ...GOOD, alt: 'a "quoted" word' }], /no words that can stand in an alt/],
    ['gives words with a tag', [{ ...GOOD, alt: 'a <b> word' }], /no words that can stand in an alt/],
    ['gives words on two lines', [{ ...GOOD, alt: 'one\ntwo' }], /no words that can stand in an alt/],
    ['gives no words', [{ ...GOOD, alt: '' }], /no words that can stand in an alt/],
    ['gives a width that is none', [{ ...GOOD, width: 0 }], /no width/],
    ['names a picture twice', [GOOD, { ...OTHER, name: 'first' }], /names first twice/],
    ['names a file twice', [GOOD, { ...OTHER, file: 'guide-first.png' }], /names guide-first\.png twice/],
  ])('refuses one that %s', (_what, content, why) => {
    expect(() => read(content)).toThrow(why)
  })
})

describe('each page’s image lines', () => {
  // The front page's mark at its head is no picture of a walk.
  const MARK = 'docs/screenshots/brand-icon.png'
  it.each(['README.md', 'docs/features.md'])('%s shows the list’s pictures for it and no other of docs/screenshots, each once and as the list says', (page) => {
    const to = (tag: string) => posix.join(posix.dirname(page), /\ssrc="([^"]+)"/.exec(tag)?.[1] ?? '')
    const lines = [...text(page).matchAll(/<img\b[^>]*>/g)].map((m) => m[0])
      .filter((tag) => to(tag).startsWith(`${readme().PICTURES}/`) && to(tag) !== MARK)
      // Where on the page a picture stands is the page's own.
      .map((tag) => tag.replace(/ align="(left|right)"/, ''))
    expect(lines.sort()).toEqual(readme().readList().filter((e) => e.page === page).map((e) => readme().imageLine(e)).sort())
    expect(text(page)).not.toMatch(/!\[[^\]]*\]\((docs\/)?screenshots\//)
  })
})

describe('the pictures in docs/screenshots', () => {
  // Pictures the list has that no take has cut yet: a take that names one of them must name them all.
  const TO_COME = ['guide-window.png', 'guide-accounts.png', 'guide-tokenomics.png', 'guide-kept-running.png', 'guide-session-cards-all.png', 'guide-canvas-pane.png']

  it('are those recorded.json names, as it names them: none before a take, and after one all but those a take has still to cut', () => {
    const list = readme().readList()
    const files = list.map((e) => e.file)
    const taken = recorded().packs.length > 0
    const named = recorded().readme ?? []
    if (!taken) expect(named).toEqual([])
    else {
      expect(named.filter((p) => !files.includes(p.name)), 'names a picture the list has not').toEqual([])
      const due = named.some((p) => TO_COME.includes(p.name)) ? [] : TO_COME
      expect(files.filter((f) => !due.includes(f) && !named.some((p) => p.name === f)), 'leaves out a picture it should have cut').toEqual([])
      // A take cuts them in the list's order.
      if (named.length === files.length) expect(named.map((p) => p.name)).toEqual(files)
    }
    for (const e of list) {
      const file = join(ROOT, readme().PICTURES, e.file)
      const want = named.find((p) => p.name === e.file)
      expect(existsSync(file), e.file).toBe(Boolean(want))
      if (!want) continue
      const data = readFileSync(file)
      expect([data.length, createHash('sha256').update(data).digest('hex')], e.file).toEqual([want.size, want.sha256])
      // A PNG of its pixels alone: no text, no profile, no date.
      expect(data.subarray(1, 4).toString('latin1')).toBe('PNG')
      const kinds: string[] = []
      for (let i = 8; i + 8 <= data.length; i += 12 + data.readUInt32BE(i)) kinds.push(data.toString('latin1', i + 4, i + 8))
      expect(kinds.filter((k) => !['IHDR', 'PLTE', 'IDAT', 'IEND'].includes(k)), e.file).toEqual([])
    }
  })
})
