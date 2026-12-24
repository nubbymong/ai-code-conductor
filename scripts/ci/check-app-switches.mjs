// Reads a packaged program's switches back (Electron's fuses), 2.1.3-beta.43,
// lane WEBS43: the built-in browser keeps its sign-ins encrypted with this
// computer's own key store, which the cookie encryption switch turns on
// (package.json build.electronFuses). Each packaged program must have that
// switch on and every other switch as in the program Electron ships.
//
//   node scripts/ci/check-app-switches.mjs --stock <Electron's program> <packaged program> [<packaged program> ...]
//
// A macOS app is named by its .app folder. Exit 0: every program passes.
// Exit 1: one does not, or cannot be read; each problem is printed.
// Exit 2: the arguments are not these.
import { createRequire } from 'node:module'
import { isEntryPoint } from '../check-pe-imports.mjs'

const { getCurrentFuseWire, FuseV1Options } = createRequire(import.meta.url)('@electron/fuses')

const ON = 49
const OFF = 48
const stateName = (s) => (s === ON ? 'on' : s === OFF ? 'off' : `state ${s}`)
const switchName = (i) => (FuseV1Options[i] ? `the switch ${FuseV1Options[i]}` : `the switch number ${i}`)

/** A program's switches, in the order of its wire. Throws when it holds none. */
export async function readWire(program) {
  const wire = await getCurrentFuseWire(program)
  const states = []
  for (let i = 0; wire[i] !== undefined; i++) states.push(wire[i])
  return { version: wire.version, states }
}

/** Why `built` is not the stock program with cookie encryption turned on; empty when it is. */
export function wireProblems(stock, built) {
  if (built.version !== stock.version) return [`its switches are of version ${built.version}, the program as Electron ships it has version ${stock.version}`]
  if (built.states.length !== stock.states.length) return [`it has ${built.states.length} switches, the program as Electron ships it has ${stock.states.length}`]
  const problems = []
  const encryption = FuseV1Options.EnableCookieEncryption
  if (built.states[encryption] !== ON) problems.push('cookie encryption is not on')
  built.states.forEach((state, i) => {
    if (i !== encryption && state !== stock.states[i]) problems.push(`${switchName(i)} moved from ${stateName(stock.states[i])} to ${stateName(state)}`)
  })
  return problems
}

export async function main(argv, say) {
  const [flag, stockPath, ...programs] = argv
  if (flag !== '--stock' || !stockPath || programs.length === 0) {
    say('usage: node scripts/ci/check-app-switches.mjs --stock <program as Electron ships it> <packaged program> [...]')
    return 2
  }
  let stock
  try {
    stock = await readWire(stockPath)
  } catch (err) {
    say(`${stockPath}: its switches could not be read (${err?.code ?? err?.message ?? err})`)
    return 1
  }
  // The control: the program as Electron ships it must itself be refused, or a pass below says nothing.
  if (wireProblems(stock, stock).length === 0) {
    say(`${stockPath}: it passes as Electron ships it, so this check proves nothing`)
    return 1
  }
  let failed = false
  for (const program of programs) {
    try {
      const built = await readWire(program)
      const problems = wireProblems(stock, built)
      say(`${program}: ${problems.length === 0 ? `cookie encryption on, the other ${built.states.length - 1} switches as Electron ships them` : problems.join('; ')}`)
      if (problems.length > 0) failed = true
    } catch (err) {
      say(`${program}: its switches could not be read (${err?.code ?? err?.message ?? err})`)
      failed = true
    }
  }
  return failed ? 1 : 0
}

if (isEntryPoint(process.argv[1], import.meta.url)) {
  process.exit(await main(process.argv.slice(2), (line) => console.log(line)))
}
