/**
 * [host] A pack of the Feature Guide is tied to the walk file it was recorded
 * from (scripts/guide-walks/lib/walk-hash.cjs): two walks can have as many steps
 * and say different things. The recorder writes the SHA-256 of the walk's json
 * into steps.json, pack.py carries it into the pack, and what lays a pack out for
 * a build refuses one recorded from another walk, by name, with both values.
 *
 * Every file is made in a folder of this test's own.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const REPO = resolve(__dirname, '..', '..', '..')
const WALKS = join(REPO, 'scripts', 'guide-walks')
const req = createRequire(join(WALKS, 'unpack.cjs'))
const hash = () => req('./lib/walk-hash.cjs') as { walkSha256: (text: string) => string }
const unpacker = () => req('./unpack.cjs') as { unpack: (data: Buffer, to: { pictures: string; text: string; walks?: string }) => number }

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'guide-walk-hash-')); made.push(d); return d }

// Two walks with as many steps and different words.
const WALK = '{\n  "name": "Canvas",\n  "steps": [{ "title": "One" }]\n}\n'
const OTHER = '{\n  "name": "Canvas",\n  "steps": [{ "title": "Another" }]\n}\n'

function pack(header: Record<string, unknown>): Buffer {
  const picture = Buffer.from('a picture')
  const head = Buffer.from(JSON.stringify({ v: 1, feature: 'canvas', theme: 'dark', images: [{ name: '0123456789abcdef0123.avif', bytes: picture.length }], layers: [], steps: [], ...header }))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(head.length)
  return Buffer.concat([Buffer.from('AICCGPK1'), length, head, picture])
}

/** The tree's walks, as one folder with canvas.json. */
function tree(text = WALK) {
  const d = folder()
  mkdirSync(join(d, 'walks'))
  writeFileSync(join(d, 'walks', 'canvas.json'), text)
  return { walks: join(d, 'walks'), pictures: join(d, 'public'), text: join(d, 'text') }
}

describe('the SHA-256 of a walk file', () => {
  it('is that of its text with LF line ends, so a Windows checkout gives the value of a Linux one', () => {
    const { walkSha256 } = hash()
    expect(walkSha256(WALK)).toMatch(/^[0-9a-f]{64}$/)
    expect(walkSha256(WALK.replace(/\n/g, '\r\n'))).toBe(walkSha256(WALK))
    expect(walkSha256(OTHER)).not.toBe(walkSha256(WALK))
  })

  it('is written into steps.json by the recorder', () => {
    const { stepsFile } = createRequire(join(WALKS, 'record.cjs'))('./record.cjs') as { stepsFile: (of: Record<string, unknown>) => Record<string, unknown> }
    const file = stepsFile({ feature: 'canvas', source: WALK, theme: 'dark', build: '1.2.3', views: {}, steps: [], toMap: [] })
    expect(file.walkSha256).toBe(hash().walkSha256(WALK))
    expect(file).toMatchObject({ feature: 'canvas', name: 'Canvas', theme: 'dark', build: '1.2.3' })
  })
})

describe('a pack laid out for a build', () => {
  it('is laid out when it was recorded from the walk in the tree', () => {
    const to = tree()
    expect(unpacker().unpack(pack({ walkSha256: hash().walkSha256(WALK) }), to)).toBe(1)
    expect(JSON.parse(readFileSync(join(to.text, 'canvas-dark.json'), 'utf8')).walkSha256).toBe(hash().walkSha256(WALK))
  })

  it.each([
    ['recorded from another walk with as many steps', () => ({ walkSha256: hash().walkSha256(OTHER) }), () => hash().walkSha256(OTHER)],
    ['that says no walk', () => ({}), () => 'none'],
  ])('is refused when %s, by name, with both values, and nothing is written', (_what, header, said) => {
    const to = tree()
    let message = ''
    try { unpacker().unpack(pack(header()), to) } catch (e) { message = (e as Error).message }
    expect(message).toContain('canvas-dark')
    expect(message).toContain(hash().walkSha256(WALK))
    expect(message).toContain(said())
    expect(existsSync(to.pictures)).toBe(false)
    expect(existsSync(to.text)).toBe(false)
  })

  it('is refused when the tree has no walk of its name', () => {
    const to = tree()
    expect(() => unpacker().unpack(pack({ feature: 'gone', walkSha256: hash().walkSha256(WALK) }), to)).toThrow(/no walk/)
  })

  it('is held to this checkout’s walks where no folder is given', () => {
    const d = folder()
    const to = { pictures: join(d, 'public'), text: join(d, 'text') }
    const real = readFileSync(join(REPO, 'src', 'shared', 'guide', 'walks', 'canvas.json'), 'utf8')
    expect(unpacker().unpack(pack({ walkSha256: hash().walkSha256(real) }), to)).toBe(1)
    expect(() => unpacker().unpack(pack({ walkSha256: hash().walkSha256(WALK) }), to)).toThrow(/another walk/)
  })
})
