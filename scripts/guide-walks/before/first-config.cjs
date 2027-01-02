// The first config's walk types a new project folder: it is made before the app
// starts, inside the sample projects the seed made (and restore removes).
'use strict'

const fs = require('fs')
const path = require('path')
const { hostedRunnerRefusal } = require('../../perf/lib/guard.cjs')

module.exports = function before({ stage }) {
  const refusal = hostedRunnerRefusal({ platform: process.platform, env: process.env })
  if (refusal) throw new Error(`refusing: ${refusal}`)
  const folder = path.join(stage.DEV, 'web', 'checkout-flow')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, 'package.json'), '{ "name": "checkout-flow", "private": true }\n')
}
