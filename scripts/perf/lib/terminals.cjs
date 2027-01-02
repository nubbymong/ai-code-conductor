// Performance harness: the terminals part (scripts/perf, see README.md, "Plain terminals"): what plain
// local terminals cost at rest, whether the session helper holds them or the app runs them itself.
// Pure: run-matrix.cjs plans and proves its runs with it, report.cjs reads them with it.
'use strict'

const A = require('./aggregate.cjs')

/** Each terminal's first command, typed by the app itself. It prints PRINTED, which the typed line does not hold. */
const COMMAND = '1..3 | ForEach-Object { "CCCPERF-$(40 + $_)" }'
const PRINTED = 'CCCPERF-43'
/** 12 and then 25 terminals, each left two minutes to settle and then read for three. */
const DEFAULTS = Object.freeze({ n: '12,25', settle: 120, window: 180, modeSettle: 0, profileAt: 'none', abAt: 'none', ablate: 'none', load: 'off', focusAt: 'none', fillAt: 'none', starts: 0, hooksAt: 'none' })
const planRun = (o, n) => ({ id: `terminals-n${n}`, kind: 'terminals', n, off: 'none', phases: [{ tag: `n${n}-rest`, mode: 'idle', settle: o.settle, window: o.window, profile: 0, ab: 0 }] })

/** The parts of the table: the whole, and by themselves the roles (lib/classify-process.cjs) each of the others adds up. */
const GROUPS = Object.freeze({
  whole: ['The whole', () => true],
  app: ["The app's own processes", (r) => /^(main|renderer|renderer-other|gpu|network|utility.*|crashpad|vision-chrome)$/.test(r)],
  helper: ['The session helper and its holders', (r) => /^helper(-hold)?$/.test(r)],
  shells: ['The shells', (r) => r === 'shell'],
  hosts: ['The console hosts', (r) => r === 'pty-host'],
})
const FIGURES = Object.freeze([['mb', 'private MB', 1], ['processes', 'processes', 0], ['cpu', 'processor %', 2]])
const NOT_COUNTED = /^(defender|wmi|harness)$/
const NOTE = "Counted: every process of the app, of the session helper with its holders, and every shell, console host and program in the terminals; not the harness, Defender or WMI. Private MB is private bytes, processor % is of one core from the cycle counts, processes is the fewest in any sample. A reading is one run's samples at rest; each build's two come from one runner, in turn, after one pass of 12 terminals that is not counted. A figure marked w is from Windows' own time, which can read low or high."

/** One run's window: each part's memory, processes and processor, and what keeps the run from being a figure for n terminals.
 *  roleOf: report.cjs roleFunction (null for a process that is not this run's). */
function reading(parsed, roleOf, { from, to }, cyclesPerSec, n) {
  const sum = (key, takes) => A.summarizeByRole(parsed.rows, { from, to, cyclesPerSec, roleOf: (row) => (takes(row, roleOf(row)) ? key : null) })[0]
  const figures = {}
  for (const [key, [, has]] of Object.entries(GROUPS)) {
    const s = sum(key, (row, role) => !!role && !NOT_COUNTED.test(role) && has(role))
    figures[key] = { mb: s ? s.privateMb : 0, processes: s ? s.minConcurrent : 0, cpu: s ? s.cpuMean || 0 : 0, cpuSource: s ? s.cpuSource : null }
  }
  const problems = []
  const shells = sum('ps', (row, role) => !!role && /^(powershell|pwsh)\.exe$/i.test(row.name))
  if (!shells || shells.minConcurrent < n) problems.push(`only ${shells ? shells.minConcurrent : 0} of ${n} shells ran through the window`)
  if (sum('untold', (row, role) => /^aicc-helper(\.exe)?$/i.test(row.name) && (!role || role === 'harness' || !row.cmd))) problems.push('a session helper process could not be told from another')
  return { n, figures, problems }
}

/** A build's readings of one figure and their middle. A run with a problem or an error gives none. */
function cell(runs, { key, figure, digits }) {
  const read = runs.filter((t) => t.figures && !t.problems.length && !t.errors.length).map((t) => t.figures[key])
  if (!read.length) return 'no figure'
  // A processor figure that is not wholly from the cycle counts is marked, and so is a middle it is part of.
  const mark = (f) => (figure === 'cpu' && f.cpuSource && f.cpuSource !== 'cycles' ? A.MARK.windows : '')
  const list = read.map((f) => A.fixed(f[figure], digits) + mark(f)).join(', ')
  return read.length > 1 ? `${list} (middle ${A.fixed(A.mean(read.map((f) => f[figure])), digits)}${read.some(mark) ? A.MARK.windows : ''})` : `${list} (one reading)`
}

/** The tables, one for each number of terminals, the builds side by side, and why a reading is missing; [] when no build ran the part. */
function render(builds) {
  const runs = (b) => b.terminals || []
  const ns = [...new Set(builds.flatMap((b) => runs(b).map((t) => t.n)))].sort((x, y) => x - y)
  if (!ns.length) return []
  const rows = Object.entries(GROUPS).flatMap(([key, [label]]) => FIGURES.map(([figure, word, digits]) => ({ key, figure, digits, label: `${label}, ${word}` })))
  const md = ['', '## Plain terminals at rest']
  for (const n of ns) {
    const of = (b) => runs(b).filter((t) => t.n === n)
    md.push('', `### ${n} terminals`, '', A.markdownTable([{ label: 'Figure', align: 'left', get: (r) => r.label }, ...builds.map((b) => ({ label: b.label, get: (r) => cell(of(b), r) }))], rows))
    for (const b of builds) for (const t of of(b)) {
      const why = [...t.problems, ...t.errors]
      if (why.length) md.push('', `${b.label}, ${n} terminals, no figure from one reading: ${why.join('; ')}.`)
    }
  }
  md.push('', NOTE)
  return md
}

module.exports = { COMMAND, PRINTED, DEFAULTS, planRun, reading, render }
