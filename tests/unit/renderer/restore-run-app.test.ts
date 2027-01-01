// @vitest-environment jsdom
/**
 * The restore run wired to the app's stores (2.1.3-beta.42, WAIT42 PR 7, #825): lib/restore-run-app.ts.
 *
 * What it reads of a tab (ready, pending, a question for the user, a machine that was not reached, gone), what it would ask at a tab's first
 * click (so a tab that asks is kept and not begun), which machine a tab is on, and the one way a tab behind the front is begun: it is laid out
 * behind the front tab (useStartNowStore), exactly the way the old Start the rest began one, with no size handed to it: the one rule of
 * terminal widths (#848, terminal/terminalSize.ts) gives it the width its pane has, once it has its first measure. The engine itself is
 * restore-run.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../helpers/window-providers'

// The output channel of each tab: who listens, and a way to say something on it.
const dataListeners = new Map<string, Set<(data: string) => void>>()
const emit = (id: string, data = 'x'): void => { for (const cb of [...(dataListeners.get(id) ?? [])]) cb(data) }
// Main's word that the next output of a tab is its replay at its holder's size (the old screen): who listens, and the two together as main sends them.
// On the same channel main says once that the old screen is over: all of it sent, and the tab's size gone out.
const replayListeners = new Map<string, Set<(notice: unknown) => void>>()
const sayReplay = (id: string, said: unknown): void => { for (const cb of [...(replayListeners.get(id) ?? [])]) cb(said) }
const oldScreen = (id: string, text = 'the old screen'): void => {
  sayReplay(id, { cols: 103, rows: 27, length: text.length })
  emit(id, text)
}
const oldScreenOver = (id: string): void => sayReplay(id, { over: true })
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
    onReplayAtHolderSize: vi.fn((id: string, cb: (notice: unknown) => void) => {
      const set = replayListeners.get(id) ?? new Set<(notice: unknown) => void>()
      replayListeners.set(id, set)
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
const { useTabLinkStore, noteStartIssued, noteStartAnswered } = await import('../../../src/renderer/stores/tabLinkStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { snapshot, local } = await import('./accounts-snapshot-harness')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useLogsStore } = await import('../../../src/renderer/stores/useLogsStore')
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useExcalidrawStore } = await import('../../../src/renderer/stores/excalidrawStore')
const { useStartNowStore } = await import('../../../src/renderer/components/terminal/coveredPane')
const { terminalSize } = await import('../../../src/renderer/components/terminal/terminalSize')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
const { markSpawned, clearSpawned, markTakenOver } = await import('../../../src/renderer/ptyTracker')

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
  useGitHubStore.setState({ panelVisible: true, sessionStates: {} })
  app.resetRestoreRunForTests()
})
afterEach(() => {
  for (const id of IDS) clearSpawned(id)
  terminalSize.dispose()
  document.body.textContent = ''
  vi.restoreAllMocks()
})

/** A terminal view as TerminalView is to the rule: a pane, a terminal as wide as its columns in 8 px cells, a fit of the pane, and its first
 *  fit and start. `shown`: the tab in front; else it starts behind it, laid out. */
const row = () => {
  let el = document.getElementById('row')
  if (!el) {
    el = document.createElement('div')
    el.id = 'row'
    el.style.width = '1918px'
    document.body.appendChild(el)
    terminalSize.watchRow(el)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const style = (this as HTMLElement).style
      const width = parseFloat(style.width) || 0
      return { width, height: parseFloat(style.height) || 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
    })
  }
  return el
}
function view(id: string, shown: boolean) {
  const pane = document.createElement('div')
  pane.style.width = '1918px'
  pane.style.height = '540px'
  const element = document.createElement('div')
  const screen = document.createElement('div')
  screen.className = 'xterm-screen'
  element.appendChild(screen)
  pane.appendChild(element)
  row().appendChild(pane)
  const term = {
    cols: 80, rows: 24, element, options: { scrollback: 1000, fontFamily: 'f', fontSize: 14 },
    resize(c: number, r: number) { this.cols = c; this.rows = r; screen.style.width = `${c * 8}px` },
  }
  term.resize(80, 24)
  const fit = () => term.resize(Math.floor((parseFloat(pane.style.width) - 14) / 8), 27)
  terminalSize.add({ id, term, fitAddon: { fit }, pane, shown: () => shown, renderer: () => 'webgl' })
  terminalSize.firstFit(id, { adopted: false })
  terminalSize.spawned(id, term.cols, term.rows)
  return term
}
/** The rule's first measure: the front tab's first fit on screen. */
const measureRule = () => { view('front-view', true) }


describe('the tab behind the front is begun the way Start the rest began it', () => {
  it('laid out behind the front tab to build and spawn, and handed no size', () => {
    app.startRestoredTab('b')
    expect(useStartNowStore.getState().ids).toEqual({ b: true })
  })
})

describe('each tab of a restore starts at the rule\'s width (#848)', () => {
  it('the second and third as soon as the rule has its first measure; a tab whose panel is open at fewer columns; none is sent a size after its start', async () => {
    vi.useFakeTimers()
    const sent = vi.fn()
    ;(window as unknown as { electronAPI: { pty: Record<string, unknown> } }).electronAPI.pty.resize = sent
    const started: Record<string, [number, number]> = {}
    const stop = useStartNowStore.subscribe((s) => {
      for (const id of Object.keys(s.ids)) if (!started[id]) { const t = view(id, false); started[id] = [t.cols, t.rows]; markSpawned(id) }
    })
    try {
      setTabs(tab('a', { shellOnly: true }), tab('b', { shellOnly: true, githubIntegration: { enabled: true } }), tab('c', { shellOnly: true }))
      row()
      const ended = app.restoreRunner.run({ ids: ['a', 'b', 'c'], front: 'a' })
      await vi.advanceTimersByTimeAsync(1_000)
      expect(started, 'nothing but the front tab until it has been measured').toEqual({})
      const front = view('a', true)
      expect(front.cols).toBe(238)
      expect(started, 'begun at once, at the measure').toEqual({ b: [Math.floor((1918 - 340 - 14) / 8), 27], c: [238, 27] })
      markSpawned('a')
      await vi.advanceTimersByTimeAsync(2_000)
      await expect(ended).resolves.toMatchObject({ total: 3, ready: 3, kept: 0 })
      expect(sent, 'no size after a start').not.toHaveBeenCalled()
    } finally {
      stop()
      app.restoreRunner.release()
      vi.useRealTimers()
    }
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

  it('the second run after a crash (the live tab on screen is not one of its own): its tabs are begun at once, with no measure to wait for', async () => {
    vi.useFakeTimers()
    try {
      setTabs(tab('live', { shellOnly: true }), tab('rest1', { shellOnly: true }), tab('rest2', { shellOnly: true }))
      markSpawned('live')
      const ended = app.restoreRunner.run({ ids: ['rest1', 'rest2'], front: 'live' })
      expect(useStartNowStore.getState().ids).toEqual({ rest1: true, rest2: true })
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
      measureRule()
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

// 2.1.3-beta.43 (#877): after an update, a tab is back when its session has drawn at the tab's own size and its card has the status it had.
describe('a tab is back when its own screen is drawn and its card has its status (2.1.3-beta.43, #877)', () => {
  const spawn = (...ids: string[]) => { app.hearFirstOutput(ids); for (const id of ids) markSpawned(id) }
  const percent = (id: string, contextPercent: number) => useSessionStore.getState().updateSession(id, { contextPercent })

  it('the screen the app before left, written at its old width, is not the tab\'s own: the tab is back at the output after main says it is over', () => {
    spawn('a')
    oldScreen('a')
    expect(app.readTab('a')).toBe('pending')
    oldScreenOver('a')
    expect(app.readTab('a'), 'the word itself draws nothing').toBe('pending')
    emit('a', 'redrawn')
    expect(app.readTab('a')).toBe('ready')
  })

  it('the rest of an old screen that comes before main\'s word is not the redraw, however long after the first of it', () => {
    vi.useFakeTimers()
    try {
      spawn('a')
      oldScreen('a')
      vi.advanceTimersByTime(10_000)
      emit('a', 'the rest of the old screen')
      expect(app.readTab('a')).toBe('pending')
      oldScreenOver('a')
      emit('a', 'redrawn')
      expect(app.readTab('a')).toBe('ready')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a tab whose program ended before main\'s word is settled, as any tab whose program ended', () => {
    spawn('a')
    oldScreen('a')
    useSessionStore.getState().updateSession('a', { ptyExited: true } as never)
    expect(app.readTab('a')).toBe('ready')
  })

  it('a terminal-only tab sent an old screen waits for its redraw too; one sent none is back once its start answers', () => {
    spawn('c')
    expect(app.readTab('c')).toBe('ready')
    oldScreen('c')
    expect(app.readTab('c')).toBe('pending')
    oldScreenOver('c')
    emit('c', 'redrawn')
    expect(app.readTab('c')).toBe('ready')
  })

  it('a held plain terminal, the run over it: main\'s answer comes before its old screen, and the run ends at its redraw, not at the answer', async () => {
    vi.useFakeTimers()
    try {
      app.hearFirstOutput(['c'])
      let end: unknown
      const ended = app.restoreRunner.run({ ids: ['c'], front: 'c' }).then((e) => { end = e })
      // As its view does it: the start is marked, and noted as awaited in the same turn, before the call goes out.
      const token = markSpawned('c')
      noteStartIssued('c', token)
      await vi.advanceTimersByTimeAsync(100)
      expect(end, 'the start has not answered').toBeUndefined()
      // Main's answer: it took a held terminal over.
      markTakenOver('c')
      noteStartAnswered('c', token, true)
      await vi.advanceTimersByTimeAsync(300)
      expect(end, 'the start has answered and nothing has come yet').toBeUndefined()
      oldScreen('c')
      await vi.advanceTimersByTimeAsync(1_700)
      expect(end, 'the old screen is not the tab\'s own').toBeUndefined()
      oldScreenOver('c')
      emit('c', 'redrawn')
      await vi.advanceTimersByTimeAsync(500)
      await ended
      expect(end).toMatchObject({ total: 1, ready: 1, kept: 0 })
    } finally {
      // Forgets the awaited start, should an expectation have thrown before its answer.
      useTabLinkStore.getState().set('c', null)
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })

  it('a tab of another machine that has sent its old screen has answered: not drawn yet, it is not said to be silent', () => {
    setTabs(tab('a', { sessionType: 'ssh', remoteVia: 'helper', sshConfig: { host: 'edge-box', port: 22, username: 'me' } }))
    spawn('a')
    oldScreen('a')
    expect(app.readTab('a')).toBe('answered')
    oldScreenOver('a')
    emit('a', 'redrawn')
    expect(app.readTab('a')).toBe('ready')
  })

  it('what comes while the old screen is still being written is not the redraw: the size has not gone to the session yet', () => {
    measureRule()
    spawn('a')
    view('a', false)
    let written: (() => void) | undefined
    terminalSize.drawAt('a', { cols: 103, rows: 27 }, (parsed) => { written = parsed })
    oldScreen('a')
    emit('a', 'output before the new size')
    expect(app.readTab('a')).toBe('pending')
    written!()
    expect(app.readTab('a')).toBe('pending')
    oldScreenOver('a')
    emit('a', 'redrawn')
    expect(app.readTab('a')).toBe('ready')
  })

  // The write of a very large old screen can outlast main's wait for the tab's size: main goes on with the size it has, says so, and the
  // program draws while the tab is still writing. It may draw nothing more. The screen is large, so it reaches the window after main sent it.
  it.each([0, 100, 200, 400])('an old screen that reaches the window %i ms after main sent it, main going on while it is still written: what is drawn then counts once the write ends', async (late) => {
    vi.useFakeTimers()
    try {
      measureRule()
      app.hearFirstOutput(['a'])
      let end: unknown
      const ended = app.restoreRunner.run({ ids: ['a'], front: 'a' }).then((e) => { end = e })
      markSpawned('a')
      view('a', false)
      // Main sends the old screen now.
      await vi.advanceTimersByTimeAsync(late)
      let written: (() => void) | undefined
      terminalSize.drawAt('a', { cols: 103, rows: 27 }, (parsed) => { written = parsed })
      oldScreen('a')
      // Main gives up waiting for the tab's size 3 s after it sent the screen, and the program draws 60 ms later.
      await vi.advanceTimersByTimeAsync(3_000 - late)
      oldScreenOver('a')
      await vi.advanceTimersByTimeAsync(60)
      emit('a', 'drawn at the new size')
      await vi.advanceTimersByTimeAsync(300)
      expect(end, 'still being written').toBeUndefined()
      written!()
      await vi.advanceTimersByTimeAsync(600)
      expect(end).toMatchObject({ total: 1, ready: 1, kept: 0 })
      await ended
    } finally {
      app.restoreRunner.release()
      vi.useRealTimers()
    }
  })

  it('a session kept over an update whose card had a status is not back until its card has it again', () => {
    setTabs(tab('a', { hadStatus: true }))
    spawn('a')
    markTakenOver('a')
    emit('a')
    expect(app.readTab('a')).toBe('pending')
    percent('a', 12)
    expect(app.readTab('a')).toBe('ready')
  })

  it('a Codex tab is held to the same two: its own screen, and the status it had', () => {
    setTabs(tab('a', { provider: 'codex', hadStatus: true }))
    spawn('a')
    markTakenOver('a')
    oldScreen('a')
    expect(app.readTab('a')).toBe('pending')
    oldScreenOver('a')
    emit('a', 'redrawn')
    expect(app.readTab('a')).toBe('pending')
    percent('a', 30)
    expect(app.readTab('a')).toBe('ready')
  })

  it('on another machine it reads answered meanwhile, never silent', () => {
    setTabs(tab('a', { hadStatus: true, sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } }))
    spawn('a')
    markTakenOver('a')
    emit('a')
    expect(app.readTab('a')).toBe('answered')
    percent('a', 12)
    expect(app.readTab('a')).toBe('ready')
  })

  it('no status is waited for where none can come: a tab that had none, a run that started anew, a terminal only', () => {
    setTabs(tab('a'), tab('b', { hadStatus: true }), tab('c', { hadStatus: true, shellOnly: true }))
    spawn('a', 'b', 'c')
    markTakenOver('a')
    markTakenOver('c')
    emit('a')
    emit('b')
    // The terminal taken over is waited for its screen (2.1.3-beta.43, #877), and for no status.
    emit('c')
    expect(app.readTab('a')).toBe('ready')
    expect(app.readTab('b')).toBe('ready')
    expect(app.readTab('c')).toBe('ready')
  })

  it('a new start of the tab forgets that the run before it was taken over', () => {
    setTabs(tab('a', { hadStatus: true }))
    spawn('a')
    markTakenOver('a')
    markSpawned('a')
    emit('a')
    expect(app.readTab('a')).toBe('ready')
  })
})
