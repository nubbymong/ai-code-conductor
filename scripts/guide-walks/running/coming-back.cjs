// The update walk shows the page that asks this computer's name, and the app fills it with the computer's own name,
// which on a recording machine is that machine's. In the main process, for the recorder alone, with nothing of the
// product changed, it is given the sample name the rest of the guide shows.
'use strict'

/** The sample computer's name, as the seed gives it (scripts/readme-shots/stage/seed.js). */
const NAME = 'workstation'

/** In the main process: from now on the computer's name asked for is `name`. Says 'given', or why not. */
async function sampleName(ipcMain, name) {
  const table = ipcMain && ipcMain._invokeHandlers
  if (!table || typeof table.get('firstSetup:computerName') !== 'function') return 'there is no handler of firstSetup:computerName'
  table.set('firstSetup:computerName', async () => name)
  return 'given'
}

/** What the main process runs. */
const body = () => [
  "const { ipcMain } = require('electron')",
  `const sampleName = ${sampleName}`,
  `return sampleName(ipcMain, ${JSON.stringify(NAME)})`,
].join('\n')

module.exports = async function running({ main }) {
  const said = await main(body())
  if (said !== 'given') throw new Error(`the sample name of this computer was not given: ${String(said)}`)
}
module.exports.NAME = NAME
module.exports.sampleName = sampleName
module.exports.body = body
