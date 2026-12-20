// @vitest-environment jsdom
// restoreSavedSessions (lifted out of App.tsx by #615) had no test of its own:
// the final adversarial pass on 2.1.1 ran four mutants against it -- the
// unsettled ref never cleared, markRestored dropped, the persistent-SSH probe
// filter flipped, the reachability ping dropped -- and all four stayed green
// across the whole renderer suite. Each case below is one of those mutants,
// plus the neighbouring wiring the same lift carried.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SessionState, SavedSession, DetachedRemote } from '../../../src/shared/types'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'

// Typed with its argument, so a case reads what was written (save.mock.calls[n][0]).
const save = vi.fn(async (_state: SessionState) => true)
// The save-time resume-target lookup, set per case (null:
// the lookup finds nothing).
type Target = { uuid: string; cwd: string } | null
let lookup: (id: string) => Promise<Target> = async () => null
/** What main is told the restore brought back, with the
 *  store's sessions at that moment. */
const tabsToldRestored: Array<{ tabs: Array<{ id: string; cwd?: string }>; inStore: string[] }> = []
/** The ids main is told an after-update restore brings
 *  back (pty:tabsComingBack), with the store's sessions at that moment. */
const tabsToldComingBack: Array<{ ids: string[]; inStore: string[] }> = []
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  session: { save, clear: vi.fn(async () => true), load: vi.fn(), hasSaved: vi.fn() },
  logsdb: { getResumeTarget: (id: string) => lookup(id) },
  pty: {
    tabsRestored: (tabs: Array<{ id: string; cwd?: string }>) => { tabsToldRestored.push({ tabs: structuredClone(tabs), inStore: useSessionStore.getState().sessions.map((s) => s.id) }) },
    tabsComingBack: (ids: string[]) => { tabsToldComingBack.push({ ids: structuredClone(ids), inStore: useSessionStore.getState().sessions.map((s) => s.id) }) },
  },
}

const { restoreSavedSessions, buildSessionState, buildSessionStateWithResumeTargets, hydrateDetachedFromSavedState, markSavedForUpdate, restoreOfferAtStart, tellMainTabsComingBack } = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
// 2.1.3-beta.25 phase 2: which provider runs on another machine through the
// session helper only is the renderer provider registry's answer, composed
// here as the app composes it at load (providers/compose-at-load.ts).
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { _resetRendererProviderRegistryForTest, registerRendererProvider } = await import('../../../src/renderer/providers/core')
const { claudeDescriptor } = await import('../../../src/renderer/providers/claude')
const { codexDescriptor } = await import('../../../src/renderer/providers/codex')
composeRendererProviders()

const KEY = IDENTITY_COLOR_KEYS[0]
const saved = (o: Partial<SavedSession> & { id: string }): SavedSession => ({
  label: o.id,
  workingDirectory: 'C:/work',
  color: '#89B4FA',
  identityColorKey: KEY, // already keyed: the colour migration leaves it alone
  sessionType: 'local',
  provider: 'claude',
  ...o,
})
const state = (sessions: SavedSession[], extra: Partial<SessionState> = {}): SessionState => ({
  sessions,
  activeSessionId: sessions[0]?.id ?? null,
  savedAt: 1_700_000_000_000,
  ...extra,
})
const remote: DetachedRemote = {
  sessionId: 'left-1', configId: 'cfg-9', host: 'pi.local', username: 'dev', remotePath: '~/work',
  mux: 'tmux', label: 'pi', detachedAt: 1_700_000_000_000,
}
// configId null = a session with NO saved config (undefined would take the default)
const ssh = (id: string, sshConfig: Partial<NonNullable<SavedSession['sshConfig']>>, configId: string | null = 'cfg-1'): SavedSession =>
  saved({
    id,
    configId: configId ?? undefined,
    sessionType: 'ssh',
    sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', hasPassword: false, ...sshConfig } as SavedSession['sshConfig'],
  })

const deps = () => ({
  probeGoneSessions: vi.fn(async (_s: Array<{ id: string; configId?: string }>) => [] as string[]),
  pingAllDetachedHosts: vi.fn(async () => {}),
})
const ref = () => ({ current: true })
const originalRestore = useSessionStore.getState().restoreSessions
const originalUpdate = useSessionStore.getState().updateSession
const updateSettings = vi.fn(async () => undefined)
const reconcile = vi.fn()

beforeEach(() => {
  save.mockClear()
  save.mockResolvedValue(true)
  lookup = async () => null
  updateSettings.mockClear()
  reconcile.mockClear()
  // Both store methods a case may replace are reset here, so a failed
  // assertion mid-case cannot leave a wrapper behind for the next one.
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true, restoreSessions: originalRestore, updateSession: originalUpdate })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings })
  useDetachedRemotesStore.setState({ entries: [] })
  useCommandBarStore.setState({ reconcile })
})

describe('restoreSavedSessions -- the restore lands', () => {
  it('puts the saved sessions in the store, active id included, and reports success', async () => {
    const r = ref()
    const ok = await restoreSavedSessions(state([saved({ id: 'a' }), saved({ id: 'b' })], { activeSessionId: 'b' }), r, deps())
    expect(ok).toBe(true)
    const s = useSessionStore.getState()
    expect(s.sessions.map((x) => x.id)).toEqual(['a', 'b'])
    expect(s.activeSessionId).toBe('b')
    expect(s.isRestoring).toBe(false)
  })

  it('tells main once which tabs came back, all of them, as the store holds them (a session an update kept for a tab not on screen then waits for it); B1d: a local agent tab with its configured folder, as its view gives it to its launch', async () => {
    tabsToldRestored.length = 0
    await restoreSavedSessions(state([
      saved({ id: 'a' }),
      saved({ id: 'b', provider: 'codex', workingDirectory: 'D:/repo' }),
      saved({ id: 'c', shellOnly: true }),
      ssh('d', {}),
      saved({ id: 'e', workingDirectory: '' }),
      saved({ id: 'f', workingDirectory: `C:/${'x'.repeat(4094)}` }),
    ], { activeSessionId: 'a' }), ref(), deps())
    expect(tabsToldRestored).toEqual([{
      tabs: [{ id: 'a', cwd: 'C:/work' }, { id: 'b', cwd: 'D:/repo' }, { id: 'c' }, { id: 'd' }, { id: 'e' }, { id: 'f' }],
      inStore: ['a', 'b', 'c', 'd', 'e', 'f'],
    }])
  })

  it('MUTANT 1: clears the unsettled ref once the restore has landed (a zero-session close may then clear the file)', async () => {
    const r = ref()
    await restoreSavedSessions(state([saved({ id: 'a' })]), r, deps())
    expect(r.current).toBe(false)
  })

  it('MUTANT 2: marks every restored session as restored-this-run (#446), whatever the resume-account mode', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, resumeAccountMode: 'ask' } })
    await restoreSavedSessions(state([saved({ id: 'a' }), saved({ id: 'b' })]), ref(), deps())
    const gate = useAccountGateStore.getState()
    expect(gate.wasRestored('a')).toBe(true)
    expect(gate.wasRestored('b')).toBe(true)
  })

  it("predetermines the account under the default 'auto-last' and NOT under 'ask' (#446)", async () => {
    await restoreSavedSessions(state([saved({ id: 'a' })]), ref(), deps())
    expect(useAccountGateStore.getState().consumePredetermined('a')).toBe(true)

    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, resumeAccountMode: 'ask' } })
    await restoreSavedSessions(state([saved({ id: 'b' })]), ref(), deps())
    expect(useAccountGateStore.getState().consumePredetermined('b')).toBe(false)
    expect(useAccountGateStore.getState().wasRestored('b')).toBe(true)
  })

  it("the restore after an update with Save sessions skips the account choice even in 'ask'; the same restore without it still asks", async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, resumeAccountMode: 'ask' } })
    await restoreSavedSessions(state([saved({ id: 'a', profileId: 'p2' }), saved({ id: 'b', provider: 'codex' }), saved({ id: 'c', shellOnly: true })]), ref(), { ...deps(), afterUpdate: true })
    for (const id of ['a', 'b', 'c']) {
      expect(useAccountGateStore.getState().wasRestored(id), id).toBe(true)
      expect(useAccountGateStore.getState().consumePredetermined(id), id).toBe(true)
    }
    // A normal relaunch in 'ask': the gate opens per restored session, as before.
    await restoreSavedSessions(state([saved({ id: 'd', profileId: 'p2' })]), ref(), { ...deps(), afterUpdate: false })
    expect(useAccountGateStore.getState().consumePredetermined('d')).toBe(false)
    await restoreSavedSessions(state([saved({ id: 'e', profileId: 'p2' })]), ref(), deps())
    expect(useAccountGateStore.getState().consumePredetermined('e')).toBe(false)
  })

  it('the restore writes the set back without the update mark', async () => {
    const offer = restoreOfferAtStart(markSavedForUpdate(state([saved({ id: 'a' })]), '2.1.3-beta.27'), '2.1.3-beta.28').offer
    await restoreSavedSessions(offer, ref(), { ...deps(), afterUpdate: true })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).not.toHaveProperty('savedForUpdate')
  })

  it('MUTANT 4: fires ONE reachability pass over the rehydrated left-running registry', async () => {
    const d = deps()
    await restoreSavedSessions(state([saved({ id: 'a' })], { detachedRemotes: [remote] }), ref(), d)
    expect(d.pingAllDetachedHosts).toHaveBeenCalledTimes(1)
    expect(useDetachedRemotesStore.getState().entries).toEqual([remote])
  })

  it('persists the restored set immediately (#397: no empty gap on disk) and tolerates a failed save', async () => {
    await restoreSavedSessions(state([saved({ id: 'a' })], { detachedRemotes: [remote] }), ref(), deps())
    expect(save).toHaveBeenCalledTimes(1)
    const written = save.mock.calls[0][0] as unknown as SessionState
    expect(written.sessions.map((s) => s.id)).toEqual(['a'])
    expect(written.detachedRemotes).toEqual([remote])

    save.mockRejectedValueOnce(new Error('disk'))
    const r = ref()
    await expect(restoreSavedSessions(state([saved({ id: 'b' })]), r, deps())).resolves.toBe(true)
    expect(r.current).toBe(false)
  })

  it('sweeps per-session tool hides for the sessions that came back (ADR-018 M3)', async () => {
    await restoreSavedSessions(state([saved({ id: 'a' }), saved({ id: 'b' })]), ref(), deps())
    expect(reconcile).toHaveBeenCalledTimes(1)
    expect(reconcile).toHaveBeenCalledWith(['a', 'b'])
  })

  it('marks the resume picker only for a local, non-shell session with no exact-conversation target', async () => {
    // The picker set is module-level and never cleared, so every id read here
    // is unique to this case (other cases restore 'a'/'b' and leave them in it).
    await restoreSavedSessions(
      state([
        saved({ id: 'pick-local' }),
        saved({ id: 'pick-shell', shellOnly: true }),
        saved({ id: 'pick-exact', resumeUuid: 'u', resumeCwd: 'F:/wt' }),
        ssh('pick-ssh', {}),
      ]),
      ref(),
      deps(),
    )
    expect(shouldUseResumePicker('pick-local')).toBe(true)
    expect(shouldUseResumePicker('pick-shell')).toBe(false)
    expect(shouldUseResumePicker('pick-exact')).toBe(false)
    expect(shouldUseResumePicker('pick-ssh')).toBe(false)
    // the exact target rides the record for TerminalView to consume at spawn
    expect(useSessionStore.getState().getSession('pick-exact')?.resumeUuid).toBe('u')
  })

  it('reads Claude fields from claudeOptions and carries the provider-shape fields (#397 Group 4)', async () => {
    await restoreSavedSessions(
      state([saved({ id: 'a', kind: 'ask', claudeOptions: { model: 'opus', permissionMode: 'plan', extraArgs: '--verbose', loggingEnabled: false } })]),
      ref(),
      deps(),
    )
    const s = useSessionStore.getState().getSession('a')!
    expect(s.kind).toBe('ask')
    expect(s.model).toBe('opus')
    expect(s.permissionMode).toBe('plan')
    expect(s.extraArgs).toBe('--verbose')
    expect(s.loggingEnabled).toBe(false)
    expect(s.status).toBe('idle')
  })

  it('raises the colour-migration notice once when a record had to be keyed, never when it is dismissed', async () => {
    await restoreSavedSessions(state([saved({ id: 'a', identityColorKey: undefined, color: '#89B4FA' })]), ref(), deps())
    expect(updateSettings).toHaveBeenCalledWith({ colourMigrationNoticePending: true })
    expect(useSessionStore.getState().getSession('a')?.identityColorKey).toBeDefined()

    updateSettings.mockClear()
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, colourMigrationNoticeDismissed: true } })
    await restoreSavedSessions(state([saved({ id: 'b', identityColorKey: undefined, color: '#89B4FA' })]), ref(), deps())
    expect(updateSettings).not.toHaveBeenCalled()
  })
})

describe('restoreSavedSessions -- the persistent-SSH liveness probe', () => {
  it('MUTANT 3: probes ONLY persistent SSH sessions -- ssh, with a config, and not detachable:false', async () => {
    const d = deps()
    await restoreSavedSessions(
      state([
        ssh('ssh-persistent', {}),                               // detachable absent = persistent
        ssh('ssh-explicit', { detachable: true }),
        ssh('ssh-ephemeral', { detachable: false }),
        ssh('ssh-no-config', {}, null),
        saved({ id: 'local' }),
      ]),
      ref(),
      d,
    )
    await vi.waitFor(() => expect(d.probeGoneSessions).toHaveBeenCalledTimes(1))
    expect(d.probeGoneSessions).toHaveBeenCalledWith([
      { id: 'ssh-persistent', configId: 'cfg-1' },
      { id: 'ssh-explicit', configId: 'cfg-1' },
    ])
  })

  it('does not probe at all when nothing persistent was restored', async () => {
    const d = deps()
    await restoreSavedSessions(state([saved({ id: 'local' }), ssh('ssh-ephemeral', { detachable: false })]), ref(), d)
    await new Promise((r) => setTimeout(r, 0))
    expect(d.probeGoneSessions).not.toHaveBeenCalled()
  })

  it('flags a session the host confirms gone, and ignores one the user closed while the probe was out', async () => {
    const d = deps()
    // A deferred answer: the probe is still out when the user closes a tab
    // (an immediately-resolved mock would flag both before the close happens
    // and never exercise the guard -- code-quality review, 2.1.1).
    let answer!: (ids: string[]) => void
    d.probeGoneSessions.mockImplementationOnce(() => new Promise<string[]>((r) => { answer = r }))
    await restoreSavedSessions(state([ssh('ssh-gone', {}), ssh('ssh-closed', {}), ssh('ssh-live', {})]), ref(), d)
    await vi.waitFor(() => expect(d.probeGoneSessions).toHaveBeenCalledTimes(1))
    // closed between restore and the probe returning
    useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== 'ssh-closed') })
    const updates: string[] = []
    useSessionStore.setState({ updateSession: (id, u) => { updates.push(id); originalUpdate(id, u) } })
    answer(['ssh-gone', 'ssh-closed'])
    await vi.waitFor(() => expect(useSessionStore.getState().getSession('ssh-gone')?.sshRemoteReattachGone).toBe(true))
    expect(updates).toEqual(['ssh-gone'])
    expect(useSessionStore.getState().getSession('ssh-live')?.sshRemoteReattachGone).toBeUndefined()
    expect(useSessionStore.getState().getSession('ssh-closed')).toBeUndefined()
  })
})

describe('restoreSavedSessions -- the restore does NOT land', () => {
  it('reports failure and leaves the unsettled ref set, so a close keeps the saved file', async () => {
    useSessionStore.setState({ restoreSessions: () => { throw new Error('store exploded') } })
    const r = ref()
    const d = deps()
    const ok = await restoreSavedSessions(state([saved({ id: 'a' })], { detachedRemotes: [remote] }), r, d)
    expect(ok).toBe(false)
    expect(r.current).toBe(true)
    expect(save).not.toHaveBeenCalled()
    expect(d.pingAllDetachedHosts).not.toHaveBeenCalled()
  })
})

describe('restoreSavedSessions -- a session whose provider cannot launch (walk fix N2)', () => {
  const setProviders = (over: { claudeEnabled?: boolean; codexEnabled?: boolean }) =>
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...over }, updateSettings })
  const three = () => state([
    saved({ id: 'cx', configId: 'cfg-cx', provider: 'codex', codexOptions: { permissionsPreset: 'standard' } }),
    saved({ id: 'cl', configId: 'cfg-cl' }),
    saved({ id: 'sh', configId: 'cfg-sh', shellOnly: true }),
  ])

  it('Codex off or not set up: its session comes back Not started, so its config is not running before the tab is first viewed; the others still count', async () => {
    const { runningConfigCounts } = await import('../../../src/renderer/components/sidebar/savedConfigsView')
    for (const answer of [{ codexEnabled: false }, {}]) {
      useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true })
      setProviders({ claudeEnabled: true, ...answer })
      await restoreSavedSessions(three(), ref(), deps())
      const s = useSessionStore.getState()
      expect(s.getSession('cx')!.neverStarted, JSON.stringify(answer)).toBe(true)
      expect(s.getSession('cl')!.neverStarted).toBeUndefined()
      expect(s.getSession('sh')!.neverStarted).toBeUndefined()
      expect([...runningConfigCounts(s.sessions)].sort()).toEqual([['cfg-cl', 1], ['cfg-sh', 1]])
    }
  })

  it('the same rule for Claude: with Claude Code off its sessions come back Not started; a terminal-only one and a Codex one that can launch still count', async () => {
    setProviders({ claudeEnabled: false, codexEnabled: true })
    await restoreSavedSessions(three(), ref(), deps())
    const s = useSessionStore.getState()
    expect(s.getSession('cl')!.neverStarted).toBe(true)
    expect(s.getSession('cx')!.neverStarted).toBeUndefined()
    expect(s.getSession('sh')!.neverStarted).toBeUndefined()
  })

  it('every provider on: nothing comes back Not started (the one-at-a-time rule counts them all from the restore)', async () => {
    setProviders({ claudeEnabled: true, codexEnabled: true })
    await restoreSavedSessions(three(), ref(), deps())
    expect(useSessionStore.getState().sessions.map((x) => x.neverStarted)).toEqual([undefined, undefined, undefined])
  })
})

describe('restoreSavedSessions -- the Codex account binding (WP2 commit 6)', () => {
  it("a reopened Codex session keeps its providerAccountId, and saves it again; a Claude session never carries one", async () => {
    const { buildSessionState } = await import('../../../src/renderer/session-persistence')
    const codex = saved({ id: 'cx', provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, providerAccountId: 'acc-work' })
    const claude = saved({ id: 'cl', providerAccountId: 'acc-stray' })
    await restoreSavedSessions(state([codex, claude]), ref(), deps())
    const s = useSessionStore.getState()
    expect(s.getSession('cx')!.providerAccountId).toBe('acc-work')
    expect(s.getSession('cl')!.providerAccountId).toBeUndefined()
    const again = buildSessionState().sessions
    expect(again.find((x) => x.id === 'cx')!.providerAccountId).toBe('acc-work')
    expect(again.find((x) => x.id === 'cl')!.providerAccountId).toBeUndefined()
  })
})

describe('restoreSavedSessions -- the indexing opt-out (P3.12, row 31)', () => {
  it('a Codex session comes back with its config\'s opt-out (codexOptions.loggingEnabled); a Claude one with claudeOptions\', as before', async () => {
    await restoreSavedSessions(state([
      saved({ id: 'cx', provider: 'codex', codexOptions: { permissionsPreset: 'read-only', loggingEnabled: false } }),
      saved({ id: 'cx-default', provider: 'codex', codexOptions: { permissionsPreset: 'read-only' } }),
      saved({ id: 'cl', provider: 'claude', claudeOptions: { loggingEnabled: false } }),
    ]), ref(), deps())
    const by = (id: string) => useSessionStore.getState().sessions.find((x) => x.id === id)!
    expect(by('cx').loggingEnabled).toBe(false)
    expect(by('cx-default').loggingEnabled).toBeUndefined()
    expect(by('cl').loggingEnabled).toBe(false)
  })
})

// main's session:save carries a session's conversation
// forward when a save-time lookup fails (session-resume-enrich.ts, pinned in
// tests/unit/main/). What it needs from the renderer: the restore's immediate
// save hands it each restored target before the spawn takes it, and from then
// on the renderer sends only the record's own target. A renderer copy of the
// target would go stale after /clear or /resume inside the tab and beat
// main's newer one; these pin that there is none.
describe('restoreSavedSessions -- the conversation target main carries', () => {
  const T1 = { uuid: '97f30254-1111-4111-8111-111111111111', cwd: 'F:/platform_v9' }
  const T2 = { uuid: '8923cf93-2222-4222-8222-222222222222', cwd: 'F:/platform_v9' }
  const withTarget = (id: string, t: { uuid: string; cwd: string }, o: Partial<SavedSession> = {}): SavedSession =>
    saved({ id, resumeUuid: t.uuid, resumeCwd: t.cwd, ...o })
  /** What TerminalView does at a restored session's first spawn. */
  const consume = (id: string) => useSessionStore.getState().updateSession(id, { resumeUuid: undefined, resumeCwd: undefined })
  const targetOf = (s: SessionState, id: string) => {
    const r = s.sessions.find((x) => x.id === id)
    return r ? { uuid: r.resumeUuid, cwd: r.resumeCwd } : undefined
  }
  const none = { uuid: undefined, cwd: undefined }

  it("the restore's immediate save carries each restored session's own target", async () => {
    await restoreSavedSessions(state([withTarget('a', T1), withTarget('b', T2)]), ref(), deps())
    expect(save).toHaveBeenCalledTimes(1)
    const first = (save.mock.calls[0] as unknown as [SessionState])[0]
    expect(targetOf(first, 'a')).toEqual(T1)
    expect(targetOf(first, 'b')).toEqual(T2)
  })

  it('once the spawn has taken it, the renderer sends none of its own, even when its lookup fails', async () => {
    await restoreSavedSessions(state([withTarget('rune', T1)]), ref(), deps())
    consume('rune')
    expect(targetOf(buildSessionState(), 'rune')).toEqual(none)
    lookup = async () => null
    expect(targetOf(await buildSessionStateWithResumeTargets(), 'rune')).toEqual(none)
    lookup = async () => { throw new Error('projects folder unreadable') }
    expect(targetOf(await buildSessionStateWithResumeTargets(), 'rune')).toEqual(none)
  })

  it('a successful Save and close lookup is sent, and is not kept for a later save', async () => {
    await restoreSavedSessions(state([withTarget('rune', T1)]), ref(), deps())
    consume('rune')
    lookup = async () => T2
    expect(targetOf(await buildSessionStateWithResumeTargets(), 'rune')).toEqual(T2)
    expect(targetOf(buildSessionState(), 'rune')).toEqual(none)
  })
})

describe('restoreSavedSessions -- a tab the session helper keeps (2.1.3-beta.19 section 1.2)', () => {
  const DID = '0123456789abcdef0123456789abcdef'
  const kept = (id: string): SavedSession => ({ ...ssh(id, {}), remoteVia: 'helper', remoteDid: DID })

  it('comes back marked, and the tmux probe leaves it out: never flagged sshRemoteReattachGone, whatever the probe answers', async () => {
    const d = deps()
    // The host confirms every session it is asked about gone.
    d.probeGoneSessions.mockImplementation(async (asked) => asked.map((x) => x.id))
    await restoreSavedSessions(state([kept('ssh-kept'), ssh('ssh-tmux', {})]), ref(), d)
    await vi.waitFor(() => expect(d.probeGoneSessions).toHaveBeenCalledTimes(1))
    expect(d.probeGoneSessions).toHaveBeenCalledWith([{ id: 'ssh-tmux', configId: 'cfg-1' }])
    await vi.waitFor(() => expect(useSessionStore.getState().getSession('ssh-tmux')?.sshRemoteReattachGone).toBe(true))
    expect(useSessionStore.getState().getSession('ssh-kept')?.sshRemoteReattachGone).toBeUndefined()
    expect(useSessionStore.getState().getSession('ssh-kept')).toMatchObject({ remoteVia: 'helper', remoteDid: DID })
  })

  it('with only kept tabs restored, the tmux probe does not run at all', async () => {
    const d = deps()
    await restoreSavedSessions(state([kept('ssh-kept-a'), kept('ssh-kept-b')]), ref(), d)
    await new Promise((r) => setTimeout(r, 0))
    expect(d.probeGoneSessions).not.toHaveBeenCalled()
  })

  it('the restored set written at once keeps the mark', async () => {
    await restoreSavedSessions(state([kept('ssh-kept')]), ref(), deps())
    expect(buildSessionState().sessions[0]).toMatchObject({ id: 'ssh-kept', remoteVia: 'helper', remoteDid: DID })
  })

  // A tab left running whose session the helper keeps is a 'helper' entry with
  // its device id. It used to be dropped at hydrate, and the restore's own save
  // then wrote the registry back without it: after a quit, no waiting session,
  // no resume card, and no Re-attach on the Machines row.
  const leftKept: DetachedRemote = { ...remote, sessionId: 'left-kept', mux: 'helper', did: DID }

  it('a left-running helper entry is still in the store after the restore, and in the state the restore saves back', async () => {
    await restoreSavedSessions(state([saved({ id: 'a' })], { detachedRemotes: [remote, leftKept] }), ref(), deps())
    expect(useDetachedRemotesStore.getState().entries).toEqual([remote, leftKept])
    expect(save).toHaveBeenCalledTimes(1)
    const written = save.mock.calls[0][0] as unknown as SessionState
    expect(written.detachedRemotes).toEqual([remote, leftKept])
  })

  // D13: a restored unmarked SSH Persistent tab not on screen spawns only once
  // shown. 2.1.3-beta.40 (lane LEG39, PR 6): main was told its config at the
  // restore, for the old path's tmux reading; nothing reads it, so no tab names one.
  it('main is told the id of each restored tab, and the folder of a local agent tab; no SSH tab names its config', async () => {
    tabsToldRestored.length = 0
    await restoreSavedSessions(state([
      ssh('ssh-tmux', {}, 'cfg0tmux'),
      { ...ssh('ssh-kept', {}, 'cfg0kept'), remoteVia: 'helper', remoteDid: DID },
      ssh('ssh-plain', { detachable: false }, 'cfg0plain'),
      ssh('ssh-noconfig', {}, null),
      saved({ id: 'local-a', configId: 'cfg0local' }),
    ]), ref(), deps())
    expect(tabsToldRestored[0].tabs).toEqual([
      { id: 'ssh-tmux' },
      { id: 'ssh-kept' },
      { id: 'ssh-plain' },
      { id: 'ssh-noconfig' },
      { id: 'local-a', cwd: 'C:/work' },
    ])
  })

  // The same tab is never asked the tmux question either: a host that says
  // no such tmux session is there would flag it "remote session ended", with
  // Start new, for a session that never ran on tmux.
  it('a restored SSH Persistent Codex tab with no mark is left out of the tmux probe, and never flagged sshRemoteReattachGone', async () => {
    const d = deps()
    d.probeGoneSessions.mockImplementation(async (asked) => asked.map((x) => x.id))
    await restoreSavedSessions(state([
      { ...ssh('ssh-codex', {}, 'cfg0codex'), provider: 'codex', codexOptions: { permissionsPreset: 'standard' } },
      ssh('ssh-claude', {}, 'cfg0claude'),
    ]), ref(), d)
    await vi.waitFor(() => expect(d.probeGoneSessions).toHaveBeenCalledTimes(1))
    expect(d.probeGoneSessions).toHaveBeenCalledWith([{ id: 'ssh-claude', configId: 'cfg0claude' }])
    await vi.waitFor(() => expect(useSessionStore.getState().getSession('ssh-claude')?.sshRemoteReattachGone).toBe(true))
    expect(useSessionStore.getState().getSession('ssh-codex')?.sshRemoteReattachGone).toBeUndefined()
  })

  it('with only such Codex tabs restored, the tmux probe does not run at all', async () => {
    const d = deps()
    await restoreSavedSessions(state([{ ...ssh('ssh-codex-2', {}, 'cfg0codex'), provider: 'codex', codexOptions: { permissionsPreset: 'standard' } }]), ref(), d)
    await new Promise((r) => setTimeout(r, 0))
    expect(d.probeGoneSessions).not.toHaveBeenCalled()
  })

  // Which tab that is, is the provider registry's answer (the descriptor's
  // remoteHelperOnly), not a provider name written in the rule: with a Codex
  // descriptor that does not say so, the same tab is asked as any other.
  it("which tab runs through the session helper only is the provider registry's answer", async () => {
    try {
      _resetRendererProviderRegistryForTest()
      registerRendererProvider(claudeDescriptor)
      registerRendererProvider({ ...codexDescriptor, remoteHelperOnly: undefined })
      tabsToldRestored.length = 0
      const d = deps()
      await restoreSavedSessions(state([{ ...ssh('ssh-codex-3', {}, 'cfg0codex'), provider: 'codex', codexOptions: { permissionsPreset: 'standard' } }]), ref(), d)
      expect(tabsToldRestored[0].tabs).toEqual([{ id: 'ssh-codex-3' }])
      await vi.waitFor(() => expect(d.probeGoneSessions).toHaveBeenCalledWith([{ id: 'ssh-codex-3', configId: 'cfg0codex' }]))
    } finally {
      _resetRendererProviderRegistryForTest()
      composeRendererProviders()
    }
  })

  it('a left-running helper entry survives the boot path that restores no tabs (hydrateDetachedFromSavedState)', () => {
    expect(hydrateDetachedFromSavedState({ detachedRemotes: [leftKept] })).toBe(1)
    expect(useDetachedRemotesStore.getState().entries).toEqual([leftKept])
  })
})

/**
 * Fix round 4: a start after an update the user chose
 * Save sessions for restores at the resume prompt's turn, after the release
 * notes. Main hears at the startup load which tabs come back
 * (tellMainTabsComingBack, pty:tabsComingBack, ids alone), so a session the
 * update kept for one is off its 5-minute limit from then. Fix round 5: that
 * is all it is; pty:tabsRestored, which arms the kept session's serving (its
 * hook events and status lines reach the tab from then), is told only by the
 * restore, once the store holds the tabs. If that restore does not land, a
 * tab it did not bring back is closed in main, so its kept session ends as
 * before.
 */
describe('restoreSavedSessions -- main hears at the startup load which tabs an after-update restore brings back', () => {
  const DID = '0123456789abcdef0123456789abcdef'
  const every = () => state([
    saved({ id: 'a' }),
    saved({ id: 'b', provider: 'codex', workingDirectory: 'D:/repo' }),
    saved({ id: 'c', shellOnly: true }),
    ssh('d', {}, 'cfg0tmux'),
    { ...ssh('e', {}, 'cfg0kept'), remoteVia: 'helper', remoteDid: DID },
    ssh('f', { detachable: false }, 'cfg0plain'),
    { ...ssh('g', {}, 'cfg0codex'), provider: 'codex', codexOptions: { permissionsPreset: 'standard' } },
    saved({ id: 'h', workingDirectory: `C:/${'x'.repeat(4094)}` }),
  ])
  const api = () => (globalThis as any).window.electronAPI

  it('the startup load names every tab by its id alone, before any is in the store, and says nothing of a restore; the restore then tells main once, as the store holds the tabs', async () => {
    tabsToldRestored.length = 0
    tabsToldComingBack.length = 0
    tellMainTabsComingBack(every())
    expect(tabsToldComingBack).toEqual([{ ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], inStore: [] }])
    expect(tabsToldRestored, 'no restore is told before the tabs are in the store').toEqual([])
    expect(await restoreSavedSessions(every(), ref(), { ...deps(), afterUpdate: true })).toBe(true)
    expect(tabsToldComingBack).toHaveLength(1)
    expect(tabsToldRestored).toEqual([{
      tabs: [
        { id: 'a', cwd: 'C:/work' },
        { id: 'b', cwd: 'D:/repo' },
        { id: 'c' },
        { id: 'd' },
        { id: 'e' },
        { id: 'f' },
        { id: 'g' },
        { id: 'h' },
      ],
      inStore: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
    }])
  })

  it('never throws: no pty bridge, a bridge that throws, or a set that does not read', () => {
    const pty = api().pty
    try {
      api().pty = undefined
      expect(() => tellMainTabsComingBack(every())).not.toThrow()
      api().pty = { tabsComingBack: () => { throw new Error('the bridge is gone') } }
      expect(() => tellMainTabsComingBack(every())).not.toThrow()
      api().pty = pty
      expect(() => tellMainTabsComingBack({ sessions: [null] } as unknown as SessionState)).not.toThrow()
    } finally {
      api().pty = pty
    }
  })

  it('an after-update restore that does not land closes in main each tab it did not bring back (as a closed tab, so its kept session ends); a normal one, or one that lands, closes none', async () => {
    const kill = vi.fn()
    const hydrate = useDetachedRemotesStore.getState().hydrate
    api().pty.kill = kill
    try {
      useSessionStore.setState({ restoreSessions: () => { throw new Error('store exploded') } })
      expect(await restoreSavedSessions(state([saved({ id: 'a' }), ssh('d', {}, 'cfg0tmux')]), ref(), { ...deps(), afterUpdate: true })).toBe(false)
      expect(kill.mock.calls).toEqual([['a'], ['d']])
      kill.mockClear()
      // A normal start told main nothing at its load: nothing to close.
      expect(await restoreSavedSessions(state([saved({ id: 'a' })]), ref(), deps())).toBe(false)
      expect(kill).not.toHaveBeenCalled()
      // The tabs are in the store when the restore fails later on: they
      // start, and take their sessions over, so none is closed.
      useSessionStore.setState({ restoreSessions: originalRestore })
      useDetachedRemotesStore.setState({ hydrate: () => { throw new Error('registry exploded') } })
      expect(await restoreSavedSessions(state([saved({ id: 'a' }), saved({ id: 'b' })]), ref(), { ...deps(), afterUpdate: true })).toBe(false)
      expect(useSessionStore.getState().sessions.map((x) => x.id)).toEqual(['a', 'b'])
      expect(kill).not.toHaveBeenCalled()
      // A restore that lands closes nothing either.
      useDetachedRemotesStore.setState({ hydrate })
      useSessionStore.setState({ sessions: [] })
      expect(await restoreSavedSessions(state([saved({ id: 'c' })]), ref(), { ...deps(), afterUpdate: true })).toBe(true)
      expect(kill).not.toHaveBeenCalled()
    } finally {
      delete api().pty.kill
      useDetachedRemotesStore.setState({ hydrate })
    }
  })
})

// 2.1.3-beta.42 (lane ASKS41, #820): a resumed session answered Not now is a
// tab that was never started this run. It is saved like any other tab, with
// its conversation, its account and its place, and says nothing about Not now,
// so the next app start restores it and asks the account again.
describe('restoreSavedSessions -- the next start after Not now (#820)', () => {
  const notNowTab = () => ({
    id: 'nn', label: 'api-server', workingDirectory: 'C:/work', color: '#89B4FA', identityColorKey: KEY, status: 'idle' as const, createdAt: 1,
    sessionType: 'local' as const, provider: 'claude' as const,
    profileId: 'p2', resumeUuid: 'conv-1', resumeCwd: 'C:/work', neverStarted: true, ptyExited: true,
  })

  it('saves the tab as it is: conversation, account and place kept, no Not now and no not-started field written', () => {
    useSessionStore.setState({ sessions: [notNowTab()], activeSessionId: 'nn', isRestoring: false })
    useAccountGateStore.setState({ notNowIds: ['nn'] })
    const out = buildSessionState().sessions[0] as Record<string, unknown>
    expect(out).toMatchObject({ id: 'nn', profileId: 'p2', resumeUuid: 'conv-1', resumeCwd: 'C:/work', workingDirectory: 'C:/work', label: 'api-server' })
    expect(Object.keys(out).filter((k) => /notnow|neverstarted|ptyexited/i.test(k))).toEqual([])
    expect(JSON.stringify(buildSessionState())).not.toMatch(/not.?now/i)
  })

  it("the next start restores it and asks again under 'ask': restored, not predetermined, no Not now mark carried over", async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, resumeAccountMode: 'ask' } })
    useSessionStore.setState({ sessions: [notNowTab()], activeSessionId: 'nn', isRestoring: false })
    useAccountGateStore.setState({ notNowIds: ['nn'] })
    const written = structuredClone(buildSessionState())
    // The app quits: nothing of the gate's memory survives.
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true })
    useAccountGateStore.setState({ queue: [], predetermined: [], restored: [], notNowIds: [] })
    expect(await restoreSavedSessions(written, ref(), deps())).toBe(true)
    const gate = useAccountGateStore.getState()
    expect(gate.wasRestored('nn')).toBe(true)
    expect(gate.isNotNow('nn')).toBe(false)
    expect(gate.consumePredetermined('nn')).toBe(false)
    expect(useSessionStore.getState().getSession('nn')).toMatchObject({ profileId: 'p2', resumeUuid: 'conv-1', resumeCwd: 'C:/work', workingDirectory: 'C:/work' })
    expect(useSessionStore.getState().getSession('nn')!.neverStarted).toBeUndefined()
  })
})
