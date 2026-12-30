import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { inflateSync } from 'zlib'
// Plain ESM with its run behind an entry-point check, and playwright-core
// imported only when it renders: importing it here starts no browser.
import { DOTS, ICONS, KEY, LIGHTS, OUT_DIR, SIZES, TILE, TILE_GREY, brandMark, framePage, packIco, parseArgs, pngSize, readIco, traySvg } from '../../../scripts/export-tray-icons.mjs'

/**
 * The helper tray's icons (2.1.3-beta.37, lane TRAY37): four committed ICOs
 * that helper/src/tray.rs embeds with include_bytes!, drawn once from the app's
 * own brand mark by scripts/export-tray-icons.mjs. Each must hold one PNG frame of
 * every size asked for, and nothing else. From 2.1.3-beta.38 (RECP3) a fifth,
 * key.ico, is the notice's title-bar icon (helper/src/notice.rs KEY_ICON):
 * the key alone, as the approved notice shows it.
 */

const ROOT = resolve(__dirname, '../../..')

/** A PNG's first 24 bytes: the signature and an IHDR of `w` by `h`. */
function pngHead(w: number, h: number): Buffer {
  const b = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'latin1')
  b.writeUInt32BE(w, 16)
  b.writeUInt32BE(h, 20)
  return b
}

/** The pixels of an 8-bit RGBA PNG: `at(x, y)` is '#RRGGBB' and its alpha. */
function pixels(png: Buffer): (x: number, y: number) => [string, number] {
  const { width, height } = pngSize(png)!
  expect([...png.subarray(24, 29)], '8 bits a channel, RGBA, not interlaced').toEqual([8, 6, 0, 0, 0])
  const data: Buffer[] = []
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
  }
  const raw = inflateSync(Buffer.concat(data))
  const row = width * 4
  const out = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)]
    for (let i = 0; i < row; i++) {
      const left = i >= 4 ? out[y * row + i - 4] : 0
      const up = y > 0 ? out[(y - 1) * row + i] : 0
      const corner = i >= 4 && y > 0 ? out[(y - 1) * row + i - 4] : 0
      const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)]
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner
      out[y * row + i] = raw[y * (row + 1) + 1 + i] + [0, left, up, (left + up) >> 1, paeth][filter]
    }
  }
  return (x, y) => {
    const p = y * row + x * 4
    return [`#${out.toString('hex', p, p + 3).toUpperCase()}`, out[p + 3]]
  }
}

describe('the committed tray icons', () => {
  it('are the four lights, in the order tray.rs names them, at the seven sizes asked for', () => {
    expect(LIGHTS).toEqual(['grey', 'green', 'amber', 'red'])
    expect(SIZES).toEqual([16, 20, 24, 32, 40, 48, 64])
    expect(OUT_DIR).toBe('helper/assets/tray')
  })

  it('are followed by the key alone, the notice\'s title-bar icon', () => {
    expect(KEY).toBe('key')
    expect(ICONS).toEqual(['grey', 'green', 'amber', 'red', 'key'])
  })

  for (const light of ['grey', 'green', 'amber', 'red', 'key']) {
    it(`${light}.ico holds one PNG frame of each size, each its entry's size`, () => {
      const frames = readIco(readFileSync(resolve(ROOT, OUT_DIR, `${light}.ico`)))
      expect(frames.map((f: { width: number }) => f.width)).toEqual(SIZES)
      for (const f of frames as { width: number; height: number; png: Buffer }[]) {
        expect(f.height, `${light} ${f.width}px`).toBe(f.width)
        expect(pngSize(f.png), `${light} ${f.width}px`).toEqual({ width: f.width, height: f.width })
      }
    })
  }

  for (const light of LIGHTS as ('grey' | 'green' | 'amber' | 'red')[]) {
    it(`${light}.ico is drawn in its own colours in every frame: the dot, the tile, and nothing in the corner`, () => {
      for (const f of readIco(readFileSync(resolve(ROOT, OUT_DIR, `${light}.ico`))) as { width: number; png: Buffer }[]) {
        const at = pixels(f.png)
        const dot = Math.floor((202 / 256) * f.width)
        expect(at(dot, dot), `${f.width}px, the dot`).toEqual([DOTS[light], 255])
        expect(at(f.width / 2, 0), `${f.width}px, the tile's edge`).toEqual([light === 'grey' ? TILE_GREY : TILE, 255])
        expect(at(0, 0)[1], `${f.width}px, the corner`).toBe(0)
      }
    })
  }
})

describe('the ICO layout', () => {
  it('packs PNG frames that read back as they went in', () => {
    const frames = [16, 32, 256].map((size) => ({ size, png: Buffer.concat([pngHead(size, size), Buffer.from([size & 0xff])]) }))
    const back = readIco(packIco(frames))
    expect(back.map((f: { width: number }) => f.width)).toEqual([16, 32, 256])
    back.forEach((f: { png: Buffer }, i: number) => expect(Buffer.compare(f.png, frames[i].png)).toBe(0))
  })

  it('refuses what is not an icon, or names bytes it does not hold', () => {
    expect(() => readIco(Buffer.from('not an icon'))).toThrow('not an icon file')
    const short = Buffer.concat([Buffer.from([0, 0, 1, 0, 9, 0]), Buffer.alloc(16)])
    expect(() => readIco(short)).toThrow('more frames than it holds')
    const past = packIco([{ size: 16, png: pngHead(16, 16) }])
    past.writeUInt32LE(1000, 6 + 8)
    expect(() => readIco(past)).toThrow('runs past the end')
    expect(pngSize(Buffer.from('nope'))).toBeNull()
  })
})

describe('the drawing', () => {
  const mark = brandMark(readFileSync(resolve(ROOT, 'resources/splash/index.html'), 'utf8'))

  it('takes the mark from the app\'s own brand drawing, with the brand\'s blue', () => {
    expect(mark.blue).toBe('#2F9BFF')
    expect(mark.a).toMatch(/^M 184\.500 109\.716 /)
    // The C's upper part, the I, the C's lower part; none of the word beside the mark.
    expect(mark.light.match(/M [\d.]+ [\d.]+/g)).toEqual(['M 181.342 69.409', 'M 206 165', 'M 137.475 224.225'])
    expect(() => brandMark('<html></html>')).toThrow('the brand drawing is not in')
    expect(() => brandMark('<script type="text/x-logo-src" id="logoSrc"><path d="M 1 1" fill="#2F9BFF"/></script>')).toThrow('the brand drawing has changed')
  })

  it('gives each light one plain dot of its own colour, ringed in the tile\'s, and no symbol', () => {
    expect(DOTS).toEqual({ grey: '#999999', green: '#29C780', amber: '#FFB828', red: '#FC4858' })
    for (const light of LIGHTS as ('grey' | 'green' | 'amber' | 'red')[]) {
      const svg = traySvg(mark, light, 16)
      const tile = light === 'grey' ? '#222222' : '#221F2B'
      expect(svg).toContain(`<rect width="256" height="256" rx="54" fill="${tile}"/>`)
      expect(svg).toContain(`<circle cx="202" cy="202" r="43" fill="${DOTS[light]}" stroke="${tile}" stroke-width="12"/></svg>`)
      expect(svg.match(/<(rect|circle|path)/g)).toEqual(['<rect', '<path', '<path', '<circle'])
      expect([...svg.matchAll(/<path fill="([^"]+)"/g)].map((m) => m[1])).toEqual(light === 'grey' ? ['#BBBBBB', '#BBBBBB'] : ['#D9DBE0', '#2F9BFF'])
    }
    expect(() => traySvg(mark, 'blue', 16)).toThrow('no light blue')
  })

  it('draws every frame from the vector at its own size, on nothing', () => {
    for (const size of SIZES as number[]) {
      const svg = traySvg(mark, 'green', size)
      expect(svg).toContain(`viewBox="0 0 256 256" width="${size}" height="${size}"`)
      const page = framePage(svg, size)
      expect(page.match(/<img /g)).toHaveLength(1)
      expect(page).toContain(`width:${size}px;height:${size}px`)
      expect(page).toContain('background:transparent')
    }
  })
})

describe('the command line', () => {
  it('writes the lights with nothing named, and knows no other flag', () => {
    expect(parseArgs([])).toEqual({ chromium: undefined, only: undefined })
    expect(parseArgs(['--only', 'red'])).toEqual({ chromium: undefined, only: 'red' })
    expect(parseArgs(['--only']).error).toMatch(/^usage:/)
    expect(parseArgs(['--only', 'blue']).error).toMatch(/^usage:/)
    expect(parseArgs(['--other', 'x']).error).toMatch(/^usage:/)
    expect(parseArgs(['--chromium', resolve(ROOT, 'no-such-chrome.exe')]).error).toMatch(/there is no/)
  })

  it('draws the notice\'s key alone from a kit outside the repo that holds its file', () => {
    const kit = (...dir: string[]) => parseArgs(['--only', KEY, '--kit', resolve(ROOT, ...dir)]).error
    expect(parseArgs(['--only', KEY]).error).toMatch(/^usage:/)
    expect(parseArgs(['--kit', resolve(ROOT, '..', 'k')]).error).toMatch(/^usage:/)
    expect(parseArgs(['--only', 'red', '--kit', resolve(ROOT, '..', 'k')]).error).toMatch(/^usage:/)
    expect(kit()).toMatch(/inside this repo/)
    expect(kit('helper')).toMatch(/inside this repo/)
    expect(kit('..', 'no-such-kit-folder')).toMatch(/has no shift-key-small\.svg/)
  })
})
