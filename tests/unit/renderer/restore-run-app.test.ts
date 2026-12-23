// @vitest-environment jsdom
/**
 * The restore run wired to the app's stores (2.1.3-beta.42, WAIT42 PR 7, #825): lib/restore-run-app.ts.
 *
 * What it reads of a tab (ready, pending, a question for the user, a machine that was not reached, gone), what it would ask at a tab's first
 * click (so a tab that asks is kept and not begun), which machine a tab is on, whether two tabs' panes have the same shape, and the one way a
 * tab behind the front is begun: its size is the front tab's (so its first click resizes nothing), and it is laid out behind the front tab
 * (useStartNowStore), exactly the way the old Start the rest began one. The engine itself is restore-run.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The output channel of each tab: who listens, and a way to say something on it.
const dataListeners = new Map<string, Set<(data: string) => void>>()
const emit = (id: string): void => { for (const cb of [...(dataListeners.get(id) ?? [])]) cb('x') }
// The flow state main pushes for a tab of another machine: who listens, and a way to push one.
const flowListeners = new Map<string, Set<(msg: { state: string; running?: true }) => void>>()
const push = (id: string, msg: { state: string; running?: true }): void => { for (const cb of [...(flowListeners.get(id) ?? [])]) cb(msg) }
// Main's words on a machine's helper update: who listens, and a way to say one.
const updateListeners = new Set<(n: { sessionId: string; state: string }) => void>()
const helperSays = (sessionId: string, state: string): void => { for (const cb of [...updateListeners]) cb({ sessionId, state }) }
;(window as unknown as { electronAPI: unknown }).electronAPI = {
  pty: {
    onData: vi.fn((id: string, cb: (data: string) => void) => {
      const set = dataListeners.get(id) ?? new Set<(data: string) => void>()
      dataListeners.set(id, set)
      set.add(cb)
      return () => { set.delete(cb) }
    }),
  },
  machines: { remote: { onHelperUpdate: vi.fn((cb: (n: { sessionId: string; state: string }) => void) => { updateListeners.add(cb); return () => { updateListeners.delete(cb) } }) } },
  ssh: {
    onFlowState: vi.fn((id: string, cb: (msg: { state: string; running?: true }) => void) => {
      const set = flowListeners.get(id) ?? new Set<(msg: { state: string; running?: true }) => void>()
      flowListeners.set(id, set)
      set.add(cb)
      return () => { set.delete(cb) }
    }),
  },
}

const app = await import('../../../src/renderer/lib/restore-run-app')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { snapshot, local } = await import('./accounts-snapshot-harness')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useLogsStore } = await import('../../../src/renderer/stores/useLogsStore')
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useExcalidrawStore } = await import('../../../src/renderer/stores/excalidrawStore')
const { useStartNowStore, lastShownSize, noteShownSize } = await import('../../../src/renderer/components/terminal/coveredPane')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')

const tab = (id: string, over: Record<string, unknown> = {}) => ({
  id, label: id, workingDirectory: 'C:/work', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...over,
})
const IDS = ['a', 'b', 'c', 'd', 'e', 'live', 'rest1', 'rest2', 'early', 'quiet']
const setTabs = (...tabs: Array<ReturnType<typeof tab>>) => useSessionStore.setState({ sessions: tabs as never, activeSessionId: tabs[0]?.id ?? null })

beforeEach(() => {
  setTabs(tab('a'), tab('b'), tab('c', { shellOnly: true }))
  useTabLinkStore.setState({ links: {}, nothing: {} })
  useAccountGateStore.setState({ queue: [], predetermined: [] } as never)
  useLaunchAckStore.setState({ queue: [] } as never)
  useAccountProfilesStore.setState({ profiles: [] } as never)
  useStartNowStore.setState({ ids: {} })
  app.resetRestoreRunForTests()
})
afterEach(() => { for (const id of IDS) clearSpawned(id) })

describe('the tab behind the front is begun the way Start the rest began it', () => {
  it('its size is the front tab\'s, so its first click resizes nothing; and it is laid out behind the front tab to build and spawn', () => {
    expect(lastShownSize('b')).toBeUndefined()
    app.startRestoredTab('b', { cols: 132, rows: 41 })
    expect(lastShownSize('b')).toEqual({ cols: 132, rows: 41 })
    expect(useStartNowStore.getState().ids).toEqual({ b: true })
  })

  it('with no size to give (the front tab has none yet), nothing is seeded and the tab is still begun', () => {
    app.startRestoredTab('c', undefined)
    expect(lastShownSize('c')).toBeUndefined()
    expect(useStartNowStore.getState().ids).toEqual({ c: true })
  })

  it('a size that is no size (0 columns) is not noted', () => {
    app.startRestoredTab('d', { cols: 0, rows: 0 })
    expect(lastShownSize('d')).toBeUndefined()
  })

  it('the run hands the front tab\'s noted size on: the runner reads it from the same place the view notes it', () => {
    noteShownSize('a', 120, 30)
    expect(lastShownSize('a')).toEqual({ cols: 120, rows: 30 })
  })
})

describe('two tabs have the same shape unless a side pane is open on either', () => {
  it('closed panes: the same shape; a Logs, browser or canvas pane open on either: not', () => {
    expect(app.sameShapeTabs('a', 'b')).toBe(true)
    useLogsStore.setState({ bySessionId: { a: { isOpen: true } } } as never)
    expect(app.sameShapeTabs('a', 'b')).toBe(false)
    expect(app.sameShapeTabs('b', 'a')).toBe(false)
    useLogsStore.setState({ bySessionId: {} } as never)
    useWebviewStore.setState({ bySessionId: { b: { isOpen: true } } } as never)
    expect(app.sameShapeTabs('a', 'b')).toBe(false)
    useWebviewStore.setState({ bySessionId: {} } as never)
    useExcalidrawStore.setState({ bySessionId: { a: { isOpen: true } } } as never)
    expect(app.sameShapeTabs('a', 'c')).toBe(false)
    useExcalidrawStore.setState({ bySessionId: {} } as never)
    expect(app.sameShapeTabs('a', 'c')).toBe(true)
  })
})

describe('the machine a tab is on', () => {
  it('one key per host and port, whatever its case or spaces; this computer and a tab that is gone have none', () => {
    setTabs(
      tab('a'),
      tab('b', { sessionType: 'ssh', sshConfig: { host: ' Edge-Box ', port: 22, username: 'me' } }),
      tab('c', { sessionType: 'ssh', sshConfig: { host: 'edge-box', port: 22, username: 'other' } }),
      tab('d', { sessionType: 'ssh', sshConfig: { host: 'edge-box', port: 2222, username: 'me' } }),
    )
    expect(app.machineKeyOf('a')).toBeNull()
    expect(app.machineKeyOf('b')).toBe('edge-box:22')
    expect(app.machineKeyOf('c')).toBe(app.machineKeyOf('b'))
    expect(app.machineKeyOf('d')).toBe('edge-box:2222')
    expect(app.machineKeyOf('gone')).toBeNull()
  })
})

describe('what the stores say of a tab (readTab)', () => {
  it('gone when the tab is not open; pending until the start answered', () => {
    expect(app.readTab('gone')).toBe('gone')
    expect(app.readTab('c')).toBe('pending')
  })

  it('a terminal-only tab is ready the moment its start answered; one that runs a CLI also waits for its first output', () => {
    markSpawned('c')
    expect(app.readTab('c')).toBe('ready')
    markSpawned('a')
    expect(app.readTab('a')).toBe('pending')
  })

  it('a link that is not live yet holds it pending', () => {
    markSpawned('c')
    useTabLinkStore.getState().set('c', 'attaching')
    expect(app.readTab('c')).toBe('pending')
    useTabLinkStore.getState().set('c', null)
    expect(app.readTab('c')).toBe('ready')
  })

  it('a start that reached nothing: unreached for a machine that was not reached; ready (settled, by rule) for a refusal, a tab Not started or one that ended', () => {
    useTabLinkStore.getState().noteNothing('a', 'unreached')
    expect(app.readTab('a')).toBe('unreached')
    useTabLinkStore.getState().noteNothing('b', 'refused')
    expect(app.readTab('b')).toBe('ready')
    useTabLinkStore.setState({ links: {}, nothing: {} })
    setTabs(tab('a', { neverStarted: true }), tab('b', { ptyExited: true }))
    expect(app.readTab('a')).toBe('ready')
    expect(app.readTab('b')).toBe('ready')
  })

  it('a question for the user is an ask, in the cover\'s own words: the account choice, the sign-in to confirm', async () => {
    const queue = (sessionId: string) => ({ sessionId, resolve: () => {}, requestId: 1 })
    useAccountGateStore.setState({ queue: [queue('a')] } as never)
    expect(app.readTab('a')).toEqual({ asks: app.ASK_WORDS.account })
    useAccountGateStore.setState({ queue: [] } as never)
    useLaunchAckStore.setState({ queue: [queue('b')] } as never)
    expect(app.readTab('b')).toEqual({ asks: app.ASK_WORDS.signIn })
    expect(app.ASK_WORDS).toEqual({ account: 'Choose account', signIn: 'Confirm sign-in', password: 'Password sign-in', passphrase: 'Key passphrase' })
  })
})

describe('what a first click on a tab would ask (wouldAskTab): the view\'s own rules, so a tab that asks is kept and not begun', () => {
  it('nothing for a tab that is gone, one with no assistant recorded, or one that is a terminal only', () => {
    expect(app.wouldAskTab('gone')).toBeNull()
    setTabs(tab('a', { provider: undefined }), tab('c', { shellOnly: true }))
    expect(app.wouldAskTab('a')).toBeNull()
    expect(app.wouldAskTab('c')).toBeNull()
  })

  it('the account choice for a local tab with two accounts to choose between, unless it was resumed on its own account (predetermined)', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1' }, { id: 'p2' }] } as never)
    expect(app.wouldAskTab('a')).toBe(app.ASK_WORDS.account)
    useAccountGateStore.setState({ predetermined: ['a'] } as never)
    expect(app.wouldAskTab('a')).not.toBe(app.ASK_WORDS.account)
  })

  it('never for a tab on a machine: its account is the machine\'s', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1' }, { id: 'p2' }] } as never)
    setTabs(tab('a', { sessionType: 'ssh', sshConfig: { host: 'edge-box', port: 22, username: 'me' } }))
    expect(app.wouldAskTab('a')).not.toBe(app.ASK_WORDS.account)
  })
})

describe('the run\'s one runner', () => {
  it('is one runner for the app, with no view until a run begins', () => {
    expect(app.restoreRunner.view()).toBeNull()
    expect(app.restoreRunner.busy()).toBe(false)
  })

  it('output that came before the run began is heard: a tab that printed while its restore was landing is back, not Not ready', async () => {
    setTabs(tab('early'))
    // App begins listening before the restore puts the tabs in the store; the start answers and prints before the run begins.
    app.hearFirstOutput(['early'])
    markSpawned('early')
    emit('early')
    expect(app.readTab('early')).toBe('ready')
  })

  it('a tab listened for before the run began tells the run the moment it first prints, with no tick between', async () => {
    vi.useFakeTimers()
    try {
      setTabs(tab('quiet'))
      app.hearFirstOutput(['quiet'])
      const ended = app.restoreRunner.run({ ids: ['quiet'], front: 'quiet' })
      markSpawned('quiet')
      expect(app.restoreRunner.view()?.back).toBe(0)
      emit('quiet')
      // No timer was moved: the run heard it from the listener itself.
      expect(app.restoreRunner.view()?.back).toBe(1)
      await expect(ended).resolves.toMatchObject({ total: 1, ready: 1, kept: 0 })
    } finally {
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })

  it('a run that ends leaves no listener behind, for a tab that never printed too; a restore that did not land drops its own', async () => {
    vi.useFakeTimers()
    try {
      setTabs(tab('quiet'))
      app.hearFirstOutput(['quiet'])
      const ended = app.restoreRunner.run({ ids: ['quiet'], front: 'quiet' })
      expect(dataListeners.get('quiet')?.size).toBe(1)
      await vi.advanceTimersByTimeAsync(31_000)
      await ended
      expect(dataListeners.get('quiet')?.size).toBe(0)
      app.hearFirstOutput(['early'])
      app.stopHearing(['early'])
      expect(dataListeners.get('early')?.size ?? 0).toBe(0)
    } finally {
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })

  it('the second run after a crash (the live tab on screen is not one of its own): its tabs are begun at once, at the live tab\'s size', async () => {
    vi.useFakeTimers()
    try {
      setTabs(tab('live', { shellOnly: true }), tab('rest1', { shellOnly: true }), tab('rest2', { shellOnly: true }))
      markSpawned('live')
      noteShownSize('live', 120, 30)
      const ended = app.restoreRunner.run({ ids: ['rest1', 'rest2'], front: 'live' })
      expect(useStartNowStore.getState().ids).toEqual({ rest1: true, rest2: true })
      expect([lastShownSize('rest1'), lastShownSize('rest2')]).toEqual([{ cols: 120, rows: 30 }, { cols: 120, rows: 30 }])
      markSpawned('rest1')
      markSpawned('rest2')
      await expect(ended).resolves.toMatchObject({ total: 2, ready: 2, kept: 0 })
    } finally {
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })
})

describe('a tab of another machine that has answered and printed nothing (2.1.3-beta.42, #825)', () => {
  const remote = (id: string, over: Record<string, unknown> = {}) =>
    tab(id, { sessionType: 'ssh', remoteVia: 'helper', sshConfig: { host: 'edge-box', port: 22, username: 'me' }, ...over })

  it('reads answered once main says so (the CLI runs there), though its screen is still held for its first output', () => {
    setTabs(remote('a'))
    app.hearFirstOutput(['a'])
    markSpawned('a')
    useTabLinkStore.getState().set('a', 'attaching')
    expect(app.readTab('a')).toBe('pending')
    push('a', { state: 'through-helper' })
    expect(app.readTab('a'), 'a flow state without that word says nothing of the machine').toBe('pending')
    push('a', { state: 'through-helper', running: true })
    expect(app.readTab('a')).toBe('answered')
    emit('a')
    useTabLinkStore.getState().set('a', null)
    expect(app.readTab('a')).toBe('ready')
    app.stopHearing(['a'])
    expect(flowListeners.get('a')?.size ?? 0).toBe(0)
  })

  it('a linked, silent tab and a second tab of the same machine: the second is begun, and the silent one is Not ready', async () => {
    vi.useFakeTimers()
    try {
      setTabs(remote('a'), remote('b', { shellOnly: true }))
      app.hearFirstOutput(['a', 'b'])
      const ended = app.restoreRunner.run({ ids: ['a', 'b'], front: 'a' })
      markSpawned('a')
      noteShownSize('a', 100, 30)
      useTabLinkStore.getState().set('a', 'attaching')
      expect(useStartNowStore.getState().ids, 'the machine is asked of one tab first').toEqual({})
      push('a', { state: 'through-helper', running: true })
      await vi.advanceTimersByTimeAsync(200)
      expect(useStartNowStore.getState().ids, 'the machine answered: its other tab is begun').toEqual({ b: true })
      markSpawned('b')
      await vi.advanceTimersByTimeAsync(10_000)
      await expect(ended).resolves.toMatchObject({ total: 2, ready: 1, kept: 1, keptIds: ['a'] })
      expect(app.restoreRunner.view()?.chips.find((c) => c.id === 'a')).toMatchObject({ state: 'kept', word: 'Not ready' })
    } finally {
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })
})

describe('a tab of another machine is not asked about the sign-in of this computer (2.1.3-beta.42, #825)', () => {
  // The default Codex sign-in here is one nobody has confirmed: a tab here asks before it starts; a tab that signs in on its machine does not.
  beforeEach(() => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: true, codexAnswered: true } } as never)
    useProviderAccountsStore.setState({ snapshot: snapshot({ accounts: [{ ...local, isProviderDefault: true }] }) })
  })
  afterEach(() => {
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS })
    useProviderAccountsStore.setState({ snapshot: null })
  })

  // Ids of their own: a size noted for a tab outlives its test, and a front tab with a size is not asked.
  const here = () => tab('d', { provider: local.providerId })
  const there = () => tab('e', { provider: local.providerId, sessionType: 'ssh', sshConfig: { host: 'edge-box', port: 22, username: 'me' } })

  it('the tab here would ask to confirm the sign-in; the same tab on a machine would ask nothing', () => {
    setTabs(here(), there())
    expect(app.wouldAskTab('d')).toBe(app.ASK_WORDS.signIn)
    expect(app.wouldAskTab('e')).toBeNull()
  })

  it('in a run the tab here is kept and the tab on the machine is begun', async () => {
    vi.useFakeTimers()
    try {
      setTabs(here(), there())
      app.hearFirstOutput(['d', 'e'])
      const ended = app.restoreRunner.run({ ids: ['d', 'e'], front: 'd' })
      expect(useStartNowStore.getState().ids).toEqual({ e: true })
      markSpawned('e')
      emit('e')
      await expect(ended).resolves.toMatchObject({ total: 2, ready: 1, kept: 1, keptIds: ['d'] })
    } finally {
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })
})

// #877: the machine's helper is updated before the tab can start; that time is not the tab's own.
describe('a tab whose machine\'s helper is being updated', () => {
  const remote = (id: string) => tab(id, { sessionType: 'ssh', remoteVia: 'helper', sshConfig: { host: 'edge-box', port: 22, username: 'me' } })

  it('reads updating while main says so, and not after the update, however it ends', () => {
    setTabs(remote('a'))
    app.hearFirstOutput(['a'])
    markSpawned('a')
    for (const end of ['failed', 'waiting', 'again']) {
      helperSays('a', 'updating')
      expect(app.readTab('a'), end).toBe('updating')
      helperSays('another', end)
      expect(app.readTab('a'), end).toBe('updating')
      helperSays('a', end)
      expect(app.readTab('a'), end).toBe('pending')
    }
    helperSays('a', 'updating')
    app.stopHearing(['a'])
    expect(updateListeners.size).toBe(0)
    expect(app.readTab('a'), 'nothing is left of it once the run stopped hearing').toBe('pending')
  })

  it('an update that passed is the machine\'s answer: until its output the tab reads answered, so it is not said to be silent', () => {
    setTabs(remote('b'))
    app.hearFirstOutput(['b'])
    helperSays('b', 'updating')
    helperSays('b', 'updated')
    markSpawned('b')
    useTabLinkStore.getState().set('b', 'attaching')
    expect(app.readTab('b')).toBe('answered')
    emit('b')
    useTabLinkStore.getState().set('b', null)
    expect(app.readTab('b')).toBe('ready')
  })

  it('the cover ending after the update passed and before the new start says Not ready: the machine has answered', async () => {
    vi.useFakeTimers()
    try {
      setTabs(remote('c'))
      app.hearFirstOutput(['c'])
      const ended = app.restoreRunner.run({ ids: ['c'], front: 'c' })
      helperSays('c', 'updating')
      await vi.advanceTimersByTimeAsync(29_500)
      // The update passed; the start of the app's own restart has not come back when the cover's 30 s end.
      helperSays('c', 'updated')
      await vi.advanceTimersByTimeAsync(600)
      await expect(ended).resolves.toMatchObject({ total: 1, ready: 0, kept: 1, keptIds: ['c'] })
      expect(app.restoreRunner.view()?.chips[0]).toMatchObject({ state: 'kept', word: 'Not ready' })
    } finally {
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })
})
