// @vitest-environment jsdom
/**
 * Command buttons v1 (approved 2026-12-11, canvas b02fbd20; ADR-040, PR 2):
 * where a press of a partner button types.
 *
 * A session on another machine has two partners: the machine's
 * (`<id>-partner`) and this computer's (`<id>-partner-here`). A button set to
 * This computer (place 'here') types into this computer's; any other into the
 * machine's, behind the gate that waits for the machine's shell (#86). On a
 * tab on this computer there is one partner, `<id>-partner`, and every button
 * types there. A partner that has never been opened is opened and brought into
 * view first; its line waits for its shell, so no keystroke is lost.
 *
 *   far tab, here press      -> only <id>-partner-here, opened into view, typed
 *                               at its first output; never the machine's gate
 *   far tab, session press   -> only <id>-partner, and only once main reports
 *                               the machine's shell; nothing before
 *   near tab, either press   -> only <id>-partner
 *   first press, never opened-> nothing until the shell is up, then the line
 *                               once; a shell that never starts gets nothing,
 *                               and the tab's toast says so
 *   in view, still starting  -> (review fix round) a partner on this computer
 *                               in view but not up yet waits for its shell too
 *   a toast on a far tab     -> (review fix round) names the partner it was
 *                               for: the machine by its name, or This computer
 *   an unknown place         -> nothing typed anywhere
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let COMMANDS: any[] = []
const FAR = { sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '/srv/app' } }
let SESSION: Record<string, unknown> = {}
let GEN = 100

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) =>
    sel({ sessions: [{ id: 's-1', label: 't', workingDirectory: 'C:\\work', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet', createdAt: 1, ...SESSION }],
      activeSessionId: 's-1', updateSession: vi.fn() }),
}))
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({
    commands: COMMANDS, sections: [], addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(),
    reorderCommands: vi.fn(), updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
  }),
}))
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: { collapsedSectionIds: [] }, toggleSection: vi.fn() }),
}))
vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: (sel: any) => sel({ startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), bySessionId: {} }),
  pollUrlForContent: vi.fn(() => Promise.resolve(false)),
  probeWebviewUrls: vi.fn(() => Promise.resolve(false)),
}))
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/LogsButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/CommandDialog', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/ToolbarPopup', () => ({ default: () => null }))

const ptyWrite = vi.fn()
/** main's flow state per PTY id, as `ssh.getState` answers it. */
let FLOW: Record<string, string> = {}
const flowListeners = new Map<string, Set<(msg: { state: string }) => void>>()
const sshApi = {
  onFlowState: vi.fn((id: string, cb: (msg: { state: string }) => void) => {
    const set = flowListeners.get(id) ?? new Set()
    set.add(cb)
    flowListeners.set(id, set)
    return () => { set.delete(cb) }
  }),
  getState: vi.fn(async (id: string) => ({ state: FLOW[id] ?? 'connecting' })),
}
/** The renderer's output channel per PTY id (preload pty.onData). */
const dataListeners = new Map<string, Set<(data: string) => void>>()
const onData = vi.fn((id: string, cb: (data: string) => void) => {
  const set = dataListeners.get(id) ?? new Set()
  set.add(cb)
  dataListeners.set(id, set)
  return () => { set.delete(cb) }
})
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: ptyWrite, onData },
  ssh: sshApi,
}

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')

let container: HTMLDivElement
let root: Root
const onShowPartner = vi.fn()
const onTogglePartner = vi.fn()

const HERE = 's-1-partner-here'
const MACHINE = 's-1-partner'
const cmd = (over: Record<string, unknown> = {}) => ({ id: 'b1', label: 'Build', prompt: 'make', scope: 'global', target: 'partner', kind: 'shell', defaultArgs: ['dist'], ...over })

function render(inView: 'session' | 'here' | null = null, open: Array<'session' | 'here'> = []) {
  act(() => {
    root.render(React.createElement(CommandBar, {
      sessionId: 's-1', parentSessionId: 's-1', partnerEnabled: true, partnerSessionId: MACHINE,
      isPartnerActive: inView !== null, onTogglePartner, partnerInView: inView, openPartners: open, onShowPartner,
    } as never))
  })
}
const press = (label = 'Build') => {
  const btn = Array.from(container.querySelectorAll('[data-testid="command-chip"]')).find((b) => b.textContent?.includes(label)) as HTMLButtonElement
  act(() => { btn.click() })
}
const settle = async () => { await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }) }
const wait = (ms: number) => { act(() => { vi.advanceTimersByTime(ms) }) }
const output = (id: string, data = '$ ') => { act(() => { dataListeners.get(id)?.forEach((cb) => cb(data)) }) }
const pushFlow = (id: string, state: string) => { act(() => { flowListeners.get(id)?.forEach((cb) => cb({ state })) }) }
const writesTo = (id: string) => ptyWrite.mock.calls.filter((c) => c[0] === id).map((c) => c[1])
const toastText = () => usePasteHintStore.getState().hints['s-1'] ?? ''
/** The toast's where chip: the partner a Not typed was for, on a far tab. */
const toastWhere = () => usePasteHintStore.getState().notices['s-1']?.where

beforeEach(() => {
  vi.useFakeTimers()
  ptyWrite.mockClear(); onShowPartner.mockClear(); onTogglePartner.mockClear(); onData.mockClear()
  sshApi.onFlowState.mockClear(); sshApi.getState.mockClear()
  flowListeners.clear(); dataListeners.clear()
  FLOW = {}
  SESSION = { createdAt: ++GEN }
  COMMANDS = []
  clearSpawned(HERE); clearSpawned(MACHINE)
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {} })
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() }); container.remove()
  vi.useRealTimers()
})

describe('a far tab: a button set to This computer', () => {
  it('writes only to this computer\'s partner, opened into view, at its first output -- and never waits on the machine\'s connection', async () => {
    SESSION = { ...FAR, createdAt: ++GEN }
    COMMANDS = [cmd({ place: 'here' })]
    // The machine's partner is still connecting: its gate must not apply.
    FLOW[MACHINE] = 'connecting'
    render()
    await settle()
    press()
    expect(onShowPartner).toHaveBeenCalledWith('here')
    expect(onShowPartner).toHaveBeenCalledTimes(1)
    wait(500)
    // Never opened: nothing yet, to either partner.
    expect(ptyWrite).not.toHaveBeenCalled()
    expect(onData).toHaveBeenCalledWith(HERE, expect.any(Function))
    markSpawned(HERE)
    output(HERE)
    expect(writesTo(HERE)).toEqual(['make dist\r'])
    expect(writesTo(MACHINE)).toEqual([])
    expect(toastText()).toBe('')
    // One line: later output types nothing more.
    output(HERE)
    wait(20_000)
    expect(ptyWrite).toHaveBeenCalledTimes(1)
  })

  it('with this computer\'s partner already up and in view, types at once into it alone', async () => {
    SESSION = { ...FAR, createdAt: ++GEN }
    COMMANDS = [cmd({ place: 'here' })]
    markSpawned(HERE)
    render('here', ['here'])
    await settle()
    press()
    expect(onShowPartner).not.toHaveBeenCalled()
    expect(writesTo(HERE)).toEqual(['make dist\r'])
    expect(writesTo(MACHINE)).toEqual([])
  })

  it('a partner up but out of view is brought into view and typed into after the pane switch', async () => {
    SESSION = { ...FAR, createdAt: ++GEN }
    COMMANDS = [cmd({ place: 'here' })]
    markSpawned(HERE)
    render(null, ['here'])
    await settle()
    press()
    expect(onShowPartner).toHaveBeenCalledWith('here')
    expect(ptyWrite).not.toHaveBeenCalled()
    wait(150)
    expect(writesTo(HERE)).toEqual(['make dist\r'])
    expect(writesTo(MACHINE)).toEqual([])
  })
})

describe('a far tab: a button set to the session\'s machine', () => {
  it('writes only to the machine\'s partner, and only once main reports its shell', async () => {
    SESSION = { ...FAR, createdAt: ++GEN }
    COMMANDS = [cmd()]
    FLOW[MACHINE] = 'connecting'
    render()
    await settle()
    press()
    wait(500)
    expect(onShowPartner).toHaveBeenCalledWith('session')
    expect(ptyWrite).not.toHaveBeenCalled()
    expect(toastText()).toBe('Not typed: partner connecting')
    // Two partners on this tab: the toast names the one it was for, the
    // machine by its name.
    expect(toastWhere()).toBe('box')
    pushFlow(MACHINE, 'shell-only')
    render('session', ['session'])
    press()
    expect(writesTo(MACHINE)).toEqual(['make dist\r'])
    expect(writesTo(HERE)).toEqual([])
  })
})

describe('a tab on this computer: one partner', () => {
  it('a here button and a session button both write to <id>-partner, and nothing to <id>-partner-here', async () => {
    COMMANDS = [cmd({ id: 'h', label: 'Here', place: 'here' }), cmd({ id: 's', label: 'Sess' })]
    markSpawned(MACHINE)
    render('session', ['session'])
    await settle()
    press('Here')
    press('Sess')
    expect(writesTo(MACHINE)).toEqual(['make dist\r', 'make dist\r'])
    expect(writesTo(HERE)).toEqual([])
    expect(onShowPartner).not.toHaveBeenCalled()
  })

  it('the first press on a partner never opened opens it and loses no keystroke: the line waits for its shell, once', async () => {
    COMMANDS = [cmd()]
    render()
    await settle()
    press()
    expect(onShowPartner).toHaveBeenCalledWith('session')
    wait(1_000)
    expect(ptyWrite).not.toHaveBeenCalled()
    markSpawned(MACHINE)
    output(MACHINE, 'PS C:\\work> ')
    expect(writesTo(MACHINE)).toEqual(['make dist\r'])
    output(MACHINE)
    wait(20_000)
    expect(ptyWrite).toHaveBeenCalledTimes(1)
  })

  it('a partner that never starts gets nothing, and the tab\'s toast says so', async () => {
    COMMANDS = [cmd()]
    render()
    await settle()
    press()
    wait(10_500)
    expect(ptyWrite).not.toHaveBeenCalled()
    // Its own words: a partner on this computer has no connection to wait
    // for (not the session helper's "not started, see partner view").
    expect(toastText()).toBe('Not typed: partner not up')
    // One partner on this tab: no where chip.
    expect(toastWhere()).toBeUndefined()
    // The listener is gone: late output types nothing.
    output(MACHINE)
    expect(ptyWrite).not.toHaveBeenCalled()
  })

  it('a partner in view that is still starting (pressed just after Partner opened it) gets the line at its first output, once', async () => {
    COMMANDS = [cmd()]
    // In view, its start not answered yet: no markSpawned.
    render('session', ['session'])
    await settle()
    press()
    expect(onShowPartner).not.toHaveBeenCalled()
    wait(500)
    expect(ptyWrite).not.toHaveBeenCalled()
    markSpawned(MACHINE)
    output(MACHINE, 'PS C:\\work> ')
    expect(writesTo(MACHINE)).toEqual(['make dist\r'])
    output(MACHINE)
    wait(20_000)
    expect(ptyWrite).toHaveBeenCalledTimes(1)
  })
})

describe('a far tab: this computer\'s partner that never starts', () => {
  it('gets nothing, and the toast says so with This computer as its place', async () => {
    SESSION = { ...FAR, createdAt: ++GEN }
    COMMANDS = [cmd({ place: 'here' })]
    render()
    await settle()
    press()
    wait(10_500)
    expect(ptyWrite).not.toHaveBeenCalled()
    expect(toastText()).toBe('Not typed: partner not up')
    expect(toastWhere()).toBe('This computer')
  })
})

describe('a place this build does not know', () => {
  it('is greyed on the row, and a press types nothing anywhere', async () => {
    SESSION = { ...FAR, createdAt: ++GEN }
    COMMANDS = [cmd({ place: 'mars' })]
    FLOW[MACHINE] = 'shell-only'
    markSpawned(HERE); markSpawned(MACHINE)
    render('session', ['session', 'here'])
    await settle()
    // Not on the row: in the band's "N more", greyed, with its one-line reason.
    expect(Array.from(container.querySelectorAll('[data-testid="command-chip"]')).some((b) => b.textContent?.includes('Build'))).toBe(false)
    act(() => { (container.querySelector('[data-testid="command-more-global"]') as HTMLButtonElement).click() })
    const item = container.querySelector('[data-testid="command-overflow-item"][data-command-id="b1"]') as HTMLButtonElement
    expect(item.getAttribute('data-inapplicable')).toBe('true')
    expect(item.getAttribute('title')).toBe('Build — cannot run here: Unknown place')
    act(() => { item.click() })
    wait(20_000)
    expect(ptyWrite).not.toHaveBeenCalled()
    expect(onShowPartner).not.toHaveBeenCalled()
  })
})
