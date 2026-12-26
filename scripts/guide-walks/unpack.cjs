// Lays a pack (pack.py) out for the build: its pictures as plain files, and one
// small text that says what lies where. A name that leaves its folder, a file
// that is not a pack, or a pack recorded from another walk than the tree's
// (lib/walk-hash.cjs) is refused before anything is written.
//
//   node unpack.cjs <pack> [<pack> ...] --pictures <folder> --text <folder>
'use strict'

const fs = require('fs')
const path = require('path')
const { walkMismatch } = require('./lib/walk-hash.cjs')

const MAGIC = 'AICCGPK1'
const PICTURE = /^[0-9a-f]{20}\.avif$/
const FEATURE = /^[a-z0-9-]+$/
const THEMES = ['dark', 'light']

/** A pack's header and pictures, checked whole. */
function readPack(data) {
  if (data.length < 12 || data.toString('latin1', 0, 8) !== MAGIC) throw new Error('not a guide pack')
  const length = data.readUInt32LE(8)
  if (length > data.length - 12) throw new Error('the pack is cut short')
  const header = JSON.parse(data.toString('utf8', 12, 12 + length))
  if (header.v !== 1) throw new Error(`a pack of version ${header.v}`)
  if (!FEATURE.test(header.feature) || !THEMES.includes(header.theme)) throw new Error(`no pack is called ${header.feature} ${header.theme}`)
  const pictures = new Map()
  let at = 12 + length
  for (const image of header.images) {
    if (!PICTURE.test(image.name)) throw new Error(`"${image.name}" is not a picture's name`)
    if (!Number.isInteger(image.bytes) || image.bytes < 1 || at + image.bytes > data.length) throw new Error('the pack is cut short')
    pictures.set(image.name, data.subarray(at, at + image.bytes))
    at += image.bytes
  }
  if (at !== data.length) throw new Error('the pack holds more than it names')
  return { header, pictures }
}

/** The path of `name` in `folder`, which it may not leave. */
function within(folder, name) {
  const file = path.resolve(folder, name)
  if (path.dirname(file) !== path.resolve(folder)) throw new Error(`"${name}" leaves ${folder}`)
  return file
}

/** A pack read and held to its walk (`walks`: the tree's own where none is given). */
function readForBuild(data, walks) {
  const pack = readPack(data)
  const wrong = walkMismatch(pack.header, walks)
  if (wrong) throw new Error(wrong)
  return pack
}

/** Writes one pack's pictures and its text; how many pictures. */
function unpack(data, { pictures, text, walks }) {
  const pack = readForBuild(data, walks)
  const files = [...pack.pictures].map(([name, bytes]) => [within(pictures, name), bytes])
  const small = within(text, `${pack.header.feature}-${pack.header.theme}.json`)
  fs.mkdirSync(pictures, { recursive: true })
  fs.mkdirSync(text, { recursive: true })
  for (const [file, bytes] of files) fs.writeFileSync(file, bytes)
  fs.writeFileSync(small, `${JSON.stringify(pack.header)}\n`)
  return files.length
}

module.exports = { readPack, readForBuild, unpack }

if (require.main === module) {
  const argv = process.argv.slice(2)
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : undefined }
  const pictures = opt('--pictures')
  const text = opt('--text')
  if (!argv.length || !pictures || !text) {
    console.error('usage: node unpack.cjs <pack> [<pack> ...] --pictures <folder> --text <folder>')
    process.exit(64)
  }
  // Every pack is checked before the first is written.
  const packs = argv.map((file) => [file, fs.readFileSync(file)])
  for (const [, data] of packs) readForBuild(data)
  for (const [file, data] of packs) console.log(`${path.basename(file)}: ${unpack(data, { pictures, text })} pictures`)
}
