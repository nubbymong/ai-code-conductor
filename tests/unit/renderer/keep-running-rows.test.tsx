// @vitest-environment jsdom
/**
 * QWARN40 (the owner's decision of 18 Dec 2026): "Users should be ending their own sessions gracefully via a prompt ...
 * We should detect its running and warn the user they should end it first." The close dialog (KeepRunningDialog: Close
 * the app, Update and restart) lists each session that is working or holds background tasks, and that the close would
 * end, as a full-width row: its name and machine, its state chip (the Restart warning's words), Tell session (the
 * approved Restart v2 action, its words adapted to closing) and Go to tab. Nothing waits on Tell; the rows stay live;
 * Close all and Keep running go on at once, rows or no rows (that is "quit anyway": no third button).
 *
 * The rows are built from lib/sessionSign.ts (the screen, the footer's count, output moving, the Watchdog's flag),
 * never from session.status, which nothing in the app ever sets to 'working'.
 *
 * Mutants this must catch: a row built from session.status; a tab its machine keeps listed; at an update, a tab the
 * update keeps left out (Close all ends it), or Keep running tinted for it, or Close all not; Tell awaited before a close, or a
 * close made by Tell; the closing text changed by a word; focus moved on a live change; a row that goes away when its
 * session goes idle; Tell writing the Restart control's told mark; a third "Quit anyway" button; a sentence on screen.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { sentenceProblems } from '../../helpers/no-sentence'
import * as S from '../shared/claude-screens'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '2.1.3-beta.40'

const h = React.createElement
const { default: KeepRunningDialog, KEEP_RUNNING_WORDS, CHIPS_MAX } = await import('../../../src/renderer/components/KeepRunningDialog')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useRestartFlowStore } = await import('../../../src/renderer/stores/restartFlowStore')
const { useCloseTellStore } = await import('../../../src/renderer/stores/closeTellStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { RESTART_WORDS, tellWords } = await import('../../../src/renderer/lib/restartControl')
const { MACHINE_ACTIONS } = await import('../../../src/shared/machine-reason-words')
const { GO_TO_SESSION_EVENT } = await import('../../../src/renderer/lib/goToSession')
composeRendererProviders()

const CLOSING_TEXT = 'Closing soon: stop background agents and commands, write a resume prompt, then say ready.'
const POINTER = String.fromCharCode(0x276f)
const RULE = S.plain(String.fromCharCode(0x2500).repeat(100))
const readyWith = (...footer: string[]) => [S.plain(`${POINTER} add a hello script`), S.plain(''), RULE, S.plain(POINTER), RULE, ...footer.map(S.plain), S.plain('')]
const TWO_TASKS = readyWith('  ? for shortcuts   2 background tasks')

const A = { id: 'a', createdAt: 1, sessionType: 'local', provider: 'claude', label: 'App Dev', identityColorKey: 'mauve' }
const B = { id: 'b', createdAt: 2, sessionType: 'local', provider: 'claude', label: 'Docs', identityColorKey: 'rose' }
const C = { id: 'c', createdAt: 3, sessionType: 'local', provider: 'codex', label: 'Review', identityColorKey: 'pink' }
const DID = 'd'.repeat(32)
const KEPT = { id: 'k', createdAt: 4, sessionType: 'ssh', provider: 'claude', label: 'Voice Harness', customName: 'Voice', identityColorKey: 'slate-blue', remoteDid: DID, sshConfig: { host: 'rocky.lan', port: 22, username: 'ops', detachable: true }, remoteVia: 'helper' }
const SHELL = { id: 's', createdAt: 5, sessionType: 'local', shellOnly: true, label: 'Shell' }

/** What each tab's terminal shows now; a test changes it and the dialog's next read sees it. */
const screens: Record<string, unknown> = {}
const unregister: Array<() => void> = []
const registered = new Set<string>()
function show(id: string, rows: unknown): void {
  screens[id] = rows
  if (registered.has(id)) return
  registered.add(id)
  unregister.push(registerScreenReader(id, () => (screens[id] as never) ?? null))
}

const calls = { submit: vi.fn(), cancelClose: vi.fn(), allowClose: vi.fn(), gracefulExit: vi.fn(), sessionsKept: vi.fn() }
let container: HTMLDivElement
let root: Root
let on: { keep: ReturnType<typeof vi.fn>; all: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> }

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  ;(window as any).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  for (const k of Object.keys(screens)) delete screens[k]
  registered.clear()
  Object.values(calls).forEach((f) => f.mockReset())
  calls.submit.mockResolvedValue({ outcome: 'sent' })
  calls.sessionsKept.mockResolvedValue({ agents: [], terminals: [] })
  ;(window as any).electronAPI = {
    pty: { submitPrompt: calls.submit },
    window: { cancelClose: calls.cancelClose, allowClose: calls.allowClose },
    session: { gracefulExit: calls.gracefulExit },
    update: { getVersion: async () => '2.1.3-beta.40', sessionsKept: calls.sessionsKept },
  }
  useActiveStore.setState({ activeIds: new Set(), running: {} })
  useHostAccountsStore.setState({ machines: [{ did: DID, name: 'rocky-box (ops@rocky.lan:22)', target: 'ops@rocky.lan:22', label: 'rocky-box' }], loaded: true } as never)
  useRestartFlowStore.setState({ told: {}, warning: {} })
  useCloseTellStore.setState({ told: {} })
  useTabLinkStore.setState({ links: {} })
  useSessionStore.setState({ sessions: [A, B, C, KEPT, SHELL] } as never)
  on = { keep: vi.fn(), all: vi.fn(), cancel: vi.fn() }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  document.body.innerHTML = ''
  for (const u of unregister.splice(0)) u()
  vi.useRealTimers()
  delete (window as any).electronAPI
})

async function open(mode: 'close' | 'update', tabs: unknown[]): Promise<void> {
  await act(async () => { root.render(h(KeepRunningDialog, { mode, tabs: tabs as never, onKeepRunning: on.keep, onCloseAll: on.all, onCancel: on.cancel })) })
  await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve() })
}
const byTest = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const all = (id: string) => [...container.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
const rows = () => all('keep-running-row')
const rowOf = (id: string) => rows().find((r) => r.getAttribute('data-session-id') === id)!
const part = (id: string, what: string) => rowOf(id).querySelector(`[data-testid="keep-running-row-${what}"]`) as HTMLElement
const active = () => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? null
const click = (el: HTMLElement) => act(() => { el.click() })
const tick = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms) }) }

describe('no row: today\'s dialog', () => {
  it('a close with nothing working is exactly today\'s: no rows, Keep running focused, no danger tint', async () => {
    show('a', S.READY)
    await open('close', [A, B])
    expect(byTest('keep-running-rows')).toBeNull()
    expect(rows()).toHaveLength(0)
    expect(all('keep-running-chip')).toHaveLength(2)
    expect(active()).toBe('close-dialog-save')
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(false)
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Close all', 'Cancel', 'Keep running'])
  })

  it('session.status "working" alone makes no row', async () => {
    useSessionStore.setState({ sessions: [{ ...A, status: 'working' }, B, C, KEPT, SHELL] } as never)
    show('a', S.READY)
    await open('close', [{ ...A, status: 'working' }, B])
    expect(rows()).toHaveLength(0)
  })

  it('a Terminal only tab is never a row, whatever moves in it', async () => {
    useActiveStore.setState({ activeIds: new Set(['s']) })
    await open('close', [A, SHELL])
    expect(rows()).toHaveLength(0)
  })
})

describe('a session that works, or holds background tasks, is a row', () => {
  it('working: a full-width row with its name, machine and state chip, and Tell session and Go to tab; the chip is toned', async () => {
    show('a', S.BUSY)
    show('b', S.READY)
    await open('close', [A, B])
    expect(rows()).toHaveLength(1)
    expect(byTest('keep-running-rows')!.getAttribute('role')).toBe('list')
    expect(rows()[0].getAttribute('role')).toBe('listitem')
    expect(part('a', 'name').textContent).toBe('App Dev')
    expect(part('a', 'machine').textContent).toBe('This computer')
    const chip = part('a', 'state')
    expect(chip.textContent).toBe('working')
    expect(chip.classList.contains('restart-chip')).toBe(true)
    expect(chip.getAttribute('data-kind')).toBe('state')
    expect(chip.getAttribute('data-tone')).toBe('working')
    expect(part('a', 'tell').textContent).toBe('Tell session')
    expect(part('a', 'goto').textContent).toBe('Go to tab')
    // The session that is not a row is a chip, as today; the row is not also a chip.
    expect(all('keep-running-chip').map((c) => c.querySelector('[data-testid="keep-running-chip-name"]')!.textContent)).toEqual(['Docs'])
  })

  it('idle with background tasks: the chip says so, untoned, and the row is the same', async () => {
    show('a', TWO_TASKS)
    await open('close', [A, B])
    expect(rows()).toHaveLength(1)
    expect(part('a', 'state').textContent).toBe('idle + 2 background tasks')
    expect(part('a', 'state').hasAttribute('data-tone')).toBe(false)
  })

  // Recheck 2 (MINOR 2). The row's name shrinks below 96 px in its widest state (round 2's MINOR 3), and the comment
  // there says the row's title carries the name whole: it did not (harness, machine and kept only), so a mouse user
  // could read a cut name nowhere. The title says the name first, whole, then the harness and the machine.
  it('the row\'s title says the session\'s name whole, then its harness and its machine', async () => {
    const LONG = { ...A, label: 'Release notes and changelog for the second quarter and the planning notes' }
    show('a', S.BUSY)
    await open('close', [LONG, B])
    const title = rowOf('a').getAttribute('title')!
    expect(title.startsWith(`${LONG.label}, `), title).toBe(true)
    expect(title).toMatch(/, This computer$/)
    expect(title.split(', ').length, 'name, harness, machine').toBeGreaterThanOrEqual(3)
    // The label is unchanged: it still says the name, the harness, the machine and the state.
    expect(rowOf('a').getAttribute('aria-label')).toMatch(new RegExp(`^${LONG.label}, .+, This computer, working$`))
  })

  it('a session with no name has a title of its harness and machine alone, with no stray comma', async () => {
    const NAMELESS = { ...A, label: '' }
    show('a', S.BUSY)
    await open('close', [NAMELESS, B])
    const title = rowOf('a').getAttribute('title')!
    expect(title.startsWith(','), title).toBe(false)
    expect(title).toMatch(/, This computer$/)
    expect(title.split(', ').length, 'harness, machine').toBe(2)
  })

  it('a Codex session that works is a row that says working and never a count', async () => {
    const P = String.fromCharCode(0x203a)
    const DOT = String.fromCharCode(0xb7)
    const codexBusy = [{ text: `${P} Ask Codex to do anything`, typed: P }, { text: '', typed: '' }, { text: `  gpt-5.5 medium ${DOT} C:\\dev\\demo`, typed: `  gpt-5.5 medium ${DOT} C:\\dev\\demo` }, { text: '  tab to queue message', typed: '  tab to queue message' }]
    show('c', codexBusy)
    await open('close', [C, A])
    expect(rows()).toHaveLength(1)
    expect(part('c', 'state').textContent).toBe('working')
  })

  it('output moving, with no screen to read, is working; what a session runs is listed too', async () => {
    useActiveStore.setState({ activeIds: new Set(['a']), running: { b: { agents: 0, shells: 1, watchers: 0 } } })
    await open('close', [A, B])
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a', 'b'])
    expect(part('a', 'state').textContent).toBe('working')
    expect(part('b', 'state').textContent).toBe('idle + 1 background task')
  })

  it('the first reading is before the first paint: the dialog never opens on Keep running and then moves', async () => {
    show('a', S.BUSY)
    act(() => { root.render(h(KeepRunningDialog, { mode: 'close', tabs: [A, B] as never, onKeepRunning: on.keep, onCloseAll: on.all, onCancel: on.cancel })) })
    // No awaited microtask, no timer: the render's own commit already has the row, and the focus is on its Tell.
    expect(rows()).toHaveLength(1)
    expect(active()).toBe('keep-running-row-tell')
  })
})

describe('focus, tint, and what is live', () => {
  it('opens on the first row\'s Tell session; both footer buttons take the danger tint while a row works', async () => {
    show('a', S.BUSY)
    show('b', TWO_TASKS)
    await open('close', [A, B])
    expect(active()).toBe('keep-running-row-tell')
    expect(document.activeElement).toBe(part('a', 'tell'))
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(true)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(true)
  })

  it('rows with none working: focus on the first Tell, no tint', async () => {
    show('a', TWO_TASKS)
    await open('close', [A, B])
    expect(active()).toBe('keep-running-row-tell')
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(false)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
  })

  it('every 3 s the rows are read again: a session that goes idle says idle, its row stays, the tint leaves, focus is not moved', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    show('a', S.BUSY)
    show('b', S.READY)
    await open('close', [A, B])
    expect(part('a', 'state').textContent).toBe('working')
    // The user has moved on to Cancel; a change in the rows must not take the keyboard back.
    act(() => { byTest('close-dialog-cancel')!.focus() })
    show('a', S.READY)
    await tick(3000)
    expect(part('a', 'state').textContent).toBe('idle')
    expect(rows()).toHaveLength(1)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(false)
    expect(active()).toBe('close-dialog-cancel')
    // And it works again: the row is there to say so.
    show('a', S.BUSY)
    await tick(3000)
    expect(part('a', 'state').textContent).toBe('working')
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(true)
    expect(active()).toBe('close-dialog-cancel')
  })

  it('a session that starts working after the dialog opened becomes a row, nothing else moves', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    show('a', S.READY)
    show('b', S.READY)
    await open('close', [A, B])
    expect(rows()).toHaveLength(0)
    expect(active()).toBe('close-dialog-save')
    show('b', S.BUSY)
    await tick(3000)
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['b'])
    expect(active()).toBe('close-dialog-save')
  })

  it('a read that gets no screen keeps each row\'s last sign: its chip and the footer\'s tint do not flip, until the screen reads again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    show('a', TWO_TASKS)
    show('b', S.BUSY)
    await open('close', [A, B])
    expect([part('a', 'state').textContent, part('b', 'state').textContent]).toEqual(['idle + 2 background tasks', 'working'])
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(true)
    // Neither screen reads now (a hidden tab's batch not yet parsed), and output moves on a: without the last sign, a
    // would say working and b idle.
    show('a', null)
    show('b', null)
    await act(async () => { useActiveStore.setState({ activeIds: new Set(['a']) }) })
    await tick(3000)
    expect([part('a', 'state').textContent, part('b', 'state').textContent]).toEqual(['idle + 2 background tasks', 'working'])
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(true)
    show('a', S.READY)
    show('b', S.READY)
    await tick(3000)
    expect([part('a', 'state').textContent, part('b', 'state').textContent]).toEqual(['idle', 'idle'])
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
  })

  it('a tab whose link is not up (re-attaching) is no row for what its terminal last drew; once up, it is read again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    show('a', S.BUSY)
    useTabLinkStore.getState().set('a', 'attaching')
    await open('close', [A, B])
    expect(rows()).toHaveLength(0)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
    act(() => { useTabLinkStore.getState().set('a', null) })
    await tick(3000)
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a'])
    expect(part('a', 'state').textContent).toBe('working')
  })

  it('output that starts moving is a row at once, without waiting for the 3 s read', async () => {
    await open('close', [A, B])
    expect(rows()).toHaveLength(0)
    await act(async () => { useActiveStore.setState({ activeIds: new Set(['a']) }) })
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a'])
  })

  it('its process ended: the chip says ended, there is no Tell, Go to tab stays, and the tint goes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    show('a', S.BUSY)
    await open('close', [A, B])
    expect(part('a', 'tell')).not.toBeNull()
    useSessionStore.setState({ sessions: [{ ...A, ptyExited: true }, B, C, KEPT, SHELL] } as never)
    await tick(3000)
    expect(part('a', 'state').textContent).toBe('ended')
    expect(part('a', 'tell')).toBeNull()
    expect(part('a', 'goto').textContent).toBe('Go to tab')
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
  })

  it('the dialog reads nothing and sets no timer once it is gone', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    show('a', S.BUSY)
    await open('close', [A, B])
    act(() => { root.unmount() })
    root = createRoot(container)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('Tell session', () => {
  it('types the closing text into that session once, and does nothing else: no close, no cancel, no wait', async () => {
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve() })
    expect(calls.submit).toHaveBeenCalledTimes(1)
    expect(calls.submit).toHaveBeenCalledWith({ sessionId: 'a', text: CLOSING_TEXT }, expect.any(Function))
    for (const f of [calls.gracefulExit, calls.allowClose, calls.cancelClose, on.keep, on.all, on.cancel]) expect(f).not.toHaveBeenCalled()
    // Still there, still live: the dialog stays until the user closes it.
    expect(rows()).toHaveLength(1)
  })

  it('a heads-up that waits for a turn to end says so in its row, and a dialog that closes takes it back (#853)', async () => {
    const drop = vi.fn()
    calls.submit.mockImplementation((_a: unknown, onWaiting: (d: () => void) => void) => { onWaiting(drop); return new Promise(() => {}) })
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve() })
    expect(rowOf('a').textContent).toMatch(/Waiting for /)
    // Pressed again while it waits: nothing more is typed, and it is not said to be told.
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve() })
    expect(calls.submit).toHaveBeenCalledTimes(1)
    expect(part('a', 'tell').textContent).toBe(RESTART_WORDS.tell)
    expect(drop).not.toHaveBeenCalled()
    act(() => { root.unmount() })
    root = createRoot(container)
    expect(drop).toHaveBeenCalledTimes(1)
  })

  it('the closing text is the approved Restart sentence with one word changed', () => {
    expect(CLOSING_TEXT).toBe(tellWords(null).replace('Restarting soon', 'Closing soon'))
  })

  it('told: the tick and Told, and the button reads Tell again; the Restart control\'s own told mark is not written', async () => {
    show('a', S.BUSY)
    await open('close', [A, B])
    expect(part('a', 'told')).toBeNull()
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(part('a', 'told').textContent).toBe('Told')
    expect(part('a', 'tell').textContent).toBe('Tell again')
    expect(useRestartFlowStore.getState().told).toEqual({})
    // Again: told again, still one row, and a second prompt is typed.
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(calls.submit).toHaveBeenCalledTimes(2)
  })

  it.each(['typed', 'dropped'])('a prompt %s counts as told (Restart\'s own rule)', async (outcome) => {
    calls.submit.mockResolvedValue({ outcome })
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(part('a', 'told').textContent).toBe('Told')
  })

  it('not told: a refusal says Not told in the danger colour for 5 s, the button is still Tell session, and nothing else happens', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    calls.submit.mockResolvedValue({ outcome: 'refused' })
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(part('a', 'told').textContent).toBe('Not told')
    expect(part('a', 'told').hasAttribute('data-bad')).toBe(true)
    expect(part('a', 'tell').textContent).toBe('Tell session')
    await tick(4999)
    expect(part('a', 'told')).not.toBeNull()
    await tick(1)
    expect(part('a', 'told')).toBeNull()
    expect(useRestartFlowStore.getState().told).toEqual({})
    for (const f of [calls.gracefulExit, calls.allowClose, calls.cancelClose, on.keep, on.all, on.cancel]) expect(f).not.toHaveBeenCalled()
  })

  it('a note that may already be at the session says May already be sent, not Not told', async () => {
    calls.submit.mockResolvedValue({ outcome: 'not-sent', reason: 'prompt-on-screen', typed: true })
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(part('a', 'told').textContent).toBe('May already be sent')
    expect(useRestartFlowStore.getState().told).toEqual({})
  })

  it('a throw is Not told too', async () => {
    calls.submit.mockRejectedValue(new Error('no door'))
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(part('a', 'told').textContent).toBe('Not told')
  })

  it('nothing waits on Tell: Close all and Keep running go at once while a Tell is still on its way', async () => {
    let finish: (r: unknown) => void = () => {}
    calls.submit.mockReturnValue(new Promise((r) => { finish = r }))
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    expect(calls.submit).toHaveBeenCalledTimes(1)
    click(byTest('close-dialog-discard')!)
    click(byTest('close-dialog-save')!)
    expect(on.all).toHaveBeenCalledTimes(1)
    expect(on.keep).toHaveBeenCalledTimes(1)
    finish({ outcome: 'sent' })
    await act(async () => { await Promise.resolve() })
  })

  it('a tab told stays told for its run when the dialog is opened again, and a new run of the tab is not', async () => {
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    act(() => { root.unmount() })
    root = createRoot(container)
    await open('close', [A, B])
    expect(part('a', 'told').textContent).toBe('Told')
    act(() => { root.unmount() })
    root = createRoot(container)
    useSessionStore.setState({ sessions: [{ ...A, sessionGeneration: 1 }, B, C, KEPT, SHELL] } as never)
    await open('close', [A, B])
    expect(part('a', 'told')).toBeNull()
  })
})

describe('Go to tab, Close all and Keep running', () => {
  it('Go to tab cancels the close once, then goes to that session; the dialog is gone', async () => {
    show('a', S.BUSY)
    await open('close', [A, B])
    const seen: unknown[] = []
    const listener = (e: Event) => { seen.push((e as CustomEvent).detail) }
    window.addEventListener(GO_TO_SESSION_EVENT, listener)
    click(part('a', 'goto'))
    window.removeEventListener(GO_TO_SESSION_EVENT, listener)
    expect(on.cancel).toHaveBeenCalledTimes(1)
    expect(seen).toEqual([{ sessionId: 'a', partner: false }])
    expect(on.all).not.toHaveBeenCalled()
    expect(on.keep).not.toHaveBeenCalled()
    expect(calls.submit).not.toHaveBeenCalled()
  })

  it('Close all and Keep running with rows are today\'s calls, once each, at once; Cancel and Escape are today\'s', async () => {
    show('a', S.BUSY)
    show('b', TWO_TASKS)
    await open('close', [A, B])
    click(byTest('close-dialog-discard')!)
    expect([on.all.mock.calls.length, on.keep.mock.calls.length, on.cancel.mock.calls.length]).toEqual([1, 0, 0])
    click(byTest('close-dialog-save')!)
    expect([on.all.mock.calls.length, on.keep.mock.calls.length, on.cancel.mock.calls.length]).toEqual([1, 1, 0])
    click(byTest('close-dialog-cancel')!)
    expect([on.all.mock.calls.length, on.keep.mock.calls.length, on.cancel.mock.calls.length]).toEqual([1, 1, 1])
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(on.cancel.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(calls.submit).not.toHaveBeenCalled()
  })
})

describe('only sessions the close would end are rows', () => {
  it('a Close the app never lists a session its machine keeps (SSH persistent through the helper), working or not', async () => {
    show('k', S.BUSY)
    show('a', S.READY)
    await open('close', [KEPT, A])
    expect(rows()).toHaveLength(0)
    expect(all('keep-running-chip')).toHaveLength(2)
    expect(byTest('keep-running-chips')).not.toBeNull()
  })

  // Round 2 (the orchestrator's decision on the check's MAJOR, overruling the design's D3 for an update only): at an
  // update, Close all ends EVERY session at once, the ones the update would keep included (main lets go of nothing
  // and kills the held sessions: update-handlers.ts installAndRestart, app-wiring.ts releaseHeldTerminalsForUpdate).
  // So a kept session that works is a row; Close all takes the danger tint; Keep running, which keeps it, does not.
  it('Update and restart: a session the update keeps is still a row, as Close all ends it; Close all is tinted, Keep running is not', async () => {
    calls.sessionsKept.mockResolvedValue({ agents: ['a', 'b'], terminals: [] })
    show('a', S.BUSY)
    show('b', S.BUSY)
    await open('update', [A, B])
    // Both local agents are kept by Keep running (main says so), and both are rows.
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a', 'b'])
    expect(byTest('keep-running-kept')!.textContent).toBe('2 kept')
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(true)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
    // The row says it is kept as a kept chip does (its title and label; no new word, nothing drawn).
    expect(rowOf('a').getAttribute('title')).toMatch(/, kept$/)
    act(() => { root.unmount() })
    root = createRoot(container)
    // An update that keeps none: the same rows, and both buttons tinted (each would end them).
    calls.sessionsKept.mockResolvedValue({ agents: [], terminals: [] })
    await open('update', [A, B])
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a', 'b'])
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(true)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(true)
    expect(rowOf('a').getAttribute('title')).not.toMatch(/kept/)
    expect(container.querySelector('h2')!.textContent).toBe('Update and restart')
  })

  it('an update that keeps no session of this computer says Save sessions; one kept here, only machine sessions, or a close say Keep running (#962)', async () => {
    const word = () => byTest('close-dialog-save')!.textContent
    const again = () => { act(() => { root.unmount() }); root = createRoot(container) }
    await open('update', [A, B, KEPT])
    expect(word()).toBe('Save sessions')
    click(byTest('close-dialog-save')!)
    expect(on.keep).toHaveBeenCalledTimes(1)
    again()
    calls.sessionsKept.mockResolvedValue({ agents: ['a'], terminals: [] })
    await open('update', [A, B])
    expect(word()).toBe('Keep running')
    again()
    calls.sessionsKept.mockResolvedValue({ agents: [], terminals: [] })
    await open('update', [KEPT])
    expect(word()).toBe('Keep running')
    again()
    await open('close', [A, B])
    expect(word()).toBe('Keep running')
  })

  it('on a Mac and on Linux the update says Save sessions from the first draw and asks nothing; on Windows Keep running until main has answered (#962)', async () => {
    const word = () => byTest('close-dialog-save')!.textContent
    const w = window as unknown as { electronPlatform?: string }
    const before = w.electronPlatform
    // An answer that never comes.
    calls.sessionsKept.mockReturnValue(new Promise(() => {}))
    try {
      for (const [platform, says, asked] of [['darwin', 'Save sessions', 0], ['linux', 'Save sessions', 0], ['win32', 'Keep running', 1]] as const) {
        w.electronPlatform = platform
        // The first draw itself, before any effect has run.
        const first = document.createElement('div')
        first.innerHTML = renderToStaticMarkup(h(KeepRunningDialog, { mode: 'update', tabs: [A, B] as never, onKeepRunning: on.keep, onCloseAll: on.all, onCancel: on.cancel }))
        expect(first.querySelector('[data-testid="close-dialog-save"]')!.textContent, platform).toBe(says)
        calls.sessionsKept.mockClear()
        act(() => { root.unmount() })
        root = createRoot(container)
        await open('update', [A, B])
        expect(word(), platform).toBe(says)
        expect(calls.sessionsKept, platform).toHaveBeenCalledTimes(asked)
      }
    } finally { w.electronPlatform = before }
  })

  it('the word goes by what keeps running: a tab that never started beside a kept machine session says Keep running, a machine session that ends says Save sessions (#962)', async () => {
    const word = () => byTest('close-dialog-save')!.textContent
    await open('update', [{ ...A, neverStarted: true }, KEPT])
    expect(word()).toBe('Keep running')
    act(() => { root.unmount() })
    root = createRoot(container)
    await open('update', [{ ...KEPT, remoteNotKept: true }])
    expect(word()).toBe('Save sessions')
  })

  // Recheck 2 (NIT 5, ruled yes by the orchestrator). A kept session that became a row at an update lost the drawn kept
  // mark its chip has (the tick), so with kept and not-kept sessions both working
  // nothing visible said which rows Keep running would leave running. The row draws the chip's mark, at an update only,
  // and no new word.
  it('Update and restart: a row Keep running keeps draws the chip\'s kept mark and no new word; a row it would end, and a close, draw none', async () => {
    calls.sessionsKept.mockResolvedValue({ agents: ['a', 'b'], terminals: [] })
    show('a', S.BUSY)
    show('b', S.BUSY)
    await open('update', [A, B])
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a', 'b'])
    for (const id of ['a', 'b']) {
      const mark = part(id, 'kept')
      expect(mark, `${id} draws the kept mark`).not.toBeNull()
      expect(mark.getAttribute('role')).toBe('img')
      expect(mark.getAttribute('aria-label')).toBe(KEEP_RUNNING_WORDS.kept)
      expect(mark.textContent, 'a drawn mark, no word of its own').toBe('')
      expect(mark.querySelector('svg path')?.getAttribute('d'), 'the tick').toBe('M3.2 8.6l3 3 6.4-7.2')
      // After the machine, before the state chip (as the chip draws it after its machine).
      expect(part(id, 'machine').compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(mark.compareDocumentPosition(part(id, 'state')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    act(() => { root.unmount() })
    root = createRoot(container)
    // An update that keeps none: the same rows, and no mark.
    calls.sessionsKept.mockResolvedValue({ agents: [], terminals: [] })
    await open('update', [A, B])
    expect(rows()).toHaveLength(2)
    expect(all('keep-running-row-kept'), 'a row the update ends is not marked kept').toHaveLength(0)
    act(() => { root.unmount() })
    root = createRoot(container)
    // A close keeps none of the rows here (a session its machine keeps is no row at all).
    await open('close', [A, B])
    expect(rows()).toHaveLength(2)
    expect(all('keep-running-row-kept'), 'a close draws no mark on a row').toHaveLength(0)
  })

  // The merge check's NIT (QWARN40): a kept chip's mark drops to 0.28 opacity while Close all is pointed at or has the keyboard (the dialog passes
  // quiet={closingAll}), because Close all would end that session. A kept row kept its full mark under the same pointer.
  it('Update and restart: while Close all is pointed at or focused, a kept row\'s mark fades as the chip\'s does (0.28), and returns after', async () => {
    calls.sessionsKept.mockResolvedValue({ agents: ['a', 'b'], terminals: [] })
    show('a', S.BUSY)
    show('b', S.BUSY)
    await open('update', [A, B])
    const opacity = (id: string) => Number(part(id, 'kept').style.opacity || 1)
    expect([opacity('a'), opacity('b')], 'at rest, whole').toEqual([1, 1])
    act(() => { byTest('close-dialog-discard')!.focus() })
    expect([opacity('a'), opacity('b')], 'Close all has the keyboard: both marks fade').toEqual([0.28, 0.28])
    act(() => { byTest('close-dialog-discard')!.blur() })
    expect([opacity('a'), opacity('b')], 'Close all let go: whole again').toEqual([1, 1])
    act(() => { byTest('close-dialog-discard')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect([opacity('a'), opacity('b')], 'Close all is pointed at: both marks fade').toEqual([0.28, 0.28])
    act(() => { byTest('close-dialog-discard')!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })) })
    expect([opacity('a'), opacity('b')], 'pointer left: whole again').toEqual([1, 1])
  })

  it('Update and restart: a kept session with background tasks only is a row, and tints neither button', async () => {
    calls.sessionsKept.mockResolvedValue({ agents: ['a', 'b'], terminals: [] })
    show('a', TWO_TASKS)
    show('b', S.READY)
    await open('update', [A, B])
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a'])
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(false)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
  })

  it('Update and restart: a session its machine keeps is never a row, as neither button ends it', async () => {
    calls.sessionsKept.mockResolvedValue({ agents: [], terminals: [] })
    show('k', S.BUSY)
    show('a', S.READY)
    await open('update', [KEPT, A])
    expect(rows()).toHaveLength(0)
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(false)
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(false)
  })

  it('Update and restart: the rows are drawn when main has answered; focus goes to the first Tell then, if the keyboard was left where it opened', async () => {
    calls.sessionsKept.mockResolvedValue({ agents: [], terminals: [] })
    show('a', S.BUSY)
    await open('update', [A, B])
    expect(active()).toBe('keep-running-row-tell')
  })

  it('an update asks the same rows the same Tell: the closing text', async () => {
    calls.sessionsKept.mockResolvedValue({ agents: [], terminals: [] })
    show('a', S.BUSY)
    await open('update', [A])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve() })
    expect(calls.submit).toHaveBeenCalledWith({ sessionId: 'a', text: CLOSING_TEXT }, expect.any(Function))
  })

  it('more than 8 tabs: the rows first, then today\'s counts', async () => {
    const many = [A, ...Array.from({ length: CHIPS_MAX + 1 }, (_, i) => ({ id: `m${i}`, createdAt: 10 + i, sessionType: 'local', provider: 'claude', label: `M${i}` }))]
    show('a', S.BUSY)
    await open('close', many)
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a'])
    const rowsAt = byTest('keep-running-rows')!
    const counts = byTest('keep-running-counts')!
    expect(counts).not.toBeNull()
    expect(rowsAt.compareDocumentPosition(counts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // Round 2 (the check's MINOR 3): in its widest state (Not told, idle + N background tasks, Tell session, an SSH
  // machine's name, and a scroll bar past 4 rows) a row held its name at 96 px, and the parts that never shrink pushed
  // Go to tab out of the row, which cuts what overflows. The machine gives way first, then the name, well below 96 px.
  // 2.1.3-beta.43 (#825): the machine gives way whole. A name cut to two letters says nothing, so it is never cut: it
  // wraps under the name, where the box cuts it off, and the row's title and label hold it.
  // jsdom lays nothing out: this pins the rules; the Snap e2e measures the row in the built app (services-sentinel-v4).
  it('the row\'s flex rules: the machine is drawn whole or not at all, then the name shrinks below 96 px; the chip, marks and buttons never shrink', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    calls.submit.mockResolvedValue({ outcome: 'refused' })
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const name = part('a', 'name')
    const machine = part('a', 'machine')
    // The two stand in one box of one line, which wraps: what does not fit beside the name is cut off under it.
    const who = name.parentElement!
    expect(machine.parentElement).toBe(who)
    expect(who).not.toBe(rowOf('a'))
    expect([who.style.flexWrap, who.style.overflow, who.style.height]).toEqual(['wrap', 'hidden', '18px'])
    expect([who.style.minWidth, who.style.flexGrow, who.style.flexShrink, who.style.flexBasis], 'the box gives way below 96 px when nothing else can').toEqual(['0px', '1', '1', '96px'])
    expect(name.style.minWidth, 'the name may shrink to nothing, not held at 96 px').toBe('0px')
    expect([name.style.flexGrow, name.style.flexShrink, name.style.flexBasis], 'it keeps 96 px while the machine can give way').toEqual(['1', '1', '96px'])
    expect([machine.style.flexGrow, machine.style.flexShrink, machine.style.flexBasis], 'the machine never shrinks: it wraps').toEqual(['0', '0', 'auto'])
    expect(machine.style.maxWidth, 'nor is it held short of its own width').toBe('')
    expect(machine.className).toContain('whitespace-nowrap')
    expect(machine.className).not.toContain('truncate')
    expect([name.style.lineHeight, machine.style.lineHeight]).toEqual(['18px', '18px'])
    expect(rowOf('a').title).toContain(machine.textContent!)
    expect(rowOf('a').getAttribute('aria-label')).toContain(machine.textContent!)
    for (const p of ['state', 'told', 'tell', 'goto']) expect(part('a', p).classList.contains('shrink-0'), p).toBe(true)
  })

  // 2.1.3-beta.43 (#825): a tick alone says kept. A row has a chip's quiet ground with its session's colour as the thin edge, kept or not:
  // no wash of that colour, no coloured border, no shadow. It differs from a chip by what it holds.
  it('a row is not lit, kept or not: a chip\'s ground and the session\'s edge, no gradient of its own, no coloured border and no shadow', async () => {
    const quiet = (when: string): void => {
      expect(rows().length, when).toBeGreaterThan(0)
      for (const r of rows()) {
        expect(r.className.split(' '), when).toContain('sc-chip')
        expect(r.getAttribute('style'), when).not.toMatch(/gradient|shadow|border|background/)
        expect(r.style.getPropertyValue('--own'), when).not.toBe('')
      }
    }
    calls.sessionsKept.mockResolvedValue({ agents: ['a', 'b'], terminals: [] })
    show('a', S.BUSY)
    show('b', S.BUSY)
    await open('update', [A, B])
    expect(all('keep-running-row-kept')).toHaveLength(2)
    quiet('kept by the update')
    act(() => { root.unmount() })
    root = createRoot(container)
    await open('close', [A, B])
    expect(all('keep-running-row-kept')).toHaveLength(0)
    quiet('ended by the close')
  })

  it('more than 4 rows: the list scrolls, nothing is cut', async () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ id: `w${i}`, createdAt: 20 + i, sessionType: 'local', provider: 'claude', label: `W${i}` }))
    for (const t of five) show(t.id, S.BUSY)
    await open('close', five)
    expect(rows()).toHaveLength(5)
    expect(byTest('keep-running-rows')!.style.maxHeight).not.toBe('')
    expect(byTest('keep-running-rows')!.style.overflowY).toBe('auto')
  })
})

describe('Update and restart: the tabs main names, and only those, are marked kept (2.1.3-beta.43, FLT43 PR 7)', () => {
  const THIRD = { id: 'e', createdAt: 6, sessionType: 'local', provider: 'claude', label: 'Lint', identityColorKey: 'teal' }
  const marked = () => ['a', 'b', 'e'].filter((id) => part(id, 'kept') !== null)
  const ofThree = async (answer: unknown): Promise<void> => {
    calls.sessionsKept.mockResolvedValue(answer)
    for (const id of ['a', 'b', 'e']) show(id, S.BUSY)
    await open('update', [A, B, THIRD])
    expect(rows().map((r) => r.getAttribute('data-session-id'))).toEqual(['a', 'b', 'e'])
  }

  it('three agent tabs with one not kept: two are marked and the capsule says 2, as its ticks', async () => {
    await ofThree({ agents: ['a', 'b'], terminals: [] })
    expect(marked()).toEqual(['a', 'b'])
    expect(byTest('keep-running-kept')!.textContent).toBe('2 kept')
    // Keep running ends the third, which works: it takes the danger colour, as Close all does.
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(true)
    expect(byTest('close-dialog-discard')!.hasAttribute('data-danger')).toBe(true)
  })

  it('an id the dialog did not ask about is not counted and marks nothing', async () => {
    await ofThree({ agents: ['a', 'never-asked'], terminals: ['b'] })
    expect(marked()).toEqual(['a'])
    expect(byTest('keep-running-kept')!.textContent).toBe('1 kept')
  })

  it('a malformed answer (the two counts an older main sent) marks none', async () => {
    await ofThree({ agents: 3, terminals: 0 })
    expect(marked()).toEqual([])
    expect(byTest('keep-running-kept')).toBeNull()
    expect(byTest('close-dialog-save')!.hasAttribute('data-danger')).toBe(true)
  })
})

describe('its words', () => {
  it('the row\'s words are the approved ones: RESTART_WORDS and the Machines page\'s Go to tab, by identity', async () => {
    show('a', S.BUSY)
    await open('close', [A, B])
    expect(part('a', 'tell').textContent).toBe(RESTART_WORDS.tell)
    expect(part('a', 'goto').textContent).toBe(MACHINE_ACTIONS.goToTab)
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(part('a', 'told').textContent).toBe(RESTART_WORDS.told)
    expect(part('a', 'tell').textContent).toBe(RESTART_WORDS.tellAgain)
  })

  it('the footer\'s and the title\'s words are unchanged, there is no Quit anyway, and no sentence is drawn', async () => {
    expect(KEEP_RUNNING_WORDS).toMatchObject({ update: 'Update and restart', close: 'Close the app', closeAll: 'Close all', cancel: 'Cancel', keepRunning: 'Keep running', running: 'running', kept: 'kept' })
    show('a', S.BUSY)
    show('b', TWO_TASKS)
    await open('close', [A, B, KEPT])
    expect(container.textContent).not.toMatch(/quit anyway/i)
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Tell session', 'Go to tab', 'Tell session', 'Go to tab', 'Close all', 'Cancel', 'Keep running'])
    expect(container.querySelector('h2')!.textContent).toBe('Close the app')
    expect(byTest('keep-running-summary')!.textContent).toBe('3 running1 kept')
    expect(sentenceProblems(container, { data: '[data-testid="keep-running-row-name"], [data-testid="keep-running-row-machine"], [data-testid="keep-running-chip-name"], [data-testid="keep-running-chip-machine"]' })).toEqual([])
  })
})

describe('a heads-up being typed, in the close dialog (2.1.3-beta.45, #904)', () => {
  it('says it waits, types nothing more on a second press, and a dialog that closes takes nothing back', async () => {
    const drop = vi.fn()
    calls.submit.mockImplementation((_a: unknown, onWaiting: (d: (() => void) | null) => void) => { onWaiting(drop); onWaiting(null); return new Promise(() => {}) })
    show('a', S.BUSY)
    await open('close', [A, B])
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve() })
    expect(rowOf('a').textContent).toMatch(/Waiting for /)
    click(part('a', 'tell'))
    await act(async () => { await Promise.resolve() })
    expect(calls.submit).toHaveBeenCalledTimes(1)
    act(() => { root.unmount() })
    root = createRoot(container)
    expect(drop).not.toHaveBeenCalled()
  })
})
