/**
 * [host] From a run of the recorder to recorded.json
 * (scripts/guide-walks/accept.cjs): it takes only a run of this repository's
 * guide-walks.yml that ended green, started from guide-walks/all, from a commit
 * that is an ancestor of the one checked out, holding every feature in both
 * themes, each step with its picture and its text, with nothing of the private
 * list in it. Anything else is refused and nothing is written. The README's pictures are cut out of the accepted packs and named in
 * the list; the cutter here is a function of this file.
 *
 * GitHub and git are functions of this file; the run's folder, the checkout and
 * the private list (a made-up one) are folders of each test's own. No program is
 * started and nothing is connected to.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { createRequire } from 'module'
import { entryOf, packOf, picture, walkText, walkValue, zipOf } from '../../helpers/guide-packs'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'accept.cjs'))

type Recorded = { run: number; commit: string; version: string; packs: { name: string; size: number; sha256: string }[]; readme?: { name: string; size: number; sha256: string }[] }
type Job = { pack: string; step: number; box: number[]; out: string }
type Ask = (path: string, how?: { raw?: boolean }) => unknown
type Git = { isAncestor: (commit: string) => string; show: (commit: string, file: string) => string | null }
type Accept = (of: { run: string | number; folder: string; repo: string; env: Record<string, string | undefined>; ask: Ask; git: Git; print: (line: string) => void; cut: (job: Job[]) => void; out?: string }) => number
const tool = () => req('./accept.cjs') as { accept: Accept }
const lib = () => req('./lib/recorded.cjs') as {
  RECORDED_FILE: string
  requiredPacks: () => string[]
  parseRecorded: (text: string) => Recorded
}

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })
const folder = () => { const d = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-accept-'))); made.push(d); return d }
const write = (file: string, data: string | Buffer) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data) }

const COMMIT = 'd'.repeat(40)
const EMPTY = '{\n  "v": 1,\n  "run": null,\n  "commit": null,\n  "version": null,\n  "packs": []\n}\n'
const TERM = 'Quibbleton'
const nameOf = (pack: string) => ({ feature: pack.replace(/-(dark|light)\.pack$/, ''), theme: (/-(dark|light)\.pack$/.exec(pack)![1]) as 'dark' | 'light' })
const PICTURES = 'docs/screenshots'
/** The README's list of this checkout: two pictures of views these packs hold. */
const LIST = [
  { name: 'first', page: 'README.md', walk: 'canvas', step: 1, theme: 'dark', view: 'seen', pad: 4, file: 'guide-first.png', alt: 'The first' },
  { name: 'second', page: 'docs/features.md', walk: 'memory', step: 2, theme: 'light', view: 'other', pad: 0, file: 'guide-second.png', width: 300, alt: 'The second' },
]
const VIEWS: Record<string, Record<string, { b: number[] }>> = { canvas: { seen: { b: [10, 20, 30, 40] } }, memory: { other: { b: [100, 200, 300, 400] } } }

interface World {
  run?: Record<string, unknown> | null
  packs?: (name: string, data: Buffer) => Buffer | null
  /** What the run's own zip holds, where that is not the folder's. */
  zip?: (packs: Array<[string, Buffer]>) => Array<[string, Buffer]> | 'expired'
  /** The run's text files, changed after they are written. */
  text?: (rec: string) => void
  ancestor?: string
  version?: string
  build?: string
  walk?: (feature: string) => string
  steps?: (feature: string) => Array<Record<string, unknown>> | undefined
  /** The run's commit holds no package.json. */
  noPackage?: boolean
  /** What GitHub says the size of the run's packs is. */
  artifactSize?: number
  /** The README's list of the checkout; null: it has none. */
  list?: Array<Record<string, unknown>> | null
  /** What the cutter does in place of writing each picture. */
  cut?: (job: Job[]) => void
}

/** A checkout with its walks and the empty list, and the folder a run's artifacts were laid in. */
function world(over: World = {}) {
  const repo = folder()
  const rec = folder()
  const list = join(folder(), 'private.txt')
  write(list, `# a made-up list\n${TERM}\n`)
  write(join(repo, lib().RECORDED_FILE), EMPTY)
  if (over.list !== null) write(join(repo, 'scripts', 'guide-walks', 'readme.json'), JSON.stringify(over.list ?? LIST))
  const packs: Array<[string, Buffer]> = []
  for (const name of lib().requiredPacks()) {
    const { feature, theme } = nameOf(name)
    const walk = walkText(feature, ['One', 'Two'])
    write(join(repo, 'src', 'shared', 'guide', 'walks', `${feature}.json`), over.walk ? over.walk(feature) : walk)
    const whole = packOf({ feature, theme, walk, build: over.build ?? '1.2.3', steps: over.steps?.(feature), extra: VIEWS[feature] ? { views: VIEWS[feature] } : undefined })
    const data = over.packs ? over.packs(name, whole) : whole
    if (!data) continue
    packs.push([name, data])
    write(join(rec, 'guide-packs', name), data)
    const at = join(rec, `guide-rec-${packs.length % 3}`, feature, theme)
    write(join(at, 'steps.json'), JSON.stringify({ feature, theme, walkSha256: walkValue(walk), steps: [{ n: 1 }, { n: 2 }] }))
    write(join(at, '01-text.txt'), 'Sessions\nalex@example.dev\n')
    write(join(at, '02-text.txt'), 'New session\n')
  }
  write(join(rec, 'guide-sheets', 'canvas.png'), 'a sheet')
  over.text?.(rec)
  const zipped = over.zip ? over.zip(packs) : packs
  const zip = zipped === 'expired' ? null : zipOf(zipped)
  const info = over.run === null ? null : {
    repository: { full_name: 'nubbymong/ai-code-conductor' }, head_repository: { full_name: 'nubbymong/ai-code-conductor' },
    path: '.github/workflows/guide-walks.yml', head_branch: 'guide-walks/all', head_sha: COMMIT, status: 'completed', conclusion: 'success', ...over.run,
  }
  const asked: string[] = []
  const ask: Ask = (path) => {
    asked.push(path)
    if (path === 'actions/runs/7') return info
    if (path === 'actions/runs/7/artifacts?per_page=100') return { artifacts: [{ id: 3, name: 'guide-packs', expired: !zip, size_in_bytes: over.artifactSize ?? zip?.length ?? 1 }] }
    if (path === 'actions/artifacts/3/zip') return zip
    throw new Error(`unasked: ${path}`)
  }
  const git: Git = {
    isAncestor: () => over.ancestor ?? 'yes',
    show: (commit, file) => (!over.noPackage && commit === COMMIT && file === 'package.json' ? JSON.stringify({ version: over.version ?? '1.2.3' }) : null),
  }
  const jobs: Job[][] = []
  /** Each picture's bytes say which it is, and the pack it was handed is the run's. */
  const fake = (job: Job[]) => {
    jobs.push(job)
    for (const one of job) writeFileSync(one.out, `picture ${one.step} ${one.box.join(',')} ${readFileSync(one.pack).length}`)
  }
  const accept = ({ env = { CCC_SHOTS_DENYLIST: list } as Record<string, string | undefined>, run = 7 as string | number, out = undefined as string | undefined } = {}) => {
    const said: string[] = []
    const code = tool().accept({ run, folder: rec, repo, env, ask, git, print: (line) => said.push(line), cut: over.cut ?? fake, ...(out ? { out } : {}) })
    return { code, said: said.join('\n') }
  }
  const written = () => readFileSync(join(repo, lib().RECORDED_FILE), 'utf8')
  const pictured = () => (existsSync(join(repo, PICTURES)) ? readdirSync(join(repo, PICTURES)).sort() : [])
  return { repo, rec, list, accept, written, asked, packs, jobs, pictured }
}

/** Refused, and the list as it was, with nothing left beside it. */
function refused(box: ReturnType<typeof world>, why: RegExp, code = 1) {
  const got = box.accept()
  expect(got.said).toMatch(why)
  expect(got.code).toBe(code)
  expect(box.written()).toBe(EMPTY)
  expect(readdirSync(dirname(join(box.repo, lib().RECORDED_FILE))).filter((n) => n.startsWith('recorded'))).toEqual(['recorded.json'])
  expect(box.pictured()).toEqual([])
  return got
}

describe('a whole, green run of this checkout’s past', () => {
  it('is written into recorded.json: the run, the commit, the version and each pack’s size and SHA-256', () => {
    const box = world()
    const got = box.accept()
    expect(got.said).not.toMatch(/refused/)
    expect(got.code).toBe(0)
    const list = lib().parseRecorded(box.written())
    expect([list.run, list.commit, list.version]).toEqual([7, COMMIT, '1.2.3'])
    expect(list.packs.map((p) => p.name)).toEqual([...lib().requiredPacks()].sort())
    const first = list.packs.find((p) => p.name === 'canvas-dark.pack')!
    const data = box.packs.find(([n]) => n === 'canvas-dark.pack')![1]
    expect(first.size).toBe(data.length)
  })

  it('a term of the list that happens to stand in a walk’s SHA-256 is not private text', () => {
    const box = world()
    write(box.list, `${walkValue(walkText('canvas', ['One', 'Two'])).slice(4, 12)}\n`)
    expect(box.accept().code).toBe(0)
  })
})

describe('the README’s pictures of an accepted run', () => {
  it('are cut from the run’s packs by their views and pads, written to docs/screenshots and named in the list', () => {
    const box = world()
    expect(box.accept().code).toBe(0)
    expect(box.pictured()).toEqual(['guide-first.png', 'guide-second.png'])
    const bytes = (name: string) => box.packs.find(([n]) => n === name)![1].length
    expect(readFileSync(join(box.repo, PICTURES, 'guide-first.png'), 'utf8')).toBe(`picture 1 6,16,38,48 ${bytes('canvas-dark.pack')}`)
    expect(readFileSync(join(box.repo, PICTURES, 'guide-second.png'), 'utf8')).toBe(`picture 2 100,200,300,400 ${bytes('memory-light.pack')}`)
    const list = lib().parseRecorded(box.written())
    expect(list.readme).toEqual(['guide-first.png', 'guide-second.png'].map((name) => entryOf(name, readFileSync(join(box.repo, PICTURES, name)))))
  })

  it('go beside --out with the list, and leave the checkout as it was', () => {
    const box = world()
    const away = join(folder(), 'trial', 'recorded.json')
    mkdirSync(dirname(away), { recursive: true })
    expect(box.accept({ out: away }).code).toBe(0)
    expect(box.written()).toBe(EMPTY)
    expect(box.pictured()).toEqual([])
    expect(readdirSync(dirname(away)).sort()).toEqual(['guide-first.png', 'guide-second.png', 'recorded.json'])
  })

  it('leave nothing of their cutting behind, whether the run is taken or not', () => {
    const taken = world()
    expect(taken.accept().code).toBe(0)
    expect(existsSync(dirname(taken.jobs[0][0].out))).toBe(false)
    const made: string[] = []
    const failed = world({ cut: (job) => { made.push(dirname(job[0].out)); throw new Error('no') } })
    expect(failed.accept().code).toBe(1)
    expect(made).toHaveLength(1)
    expect(existsSync(made[0])).toBe(false)
  })

  it.each<[string, World, RegExp]>([
    ['a view the pack does not hold', { list: [{ ...LIST[0], view: 'gone' }] }, /canvas dark: the pack holds no view gone/],
    ['a step the pack does not hold', { list: [{ ...LIST[0], step: 3 }] }, /canvas dark: the pack holds no step 3/],
    ['a walk that is none of the run’s', { list: [{ ...LIST[0], walk: 'nothing' }] }, /no pack nothing-dark\.pack/],
    ['a checkout with no list of them', { list: null }, /readme\.json cannot be read/],
    ['a cutter that fails', { cut: () => { throw new Error('the README’s pictures could not be cut: no Pillow') } }, /could not be cut: no Pillow/],
    ['a cutter that makes none', { cut: () => {} }, /guide-first\.png was not cut/],
  ])('refuse the run for %s', (_what, over, why) => {
    refused(world(over), why)
  })
})

describe('without the private list nothing is accepted', () => {
  it('none is named: it says so and asks GitHub nothing', () => {
    const box = world()
    const got = box.accept({ env: {} })
    expect(got.code).toBe(2)
    expect(got.said).toMatch(/CCC_SHOTS_DENYLIST.*nothing is accepted/)
    expect(box.asked).toEqual([])
    expect(box.written()).toBe(EMPTY)
  })

  it('the named one cannot be read or holds no name: it says so, and not where the list is', () => {
    const box = world()
    const gone = join(box.repo, '..', 'no-such-list.txt')
    write(box.list, '# nothing\n')
    for (const file of [gone, box.list]) {
      const got = box.accept({ env: { CCC_SHOTS_DENYLIST: file } })
      expect(got.code).toBe(2)
      expect(got.said).toMatch(/nothing is accepted/)
      expect(got.said).not.toContain(file)
      expect(got.said).not.toContain('no-such-list')
    }
    expect(box.written()).toBe(EMPTY)
  })

  it('one inside the checkout is refused', () => {
    const box = world()
    const inside = join(box.repo, 'private.txt')
    write(inside, `${TERM}\n`)
    expect(box.accept({ env: { CCC_SHOTS_DENYLIST: inside } }).code).toBe(2)
  })
})

describe('a run that is not this repository’s green, whole recording is refused', () => {
  it.each<[string, World, RegExp]>([
    ['there is none', { run: null }, /no run 7/],
    ['of another repository', { run: { repository: { full_name: 'someone/ai-code-conductor' } } }, /not a run of nubbymong\/ai-code-conductor/],
    ['of a copy of this repository', { run: { head_repository: { full_name: 'someone/ai-code-conductor' } } }, /not a run of nubbymong\/ai-code-conductor/],
    ['of another workflow', { run: { path: '.github/workflows/ci.yml' } }, /not a run of guide-walks\.yml/],
    ['that did not end green', { run: { conclusion: 'failure' } }, /did not end green/],
    ['that has not ended', { run: { status: 'in_progress', conclusion: null } }, /did not end green/],
    ['of one walk', { run: { head_branch: 'guide-walks/canvas' } }, /guide-walks\/all/],
    ['of another branch', { run: { head_branch: 'beta' } }, /guide-walks\/all/],
    ['with no commit of its own', { run: { head_sha: 'HEAD' } }, /names no commit/],
    ['from a commit that is no ancestor', { ancestor: 'no' }, /is not an ancestor/],
    ['from a commit the checkout has not', { ancestor: 'missing' }, /git fetch origin/],
    ['whose version is another than its commit’s', { version: '9.9.9' }, /version 1\.2\.3, not 9\.9\.9/],
    ['whose files are gone', { zip: () => 'expired' }, /files are gone/],
    ['whose commit has no package.json', { noPackage: true }, /has no package\.json/],
    ['whose packs are too large to take', { artifactSize: 200 * 1024 * 1024 }, /guide-packs is too large/],
    ['with a pack of no step', { steps: (feature) => (feature === 'canvas' ? [] : undefined) }, /canvas (dark|light).*holds no step/],
    ['with a step that has no picture', { steps: (feature) => (feature === 'canvas' ? [{ n: 1, title: 'One', acts: [], still: 0 }, { n: 2, title: 'Two', acts: [], still: 1 }] : undefined) }, /canvas (dark|light).*has no picture/],
    ['with a step whose picture is past the pack’s last', { steps: (feature) => (feature === 'canvas' ? [{ n: 1, title: 'One', acts: [], still: 1 }, { n: 2, title: 'Two', acts: [], still: 2 }] : undefined) }, /canvas (dark|light).*has no picture/],
    ['that has not one of the features', { packs: (name, data) => (name === 'memory-light.pack' ? null : data) }, /memory-light\.pack.*missing/],
    ['with a pack of another walk', { walk: (feature) => (feature === 'canvas' ? walkText(feature, ['One', 'Changed']) : walkText(feature, ['One', 'Two'])) }, /canvas-dark.*another walk/],
    ['with a file that is no picture', { packs: (name, data) => (name === 'canvas-dark.pack' ? packOf({ feature: 'canvas', walk: walkText('canvas', ['One', 'Two']), pictures: [Buffer.from('not a picture at all, a text')] }) : data) }, /not a picture/],
    ['with a pack under another name', { packs: (name, data) => (name === 'canvas-light.pack' ? packOf({ feature: 'canvas', theme: 'dark', walk: walkText('canvas', ['One', 'Two']) }) : data) }, /canvas-light\.pack holds the pack of canvas dark/],
  ])('%s', (_what, over, why) => {
    refused(world(over), why)
  })

  // A pack is held to its walk step by step: a take that stopped short, or
  // carries another title, is not the walk's recording.
  const step = (n: number, title: string) => ({ n, title, acts: [], still: 1 })
  it.each<[string, Array<Record<string, unknown>>, RegExp]>([
    ['lacks the last step of its walk', [step(1, 'One')], /canvas (dark|light).*lacks step 2 "Two"/],
    ['lacks the first step of its walk', [step(2, 'Two')], /canvas (dark|light).*lacks step 1 "One"/],
    ['has a step under another title', [step(1, 'One'), step(2, 'Twice')], /canvas (dark|light).*lacks step 2 "Two"/],
    ['has a step under another number', [step(1, 'One'), step(3, 'Two')], /canvas (dark|light).*lacks step 2 "Two"/],
    ['holds a step more than its walk', [step(1, 'One'), step(2, 'Two'), step(2, 'Two')], /canvas (dark|light).*holds 3 steps, its walk 2/],
  ])('a pack that %s', (_what, steps, why) => {
    refused(world({ steps: (feature) => (feature === 'canvas' ? steps : undefined) }), why)
  })

  it('the run is not a number', () => {
    const box = world()
    expect(box.accept({ run: '7/../8' }).code).toBe(1)
    expect(box.asked).toEqual([])
  })

  it('the folder holds other packs than the run’s own', () => {
    const other = (name: string): Buffer => packOf({ ...nameOf(name), walk: walkText(nameOf(name).feature, ['One', 'Two']), pictures: [picture('another take')] })
    refused(world({ zip: (packs) => packs.map(([n, d]) => [n, n === 'tips-dark.pack' ? other(n) : d]) }), /tips-dark\.pack.*not this run/)
    refused(world({ zip: (packs) => packs.slice(1) }), /not this run/)
    refused(world({ zip: (packs) => [...packs, ['ask-dark.pack', packs[0][1]]] }), /ask-dark\.pack/)
  })

  it('a pack stands twice in the folder, or one is of no feature', () => {
    const twice = world({ text: (rec) => write(join(rec, 'again', 'canvas-dark.pack'), 'x') })
    refused(twice, /canvas-dark\.pack stands twice/)
    const none = world({ text: (rec) => write(join(rec, 'guide-packs', 'nothing-dark.pack'), 'x') })
    refused(none, /no pack is called nothing-dark\.pack/)
  })
})

describe('the run’s text', () => {
  const at = (rec: string, file: string) => {
    const shard = readdirSync(rec).find((d) => d.startsWith('guide-rec-') && existsSync(join(rec, d, 'canvas', 'dark')))!
    return join(rec, shard, 'canvas', 'dark', file)
  }

  it.each<[string, (rec: string) => void, RegExp]>([
    ['a step has no text', (rec) => rmSync(at(rec, '02-text.txt')), /canvas dark.*step 2.*no text/],
    ['a walk has no steps.json', (rec) => rmSync(at(rec, 'steps.json')), /canvas dark.*no steps\.json/],
    ['the text is of another recording', (rec) => write(at(rec, 'steps.json'), JSON.stringify({ walkSha256: 'e'.repeat(64) })), /canvas dark.*another recording/],
    ['a steps.json is not JSON', (rec) => write(at(rec, 'steps.json'), '{ cut short'), /canvas dark.*steps\.json cannot be read/],
  ])('is not whole where %s', (_what, text, why) => {
    refused(world({ text }), why)
  })

  it('has two steps.json of one walk and theme: the folder is of two takes', () => {
    // The stale one is read first, so the right one would win without a word.
    refused(world({ text: (rec) => write(join(rec, 'a-stale-take', 'canvas', 'dark', 'steps.json'), JSON.stringify({ walkSha256: 'e'.repeat(64) })) }), /canvas dark.*steps\.json stands twice/)
  })

  it.each<[string, World]>([
    ['a step’s text', { text: (rec) => write(at(rec, '01-text.txt'), `Sessions of ${TERM}\n`) }],
    ['a file of the run', { text: (rec) => write(join(rec, 'guide-rec-1', 'to-map.json'), JSON.stringify([{ name: `a ${TERM.toUpperCase()} row` }])) }],
    ['a rule of its own', { text: (rec) => write(at(rec, '01-text.txt'), 'C:\\Users\\qrobertson\\notes\n') }],
    ['a pack’s own words', { steps: (feature) => (feature === 'canvas' ? [{ n: 1, title: 'One', says: `For ${TERM}`, acts: [], still: 1 }, { n: 2, title: 'Two', acts: [], still: 1 }] : undefined) }],
  ])('holds something private in %s: refused, naming the file and the rule and not the words', (_what, over) => {
    const got = refused(world(over), /private text/)
    expect(got.said).not.toMatch(new RegExp(TERM, 'i'))
    expect(got.said).not.toContain('qrobertson')
  })
})
