// A pack is tied to the exact walk file it was recorded from. Two walks can have
// as many steps and say different things, so the number of steps does not tell
// them apart. The value is the SHA-256 of the walk file's text with LF line
// ends: the recorder runs on Windows, where a checkout may write CRLF, and the
// packs are checked on Linux as well.
'use strict'

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const WALKS = path.resolve(__dirname, '..', '..', '..', 'src', 'shared', 'guide', 'walks')

const walkSha256 = (text) => crypto.createHash('sha256').update(String(text).replace(/\r\n/g, '\n'), 'utf8').digest('hex')

/** Why a pack does not belong to the walk of its name in `walks`, or null. The
 *  header's feature is a plain name: unpack.cjs's readPack has checked it. */
function walkMismatch(header, walks = WALKS) {
  const pack = `${header.feature}-${header.theme}`
  let text
  try { text = fs.readFileSync(path.join(walks, `${header.feature}.json`), 'utf8') } catch { return `the pack ${pack} has no walk of its name in this tree` }
  const tree = walkSha256(text)
  const packed = header.walkSha256 || 'none'
  return packed === tree ? null : `the pack ${pack} was recorded from another walk: ${header.feature}.json of this tree is ${tree}, the pack says ${packed}`
}

module.exports = { WALKS, walkSha256, walkMismatch }
