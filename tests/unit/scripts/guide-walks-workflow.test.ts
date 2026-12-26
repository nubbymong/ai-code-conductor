/**
 * [host] The uploads of a recording (.github/workflows/guide-walks.yml). The
 * run's pictures are public, so a recording is uploaded after a walk fails but
 * never from a job that was cancelled or ran out of time: what stands in its
 * folder then was not all judged. And the tools of the packing job check
 * themselves there, the one place their wheels are installed.
 *
 * It only reads the workflow.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import yaml from 'js-yaml'

type Step = { name?: string; uses?: string; if?: string; run?: string; with?: { name?: string; path?: string; 'retention-days'?: number } }
const flow = yaml.load(readFileSync(resolve(__dirname, '../../..', '.github/workflows/guide-walks.yml'), 'utf8').replace(/\r\n/g, '\n')) as { jobs: Record<string, { steps: Step[]; 'timeout-minutes'?: number }> }

describe('the uploads of a recording', () => {
  const uploads = Object.entries(flow.jobs).flatMap(([job, j]) => j.steps.filter((s) => s.uses?.startsWith('actions/upload-artifact@') && s.name === 'Upload the recording').map((s) => ({ job, ...s })))

  it('are the two of the jobs that record', () => {
    expect(uploads.map((u) => [u.job, u.with?.path])).toEqual([['record', 'guide-rec'], ['again', 'guide-again']])
  })

  it('happen after a failed walk, and not from a job that was cancelled or ran out of time', () => {
    for (const u of uploads) expect(u.if, u.job).toBe('${{ !cancelled() }}')
  })
})

describe('how long a run keeps its files', () => {
  // The list in git names the packs of one take (src/shared/guide/recorded.json), and until a release's own zip
  // exists those packs are only in that take's run.
  it('is 90 days for the packs and 7 for everything else', () => {
    const uploads = Object.values(flow.jobs).flatMap((j) => j.steps).filter((s) => s.uses?.startsWith('actions/upload-artifact@'))
    expect(Object.fromEntries(uploads.map((s) => [s.with?.name, s.with?.['retention-days']]))).toEqual({
      'guide-rec-${{ matrix.shard }}': 7, 'guide-again': 7, 'guide-packs': 90, 'guide-sheets': 7,
    })
  })
})

describe('the packing job', () => {
  it('runs the self-tests of the packer, the sheets and the comparison once the wheels are installed', () => {
    const runs = flow.jobs.pack.steps.map((s) => String(s.run ?? '').trim())
    const wheels = runs.findIndex((r) => r.includes('requirements.txt'))
    expect(wheels).toBeGreaterThanOrEqual(0)
    for (const tool of ['pack.py', 'sheets.py', 'compare.py']) expect(runs.indexOf(`python -B scripts/guide-walks/${tool} --self-test`), tool).toBeGreaterThan(wheels)
  })

  // Every walk of every feature, in both themes, is packed here after the recording is over: a job that ran out of
  // time would lose the whole take.
  it('has an hour', () => {
    expect(flow.jobs.pack['timeout-minutes']).toBe(60)
  })
})
