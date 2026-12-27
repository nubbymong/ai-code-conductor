/**
 * [host] What names the Feature Guide's pictures
 * (src/shared/guide/recorded.json) and how they are taken into a build
 * (scripts/guide-walks/fetch.cjs): the text's form, every feature in both
 * themes once it is filled, at most 30 MB in all, and a pack that is not the
 * one the text names is refused with nothing written.
 *
 * GitHub is a function of this file that answers from made-up packs; the
 * checkout the pictures go into is a folder of each test's own. No program is
 * started and nothing is connected to.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { crc32 } from 'zlib'
import { dirname, join, resolve } from 'path'
import { createRequire } from 'module'
import { entryOf, packOf, picture, sha256, walkText, zipOf } from '../../helpers/guide-packs'

const REPO = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'fetch.cjs'))

type Entry = { name: string; size: number; sha256: string }
type Recorded = { v: number; run: number | null; commit: string | null; version: string | null; packs: Entry[]; readme?: Entry[] }
type Guide = { names: string[]; themes: string[] }
const lib = () => req('./lib/recorded.cjs') as {
  RECORDED_FILE: string
  FOLDERS: { pictures: string; texts: string }
  LIMITS: { whole: number; pack: number }
  parseRecorded: (text: string) => Recorded
  guideNames: () => Guide
  requiredPacks: (guide?: Guide) => string[]
  missingPacks: (recorded: Recorded, guide?: Guide) => string[]
}
type Ask = (path: string, how?: { raw?: boolean }) => unknown
const fetcher = () => req('./fetch.cjs') as { fetchPictures: (of: { repo: string; ask: Ask; print: (line: string) => void; keep?: string; from?: string; zip?: string; output?: string }) => number }

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })

const COMMIT = 'a'.repeat(40)
const filled = (packs: Entry[], over: Partial<Recorded> = {}): Recorded => ({ v: 1, run: 7, commit: COMMIT, version: '1.2.3', packs, ...over })
const oneEntry = (over: Partial<Entry> = {}): Entry => ({ name: 'canvas-dark.pack', size: 100, sha256: 'b'.repeat(64), ...over })

describe('the text that names the pictures', () => {
  it('is committed in its form, empty of packs or whole', () => {
    const { RECORDED_FILE, parseRecorded, missingPacks } = lib()
    const recorded = parseRecorded(readFileSync(join(REPO, RECORDED_FILE), 'utf8'))
    if (!recorded.packs.length) expect([recorded.run, recorded.commit, recorded.version]).toEqual([null, null, null])
    else expect(missingPacks(recorded)).toEqual([])
  })

  it('holds 32 features in two themes once the last take has filled it', () => {
    const { guideNames, requiredPacks, missingPacks, parseRecorded } = lib()
    const guide = guideNames()
    expect(guide.names).toHaveLength(32)
    expect(guide.themes).toEqual(['dark', 'light'])
    const names = requiredPacks(guide)
    expect(names).toHaveLength(64)
    const whole = parseRecorded(JSON.stringify(filled(names.map((name) => oneEntry({ name })))))
    expect(missingPacks(whole, guide)).toEqual([])
    expect(missingPacks({ ...whole, packs: whole.packs.filter((p) => p.name !== 'memory-light.pack') }, guide)).toEqual(['memory-light.pack'])
  })

  it.each<[string, unknown, RegExp]>([
    ['is not JSON', '{', /not JSON/],
    ['has a key of its own', { ...filled([oneEntry()]), note: 'x' }, /keys/],
    ['is of another form', filled([oneEntry()], { v: 2 }), /form 1/],
    ['names a run with no pack', { v: 1, run: 7, commit: null, version: null, packs: [] }, /no pack/],
    ['has no list of packs', { v: 1, run: 7, commit: COMMIT, version: '1.2.3', packs: 'all' }, /no list of packs/],
    ['gives a pack a key of its own', filled([{ ...oneEntry(), note: 'x' } as Entry]), /name, size and SHA-256 alone/],
    ['leaves a pack without its size', filled([{ name: 'canvas-dark.pack', sha256: 'b'.repeat(64) } as Entry]), /name, size and SHA-256 alone/],
    ['names a pack and no run', filled([oneEntry()], { run: null }), /run/],
    ['names a commit that is none', filled([oneEntry()], { commit: 'main' }), /commit/],
    ['names a version that is none', filled([oneEntry()], { version: 'next' }), /version/],
    ['names a pack outside its folder', filled([oneEntry({ name: '../canvas-dark.pack' })]), /no pack is called/],
    ['names a feature the guide has not', filled([oneEntry({ name: 'nothing-dark.pack' })]), /no pack is called/],
    ['names a pack twice', filled([oneEntry(), oneEntry()]), /twice/],
    ['names a size of nothing', filled([oneEntry({ size: 0 })]), /size/],
    ['names a SHA-256 that is none', filled([oneEntry({ sha256: 'xyz' })]), /SHA-256/],
    ['holds a pack of more than one pack may be', filled([oneEntry({ size: 5 * 1024 * 1024 })]), /too large/],
    ['names README pictures and no pack', { v: 1, run: null, commit: null, version: null, packs: [], readme: [oneEntry({ name: 'guide-a.png' })] }, /README pictures and no pack/],
    ['has README pictures that are no list', filled([oneEntry()], { readme: 'all' as never }), /no list of README pictures/],
    ['gives a README picture a key of its own', filled([oneEntry()], { readme: [{ ...oneEntry({ name: 'guide-a.png' }), note: 'x' } as Entry] }), /README picture without its name/],
    ['names a README picture outside its folder', filled([oneEntry()], { readme: [oneEntry({ name: '../guide-a.png' })] }), /README picture that is none/],
    ['names a README picture twice', filled([oneEntry()], { readme: [oneEntry({ name: 'guide-a.png' }), oneEntry({ name: 'guide-a.png' })] }), /guide-a\.png twice/],
    ['gives a README picture no SHA-256', filled([oneEntry()], { readme: [oneEntry({ name: 'guide-a.png', sha256: 'xyz' })] }), /SHA-256/],
    ['gives a README picture a size of nothing', filled([oneEntry()], { readme: [oneEntry({ name: 'guide-a.png', size: 0 })] }), /no size a picture may have/],
    ['gives a README picture half a byte', filled([oneEntry()], { readme: [oneEntry({ name: 'guide-a.png', size: 1.5 })] }), /no size a picture may have/],
    ['gives a README picture more than one may be', filled([oneEntry()], { readme: [oneEntry({ name: 'guide-a.png', size: 5 * 1024 * 1024 })] }), /no size a picture may have/],
  ])('is refused when it %s', (_what, value, why) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    expect(() => lib().parseRecorded(text)).toThrow(why)
  })

  it('may name the README’s pictures beside the packs', () => {
    const list = filled([oneEntry()], { readme: [oneEntry({ name: 'guide-a.png' })] })
    expect(lib().parseRecorded(JSON.stringify(list)).readme).toEqual(list.readme)
  })

  it('is refused when the packs are more than 30 MB in all', () => {
    const { LIMITS, parseRecorded, guideNames, requiredPacks } = lib()
    expect(LIMITS.whole).toBe(30 * 1024 * 1024)
    const names = requiredPacks(guideNames())
    const each = Math.ceil(LIMITS.whole / names.length) + 1
    expect(() => parseRecorded(JSON.stringify(filled(names.map((name) => oneEntry({ name, size: each })))))).toThrow(/30 MB/)
  })

  it('names the two folders the page reads, which git does not keep', () => {
    const { FOLDERS } = lib()
    const ignored = readFileSync(join(REPO, '.gitignore'), 'utf8').split(/\r?\n/)
    expect(ignored).toContain(`${FOLDERS.pictures}/`)
    expect(ignored).toContain(`${FOLDERS.texts}/`)
    const page = readFileSync(join(REPO, 'src', 'renderer', 'guide', 'pictures.ts'), 'utf8')
    expect(FOLDERS.texts).toBe('src/renderer/guide/pictures')
    expect(page).toContain("'./pictures/*.json'")
    expect(FOLDERS.pictures.endsWith('/public/guide-pictures')).toBe(true)
    expect(page).toContain('guide-pictures/${name}')
  })
})

// ── taking them into a build ─────────────────────────────────────────────────
const WALKS = { canvas: walkText('Agent Canvas'), transcripts: walkText('Transcripts', ['One', 'Two']) }
const PACKS: Array<[string, Buffer]> = [
  ['canvas-dark.pack', packOf({ feature: 'canvas', walk: WALKS.canvas })],
  ['transcripts-light.pack', packOf({ feature: 'transcripts', theme: 'light', walk: WALKS.transcripts })],
]

/** A checkout of these tests' own, with its walks and its recorded.json. */
function checkout(recorded: Recorded = filled(PACKS.map(([n, d]) => entryOf(n, d)))) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-fetch-')))
  made.push(root)
  const write = (file: string, text: string) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text) }
  for (const [name, text] of Object.entries(WALKS)) write(`src/shared/guide/walks/${name}.json`, text)
  write(lib().RECORDED_FILE, `${JSON.stringify(recorded, null, 2)}\n`)
  const at = (folder: string) => join(root, folder)
  return { root, write, pictures: at(lib().FOLDERS.pictures), texts: at(lib().FOLDERS.texts) }
}

/** GitHub: the run's artifacts and the release's file. */
function github({ run, release, releaseSize }: { run?: Buffer | 'expired' | 'none'; release?: Buffer; releaseSize?: number }) {
  const asked: string[] = []
  const ask: Ask = (path) => {
    asked.push(path)
    if (path === 'actions/runs/7/artifacts?per_page=100') return run === undefined || run === 'none' ? null : { artifacts: [{ id: 3, name: 'guide-packs', expired: run === 'expired', size_in_bytes: run === 'expired' ? 1 : run.length }] }
    if (path === 'actions/artifacts/3/zip') return Buffer.isBuffer(run) ? run : null
    if (path === 'releases/tags/v1.2.3') return release ? { assets: [{ id: 9, name: 'guide-pictures-1.2.3.zip', size: releaseSize ?? release.length }] } : null
    if (path === 'releases/assets/9') return release ?? null
    throw new Error(`unasked: ${path}`)
  }
  return { ask, asked }
}

function fetch(box: ReturnType<typeof checkout>, from: Parameters<typeof github>[0]) {
  const said: string[] = []
  const hub = github(from)
  const code = fetcher().fetchPictures({ repo: box.root, ask: hub.ask, print: (line) => said.push(line) })
  return { code, said: said.join('\n'), asked: hub.asked }
}

/** Nothing was written: neither folder, and no folder of the tool's own is left. */
function untouched(box: ReturnType<typeof checkout>) {
  expect(existsSync(box.pictures)).toBe(false)
  expect(existsSync(box.texts)).toBe(false)
  expect(readdirSync(box.root).filter((n) => n.startsWith('.guide-fetch'))).toEqual([])
}

describe('the pictures taken into a build', () => {
  it('come from the run, laid out in the two folders, and what was there before goes', () => {
    const box = checkout()
    box.write(`${lib().FOLDERS.texts}/snap-dark.json`, '{}')
    const got = fetch(box, { run: zipOf(PACKS), release: zipOf(PACKS) })
    expect(got.said).not.toMatch(/refused/)
    expect(got.code).toBe(0)
    expect(readdirSync(box.texts).sort()).toEqual(['canvas-dark.json', 'transcripts-light.json'])
    expect(readdirSync(box.pictures)).toHaveLength(2)
    expect(got.asked).not.toContain('releases/tags/v1.2.3')
    expect(readdirSync(box.root).filter((n) => n.startsWith('.guide-fetch'))).toEqual([])
  })

  it.each([
    ['the run’s files have expired', 'expired' as const],
    ['the run is gone', 'none' as const],
  ])('come from the release’s file when %s', (_what, run) => {
    const box = checkout()
    const got = fetch(box, { run, release: zipOf(PACKS, { stored: true }) })
    expect(got.code).toBe(0)
    expect(readdirSync(box.texts)).toHaveLength(2)
    expect(got.asked).toContain('releases/assets/9')
  })

  it('are not asked for while no pack is accepted, and a build that is no release goes on', () => {
    const box = checkout({ v: 1, run: null, commit: null, version: null, packs: [] })
    const got = fetch(box, {})
    expect(got.code).toBe(0)
    expect(got.said).toMatch(/no pictures are accepted/)
    expect(got.asked).toEqual([])
    untouched(box)
  })

  const changed = (name: string, data: Buffer) => PACKS.map(([n, d]): [string, Buffer] => [n, n === name ? data : d])
  const flipped = (d: Buffer) => { const c = Buffer.from(d); c[c.length - 1] ^= 1; return c }

  it.each<[string, () => Buffer, RegExp]>([
    ['has another SHA-256', () => zipOf(changed('canvas-dark.pack', flipped(PACKS[0][1]))), /canvas-dark\.pack .*SHA-256/],
    ['is larger than the text says', () => zipOf(changed('canvas-dark.pack', Buffer.concat([PACKS[0][1], Buffer.from('x')]))), /canvas-dark\.pack .*larger/],
    ['is shorter than the text says', () => zipOf(changed('canvas-dark.pack', PACKS[0][1].subarray(0, -1))), /canvas-dark\.pack .*size/],
    ['says a size its bytes do not fit', () => zipOf(changed('canvas-dark.pack', Buffer.concat([PACKS[0][1], Buffer.alloc(100_000)])), { size: (n, d) => (n === 'canvas-dark.pack' ? PACKS[0][1].length : d.length) }), /canvas-dark\.pack/],
    ['has a name that leaves its folder', () => zipOf([...PACKS, ['../evil.pack', PACKS[0][1]]]), /leaves/],
    ['has a name with a folder in it', () => zipOf([...PACKS, ['a/canvas-light.pack', PACKS[0][1]]]), /leaves/],
    ['is not in the text', () => zipOf([...PACKS, ['snap-dark.pack', PACKS[0][1]]]), /snap-dark\.pack.*not in recorded\.json/],
    ['is named twice', () => zipOf([...PACKS, PACKS[0]]), /twice/],
    ['is missing', () => zipOf([PACKS[0]]), /transcripts-light\.pack.*missing/],
    ['is not a zip', () => Buffer.from('no zip at all, but long enough to be looked at'), /zip/],
  ])('nothing is written when a pack %s', (_what, zip, why) => {
    const box = checkout()
    const got = fetch(box, { run: zip() })
    expect(got.code).toBe(1)
    expect(got.said).toMatch(why)
    untouched(box)
  })

  it('nothing is written when a file in a pack is no picture, though the pack is the named one', () => {
    const bad = packOf({ feature: 'canvas', walk: WALKS.canvas, pictures: [Buffer.from('MZ this is not a picture at all')] })
    const packs = changed('canvas-dark.pack', bad)
    const box = checkout(filled(packs.map(([n, d]) => entryOf(n, d))))
    const got = fetch(box, { run: zipOf(packs) })
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/not a picture/)
    untouched(box)
  })

  it('nothing is written when the walk in the tree is not the one a pack was recorded from', () => {
    const box = checkout()
    box.write('src/shared/guide/walks/canvas.json', walkText('Agent Canvas', ['Another']))
    const got = fetch(box, { run: zipOf(PACKS) })
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/canvas-dark.*another walk/)
    expect(got.said).toContain(sha256(walkText('Agent Canvas', ['Another'])))
    expect(got.said).toContain(sha256(WALKS.canvas))
    untouched(box)
  })

  it('nothing is written and what was there stays when neither the run nor the release has the packs', () => {
    const box = checkout()
    box.write(`${lib().FOLDERS.texts}/snap-dark.json`, '{}')
    const got = fetch(box, { run: 'expired' })
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/neither the run 7 nor the release v1\.2\.3/)
    expect(readdirSync(box.texts)).toEqual(['snap-dark.json'])
  })

  it('nothing is written, and nothing downloaded, when the release’s file is too large to take', () => {
    const box = checkout()
    const got = fetch(box, { run: 'expired', release: zipOf(PACKS), releaseSize: 200 * 1024 * 1024 })
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/guide-pictures-1\.2\.3\.zip is too large/)
    expect(got.asked).not.toContain('releases/assets/9')
    untouched(box)
  })

  it('nothing is written when the text is not in its form', () => {
    const box = checkout()
    box.write(lib().RECORDED_FILE, '{}')
    const got = fetch(box, { run: zipOf(PACKS) })
    expect(got.code).toBe(1)
    expect(got.asked).toEqual([])
    untouched(box)
  })
})

// ── the release: one fetch in the gate, the builds from the folder it kept ──
const NAMED = PACKS.map(([n]) => n).sort()
const kept = (box: ReturnType<typeof checkout>) => join(box.root, 'kept')
function keep(box: ReturnType<typeof checkout>, from: Parameters<typeof github>[0], folder = kept(box), output?: string) {
  const said: string[] = []
  const hub = github(from)
  const code = fetcher().fetchPictures({ repo: box.root, ask: hub.ask, print: (line) => said.push(line), keep: folder, output })
  return { code, said: said.join('\n'), asked: hub.asked }
}
/** The builds' and the release job's way: the packs the gate kept, never GitHub. */
function take(box: ReturnType<typeof checkout>, folder: string, more: { zip?: string } = {}) {
  const said: string[] = []
  const hub = github({})
  const code = fetcher().fetchPictures({ repo: box.root, ask: hub.ask, print: (line) => said.push(line), from: folder, ...more })
  return { code, said: said.join('\n'), asked: hub.asked }
}

describe('the gate keeps the packs for the builds', () => {
  it('writes each pack as a file, says how many, and lays out nothing', () => {
    const box = checkout()
    const output = join(box.root, 'github-output')
    const got = keep(box, { run: zipOf(PACKS) }, kept(box), output)
    expect(got.said).not.toMatch(/refused/)
    expect(got.code).toBe(0)
    expect(readdirSync(kept(box)).sort()).toEqual(NAMED)
    for (const [name, data] of PACKS) expect(readFileSync(join(kept(box), name)).equals(data), name).toBe(true)
    expect(readFileSync(output, 'utf8')).toBe('packs=2\n')
    expect(existsSync(box.pictures)).toBe(false)
    expect(existsSync(box.texts)).toBe(false)
  })

  it('says none where no pack is accepted, asks GitHub nothing and makes no folder', () => {
    const box = checkout({ v: 1, run: null, commit: null, version: null, packs: [] })
    const output = join(box.root, 'github-output')
    const got = keep(box, {}, kept(box), output)
    expect(got.code).toBe(0)
    expect(got.asked).toEqual([])
    expect(readFileSync(output, 'utf8')).toBe('packs=0\n')
    expect(existsSync(kept(box))).toBe(false)
  })

  // GATE (a): a release after the run's files are gone (GitHub keeps them 90 days).
  it('takes them from the release’s file when the run’s files are gone', () => {
    const box = checkout()
    const got = keep(box, { run: 'expired', release: zipOf(PACKS, { stored: true }) })
    expect(got.code).toBe(0)
    expect(readdirSync(kept(box)).sort()).toEqual(NAMED)
  })

  // GATE (a) and (b): neither has them, or one is missing.
  it.each([
    ['the run’s files are gone and no release keeps them', () => ({ run: 'expired' as const }), /neither the run 7 nor the release v1\.2\.3/],
    ['one pack is missing', () => ({ run: zipOf([PACKS[0]]) }), /transcripts-light\.pack.*missing/],
    ['a pack is another than the named one', () => ({ run: zipOf([PACKS[0], [PACKS[1][0], PACKS[0][1]]]) }), /transcripts-light\.pack/],
  ])('keeps nothing and says nothing was kept when %s', (_what, from, why) => {
    const box = checkout()
    const output = join(box.root, 'github-output')
    const got = keep(box, from(), kept(box), output)
    expect(got.code).toBe(1)
    expect(got.said).toMatch(why)
    expect(existsSync(kept(box))).toBe(false)
    expect(existsSync(output)).toBe(false)
  })

  it('refuses a folder that already holds something', () => {
    const box = checkout()
    box.write('kept/old.pack', 'x')
    const got = keep(box, { run: zipOf(PACKS) })
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/is not empty/)
    expect(readdirSync(kept(box))).toEqual(['old.pack'])
  })
})

describe('a build takes the packs from the folder the gate kept', () => {
  const folderOf = (box: ReturnType<typeof checkout>, files: Array<[string, Buffer]> = PACKS) => {
    mkdirSync(kept(box), { recursive: true })
    for (const [name, data] of files) writeFileSync(join(kept(box), name), data)
    return kept(box)
  }

  it('lays them out, and asks GitHub nothing', () => {
    const box = checkout()
    const got = take(box, folderOf(box))
    expect(got.said).not.toMatch(/refused/)
    expect(got.code).toBe(0)
    expect(got.asked).toEqual([])
    expect(readdirSync(box.texts).sort()).toEqual(['canvas-dark.json', 'transcripts-light.json'])
    expect(readdirSync(box.pictures)).toHaveLength(2)
  })

  const flip = (d: Buffer) => { const c = Buffer.from(d); c[c.length - 1] ^= 1; return c }
  it.each<[string, Array<[string, Buffer]>, RegExp]>([
    ['has another SHA-256', [[PACKS[0][0], flip(PACKS[0][1])], PACKS[1]], /canvas-dark\.pack .*SHA-256/],
    ['is larger than the text says', [[PACKS[0][0], Buffer.concat([PACKS[0][1], Buffer.from('x')])], PACKS[1]], /canvas-dark\.pack .*larger/],
    ['is missing', [PACKS[0]], /transcripts-light\.pack.*missing/],
    ['is not in the text', [...PACKS, ['snap-dark.pack', PACKS[0][1]]], /snap-dark\.pack.*not in recorded\.json/],
  ])('nothing is written when a file there %s', (_what, files, why) => {
    const box = checkout()
    const got = take(box, folderOf(box, files))
    expect(got.code).toBe(1)
    expect(got.said).toMatch(why)
    untouched(box)
  })

  it('nothing is written when something there is not a file', () => {
    const box = checkout()
    folderOf(box)
    mkdirSync(join(kept(box), 'sub.pack'))
    const got = take(box, kept(box))
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/sub\.pack.*not a file/)
    untouched(box)
  })

  it('nothing is written where the folder is not there and packs are accepted', () => {
    const box = checkout()
    const got = take(box, kept(box))
    expect(got.code).toBe(1)
    expect(got.said).toMatch(/is not there/)
    untouched(box)
  })

  it('a build goes on where no pack is accepted and there is no folder', () => {
    const box = checkout({ v: 1, run: null, commit: null, version: null, packs: [] })
    const got = take(box, kept(box))
    expect(got.code).toBe(0)
    expect(got.said).toMatch(/no pictures are accepted/)
    untouched(box)
  })

  it('the release keeps them in one zip, under the name a later fetch asks for, and it reads back', () => {
    const box = checkout()
    const into = join(box.root, 'artifacts')
    const got = take(box, folderOf(box), { zip: into })
    expect(got.said).not.toMatch(/refused/)
    expect(got.code).toBe(0)
    expect(readdirSync(into)).toEqual(['guide-pictures-1.2.3.zip'])
    untouched(box)
    // The later fetch: the run is gone, the release's file is this one.
    const again = checkout()
    const zip = readFileSync(join(into, 'guide-pictures-1.2.3.zip'))
    // Each file's checksum is its own, in the directory and in the header before it. This repository's reader never
    // looks at it; the programs a person opens the release's file with do.
    const sums: Record<string, number[]> = {}
    let at = zip.readUInt32LE(zip.length - 22 + 16)
    for (let i = 0; i < zip.readUInt16LE(zip.length - 22 + 10); i++) {
      const length = zip.readUInt16LE(at + 28)
      sums[zip.toString('utf8', at + 46, at + 46 + length)] = [zip.readUInt32LE(at + 16), zip.readUInt32LE(zip.readUInt32LE(at + 42) + 14)]
      at += 46 + length
    }
    expect(sums).toEqual(Object.fromEntries(PACKS.map(([name, data]) => [name, [crc32(data), crc32(data)]])))
    const hub = github({ run: 'expired', release: zip })
    expect(fetcher().fetchPictures({ repo: again.root, ask: hub.ask, print: () => {} })).toBe(0)
    expect(readdirSync(again.texts)).toHaveLength(2)
  })

  it.each<[string, Array<[string, Buffer]> | null]>([
    ['one of them is not the named one', [[PACKS[0][0], flip(PACKS[0][1])], PACKS[1]]],
    ['no pack is accepted', null],
  ])('writes no zip when %s', (_what, files) => {
    const box = files ? checkout() : checkout({ v: 1, run: null, commit: null, version: null, packs: [] })
    if (files) folderOf(box, files)
    const into = join(box.root, 'artifacts')
    const got = take(box, kept(box), { zip: into })
    expect(got.code).toBe(1)
    expect(existsSync(into)).toBe(false)
  })
})

// ── the zip a download is ────────────────────────────────────────────────────
type Zipped = { name: string; size: number; read: () => Buffer }
const zips = () => req('./lib/github.cjs') as { zipEntries: (data: Buffer) => Zipped[] }

/** One file's zip, changed in its directory entry, its local header or its end. */
function damaged(change: (zip: Buffer, at: { entry: number; end: number }) => void, stored = false): Buffer {
  const zip = zipOf([['a.pack', Buffer.from('words that are long enough to squeeze, words that are long enough')]], { stored })
  const end = zip.length - 22
  change(zip, { entry: zip.readUInt32LE(end + 16), end })
  return zip
}

describe('a zip that cannot be trusted is refused', () => {
  it.each<[string, Buffer]>([
    ['says it is of the 64-bit form by its count', damaged((z, { end }) => z.writeUInt16LE(0xffff, end + 10))],
    ['says it is of the 64-bit form by its directory’s place', damaged((z, { end }) => z.writeUInt32LE(0xffffffff, end + 16))],
    ['has its directory past its end', damaged((z, { end }) => z.writeUInt32LE(z.length, end + 16))],
    ['has no entry where its directory says', damaged((z, { entry }) => z.writeUInt32LE(0, entry))],
  ])('when it %s', (_what, zip) => {
    expect(() => zips().zipEntries(zip)).toThrow(/not a zip that can be read/)
  })

  it.each<[string, Buffer]>([
    ['is encrypted', damaged((z, { entry }) => z.writeUInt16LE(1, entry + 8))],
    ['is packed another way', damaged((z, { entry }) => z.writeUInt16LE(12, entry + 10))],
    ['has no header of its own', damaged((z) => z.writeUInt32LE(0, 0))],
    ['names a header past the zip', damaged((z, { entry }) => z.writeUInt32LE(z.length, entry + 42))],
    ['is longer than the zip', damaged((z, { entry }) => z.writeUInt32LE(z.length, entry + 20))],
  ])('a file of it %s: it is not read', (_what, zip) => {
    const [entry] = zips().zipEntries(zip)
    expect(() => entry.read()).toThrow(/not a zip that can be read/)
  })

  it('a file that is not of the size its directory says is not read', () => {
    for (const stored of [false, true]) {
      const [longer] = zips().zipEntries(damaged((z, { entry }) => z.writeUInt32LE(1000, entry + 24), stored))
      expect(() => longer.read()).toThrow(/not of the size its zip says/)
      const [shorter] = zips().zipEntries(damaged((z, { entry }) => z.writeUInt32LE(3, entry + 24), stored))
      expect(() => shorter.read()).toThrow()
    }
  })

  it('reads a whole one, stored or squeezed', () => {
    for (const stored of [false, true]) {
      const [entry] = zips().zipEntries(damaged(() => {}, stored))
      expect(entry.read().toString()).toMatch(/^words that are long enough/)
    }
  })
})
