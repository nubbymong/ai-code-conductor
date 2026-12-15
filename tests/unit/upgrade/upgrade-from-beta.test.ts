/**
 * The upgrade migration from the latest beta (2.1.3-beta.37), below the
 * window (2.1.3-beta.38): the seed as that beta left it (a tab the helper
 * keeps, its kept session, the old switch saved on, the update's own mark,
 * two machines added: one with this build's helper, one with an older),
 * loaded by the REAL config-manager, then the reader, the plan, the engine
 * against the REAL machines list over fake ssh, and the REAL route of
 * every config. Each outcome is written by hand.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

vi.mock('../../../src/main/ipc/setup-handlers', async () => {
  const { resources } = await import('./harness')
  return { getResourcesDirectory: () => resources.dir, registerSetupHandlers: () => {} }
})

import { loadAllConfig } from '../../../src/main/config-manager'
import { readOldData } from '../../../src/shared/upgrade/old-data'
import { moveEngine } from '../../../src/main/upgrade/move-engine'
import type { MoveRecord } from '../../../src/main/upgrade/move-record'
import { SEED_SSH, type SeedMachine } from '../../fixtures/upgrade/shapes'
import { dropSeed, fleet, machinesOver, memoryStore, putSeed } from './harness'
import { routeOf, type Outcome } from './route-table'

type Data = ReturnType<typeof loadAllConfig>['data']

const configsOn = (machine: SeedMachine) => Object.entries(SEED_SSH).filter(([, s]) => s.machine === machine).map(([id]) => ({ configId: id, label: id.slice(4) }))
const L1 = '0123456789abcdef0123456789abcdef'
const MAC = 'fedcba9876543210fedcba9876543210'

describe('from the latest beta: the seed, the page, every config after it', () => {
  let seed: ReturnType<typeof putSeed>
  let data: Data
  const ssh = fleet()
  let m: ReturnType<typeof machinesOver>
  const mark = { text: null as string | null }
  const logs: string[] = []
  let engine: ReturnType<typeof moveEngine>

  beforeAll(() => {
    seed = putSeed('beta-latest')
    m = machinesOver(ssh, memoryStore(seed.machines))
    const loaded = loadAllConfig()
    expect(loaded.readFailed).toBe(false)
    data = loaded.data
    engine = moveEngine({
      files: () => ({ configs: data.configs, sessionState: data.sessionState, settings: data.settings, read: true }),
      machines: () => m,
      mark: { present: () => mark.text !== null, read: () => mark.text, write: (t) => { mark.text = t; return true } },
      version: () => '2.1.3-beta.38', now: () => 1_765_000_000_000, log: (l) => { logs.push(l) },
    })
  })
  afterAll(() => dropSeed())

  it('the load rewrites none of the three old files', () => {
    for (const f of ['configs.json', 'session-state.json', 'settings.json']) expect(readFileSync(join(seed.config, f), 'utf8'), f).toBe(seed.texts[f])
  })

  it('the plan: the two machines the beta added read Added (the older helper\'s too); the kept session is not offered', () => {
    const plan = engine.plan()
    expect(plan.due).toBe(true)
    expect(plan.rows.map((r) => [r.target, r.state, r.did ?? r.installConfig ?? r.code])).toEqual([
      ['dev@linux1.example:22', 'added', L1],
      ['dev@mac1.example:22', 'added', MAC],
      ['dev@win1.example:22', 'needsHelper', 'cfg-win-cd'],
      ['dev@win2.example:22', 'needsHelper', 'cfg-wos-key'],
      ['dev@linux2.example:22', 'needsHelper', 'cfg-skip-key'],
      ['dev@linux3.example:22', 'needsHelper', 'cfg-gone-persistent'],
      ['dev@linux4.example:22', 'needsHelper', 'cfg-pw-password'],
      ['dev@linux5.example:22', 'refused', 'password-not-usable'],
      ['dev@bad host.example:22', 'refused', 'target-refused'],
    ])
    expect(plan.rows[0].configs).toEqual(configsOn('l1'))
    expect(plan.left.map((l) => l.sessionId)).toEqual(['tab-l1-left', 'tab-gone-left'])
    expect(ssh.calls).toEqual([])
  })

  it('the counts line names the switch the beta saved, and no host or user', () => {
    // The machine the beta added gets its entries at this start (the containers pass), by counts only.
    expect(logs.filter((l) => !l.startsWith('[upgrade] containers'))).toEqual([`[upgrade] old configs: machines 9, configs ${Object.keys(SEED_SSH).length}, left-running 2, left elsewhere 0, skipped entries 0, switch saved on; page due`])
    expect(logs.filter((l) => l.startsWith('[upgrade] containers'))).toEqual([
      "[upgrade] containers: a config's settings for a container differ from the entry its machine keeps for it (sudo, start and sh are kept where any config has them); it reads that entry",
      "[upgrade] containers: a config's settings for a container differ from the entry its machine keeps for it (sudo, start and sh are kept where any config has them); it reads that entry",
      '[upgrade] containers: entries written 2, machines 1',
    ])
    expect(logs.join('\n')).not.toMatch(/example|dev@|ccc-test|web/)
  })

  it('Install of the saved password\'s machine adds it; the page is passed; the mark keeps each answer', async () => {
    const q = await m.prepare(data.configs, 'cfg-pw-password')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    expect(new Set(ssh.hosts)).toEqual(new Set(['linux4.example']))
    expect(engine.pass([])).toBe(true)
    expect((JSON.parse(mark.text!) as MoveRecord).targets).toEqual({
      'dev@linux1.example:22': 'added', 'dev@mac1.example:22': 'added', 'dev@win1.example:22': 'skipped', 'dev@win2.example:22': 'skipped',
      'dev@linux2.example:22': 'skipped', 'dev@linux3.example:22': 'skipped', 'dev@linux4.example:22': 'added',
      'dev@linux5.example:22': 'refused', 'dev@bad host.example:22': 'refused',
    })
  })

  it('every config after the page, through the real route, by hand (the older helper is updated at the tab\'s start)', () => {
    const want: Record<string, Outcome> = {
      'cfg-l1-key': 'helper',
      'cfg-l1-persistent': 'helper',
      'cfg-l1-persistent-chosen': 'helper',
      'cfg-l1-cd': 'helper',
      'cfg-l1-sudo-named': 'helper',
      'cfg-l1-sudo-script': 'helper',
      'cfg-l1-opens': 'postCommandOpens',
      'cfg-l1-runtime': 'helper',
      // A Runtime container beside a command of its own keeps the usual path (the command runs on the machine, then the container step, as 2.1.2 ran it) until a later step runs it before the container.
      'cfg-l1-runtime-cmd': 'containerPostCommand',
      'cfg-l1-runtime-bad': 'containerUnread',
      'cfg-l1-docker': 'helper',
      'cfg-l1-docker-sudo': 'helper',
      'cfg-l1-term': 'helper',
      'cfg-l1-docker-term': 'helper',
      'cfg-l1-second': 'helper',
      'cfg-mac-persistent': 'helper',
      'cfg-win-cd': 'notAdded',
      'cfg-win-sudo': 'notAdded',
      'cfg-win-rem': 'notAdded',
      'cfg-win-percent': 'notAdded',
      'cfg-wos-key': 'notAdded',
      'cfg-skip-key': 'notAdded',
      'cfg-gone-persistent': 'notAdded',
      'cfg-pw-password': 'helper',
      'cfg-pwbad-password': 'notAdded',
      'cfg-bad-key': 'notAdded',
    }
    expect(Object.keys(want).sort()).toEqual(Object.keys(SEED_SSH).sort())
    const old = readOldData({ configs: data.configs, sessionState: data.sessionState, settings: data.settings })
    expect(Object.fromEntries(Object.keys(want).map((id) => [id, routeOf(id, data.configs, old, m)]))).toEqual(want)
    // The same config's other two tabs, each by its own session: the tab the restore brought back (no mark) and the Re-attach of the session the old build left under tmux are attached to by the helper; a new tab of it is kept (above).
    expect(routeOf('cfg-l1-persistent', data.configs, old, m, 'restored')).toBe('restoredUnmarked')
    expect(routeOf('cfg-l1-persistent', data.configs, old, m, 'reattach')).toBe('configUnderTmux')
  })

  it('nothing lost: the kept tab keeps its mark and conversation; the three old files byte for byte', () => {
    const again = loadAllConfig()
    const state = again.data.sessionState as { sessions: Array<{ id: string; remoteVia?: string; remoteDid?: string; resumeUuid?: string }>; detachedRemotes: Array<{ sessionId: string; mux: string }>; savedForUpdate?: unknown }
    expect(state.sessions.find((s) => s.id === 'tab-l1-kept')).toMatchObject({ remoteVia: 'helper', remoteDid: L1, resumeUuid: '33333333-3333-4333-8333-333333333333' })
    expect(state.detachedRemotes.map((e) => [e.sessionId, e.mux])).toEqual((JSON.parse(seed.texts['session-state.json']) as typeof state).detachedRemotes.map((e) => [e.sessionId, e.mux]))
    expect(state.savedForUpdate).toEqual({ fromVersion: '2.1.3-beta.37' })
    for (const f of ['configs.json', 'session-state.json', 'settings.json']) expect(readFileSync(join(seed.config, f), 'utf8'), f).toBe(seed.texts[f])
  })
})
