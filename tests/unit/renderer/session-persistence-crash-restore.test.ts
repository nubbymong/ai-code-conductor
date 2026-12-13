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
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SessionState, SavedSession } from '../../../src/shared/types'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'

const save = vi.fn(async (_state: SessionState) => true)
const clear = vi.fn(async () => true)
/** What main answers the restore outcomes with, by tab id (`kept` or nothing). */
let outcomes: Record<string, 'kept' | 'stopped'> = {}
const asked: Array<Array<{ id: string; where: string }>> = []
const comingBack: string[][] = []
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  session: { save, clear, load: vi.fn(), hasSaved: vi.fn() },
  update: {
    restoreOutcomes: vi.fn(async (tabs: Array<{ id: string; where: string; terminal: boolean }>) => {
      asked.push(tabs.map((t) => ({ id: t.id, where: t.where })))
      return tabs.map((t) => ({ id: t.id, outcome: outcomes[t.id] ?? (t.terminal ? 'terminal' : 'resume') }))
    }),
  },
  pty: { tabsComingBack: (ids: string[]) => { comingBack.push([...ids]) }, tabsRestored: () => {} },
}

const { restorePlanAtStart, splitRestoreOffer, persistAfterDontOpen, markSavedForUpdate, setUnansweredRestore } = await import('../../../src/renderer/session-persistence')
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
    // Main was asked about the local tabs alone, once.
    expect(asked).toEqual([[{ id: A, where: 'local' }, { id: B, where: 'local' }, { id: C, where: 'local' }]])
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
    outcomes = { [A]: 'stopped' }
    const saved = state([tab(A), tab(B)])
    const plan = await restorePlanAtStart(saved, VERSION)
    expect(plan).toEqual({ offer: saved, atOnce: false, live: null })
    expect(comingBack).toEqual([])
  })

  it('an SSH tab is never asked here (no machine is reached at the load)', async () => {
    outcomes = { [A]: 'kept' }
    const ssh = tab(B, { sessionType: 'ssh', configId: 'cfg1', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', hasPassword: false } as SavedSession['sshConfig'] })
    const plan = await restorePlanAtStart(state([tab(A), ssh]), VERSION)
    expect(asked).toEqual([[{ id: A, where: 'local' }]])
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
