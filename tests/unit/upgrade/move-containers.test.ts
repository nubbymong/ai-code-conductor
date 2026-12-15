/**
 * The update writes each container an old config names onto its machine's
 * record as an entry (2.1.3-beta.39, containers under machines), and nothing
 * more:
 * - a machine added through the page's Install (PREPARE then ADD) gets its
 *   entries in the same step as its record;
 * - a machine added later from a config (Install on a tab, Connect) gets the
 *   entries its configs name too;
 * - a computer that ran beta.38's move has a mark with no containers flag:
 *   at the next start ONE silent pass writes the entries for the machines
 *   already added, writes the flag, and shows no page; the start after it
 *   does nothing;
 * - the update never reaches a machine or a container: no ssh at all in the
 *   pass, and no docker or podman in any command an Add runs;
 * - an entry the user changed is never written over, and no secret, id or
 *   folder reaches a record.
 */
import { describe, it, expect } from 'vitest'
import { moveEngine, type MoveEngineDeps, type MoveFiles } from '../../../src/main/upgrade/move-engine'
import { moveRecordOf, moveRecordText, type MoveRecord } from '../../../src/main/upgrade/move-record'
import { movePlan } from '../../../src/main/upgrade/move-plan'
import { readOldData } from '../../../src/shared/upgrade/old-data'
import { seedFolder } from '../../fixtures/upgrade/shapes'
import { SHA, fleet, machinesOver, memoryStore } from './harness'

const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
const DID = '1'.repeat(32)
const L1 = 'linux1.example'

/** A machine as beta.38 wrote it: added, checked, no containers field. */
function record(host = L1, did = DID, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    did, host, port: 22, user: 'dev', label: `dev@${host}`, addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
    claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER },
    check: { at: 1, ok: true }, seenAt: 1, ...extra,
  }
}
const sshConfig = (id: string, host: string, cfg: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, label: id, sessionType: 'ssh', provider: 'claude', sshConfig: { host, port: 22, username: 'dev', remotePath: '~', ...cfg },
})
const runtime = (container: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ runtime: { type: 'container', container, ...over } })
const stable = (): unknown[] => JSON.parse(seedFolder('stable-2.1.2')['configs.json']!) as unknown[]
/** The mark beta.38 wrote: no containers flag. */
const beta38Mark = (): string => JSON.stringify({ v: 1, version: '2.1.3-beta.38', at: 5, asked: true, targets: { [`dev@${L1}:22`]: 'added' } })

function computer(opts: { configs: unknown[]; machines?: unknown[]; mark?: string | null; read?: boolean }) {
  const fake = fleet()
  const store = memoryStore(opts.machines ? { v: 1, installId: 'f'.repeat(32), machines: opts.machines } : null)
  const m = machinesOver(fake, store)
  const mark = { text: opts.mark ?? null, writes: 0 }
  const logs: string[] = []
  const files = (): MoveFiles => ({ configs: opts.configs, sessionState: null, settings: null, read: opts.read !== false })
  const start = (over: Partial<MoveEngineDeps> = {}) => moveEngine({
    files,
    machines: () => m,
    mark: { present: () => mark.text !== null, read: () => mark.text, write: (t) => { mark.writes++; mark.text = t; return true } },
    version: () => '2.1.3-beta.39', now: () => 99, log: (l) => { logs.push(l) },
    ...over,
  })
  return { ssh: fake, store, m, mark, logs, start }
}
const names = (m: { list(): Array<{ containers?: Array<{ name: string }> }> }, i = 0): string[] | undefined => m.list()[i]?.containers?.map((e) => e.name)
const markOf = (c: { mark: { text: string | null } }): MoveRecord => JSON.parse(c.mark.text!) as MoveRecord
/** Lets anything the pass started in the background run, so "no ssh" is held for later work too, not only for the call. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 30))

describe('a machine added through the update page gets its entries in the same step', () => {
  it('PREPARE then ADD of the seed\'s Linux machine: its record holds ccc-test and web, as the field map says', async () => {
    const configs = stable()
    const c = computer({ configs })
    const row = c.start().plan().rows.find((r) => r.target === `dev@${L1}:22`)!
    const q = await c.m.prepare(configs, row.installConfig!)
    if (!q.ok) throw new Error(q.message)
    expect((await c.m.add(q.token)).ok).toBe(true)
    const rec = c.m.list()[0]
    expect(rec.containers).toEqual([
      { name: 'ccc-test', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: expect.any(Number) },
      { name: 'web', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: expect.any(Number) },
    ])
  })

  it('the Add runs the helper\'s own steps and no engine command: nothing touches a container', async () => {
    const configs = stable()
    const c = computer({ configs })
    const q = await c.m.prepare(configs, 'cfg-l1-runtime')
    if (!q.ok) throw new Error(q.message)
    await c.m.add(q.token)
    expect(c.ssh.calls.length).toBeGreaterThan(0)
    for (const call of c.ssh.calls) {
      const text = [call.script, ...call.values, ...call.args].join(' ')
      expect(text).not.toMatch(/\b(docker|podman)\b/)
    }
  })

  it('the entries hold no secret, id or folder, whatever the configs save beside the container', async () => {
    const configs = [sshConfig('k', L1, { ...runtime('web', { sudo: true, containerDir: '/work/app' }), hasSudoPassword: true, hasPassword: true, dockerContainer: 'web' })]
    const c = computer({ configs })
    const q = await c.m.prepare(configs, 'k')
    if (!q.ok) throw new Error(q.message)
    await c.m.add(q.token)
    const entry = c.m.list()[0].containers![0]
    expect(Object.keys(entry).sort()).toEqual(['addedAt', 'engine', 'mode', 'name', 'shell', 'sudo'])
    expect(JSON.stringify(c.store.value)).not.toMatch(/\/work\/app|hasSudoPassword|hasPassword|dockerContainer/)
  })

  it('a machine with no container config is added with no containers field', async () => {
    const configs = [sshConfig('k', L1)]
    const c = computer({ configs })
    const q = await c.m.prepare(configs, 'k')
    if (!q.ok) throw new Error(q.message)
    await c.m.add(q.token)
    expect(c.m.list()[0]).not.toHaveProperty('containers')
  })

  it('only the containers of the machine being added: another machine\'s configs make no entry here', async () => {
    const configs = [sshConfig('a', L1, runtime('here')), sshConfig('b', 'linux2.example', runtime('there'))]
    const c = computer({ configs })
    const q = await c.m.prepare(configs, 'a')
    if (!q.ok) throw new Error(q.message)
    await c.m.add(q.token)
    expect(names(c.m)).toEqual(['here'])
  })
})

describe('a machine added later from a config gets that config\'s entry', () => {
  it('the tab\'s Install after the page was passed: PREPARE then ADD writes the entry', async () => {
    const configs = [sshConfig('later', L1, runtime('maps-dev', { engine: 'podman', sudo: true, mode: 'start', shell: 'sh' }))]
    const c = computer({ configs, mark: JSON.stringify({ ...JSON.parse(beta38Mark()), containers: true }) })
    expect(c.start().plan().due).toBe(false)
    const q = await c.m.prepare(configs, 'later')
    if (!q.ok) throw new Error(q.message)
    await c.m.add(q.token)
    expect(c.m.list()[0].containers).toEqual([{ name: 'maps-dev', engine: 'podman', sudo: true, mode: 'start', shell: 'sh', addedAt: expect.any(Number) }])
  })

  it('Connect (the Add panel by address) then ADD writes the entries the saved configs name for that address', async () => {
    const configs = [sshConfig('later', L1, runtime('maps-dev'))]
    const c = computer({ configs })
    const a = await c.m.connect({ host: L1, user: 'dev', port: 22, signIn: 'key', fromConfig: 'later' }, configs)
    if (!a.ok || a.kind !== 'new') throw new Error('connect did not ask')
    expect((await c.m.add(a.ask.token)).ok).toBe(true)
    expect(names(c.m)).toEqual(['maps-dev'])
  })
})

describe('a computer that ran beta.38\'s move: one silent pass writes the entries for machines already added', () => {
  const configs = (): unknown[] => [sshConfig('a-docker', L1, { postCommand: 'docker exec -it ccc-test bash', dockerContainer: 'ccc-test' }), sshConfig('b-runtime', L1, runtime('web', { sudo: true })), sshConfig('c-plain', L1)]

  it('writes the entries, then the mark\'s containers flag, with no page and no ssh', async () => {
    const c = computer({ configs: configs(), machines: [record()], mark: beta38Mark() })
    expect(c.start().plan()).toEqual({ due: false, rows: [], left: [] })
    await settle()
    expect(names(c.m)).toEqual(['ccc-test', 'web'])
    expect(c.m.list()[0].containers![1]).toMatchObject({ name: 'web', sudo: true })
    expect(markOf(c)).toEqual({ ...JSON.parse(beta38Mark()), containers: true })
    expect(c.ssh.calls).toHaveLength(0)
  })

  it('the records written hold the six fields of an entry and no secret, id or folder, read raw and not through the reader', () => {
    const cfgs = [sshConfig('a', L1, { ...runtime('web', { sudo: true, containerDir: '/work/app' }), hasSudoPassword: true, hasPassword: true })]
    const c = computer({ configs: cfgs, machines: [record()], mark: beta38Mark() })
    c.start().plan()
    const raw = (c.store.value as { machines: Array<{ containers: Array<Record<string, unknown>> }> }).machines[0].containers
    expect(raw.map((e) => Object.keys(e).sort())).toEqual([['addedAt', 'engine', 'mode', 'name', 'shell', 'sudo']])
    expect(JSON.stringify(c.store.value)).not.toMatch(/password|secret|\/work\/app/i)
  })

  it('the pass runs once: the next start writes nothing and does not read the old files', () => {
    const c = computer({ configs: configs(), machines: [record()], mark: beta38Mark() })
    c.start().plan()
    const writes = c.mark.writes
    const store = JSON.stringify(c.store.value)
    let read = 0
    const again = c.start({ files: () => { read++; return { configs: configs(), sessionState: null, settings: null, read: true } } })
    expect(again.plan()).toEqual({ due: false, rows: [], left: [] })
    expect(c.mark.writes).toBe(writes)
    expect(JSON.stringify(c.store.value)).toBe(store)
    expect(read).toBe(0)
  })

  it('one counts line, with no name, host, user or id; and none the next start', () => {
    const c = computer({ configs: configs(), machines: [record()], mark: beta38Mark() })
    c.start().plan()
    const lines = c.logs.filter((l) => l.startsWith('[upgrade] containers'))
    expect(lines).toEqual(['[upgrade] containers: entries written 2, machines 1'])
    c.logs.length = 0
    c.start().plan()
    expect(c.logs).toEqual([])
  })

  it('a machine not added gets nothing, and the pass still completes: the flag is written', () => {
    const c = computer({ configs: [sshConfig('a', 'other.lan', runtime('web'))], machines: [record()], mark: beta38Mark() })
    c.start().plan()
    expect(names(c.m)).toBeUndefined()
    expect(markOf(c).containers).toBe(true)
  })

  it('an entry the machine has already is never written over', () => {
    const mine = { name: 'web', engine: 'podman', sudo: false, mode: 'start', shell: 'sh', addedAt: 3 }
    const c = computer({ configs: configs(), machines: [record(L1, DID, { containers: [mine] })], mark: beta38Mark() })
    c.start().plan()
    const web = c.m.list()[0].containers!.find((e) => e.name === 'web')
    expect(web).toEqual(mine)
    expect(names(c.m)).toEqual(['web', 'ccc-test'])
  })

  it('configs that did not read: nothing is written and no flag, so the next start tries again', () => {
    const c = computer({ configs: [], machines: [record()], mark: beta38Mark(), read: false })
    c.start().plan()
    expect(c.m.list()[0]).not.toHaveProperty('containers')
    expect(c.mark.writes).toBe(0)
    expect(markOf(c)).not.toHaveProperty('containers')
  })

  it('no machines list in this run: nothing is written and no flag', () => {
    const c = computer({ configs: configs(), machines: [record()], mark: beta38Mark() })
    c.start({ machines: () => null }).plan()
    expect(c.mark.writes).toBe(0)
  })

  it('a mark that does not read as a record is left as it is, and the entries are still written', () => {
    const c = computer({ configs: configs(), machines: [record()], mark: 'not json' })
    c.start().plan()
    expect(names(c.m)).toEqual(['ccc-test', 'web'])
    expect(c.mark.text).toBe('not json')
  })
})

describe('a start with no mark', () => {
  it('nothing to ask (every machine already added): the entries are written, then the mark with the flag', async () => {
    const c = computer({ configs: [sshConfig('a', L1, runtime('web'))], machines: [record()] })
    expect(c.start().plan().due).toBe(false)
    await settle()
    expect(names(c.m)).toEqual(['web'])
    expect(markOf(c)).toMatchObject({ v: 1, version: '2.1.3-beta.39', at: 99, asked: false, containers: true })
    expect(c.ssh.calls).toHaveLength(0)
  })

  it('a machine already added is not asked, and its entries are written while the page is asked for another', () => {
    const configs = [sshConfig('a', L1, runtime('web')), sshConfig('b', 'linux2.example')]
    const c = computer({ configs, machines: [record()] })
    const plan = c.start().plan()
    expect(plan.due).toBe(true)
    expect(plan.rows.find((r) => r.target === `dev@${L1}:22`)).toMatchObject({ state: 'added', containers: ['web'] })
    expect(names(c.m)).toEqual(['web'])
    expect(c.ssh.calls).toHaveLength(0)
  })

  it('the page passed: the mark carries the flag', () => {
    const c = computer({ configs: stable() })
    const run = c.start()
    run.plan()
    expect(run.pass([])).toBe(true)
    expect(markOf(c).containers).toBe(true)
  })

  it('every new mark says the pass ran: moveRecordOf', () => {
    const files = { configs: stable(), sessionState: null, settings: null }
    const plan = movePlan(files.configs, readOldData(files), machinesOver(fleet(), memoryStore()))
    const text = moveRecordText(moveRecordOf(plan, () => false, [], '2.1.3-beta.39', 1, true))
    expect(JSON.parse(text)).toMatchObject({ v: 1, containers: true })
  })
})
