// Preload (node -r) for the guide's stand-in run over pipes: its standard output
// reads as a console whose rows the test sets, and a resize is told only when
// the test says so (Node tells none for a change it did not see).
'use strict'

const size = { columns: Number(process.env.STAND_IN_COLUMNS), rows: Number(process.env.STAND_IN_ROWS) }
Object.defineProperty(process, 'platform', { value: process.env.STAND_IN_PLATFORM })
process.stdout.isTTY = true
for (const key of ['columns', 'rows']) Object.defineProperty(process.stdout, key, { get: () => size[key] })
process.on('message', ({ rows, told }) => {
  size.rows = rows
  if (told) process.stdout.emit('resize')
})
