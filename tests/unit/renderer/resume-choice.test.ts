// @vitest-environment jsdom
/**
 * A choice of some in the Resume sessions window (2.1.3-beta.43, WAIT42 PR 8, #825): only the ticked sessions reach the restore, and nothing is lost
 * on any way out.
 *
 *   - only the chosen reach restoreSavedSessions, the store and the run;
 *   - a left-out Running session (its machine keeps it) stands under Left running, one that ended there does not;
 *   - a left-out Saved session is not in the file, and one main held for a tab of this computer is closed;
 *   - Don't open is the same with none chosen; the front tab falls to the first chosen; a tab opened meanwhile is kept;
 *   - every way out (Resume with all or with some, Don't open, the app closed or Close all while the window is up, a crash or a reload while it is
 *     up) ends with each saved session open, listed under Left running, still in the file, or closed, and until an answer came the file holds the
 *     whole offer. 'closed' is none of the first three: what a closed session leaves behind (the conversation its assistant keeps, for a local one
 *     the Transcripts page) is not checked here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionState, SavedSession } from '../../../src/shared/types'

/** The session file as main holds it: what was last saved, or null once cleared. */
let file: SessionState | null = null
const killed: string[] = []
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  session: {
    save: vi.fn(async (s: SessionState) => { file = structuredClone(s); return true }),
    clear: vi.fn(async () => { file = null; return true }),
    load: vi.fn(async () => structuredClone(file)),
    hasSaved: vi.fn(),
  },
  logsdb: { getResumeTarget: async () => null },
  pty: { kill: (id: string) => { killed.push(id) }, tabsRestored: () => {}, tabsComingBack: () => {} },
}

const {
  applyResumeChoice, restoreSavedSessions, setUnansweredRestore, persistSessionState, persistAfterDontOpen, closeWithNoSessions, discardAndClose,
  loadSavedStateAtStartup,
} = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { launchBlockedTabText } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { readTab } = await import('../../../src/renderer/lib/restore-run-app')
const { createRestoreRunner } = await import('../../../src/renderer/lib/restore-run')
composeRendererProviders()

const DID = 'b'.repeat(32)
const saved = (o: Partial<SavedSession> & { id: string }): SavedSession => ({
  label: o.id, workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', ...o,
})
const sshOf = (id: string, detachable: boolean): SavedSession => saved({
  id, sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID,
  sshConfig: { host: 'ridge.lan', port: 22, username: 'u', remotePath: '~', detachable } as SavedSession['sshConfig'],
})

/** One of each kind the window can hold. */
const KINDS = {
  local: saved({ id: 'local' }),
  'remote kept': sshOf('kept', true),
  'remote not kept': sshOf('notkept', false),
  'terminal only': saved({ id: 'shell', shellOnly: true }),
  'not available': saved({ id: 'codex', provider: 'codex' }),
} as const
type Kind = keyof typeof KINDS
const ALL = Object.values(KINDS)
const ids = (list: readonly { id: string }[]): string[] => list.map((s) => s.id).sort()
const offerOf = (sessions: SavedSession[], over: Partial<SessionState> = {}): SessionState => ({ sessions, activeSessionId: sessions[0]?.id ?? null, savedAt: 1, ...over })
const open = (): string[] => useSessionStore.getState().sessions.map((s) => s.id)
const leftRunning = (): string[] => useDetachedRemotesStore.getState().entries.map((e) => e.sessionId)
const liveTab = (id: string): never => ({ id, label: id, workingDirectory: 'C:/w', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude' }) as never

/** The app at the window: the offer unanswered, the file holding it. */
const atTheWindow = (offer: SessionState): SessionState => {
  file = structuredClone(offer)
  setUnansweredRestore(offer)
  return offer
}
/** App's answer (App.tsx answerResume): the choice applied, then the restore of what is chosen, or Don't open's save. */
const answer = async (offer: SessionState, chosen: string[], ended: string[] = []): Promise<void> => {
  setUnansweredRestore(null)
  const state = applyResumeChoice(offer, new Set(chosen), new Set(ended))
  if (state) await restoreSavedSessions(state, { current: true }, {})
  else await persistAfterDontOpen()
}

beforeEach(() => {
  file = null
  killed.length = 0
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
  useDetachedRemotesStore.setState({ entries: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false } })
})
afterEach(() => { setUnansweredRestore(null) })

describe('only what is chosen comes back', () => {
  it('the chosen reach the store and the file, the rest do not', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), saved({ id: 'b' }), saved({ id: 'c' })]))
    await answer(offer, ['a', 'c'])
    expect(open()).toEqual(['a', 'c'])
    expect(ids(file!.sessions)).toEqual(['a', 'c'])
  })

  it('a left-out Running one stands under Left running, in the store and in the file', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), sshOf('r', true)]))
    await answer(offer, ['a'])
    expect(open()).toEqual(['a'])
    expect(leftRunning()).toEqual(['r'])
    expect(file!.detachedRemotes!.map((e) => e.sessionId)).toEqual(['r'])
  })

  it('a left-running entry saved before stays beside the new one', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), sshOf('r', true)], {
      detachedRemotes: [{ sessionId: 'old', host: 'h', username: 'u', remotePath: '~', mux: 'tmux', label: 'old', detachedAt: 1 }],
    }))
    await answer(offer, ['a'])
    expect(leftRunning().sort()).toEqual(['old', 'r'])
    expect(file!.detachedRemotes!.map((e) => e.sessionId).sort()).toEqual(['old', 'r'])
  })

  it('a left-out one that ended there is Saved: no entry, its conversation stays where it is', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), sshOf('r', true)]))
    await answer(offer, ['a'], ['r'])
    expect(leftRunning()).toEqual([])
    expect(ids(file!.sessions)).toEqual(['a'])
  })

  it('a left-out tab of this computer is closed in main; a chosen one is not', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), saved({ id: 'b' }), sshOf('r', true)]))
    await answer(offer, ['a', 'r'])
    expect(killed).toEqual(['b'])
  })

  it('Don\'t open is the same with none chosen: nothing opens, the kept remote one stands under Left running', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), sshOf('r', true)]))
    await answer(offer, [])
    expect(open()).toEqual([])
    expect(leftRunning()).toEqual(['r'])
    expect(file!.sessions).toEqual([])
    expect(killed).toEqual(['a'])
  })

  it('a tab open and in front keeps no place for a saved front that was left out: the first chosen one is in front', async () => {
    // A live tab, brought back before the window, is in front of the app; the saved front tab is not ticked.
    useSessionStore.setState({ sessions: [liveTab('live')], activeSessionId: 'live' })
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), saved({ id: 'b' })], { activeSessionId: 'a' }))
    await answer(offer, ['b'])
    expect(open()).toEqual(['b', 'live'])
    expect(useSessionStore.getState().activeSessionId).toBe('b')
  })

  it('the front tab left out: the first chosen one is in front', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), saved({ id: 'b' }), saved({ id: 'c' })], { activeSessionId: 'a' }))
    await answer(offer, ['c', 'b'])
    expect(useSessionStore.getState().activeSessionId).toBe('b')
  })

  it('a front tab brought back before the window (after a crash) stays in front, and a tab opened meanwhile is kept', async () => {
    useSessionStore.setState({ sessions: [liveTab('live')], activeSessionId: 'live' })
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), saved({ id: 'b' })], { activeSessionId: 'live' }))
    await answer(offer, ['a'])
    expect(open().sort()).toEqual(['a', 'live'])
    expect(useSessionStore.getState().activeSessionId).toBe('live')
  })

  it('the whole offer chosen is the offer as it was', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), saved({ id: 'b' })], { activeSessionId: 'b' }))
    await answer(offer, ['a', 'b'])
    expect(open()).toEqual(['a', 'b'])
    expect(useSessionStore.getState().activeSessionId).toBe('b')
    expect(killed).toEqual([])
  })
})

describe('a ticked session whose assistant is off', () => {
  it('comes back as a tab that reads Not started, and the restore run begins no start for it', async () => {
    const offer = atTheWindow(offerOf([saved({ id: 'a' }), { ...KINDS['not available'] }, saved({ id: 'b' })], { activeSessionId: 'a' }))
    await answer(offer, ['a', 'codex', 'b'])
    const tab = useSessionStore.getState().sessions.find((s) => s.id === 'codex')!
    expect(tab.neverStarted).toBe(true)
    expect(launchBlockedTabText(tab)).toMatch(/^Not started\. Codex is off\./)
    // It is settled from the first moment: the run reads it as back, and never begins it; the others behind the front tab it does.
    expect(readTab('codex')).toBe('ready')
    const started: string[] = []
    const runner = createRestoreRunner({
      now: () => 0, setTimer: () => 0, clearTimer: () => {}, read: readTab, start: (id) => { started.push(id) }, sized: () => true,
      machineOf: () => null, wouldAsk: () => null, watch: () => () => {},
    })
    void runner.run({ ids: ['a', 'codex', 'b'], front: 'a' })
    expect(started).toEqual(['b'])
  })
})

/** Where one saved session is after a way out. */
type Where = 'open' | 'left running' | 'in the file' | 'closed'
const whereIs = (id: string): Where => {
  if (open().includes(id)) return 'open'
  if (leftRunning().includes(id)) return 'left running'
  if (file?.sessions.some((s) => s.id === id)) return 'in the file'
  return 'closed'
}

type WayName = 'Resume with all' | 'Resume with this one left out' | 'Don\'t open' | 'the app closed while the window is up' | 'Close all while the window is up'
  | 'a crash while the window is up' | 'a reload of the window'

const WAYS: Record<WayName, (offer: SessionState, id: string) => Promise<void>> = {
  'Resume with all': (offer) => answer(offer, offer.sessions.map((s) => s.id)),
  'Resume with this one left out': (offer, id) => answer(offer, offer.sessions.map((s) => s.id).filter((x) => x !== id)),
  'Don\'t open': (offer) => answer(offer, []),
  'the app closed while the window is up': async () => {
    await closeWithNoSessions({ restorePromptPending: true, cancelAutosave: () => {}, flush: async () => {}, allowClose: () => {} })
  },
  // After a crash, a tab brought back before the window is open under it: Keep running or Close all is asked.
  'Close all while the window is up': async () => {
    useSessionStore.setState({ sessions: [liveTab('live')], activeSessionId: 'live' })
    await discardAndClose({ isUpdate: false, flush: async () => {}, cancelAutosave: () => {}, gracefulExit: async () => {}, installAndRestart: async () => {}, allowClose: () => {} })
    useSessionStore.setState({ sessions: [], activeSessionId: null })
  },
  'a crash while the window is up': () => persistSessionState(),
  'a reload of the window': async () => {
    await persistSessionState()
    // The window starts again: the stores are empty, and the file is loaded.
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useDetachedRemotesStore.setState({ entries: [] })
    setUnansweredRestore(null)
    const again = await loadSavedStateAtStartup({ load: () => window.electronAPI.session.load() as Promise<SessionState | null>, reconcile: () => {} })
    expect(ids(again!.sessions)).toEqual(ids(ALL))
  },
}

/** What each way ends with, by kind. */
const EXPECTED: Record<WayName, Record<Kind, Where>> = {
  'Resume with all': { local: 'open', 'remote kept': 'open', 'remote not kept': 'open', 'terminal only': 'open', 'not available': 'open' },
  'Resume with this one left out': { local: 'closed', 'remote kept': 'left running', 'remote not kept': 'closed', 'terminal only': 'closed', 'not available': 'closed' },
  'Don\'t open': { local: 'closed', 'remote kept': 'left running', 'remote not kept': 'closed', 'terminal only': 'closed', 'not available': 'closed' },
  'the app closed while the window is up': { local: 'in the file', 'remote kept': 'in the file', 'remote not kept': 'in the file', 'terminal only': 'in the file', 'not available': 'in the file' },
  'Close all while the window is up': { local: 'in the file', 'remote kept': 'in the file', 'remote not kept': 'in the file', 'terminal only': 'in the file', 'not available': 'in the file' },
  'a crash while the window is up': { local: 'in the file', 'remote kept': 'in the file', 'remote not kept': 'in the file', 'terminal only': 'in the file', 'not available': 'in the file' },
  'a reload of the window': { local: 'in the file', 'remote kept': 'in the file', 'remote not kept': 'in the file', 'terminal only': 'in the file', 'not available': 'in the file' },
}

describe('nothing is lost on any way out', () => {
  for (const way of Object.keys(WAYS) as WayName[]) {
    for (const kind of Object.keys(KINDS) as Kind[]) {
      it(`${way}: ${kind}`, async () => {
        const id = KINDS[kind].id
        const offer = atTheWindow(offerOf(ALL.map((s) => ({ ...s }))))
        await WAYS[way](offer, id)
        expect(whereIs(id)).toBe(EXPECTED[way][kind])
      })
    }
  }

  it('a Close all while the window is up writes no closed tab back', async () => {
    atTheWindow(offerOf([saved({ id: 'a' })]))
    await WAYS['Close all while the window is up']({ sessions: [], activeSessionId: null, savedAt: 1 }, 'a')
    expect(ids(file!.sessions)).toEqual(['a'])
  })
})
