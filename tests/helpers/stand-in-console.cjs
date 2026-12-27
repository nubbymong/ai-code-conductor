// Preload (node -r) for the guide's stand-in run over pipes: its standard output
// reads as a console whose rows the test sets. As Node does for a console, its
// `rows` is the number it was last told of, and the handle under it answers with
// what the console has; a resize is told only when the test says so (Node tells
// none for a change it did not see).
'use strict'

// What the console has, and what Node was last told of it.
const size = { columns: Number(process.env.STAND_IN_COLUMNS), rows: Number(process.env.STAND_IN_ROWS) }
const last = { ...size }
Object.defineProperty(process, 'platform', { value: process.env.STAND_IN_PLATFORM })
process.stdout.isTTY = true
for (const key of ['columns', 'rows']) Object.defineProperty(process.stdout, key, { get: () => last[key] })
process.stdout._handle.getWindowSize = (out) => {
  out[0] = size.columns
  out[1] = size.rows
  return 0
}
process.on('message', ({ rows, told }) => {
  size.rows = rows
  process.send({ rows })
  if (!told) return
  last.rows = rows
  process.stdout.emit('resize')
})
