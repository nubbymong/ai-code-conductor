// The Services walk's figures of the app's own processes are sample figures, as
// every figure in the guide's pictures is. The recording machine draws without
// a graphics card, so the app there reads many times what it does on a
// person's computer. They are given where the app reads its processes
// (Electron's app.getAppMetrics, in the main process), for the recorder alone:
// nothing of the product is changed. The sessions' and the helper's figures are
// the machine's own.
'use strict'

/** By the kind of process the panel groups: percent of one core, and memory in MB. */
const SHARES = { Browser: { cpu: 0.9, mb: 186 }, Tab: { cpu: 1.6, mb: 248 }, GPU: { cpu: 0.7, mb: 132 } }

/** The app's process list with the sample figures in it, `seconds` after they
 *  were given: the first process of each kind carries the kind's figures and
 *  every other one none, so a group's sum is the figure. The CPU is the
 *  seconds used so far, as the app reads it at two moments. */
function sampled(list, seconds, shares) {
  const used = new Set()
  return list.map((m) => {
    const own = !used.has(m.type) && Object.prototype.hasOwnProperty.call(shares, m.type) ? shares[m.type] : { cpu: 0, mb: 0 }
    used.add(m.type)
    return { ...m, cpu: { ...m.cpu, percentCPUUsage: own.cpu, cumulativeCPUUsage: (own.cpu / 100) * seconds }, memory: { ...m.memory, workingSetSize: own.mb * 1024 } }
  })
}

/** What the main process runs: its process list answers with the sample figures from now on. */
const body = () => [
  "const { app } = require('electron')",
  'const real = app.getAppMetrics.bind(app)',
  'const began = Date.now()',
  `const sampled = ${sampled}`,
  `const shares = ${JSON.stringify(SHARES)}`,
  'app.getAppMetrics = () => sampled(real(), (Date.now() - began) / 1000, shares)',
  "return 'given'",
].join('\n')

module.exports = async function running({ main }) {
  const said = await main(body())
  if (said !== 'given') throw new Error(`the sample figures were not given: ${String(said)}`)
}
module.exports.SHARES = SHARES
module.exports.sampled = sampled
module.exports.body = body
