// Text widths from a real WOFF2 font's own metrics, for tests that hold a
// width budget (planning #518: the Accounts page's Resets column and its
// header's wait). jsdom lays nothing out, so a unit test cannot measure text;
// this reads the font file the app ships and adds up the advance widths of
// the glyphs a string draws, after the font's own `tnum` substitutions when
// the text is drawn with `tabular-nums`.
//
// What it is and is not: advance widths at the font's default instance (Inter
// [wght]'s is 400, the weight most of these texts are drawn in) or, given a
// weight, at that point of its weight axis (fvar, normalised through avar,
// with HVAR's advance deltas: the Resets column's medium-weight 500 under its
// own sort), the font's cmap and its GSUB `tnum` single substitutions.
// Kerning (GPOS) is not applied, so a
// measure is the text's width before its pairs are nudged together or apart;
// keep a budget's margin larger than a pixel or two. A user who picks another
// family in Font & Size sees other widths; the region's zoom scales the text
// and its box alike, so it changes no fit.
import fs from 'node:fs'
import zlib from 'node:zlib'

/** WOFF2's known-table index (the WOFF2 spec, 5.1). */
const KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT',
  'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH',
  'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar',
  'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
]

/** The font's tables, each as its own bytes (glyf and loca as WOFF2 stores
 *  them; nothing here reads either). */
function woff2Tables(file: string): Map<string, Buffer> {
  const b = fs.readFileSync(file)
  if (b.toString('latin1', 0, 4) !== 'wOF2') throw new Error(`${file} is not a WOFF2 font`)
  const numTables = b.readUInt16BE(12)
  const compressed = b.readUInt32BE(20)
  let p = 48
  const base128 = (): number => {
    let v = 0
    for (let i = 0; i < 5; i++) {
      const c = b[p++]
      v = (v * 128) + (c & 0x7f)
      if (!(c & 0x80)) return v
    }
    throw new Error('bad UIntBase128 in the WOFF2 table directory')
  }
  const dir: { tag: string; length: number; transformed: boolean }[] = []
  for (let i = 0; i < numTables; i++) {
    const flags = b[p++]
    let tag: string
    if ((flags & 0x3f) === 0x3f) { tag = b.toString('latin1', p, p + 4); p += 4 } else tag = KNOWN_TAGS[flags & 0x3f]
    const version = (flags >> 6) & 3
    const orig = base128()
    // glyf and loca are transformed at version 0; every other table at 1 to 3.
    const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0
    dir.push({ tag, length: transformed ? base128() : orig, transformed })
  }
  const data = zlib.brotliDecompressSync(b.subarray(p, p + compressed))
  const out = new Map<string, Buffer>()
  let off = 0
  for (const t of dir) {
    if (t.transformed && t.tag === 'hmtx') throw new Error('this font stores a transformed hmtx; the helper does not read it')
    out.set(t.tag, data.subarray(off, off + t.length))
    off += t.length
  }
  return out
}

/** The glyphs a coverage table lists, in coverage order. */
function coverage(d: Buffer, at: number): number[] {
  const format = d.readUInt16BE(at)
  const glyphs: number[] = []
  if (format === 1) {
    const n = d.readUInt16BE(at + 2)
    for (let i = 0; i < n; i++) glyphs.push(d.readUInt16BE(at + 4 + 2 * i))
  } else if (format === 2) {
    const n = d.readUInt16BE(at + 2)
    for (let i = 0; i < n; i++) {
      const r = at + 4 + 6 * i
      for (let g = d.readUInt16BE(r); g <= d.readUInt16BE(r + 2); g++) glyphs.push(g)
    }
  } else throw new Error(`coverage format ${format}`)
  return glyphs
}

/** The GSUB feature's single substitutions (lookup type 1, also inside type 7
 *  extensions), glyph to glyph, from every feature record with its tag. */
function singleSubstitutions(gsub: Buffer, feature: string): Map<number, number> {
  const subs = new Map<number, number>()
  const featureList = gsub.readUInt16BE(6)
  const lookupList = gsub.readUInt16BE(8)
  const lookups = new Set<number>()
  const nFeatures = gsub.readUInt16BE(featureList)
  for (let i = 0; i < nFeatures; i++) {
    const rec = featureList + 2 + 6 * i
    if (gsub.toString('latin1', rec, rec + 4) !== feature) continue
    const f = featureList + gsub.readUInt16BE(rec + 4)
    const n = gsub.readUInt16BE(f + 2)
    for (let k = 0; k < n; k++) lookups.add(gsub.readUInt16BE(f + 4 + 2 * k))
  }
  for (const index of lookups) {
    const lookup = lookupList + gsub.readUInt16BE(lookupList + 2 + 2 * index)
    const type = gsub.readUInt16BE(lookup)
    const nSub = gsub.readUInt16BE(lookup + 4)
    for (let s = 0; s < nSub; s++) {
      let sub = lookup + gsub.readUInt16BE(lookup + 6 + 2 * s)
      if (type === 7) { const ext = gsub.readUInt16BE(sub + 2); sub += gsub.readUInt32BE(sub + 4); if (ext !== 1) continue }
      else if (type !== 1) continue
      const format = gsub.readUInt16BE(sub)
      const covered = coverage(gsub, sub + gsub.readUInt16BE(sub + 2))
      covered.forEach((g, i) => {
        if (subs.has(g)) return
        if (format === 1) subs.set(g, (g + gsub.readInt16BE(sub + 4)) & 0xffff)
        else if (format === 2) subs.set(g, gsub.readUInt16BE(sub + 6 + 2 * i))
      })
    }
  }
  return subs
}

/** F2DOT14. */
const f2dot14 = (d: Buffer, at: number) => d.readInt16BE(at) / 16384

/** The font's weight axis (fvar, avar) and its advance-width deltas (HVAR):
 *  `at(weight)` gives each glyph's change of advance at that weight, in font
 *  units. A font with no weight axis has none to give. */
function weightVariation(t: Map<string, Buffer>): { at: (weight: number) => (glyph: number) => number } {
  const fvar = t.get('fvar')
  const hvar = t.get('HVAR')
  if (!fvar || !hvar) return { at: () => { throw new Error('the font has no weight variation (fvar and HVAR)') } }
  const axesAt = fvar.readUInt16BE(4)
  const axisCount = fvar.readUInt16BE(8)
  const axisSize = fvar.readUInt16BE(10)
  let wght = -1
  for (let i = 0; i < axisCount; i++) if (fvar.toString('latin1', axesAt + i * axisSize, axesAt + i * axisSize + 4) === 'wght') wght = i
  if (wght < 0) return { at: () => { throw new Error('the font has no wght axis') } }
  const axis = axesAt + wght * axisSize
  const [min, def, max] = [4, 8, 12].map((o) => fvar.readInt32BE(axis + o) / 65536)
  const avar = t.get('avar')
  /** The weight's normalised coordinate on the axis, after avar's map. */
  const coord = (weight: number): number => {
    const w = Math.min(max, Math.max(min, weight))
    let n = w < def ? (w - def) / (def - min) : w > def ? (w - def) / (max - def) : 0
    if (avar) {
      let p = 8
      for (let i = 0; i < wght; i++) p += 2 + 4 * avar.readUInt16BE(p)
      const pairs: [number, number][] = []
      const count = avar.readUInt16BE(p)
      for (let i = 0; i < count; i++) pairs.push([f2dot14(avar, p + 2 + 4 * i), f2dot14(avar, p + 4 + 4 * i)])
      for (let i = 1; i < pairs.length; i++) {
        const [f0, t0] = pairs[i - 1]
        const [f1, t1] = pairs[i]
        if (n >= f0 && n <= f1) { n = f1 === f0 ? t0 : t0 + ((n - f0) * (t1 - t0)) / (f1 - f0); break }
      }
    }
    return n
  }
  // HVAR: an item variation store, and the map from a glyph to its row.
  const store = hvar.readUInt32BE(4)
  const widthMap = hvar.readUInt32BE(8)
  const regionList = store + hvar.readUInt32BE(store + 2)
  const regionAxes = hvar.readUInt16BE(regionList)
  const regions: [number, number, number][][] = []
  for (let r = 0; r < hvar.readUInt16BE(regionList + 2); r++) {
    const axes: [number, number, number][] = []
    for (let a = 0; a < regionAxes; a++) {
      const o = regionList + 4 + (r * regionAxes + a) * 6
      axes.push([f2dot14(hvar, o), f2dot14(hvar, o + 2), f2dot14(hvar, o + 4)])
    }
    regions.push(axes)
  }
  const data: number[] = []
  for (let i = 0; i < hvar.readUInt16BE(store + 6); i++) data.push(store + hvar.readUInt32BE(store + 8 + 4 * i))
  const rowOf = (g: number): [number, number] => {
    if (!widthMap) return [0, g]
    const format = hvar.readUInt8(widthMap)
    const entry = hvar.readUInt8(widthMap + 1)
    const count = format === 0 ? hvar.readUInt16BE(widthMap + 2) : hvar.readUInt32BE(widthMap + 2)
    const at = widthMap + (format === 0 ? 4 : 6)
    const size = ((entry & 0x30) >> 4) + 1
    const innerBits = (entry & 0x0f) + 1
    let e = 0
    for (let k = 0; k < size; k++) e = (e * 256) + hvar.readUInt8(at + Math.min(g, count - 1) * size + k)
    return [Math.floor(e / 2 ** innerBits), e % 2 ** innerBits]
  }
  /** A region's share at coordinate `c` on the one axis it spans. */
  const scalar = (axes: [number, number, number][], c: number): number => {
    let s = 1
    axes.forEach(([start, peak, end], a) => {
      const v = a === wght ? c : 0
      if (peak === 0 || v === peak) return
      if (v <= start || v >= end) { s = 0; return }
      s *= v < peak ? (v - start) / (peak - start) : (end - v) / (end - peak)
    })
    return s
  }
  return {
    at(weight) {
      const c = coord(weight)
      return (g) => {
        const [outer, inner] = rowOf(g)
        const d = data[outer]
        const words = hvar.readUInt16BE(d + 2)
        const long = (words & 0x8000) !== 0
        const nWords = words & 0x7fff
        const nRegions = hvar.readUInt16BE(d + 4)
        const rowSize = long ? 4 * nWords + 2 * (nRegions - nWords) : 2 * nWords + (nRegions - nWords)
        let p = d + 6 + 2 * nRegions + inner * rowSize
        let sum = 0
        for (let i = 0; i < nRegions; i++) {
          let v: number
          if (i < nWords) { v = long ? hvar.readInt32BE(p) : hvar.readInt16BE(p); p += long ? 4 : 2 } else { v = long ? hvar.readInt16BE(p) : hvar.readInt8(p); p += long ? 2 : 1 }
          sum += v * scalar(regions[hvar.readUInt16BE(d + 6 + 2 * i)], c)
        }
        return sum
      }
    },
  }
}

export interface FontWidths {
  /** The width of `text` drawn at `px`, in CSS px; `tabular`: drawn with
   *  `tabular-nums` (the font's `tnum` substitutions); `weight`: drawn at
   *  that CSS weight on the font's wght axis (left out: its default
   *  instance). */
  width: (text: string, px: number, tabular?: boolean, weight?: number) => number
  /** The code points the font has no glyph for, in `text`: a measure of a
   *  string with any is not the browser's (it would draw a fallback). */
  missing: (text: string) => string[]
}

/** Reads `file` (a WOFF2 font) once and measures text in it. */
export function fontWidths(file: string): FontWidths {
  const t = woff2Tables(file)
  const need = (tag: string): Buffer => {
    const v = t.get(tag)
    if (!v) throw new Error(`the font has no ${tag} table`)
    return v
  }
  const head = need('head')
  const hhea = need('hhea')
  const hmtx = need('hmtx')
  const cmap = need('cmap')
  const unitsPerEm = head.readUInt16BE(18)
  const longMetrics = hhea.readUInt16BE(34)
  const advance = (g: number) => hmtx.readUInt16BE(4 * Math.min(g, longMetrics - 1))
  // The Unicode subtable: format 12 (full repertoire) before format 4 (BMP).
  let sub: { at: number; format: number } | null = null
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const rec = 4 + 8 * i
    const platform = cmap.readUInt16BE(rec)
    const encoding = cmap.readUInt16BE(rec + 2)
    const at = cmap.readUInt32BE(rec + 4)
    const format = cmap.readUInt16BE(at)
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))
    if (unicode && (format === 12 || (format === 4 && sub?.format !== 12))) sub = { at, format }
  }
  if (!sub) throw new Error('the font has no Unicode cmap subtable')
  const { at, format } = sub
  const glyphOf = (cp: number): number => {
    if (format === 12) {
      const groups = cmap.readUInt32BE(at + 12)
      for (let i = 0; i < groups; i++) {
        const g = at + 16 + 12 * i
        const start = cmap.readUInt32BE(g)
        if (cp >= start && cp <= cmap.readUInt32BE(g + 4)) return cmap.readUInt32BE(g + 8) + cp - start
      }
      return 0
    }
    const segX2 = cmap.readUInt16BE(at + 6)
    const ends = at + 14
    const starts = ends + segX2 + 2
    const deltas = starts + segX2
    const ranges = deltas + segX2
    for (let i = 0; i < segX2 / 2; i++) {
      if (cp > cmap.readUInt16BE(ends + 2 * i)) continue
      const start = cmap.readUInt16BE(starts + 2 * i)
      if (cp < start) return 0
      const delta = cmap.readInt16BE(deltas + 2 * i)
      const range = cmap.readUInt16BE(ranges + 2 * i)
      if (range === 0) return (cp + delta) & 0xffff
      const g = cmap.readUInt16BE(ranges + 2 * i + range + 2 * (cp - start))
      return g ? (g + delta) & 0xffff : 0
    }
    return 0
  }
  const tnum = t.has('GSUB') ? singleSubstitutions(need('GSUB'), 'tnum') : new Map<number, number>()
  const vary = weightVariation(t)
  return {
    width(text, px, tabular = false, weight?: number) {
      let units = 0
      const at = weight === undefined ? null : vary.at(weight)
      for (const ch of text) {
        const c = glyphOf(ch.codePointAt(0)!)
        const g = tabular ? (tnum.get(c) ?? c) : c
        units += advance(g) + (at ? at(g) : 0)
      }
      return (units / unitsPerEm) * px
    },
    missing(text) {
      return [...text].filter((ch) => glyphOf(ch.codePointAt(0)!) === 0)
    },
  }
}
