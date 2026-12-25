// @vitest-environment jsdom
/**
 * 2.1.3-beta.31, lane L16, S34: a start that left
 * a Claude Code session's saved extra CLI arguments out says so on screen,
 * once, in the launch-note place above the terminal (never in its buffer:
 * VM finding V1, a new PTY's first frame on Windows clears a line written
 * there), in main's words: LEFT_OUT_LEAD and the rule's own reason
 * (pty:spawn's `extraArgsLeftOut`, src/main/ipc/pty-handlers.ts
 * withExtraArgsLeftOut). The owner's rule: a fallback never stays silent, and
 * says its own reason. That includes a drive path on a Mac or Linux SSH
 * machine, which the tab's mark cannot see when the config does not name the
 * machine's kind; only the start can say it. Red before this lane's fix
 * round, which showed the note nowhere.
 *
 * The harness is terminalview-held-terminal-lost.test.tsx's: a mock terminal
 * that records its writes, the stores and the spawn tracker mocked, main's IPC
 * a stub whose spawn answers as main does.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  /** In order: every write and line the terminal was given. */
  const calls: string[] = []
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    buffer = { active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0, getLine: (_y: number) => undefined } }
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) { this.options = { ...(opts ?? {}) }; MockTerminal.last = this }
    open(el: HTMLElement) { this.element = el }
    loadAddon() {}
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    paste() {}
    clearSelection() {}
    getSelection() { return '' }
    resize(cols: number, rows: number) { this.cols = cols; this.rows = rows }
    write(data: string, cb?: () => void) { calls.push(`write ${data}`); cb?.() }
    writeln(line: string) { calls.push(`writeln ${line}`) }
    dispose() {}
  }
  const updates: Array<[string, Record<string, unknown>]> = []
  const sessionState: any = {
    sessions: [] as any[],
    activeSessionId: 's-1',
    updateSession: (id: string, patch: Record<string, unknown>) => { updates.push([id, patch]) },
    getSession: (id: string) => sessionState.sessions.find((s: any) => s.id === id),
  }
  const spawned = new Set<string>()
  const tokens = new Map<string, number>()
  const counter = { last: 0 }
  return { MockTerminal, calls, updates, sessionState, spawned, tokens, counter }
})

vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() { const t = H.MockTerminal.last; if (t) { t.cols = 93; t.rows = 27 } }
    proposeDimensions() { return { cols: 93, rows: 27 } }
  },
}))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss() { return { dispose() {} } } clearTextureAtlas() {} dispose() {} } }))
vi.mock('../../../src/renderer/components/terminal/atlasCoordinator', () => ({
  atlasCoordinator: { register: () => () => {}, notifyCleared: () => {}, resyncIfBehind: () => {} },
}))
vi.mock('../../../src/renderer/components/terminal/staleGlyphRepaint', () => ({
  createStaleGlyphRepainter: () => ({ schedule() {}, settle() {}, settleStrong() {}, strongIfStale() {}, dispose() {} }),
  shouldRepaintOnOutput: () => false,
  shouldSoftRepaintOnOutput: () => false,
  outputRepaintIntervalMs: () => 1000,
  ACTIVATION_MAX_STALE_MS: 1000,
  WHEEL_ACTIVE_MS: 100,
}))
vi.mock('../../../src/renderer/components/terminal/terminalTheme', () => ({ getTerminalTheme: () => ({ background: '#000000' }) }))
vi.mock('../../../src/renderer/components/terminal/terminalKeybindings', () => ({ installTerminalKeybindings: () => () => {} }))
vi.mock('../../../src/renderer/components/terminal/repaintRegistry', () => ({
  registerRepainter: () => () => {},
  requestResync: () => {},
  scheduleBleedRepaints: () => {},
}))
vi.mock('../../../src/renderer/components/terminal/geometryResync', () => ({
  createGeometryResync: () => ({ fire() {}, dispose() {} }),
}))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(H.sessionState), { getState: () => H.sessionState }),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  useRestartSession: () => ({ restart: () => {} }),
  restartSessionNow: () => true,
  restartPartnerNow: () => true,
}))
vi.mock('../../../src/renderer/session-persistence', () => ({
  persistLastUsedAccount: () => {},
  persistSessionProviderAccount: () => Promise.resolve(),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: (id: string) => H.spawned.has(id),
  markSpawned: (id: string) => { H.spawned.add(id); const t = ++H.counter.last; H.tokens.set(id, t); return t },
  markTakenOver: () => {},
  isCurrentSpawn: (id: string, t: number | undefined) => H.spawned.has(id) && t !== undefined && H.tokens.get(id) === t,
  clearSpawned: (id: string) => { H.spawned.delete(id); H.tokens.delete(id) },
  killSessionPty: () => {},
}))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const st = { settings: { terminal: {} } }
  return {
    useSettingsStore: Object.assign((sel: any) => sel(st), { getState: () => st }),
    DEFAULT_TERMINAL_SETTINGS: {},
    gpuRenderingEnabled: () => false,
  }
})
// Lane L19 recheck MINOR 2: a start's note is the tab's toast (the store's
// notify), never a bar above the terminal; each one given is recorded.
const hintNotes = vi.hoisted(() => ({ list: [] as Array<{ id: string; text: string; origin?: string; queue?: boolean; untilSeen?: boolean }> }))
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = {
    show: () => {},
    notify: (id: string, n: Record<string, unknown>) => { hintNotes.list.push({ id, ...n } as never) },
    resolve: () => {},
    // What a tab's Conversation not found toast reads to know it is up (it keeps nothing here, so nothing listens for a prompt).
    notices: {} as Record<string, unknown>,
    held: {} as Record<string, unknown>,
    queued: {} as Record<string, unknown>,
  }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))
vi.mock('../../../src/renderer/hooks/useCursorLayerVisibility', () => ({ useCursorLayerVisibility: () => {} }))

/** What main answers the next start with. */
let ANSWER: unknown = { started: true }
/** A note main sends while an SSH tab's start is under way (#531's usual path). */
let usualPathCb: ((note: string) => void) | undefined
const spawn = vi.fn((_id: string, _opts: Record<string, unknown>) => Promise.resolve(ANSWER))
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    spawn,
    onData: vi.fn(() => () => {}),
    onExit: vi.fn(() => () => {}),
    onReplayAtHolderSize: vi.fn(() => () => {}),
    onHeldTerminalLost: vi.fn(() => () => {}),
    onUsualPathNote: vi.fn((_id: string, cb: (note: string) => void) => { usualPathCb = cb; return () => {} }),
  },
  logsdb: { getResumeTarget: vi.fn(async () => null) },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
}

Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { constructor(_cb: () => void) {} observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO
Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true }, configurable: true })

let rafQueue: FrameRequestCallback[] = []
const installRaf = () => {
  const req = (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length }
  ;(window as any).requestAnimationFrame = req
  ;(globalThis as any).requestAnimationFrame = req
  ;(window as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).cancelAnimationFrame = () => {}
}
const frame = () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)) }
const microtasks = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const { LEFT_OUT_LEAD } = await import('../../../src/shared/extra-args-marks')
const { claudeExtraArgsProblem } = await import('../../../src/shared/extra-args')

let container: HTMLDivElement
let root: Root
let mounts = 0

/** A Claude Code tab's view mounted and its start settled. */
const mounted = async (props: Record<string, unknown> = {}, beforeAnswer?: () => void) => {
  mounts++
  act(() => { root.render(React.createElement(TerminalView as any, { key: `s-1-${mounts}`, sessionId: 's-1', cwd: 'C:/proj', isActive: true, provider: 'claude', shellOnly: false, ...props })) })
  await act(async () => {
    frame() // initTerminal
    await microtasks()
    beforeAnswer?.()
    frame() // fitAndSpawn
    await microtasks()
  })
}
/** The start notes given to the tab's toast (lane L19 recheck MINOR 2), in
 *  order, and the newest one's sentence (null: none). */
const startNotes = () => hintNotes.list.filter((n) => n.id === 's-1' && String(n.origin).startsWith('start:'))
const noteText = () => startNotes().at(-1)?.text ?? null
/** The note as main builds it (pty-handlers.ts, the restore step's reason). */
const leftOutNote = (args: string, opts?: Parameters<typeof claudeExtraArgsProblem>[1]) => `${LEFT_OUT_LEAD} ${claudeExtraArgsProblem(args, opts)}`

beforeEach(() => {
  rafQueue = []
  installRaf()
  spawn.mockClear()
  ANSWER = { started: true }
  usualPathCb = undefined
  hintNotes.list.length = 0
  H.calls.length = 0
  H.updates.length = 0
  H.spawned.clear()
  H.tokens.clear()
  H.MockTerminal.last = null
  H.sessionState.activeSessionId = 's-1'
  H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude' }]
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('S34: a start that left the saved extra CLI arguments out says so in the tab\'s toast (lane L19 recheck MINOR 2)', () => {
  it('a Claude Code tab on this computer: main\'s note, the lead and the rule\'s own reason, in the tab\'s toast and not in the terminal\'s buffer', async () => {
    const note = leftOutNote('--verbose --model=x')
    expect(note).toMatch(/^The saved extra CLI arguments were left out at start: /)
    ANSWER = { started: true, extraArgsLeftOut: note }
    await mounted({ extraArgs: '--verbose --model=x' })
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(noteText()).toBe(note)
    expect(startNotes()[0]).toMatchObject({ queue: true, untilSeen: true, origin: 'start:s-1' })
    // No bar above the terminal: nothing in the view's own column says it.
    expect(container.querySelector('[data-testid="switch-note"]')).toBeNull()
    expect(container.querySelector('[role="status"]')).toBeNull()
    expect(H.calls.some((c) => c.includes(LEFT_OUT_LEAD))).toBe(false)
  })

  it('an SSH tab on a Mac or Linux machine whose config does not name the machine\'s kind: the drive path the start left out is said too, with its own reason', async () => {
    H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: '/home/u/proj', color: '#89b4fa', sessionType: 'ssh', provider: 'claude' }]
    const drive = '--plugin-dir=C:/work/plugin'
    const note = leftOutNote(drive, { host: 'posix' })
    expect(note).toMatch(/is a Windows drive path, and this session runs on a Mac or Linux machine/)
    ANSWER = { started: true, extraArgsLeftOut: note }
    await mounted({ extraArgs: drive, cwd: undefined, ssh: { host: 'build-box', port: 22, username: 'u', remotePath: '/home/u/proj' } })
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(noteText()).toBe(note)
  })

  it('beside another note of the same start (an SSH tab\'s usual-path note, said while it started), both are said, each in turn, the start\'s own last', async () => {
    H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: '/home/u/proj', color: '#89b4fa', sessionType: 'ssh', provider: 'claude' }]
    const note = leftOutNote('--plugin-dir=C:/work/plugin', { host: 'posix' })
    ANSWER = { started: true, extraArgsLeftOut: note }
    await mounted({ extraArgs: '--plugin-dir=C:/work/plugin', cwd: undefined, ssh: { host: 'build-box', port: 22, username: 'u', remotePath: '/home/u/proj' } }, () => {
      act(() => { usualPathCb?.('This start took the usual SSH path.') })
    })
    // Each is its own note: the store keeps the second waiting behind the
    // first (queue), so each is seen (paste-hint-store.test.ts).
    expect(startNotes().map((n) => n.text)).toEqual(['This start took the usual SSH path.', note])
    expect(startNotes().every((n) => n.queue === true)).toBe(true)
  })

  it('a start that left nothing out shows no note', async () => {
    ANSWER = { started: true }
    await mounted({ extraArgs: '--verbose' })
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(noteText()).toBeNull()
  })

  it('a start that started nothing shows no left-out note, whatever the answer carries', async () => {
    ANSWER = { started: false, extraArgsLeftOut: leftOutNote('--model=x') }
    await mounted({ extraArgs: '--model=x' })
    expect(noteText()).toBeNull()
  })

  it('an answer whose note is not a string shows none', async () => {
    ANSWER = { started: true, extraArgsLeftOut: { not: 'a string' } }
    await mounted({ extraArgs: '--model=x' })
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(noteText()).toBeNull()
  })

  it('the note is shown with every control character taken out, as every line the app writes', async () => {
    ANSWER = { started: true, extraArgsLeftOut: `${LEFT_OUT_LEAD} a\x1b[31m reason` }
    await mounted({ extraArgs: '--model=x' })
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(noteText()).not.toBeNull()
    expect(noteText()).not.toContain('\x1b')
    expect(noteText()).toMatch(/^The saved extra CLI arguments were left out at start: a/)
  })
})

describe('a conversation main could not find: a local Claude Code tab says so in its toast, with one action where the resume list can start', () => {
  const NOTE = 'conversation-not-found'
  const NOTE_NO_LIST = 'conversation-not-found-no-list'
  const found = () => hintNotes.list.filter((n) => n.id === 's-1' && n.text === 'Conversation not found')

  it('main\'s note on the start-note channel: a state and Pick one, on the start note\'s own giver', async () => {
    await mounted({}, () => { act(() => { usualPathCb?.(NOTE) }) })
    expect(found()).toHaveLength(1)
    expect(found()[0]).toMatchObject({ origin: 'start:s-1', queue: true, untilSeen: true, tone: 'info' })
    expect((found()[0] as { action?: { label: string } }).action?.label).toBe('Pick one')
  })

  it('main\'s second word (the resume list cannot start here): the same state and no action, its hover the way out', async () => {
    await mounted({}, () => { act(() => { usualPathCb?.(NOTE_NO_LIST) }) })
    expect(found()).toHaveLength(1)
    expect(found()[0]).toMatchObject({ origin: 'start:s-1', queue: true, untilSeen: true, tone: 'info', title: 'In the tab, type /resume to pick an earlier conversation' })
    expect((found()[0] as { action?: unknown }).action).toBeUndefined()
  })

  it('an opening text main could not give its start: the words a prompt that was not sent has, on the start note\'s own giver', async () => {
    await mounted({}, () => { act(() => { usualPathCb?.('opening-text-not-sent'); usualPathCb?.('opening-text-not-sent '); usualPathCb?.('opening-text') }) })
    const notes = hintNotes.list.filter((n) => n.id === 's-1')
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ text: 'Not sent: text refused', origin: 'start:s-1', queue: true, untilSeen: true, tone: 'info' })
    expect((notes[0] as { action?: unknown }).action).toBeUndefined()
  })

  it('the not-held line is a start note that waits behind another notice already up, in place of taking its place (2.1.3-beta.44)', async () => {
    const line = 'Not held by the session helper: the session helper could not be set up.'
    ANSWER = { started: true, extraArgsLeftOut: leftOutNote('--verbose --model=x'), notHeld: line }
    await mounted({ extraArgs: '--verbose --model=x' })
    expect(startNotes().map((n) => [n.text, (n as { behind?: boolean }).behind ?? false])).toEqual([[leftOutNote('--verbose --model=x'), false], [line, true]])
    expect(startNotes()[1]).toMatchObject({ queue: true, untilSeen: true, origin: 'start:s-1' })
  })

  it('a terminal-only tab on this computer reads the channel for the not-held words alone', async () => {
    await mounted({ shellOnly: true }, () => { act(() => { usualPathCb?.(NOTE); usualPathCb?.('opening-text-not-sent') }) })
    expect(startNotes()).toEqual([])
    expect(found()).toEqual([])
  })

  it.each([['a Claude Code tab', false], ['a terminal tab', true]])('the helper fails while %s waits for its start: the tab\'s toast says it, once (2.1.3-beta.44)', async (_which, shellOnly) => {
    const sentence = 'Not held by the session helper: The session helper could not be set up. This tab runs the usual way and ends when the app closes.'
    await mounted({ shellOnly }, () => { act(() => { usualPathCb?.(sentence) }) })
    expect(startNotes()).toHaveLength(1)
    expect(startNotes()[0]).toMatchObject({ text: sentence, behind: true, queue: true, untilSeen: true, origin: 'start:s-1' })
  })

  it('any other word on the channel is no conversation note on a local tab', async () => {
    await mounted({}, () => { act(() => { usualPathCb?.('password: something else') }) })
    expect(found()).toEqual([])
  })

  it('a word that only starts like one of the two is refused too', async () => {
    await mounted({}, () => { act(() => { usualPathCb?.('conversation-not-found-nolist'); usualPathCb?.(`${NOTE} `); usualPathCb?.(`${NOTE_NO_LIST}-x`) }) })
    expect(found()).toEqual([])
  })
})
