/**
 * [host] What a pack of the Feature Guide holds (scripts/guide-walks/pack.py)
 * and how unpack.cjs lays it out: a whole picture, then what changed, as AVIF,
 * with a small text that says what lies where; a name that would leave its
 * folder, or a file that is not whole, is refused before anything is written.
 *
 * The packer's own check runs where Python has Pillow and numpy (the packing
 * job of guide-walks.yml installs them at fixed versions and runs it there
 * too), and so does the check of the README's cutter (readme-cut.py). The
 * packer's packs made-up walks, some of them in up to three Python processes
 * of their own that end with it. Every file is made in a folder of its own.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const req = createRequire(join(WALKS, 'unpack.cjs'))
const U = req('./unpack.cjs') as {
  readPack: (data: Buffer) => { header: Record<string, unknown>; pictures: Map<string, Buffer> }
  unpack: (data: Buffer, to: { pictures: string; text: string; walks?: string }) => number
}
const { walkSha256 } = req('./lib/walk-hash.cjs') as { walkSha256: (text: string) => string }

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'guide-pack-')); made.push(d); return d }

const NAME = '0123456789abcdef0123.avif'
function pack(header: Record<string, unknown> = {}, pictures: Buffer[] = [Buffer.from('not really a picture')]): Buffer {
  const head = Buffer.from(JSON.stringify({ v: 1, feature: 'canvas', theme: 'dark', images: pictures.map((p) => ({ name: NAME, bytes: p.length })), layers: [], steps: [], ...header }))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(head.length)
  return Buffer.concat([Buffer.from('AICCGPK1'), length, head, ...pictures])
}

describe('a pack laid out', () => {
  it('its pictures as plain files and one small text that says what lies where', () => {
    const d = folder()
    const walks = join(d, 'walks')
    mkdirSync(walks)
    writeFileSync(join(walks, 'canvas.json'), '{}')
    const to = { pictures: join(d, 'public'), text: join(d, 'text'), walks }
    expect(U.unpack(pack({ walkSha256: walkSha256('{}') }), to)).toBe(1)
    expect(readFileSync(join(to.pictures, NAME)).toString()).toBe('not really a picture')
    expect(readdirSync(to.text)).toEqual(['canvas-dark.json'])
    expect(JSON.parse(readFileSync(join(to.text, 'canvas-dark.json'), 'utf8'))).toMatchObject({ feature: 'canvas', theme: 'dark', images: [{ name: NAME }] })
  })

  it.each([
    ['a picture outside its folder', pack({ images: [{ name: '../0123456789abcdef0123.avif', bytes: 20 }] }), /not a picture's name/],
    ['a picture with a path', pack({ images: [{ name: 'x/0123456789abcdef0123.avif', bytes: 20 }] }), /not a picture's name/],
    ['a feature that is a path', pack({ feature: '..\\..\\x' }), /no pack is called/],
    ['a theme that is none', pack({ theme: 'mauve' }), /no pack is called/],
    ['a file that is not a pack', Buffer.from('PK\u0003\u0004 something else entirely'), /not a guide pack/],
    ['a pack cut short', pack().subarray(0, pack().length - 3), /cut short/],
    ['a pack with more than it names', Buffer.concat([pack(), Buffer.from('x')]), /more than it names/],
  ])('refuses %s, and writes nothing', (_what, data, why) => {
    const d = folder()
    const to = { pictures: join(d, 'public'), text: join(d, 'text') }
    expect(() => U.unpack(data as Buffer, to)).toThrow(why as RegExp)
    expect(existsSync(to.pictures)).toBe(false)
    expect(existsSync(to.text)).toBe(false)
  })
})

// The compare of two takes and the README's cutter read the packs the packer writes: the form is read in one place, so
// a change of it is a change of one file.
describe('a pack read in Python', () => {
  const scripts = readdirSync(WALKS).filter((f) => f.endsWith('.py')).sort()
  const source = (f: string) => readFileSync(join(WALKS, f), 'utf8')
  const holding = (what: RegExp) => scripts.filter((f) => what.test(source(f)))

  it('its opening mark is written once', () => {
    expect(scripts.flatMap((f) => [...source(f).matchAll(/b'AICCGPK1'/g)].map(() => f))).toEqual(['packfile.py'])
  })

  it('has one reader and one laying of its layers, which the compare, the README’s cutter and the packer’s own check use', () => {
    expect(holding(/^def read_pack\(/m)).toEqual(['packfile.py'])
    expect(holding(/layer\['x'\] \*/)).toEqual(['packfile.py'])
    expect(holding(/^from packfile import .*\blay\b/m)).toEqual(['compare.py', 'pack.py', 'readme-cut.py'])
  })
})

const python = process.platform === 'win32' ? 'python' : 'python3'
const hasPillow = (() => {
  try {
    execFileSync(python, ['-c', 'import numpy, PIL.Image; PIL.Image.init(); assert ".avif" in PIL.Image.registered_extensions()'], { stdio: 'ignore', timeout: 60000 })
    return true
  } catch { return false }
})()

const hasPil = (() => {
  try {
    execFileSync(python, ['-c', 'import PIL.Image'], { stdio: 'ignore', timeout: 60000 })
    return true
  } catch { return false }
})()

describe('the sheets', () => {
  it.runIf(hasPil)('ring a thing outside it, in the ring’s colour of each theme, and draw nothing over it', () => {
    const out = execFileSync(python, ['-B', join(WALKS, 'sheets.py'), '--self-test'], { encoding: 'utf8', timeout: 120000 })
    expect(out).toContain('self-test: ok')
  }, 130000)
})

describe('the packer', () => {
  it.runIf(hasPillow)('cuts a README picture out of a made-up walk’s pack, its pixels alone', () => {
    const out = execFileSync(python, ['-B', join(WALKS, 'readme-cut.py'), '--self-test'], { encoding: 'utf8', timeout: 120000 })
    expect(out).toContain('self-test: ok')
  }, 130000)

  it.runIf(hasPillow)('packs made-up walks into whole pictures and what changed, reads them back, and packs side by side as one after the other', () => {
    const out = execFileSync(python, ['-B', join(WALKS, 'pack.py'), '--self-test'], { encoding: 'utf8', timeout: 120000 })
    expect(out).toContain('self-test: ok')
  }, 130000)
})
