import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// Plain ESM with its run behind an entry-point check, and playwright-core
// imported only when it renders: importing it here starts no browser.
import { BADGE_SHARE, ICONS, KEY, LIGHTS, OUT_DIR, SIZES, SMALL_UP_TO, badgeSvg, framePage, keyFile, packIco, parseArgs, pngSize, readIco } from '../../../scripts/export-tray-icons.mjs'

/**
 * The helper tray's icons (2.1.3-beta.37, lane TRAY37): four committed ICOs
 * that helper/src/tray.rs embeds with include_bytes!, exported once from the
 * brand kit by scripts/export-tray-icons.mjs. Each must hold one PNG frame of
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
  it('takes the small key up to 24 px and the full key from 32 px', () => {
    expect(SMALL_UP_TO).toBe(24)
    expect(SIZES.map(keyFile)).toEqual(['shift-key-small.svg', 'shift-key-small.svg', 'shift-key-small.svg', 'shift-key.svg', 'shift-key.svg', 'shift-key.svg', 'shift-key.svg'])
  })

  it('gives each light its own shape at the lower right, and greys only the grey key', () => {
    const shapes = LIGHTS.map((l: string) => badgeSvg(l))
    expect(new Set(shapes).size).toBe(4)
    expect(badgeSvg('green')).toContain('<circle')
    expect(badgeSvg('amber')).toMatch(/<path d="M50 9L94 88H6Z"/)
    expect(badgeSvg('red')).toContain('rx="20"')
    expect(() => badgeSvg('blue')).toThrow('no light blue')
    const page = framePage('<svg xmlns="http://www.w3.org/2000/svg"/>', 'grey', 32)
    expect(page).toContain('filter:grayscale(1)')
    expect(page).toContain(`width:${Math.round(32 * BADGE_SHARE)}px`)
    expect(page).toContain('background:transparent')
    expect(framePage('<svg xmlns="http://www.w3.org/2000/svg"/>', 'red', 32)).not.toContain('grayscale')
  })

  it('draws the key alone for the notice, from the small key at every size, as the approved notice shows it', () => {
    const page = framePage('<svg xmlns="http://www.w3.org/2000/svg"/>', KEY, 32)
    expect(page.match(/<img /g)).toHaveLength(1)
    expect(page).not.toContain('grayscale')
    expect(page).not.toContain('id="b"')
    expect(SIZES.map((size: number) => keyFile(size, KEY))).toEqual(SIZES.map(() => 'shift-key-small.svg'))
    // The lights keep the full key from 32 px.
    expect(keyFile(32, 'red')).toBe('shift-key.svg')
  })
})

describe('the command line', () => {
  it('needs a kit outside the repo that holds both key files', () => {
    expect(parseArgs([]).error).toMatch(/^usage:/)
    expect(parseArgs(['--kit']).error).toMatch(/^usage:/)
    expect(parseArgs(['--other', 'x']).error).toMatch(/^usage:/)
    expect(parseArgs(['--kit', ROOT]).error).toMatch(/inside this repo/)
    expect(parseArgs(['--kit', resolve(ROOT, 'helper')]).error).toMatch(/inside this repo/)
    expect(parseArgs(['--kit', resolve(ROOT, '..', 'no-such-kit-folder')]).error).toMatch(/has no shift-key-small\.svg/)
    expect(parseArgs(['--kit', resolve(ROOT, '..', 'k'), '--chromium', resolve(ROOT, 'no-such-chrome.exe')]).error).toMatch(/there is no/)
  })

  it('exports one icon with --only, needing only the key files it draws', () => {
    expect(parseArgs(['--kit', resolve(ROOT, '..', 'k'), '--only', 'blue']).error).toMatch(/^usage:/)
    expect(parseArgs(['--kit', resolve(ROOT, '..', 'k'), '--only']).error).toMatch(/^usage:/)
    // The key needs the small key only; a light needs both.
    expect(parseArgs(['--kit', resolve(ROOT, '..', 'no-such-kit-folder'), '--only', 'key']).error).toMatch(/has no shift-key-small\.svg/)
    expect(parseArgs(['--kit', resolve(ROOT, '..', 'no-such-kit-folder'), '--only', 'red']).error).toMatch(/has no shift-key-small\.svg/)
  })
})
