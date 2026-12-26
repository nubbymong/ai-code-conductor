// The Services walk pictures a quiet app. The recording machine draws without a
// graphics card, so the app there reads many times what it does on a person's
// computer, and can count a stall or a freeze of its own. In the main process,
// for the recorder alone, with nothing of the product changed, two things are
// given:
// - the CPU and memory of the app's own processes are sample figures, where the
//   app reads its processes (Electron's app.getAppMetrics);
// - what the window reads of the services, asked or pushed, holds no stall, no
//   freeze, no hang, no terminal out of step, and nothing under This week.
// The sessions' and the helper's figures, and the services' event counts, times,
// process ids and ports, are the recording machine's own.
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

/** A picture of the services with the recording machine's own troubles left out. */
function quiet(snap) {
  const { week, freezes, hang, outOfStep, ...rest } = snap
  return { ...rest, services: snap.services.map((s) => ({ ...s, mainLoopStallsLastMin: 0, childLoopStallsLastMin: 0 })), weekTotal: { times: 0, ms: 0 } }
}

/** In the main process: from now on the picture the window asks for, and every
 *  one pushed to it, is the quiet one. Says 'given', or why not. */
async function quietServices(ipcMain, BrowserWindow, quietOf) {
  const table = ipcMain && ipcMain._invokeHandlers
  const asked = table && table.get('serviceHealth:get')
  if (typeof asked !== 'function') return 'there is no handler of serviceHealth:get'
  const first = await asked({})
  if (!first || !Array.isArray(first.services)) return 'serviceHealth:get gave no picture of the services'
  table.set('serviceHealth:get', async (event, ...args) => quietOf(await asked(event, ...args)))
  for (const window of BrowserWindow.getAllWindows()) {
    const contents = window.webContents
    const send = contents.send.bind(contents)
    contents.send = (channel, ...args) => send(channel, ...(channel === 'serviceHealth:update' && args[0] && args[0].services ? [quietOf(args[0])] : args))
    // At once: the window may hold a picture it read before this.
    send('serviceHealth:update', quietOf(first))
  }
  return 'given'
}

/** What the main process runs: the sample figures and the quiet picture, from now on. */
const body = () => [
  "const { app, ipcMain, BrowserWindow } = require('electron')",
  'const real = app.getAppMetrics.bind(app)',
  'const began = Date.now()',
  `const sampled = ${sampled}`,
  `const shares = ${JSON.stringify(SHARES)}`,
  'app.getAppMetrics = () => sampled(real(), (Date.now() - began) / 1000, shares)',
  `const quiet = ${quiet}`,
  `const quietServices = ${quietServices}`,
  'return quietServices(ipcMain, BrowserWindow, quiet)',
].join('\n')

module.exports = async function running({ main }) {
  const said = await main(body())
  if (said !== 'given') throw new Error(`the sample figures were not given: ${String(said)}`)
}
module.exports.SHARES = SHARES
module.exports.sampled = sampled
module.exports.body = body
