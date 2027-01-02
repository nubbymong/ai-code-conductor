// The test files kept off a developer's own machine (#830).
//
// A suite that plants links, changes ACLs, writes a registry key or starts real
// processes (an installer, a shell, a CLI) carries this header near its top:
//
//   // <MARKER>: <what it does>. [CI] [VM] only -- never run on the owner's machine.
//
// tests/unit/meta/host-quarantine-headers.test.ts makes every such suite carry
// it, and makes each one carry GATE_LINE straight after its header. Two locks
// hold, one inside the other:
//
// - Both vitest configs leave every marked file out of a run that is not on
//   GitHub Actions or a deliberate test-VM run, and say so in one line. A plain
//   `vitest run` on a workstation skips them; one that names a marked file
//   finds no test file.
// - GATE_LINE throws before anything else in the file runs. vitest hoists
//   vi.hoisted above the file's imports and above any later vi.hoisted, so it
//   holds where the configs do not reach: a run started from a subfolder or with
//   --root (no config is loaded), another config, or watch mode after a file
//   gains the header.
//
// The switch is GITHUB_ACTIONS=true (every GitHub-hosted job; there are no
// self-hosted runners) or CCC_HOST_QUARANTINE=run, which a test VM sets on
// purpose. CI=true is not enough: people set it on their own machine to turn
// watch mode off.
//
// MARKER is assembled at runtime, the same way the header test does it, so no
// line of this file reads as a header.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const MARKER = ['HOST', 'QUARANTINE'].join(' ')
/** The header. A byte-order mark may come before it on the first line. */
export const HEADER = new RegExp(`^\\uFEFF?// ${MARKER}: \\S`, 'm')
/** How far into a file the header may sit. */
export const HEAD_CHARS = 4000
/** The line straight after a marked file's header (and the comment lines that continue it). */
export const GATE_LINE =
  "vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') " +
  `throw new Error('${MARKER}: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), ` +
  "never on your own machine. Nothing in it was started.') })"
const CODE_FILE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(p, out) }
    else if (CODE_FILE.test(entry.name)) out.push(p)
  }
  return out
}

/** Whether a file's text carries the header in its first HEAD_CHARS characters. */
export function hasHeader(src) {
  return HEADER.test(src.slice(0, HEAD_CHARS))
}

/** Every file under <root>/tests whose header marks it, as sorted root-relative paths with forward slashes. */
export function quarantinedFiles(root) {
  return walk(join(root, 'tests'), [])
    .filter((abs) => hasHeader(readFileSync(abs, 'utf8')))
    .map((abs) => relative(root, abs).split(sep).join('/'))
    .sort()
}

/** True only on GitHub Actions (GITHUB_ACTIONS=true) or on a test VM run that asks for it (CCC_HOST_QUARANTINE=run). */
export function quarantineRuns(env) {
  return env.GITHUB_ACTIONS === 'true' || env.CCC_HOST_QUARANTINE === 'run'
}

/**
 * The paths a vitest config adds to test.exclude: none where marked files may
 * run, otherwise every marked file, with one line on stderr saying how many
 * are marked and where they do run.
 */
export function quarantineExclude(root, env, say = (line) => process.stderr.write(`${line}\n`)) {
  if (quarantineRuns(env)) return []
  const files = quarantinedFiles(root)
  say(`${MARKER}: the ${files.length} test files marked with it are left out of this run. ` +
    'They run on GitHub Actions, and on a test VM with CCC_HOST_QUARANTINE=run; never on your own machine.')
  return files
}
