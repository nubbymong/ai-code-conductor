/**
 * The picker's rows (2.1.3-beta.39, containers under machines): each added
 * machine, then its containers under it, as "<machine name> > <container>"
 * (the glyph is U+203A). One pure function over the machines answer: it
 * reaches nothing, never asks an engine, and shows a container's state only
 * where the app already knows it from its last list or start.
 */
import { describe, it, expect } from 'vitest'
import { CONTAINER_SEPARATOR, containerRowText, containerStateKey, machineShownName, pickerRows } from '../../../src/shared/container-rows'
import { machineName } from '../../../src/renderer/components/services/servicesModel'

const DID_A = 'a'.repeat(32)
const DID_B = 'b'.repeat(32)
const DID_C = 'c'.repeat(32)
const entry = (name: string, over: Record<string, unknown> = {}) => ({ name, engine: 'docker' as const, sudo: false, mode: 'join' as const, shell: 'bash' as const, ...over })
const machine = (did: string, label: string, over: Record<string, unknown> = {}) => ({ did, label, ...over })

describe('the machine name a row shows is the Machines page\'s rule, once', () => {
  const cases: Array<[string, { label: string; hostName?: string; customName?: boolean }]> = [
    ['the user\'s own name wins', { label: 'Build box', hostName: 'ip-10-0-0-4', customName: true }],
    ['else the host\'s own name', { label: 'dev@box.lan', hostName: 'build-01' }],
    ['else the name it was added by', { label: 'dev@box.lan' }],
    ['one line: control characters and runs of space', { label: 'Build\u0007  box\n two', customName: true }],
    ['at most 64 characters', { label: 'x'.repeat(100), customName: true }],
  ]
  it.each(cases)('%s', (_w, m) => {
    expect(machineShownName(m)).toBe(machineName(m))
  })
  it('the cases give the names the page shows', () => {
    expect(machineShownName({ label: 'Build box', hostName: 'ip-10-0-0-4', customName: true })).toBe('Build box')
    expect(machineShownName({ label: 'dev@box.lan', hostName: 'build-01' })).toBe('build-01')
    expect(machineShownName({ label: 'Build\u0007  box\n two', customName: true })).toBe('Build box two')
    expect([...machineShownName({ label: 'x'.repeat(100), customName: true })]).toHaveLength(64)
  })
})

describe('a container\'s row text', () => {
  it('is "<machine> > <container>" with the one separator', () => {
    expect(CONTAINER_SEPARATOR).toBe(String.fromCharCode(0x203a))
    expect(containerRowText('Build box', 'maps-dev')).toBe(`Build box ${String.fromCharCode(0x203a)} maps-dev`)
  })
})

describe('pickerRows: each machine, then its containers', () => {
  it('lists the machines in the order given, each followed by its entries in the order saved', () => {
    const rows = pickerRows([
      machine(DID_A, 'Build box', { customName: true, containers: [entry('maps-dev'), entry('web', { engine: 'podman' })] }),
      machine(DID_B, 'dev@pi.lan', { hostName: 'pi' }),
      machine(DID_C, 'Lab', { customName: true, containers: [entry('ccc-test')] }),
    ])
    expect(rows.map((r) => r.text)).toEqual([
      'Build box',
      `Build box ${CONTAINER_SEPARATOR} maps-dev`,
      `Build box ${CONTAINER_SEPARATOR} web`,
      'pi',
      'Lab',
      `Lab ${CONTAINER_SEPARATOR} ccc-test`,
    ])
    expect(rows.map((r) => r.kind)).toEqual(['machine', 'container', 'container', 'machine', 'machine', 'container'])
  })

  it('a machine with no entries is one row, and a machine row names its machine only', () => {
    const rows = pickerRows([machine(DID_B, 'Pi', { customName: true })])
    expect(rows).toEqual([{ kind: 'machine', did: DID_B, text: 'Pi' }])
  })

  it('a container row carries its machine\'s id, the machine name and the container name', () => {
    const rows = pickerRows([machine(DID_A, 'Build box', { customName: true, containers: [entry('maps-dev')] })])
    expect(rows[1]).toEqual({ kind: 'container', did: DID_A, machine: 'Build box', container: 'maps-dev', text: `Build box ${CONTAINER_SEPARATOR} maps-dev` })
  })

  it('no state is shown where none is known: the row has no state field at all', () => {
    const rows = pickerRows([machine(DID_A, 'Build box', { customName: true, containers: [entry('maps-dev')] })])
    for (const r of rows) expect(r).not.toHaveProperty('state')
  })

  it('a state known from the last list or start is shown on that container\'s row, and only there', () => {
    const known = new Map([[containerStateKey(DID_A, 'maps-dev'), 'running' as const], [containerStateKey(DID_A, 'web'), 'stopped' as const]])
    const rows = pickerRows([
      machine(DID_A, 'Build box', { customName: true, containers: [entry('maps-dev'), entry('web'), entry('other')] }),
      machine(DID_B, 'Lab', { customName: true, containers: [entry('maps-dev')] }),
    ], known)
    expect(rows.map((r) => [r.text.replace(CONTAINER_SEPARATOR, '>'), r.state])).toEqual([
      ['Build box', undefined], ['Build box > maps-dev', 'running'], ['Build box > web', 'stopped'], ['Build box > other', undefined],
      ['Lab', undefined], ['Lab > maps-dev', undefined],
    ])
    expect(rows.find((r) => r.kind === 'machine')).not.toHaveProperty('state')
  })

  it('a state that is neither running nor stopped is not shown', () => {
    const known = new Map([[containerStateKey(DID_A, 'maps-dev'), 'paused' as unknown as 'running']])
    const rows = pickerRows([machine(DID_A, 'Build box', { customName: true, containers: [entry('maps-dev')] })], known)
    expect(rows[1]).not.toHaveProperty('state')
  })

  it('the key names the machine and the container, so two machines\' same-named containers differ', () => {
    expect(containerStateKey(DID_A, 'web')).not.toBe(containerStateKey(DID_B, 'web'))
    expect(containerStateKey(DID_A, 'web')).not.toBe(containerStateKey(DID_A, 'web2'))
  })

  it('no machines: no rows; the input is not changed', () => {
    expect(pickerRows([])).toEqual([])
    const input = [machine(DID_A, 'A', { containers: [entry('x')] })]
    const copy = JSON.stringify(input)
    pickerRows(input)
    expect(JSON.stringify(input)).toBe(copy)
  })

  it('the rows hold nothing of an entry but its name: no engine, sudo, mode, shell or image', () => {
    const rows = pickerRows([machine(DID_A, 'A', { containers: [entry('x', { sudo: true, image: 'img:1' })] })])
    expect(Object.keys(rows[1]).sort()).toEqual(['container', 'did', 'kind', 'machine', 'text'])
  })
})
