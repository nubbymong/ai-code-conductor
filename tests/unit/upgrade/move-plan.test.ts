/**
 * The upgrade migration's plan, and the containers under its machines rows
 * (2.1.3-beta.39, containers under machines): the page lists each machine's
 * containers under it, one line each, from the field map (the old-data
 * reader's output, never a second reader). Pure: the machines list is the
 * real one over a fake fleet, and nothing is reached.
 */
import { describe, it, expect } from 'vitest'
import { movePlan } from '../../../src/main/upgrade/move-plan'
import { readOldData } from '../../../src/shared/upgrade/old-data'
import { seedFolder } from '../../fixtures/upgrade/shapes'
import { fleet, machinesOver, memoryStore } from './harness'

function planOf(configs: unknown) {
  const ssh = fleet()
  const m = machinesOver(ssh, memoryStore())
  return { plan: movePlan(configs, readOldData({ configs, sessionState: null, settings: null }), m), ssh }
}
const stable = (): unknown => JSON.parse(seedFolder('stable-2.1.2')['configs.json']!)
const ssh = (id: string, host: string, cfg: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, label: id, sessionType: 'ssh', provider: 'claude', sshConfig: { host, port: 22, username: 'dev', remotePath: '~', ...cfg },
})

describe('a machine row lists the containers its configs name', () => {
  it('the seed\'s Linux machine: its two containers, in the order their first configs (by id) name them', () => {
    const { plan } = planOf(stable())
    const row = plan.rows.find((r) => r.target === 'dev@linux1.example:22')!
    expect(row.containers).toEqual(['ccc-test', 'web'])
  })

  it('a machine whose configs name no container has no containers field', () => {
    const { plan } = planOf(stable())
    const row = plan.rows.find((r) => r.target === 'dev@linux2.example:22')!
    expect(row).not.toHaveProperty('containers')
  })

  it('a container that does not read is no line (the config keeps its own reason)', () => {
    const { plan } = planOf([ssh('a', 'box.lan', { runtime: { type: 'container', container: 'web;rm -rf' } })])
    expect(plan.rows[0]).not.toHaveProperty('containers')
  })

  it('a refused machine lists none: nothing can be put under it', () => {
    const { plan } = planOf([ssh('a', 'bad host.example', { runtime: { type: 'container', container: 'web' } })])
    expect(plan.rows.every((r) => r.state === 'refused')).toBe(true)
    expect(plan.rows.every((r) => !('containers' in r))).toBe(true)
  })

  it('the same container name on two machines is a line under each', () => {
    const { plan } = planOf([ssh('a', 'one.lan', { runtime: { type: 'container', container: 'x' } }), ssh('b', 'two.lan', { runtime: { type: 'container', container: 'x' } })])
    expect(plan.rows.map((r) => r.containers)).toEqual([['x'], ['x']])
  })

  it('the plan reaches nothing: no ssh at all', () => {
    const { ssh: fake } = planOf(stable())
    expect(fake.calls).toHaveLength(0)
  })
})
