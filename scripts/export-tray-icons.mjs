#!/usr/bin/env node
// The helper tray's four icons (2.1.3-beta.37, lane TRAY37): helper/assets/tray/
// grey.ico, green.ico, amber.ico and red.ico, which helper/src/tray.rs embeds
// with include_bytes! (nothing is drawn or composited at run time).
//
// Each ICO holds seven PNG frames, 16, 20, 24, 32, 40, 48 and 64 px square, so
// Windows has a frame at every notification-area size from 100% to 400%
// scaling. A frame is the key from the brand kit with its status shape at the
// lower right:
//   grey   the key in grey, and a dash        (the tray has no first reading yet)
//   green  a circle with a tick               (the app runs and answers)
//   amber  a triangle                         (sessions held and the app closed,
//                                              or the app not answering, with
//                                              or without a session held)
//   red    a rounded square with a "!"        (the first held session ends
//                                              within 5 minutes)
// (the states from 2.1.3-beta.38, on the keepers' 30-minute clock; the icons
// themselves did not change)
// The key is the kit's shift-key-small.svg up to 24 px (at 16 px and below its
// own media query shows the bare mark) and shift-key.svg from 32 px up.
//
// A fifth, key.ico (2.1.3-beta.38, RECP3), is the notice's title-bar icon
// (helper/src/notice.rs KEY_ICON): the key alone, with no status shape and
// no grey, drawn from shift-key-small.svg at every size, as the approved
// notice (helper tray v1) shows it in its title bar. The tray's light does
// not reach the notice's title bar.
//
// It renders with Playwright's headless Chromium (playwright-core, already a dev
// dependency; its browser from the usual Playwright folder, or the Chromium
// --chromium names when that folder holds another build): each frame is one
// page of exactly that many CSS pixels at a device scale of 1, shot with a
// transparent background. The kit is read, never written: it is named on the
// command line and only its two SVG files are opened.
//
// Usage:
//   node scripts/export-tray-icons.mjs --kit <kit folder> [--chromium <chrome.exe>] [--only <icon>]
//
// The kit folder is the one holding shift-key-small.svg and shift-key.svg.
// --only exports one icon (grey, green, amber, red or key) and leaves the
// others as they are; key needs only shift-key-small.svg. The
// ICO layout (readIco, packIco) and the badge drawing are exported for
// tests/unit/scripts/export-tray-icons.test.ts, which checks the committed
// files; the test never starts a browser.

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
/** Every icon written, each to <name>.ico: the lights, then the key. */
export const ICONS = [...LIGHTS, KEY]
/** The largest frame drawn from shift-key-small.svg; larger ones use shift-key.svg. */
export const SMALL_UP_TO = 24
/** Where the ICOs go, from the repo root. */
export const OUT_DIR = 'helper/assets/tray'
/** The status shape's side, as a share of the frame's. */
export const BADGE_SHARE = 0.56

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
 * The status shape of `light`, as an SVG of a 100-unit square. Each shape has
 * a dark rim, so it reads on a light taskbar and on a dark one, and each light
 * has its own shape, so the state never rests on colour alone.
 * @param {string} light
 */
export function badgeSvg(light) {
  const rim = '#0b1220'
  const body = {
    grey: `<rect x="8" y="34" width="84" height="32" rx="16" fill="#a3a9b7" stroke="${rim}" stroke-width="9"/>`,
    green: `<circle cx="50" cy="50" r="43" fill="#2fb36b" stroke="${rim}" stroke-width="9"/><path d="M29 51l14 14 29-30" fill="none" stroke="#ffffff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`,
    amber: `<path d="M50 9L94 88H6Z" fill="#f2a516" stroke="${rim}" stroke-width="9" stroke-linejoin="round"/>`,
    red: `<rect x="7" y="7" width="86" height="86" rx="20" fill="#e5484d" stroke="${rim}" stroke-width="9"/><rect x="43" y="22" width="14" height="36" rx="7" fill="#ffffff"/><circle cx="50" cy="74" r="8" fill="#ffffff"/>`,
  }[light]
  if (!body) throw new Error(`no light ${light}`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`
}

/** Which kit file draws the key at `size`, for `icon`: the notice's key is
 *  the small one at every size, as its title bar shows it. */
export function keyFile(size, icon) {
  return icon === KEY || size <= SMALL_UP_TO ? 'shift-key-small.svg' : 'shift-key.svg'
}

/**
 * The page one frame is shot from: the key filling the square, the status
 * shape over its lower right (none for the notice's key), on nothing (the
 * shot keeps the transparency).
 * @param {string} keySvg the kit file's text
 * @param {string} light a light, or KEY
 * @param {number} size
 */
export function framePage(keySvg, light, size) {
  const badge = Math.round(size * BADGE_SHARE)
  const key = `data:image/svg+xml;base64,${Buffer.from(keySvg, 'utf8').toString('base64')}`
  const grey = light === 'grey' ? 'filter:grayscale(1);' : ''
  const shape = light === KEY ? '' : `<img id="b" src="data:image/svg+xml;base64,${Buffer.from(badgeSvg(light), 'utf8').toString('base64')}" width="${badge}" height="${badge}" alt="">`
  return `<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}#f{position:relative;width:${size}px;height:${size}px}#k{position:absolute;left:0;top:0;width:${size}px;height:${size}px;${grey}}#b{position:absolute;right:0;bottom:0;width:${badge}px;height:${badge}px}</style></head><body><div id="f"><img id="k" src="${key}" width="${size}" height="${size}" alt="">${shape}</div></body></html>`
}

/** The kit files `icon` is drawn from, at every size. */
function kitFiles(icon) {
  return [...new Set(SIZES.map((size) => keyFile(size, icon)))]
}

/** Render every frame of each icon (all, or `only`) from the kit and write its ICO. */
async function exportIcons(kit, executablePath, only) {
  const { chromium } = await import('playwright-core')
  const icons = only ? [only] : ICONS
  const keys = new Map([...new Set(icons.flatMap(kitFiles))].map((f) => [f, readFileSync(path.join(kit, f), 'utf8')]))
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) })
  const out = path.join(ROOT, OUT_DIR)
  mkdirSync(out, { recursive: true })
  try {
    for (const light of icons) {
      const frames = []
      for (const size of SIZES) {
        const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
        try {
          await page.setContent(framePage(keys.get(keyFile(size, light)), light, size))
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

const USAGE = 'usage: node scripts/export-tray-icons.mjs --kit <kit folder> [--chromium <chrome.exe>] [--only <icon>]'

/**
 * The kit folder `--kit` names, the Chromium `--chromium` names (none:
 * Playwright's own) and the one icon `--only` names (none: every icon), or
 * an error. The kit is outside the repo only: the script writes into the
 * repo, and the kit must stay as it is. It must hold the key files the icons
 * to export are drawn from.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const opts = new Map()
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]]
    if (!['--kit', '--chromium', '--only'].includes(name) || !value || opts.has(name)) return { error: USAGE }
    opts.set(name, value)
  }
  if (!opts.has('--kit')) return { error: USAGE }
  const only = opts.get('--only')
  if (only !== undefined && !ICONS.includes(only)) return { error: USAGE }
  const chromium = opts.has('--chromium') ? path.resolve(opts.get('--chromium')) : undefined
  if (chromium && !existsSync(chromium)) return { error: `there is no ${chromium}` }
  const kit = path.resolve(opts.get('--kit'))
  const rel = path.relative(ROOT, kit)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return { error: 'the kit folder is inside this repo; name the brand kit itself' }
  for (const f of [...new Set((only ? [only] : ICONS).flatMap(kitFiles))]) if (!existsSync(path.join(kit, f))) return { error: `the kit folder has no ${f}` }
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
