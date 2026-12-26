// What the guide's tools ask GitHub, through one function (askGitHub) that the
// tests answer in its place, and the packs of a run's artifact or of a
// release's file, which are zips. A zip is read by its directory, and a file of
// it is inflated only when asked for and never past the size the directory
// gives it.
'use strict'

const { execFileSync } = require('child_process')
const zlib = require('zlib')

const REPOSITORY = 'nubbymong/ai-code-conductor'
/** More than any zip of packs may be: the packs are at most 30 MB in all. */
const MOST = 128 * 1024 * 1024
const ARTIFACT = 'guide-packs'
/** The release's file that keeps the packs after a run's files are gone. */
const releaseFile = (version) => `guide-pictures-${version}.zip`

/** One answer of GitHub's REST API about this repository, with the gh program:
 *  the parsed JSON, the bytes of a download (`raw`), or null where there is
 *  nothing (not found, or gone). `run` starts the program; the tests give their
 *  own. */
function askGitHub(pathname, { raw = false, accept, run = execFileSync } = {}) {
  const args = ['api', `repos/${REPOSITORY}/${pathname}`, ...(accept ? ['-H', `Accept: ${accept}`] : [])]
  let out
  try {
    out = run('gh', args, { maxBuffer: MOST, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    const said = String(e.stderr || '')
    if (/HTTP (404|410)\b/.test(said)) return null
    throw new Error(`GitHub did not answer about ${pathname}: ${said.trim().split('\n')[0] || e.message}`)
  }
  return raw ? out : JSON.parse(out.toString('utf8'))
}

/** The run's zip of packs, or null where it is gone. */
function runPacks(ask, run) {
  const list = ask(`actions/runs/${run}/artifacts?per_page=100`)
  const artifact = list && (list.artifacts || []).find((a) => a.name === ARTIFACT && !a.expired)
  if (!artifact) return null
  if (artifact.size_in_bytes > MOST) throw new Error(`the run's ${ARTIFACT} is too large`)
  return ask(`actions/artifacts/${artifact.id}/zip`, { raw: true })
}

/** The release's zip of packs, or null where there is none. */
function releasePacks(ask, version) {
  const release = ask(`releases/tags/v${version}`)
  const asset = release && (release.assets || []).find((a) => a.name === releaseFile(version))
  if (!asset) return null
  if (asset.size > MOST) throw new Error(`the release's ${asset.name} is too large`)
  return ask(`releases/assets/${asset.id}`, { raw: true, accept: 'application/octet-stream' })
}

/** The files of a zip, by its directory: { name, size, read() }. */
function zipEntries(data) {
  const bad = () => new Error('the download is not a zip that can be read')
  let end = -1
  for (let i = data.length - 22; i >= 0 && i >= data.length - 22 - 0xffff; i--) {
    if (data.readUInt32LE(i) === 0x06054b50) { end = i; break }
  }
  if (end < 0) throw bad()
  const count = data.readUInt16LE(end + 10)
  let at = data.readUInt32LE(end + 16)
  if (count === 0xffff || at === 0xffffffff) throw bad()
  const entries = []
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw bad()
    const flags = data.readUInt16LE(at + 8)
    const method = data.readUInt16LE(at + 10)
    const packed = data.readUInt32LE(at + 20)
    const size = data.readUInt32LE(at + 24)
    const nameLength = data.readUInt16LE(at + 28)
    const local = data.readUInt32LE(at + 42)
    const name = data.toString('utf8', at + 46, at + 46 + nameLength)
    const read = () => {
      if (flags & 1 || (method !== 0 && method !== 8) || local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) throw bad()
      const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
      if (start + packed > data.length) throw bad()
      const bytes = data.subarray(start, start + packed)
      const out = method === 0 ? bytes : zlib.inflateRawSync(bytes, { maxOutputLength: size || 1 })
      if (out.length !== size) throw new Error('it is not of the size its zip says')
      return out
    }
    entries.push({ name, size, read })
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
  return entries
}

/** A zip of these files ([name, bytes]) kept as they are: packs are pictures, which do not pack smaller. */
function storedZip(files) {
  const parts = []
  const directory = []
  let at = 0
  for (const [name, data] of files) {
    const n = Buffer.from(name)
    // The fields of a file's two headers: version 2.0, stored, its checksum and twice its length.
    const header = (bytes, signature, fields) => {
      bytes.writeUInt32LE(signature, 0)
      for (const [offset, value] of fields) bytes.writeUInt16LE(value, offset)
      return bytes
    }
    const crc = zlib.crc32(data)
    const local = header(Buffer.alloc(30), 0x04034b50, [[4, 20], [26, n.length]])
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    const entry = header(Buffer.alloc(46), 0x02014b50, [[4, 20], [6, 20], [28, n.length]])
    entry.writeUInt32LE(crc, 16)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt32LE(at, 42)
    parts.push(local, n, data)
    directory.push(entry, n)
    at += local.length + n.length + data.length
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

module.exports = { REPOSITORY, ARTIFACT, releaseFile, askGitHub, runPacks, releasePacks, zipEntries, storedZip }
