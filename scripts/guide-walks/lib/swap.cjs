// The one change a stand-in makes to the stage's own copy of a sample CLI
// (../stand-in): at one place, or not at all.
'use strict'

/** `text` with `from` replaced by `to`, which has to be there exactly once. */
function swap(text, from, to, what) {
  const parts = text.split(from)
  if (parts.length !== 2) throw new Error(`the sample CLI does not read as expected: ${what}`)
  return parts.join(to)
}

module.exports = { swap }
