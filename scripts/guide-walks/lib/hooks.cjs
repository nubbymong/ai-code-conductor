// The five hooks a walk may have, so a new walk adds files and changes none:
//   states/<name>.cjs  the sample state of one walk, on top of the seed; runs
//                      after the seed and before the app starts
//   before/<name>.cjs  what must be done on the runner before the app starts
//                      the first time (before/<name>.ps1 is run by PowerShell)
//   running/<name>.cjs what is given to the app once it is up, and again after
//                      a walk starts it anew; it is given { id, theme, env, main },
//                      main running code in the app's main process
//   closed/<name>.cjs  what is done while the app is closed, between the close
//                      and the new start of a walk's `restart`
//   after/<name>.cjs   what is put away once the walk's app has stopped, so the
//                      walks the same recorder takes next do not meet it
// A walk with no such file needs nothing. The hooks before the app starts, the
// one while it is closed and the one after it are given { id, theme, env, stage,
// exe }: stage is the staging's own folders (stage-root.js).
'use strict'

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
const NAME = /^[a-z][a-z-]*$/

const KINDS = ['states', 'before', 'running', 'closed', 'after']

async function run(kind, id, given) {
  if (!KINDS.includes(kind)) throw new Error(`no hook is called ${kind}`)
  if (!NAME.test(id)) return // a walk file of another name (a test's) has no hooks
  const script = path.join(ROOT, kind, `${id}.cjs`)
  if (fs.existsSync(script)) await require(script)(given)
  const shell = path.join(ROOT, kind, `${id}.ps1`)
  if (kind === 'before' && fs.existsSync(shell)) {
    execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', shell], { env: given.env, stdio: 'inherit', timeout: 180000 })
  }
}

module.exports = { run }
