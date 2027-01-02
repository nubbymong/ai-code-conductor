/**
 * Containers under machines (2.1.3-beta.39, PR 1): a container is an entry
 * under its machine. Three things are held here.
 *
 * 1. The entry and its strict reader: a good entry is kept; an entry that
 *    does not read (a name outside the name rule, an unknown engine, a field
 *    the entry does not hold, such as an id or a secret) is dropped and
 *    logged, never guessed.
 * 2. The machine record keeps its entries and reads them with that reader.
 * 3. The field map: where every container field an older build saved goes,
 *    read from the old-data reader's output (never a second reader), over
 *    every 2.1.2 shape of the upgrade seeds. Nothing is rewritten, nothing
 *    reaches a machine.
 */
import { describe, it, expect } from 'vitest'
import { CONTAINER_ENTRIES_MAX, CONTAINER_NAME_MAX, readContainerEntries, readContainerEntry, readContainerRef, type ContainerEntry } from '../../../src/shared/container-entries'
import { containerMap } from '../../../src/shared/upgrade/container-map'
import { readOldData, type OldConfig } from '../../../src/shared/upgrade/old-data'
import { RemoteMachines, type MachineStore } from '../../../src/main/remote-helper/machines'
import { seedFolder } from '../../fixtures/upgrade/shapes'
import { FakeSsh } from './fake-ssh'
import { HELPERS, fleet, machinesOver } from '../upgrade/harness'

const good = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 7, ...over,
})

describe('the entry reader keeps a good entry and drops one that does not read', () => {
  it('keeps a good entry, with or without the image', () => {
    expect(readContainerEntry(good())).toEqual({ ok: true, entry: good() })
    expect(readContainerEntry(good({ image: 'registry.example/team/maps:1.4' }))).toMatchObject({ ok: true, entry: { image: 'registry.example/team/maps:1.4' } })
  })

  it.each([
    ['a name outside the name rule', { name: 'maps dev' }],
    ['a name that starts with a dot', { name: '.maps' }],
    ['a name over the longest the app keeps', { name: 'a'.repeat(CONTAINER_NAME_MAX + 1) }],
    ['a name with a shell character', { name: 'maps;rm' }],
    ['no name', { name: undefined }],
    ['an engine that is neither docker nor podman', { engine: 'lxc' }],
    ['a mode that is neither join nor start', { mode: 'exec' }],
    ['a shell that is neither bash nor sh', { shell: 'zsh' }],
    ['a sudo that is not a boolean', { sudo: 'yes' }],
    ['no time added', { addedAt: undefined }],
    ['a time added that is not a number', { addedAt: 'later' }],
    ['a negative time added', { addedAt: -1 }],
    ['an image with a space', { image: 'maps latest' }],
    ['an image that is empty', { image: '' }],
    ['an image over 200 characters', { image: 'a'.repeat(201) }],
    ['a container id', { id: 'f'.repeat(64) }],
    ['a secret', { sudoPassword: 'hunter2' }],
    ['a folder', { dir: '/srv/app' }],
  ])('drops an entry with %s', (_why, over) => {
    const r = readContainerEntry(good(over))
    expect(r.ok).toBe(false)
  })

  it('keeps a name of exactly the longest length, and the longest is a bound a record file can hold', () => {
    expect(CONTAINER_NAME_MAX).toBe(255)
    expect(readContainerEntry(good({ name: 'a'.repeat(CONTAINER_NAME_MAX) })).ok).toBe(true)
  })

  it('drops what is not an object', () => {
    for (const v of [null, undefined, 3, 'maps-dev', [], [good()]]) expect(readContainerEntry(v).ok).toBe(false)
  })

  it('reads a list: the good ones stay in order, each bad one is logged by its position with its reason, none by its name', () => {
    const logs: string[] = []
    const got = readContainerEntries([good(), good({ name: 'bad name' }), good({ name: 'api', engine: 'podman', sudo: true, mode: 'start', shell: 'sh' }), good({ id: 'abc' })], (l) => logs.push(l))
    expect(got.map((e) => e.name)).toEqual(['maps-dev', 'api'])
    expect(logs).toHaveLength(2)
    expect(logs[0]).toContain('entry 2')
    expect(logs[1]).toContain('entry 4')
    for (const l of logs) expect(l).not.toMatch(/bad name|abc/)
  })

  it('keeps the first of two entries with one name, and logs the second', () => {
    const logs: string[] = []
    const got = readContainerEntries([good({ engine: 'docker' }), good({ engine: 'podman' })], (l) => logs.push(l))
    expect(got).toHaveLength(1)
    expect(got[0].engine).toBe('docker')
    expect(logs).toHaveLength(1)
  })

  it('keeps at most the cap, and logs the rest once', () => {
    const logs: string[] = []
    const many = Array.from({ length: CONTAINER_ENTRIES_MAX + 3 }, (_v, i) => good({ name: `c${i}` }))
    expect(readContainerEntries(many, (l) => logs.push(l))).toHaveLength(CONTAINER_ENTRIES_MAX)
    expect(logs).toHaveLength(1)
  })

  it('a value that is not a list reads as none', () => {
    for (const v of [undefined, null, 'x', 4, { name: 'a' }]) expect(readContainerEntries(v)).toEqual([])
  })
})

// ── The machine record keeps its entries ────────────────────────────────

const SHA = 'a'.repeat(64)
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
function record(did: string, containers?: unknown): Record<string, unknown> {
  return {
    did, host: 'node.lan', port: 22, user: 'dev', label: 'Build box', addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
    claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER },
    check: { at: 1, ok: true }, seenAt: 1,
    ...(containers !== undefined ? { containers } : {}),
  }
}
function memoryStore(value: unknown): MachineStore & { value: unknown } {
  const s = { value, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}
function listOver(containers: unknown, logs: string[]): RemoteMachines {
  const did = '1'.repeat(32)
  return new RemoteMachines({
    runner: new FakeSsh({ answer: () => ({ code: 1 }) }),
    store: memoryStore({ v: 1, installId: 'f'.repeat(32), machines: [record(did, containers)] }),
    bundled: async () => ({ ok: true, helpers: [] }),
    inUse: () => 0,
    log: (l) => { logs.push(l) },
  })
}

describe('the machine record reads its entries with the strict reader', () => {
  it('a record with no entries reads as before: no field', () => {
    const m = listOver(undefined, [])
    expect(m.list()[0].containers).toBeUndefined()
  })

  it('keeps a good entry and drops a bad one, logging the drop', () => {
    const logs: string[] = []
    const m = listOver([good(), good({ name: 'x y' }), good({ name: 'api', id: 'f'.repeat(64) }), good({ name: 'db', sudoPassword: 'x' })], logs)
    expect(m.list()[0].containers?.map((e) => e.name)).toEqual(['maps-dev'])
    expect(logs.filter((l) => l.includes('container entry'))).toHaveLength(3)
  })

  it('logs a dropped entry once however often the record is read', () => {
    const logs: string[] = []
    const m = listOver([good({ name: 'x y' })], logs)
    for (let i = 0; i < 5; i++) m.list()
    expect(logs.filter((l) => l.includes('container entry'))).toHaveLength(1)
  })

  it('a list that is not a list reads as no entries and does not stop the record reading', () => {
    const m = listOver('maps-dev', [])
    expect(m.list()).toHaveLength(1)
    expect(m.list()[0].containers).toBeUndefined()
  })
})

describe('a config\'s containerRef is read by one rule: the name as written, or none', () => {
  it('reads a name that is exactly a name', () => {
    expect(readContainerRef('maps-dev')).toBe('maps-dev')
    expect(readContainerRef('a'.repeat(CONTAINER_NAME_MAX))).toBe('a'.repeat(CONTAINER_NAME_MAX))
  })
  it.each([
    ['a padded name (nothing is trimmed)', ' maps-dev'],
    ['a name with a trailing space', 'maps-dev '],
    ['an empty text', ''],
    ['a name with a space in it', 'bad name'],
    ['a name with a shell character', 'a;b'],
    ['a name that starts with a dash', '-x'],
    ['a name over the longest', 'a'.repeat(CONTAINER_NAME_MAX + 1)],
    ['a number', 5],
    ['null', null],
    ['an object', {}],
    ['a list', ['maps-dev']],
    ['nothing', undefined],
  ])('reads none for %s', (_w, v) => {
    expect(readContainerRef(v)).toBeNull()
  })
})

// ── The field map ───────────────────────────────────────────────────────

/** The stable 2.1.2 seed's configs, as the old-data reader reads them. */
function stableConfigs(): OldConfig[] {
  return readOldData({ configs: JSON.parse(seedFolder('stable-2.1.2')['configs.json']!), sessionState: null, settings: null }).configs
}
const ssh = (id: string, cfg: Record<string, unknown>): Record<string, unknown> => ({
  id, label: id, sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'node.lan', port: 22, username: 'dev', remotePath: '~', ...cfg },
})
const configsOf = (...c: Array<Record<string, unknown>>): OldConfig[] => readOldData({ configs: c, sessionState: null, settings: null }).configs
const L1 = 'dev@linux1.example:22'
const entryOf = (map: ReturnType<typeof containerMap>, target: string, name: string): ContainerEntry | undefined => map.machines.find((m) => m.target === target)?.entries.find((e) => e.name === name)

describe('the field map, over every 2.1.2 shape of the seeds', () => {
  it('the structured runtime: its name, engine, sudo, mode and shell become the entry (absent engine reads docker, absent mode join)', () => {
    const map = containerMap(stableConfigs(), 5)
    expect(entryOf(map, L1, 'web')).toEqual({ name: 'web', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 5 })
  })

  it('a name over the longest the app keeps is refused, with no entry, whether the runtime or a 2.1.2 docker line names it', () => {
    const long = 'a'.repeat(CONTAINER_NAME_MAX + 1)
    const map = containerMap(configsOf(
      ssh('a', { runtime: { type: 'container', container: long } }),
      ssh('b', { postCommand: `docker exec -it ${long} bash`, dockerContainer: long }),
      ssh('c', { runtime: { type: 'container', container: 'a'.repeat(CONTAINER_NAME_MAX) } }),
    ), 1)
    expect(map.refused.sort()).toEqual(['a', 'b'])
    expect(map.machines.flatMap((m) => m.entries.map((e) => e.name))).toEqual(['a'.repeat(CONTAINER_NAME_MAX)])
  })

  it('a runtime whose name does not read is refused, with no entry (the config keeps its reason, Runtime not valid)', () => {
    const map = containerMap(stableConfigs(), 5)
    expect(map.refused).toEqual(['cfg-l1-runtime-bad'])
    expect(map.machines.flatMap((m) => m.entries.map((e) => e.name))).not.toContain('web;rm -rf')
  })

  it('2.1.2\'s docker line becomes an entry: engine and name from the line, a leading sudo is the entry\'s sudo, mode join', () => {
    const map = containerMap(configsOf(ssh('a', { postCommand: 'sudo podman exec -it api sh', dockerContainer: 'api' })), 5)
    expect(entryOf(map, 'dev@node.lan:22', 'api')).toEqual({ name: 'api', engine: 'podman', sudo: true, mode: 'join', shell: 'sh', addedAt: 5 })
  })

  it('the 2.1.2 seed\'s sudo docker config: its container keeps sudo, whichever config comes first by id (the entry is written once and never written over)', () => {
    const map = containerMap(stableConfigs(), 5)
    // cfg-l1-docker (no sudo) < cfg-l1-docker-sudo (sudo, a saved sudo password) < cfg-l1-docker-term (no sudo)
    expect(entryOf(map, L1, 'ccc-test')).toEqual({ name: 'ccc-test', engine: 'docker', sudo: true, mode: 'join', shell: 'bash', addedAt: 5 })
    expect(map.machines.find((m) => m.target === L1)!.entries.filter((e) => e.name === 'ccc-test')).toHaveLength(1)
    // one line for each config whose settings differ from that entry: the two without sudo; none names a name, host, user or config id
    expect(map.log).toEqual(["[upgrade] containers: a config's settings for a container differ from the entry its machine keeps for it (sudo, start and sh are kept where any config has them); it reads that entry", "[upgrade] containers: a config's settings for a container differ from the entry its machine keeps for it (sudo, start and sh are kept where any config has them); it reads that entry"])
    for (const l of map.log) expect(l).not.toMatch(/ccc-test|linux1|dev|cfg-/)
    // each config reads through to the one entry
    expect(map.configs.filter((c) => c.name === 'ccc-test').map((c) => c.configId).sort()).toEqual(['cfg-l1-docker', 'cfg-l1-docker-sudo', 'cfg-l1-docker-term'])
  })

  it('two configs naming one container: sudo, start and sh are kept where ANY of them has them, whatever order the configs are in', () => {
    const cases: Array<[string, Record<string, unknown>, Record<string, unknown>, Partial<ContainerEntry>]> = [
      ['sudo', { sudo: true }, { sudo: false }, { sudo: true }],
      ['start', { mode: 'start' }, { mode: 'exec' }, { mode: 'start' }],
      ['sh', { shell: 'sh' }, { shell: 'bash' }, { shell: 'sh' }],
    ]
    for (const [what, has, lacks, want] of cases) {
      for (const order of [[ssh('b-second', { runtime: { type: 'container', container: 'x', ...has } }), ssh('a-first', { runtime: { type: 'container', container: 'x', ...lacks } })],
                           [ssh('a-first', { runtime: { type: 'container', container: 'x', ...has } }), ssh('b-second', { runtime: { type: 'container', container: 'x', ...lacks } })]]) {
        const map = containerMap(configsOf(...order), 1)
        expect(entryOf(map, 'dev@node.lan:22', 'x'), what).toMatchObject(want)
        expect(map.log, what).toHaveLength(1)
      }
    }
  })

  it('the engine is the first config by id\'s, whatever order the configs are in (two engines cannot be merged)', () => {
    const a = ssh('b-second', { runtime: { type: 'container', container: 'x', engine: 'docker' } })
    const b = ssh('a-first', { runtime: { type: 'container', container: 'x', engine: 'podman' } })
    for (const order of [[a, b], [b, a]]) {
      const map = containerMap(configsOf(...order), 1)
      expect(entryOf(map, 'dev@node.lan:22', 'x')?.engine).toBe('podman')
      expect(map.log).toHaveLength(1)
    }
  })

  it('two configs naming one container with the same settings: one entry and no log line', () => {
    const map = containerMap(configsOf(ssh('a', { runtime: { type: 'container', container: 'x' } }), ssh('b', { runtime: { type: 'container', container: 'x' } })), 1)
    expect(map.machines[0].entries).toHaveLength(1)
    expect(map.log).toEqual([])
  })

  it('the same container name on two machines is two entries', () => {
    const map = containerMap(configsOf(ssh('a', { runtime: { type: 'container', container: 'x' } }), { ...ssh('b', { host: 'other.lan', runtime: { type: 'container', container: 'x' } }) }), 1)
    expect(map.machines.map((m) => m.target).sort()).toEqual(['dev@node.lan:22', 'dev@other.lan:22'])
    expect(map.machines.every((m) => m.entries.length === 1)).toBe(true)
  })

  it('mode: "exec" becomes join and "start" stays start; shell and engine are carried', () => {
    const map = containerMap(configsOf(
      ssh('a', { runtime: { type: 'container', container: 'a', mode: 'exec' } }),
      ssh('b', { runtime: { type: 'container', container: 'b', mode: 'start', shell: 'sh', engine: 'podman', sudo: true } }),
    ), 1)
    expect(entryOf(map, 'dev@node.lan:22', 'a')).toMatchObject({ mode: 'join', shell: 'bash', engine: 'docker', sudo: false })
    expect(entryOf(map, 'dev@node.lan:22', 'b')).toMatchObject({ mode: 'start', shell: 'sh', engine: 'podman', sudo: true })
  })

  it('a config\'s containerDir stays the config\'s: the entry holds no folder, and the reader still gives it', () => {
    const configs = configsOf(ssh('a', { runtime: { type: 'container', container: 'a', containerDir: '/work/app' } }))
    expect(configs[0].ssh!.container!.dir).toBe('/work/app')
    const entry = containerMap(configs, 1).machines[0].entries[0]
    expect(Object.keys(entry).sort()).toEqual(['addedAt', 'engine', 'mode', 'name', 'shell', 'sudo'])
    expect(JSON.stringify(entry)).not.toContain('/work/app')
  })

  it('the entry holds no id, no folder and no secret, whatever the config saved beside it', () => {
    const configs = configsOf(ssh('a', { runtime: { type: 'container', container: 'a', sudo: true }, hasSudoPassword: true, hasPassword: true, dockerContainer: 'a', postCommand: 'cd /srv' }))
    const entry = containerMap(configs, 1).machines[0].entries[0]
    expect(Object.keys(entry).sort()).toEqual(['addedAt', 'engine', 'mode', 'name', 'shell', 'sudo'])
    expect(readContainerEntry(entry).ok).toBe(true)
  })

  it('any other post-connect command on a container config is not part of the entry', () => {
    const map = containerMap(configsOf(ssh('a', { runtime: { type: 'container', container: 'a' }, postCommand: 'cd /srv && export A=1' })), 1)
    expect(JSON.stringify(map)).not.toContain('/srv')
  })

  it('a docker line beside a Runtime saved as host is read as an entry, as the old-data reader reads it (PR 2 decides which rule the route follows)', () => {
    // The old path runs the line itself, which enters that container; the map follows the one reader of the old files.
    const map = containerMap(configsOf(ssh('a', { runtime: { type: 'host' }, postCommand: 'docker exec -it web bash' })), 1)
    expect(entryOf(map, 'dev@node.lan:22', 'web')).toMatchObject({ name: 'web', engine: 'docker', mode: 'join', sudo: false })
  })

  it('dockerContainer alone (the sidebar\'s badge field) makes no entry and is no refusal', () => {
    const map = containerMap(configsOf(ssh('a', { dockerContainer: 'ccc-test' })), 1)
    expect(map.machines).toEqual([])
    expect(map.configs).toEqual([])
    expect(map.refused).toEqual([])
  })

  it('a docker line the container reader does not read makes no entry (it stays a post-connect command)', () => {
    const map = containerMap(configsOf(ssh('a', { postCommand: 'docker exec web ls', dockerContainer: 'web' })), 1)
    expect(map.machines).toEqual([])
    expect(map.refused).toEqual([])
  })

  it('a local config and an SSH config with no container make none', () => {
    const map = containerMap(configsOf(ssh('a', {}), { id: 'l', label: 'l', sessionType: 'local', provider: 'claude' }), 1)
    expect(map).toEqual({ machines: [], configs: [], refused: [], log: [] })
  })

  it('every seed config that names a container is mapped or refused, and no other', () => {
    const configs = stableConfigs()
    const map = containerMap(configs, 1)
    const named = configs.filter((c) => c.ssh?.container !== null && c.ssh?.container !== undefined).map((c) => c.id).sort()
    expect(map.configs.map((c) => c.configId).sort()).toEqual(named)
    expect(map.refused.every((id) => configs.find((c) => c.id === id)?.ssh?.containerUnread === true)).toBe(true)
  })

  it('every entry the map makes reads with the strict reader', () => {
    for (const m of containerMap(stableConfigs(), 9).machines) for (const e of m.entries) expect(readContainerEntry(e).ok).toBe(true)
  })

  it('keeps the cap: more distinct names on one machine than the record holds are cut, with one log line', () => {
    const many = Array.from({ length: CONTAINER_ENTRIES_MAX + 2 }, (_v, i) => ssh(`c${String(i).padStart(4, '0')}`, { runtime: { type: 'container', container: `n${i}` } }))
    const map = containerMap(configsOf(...many), 1)
    expect(map.machines[0].entries).toHaveLength(CONTAINER_ENTRIES_MAX)
    expect(map.log).toHaveLength(1)
  })
})

// ── A Check keeps the entries ───────────────────────────────────────────

describe('a Check makes the record afresh and keeps the user\'s entries', () => {
  it('a Check that passes keeps them, and one that fails keeps them too', async () => {
    const ssh = fleet()
    const store = memoryStore(null)
    const m = machinesOver(ssh, store)
    const configs = JSON.parse(seedFolder('stable-2.1.2')['configs.json']!)
    const q = await m.prepare(configs, 'cfg-l1-key')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    const did = m.list()[0].did
    const raw = store.value as { machines: Array<Record<string, unknown>> }
    raw.machines[0].containers = [good()]
    expect(m.list()[0].containers?.map((e) => e.name)).toEqual(['maps-dev'])
    expect((await m.check(did)).ok).toBe(true)
    expect(m.list()[0].containers?.map((e) => e.name)).toEqual(['maps-dev'])
    // The machine stops answering: the failed Check writes its own record, and the entries stay.
    const down = new RemoteMachines({
      runner: new FakeSsh({ answer: () => ({ code: 255, stderr: 'ssh: connect to host linux1.example port 22: Connection refused\r\n' }) }),
      store, bundled: async () => ({ ok: true, helpers: HELPERS }), inUse: () => 0, log: () => {},
    })
    expect((await down.check(did)).ok).toBe(false)
    expect(down.list()[0].containers?.map((e) => e.name)).toEqual(['maps-dev'])
  })
})
