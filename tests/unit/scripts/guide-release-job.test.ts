/**
 * [host] How a release takes the Feature Guide's pictures (.github/workflows/release.yml,
 * 2.1.3-beta.45): the gate asks whether the accepted ones show this commit and
 * fetches them once, each build takes them from that run and checks them again
 * before its page is built, and the release keeps them in one file. What the
 * tools themselves refuse is shown in guide-recorded.test.ts, guide-fits.test.ts
 * and verify-native-unpack.test.ts.
 *
 * It only reads the workflow.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import yaml from 'js-yaml'

type Step = { name?: string; id?: string; uses?: string; if?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; 'continue-on-error'?: unknown }
type Job = { needs?: string | string[]; env?: Record<string, string>; permissions?: Record<string, string>; outputs?: Record<string, string>; steps: Step[] }
const text = readFileSync(resolve(__dirname, '../../..', '.github/workflows/release.yml'), 'utf8').replace(/\r\n/g, '\n')
const flow = yaml.load(text) as { permissions: Record<string, string>; jobs: Record<string, Job> }
const jobs = flow.jobs

const ARTIFACT = 'guide-packs-release'
const ON_DRY_RUN = '${{ inputs.dry_run }}'
const BUILDS = ['build-windows', 'build-macos', 'build-linux']
const needsOf = (job: Job): string[] => (Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : [])
const at = (job: Job, what: (s: Step) => boolean, called: string): number => {
  const found = job.steps.flatMap((s, i) => (what(s) ? [i] : []))
  expect(found, called).toHaveLength(1)
  return found[0]
}
const named = (job: Job, name: string) => at(job, (s) => s.name === name, name)
const runs = (job: Job, run: string) => at(job, (s) => s.run?.trim() === run, run)

describe('release.yml: the gate', () => {
  const gate = jobs.gate
  const ask = 'node scripts/guide-walks/fits.cjs --fetch'
  const fetch = `node scripts/guide-walks/fetch.cjs --keep ${ARTIFACT}`

  it('asks whether the pictures show this commit, then fetches them, then keeps them for the run', () => {
    const asked = runs(gate, ask)
    const fetched = runs(gate, fetch)
    const kept = named(gate, "Keep the guide's pictures for the builds")
    expect(asked).toBeLessThan(fetched)
    expect(fetched).toBeLessThan(kept)
    expect(gate.steps[fetched].id).toBe('guide-pictures')
    expect(gate.outputs).toEqual({ guide_packs: '${{ steps.guide-pictures.outputs.packs }}' })
    expect(gate.steps[kept]).toMatchObject({
      if: 'steps.guide-pictures.outputs.packs > 0',
      with: { name: ARTIFACT, path: ARTIFACT, 'if-no-files-found': 'error' },
    })
    expect(gate.steps[kept].uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
  })

  it('stops a release on either, and lets a dry run go on', () => {
    for (const run of [ask, fetch]) expect(gate.steps[runs(gate, run)]['continue-on-error'], run).toBe(ON_DRY_RUN)
    for (const run of [ask, fetch]) expect(gate.steps[runs(gate, run)].if, run).toBeUndefined()
  })

  it('gets no permission it did not have, and its new steps read no secret', () => {
    expect(gate.permissions).toEqual({ contents: 'read', issues: 'read', 'pull-requests': 'read', actions: 'read' })
    expect(gate.steps[runs(gate, fetch)].env).toEqual({ GH_TOKEN: '${{ github.token }}' })
    expect(gate.steps[runs(gate, ask)].env).toBeUndefined()
    for (const step of gate.steps.filter((s) => /guide/.test(s.run ?? s.name ?? ''))) expect(JSON.stringify(step)).not.toMatch(/secrets\./)
    // It installs nothing for these.
    expect(gate.steps.some((s) => /npm (ci|install)/.test(s.run ?? ''))).toBe(false)
  })

  it('is the one place GitHub is asked for the pictures and the commit', () => {
    for (const [id, job] of Object.entries(jobs)) {
      if (id === 'gate') continue
      for (const step of job.steps) {
        expect(step.run ?? '', `${id}: ${step.name}`).not.toMatch(/fits\.cjs|accept\.cjs/)
        if ((step.run ?? '').includes('fetch.cjs')) expect(step.run, `${id}: ${step.name}`).toContain(`--from ${ARTIFACT}`)
      }
    }
  })
})

describe.each(BUILDS)('release.yml: %s', (id) => {
  const job = jobs[id]
  const download = () => named(job, "Download the guide's pictures")
  const layOut = () => runs(job, `node scripts/guide-walks/fetch.cjs --from ${ARTIFACT}`)

  it('takes the packs of this run, and holds them to recorded.json again before the page is built', () => {
    expect(needsOf(job)).toContain('gate')
    expect(job.steps[download()]).toMatchObject({ if: 'needs.gate.outputs.guide_packs > 0', with: { name: ARTIFACT, path: ARTIFACT } })
    expect(job.steps[download()].uses).toMatch(/^actions\/download-artifact@/)
    expect(download()).toBeLessThan(layOut())
    expect(layOut()).toBeLessThan(runs(job, 'npm run build'))
    // A release that cannot lay them out stops; a dry run goes on without them.
    expect(job.steps[layOut()]['continue-on-error']).toBe(ON_DRY_RUN)
    expect(job.steps[layOut()].if).toBeUndefined()
  })

  it('has its packed app checked for them, and a release demands them', () => {
    expect(job.env).toMatchObject({ GUIDE_PICTURES_REQUIRED: '${{ !inputs.dry_run }}' })
    expect(layOut()).toBeLessThan(runs(job, 'npm run verify:package'))
  })

  it('lays them out after its own tests, which run on the tree as it is', () => {
    const tests = job.steps.findIndex((s) => s.name === 'Run tests')
    if (tests >= 0) expect(download()).toBeGreaterThan(tests)
  })
})

describe('release.yml: the release job', () => {
  const release = jobs.release
  const zip = `node scripts/guide-walks/fetch.cjs --from ${ARTIFACT} --zip artifacts`

  it("keeps the pictures in the release's own file, which the checksums cover", () => {
    const download = named(release, "Download the guide's pictures")
    const kept = runs(release, zip)
    expect(release.steps[download]).toMatchObject({ with: { name: ARTIFACT, path: ARTIFACT } })
    expect(download).toBeLessThan(kept)
    expect(kept).toBeLessThan(named(release, 'Generate checksums'))
    expect(kept).toBeGreaterThan(named(release, 'Download Linux artifact'))
  })

  it('stops a release where it cannot: nothing about it is optional', () => {
    for (const step of [release.steps[named(release, "Download the guide's pictures")], release.steps[runs(release, zip)]]) {
      expect(step.if).toBeUndefined()
      expect(step['continue-on-error']).toBeUndefined()
      expect(JSON.stringify(step)).not.toMatch(/secrets\./)
    }
  })
})

describe('release.yml: what a token may do', () => {
  it('is what it was: the workflow writes contents, and only the gate and the install job say their own', () => {
    expect(flow.permissions).toEqual({ contents: 'write' })
    for (const id of [...BUILDS, 'release']) expect(jobs[id].permissions, id).toBeUndefined()
  })
})
