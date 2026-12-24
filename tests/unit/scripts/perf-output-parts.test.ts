import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's overrides.
import yaml from 'js-yaml'
import { evalIf, type GhaContext } from '../../helpers/gha-expr'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const parts = require('../../../scripts/perf/output-parts.cjs') as {
  figures: (log: unknown, got: unknown) => Figures
  pieceText: (i: number, kind: string) => string
}

/**
 * scripts/perf/output-parts.cjs (DRAW43): the probe of how many parts one piece of terminal output
 * reaches the app in. Its figures on made-up readings (the run itself needs a Windows console and, for
 * one route, the built session helper), and the CI step that runs it.
 */

type Figures = {
  pieces: number
  parts: number
  partsAPiece: number
  piecesInMoreThanOne: number
  gaps: { under1: number; under4: number; under17: number; over17: number }
  echoFlowMid: number | null
  echoFlowing: number
  echoQuiet: number
  byKind: Record<string, { pieces: number; parts: number }>
}

const MS = 1_000_000n
const t = (msAt: number): bigint => BigInt(Math.round(msAt * 1000)) * 1000n
const p = (msAt: number, text: string) => ({ t: t(msAt), bytes: text.length, text })

describe('output-parts: a piece and its parts', () => {
  // The flow runs from 0 to 4000 ms; its first and last second are left out.
  const log = {
    began: '0',
    ended: String(4000n * MS),
    pieces: [
      [0, String(t(500)), 'tool'],
      [1, String(t(1500)), 'text'],
      [2, String(t(2000)), 'spinner'],
      [3, String(t(2500)), 'text'],
      [4, String(t(3500)), 'spinner'],
    ],
    keys: [],
  }
  const got = {
    parts: [
      p(400, 'the screen before the flow'),
      p(501, 'left out: the first second'),
      p(1501, '\x1b[?25ltext\x1b[?25h'),
      p(1501.02, '\n'),
      p(2001, '\x1b[?25lspinner\x1b[?25h'),
      // An echo on its own belongs to no piece; one drawn with other output does.
      p(2016, '\x1b[?25l\x1b[H<k0001>\x1b[K\x1b[30;1H\x1b[?25h'),
      p(2501, '\x1b[?25ltext <k0001>\x1b[?25h'),
      p(2516, '\n'),
      p(3600, 'left out: the last second'),
    ],
    keys: [
      { n: 1, t: t(2000.5) },
      { n: 2, t: t(4600) },
    ],
  }
  const f = parts.figures(log, got)

  it('counts the parts of each piece written inside the span, the echo-only part in none', () => {
    expect(f.pieces).toBe(3)
    expect(f.parts).toBe(5)
    expect(f.partsAPiece).toBeCloseTo(5 / 3)
    expect(f.piecesInMoreThanOne).toBeCloseTo(2 / 3)
    expect(f.byKind).toEqual({ text: { pieces: 2, parts: 4 }, spinner: { pieces: 1, parts: 1 } })
  })

  it('counts how far apart the parts of one piece are', () => {
    expect(f.gaps).toEqual({ under1: 1, under4: 0, under17: 1, over17: 0 })
  })

  it('times a key to the first part that shows its echo, flowing and quiet apart; a key never echoed is not counted', () => {
    expect(f.echoFlowing).toBe(1)
    expect(f.echoFlowMid).toBeCloseTo(15.5)
    expect(f.echoQuiet).toBe(0)
  })

  it('a piece is one write that ends as the stand-in CLI ends it: a line feed for text and tool, none for a status line', () => {
    expect(parts.pieceText(3, 'text').endsWith('\n')).toBe(true)
    expect(parts.pieceText(30, 'tool').endsWith('\n')).toBe(true)
    expect(parts.pieceText(1, 'spinner').endsWith('\r')).toBe(true)
  })
})

describe('ci.yml: the probe runs in the Helper job, on a dispatch and on windows-2025 alone', () => {
  const ci = yaml.load(readFileSync(resolve(__dirname, '../../../.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n')) as {
    jobs: Record<string, { steps: Array<{ name?: string; if?: unknown; run?: string }> }>
  }
  const step = ci.jobs.helper.steps.find((s) => s.name === 'Measure the parts of a piece of output')!
  const ctx = (event: string, os: string, helper = 'true'): GhaContext => ({
    github: { event_name: event },
    runner: { os: os.startsWith('windows') ? 'Windows' : 'Linux' },
    matrix: { os },
    steps: { scope: { outputs: { helper } }, lock: { outputs: { present: 'true' } } },
  })

  it('runs the probe against the helper this leg built', () => {
    expect(step, 'no probe step').toBeDefined()
    expect(step.run).toContain('node scripts/perf/output-parts.cjs')
    expect(step.run).toContain('--helper helper/target/release/aicc-helper.exe')
    const names = ci.jobs.helper.steps.map((s) => s.name)
    expect(names.indexOf('Measure the parts of a piece of output')).toBeGreaterThan(names.indexOf('Build the Windows release binaries'))
  })

  it('never on a pull request, a push, another leg or a change that left the helper alone', () => {
    expect(evalIf(step.if, ctx('workflow_dispatch', 'windows-2025'))).toBe(true)
    for (const [event, os, helper] of [['pull_request', 'windows-2025', 'true'], ['push', 'windows-2025', 'true'], ['workflow_dispatch', 'windows-11-arm', 'true'], ['workflow_dispatch', 'ubuntu-latest', 'true'], ['workflow_dispatch', 'windows-2025', 'false']]) {
      expect(evalIf(step.if, ctx(event, os, helper)), `${event} ${os} ${helper}`).toBe(false)
    }
  })
})
