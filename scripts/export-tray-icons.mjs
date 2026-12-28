#!/usr/bin/env node
// The helper tray's four icons (2.1.3-beta.37, lane TRAY37; flat from 2.2.0):
// helper/assets/tray/grey.ico, green.ico, amber.ico and red.ico, which
// helper/src/tray.rs embeds with include_bytes! (nothing is drawn or composited
// at run time).
//
// Each ICO holds seven PNG frames, 16, 20, 24, 32, 40, 48 and 64 px square: the
// notification area's size at 100, 125, 150, 200, 250, 300 and 400% scaling;
// between them the next larger frame is scaled down (tray.rs pick). A frame is one flat drawing on a 256 grid (traySvg): a tile with
// round corners, the brand mark on it, and a plain dot at the lower right:
//   grey   the mark in grey, a grey dot   (the tray has no first reading yet)
//   green                                 (the app runs and answers)
//   amber                                 (sessions held and the app closed,
//                                          or the app not answering, with
//                                          or without a session held)
//   red                                   (the first held session ends
//                                          within 5 minutes)
// (the states from 2.1.3-beta.38, on the keepers' 30-minute clock). The dot
// holds no symbol: the icon's tooltip says the state in words
// (helper/src/tray.rs tooltip), so colour is never the only sign. The mark is
// read from the app's own brand drawing (resources/splash/index.html).
//
// A fifth, key.ico (2.1.3-beta.38, RECP3), is the notice's title-bar icon
// (helper/src/notice.rs KEY_ICON): the brand kit's shift-key-small.svg alone at
// every size, as the approved notice (helper tray v1) shows it in its title
// bar. The tray's light does not reach the notice's title bar.
//
// It renders with Playwright's headless Chromium (playwright-core, already a dev
// dependency; its browser from the usual Playwright folder, or the Chromium
// --chromium names when that folder holds another build): each frame is one
// page of exactly that many CSS pixels at a device scale of 1, shot with a
// transparent background, so every size is drawn from the vector itself.
//
// Usage:
//   node scripts/export-tray-icons.mjs [--chromium <chrome.exe>] [--only <light>]
//   node scripts/export-tray-icons.mjs --only key --kit <kit folder> [--chromium <chrome.exe>]
//
// With no --only it writes the four lights. The key alone is drawn from the
// brand kit, which is read, never written: its folder is the one holding
// shift-key-small.svg. The ICO layout (readIco, packIco) and the drawing are
// exported for tests/unit/scripts/export-tray-icons.test.ts, which checks the
// committed files; the test never starts a browser.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Every frame's size, in pixels, smallest first. */
export const SIZES = [16, 20, 24, 32, 40, 48, 64]
/** The four lights, in the order helper/src/tray.rs names them. */
export const LIGHTS = ['grey', 'green', 'amber', 'red']
/** The notice's title-bar icon: the key alone. */
export const KEY = 'key'
/** Every icon it can write, each to <name>.ico: the lights, then the key. */
export const ICONS = [...LIGHTS, KEY]
/** The kit file the key is drawn from. */
export const KEY_FILE = 'shift-key-small.svg'
/** Where the ICOs go, from the repo root. */
export const OUT_DIR = 'helper/assets/tray'
/** The tile and the mark once the tray has a reading; the mark's middle stroke
 *  keeps the brand's own blue. */
export const TILE = '#221F2B'
const MARK = '#D9DBE0'
/** Before the first reading: the tile, and the whole mark. */
export const TILE_GREY = '#222222'
const MARK_GREY = '#BBBBBB'
/** The dot of each light. */
export const DOTS = { grey: '#999999', green: '#29C780', amber: '#FFB828', red: '#FC4858' }

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** The width and height a PNG's IHDR gives, or null when it is not a PNG. */
export function pngSize(png) {
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG_SIGNATURE) || png.toString('latin1', 12, 16) !== 'IHDR') return null
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

/**
 * One ICO of PNG frames: the 6-byte header, one 16-byte entry per frame, then
 * each PNG as it is. A side of 256 is written as 0, as the format asks.
 * @param {{ size: number, png: Buffer }[]} frames
 */
export function packIco(frames) {
  const head = Buffer.alloc(6 + 16 * frames.length)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(frames.length, 4)
  let offset = head.length
  frames.forEach((f, i) => {
    const at = 6 + 16 * i
    const side = f.size >= 256 ? 0 : f.size
    head.writeUInt8(side, at)
    head.writeUInt8(side, at + 1)
    head.writeUInt8(0, at + 2)
    head.writeUInt8(0, at + 3)
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(f.png.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += f.png.length
  })
  return Buffer.concat([head, ...frames.map((f) => f.png)])
}

/**
 * The frames of an ICO, as packIco lays them out: each entry's side and its
 * bytes. Throws on a file that is not an icon or names bytes it does not hold.
 * @param {Buffer} ico
 */
export function readIco(ico) {
  if (ico.length < 6 || ico.readUInt16LE(0) !== 0 || ico.readUInt16LE(2) !== 1) throw new Error('not an icon file')
  const count = ico.readUInt16LE(4)
  if (ico.length < 6 + 16 * count) throw new Error('the icon names more frames than it holds')
  const frames = []
  for (let i = 0; i < count; i++) {
    const at = 6 + 16 * i
    const width = ico.readUInt8(at) || 256
    const height = ico.readUInt8(at + 1) || 256
    const bytes = ico.readUInt32LE(at + 8)
    const offset = ico.readUInt32LE(at + 12)
    if (offset + bytes > ico.length) throw new Error(`frame ${i} runs past the end of the file`)
    frames.push({ width, height, png: ico.subarray(offset, offset + bytes) })
  }
  return frames
}

/**
 * The brand mark, out of the app's own brand drawing: the C and the I, and the
 * A between them with its blue. The word beside it is left out.
 * @param {string} html resources/splash/index.html
 */
export function brandMark(html) {
  const svg = /<script type="text\/x-logo-src" id="logoSrc">([\s\S]*?)<\/script>/.exec(html)?.[1]
  if (!svg) throw new Error('the brand drawing is not in resources/splash/index.html')
  const paths = [...svg.matchAll(/<path d="([^"]+)"[^>]*? fill="(#[0-9A-Fa-f]{6})"/g)]
  const a = paths.find((p) => p[2].toUpperCase() !== '#F4F7FA')
  const light = paths.find((p) => p[2].toUpperCase() === '#F4F7FA')
  if (paths.length !== 2 || !a || !light) throw new Error('the brand drawing has changed: expected one light path and one coloured one')
  // The C and the I start left of the word's first letter.
  const ci = light[1].split(/(?=M )/).map((s) => s.trim()).filter((s) => s !== '' && Number.parseFloat(s.slice(2)) < 265)
  if (ci.length !== 3) throw new Error(`the brand mark has ${ci.length} light parts, not 3`)
  return { light: ci.join(' '), a: a[1].trim(), blue: a[2].toUpperCase() }
}

/**
 * One frame's drawing, on a 256 grid: the tile, the mark, and the dot with a
 * ring of the tile's own colour, which lifts it off the mark.
 * @param {{ light: string, a: string, blue: string }} mark
 * @param {string} light
 * @param {number} size
 */
export function traySvg(mark, light, size) {
  const dot = Object.hasOwn(DOTS, light) ? DOTS[light] : null
  if (!dot) throw new Error(`no light ${light}`)
  const grey = light === 'grey'
  const tile = grey ? TILE_GREY : TILE
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}">`
    + `<rect width="256" height="256" rx="54" fill="${tile}"/>`
    + `<g transform="translate(-38 -36)" fill-rule="evenodd"><path fill="${grey ? MARK_GREY : MARK}" d="${mark.light}"/><path fill="${grey ? MARK_GREY : mark.blue}" d="${mark.a}"/></g>`
    + `<circle cx="202" cy="202" r="43" fill="${dot}" stroke="${tile}" stroke-width="12"/></svg>`
}

/**
 * The page one frame is shot from: `svg` filling the square, on nothing (the
 * shot keeps the transparency).
 * @param {string} svg
 * @param {number} size
 */
export function framePage(svg, size) {
  const src = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`
  return `<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}img{display:block;width:${size}px;height:${size}px}</style></head><body><img src="${src}" alt=""></body></html>`
}

/** Render every frame of each icon (the lights, or `only`) and write its ICO. */
async function exportIcons(kit, executablePath, only) {
  const { chromium } = await import('playwright-core')
  const icons = only ? [only] : LIGHTS
  const key = kit ? readFileSync(path.join(kit, KEY_FILE), 'utf8') : ''
  const mark = only === KEY ? null : brandMark(readFileSync(path.join(ROOT, 'resources', 'splash', 'index.html'), 'utf8'))
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) })
  const out = path.join(ROOT, OUT_DIR)
  mkdirSync(out, { recursive: true })
  try {
    for (const light of icons) {
      const frames = []
      for (const size of SIZES) {
        const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
        try {
          await page.setContent(framePage(light === KEY ? key : traySvg(mark, light, size), size))
          await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0))
          const png = await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })
          const got = pngSize(png)
          if (!got || got.width !== size || got.height !== size) throw new Error(`${light} ${size}px came out ${got ? `${got.width}x${got.height}` : 'as no PNG'}`)
          frames.push({ size, png })
        } finally {
          await page.close()
        }
      }
      const file = path.join(out, `${light}.ico`)
      writeFileSync(file, packIco(frames))
      console.log(`[export-tray-icons] ${path.relative(ROOT, file).split(path.sep).join('/')}: ${frames.length} frames (${SIZES.join(', ')} px)`)
    }
  } finally {
    await browser.close()
  }
}

const USAGE = 'usage: node scripts/export-tray-icons.mjs [--only <icon>] [--chromium <chrome.exe>] [--kit <kit folder>, with --only key]'

/**
 * The one icon `--only` names (none: the four lights), the Chromium
 * `--chromium` names (none: Playwright's own) and, for the key alone, the kit
 * folder `--kit` names, or an error. The kit is outside the repo only: the
 * script writes into the repo, and the kit must stay as it is.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const opts = new Map()
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]]
    if (!['--kit', '--chromium', '--only'].includes(name) || !value || opts.has(name)) return { error: USAGE }
    opts.set(name, value)
  }
  const only = opts.get('--only')
  if (only !== undefined && !ICONS.includes(only)) return { error: USAGE }
  if (opts.has('--kit') !== (only === KEY)) return { error: USAGE }
  const chromium = opts.has('--chromium') ? path.resolve(opts.get('--chromium')) : undefined
  if (chromium && !existsSync(chromium)) return { error: `there is no ${chromium}` }
  if (only !== KEY) return { chromium, only }
  const kit = path.resolve(opts.get('--kit'))
  const rel = path.relative(ROOT, kit)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return { error: 'the kit folder is inside this repo; name the brand kit itself' }
  if (!existsSync(path.join(kit, KEY_FILE))) return { error: `the kit folder has no ${KEY_FILE}` }
  return { kit, chromium, only }
}

/**
 * True when `metaUrl` is the script node was started with (as typed, or after
 * realpath: node makes import.meta.url from the real path), as
 * check-pe-imports.mjs decides it.
 */
function isEntryPoint(argv1, metaUrl) {
  if (typeof argv1 !== 'string' || argv1 === '') return false
  const typed = path.resolve(argv1)
  const self = fileURLToPath(metaUrl)
  if (typed === self) return true
  try {
    return realpathSync(typed) === realpathSync(self)
  } catch {
    return false
  }
}

if (isEntryPoint(process.argv[1], import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  if (args.error) {
    console.error(`[export-tray-icons] ${args.error}`)
    process.exitCode = 2
  } else {
    exportIcons(args.kit, args.chromium, args.only).catch((e) => {
      console.error(`[export-tray-icons] ${e instanceof Error ? e.message : String(e)}`)
      process.exitCode = 1
    })
  }
}
