/**
 * The upgrade migration asks once (2.1.3-beta.38): the mark, and every way
 * a start could ask again. A start is a new engine over the same mark and
 * machines list, as a new run of the app is.
 */
import { describe, it, expect } from 'vitest'
import { moveEngine, type MoveEngineDeps, type MoveFiles } from '../../../src/main/upgrade/move-engine'
import { moveStartOf, type MoveRecord } from '../../../src/main/upgrade/move-record'
import { seedFolder } from '../../fixtures/upgrade/shapes'
import { fleet, machinesOver, memoryStore } from './harness'

function seedFiles(): MoveFiles {
  const f = seedFolder('stable-2.1.2')
  return { configs: JSON.parse(f['configs.json']!), sessionState: JSON.parse(f['session-state.json']!), settings: JSON.parse(f['settings.json']!), read: true }
}

/** One computer: its mark and machines list outlive each start. */
function computer(files: () => MoveFiles = seedFiles, machinesStore = memoryStore()) {
  const ssh = fleet()
  const m = machinesOver(ssh, machinesStore)
  const mark = { text: null as string | null, writes: 0, fail: false }
  const logs: string[] = []
  const start = (over: Partial<MoveEngineDeps> = {}) => moveEngine({
    files,
    machines: () => m,
    mark: { present: () => mark.text !== null, read: () => mark.text, write: (t) => { mark.writes++; if (mark.fail) return false; mark.text = t; return true } },
    version: () => '2.1.3-beta.38', now: () => 1, log: (l) => { logs.push(l) },
    ...over,
  })
  return { ssh, m, mark, logs, start }
}

describe('the page is asked once', () => {
  it('a second start: no page, no counts line', () => {
    const c = computer()
    expect(c.start().plan().due).toBe(true)
    expect(c.start().pass([])).toBe(true)
    c.logs.length = 0
    expect(c.start().plan()).toEqual({ due: false, rows: [], left: [] })
    expect(c.logs).toEqual([])
  })

  it('a config saved after the mark: no page (its tab\'s Install is the door)', () => {
    let files = seedFiles()
    const c = computer(() => files)
    c.start().plan()
    c.start().pass([])
    files = { ...files, configs: [...(files.configs as unknown[]), { id: 'cfg-later', label: 'later', sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'later.example', port: 22, username: 'dev', remotePath: '~' } }] }
    expect(c.start().plan().due).toBe(false)
  })

  it('the flow run again in the same start: the page is not due once passed', () => {
    const c = computer()
    const run = c.start()
    expect(run.plan().due).toBe(true)
    run.pass([])
    expect(run.plan().due).toBe(false)
  })

  it('quit mid-page: the page again at the next start, the machine added then reads Added', async () => {
    const store = memoryStore()
    const c = computer(seedFiles, store)
    const first = c.start().plan()
    const row = first.rows.find((r) => r.target === 'dev@linux1.example:22')!
    const q = await c.m.prepare(seedFiles().configs, row.installConfig!)
    if (!q.ok) throw new Error(q.message)
    expect((await c.m.add(q.token)).ok).toBe(true)
    // The app quits here: no pass, no mark.
    expect(c.mark.text).toBeNull()
    const again = c.start().plan()
    expect(again.due).toBe(true)
    expect(again.rows.find((r) => r.target === 'dev@linux1.example:22')).toMatchObject({ state: 'added' })
  })

  it('configs that did not read: nothing done, no mark, and the line says so', () => {
    const c = computer(() => ({ configs: null, sessionState: null, settings: null, read: false }))
    expect(c.start().plan().due).toBe(false)
    expect(c.start().pass([])).toBe(false)
    expect(c.mark.writes).toBe(0)
    expect(c.logs).toEqual(['[upgrade] old configs: not read; nothing done'])
  })

  it('no machines list in this run: nothing done, no mark', () => {
    const c = computer()
    const run = c.start({ machines: () => null })
    expect(run.plan().due).toBe(false)
    expect(run.pass([])).toBe(false)
    expect(c.mark.writes).toBe(0)
  })

  it('a new install (no configs): the mark is written silently, the page never shown', () => {
    const c = computer(() => ({ configs: [], sessionState: null, settings: null, read: true }))
    expect(c.start().plan().due).toBe(false)
    const rec = JSON.parse(c.mark.text!) as MoveRecord
    expect(rec).toEqual({ v: 1, version: '2.1.3-beta.38', at: 1, asked: false, targets: {}, containers: true })
    expect(c.logs).toEqual(['[upgrade] old configs: machines 0, configs 0, left-running 0, left elsewhere 0, skipped entries 0, switch never saved; nothing to ask, marked'])
  })

  it('only local configs: marked silently', () => {
    const c = computer(() => ({ configs: [{ id: 'l', label: 'L', sessionType: 'local' }], sessionState: null, settings: null, read: true }))
    expect(c.start().plan().due).toBe(false)
    expect(c.mark.text).not.toBeNull()
  })

  it('every machine added and no session left under tmux: marked silently', async () => {
    const configs = [{ id: 'k', label: 'K', sessionType: 'ssh', sshConfig: { host: 'linux1.example', port: 22, username: 'dev', remotePath: '~' } }]
    const c = computer(() => ({ configs, sessionState: null, settings: null, read: true }))
    const q = await c.m.prepare(configs, 'k')
    if (!q.ok) throw new Error(q.message)
    expect((await c.m.add(q.token)).ok).toBe(true)
    expect(c.start().plan().due).toBe(false)
    const rec = JSON.parse(c.mark.text!) as MoveRecord
    expect(rec.asked).toBe(false)
    // The machine is on the list, so the silent mark says added, as the page's own mark does (it said skipped).
    expect(rec.targets).toEqual({ 'dev@linux1.example:22': 'added' })
  })

  it('a mark that could not be written: asked again at the next start, and the log says so', () => {
    const c = computer()
    c.mark.fail = true
    c.start().plan()
    expect(c.start().pass([])).toBe(false)
    expect(c.logs).toContain('[upgrade] the mark could not be written; asked again at the next start')
    c.mark.fail = false
    expect(c.start().plan().due).toBe(true)
  })

  it('the start\'s decision, every case', () => {
    const due = { rows: [], left: [], counts: { machines: 0, configs: 0, leftRunning: 0, leftElsewhere: 0, skipped: 0, switch: 'never' as const }, due: true }
    expect(moveStartOf(true, true, due)).toBe('nothing')
    expect(moveStartOf(false, false, due)).toBe('nothing')
    expect(moveStartOf(false, true, null)).toBe('nothing')
    expect(moveStartOf(false, true, due)).toBe('ask')
    expect(moveStartOf(false, true, { ...due, due: false })).toBe('mark')
  })
})
