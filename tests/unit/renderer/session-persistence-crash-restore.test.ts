// @vitest-environment jsdom
// 2.1.3-beta.38 (crash recovery phase 3, "Sessions outlive the app", PR 1):
// the window after a run that did not quit. Main keeps each local agent
// session whose holder still runs for its tab, and answers it `kept`
// (update:restoreOutcomes, the local tabs alone). Those tabs are restored at
// the resume prompt's turn with nothing asked, each on its own account, and
// main is told now that they come back (pty:tabsComingBack), before any page
// of the boot chain; the prompt offers the rest alone. Nothing kept: the
// prompt as before (guard). Don't open saves the tabs open now instead of
// clearing them with the rest (a fix of its own).
//
// Mutant: restore a live tab through the prompt (restorePlanAtStart naming
// no tab live, or splitRestoreOffer leaving it in the rest): the first case
// is red.
//
// Fix round 1 (the review's findings): an Ask Conductor tab is asked too (its
// session is held and kept like any other agent session's); the load's
// question names each tab atStart, so main answers it kept only after a crash,
// never right after an update; Don't open closes the declined local tabs in
// main, so no kept session waits for a tab that never comes; a session ended
// before this start is said on screen once its tab is back (the restore
// notice's stopped state, with the crash's title); a restore in two steps
// keeps the saved order.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { SessionState, SavedSession } from '../../../src/shared/types'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'

const save = vi.fn(async (_state: SessionState) => true)
const clear = vi.fn(async () => true)
/** What main answers the restore outcomes with, by tab id (`kept` or nothing). */
let outcomes: Record<string, 'kept' | 'stopped'> = {}
const asked: Array<Array<{ id: string; where: string; atStart?: true }>> = []
const comingBack: string[][] = []
const killed: string[] = []
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  session: { save, clear, load: vi.fn(), hasSaved: vi.fn() },
  update: {
    restoreOutcomes: vi.fn(async (tabs: Array<{ id: string; where: string; terminal: boolean; atStart?: boolean }>) => {
      asked.push(tabs.map((t) => ({ id: t.id, where: t.where, ...(t.atStart === true ? { atStart: true as const } : {}) })))
      return tabs.map((t) => ({ id: t.id, outcome: outcomes[t.id] ?? (t.terminal ? 'terminal' : 'resume') }))
    }),
  },
  pty: { tabsComingBack: (ids: string[]) => { comingBack.push([...ids]) }, tabsRestored: () => {}, kill: (id: string) => { killed.push(id) } },
}

const { restorePlanAtStart, splitRestoreOffer, persistAfterDontOpen, markSavedForUpdate, setUnansweredRestore, closeDeclinedTabs, restoreSavedSessions } = await import('../../../src/renderer/session-persistence')
const { handoverNotice, useHandoverNoticeStore, HANDOVER_WORDS, reportCrashRestore } = await import('../../../src/renderer/lib/update-handover')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')

const KEY = IDENTITY_COLOR_KEYS[0]
const tab = (id: string, o: Partial<SavedSession> = {}): SavedSession => ({ id, label: id, workingDirectory: 'C:/work', color: '#89B4FA', identityColorKey: KEY, sessionType: 'local', provider: 'claude', ...o })
const state = (sessions: SavedSession[]): SessionState => ({ sessions, activeSessionId: sessions[0]?.id ?? null, savedAt: 1_700_000_000_000 })
const A = 'abcdef0123456789abcdef51'
const B = 'abcdef0123456789abcdef52'
const C = 'abcdef0123456789abcdef53'
const VERSION = '2.1.3-beta.38'

beforeEach(() => {
  save.mockClear()
  clear.mockClear()
  outcomes = {}
  asked.length = 0
  comingBack.length = 0
  killed.length = 0
  useHandoverNoticeStore.getState().dismiss()
  setUnansweredRestore(null)
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useDetachedRemotesStore.getState().hydrate([])
})

describe('the window after a crash (2.1.3-beta.38)', () => {
  it('two of three saved tabs kept live: those two are named live and to main at the load, and the prompt offers the third alone', async () => {
    outcomes = { [A]: 'kept', [C]: 'kept' }
    const saved = state([tab(A, { profileId: 'profile-abcd1234-0a1b2c' }), tab(B), tab(C, { provider: 'claude', profileId: 'profile-bcde2345-1b2c3d' })])
    const plan = await restorePlanAtStart(saved, VERSION)
    expect(plan.atOnce).toBe(false)
    expect(plan.offer).toBe(saved)
    expect([...plan.live!].sort()).toEqual([A, C].sort())
    // Named to main now: before the plan is answered, so before any page of the boot chain.
    expect(comingBack).toEqual([[A, C]])
    // Main was asked about the local tabs alone, once, each named as the load's question (atStart).
    expect(asked).toEqual([[{ id: A, where: 'local', atStart: true }, { id: B, where: 'local', atStart: true }, { id: C, where: 'local', atStart: true }]])
    // Nothing stopped: nothing for the notice to say at Resume.
    expect(plan.stopped).toBeNull()
    const parts = splitRestoreOffer(plan.offer, plan.live!)
    // The live ones as saved, each with the account it ran on (restored with afterUpdate: its own account).
    expect(parts.live.sessions.map((s) => [s.id, s.profileId])).toEqual([[A, 'profile-abcd1234-0a1b2c'], [C, 'profile-bcde2345-1b2c3d']])
    expect(parts.rest!.sessions.map((s) => s.id)).toEqual([B])
  })

  it('every saved tab kept: nothing is left for the prompt', async () => {
    outcomes = { [A]: 'kept', [B]: 'kept' }
    const plan = await restorePlanAtStart(state([tab(A), tab(B)]), VERSION)
    expect(splitRestoreOffer(plan.offer, plan.live!).rest).toBeNull()
  })

  it('nothing kept (a start after a normal quit, or a stopped session): the prompt offers the whole set as before, and main hears nothing yet', async () => {
    const saved = state([tab(A), tab(B)])
    expect(await restorePlanAtStart(saved, VERSION)).toEqual({ offer: saved, atOnce: false, live: null, stopped: null })
    // A session main held that ended before this start: offered too, and named stopped for the notice at Resume.
    outcomes = { [A]: 'stopped' }
    const plan = await restorePlanAtStart(saved, VERSION)
    expect(plan).toEqual({ offer: saved, atOnce: false, live: null, stopped: new Set([A]) })
    expect(comingBack).toEqual([])
  })

  it('an Ask Conductor tab main kept is restored at once with the others (its session is held and kept like any agent session\'s)', async () => {
    outcomes = { [A]: 'kept', [B]: 'kept' }
    const plan = await restorePlanAtStart(state([tab(A), tab(B, { kind: 'ask' })]), VERSION)
    expect(asked).toEqual([[{ id: A, where: 'local', atStart: true }, { id: B, where: 'local', atStart: true }]])
    expect([...plan.live!].sort()).toEqual([A, B].sort())
    expect(comingBack).toEqual([[A, B]])
  })

  it('a Terminal only tab is not asked (a plain terminal is not an agent session main keeps for its tab)', async () => {
    outcomes = { [A]: 'kept' }
    await restorePlanAtStart(state([tab(A), tab(B, { shellOnly: true })]), VERSION)
    expect(asked).toEqual([[{ id: A, where: 'local', atStart: true }]])
  })

  it('an SSH tab is never asked here (no machine is reached at the load)', async () => {
    outcomes = { [A]: 'kept' }
    const ssh = tab(B, { sessionType: 'ssh', configId: 'cfg1', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', hasPassword: false } as SavedSession['sshConfig'] })
    const plan = await restorePlanAtStart(state([tab(A), ssh]), VERSION)
    expect(asked).toEqual([[{ id: A, where: 'local', atStart: true }]])
    expect([...plan.live!]).toEqual([A])
  })

  it('an answer that does not come keeps nothing live', async () => {
    const api = (globalThis as any).window.electronAPI.update
    const was = api.restoreOutcomes
    api.restoreOutcomes = vi.fn(async () => { throw new Error('no answer') })
    try {
      const plan = await restorePlanAtStart(state([tab(A)]), VERSION)
      expect(plan.live).toBeNull()
    } finally {
      api.restoreOutcomes = was
    }
  })

  it('after an update the user chose Save sessions for: the whole set at once as before, main told of all of it, nothing asked', async () => {
    outcomes = { [A]: 'kept' }
    const saved = markSavedForUpdate(state([tab(A), tab(B)]), '2.1.3-beta.37')
    const plan = await restorePlanAtStart(saved, VERSION)
    expect(plan.atOnce).toBe(true)
    expect(plan.live).toBeNull()
    expect(plan.offer.sessions.map((s) => s.id)).toEqual([A, B])
    expect(comingBack).toEqual([[A, B]])
    expect(asked).toEqual([])
  })
})

describe('Don\'t open saves the tabs open now (2.1.3-beta.38, a fix of its own)', () => {
  it('with tabs open (restored live, or launched while the prompt was up) it saves them, and none of the declined offer', async () => {
    useSessionStore.setState({ sessions: [{ id: A, label: 'Live', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', status: 'idle', createdAt: 1 } as never], activeSessionId: A })
    setUnansweredRestore(null)
    expect(await persistAfterDontOpen()).toBe('saved')
    expect(clear).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].sessions.map((s) => s.id)).toEqual([A])
  })

  it('with none open: cleared as before', async () => {
    expect(await persistAfterDontOpen()).toBe('cleared')
    expect(clear).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  })
})

describe('Don\'t open closes the declined local tabs in main (2.1.3-beta.38 fix round 1)', () => {
  it('each declined local tab not open now is closed in main (pty:kill, a closed tab\'s), so a session main kept for it ends; an open tab and an SSH tab are left alone', async () => {
    useSessionStore.setState({ sessions: [{ id: C, label: 'Open', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', status: 'idle', createdAt: 1 } as never], activeSessionId: C })
    const ssh = tab('abcdef0123456789abcdef54', { sessionType: 'ssh', configId: 'cfg1', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', hasPassword: false } as SavedSession['sshConfig'] })
    closeDeclinedTabs(state([tab(A), tab(B, { kind: 'ask' }), tab(C), ssh]))
    expect(killed).toEqual([A, B])
  })

  it('a declined offer that does not read closes nothing', () => {
    closeDeclinedTabs(null as never)
    closeDeclinedTabs({ sessions: 'x' } as never)
    expect(killed).toEqual([])
  })
})

describe('a session ended before this start is said on screen (2.1.3-beta.38 fix round 1)', () => {
  it('once its tab is back, the restore notice reads it stopped, with the crash\'s title (no update was there)', async () => {
    outcomes = { [A]: 'kept', [B]: 'stopped' }
    useSessionStore.setState({ sessions: [
      { id: A, label: 'Live', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', status: 'idle', createdAt: 1 } as never,
      { id: B, label: 'Ended', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', status: 'idle', createdAt: 2 } as never,
    ], activeSessionId: A })
    await reportCrashRestore()
    const report = useHandoverNoticeStore.getState().report!
    expect(report.afterCrash).toBe(true)
    const n = handoverNotice(report.outcomes, useSessionStore.getState().sessions, report.afterCrash)!
    expect(n.title).toBe('1 session stopped')
    expect(n.stopped.map((r) => [r.id, r.state])).toEqual([[B, HANDOVER_WORDS.resumes]])
    // After an update the title is the update's, as before.
    expect(handoverNotice(report.outcomes, useSessionStore.getState().sessions)!.title).toBe(HANDOVER_WORDS.stopped(1))
    expect(HANDOVER_WORDS.stoppedAfterCrash(2)).toBe('2 sessions stopped')
  })
})

describe('a restore in two steps keeps the saved order (2.1.3-beta.38 fix round 1)', () => {
  it('the live tabs restored first, then the rest: the store holds them in the saved order, a tab launched meanwhile after them', async () => {
    const deps = {} as never
    const order = [A, B, C]
    await restoreSavedSessions(state([tab(A), tab(C)]), { current: true }, { ...(deps as object), afterUpdate: true, order } as never)
    useSessionStore.getState().addSession({ id: 'abcdef0123456789abcdef59', label: 'New', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', status: 'idle', createdAt: 3 } as never)
    await restoreSavedSessions(state([tab(B)]), { current: true }, { ...(deps as object), order } as never)
    expect(useSessionStore.getState().sessions.map((s) => s.id)).toEqual([A, B, C, 'abcdef0123456789abcdef59'])
  })

  it('with no order (a one-step restore) the restored tabs come first, as before', async () => {
    const deps = {} as never
    await restoreSavedSessions(state([tab(A)]), { current: true }, deps)
    await restoreSavedSessions(state([tab(B)]), { current: true }, deps)
    expect(useSessionStore.getState().sessions.map((s) => s.id)).toEqual([B, A])
  })
})

// 2.1.3-beta.42 (lane WAIT42, PR 1): Don't open drops the saved set, and an
// SSH tab of it that its machine keeps (the session helper's mark, on an SSH
// Persistent Connection) is not closed here: its session runs on there. Until
// now nothing in the app pointed at it, because only Leave running makes a
// left-running entry. A declined tab of that kind that is not open now gets
// the entry Leave running makes, so the section for left-running sessions
// offers it and the next start still has it.
describe('Don\'t open keeps a remote session its machine holds in sight (2.1.3-beta.42)', () => {
  const R = 'abcdef0123456789abcdef60'
  const DID = '0123456789abcdef0123456789abcdef'
  const NOW = 1_800_000_000_000
  const ssh = (over: Partial<NonNullable<SavedSession['sshConfig']>> = {}): SavedSession['sshConfig'] =>
    ({ host: 'box.example', port: 22, username: 'ops', remotePath: '~/work', hasPassword: false, ...over }) as SavedSession['sshConfig']
  /** An SSH tab of the saved set as the session helper's mark leaves it (remoteVia and its machine's device id). */
  const kept = (id: string, o: Partial<SavedSession> = {}): SavedSession =>
    tab(id, { sessionType: 'ssh', configId: 'cfg-kept', label: 'Build box', sshConfig: ssh(), remoteVia: 'helper', remoteDid: DID, ...o })
  const openNow = (id: string): void => {
    useSessionStore.setState({ sessions: [{ id, label: 'Open', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'ssh', provider: 'claude', status: 'idle', createdAt: 1 } as never], activeSessionId: id })
  }
  let clock: ReturnType<typeof vi.spyOn> | null = null
  beforeEach(() => { clock = vi.spyOn(Date, 'now').mockReturnValue(NOW) })
  afterEach(() => { clock?.mockRestore(); clock = null })

  it('a helper-kept remote tab left out leaves one registry entry (session id, config, machine, helper, label), and the saved file holds it', async () => {
    closeDeclinedTabs(state([kept(R)]))
    expect(useDetachedRemotesStore.getState().entries).toEqual([{
      sessionId: R, configId: 'cfg-kept', host: 'box.example', username: 'ops', remotePath: '~/work', port: 22, runtime: { type: 'host' },
      mux: 'helper', did: DID, label: 'Build box', detachedAt: NOW,
    }])
    // The save that follows (nothing open: the registry alone) writes it.
    setUnansweredRestore(null)
    expect(await persistAfterDontOpen()).toBe('saved')
    expect(clear).not.toHaveBeenCalled()
    expect(save.mock.calls[0][0].sessions).toEqual([])
    expect(save.mock.calls[0][0].detachedRemotes?.map((e) => [e.sessionId, e.mux, e.did])).toEqual([[R, 'helper', DID]])
  })

  it('the work name wins over the config label, as for Leave running', () => {
    closeDeclinedTabs(state([kept(R, { customName: ' Release box ' })]))
    expect(useDetachedRemotesStore.getState().entries.map((e) => e.label)).toEqual(['Release box'])
  })

  it('an entry the registry already held for that session is one entry after it, the one made from the saved tab', () => {
    useDetachedRemotesStore.getState().add({ sessionId: R, host: 'old.example', username: 'ops', remotePath: '~', mux: 'tmux', label: 'Old', detachedAt: 5 })
    useDetachedRemotesStore.getState().add({ sessionId: 'held-2', host: 'other.example', username: 'ops', remotePath: '~', mux: 'tmux', label: 'Other', detachedAt: 6 })
    closeDeclinedTabs(state([kept(R)]))
    const entries = useDetachedRemotesStore.getState().entries
    expect(entries.map((e) => e.sessionId).sort()).toEqual(['held-2', R].sort())
    expect(entries.find((e) => e.sessionId === R)).toMatchObject({ host: 'box.example', mux: 'helper', did: DID, label: 'Build box', detachedAt: NOW })
  })

  it('every kept tab of the offer gets its entry with its own machine, in the offered order, and one open now is skipped', () => {
    const R2 = 'abcdef0123456789abcdef61'
    const R3 = 'abcdef0123456789abcdef62'
    openNow(R2)
    closeDeclinedTabs(state([kept(R), kept(R2), kept(R3, { remoteDid: 'fedcba9876543210fedcba9876543210', sshConfig: ssh({ host: 'other.example' }) })]))
    expect(useDetachedRemotesStore.getState().entries.map((e) => [e.sessionId, e.host, e.did])).toEqual([
      [R, 'box.example', DID],
      [R3, 'other.example', 'fedcba9876543210fedcba9876543210'],
    ])
  })

  it('only the tabs its machine keeps leave an entry: a mixed offer ends the local tabs in main and leaves every other SSH tab with no entry', () => {
    const R2 = 'abcdef0123456789abcdef61'
    closeDeclinedTabs(state([tab(A), kept(R), kept(R2, { remoteVia: undefined, remoteDid: undefined }), tab(B, { shellOnly: true })]))
    expect(useDetachedRemotesStore.getState().entries.map((e) => e.sessionId)).toEqual([R])
    expect(killed).toEqual([A, B])
  })

  it('a saved tab that does not read gets no entry, throws nothing, and the others still do', () => {
    const bad = [
      kept('abcdef0123456789abcdef63', { sshConfig: ssh({ host: undefined as never }) }),
      kept('abcdef0123456789abcdef64', { sshConfig: ssh({ username: 7 as never }) }),
      { ...kept('abcdef0123456789abcdef66'), id: 5 } as never,
      null as never,
      'text' as never,
    ]
    expect(() => closeDeclinedTabs(state([...bad, kept(R)]))).not.toThrow()
    expect(useDetachedRemotesStore.getState().entries.map((e) => e.sessionId)).toEqual([R])
  })

  it('the registry never grows past its bound: a session already in it is replaced, a new one is not added', async () => {
    const { DETACHED_REMOTES_MAX } = await import('../../../src/renderer/stores/detachedRemotesStore')
    const full = Array.from({ length: DETACHED_REMOTES_MAX }, (_v, i) => ({ sessionId: `held-${i}`, host: 'h.example', username: 'ops', remotePath: '~', mux: 'tmux' as const, label: `H${i}`, detachedAt: i + 1 }))
    useDetachedRemotesStore.setState({ entries: full })
    closeDeclinedTabs(state([kept(R), kept('held-3')]))
    const entries = useDetachedRemotesStore.getState().entries
    expect(entries).toHaveLength(DETACHED_REMOTES_MAX)
    expect(entries.some((e) => e.sessionId === R)).toBe(false)
    expect(entries.find((e) => e.sessionId === 'held-3')).toMatchObject({ mux: 'helper', did: DID })
  })

  it('it ends, starts and attaches nothing: no tab closed in main for a kept remote one, and no session in the store', () => {
    closeDeclinedTabs(state([kept(R)]))
    expect(killed).toEqual([])
    expect(useSessionStore.getState().sessions).toEqual([])
  })

  it('a local tab gets none, and is closed in main as before', () => {
    closeDeclinedTabs(state([tab(A)]))
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
    expect(killed).toEqual([A])
  })

  it('an SSH tab with no helper mark gets none (the registry would record it as a tmux session, and the app knows of none there), and is not closed', () => {
    closeDeclinedTabs(state([kept(R, { remoteVia: undefined, remoteDid: undefined })]))
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
    expect(killed).toEqual([])
  })

  it('a marked tab whose own record says SSH gets none (its session ended with the app)', () => {
    closeDeclinedTabs(state([kept(R, { sshConfig: ssh({ detachable: false }) })]))
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
  })

  it('a Terminal only tab gets none (it is never kept)', () => {
    closeDeclinedTabs(state([kept(R, { shellOnly: true })]))
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
  })

  it('a tab open now gets none and is not closed', () => {
    openNow(R)
    closeDeclinedTabs(state([kept(R)]))
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
    expect(killed).toEqual([])
  })

  it('an offer with no sessions changes nothing (an entry already in the registry stays as it is)', async () => {
    const held = { sessionId: 'held-1', host: 'old.example', username: 'ops', remotePath: '~', mux: 'tmux' as const, label: 'Old', detachedAt: 5 }
    useDetachedRemotesStore.getState().add(held)
    closeDeclinedTabs(state([]))
    closeDeclinedTabs(null)
    expect(useDetachedRemotesStore.getState().entries).toEqual([held])
    expect(killed).toEqual([])
  })
})

// 2.1.3-beta.45: after an update the sessions that ran come back with nothing asked, whatever version saved them.
describe('the start after an update, from a set with no mark of its own', () => {
  it('is restored at once: main hears every tab at the load, and no window asks', async () => {
    const saved = state([tab(A), tab(B)])
    const plan = await restorePlanAtStart(saved, '2.1.3-beta.45', true)
    expect(plan).toEqual({ offer: saved, atOnce: true, live: null, stopped: null })
    expect(comingBack).toEqual([[A, B]])
    expect(asked).toEqual([])
  })

  it('a start that is no update is offered as before', async () => {
    const saved = state([tab(A)])
    expect((await restorePlanAtStart(saved, '2.1.3-beta.45', false)).atOnce).toBe(false)
  })
})
