/**
 * The upgrade migration from the last stable (2.1.2), end to end below the
 * window (2.1.3-beta.38): the seed as 2.1.2 left it, loaded by the REAL
 * config-manager; the reader; the plan; the engine against the REAL
 * machines list over fake ssh (one answer per machine case, harness.ts);
 * then the REAL route of every config. Each outcome is written by hand.
 *
 * What it shows: nothing reaches a machine before its Install press; a
 * Skip reaches nothing; the other system's question is asked again; the
 * mark is written when the page is passed, with each row's answer; and
 * nothing is lost (config ids, tab ids, accounts, conversations; the three
 * old files byte for byte).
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
import type { RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { RemoteActionResult, RemoteConsent } from '../../../src/shared/remote-machines'
import { SEED_SSH, type SeedMachine } from '../../fixtures/upgrade/shapes'
import { dropSeed, fleet, machinesOver, memoryStore, putSeed } from './harness'
import { routeOf, type Outcome } from './route-table'

type Data = ReturnType<typeof loadAllConfig>['data']

const configsOn = (machine: SeedMachine) => Object.entries(SEED_SSH).filter(([, s]) => s.machine === machine).map(([id]) => ({ configId: id, label: id.slice(4) }))

/** The page's Install, as the window presses it: PREPARE, its consent, ADD; the other system's question asked again and answered. */
async function install(m: RemoteMachines, configs: unknown, configId: string): Promise<{ asked: RemoteConsent[]; done: RemoteActionResult }> {
  const asked: RemoteConsent[] = []
  const q = await m.prepare(configs, configId)
  asked.push(q)
  if (!q.ok) return { asked, done: { ok: false, message: q.message } }
  let done = await m.add(q.token)
  if (!done.ok && done.again) { asked.push(done.again); done = await m.add(done.again.token) }
  return { asked, done }
}

describe('from 2.1.2: the seed, the page, every config after it', () => {
  let seed: ReturnType<typeof putSeed>
  let data: Data
  const ssh = fleet()
  const m = machinesOver(ssh, memoryStore())
  const mark = { text: null as string | null }
  const logs: string[] = []
  let engine: ReturnType<typeof moveEngine>

  beforeAll(() => {
    seed = putSeed('stable-2.1.2')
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

  it('the load rewrites none of the three old files (no named load-time rewrite applies to this seed)', () => {
    for (const f of ['configs.json', 'session-state.json', 'settings.json']) expect(readFileSync(join(seed.config, f), 'utf8'), f).toBe(seed.texts[f])
  })

  it('the plan: one row per machine, each by hand; two sessions left under tmux; nothing reached', () => {
    const plan = engine.plan()
    expect(plan.due).toBe(true)
    expect(plan.rows).toEqual([
      { target: 'dev@linux1.example:22', name: 'dev@linux1.example', configs: configsOn('l1'), state: 'needsHelper', installConfig: 'cfg-l1-key', containers: ['ccc-test', 'web'] },
      { target: 'dev@mac1.example:22', name: 'dev@mac1.example', configs: configsOn('mac'), state: 'needsHelper', installConfig: 'cfg-mac-persistent' },
      { target: 'dev@win1.example:22', name: 'dev@win1.example', configs: configsOn('win'), state: 'needsHelper', installConfig: 'cfg-win-cd' },
      { target: 'dev@win2.example:22', name: 'dev@win2.example', configs: configsOn('wos'), state: 'needsHelper', installConfig: 'cfg-wos-key' },
      { target: 'dev@linux2.example:22', name: 'dev@linux2.example', configs: configsOn('skip'), state: 'needsHelper', installConfig: 'cfg-skip-key' },
      { target: 'dev@linux3.example:22', name: 'dev@linux3.example', configs: configsOn('gone'), state: 'needsHelper', installConfig: 'cfg-gone-persistent' },
      { target: 'dev@linux4.example:22', name: 'dev@linux4.example', configs: configsOn('pw'), state: 'needsHelper', installConfig: 'cfg-pw-password' },
      { target: 'dev@linux5.example:22', name: 'dev@linux5.example', configs: configsOn('pwbad'), state: 'refused', code: 'password-not-usable', data: 'the saved password is not on this computer' },
      { target: 'dev@bad host.example:22', name: 'dev@bad host.example', configs: configsOn('bad'), state: 'refused', code: 'target-refused', data: expect.any(String) },
    ])
    expect(plan.left).toEqual([
      { sessionId: 'tab-l1-left', configId: 'cfg-l1-persistent', target: 'dev@linux1.example:22', name: 'dev@linux1.example', label: 'l1-persistent' },
      { sessionId: 'tab-gone-left', configId: 'cfg-gone-persistent', target: 'dev@linux3.example:22', name: 'dev@linux3.example', label: 'gone-persistent' },
    ])
    expect(ssh.calls).toEqual([])
    expect(mark.text).toBeNull()
  })

  it('the one counts line: counts only, never a host or a user', () => {
    // The containers pass logs a line of its own for each config whose container settings differ from the entry it reads (none names it).
    expect(logs.filter((l) => !l.startsWith('[upgrade] containers'))).toEqual([`[upgrade] old configs: machines 9, configs ${Object.keys(SEED_SSH).length}, left-running 2, left elsewhere 0, skipped entries 0, switch never saved; page due`])
    expect(logs.filter((l) => l.startsWith('[upgrade] containers'))).toEqual([
      "[upgrade] containers: a config's settings for a container differ from the entry its machine keeps for it (sudo, start and sh are kept where any config has them); it reads that entry",
      "[upgrade] containers: a config's settings for a container differ from the entry its machine keeps for it (sudo, start and sh are kept where any config has them); it reads that entry",
    ])
    expect(logs.join('\n')).not.toMatch(/example|dev@|ccc-test|web/)
  })

  it('each Install reaches only its own machine, after its press; Skip and an unanswered row reach none', async () => {
    const pressed: Array<[string, string]> = [['cfg-l1-key', 'linux1.example'], ['cfg-mac-persistent', 'mac1.example'], ['cfg-pw-password', 'linux4.example']]
    for (const [configId, host] of pressed) {
      const before = ssh.calls.length
      const r = await install(m, data.configs, configId)
      expect(r.done.ok, `${configId}: ${r.done.message}`).toBe(true)
      expect(new Set(ssh.hosts.slice(before)), configId).toEqual(new Set([host]))
    }
    expect(ssh.hosts).not.toContain('linux2.example')
    expect(ssh.hosts).not.toContain('win1.example')
    expect(ssh.hosts).not.toContain('linux5.example')
    expect(ssh.hosts).not.toContain('bad host.example')
  })

  it('a saved password signs in through the app\'s askpass, never typed', () => {
    expect(ssh.signIn && 'leases' in ssh.signIn ? (ssh.signIn as { leases: Array<{ host: string }> }).leases.map((l) => l.host) : []).toContain('linux4.example')
  })

  it('the other system: nothing sent, the question asked again for its own files, and that answer adds it', async () => {
    const before = ssh.calls.length
    const q = await m.prepare(data.configs, 'cfg-wos-key')
    if (!q.ok) throw new Error(q.message)
    expect(q).toMatchObject({ system: 'windows' })
    const first = await m.add(q.token)
    expect(first).toMatchObject({ ok: false, messageCode: 'other-system' })
    expect(ssh.calls.slice(before).map((c) => c.script)).not.toContain('install')
    if (first.ok || !first.again) throw new Error('no question asked again')
    expect(first.again).not.toHaveProperty('system')
    const done = await m.add(first.again.token)
    expect(done.ok, done.message).toBe(true)
    expect(ssh.calls.slice(before).map((c) => c.script)).toContain('install')
    expect(m.findByTarget({ host: 'win2.example', port: 22, username: 'dev' })).toMatchObject({ os: 'Linux' })
  })

  it('a machine not reached says so, and adds nothing', async () => {
    const r = await install(m, data.configs, 'cfg-gone-persistent')
    expect(r.done.ok).toBe(false)
    expect(r.done.message).toContain('linux3.example could not be reached')
    expect(m.findByTarget({ host: 'linux3.example', port: 22, username: 'dev' })).toBeUndefined()
  })

  it('passing the page writes the mark: each row\'s answer, no secret, no folder', () => {
    expect(engine.pass(['dev@linux3.example:22'])).toBe(true)
    const rec = JSON.parse(mark.text!) as MoveRecord
    expect(rec).toEqual({
      v: 1, version: '2.1.3-beta.38', at: 1_765_000_000_000, asked: true, containers: true,
      targets: {
        'dev@linux1.example:22': 'added', 'dev@mac1.example:22': 'added', 'dev@win1.example:22': 'skipped', 'dev@win2.example:22': 'added',
        'dev@linux2.example:22': 'skipped', 'dev@linux3.example:22': 'notReached', 'dev@linux4.example:22': 'added',
        'dev@linux5.example:22': 'refused', 'dev@bad host.example:22': 'refused',
      },
    })
    expect(mark.text).not.toMatch(/~|\/home|work|password|sudo/i)
  })

  it('once passed, the page is never due again', () => {
    expect(engine.plan()).toEqual({ due: false, rows: [], left: [] })
  })

  it('every config after the page, through the real route, by hand', () => {
    const want: Record<string, Outcome> = {
      'cfg-l1-key': 'helper',
      'cfg-l1-persistent': 'helper',
      'cfg-l1-persistent-chosen': 'helper',
      'cfg-l1-cd': 'helper',
      'cfg-l1-sudo-named': 'helper',
      'cfg-l1-sudo-script': 'helper',
      'cfg-l1-opens': 'postCommandOpens',
      // 2.1.3-beta.39 (containers under machines): a container config goes through the helper placed in it.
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
      'cfg-wos-key': 'helper',
      'cfg-skip-key': 'notAdded',
      'cfg-gone-persistent': 'notAdded',
      'cfg-pw-password': 'helper',
      'cfg-pwbad-password': 'notAdded',
      'cfg-bad-key': 'notAdded',
    }
    expect(Object.keys(want).sort()).toEqual(Object.keys(SEED_SSH).sort())
    const old = readOldData({ configs: data.configs, sessionState: data.sessionState, settings: data.settings })
    const got = Object.fromEntries(Object.keys(want).map((id) => [id, routeOf(id, data.configs, old, m)]))
    expect(got).toEqual(want)
    // The same config's other two tabs, each by its own session: the tab the restore brought back (no mark) and the Re-attach of the session 2.1.2 left under tmux are attached to by the helper; a new tab of it is kept (above).
    expect(routeOf('cfg-l1-persistent', data.configs, old, m, 'restored')).toBe('restoredUnmarked')
    expect(routeOf('cfg-l1-persistent', data.configs, old, m, 'reattach')).toBe('configUnderTmux')
  })

  it('nothing lost: every config, tab, account and conversation reads again; the three old files byte for byte', () => {
    const again = loadAllConfig()
    expect(again.readFailed).toBe(false)
    const ids = (v: unknown) => (Array.isArray(v) ? v.map((x) => (x as { id: string }).id) : [])
    expect(ids(again.data.configs)).toEqual(ids(JSON.parse(seed.texts['configs.json'])))
    const state = again.data.sessionState as { sessions: Array<{ id: string; resumeUuid?: string; profileId?: string }>; detachedRemotes: Array<{ sessionId: string }> }
    const was = JSON.parse(seed.texts['session-state.json']) as typeof state
    expect(state.sessions.map((s) => [s.id, s.resumeUuid ?? null, s.profileId ?? null])).toEqual(was.sessions.map((s) => [s.id, s.resumeUuid ?? null, s.profileId ?? null]))
    expect(state.detachedRemotes.map((e) => e.sessionId)).toEqual(was.detachedRemotes.map((e) => e.sessionId))
    const accounts = (v: unknown) => (v as Array<Record<string, unknown>>).map((c) => [c.id, c.profileId ?? null, c.providerAccountId ?? null])
    expect(accounts(again.data.configs)).toEqual(accounts(JSON.parse(seed.texts['configs.json'])))
    for (const f of ['configs.json', 'session-state.json', 'settings.json']) expect(readFileSync(join(seed.config, f), 'utf8'), f).toBe(seed.texts[f])
  })
})
