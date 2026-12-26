/**
 * [host] The Services walk's sample figures of the app's processes
 * (scripts/guide-walks/running/services.cjs): read by the app's own grouping
 * they are a few percent and a few hundred MB that add up, they are put where
 * the app reads its processes, and a run that did not take them fails.
 *
 * Nothing is started: the text the main process would run is run here with a
 * made-up app.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { groupAppUsage, type AppMetric } from '../../../src/main/services/app-usage'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const hook = createRequire(join(WALKS, 'record.cjs'))('./running/services.cjs') as {
  (given: { main: (body: string) => Promise<unknown> }): Promise<void>
  SHARES: Record<string, { cpu: number; mb: number }>
  sampled: (list: AppMetric[], seconds: number, shares: Record<string, { cpu: number; mb: number }>) => AppMetric[]
}
const proc = (pid: number, type: string): AppMetric => ({ pid, type, creationTime: 1, cpu: { cumulativeCPUUsage: 40 }, memory: { workingSetSize: 900_000 } })
const LIST = [proc(1, 'Browser'), proc(2, 'Tab'), proc(3, 'GPU'), proc(4, 'Utility'), proc(5, 'Tab')]
const MB = 1024 * 1024

describe('the Services walk\'s sample figures', () => {
  it('read by the app\'s own grouping are a few percent and a few hundred MB, sums that add up', () => {
    const use = groupAppUsage(hook.sampled(LIST, 10, hook.SHARES), hook.sampled(LIST, 10.4, hook.SHARES), 400, 1)
    expect(use.main).toEqual({ cpu: 90, mem: 186 * MB })
    expect(use.window).toEqual({ cpu: 160, mem: 248 * MB })
    expect(use.gpu).toEqual({ cpu: 70, mem: 132 * MB })
  })

  it('are put where the app reads its processes, in the main process', async () => {
    let sent = ''
    await hook({ main: async (body) => { sent = body; return 'given' } })
    const app = { getAppMetrics: () => LIST }
    const said = new Function('require', sent)((name: string) => { expect(name).toBe('electron'); return { app } }) as string
    expect(said).toBe('given')
    expect(app.getAppMetrics().map((m) => m.memory.workingSetSize)).toEqual([186 * 1024, 248 * 1024, 132 * 1024, 0, 0])
  })

  it('that were not taken fail the walk', async () => {
    await expect(hook({ main: async () => undefined })).rejects.toThrow(/not given/)
  })
})
