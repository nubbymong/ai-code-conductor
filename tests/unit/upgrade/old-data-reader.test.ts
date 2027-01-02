/**
 * The upgrade migration's reader of old data (2.1.3-beta.38): the one module
 * that turns the files an older build left into data, and outlives the old
 * session code (beta.39 deletes it). Read from the seeds as 2.1.2 and the
 * latest beta wrote them (tests/fixtures/upgrade), every field by hand.
 *
 * PURE: no file is written; the inputs are frozen and compared after.
 */
import { describe, it, expect } from 'vitest'
import { readOldData, type OldConfig, type OldData } from '../../../src/shared/upgrade/old-data'
import { SAVED, SEED_LOCAL, SEED_MACHINES, SEED_SSH, secondProviderId, seedFolder, type SeedName } from '../../fixtures/upgrade/shapes'

function filesOf(name: SeedName): { configs: unknown; sessionState: unknown; settings: unknown } {
  const f = seedFolder(name)
  return {
    configs: JSON.parse(f['configs.json']!),
    sessionState: JSON.parse(f['session-state.json']!),
    settings: JSON.parse(f['settings.json']!),
  }
}

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v as object)) deepFreeze((v as Record<string, unknown>)[k])
    Object.freeze(v)
  }
  return v
}

const byId = (d: OldData, id: string): OldConfig => {
  const c = d.configs.find((x) => x.id === id)
  if (!c) throw new Error(`no config ${id}`)
  return c
}

describe.each(['stable-2.1.2', 'beta-latest'] as const)('the reader, from the %s seed', (seed) => {
  const files = deepFreeze(filesOf(seed))
  const before = JSON.stringify(files)
  const data = readOldData(files)

  it('reads every config, local and SSH, and skips none', () => {
    expect(data.configs.map((c) => c.id).sort()).toEqual([...Object.keys(SEED_LOCAL), ...Object.keys(SEED_SSH)].sort())
    expect(data.skipped).toEqual({ configs: 0, tabs: 0, leftRunning: 0 })
  })

  it('a Standard key config: every field', () => {
    expect(byId(data, 'cfg-l1-key')).toEqual({
      id: 'cfg-l1-key', label: 'l1-key', where: 'ssh', provider: 'claude', terminalOnly: false, account: 'prof-a',
      ssh: {
        host: 'linux1.example', port: 22, user: 'dev', folder: '~/work', connection: 'ssh', connectionSaved: true,
        password: false, postCommand: null, sudoPassword: false, container: null, containerUnread: false, runtime: null,
        system: 'auto', droppedAtLoad: [],
      },
    })
  })

  it('an absent detachable reads SSH Persistent, as 2.1.2 defaulted it; a saved one reads as saved', () => {
    expect(byId(data, 'cfg-l1-persistent').ssh).toMatchObject({ connection: 'persistent', connectionSaved: false })
    expect(byId(data, 'cfg-l1-persistent-chosen').ssh).toMatchObject({ connection: 'persistent', connectionSaved: true })
    expect(byId(data, 'cfg-l1-key').ssh).toMatchObject({ connection: 'ssh', connectionSaved: true })
  })

  it('the legacy docker post-connect line reads as its container, with its badge field', () => {
    expect(byId(data, 'cfg-l1-docker').ssh).toMatchObject({
      postCommand: 'docker exec -it ccc-test bash',
      container: { from: 'line', engine: 'docker', name: 'ccc-test', sudo: false, mode: 'exec', dir: null, shell: 'bash', badge: 'ccc-test' },
      containerUnread: false,
    })
    expect(byId(data, 'cfg-l1-docker-sudo').ssh).toMatchObject({
      connection: 'persistent', sudoPassword: true,
      container: { from: 'line', engine: 'docker', name: 'ccc-test', sudo: true, badge: 'ccc-test' },
    })
  })

  it('the structured runtime reads as its container; one the app does not compose reads as unread', () => {
    expect(byId(data, 'cfg-l1-runtime').ssh).toMatchObject({
      container: { from: 'runtime', engine: 'docker', name: 'web', sudo: false, mode: 'exec', dir: null, shell: 'bash', badge: null },
      containerUnread: false, runtime: { type: 'container', container: 'web' },
    })
    expect(byId(data, 'cfg-l1-runtime-bad').ssh).toMatchObject({ container: null, containerUnread: true })
  })

  it('a saved password, a post-connect command and a saved sudo password', () => {
    expect(byId(data, 'cfg-pw-password')).toMatchObject({ account: 'prof-b', ssh: { password: true, sudoPassword: false } })
    expect(byId(data, 'cfg-l1-sudo-named').ssh).toMatchObject({ postCommand: 'sudo systemctl start app', sudoPassword: true, password: false })
    expect(byId(data, 'cfg-win-rem').ssh).toMatchObject({ postCommand: 'rem setup', system: 'auto' })
  })

  it('the remote system: auto, and Windows where the config says so', () => {
    expect(byId(data, 'cfg-wos-key').ssh).toMatchObject({ system: 'windows' })
    expect(byId(data, 'cfg-l1-key').ssh).toMatchObject({ system: 'auto' })
  })

  it('Claude Code, the second assistant and Terminal only, here and on a machine', () => {
    expect(byId(data, 'cfg-local-claude')).toMatchObject({ where: 'local', provider: 'claude', terminalOnly: false, ssh: null, account: null })
    expect(byId(data, 'cfg-local-second')).toMatchObject({ where: 'local', provider: secondProviderId(), terminalOnly: false, ssh: null })
    expect(byId(data, 'cfg-local-term')).toMatchObject({ where: 'local', terminalOnly: true, ssh: null })
    expect(byId(data, 'cfg-l1-second')).toMatchObject({ where: 'ssh', provider: secondProviderId(), account: null })
    expect(byId(data, 'cfg-l1-term')).toMatchObject({ where: 'ssh', terminalOnly: true })
  })

  it('every SSH config of the seed is its shape on its machine, as the shared list says', () => {
    for (const [id, s] of Object.entries(SEED_SSH)) {
      const cfg = SAVED[s.shape].cfg as Record<string, unknown>
      const ssh = byId(data, id).ssh!
      expect(ssh.host, id).toBe(SEED_MACHINES[s.machine].host)
      expect(ssh.connection, id).toBe(cfg.detachable === false ? 'ssh' : 'persistent')
      expect(ssh.password, id).toBe(cfg.hasPassword === true)
      expect(ssh.sudoPassword, id).toBe(cfg.hasSudoPassword === true)
      expect(ssh.postCommand, id).toBe(typeof cfg.postCommand === 'string' ? cfg.postCommand : null)
      expect(ssh.system, id).toBe(cfg.remoteOs ?? 'auto')
      expect(byId(data, id).terminalOnly, id).toBe(s.kind === 'terminal')
      expect(byId(data, id).provider === secondProviderId(), id).toBe(s.kind === 'second')
    }
  })

  it('tabs: their config, kind, account and conversation; no mark on a tab saved before 2.1.3-beta.19', () => {
    const tab = (id: string) => data.tabs.find((t) => t.id === id)!
    expect(tab('tab-local')).toMatchObject({ configId: 'cfg-local-claude', where: 'local', mark: null, markDid: null, conversation: '11111111-1111-4111-8111-111111111111', ssh: null })
    expect(tab('tab-l1-persistent')).toMatchObject({ configId: 'cfg-l1-persistent', where: 'ssh', mark: null, conversation: '22222222-2222-4222-8222-222222222222', ssh: { connection: 'persistent', host: 'linux1.example' } })
    expect(tab('tab-l1-key')).toMatchObject({ account: 'prof-a', mark: null, conversation: null })
    expect(tab('tab-l1-docker').ssh).toMatchObject({ container: { from: 'line', name: 'ccc-test' } })
    expect(tab('tab-l1-term')).toMatchObject({ terminalOnly: true })
    if (seed === 'stable-2.1.2') expect(data.tabs.every((t) => t.mark === null)).toBe(true)
  })

  it('left-running sessions: tmux is old; each keeps its recorded destination', () => {
    const tmux = data.leftRunning.filter((e) => e.old)
    expect(tmux.map((e) => e.sessionId).sort()).toEqual(['tab-gone-left', 'tab-l1-left'])
    expect(tmux.find((e) => e.sessionId === 'tab-l1-left')).toEqual({
      sessionId: 'tab-l1-left', configId: 'cfg-l1-persistent', host: 'linux1.example', user: 'dev', port: 22, folder: '~/work',
      runtime: { type: 'host' }, mux: 'tmux', old: true, did: null, label: 'l1-persistent', detachedAt: 1760600000000,
    })
  })

  it('the conversations: every tab\'s and every running time\'s', () => {
    expect(data.conversations).toContain('11111111-1111-4111-8111-111111111111')
    expect(data.conversations).toContain('22222222-2222-4222-8222-222222222222')
  })

  it('writes nothing: its inputs are as they were', () => {
    expect(JSON.stringify(files)).toBe(before)
  })
})

describe('the reader, what only the latest beta wrote', () => {
  const data = readOldData(filesOf('beta-latest'))

  it('a tab the helper keeps carries its mark and its machine', () => {
    expect(data.tabs.find((t) => t.id === 'tab-l1-kept')).toMatchObject({ mark: 'helper', markDid: '0123456789abcdef0123456789abcdef', conversation: '33333333-3333-4333-8333-333333333333' })
  })

  it('a session the helper keeps is left-running, and not old', () => {
    expect(data.leftRunning.find((e) => e.sessionId === 'tab-l1-kept')).toMatchObject({ mux: 'helper', old: false, did: '0123456789abcdef0123456789abcdef' })
  })

  it('the saved switch (on) and the update\'s own mark', () => {
    expect(data.switch).toBe('on')
    expect(data.savedForUpdate).toBe('2.1.3-beta.37')
  })
})

describe('the reader, every other case', () => {
  const ssh = (over: Record<string, unknown>) => ({ id: 'c1', label: 'C', sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'h.example', port: 22, username: 'u', remotePath: '~', ...over } })

  it('the switch: never saved, saved on, saved off', () => {
    expect(readOldData({ configs: [], sessionState: null, settings: filesOf('stable-2.1.2').settings }).switch).toBe('never')
    expect(readOldData({ configs: [], sessionState: null, settings: { remoteSessionsThroughHelper: true } }).switch).toBe('on')
    expect(readOldData({ configs: [], sessionState: null, settings: { remoteSessionsThroughHelper: false } }).switch).toBe('off')
    expect(readOldData({ configs: [], sessionState: null, settings: { remoteSessionsThroughHelper: 'yes' } }).switch).toBe('off')
  })

  it('the two fields the config load drops are named', () => {
    const d = readOldData({ configs: [ssh({ startClaudeAfter: true, connectionFlow: 'manual' })], sessionState: null, settings: null })
    expect(d.configs[0].ssh!.droppedAtLoad).toEqual(['startClaudeAfter', 'connectionFlow'])
  })

  it('a port saved as text reads as its number; one that is not a port reads as 22', () => {
    expect(readOldData({ configs: [ssh({ port: '2222' })], sessionState: null, settings: null }).configs[0].ssh!.port).toBe(2222)
    expect(readOldData({ configs: [ssh({ port: 'x' })], sessionState: null, settings: null }).configs[0].ssh!.port).toBe(22)
  })

  it('a provider never saved reads as the default one, as the config load fills it', () => {
    const c = { id: 'c1', label: 'C', sessionType: 'local' }
    expect(readOldData({ configs: [c], sessionState: null, settings: null }).configs[0].provider).toBe('claude')
  })

  it('a malformed entry is skipped and counted, never thrown', () => {
    const d = readOldData({
      configs: [null, 'x', 7, { label: 'no id' }, { id: 'c2', sessionType: 'ssh' }, { id: 'c3', sessionType: 'ssh', sshConfig: { host: '', username: 'u', port: 22 } }, ssh({})],
      sessionState: { sessions: [null, { label: 'no id' }, { id: 't1', sessionType: 'local', configId: 'c1' }], detachedRemotes: [null, { sessionId: 's1' }, { sessionId: 's2', host: 'h.example', username: 'u', remotePath: '~', mux: 'tmux', label: 'L', detachedAt: 1 }] },
      settings: 'not settings',
    })
    expect(d.configs.map((c) => c.id)).toEqual(['c1'])
    expect(d.tabs.map((t) => t.id)).toEqual(['t1'])
    expect(d.leftRunning.map((e) => e.sessionId)).toEqual(['s2'])
    expect(d.skipped).toEqual({ configs: 6, tabs: 2, leftRunning: 2 })
    expect(d.switch).toBe('never')
  })

  it('files that are not there or not what they should be read as nothing', () => {
    for (const bad of [null, undefined, 'x', 7, {}]) {
      const d = readOldData({ configs: bad, sessionState: bad, settings: bad })
      expect(d.configs).toEqual([])
      expect(d.tabs).toEqual([])
      expect(d.leftRunning).toEqual([])
    }
  })

  it('an entry recorded before its port and runtime were (2.1.0) keeps them absent', () => {
    const d = readOldData({ configs: [], settings: null, sessionState: { sessions: [], detachedRemotes: [{ sessionId: 's1', configId: 'c1', host: 'h.example', username: 'u', remotePath: '~', mux: 'tmux', label: 'L', detachedAt: 1 }] } })
    expect(d.leftRunning[0]).toMatchObject({ port: null, runtime: null, old: true })
  })
})
