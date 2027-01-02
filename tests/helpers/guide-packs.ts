/**
 * Made-up packs of the Feature Guide, and the zips they travel in (a run's
 * artifact, a release's file), for the tests of scripts/guide-walks. A picture
 * here is the first bytes of an AVIF file and a word, which is all the tools
 * look at. Nothing here reads or writes a file.
 */
import { createHash } from 'crypto'
import { crc32, deflateRawSync } from 'zlib'

export const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex')
/** A walk file's value in a pack: the SHA-256 of its text with LF line ends. */
export const walkValue = (text: string): string => sha256(text.replace(/\r\n/g, '\n'))
/** A walk file as these tests write it: a name and one step for each title. */
export const walkText = (name: string, titles: string[] = ['One']): string => `${JSON.stringify({ name, steps: titles.map((title) => ({ title })) }, null, 2)}\n`

/** The first bytes of an AVIF file, then `words`. */
export const picture = (words = 'a'): Buffer => Buffer.concat([Buffer.from('\0\0\0\x20ftypavif\0\0\0\0', 'latin1'), Buffer.from(words)])

export interface PackOf {
  feature: string
  theme?: 'dark' | 'light'
  walk?: string
  build?: string
  pictures?: Buffer[]
  steps?: Array<Record<string, unknown>>
  extra?: Record<string, unknown>
}

/** A pack as pack.py writes one. */
export function packOf({ feature, theme = 'dark', walk = walkText(feature), build = '1.2.3', pictures = [picture(`${feature} ${theme}`)], steps, extra }: PackOf): Buffer {
  const images = pictures.map((p) => ({ name: `${sha256(p).slice(0, 20)}.avif`, bytes: p.length }))
  const header = {
    v: 1, feature, theme, name: feature, build, walkSha256: walkValue(walk), window: { width: 1500, height: 940 }, views: {},
    images, layers: [{ i: 0, x: 0, y: 0, w: 1500, h: 940, plate: 1 }],
    steps: steps ?? (JSON.parse(walk) as { steps: Array<{ title: string }> }).steps.map((s, i) => ({ n: i + 1, title: s.title, acts: [], still: 1 })),
    ...extra,
  }
  const head = Buffer.from(JSON.stringify(header))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(head.length)
  return Buffer.concat([Buffer.from('AICCGPK1'), length, head, ...pictures])
}

/** A zip of these files, as an upload or a release holds them. `size` overrides
 *  what the directory says a file's length is. */
export function zipOf(files: Array<[string, Buffer]>, { stored = false, size }: { stored?: boolean; size?: (name: string, data: Buffer) => number } = {}): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let at = 0
  for (const [name, data] of files) {
    const bytes = stored ? data : deflateRawSync(data)
    const n = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt16LE(n.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(stored ? 0 : 8, 10)
    entry.writeUInt32LE(crc32(data), 16)
    entry.writeUInt32LE(bytes.length, 20)
    entry.writeUInt32LE(size ? size(name, data) : data.length, 24)
    entry.writeUInt16LE(n.length, 28)
    entry.writeUInt32LE(at, 42)
    parts.push(local, n, bytes)
    directory.push(entry, n)
    at += local.length + n.length + bytes.length
  }
  const dir = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, dir, end])
}

/** The entry of one pack in recorded.json. */
export const entryOf = (name: string, data: Buffer) => ({ name, size: data.length, sha256: sha256(data) })
