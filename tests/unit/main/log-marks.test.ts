// What happened between two readings of the minute line (#849): each kind is
// counted where it is known (the door), never by a call to mark() here, and a
// few kinds also write a line of their own. Made-up displays, hook events
// (the recorded ones of tests/fixtures/b32-capture among them) and accounts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ipcMain } from 'electron'
import { logInfo } from '../../../src/main/debug-logger'
import { _resetLogMarksForTest, noteSignedIn, noteDisplayEvent, noteTabStarted, noteWindowState, takeMarks, watchDisplays, watchHookMarks, watchLock, watchSignIns, windowStateOf } from '../../../src/main/log-marks'
import { forgetLogFacts, noteStart } from '../../../src/main/log-facts'
import { openSession, setAccount } from '../../../src/main/sessions/session-directory'
import { registerDebugHandlers } from '../../../src/main/ipc/debug-handlers'
import { hookEvent, onHookEvent } from '../../../src/main/session-signals/hooks'
import { feedEntryOf } from '../../../src/main/hooks/hooks-gateway'
import { _emitForTest } from '../../../src/main/effort-tracker'
import { _resetBackgroundContextForTest, forgetSession, workAtWork } from '../../../src/main/background-context'
import { createWindowHome, type HomeDisplay } from '../../../src/main/window-home'
import { pasteImageKey, setPasteDeps, setRemotePasteRoute, _resetPasteForTest } from '../../../src/main/paste'
import { runCanvasRender } from '../../../src/main/canvas-mcp-tool'

const said = () => vi.mocked(logInfo).mock.calls.map((c) => String(c[0]))
const read = (file: string) => readFileSync(join(resolve(__dirname, '..', '..', '..', 'src', 'main'), file), 'utf8')

beforeEach(() => {
  _resetLogMarksForTest()
  _resetBackgroundContextForTest()
  forgetLogFacts()
  vi.mocked(logInfo).mockClear()
})
afterEach(() => { vi.useRealTimers() })

describe('paste, an image: counted where the paste is answered', () => {
  beforeEach(() => { _resetPasteForTest() })
  it('one that reached the session counts; one that did not, not', async () => {
    let answer: { outcome: string; reason?: string; note?: string } = { outcome: 'sent' }
    setPasteDeps({ platform: 'win32', where: () => 'helper' } as never)
    setRemotePasteRoute({ paste: async () => answer } as never)
    await pasteImageKey({ sessionId: 'h1', chord: 'image', focused: false })
    answer = { outcome: 'pasted' }
    await pasteImageKey({ sessionId: 'h1', chord: 'image', focused: true })
    answer = { outcome: 'not-pasted', reason: 'no-picture', note: 'x' }
    await pasteImageKey({ sessionId: 'h1', chord: 'image', focused: true })
    expect(takeMarks()).toEqual(['paste 2'])
  })
})

describe('the window\'s own marks: one channel, the app\'s window alone, a closed list, at most 20 a second', () => {
  const win = { isDestroyed: () => false, webContents: { mainFrame: {} } }
  const own = { sender: win.webContents, senderFrame: win.webContents.mainFrame }
  function channel(): (event: unknown, kind: unknown, detail: unknown) => void {
    vi.mocked(ipcMain.on).mockClear()
    registerDebugHandlers(() => win as never)
    const call = vi.mocked(ipcMain.on).mock.calls.find(([ch]) => ch === 'log:mark')!
    return call[1] as never
  }

  it('takes a paste with its size, a page of the app and the canvas button, and drops everything else without a word', () => {
    vi.useFakeTimers({ now: 5_000 })
    const send = channel()
    send(own, 'paste', 12)
    send(own, 'page', 'machines')
    send(own, 'canvas', 1)
    for (const [kind, detail] of [['page', 'sessions'], ['page', 'nowhere'], ['page', 3], ['paste', 'twelve'], ['paste', -1], ['paste', 2.5], ['locked', 1], ['display', 'x'], [undefined, undefined]]) send(own, kind, detail)
    // Another frame, another window: not the app's window.
    send({ sender: win.webContents, senderFrame: {} }, 'page', 'help')
    send({ sender: {}, senderFrame: win.webContents.mainFrame }, 'page', 'help')
    expect(takeMarks()).toEqual(['paste 1 (12 KB)', 'page machines', 'canvas 1'])
    expect(said()).toEqual([])
  })

  it('takes at most 20 in a second, and again in the next one', () => {
    vi.useFakeTimers({ now: 5_000 })
    const send = channel()
    for (let i = 0; i < 50; i++) send(own, 'canvas', 1)
    expect(takeMarks()).toEqual(['canvas 20'])
    vi.setSystemTime(6_000)
    send(own, 'canvas', 1)
    expect(takeMarks()).toEqual(['canvas 1'])
  })
})

describe('the canvas: a render by the canvas\'s own tool', () => {
  it('a render counts; a refused one does not', async () => {
    const deps = { renderVersion: () => ({ canvasId: 'canvas-abc', versionId: 'v3' }), getReviewCounts: () => null, canvasRootsForSession: () => ({ project: null, worktree: null, worktreePending: false }) } as never
    const ok = await runCanvasRender({ mode: 'design', html: '<!doctype html><p>hi</p>' }, 'sess-mine', deps)
    expect(ok.isError).toBe(false)
    const refused = await runCanvasRender({ mode: 'design', html: 7 }, 'sess-mine', deps)
    expect(refused.isError).toBe(true)
    expect(takeMarks()).toEqual(['canvas 1'])
  })
})

describe('compaction: SessionStart from a compaction, from any assistant, here or elsewhere', () => {
  it('is counted, with a line of its own naming its session', () => {
    const stop = watchHookMarks(onHookEvent)
    const start = (source: string) => hookEvent(feedEntryOf('aaaaaaaaaaaaaaaaaaaaaaaa', 'SessionStart', { source }), 'helper')
    start('startup')
    start('clear')
    start('compact')
    stop()
    expect(takeMarks()).toEqual(['compaction 1'])
    expect(said()).toEqual(['[hooks] aaaaaaaaaaaaaaaaaaaaaaaa: the conversation was compacted'])
  })
})

describe('account switch: a start on another account than the tab\'s last one', () => {
  const TAB = 'bbbbbbbbbbbbbbbbbbbbbbbb'
  it('counts and says it; the same account again does not', () => {
    openSession(TAB)
    const start = (id: string) => { noteStart(TAB, {}); setAccount(TAB, { provider: 'claude', id }); noteTabStarted(TAB) }
    start('profile-one')
    start('profile-one')
    start('profile-two')
    // A start whose account is told with it, and written nowhere yet.
    noteStart(TAB, { account: 'profile-two' })
    noteTabStarted(TAB)
    expect(takeMarks()).toEqual(['account switch 1'])
    expect(said()).toEqual([`[accounts] ${TAB}: a start on another account`])
  })

  it('the default account is an account: to it and from it are switches; a start with none known says nothing', () => {
    const OTHER = 'abababababababababababab'
    // Each start opens the tab again, as a spawn does: an account written as none lets go of the record.
    const start = (id: string | null | undefined) => { openSession(OTHER); noteStart(OTHER, {}); setAccount(OTHER, id === undefined ? null : { provider: 'claude', id }); noteTabStarted(OTHER) }
    start(null)
    start('profile-one')
    start(null)
    start(undefined)
    start(null)
    start('profile-one')
    expect(takeMarks()).toEqual(['account switch 3'])
  })

  it('a start that waits, on another account than the last, is marked: its account is the one it was asked with', () => {
    const WAITS = 'cdcdcdcdcdcdcdcdcdcdcdcd'
    openSession(WAITS)
    noteStart(WAITS, {})
    setAccount(WAITS, { provider: 'claude', id: 'profile-one' })
    noteTabStarted(WAITS)
    // Nothing is written for this one yet.
    noteStart(WAITS, { account: 'profile-two' })
    noteTabStarted(WAITS)
    expect(takeMarks()).toEqual(['account switch 1'])
  })

  it('is asked of each start pty:spawn makes, once it has started', () => {
    const handler = read('ipc/pty-handlers.ts')
    expect(handler.indexOf('noteTabStarted(sessionId)')).toBeGreaterThan(handler.indexOf('const result = await spawnSession(sessionId, claim, options)'))
  })
})

describe('sign-in and sign-out: the accounts service\'s list of who is signed in, compared', () => {
  it('each change once, with its account; a list not yet read is no change', () => {
    let listener: () => void = () => {}
    let accounts: Array<{ id: string; lastKnownAuthState: string }> = []
    let mode = 'recovery'
    watchSignIns({ subscribe: (fn: () => void) => { listener = fn; return () => {} }, snapshot: () => ({ registry: { mode }, accounts }) })
    listener()
    mode = 'ready'
    accounts = [{ id: 'acct-alpha1', lastKnownAuthState: 'signed-in' }, { id: 'acct-beta22', lastKnownAuthState: 'unknown' }]
    listener()
    expect(takeMarks()).toEqual([])
    accounts = [{ id: 'acct-alpha1', lastKnownAuthState: 'signed-out' }, { id: 'acct-beta22', lastKnownAuthState: 'signed-in' }]
    listener()
    listener()
    // A check under way says neither.
    accounts = [{ id: 'acct-alpha1', lastKnownAuthState: 'signed-out' }, { id: 'acct-beta22', lastKnownAuthState: 'unknown' }]
    listener()
    expect(takeMarks()).toEqual(['sign-out 1', 'sign-in 1'])
    expect(said()).toEqual(['[accounts] acct-alpha1: signed out', '[accounts] acct-beta22: signed in'])
    accounts = []
    noteSignedIn(accounts)
    expect(takeMarks()).toEqual(['sign-out 1'])
  })

  it('a list that cannot be read for a moment is no list: nobody signed out, and the same people read again signed in to nothing', () => {
    let listener: () => void = () => {}
    let accounts: Array<{ id: string; lastKnownAuthState: string }> = [{ id: 'acct-alpha1', lastKnownAuthState: 'signed-in' }]
    let mode = 'ready'
    watchSignIns({ subscribe: (fn: () => void) => { listener = fn; return () => {} }, snapshot: () => ({ registry: { mode }, accounts: mode === 'ready' ? accounts : [] }) })
    for (const m of ['recovery', 'unavailable', 'ready']) { mode = m; listener() }
    expect(takeMarks()).toEqual([])
    // A list that was read and is empty is one: they are signed out.
    accounts = []
    listener()
    expect(takeMarks()).toEqual(['sign-out 1'])
  })

  it('the first account added to an empty list, signed in, is a sign-in', () => {
    let listener: () => void = () => {}
    let accounts: Array<{ id: string; lastKnownAuthState: string }> = []
    watchSignIns({ subscribe: (fn: () => void) => { listener = fn; return () => {} }, snapshot: () => ({ registry: { mode: 'ready' }, accounts }) })
    accounts = [{ id: 'acct-alpha1', lastKnownAuthState: 'signed-in' }]
    listener()
    expect(takeMarks()).toEqual(['sign-in 1'])
  })
})

describe('displays: the events themselves, after 1.5 s of quiet, against the last mark', () => {
  const screenOf = (id: number, width = 2560, scaleFactor = 1): HomeDisplay => ({ id, label: `d${id}`, scaleFactor, bounds: { x: id * 3000, y: 0, width, height: 1440 }, workArea: { x: id * 3000, y: 0, width, height: 1400 }, size: { width, height: 1440 } })
  class Screen extends EventEmitter {
    displays = [screenOf(1), screenOf(2), screenOf(3)]
    getAllDisplays() { return this.displays }
    getCursorScreenPoint() { return { x: 0, y: 0 } }
    set(next: HomeDisplay[], event: string, changed?: string[]) { this.displays = next; this.emit(event, {}, next[0] ?? screenOf(9), changed) }
  }

  it('screens gone at 12:31 and back two hours later: two marks, each at its own time; a change of size alone is one', async () => {
    vi.useFakeTimers({ now: 0 })
    const screen = new Screen()
    const window = Object.assign(new EventEmitter(), { webContents: new EventEmitter(), isDestroyed: () => false, isMaximized: () => false, isFullScreen: () => false, isMinimized: () => false, getBounds: () => ({ x: 6100, y: 10, width: 800, height: 600 }), getNormalBounds: () => ({ x: 6100, y: 10, width: 800, height: 600 }), setBounds: () => {}, maximize: () => {}, unmaximize: () => {}, setFullScreen: () => {} })
    watchDisplays(() => screen.getAllDisplays())
    const home = createWindowHome({ window: window as never, screen: screen as never, power: new EventEmitter(), clock: { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }, places: true, willResizeIsUsers: true, onDisplayEvent: noteDisplayEvent })
    await vi.advanceTimersByTimeAsync(20_000)
    const all = screen.displays
    // Three events within a second: one mark.
    screen.set(all.slice(0, 2), 'display-removed')
    await vi.advanceTimersByTimeAsync(400)
    screen.set(all.slice(0, 1), 'display-removed')
    await vi.advanceTimersByTimeAsync(400)
    screen.set(all.slice(0, 1), 'display-metrics-changed', ['workArea'])
    await vi.advanceTimersByTimeAsync(1_600)
    expect(said()).toEqual(['[window] display 3 to 1'])
    await vi.advanceTimersByTimeAsync(2 * 3_600_000)
    screen.set(all, 'display-added')
    await vi.advanceTimersByTimeAsync(1_600)
    expect(said()).toEqual(['[window] display 3 to 1', '[window] display 1 to 3'])
    screen.set([screenOf(1, 1920), all[1], all[2]], 'display-metrics-changed', ['bounds'])
    await vi.advanceTimersByTimeAsync(1_600)
    screen.set([screenOf(1, 1920), all[1], all[2]], 'display-metrics-changed', ['workArea'])
    await vi.advanceTimersByTimeAsync(1_600)
    expect(takeMarks()).toEqual(['display 3 to 1', 'display 1 to 3', 'display 3, other sizes'])
    home.dispose()
  })
})

describe('locked, unlocked, and the window out of sight and back', () => {
  it('each with a line of its own for the lock, none for the window', () => {
    const power = new EventEmitter()
    watchLock(power)
    power.emit('lock-screen')
    const win = { visible: true, focused: true, isVisible() { return this.visible }, isMinimized: () => false, isFocused() { return this.focused } }
    noteWindowState(windowStateOf(win))
    win.visible = false
    noteWindowState(windowStateOf(win))
    power.emit('unlock-screen')
    win.visible = true
    win.focused = false
    noteWindowState(windowStateOf(win))
    noteWindowState(windowStateOf(win))
    expect(takeMarks()).toEqual(['locked', 'window hidden', 'unlocked', 'window shown'])
    expect(said()).toEqual(['[main] the computer was locked', '[main] the computer was unlocked'])
  })

  it('the window\'s state is read from its own three answers', () => {
    const win = (visible: boolean, minimized: boolean, focused: boolean) => ({ isVisible: () => visible, isMinimized: () => minimized, isFocused: () => focused })
    expect([win(true, false, true), win(true, false, false), win(true, true, false), win(false, false, false)].map(windowStateOf)).toEqual(['front', 'behind', 'hidden', 'hidden'])
  })

  it('index.ts hands them the doors: the lock beside the sleep hooks, the window\'s own events, the displays and the accounts', () => {
    const index = read('index.ts')
    for (const call of ['watchLock(powerMonitor)', 'noteWindowState(windowStateOf(win))', 'watchDisplays(', 'onDisplayEvent: noteDisplayEvent', 'watchHookMarks(onHookEvent)', 'watchSignIns(']) expect(index).toContain(call)
  })
})

describe('agents and workflows at work, from the hook events (never from a screen)', () => {
  const SID = 'cccccccccccccccccccccccc'
  const at = () => workAtWork([SID])
  const send = (name: string, payload: Record<string, unknown> = {}) => { _emitForTest(feedEntryOf(SID, name, payload)); return at() }
  const tasks = (...list: Array<[string, string?]>) => ({ background_tasks: list.map(([type, id]) => ({ type, ...(id ? { id } : {}), status: 'running' })) })

  it('the recorded run: a background agent past its turn\'s end, then a workflow with an agent of its own', () => {
    const events = readFileSync(resolve(__dirname, '..', '..', 'fixtures', 'b32-capture', 'linux-x64', 'f13-hooks.txt'), 'utf8')
      .split('\n').filter(Boolean).map((l) => JSON.parse(l.slice(l.indexOf(' ') + 1)) as Record<string, unknown>)
    const seen: Array<[string, number, number]> = []
    for (const e of events) {
      const name = String(e.hook_event_name)
      // The effort a turn carries is the status strip's, not counted here (and would push to a window).
      delete e.effort
      const { agents, workflows } = send(name, e)
      if (['SubagentStart', 'SubagentStop', 'Stop'].includes(name) || (name === 'PostToolUse' && e.tool_name === 'Workflow')) seen.push([name, agents, workflows])
    }
    expect(seen).toEqual([
      ['SubagentStart', 1, 0], ['Stop', 1, 0], ['SubagentStop', 0, 0], ['Stop', 0, 0],
      ['PostToolUse', 0, 1], ['Stop', 0, 1], ['SubagentStart', 1, 1], ['SubagentStop', 0, 1], ['Stop', 0, 0],
    ])
  })

  it('one background agent and one workflow: 2 and 1, then 1 and 0, then none', () => {
    send('SubagentStart', { agent_id: 'a1' })
    send('PostToolUse', { tool_name: 'Workflow' })
    expect(send('SubagentStart', { agent_id: 'w1' })).toEqual({ agents: 2, workflows: 1 })
    expect(send('Stop', tasks(['subagent', 'a1'], ['workflow', 'wf']))).toEqual({ agents: 2, workflows: 1 })
    send('SubagentStop', { agent_id: 'w1', ...tasks(['subagent', 'a1'], ['workflow', 'wf']) })
    expect(send('Stop', tasks(['subagent', 'a1']))).toEqual({ agents: 1, workflows: 0 })
    expect(send('SubagentStop', { agent_id: 'a1', ...tasks() })).toEqual({ agents: 0, workflows: 0 })
  })

  it('a stop that never comes is put right at the next turn\'s end; a compaction loses nothing', () => {
    send('SubagentStart', { agent_id: 'lost' })
    expect(send('Stop', tasks())).toEqual({ agents: 0, workflows: 0 })
    send('SubagentStart', { agent_id: 'on' })
    expect(send('SessionStart', { source: 'compact' })).toEqual({ agents: 1, workflows: 0 })
    expect(send('SessionStart', { source: 'clear' })).toEqual({ agents: 0, workflows: 0 })
  })

  it('another machine\'s list has types and no ids: the newest are kept', () => {
    send('SubagentStart', { agent_id: 'e1' })
    send('SubagentStart', { agent_id: 'e2' })
    expect(send('Stop', tasks(['subagent'], ['shell']))).toEqual({ agents: 1, workflows: 0 })
    expect(send('SubagentStop', { agent_id: 'e2', ...tasks() })).toEqual({ agents: 0, workflows: 0 })
    expect(send('Stop', tasks(['subagent'], ['subagent']))).toEqual({ agents: 2, workflows: 0 })
  })

  it('an older version with no list clears both at a turn\'s end; the session\'s end leaves none', () => {
    send('SubagentStart', {})
    send('PostToolUse', { tool_name: 'Workflow' })
    expect(send('Stop', {})).toEqual({ agents: 0, workflows: 0 })
    send('SubagentStart', { agent_id: 'b' })
    send('PostToolUse', { tool_name: 'Workflow' })
    forgetSession(SID)
    expect(at()).toEqual({ agents: 0, workflows: 0 })
  })
})
