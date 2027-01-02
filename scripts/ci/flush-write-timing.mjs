// How long 50 small flushed writes take in each folder named on the command line,
// printed before the Windows native tests (#839). The tests write their databases
// to TEMP, so a red test can be read beside what the disk under it did just before.
import { closeSync, fsyncSync, mkdtempSync, openSync, rmSync, writeSync } from 'node:fs'
import { join } from 'node:path'

const WRITES = 50
const block = Buffer.alloc(4096, 1)

for (const folder of process.argv.slice(2)) {
  const dir = mkdtempSync(join(folder, 'flush-'))
  try {
    const fd = openSync(join(dir, 'f'), 'w')
    const began = performance.now()
    let longest = 0
    for (let i = 0; i < WRITES; i++) {
      const at = performance.now()
      writeSync(fd, block)
      fsyncSync(fd)
      longest = Math.max(longest, performance.now() - at)
    }
    const total = performance.now() - began
    closeSync(fd)
    console.log(`${WRITES} flushed writes of 4 KiB in ${folder}: ${Math.round(total)} ms, the longest ${Math.round(longest)} ms`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
