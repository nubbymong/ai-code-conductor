/**
 * The Transcripts walk shows a conversation from another machine. Its states
 * hook writes the sample machine as the app keeps one it has added, and one
 * conversation held there, into the runner's sample data; nothing reaches a
 * machine. The app's own readers are what judge it here.
 */
import { describe, it, expect, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync, spawnSync } from 'child_process'
import { createRequire } from 'module'
import { RemoteMachines } from '../../../src/main/remote-helper/machines'
import { machineKind } from '../../../src/shared/machine-kinds'

const hook = createRequire(__filename)('../../../scripts/guide-walks/states/transcripts.cjs') as
  ((given: { stage: { DATA: string; RUNNER: string }; now?: number; build?: (seed: string, db: string) => void }) => void) & { DID: string }
const BUILDER = path.resolve(__dirname, '../../../scripts/readme-shots/stage/build-transcripts-db.py')
const NOW = Date.UTC(2026, 11, 26, 12)

const made: string[] = []
const stageWith = (runs: unknown[]) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'walk-machine-'))
  made.push(root)
  const stage = { DATA: path.join(root, 'data'), RUNNER: path.join(root, 'runner') }
  fs.mkdirSync(stage.DATA)
  fs.mkdirSync(stage.RUNNER)
  fs.writeFileSync(path.join(stage.RUNNER, 'transcripts-seed.json'), JSON.stringify({ runs }))
  return stage
}
afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })

type Seed = { runs: { machineId?: string; configLabel: string; path: string; rows: { content: string }[] }[] }
const seedOf = (stage: { RUNNER: string }) => JSON.parse(fs.readFileSync(path.join(stage.RUNNER, 'transcripts-seed.json'), 'utf8')) as Seed

describe('the Transcripts walk and the other machine', () => {
  it('writes a machine record the app reads, shown by its name as a Linux machine', () => {
    const stage = stageWith([])
    hook({ stage, now: NOW, build: () => {} })
    const kept = JSON.parse(fs.readFileSync(path.join(stage.DATA, 'remote-machines.json'), 'utf8')) as unknown
    const machines = new RemoteMachines({ store: { read: () => kept, write: () => {} }, log: () => {} } as never).list()
    expect(machines.map((m) => [m.did, m.label, m.host, machineKind(m.os)])).toEqual([[hook.DID, 'studio', 'studio.example', 'linux']])
  })

  it('adds one conversation held there, beside the sample history, and builds the database from them once more', () => {
    const own = { sessionId: 'a', configLabel: 'storefront', path: 'x', rows: [] }
    const stage = stageWith([own])
    const built: [string, string][] = []
    hook({ stage, now: NOW, build: (seed, db) => built.push([seed, db]) })
    hook({ stage, now: NOW, build: () => {} })
    const runs = seedOf(stage).runs
    expect(runs.map((r) => [r.configLabel, r.machineId])).toEqual([['storefront', undefined], ['marketing', hook.DID]])
    expect(built).toEqual([[path.join(stage.RUNNER, 'transcripts-seed.json'), path.join(stage.DATA, 'transcripts.db')]])
    expect(fs.existsSync(runs[1]!.path)).toBe(true)
    // The walk's search is for another conversation's words; this one must not answer it.
    expect(JSON.stringify(runs[1]!.rows).toLowerCase()).not.toContain('refresh tokens')
  })

  const python = ['python', 'python3'].find((p) => spawnSync(p, ['-c', 'import sqlite3'], { stdio: 'ignore' }).status === 0)
  it.skipIf(!python)('the database names the machine of that conversation and of no other', () => {
    const own = { sessionId: 'a', configId: null, configLabel: 'storefront', projectCwd: '/w', accountEmail: null, profileId: null, provider: 'claude', startedAt: 1, endedAt: 2, path: 'x', rows: [] }
    const stage = stageWith([own])
    const db = path.join(stage.DATA, 'transcripts.db')
    hook({ stage, now: NOW, build: (seed, to) => { execFileSync(python!, [BUILDER, seed, to], { stdio: 'ignore', timeout: 60000 }) } })
    const read = 'import sqlite3,json,sys; print(json.dumps(sqlite3.connect(sys.argv[1]).execute("select configLabel, machineId from runs order by runId").fetchall()))'
    expect(JSON.parse(execFileSync(python!, ['-c', read, db], { encoding: 'utf8', timeout: 60000 }))).toEqual([['storefront', null], ['marketing', hook.DID]])
  })
})
