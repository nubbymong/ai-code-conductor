/**
 * Saving a container's entry (2.1.3-beta.39, containers under machines): the
 * request's reader, and the machine list's own save. The request is exactly
 * the machine's id, the container's name and its four settings (engine, mode,
 * sudo, shell); anything else, a secret, an id, a folder, is refused whole.
 * A save writes the machine's record and reaches nothing: no ssh, no exec.
 */
import { describe, it, expect } from 'vitest'
import { readContainerSave } from '../../../src/shared/container-save'
import { CONTAINER_ENTRIES_MAX } from '../../../src/shared/container-entries'
import { fleet, machinesOver, memoryStore, SHA, HELPERS } from '../upgrade/harness'

const DID = '1'.repeat(32)
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
void HELPERS
const record = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  did: DID, host: 'linux1.example', port: 22, user: 'dev', label: 'dev@linux1.example', addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
  claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER }, check: { at: 1, ok: true }, seenAt: 1, ...extra,
})
const body = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ did: DID, name: 'maps-dev', engine: 'podman', mode: 'start', sudo: true, shell: 'sh', ...over })
const computer = (rec: Record<string, unknown> = record()) => {
  const ssh = fleet()
  const store = memoryStore({ v: 1, installId: 'f'.repeat(32), machines: [rec] })
  return { ssh, store, m: machinesOver(ssh, store) }
}

describe('the request reader takes exactly the id, the name and the four settings', () => {
  it('a good request reads as itself', () => {
    expect(readContainerSave(body())).toEqual(body())
  })
  it.each([
    ['no id', { did: undefined }],
    ['an id that is not a device id', { did: 'abc' }],
    ['an id with a line break', { did: `${DID.slice(1)}\n` }],
    ['no name', { name: undefined }],
    ['a name outside the name rule', { name: 'maps dev' }],
    ['a name with a shell character', { name: 'a;b' }],
    ['a name over 255 characters', { name: 'a'.repeat(256) }],
    ['an engine that is neither docker nor podman', { engine: 'lxc' }],
    ['a mode that is neither join nor start', { mode: 'exec' }],
    ['a sudo that is not a boolean', { sudo: 'true' }],
    ['a shell that is neither bash nor sh', { shell: 'zsh' }],
    ['a container id', { id: 'f'.repeat(64) }],
    ['a secret', { sudoPassword: 'hunter2' }],
    ['a folder', { dir: '/srv' }],
    ['a time added', { addedAt: 5 }],
    ['an image', { image: 'img:1' }],
  ])('refuses a request with %s', (_why, over) => {
    expect(readContainerSave(body(over))).toBeNull()
  })
  it('refuses what is not an object', () => {
    for (const v of [undefined, null, 3, 'x', [], [body()]]) expect(readContainerSave(v)).toBeNull()
  })
})

describe('the machine list saves an entry on a machine of its list', () => {
  it('makes the entry where the machine has none: the four settings, the time, nothing else', async () => {
    const { m, ssh } = computer()
    const r = await m.saveContainer(body())
    expect(r.ok).toBe(true)
    const e = m.list()[0].containers![0]
    expect(Object.keys(e).sort()).toEqual(['addedAt', 'engine', 'mode', 'name', 'shell', 'sudo'])
    expect(e).toMatchObject({ name: 'maps-dev', engine: 'podman', mode: 'start', sudo: true, shell: 'sh' })
    expect(typeof e.addedAt).toBe('number')
    expect(ssh.calls).toHaveLength(0)
  })

  it('changes the four settings of an entry it has, and keeps its image, its time and its place among the others', async () => {
    const mine = { name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', image: 'img:1', addedAt: 3 }
    const other = { name: 'web', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 4 }
    const { m } = computer(record({ containers: [other, mine] }))
    expect((await m.saveContainer(body())).ok).toBe(true)
    expect(m.list()[0].containers).toEqual([other, { name: 'maps-dev', engine: 'podman', sudo: true, mode: 'start', shell: 'sh', image: 'img:1', addedAt: 3 }])
  })

  it('a machine that is not on the list: refused with its code, and nothing is written', async () => {
    const { m, store } = computer()
    const before = JSON.stringify(store.value)
    const r = await m.saveContainer(body({ did: '2'.repeat(32) }))
    expect(r).toMatchObject({ ok: false, messageCode: 'machine-not-listed' })
    expect(JSON.stringify(store.value)).toBe(before)
  })

  it('a request outside its schema: refused whole with the one refusal, and nothing is written', async () => {
    const { m, store } = computer()
    const before = JSON.stringify(store.value)
    for (const bad of [body({ sudoPassword: 'x' }), body({ id: 'x' }), body({ engine: 'lxc' }), null, 'maps-dev']) {
      expect(await m.saveContainer(bad)).toMatchObject({ ok: false, messageCode: 'refused' })
    }
    expect(JSON.stringify(store.value)).toBe(before)
  })

  it('the most a machine keeps: a new name over it is refused, a name it has is still changed', async () => {
    const full = Array.from({ length: CONTAINER_ENTRIES_MAX }, (_v, i) => ({ name: `c${i}`, engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 1 }))
    const { m } = computer(record({ containers: full }))
    expect(await m.saveContainer(body({ name: 'one-more' }))).toMatchObject({ ok: false, messageCode: 'refused' })
    expect((await m.saveContainer(body({ name: 'c7' }))).ok).toBe(true)
    expect(m.list()[0].containers).toHaveLength(CONTAINER_ENTRIES_MAX)
    expect(m.list()[0].containers![7]).toMatchObject({ name: 'c7', engine: 'podman', sudo: true })
  })

  it('a saved entry holds no secret: the sudo setting is a yes or no, and no password is kept on the record', async () => {
    const { m, store } = computer()
    await m.saveContainer(body())
    expect(JSON.stringify(store.value)).not.toMatch(/password|hunter2|secret/i)
  })
})
