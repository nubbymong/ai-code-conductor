// @vitest-environment jsdom
/**
 * 2.1.3-beta.44 (UNI44 PR 3): what a session is running. At the end of a turn, and at the end of a sub-agent, Claude
 * Code lists what is still at work (background_tasks, by kind). Main makes one reading of it (shared/hook-types.ts
 * runningReadingOf), sends the window the counts and never a description, and the activity store keeps them:
 *  - a session is working while any count is above none, and reads done at the next end that lists nothing;
 *  - a sub-agent's end lowers, never raises; its own entry, still listed, is left out;
 *  - the screen lowers a count of a turn that has ended and never raises it; a screen that cannot say keeps it;
 *  - the session's end clears it at once, a restart clears it, and a tab that is not live shows none;
 *  - a session with work running never reads as asleep.
 */
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as S from '../shared/claude-screens'
import { screenAtMark } from '../../integration/b32-capture-border'
import type { Recording } from '../../integration/b32-capture-lib'
import { hookEventSignal, runningReadingOf, type HookEventSignal } from '../../../src/shared/hook-types'
import { claudeRunningOnScreen, readClaudeScreenWhy } from '../../../src/shared/claude-screen'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settingsState: any = { settings: { accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore }
})

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { useActiveStore, setupActiveListeners, teardownActiveListeners, CHECK_EVERY_MS, IDLE_AFTER_MS, AGENT_LOST_MS, AGENT_END_HOLD_MS } =
  await import('../../../src/renderer/stores/activeStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useReachStore } = await import('../../../src/renderer/stores/reachStore')
const { EMPTY_REACH_VIEW } = await import('../../../src/shared/reach-view')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { sessionsAtWorkOf } = await import('../../../src/renderer/lib/sessionsAtWork')
const { readSign, atWork } = await import('../../../src/renderer/lib/sessionSign')
const { stepWatch, NO_WATCH } = await import('../../../src/renderer/lib/closeRows')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
import type { Session } from '../../../src/renderer/stores/sessionStore'
composeRendererProviders()

const dataCallbacks = new Map<string, (d: string) => void>()
const hookCallbacks = new Set<(e: HookEventSignal) => void>()
const emit = (id: string): void => { dataCallbacks.get(id)?.('x') }

/** One event as the window is told of it: the list is read in main, by the one reading, and only the counts go on. */
function hook(sessionId: string, event: string, extra: { tasks?: unknown[]; agentId?: string; source?: string } = {}): void {
  const payload: Record<string, unknown> = {
    hook_event_name: event,
    ...(extra.tasks ? { background_tasks: extra.tasks } : {}),
    ...(extra.agentId ? { agent_id: extra.agentId } : {}),
    ...(extra.source ? { source: extra.source } : {}),
  }
  const running = runningReadingOf(event, payload, extra.agentId)
  const signal = hookEventSignal({ sessionId, event, ...(extra.agentId ? { agentId: extra.agentId } : {}), payload, ts: Date.now(), ...(running ? { running } : {}) })
  for (const cb of hookCallbacks) cb(signal)
}
const task = (type: string, id = type): Record<string, string> => ({ id, type, status: 'running', description: 'a description that stays in main', command: 'sleep 999' })

/** Working as the card and the list of sessions at work read it: output, or something running. */
const cardOn = (id: string): boolean => useActiveStore.getState().activeIds.has(id) || useActiveStore.getState().running[id] !== undefined
const counts = (id: string) => useActiveStore.getState().running[id]
const of = (agents: number, shells: number, watchers: number) => ({ agents, shells, watchers })

const START = 1_000_000
const SESSIONS = [
  { id: 'cl', provider: 'claude', sessionType: 'local', label: 'Checkout flow', color: '#89b4fa', status: 'idle', createdAt: 1, contextPercent: 10 },
  { id: 'far', provider: 'claude', sessionType: 'ssh', label: 'Cart review', color: '#89b4fa', status: 'idle', createdAt: 1, contextPercent: 10 },
]
const setSessions = (patch: Partial<Record<string, Record<string, unknown>>> = {}): void => {
  useSessionStore.setState({ sessions: SESSIONS.map((s) => ({ ...s, ...(patch[s.id] ?? {}) })) as never })
}

let screens: Record<string, S.Row[] | null> = {}
let unregister: Array<() => void> = []

beforeEach(() => {
  dataCallbacks.clear()
  hookCallbacks.clear()
  screens = {}
  ;(window as any).electronAPI = {
    pty: { onData: vi.fn((id: string, cb: (d: string) => void) => { dataCallbacks.set(id, cb); return () => { dataCallbacks.delete(id) } }) },
    hooks: { onEvent: (cb: any) => { hookCallbacks.add(cb); return () => { hookCallbacks.delete(cb) } } },
  }
  vi.useFakeTimers()
  vi.setSystemTime(START)
  useTabLinkStore.setState({ links: {}, nothing: {} })
  useReachStore.setState({ view: EMPTY_REACH_VIEW })
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  setSessions()
  unregister = ['cl', 'far'].map((id) => registerScreenReader(id, () => screens[id] ?? null))
  setupActiveListeners()
})
afterEach(() => {
  teardownActiveListeners()
  for (const off of unregister) off()
  vi.useRealTimers()
})

/** A turn: the prompt, some output. */
function turn(id: string): void {
  hook(id, 'UserPromptSubmit')
  emit(id)
}

describe('a turn that ends with something running', () => {
  it.each([
    ['shell', of(0, 1, 0)],
    ['monitor', of(0, 0, 1)],
    ['subagent', of(1, 0, 0)],
    ['a kind this version does not know', of(1, 0, 0)],
  ])('%s: stays working with no output, and the next end without it is done', (kind, want) => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task(kind)] })
    expect(cardOn('cl')).toBe(true)
    expect(counts('cl')).toEqual(want)
    vi.advanceTimersByTime(IDLE_AFTER_MS * 10)
    expect(cardOn('cl')).toBe(true)
    turn('cl')
    hook('cl', 'Stop', { tasks: [] })
    expect(cardOn('cl')).toBe(false)
    expect(counts('cl')).toBeUndefined()
  })

  it('the window is told counts by kind and never a description or a command', () => {
    const told: HookEventSignal[] = []
    hookCallbacks.add((e) => told.push(e))
    hook('cl', 'Stop', { tasks: [task('shell', 's1'), task('monitor', 'm1'), task('workflow', 'w1'), task('cloud session', 'c1'), task('MCP task', 't1')] })
    expect(told[0]).toEqual({ sessionId: 'cl', event: 'Stop', ts: START, running: of(3, 1, 1) })
    expect(JSON.stringify(told[0])).not.toContain('sleep 999')
  })

  it('a turn of another tab says nothing of this one', () => {
    turn('cl')
    hook('far', 'Stop', { tasks: [task('shell')] })
    expect(counts('cl')).toBeUndefined()
    expect(counts('far')).toEqual(of(0, 1, 0))
  })

  it('a sub-agent\'s end lowers, leaves itself out, and never raises', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('shell', 's1')] })
    // Its own entry is still listed as running when it says it ends.
    hook('cl', 'SubagentStop', { agentId: 'a1', tasks: [task('subagent', 'a1'), task('shell', 's1'), task('shell', 's2')] })
    expect(counts('cl')).toEqual(of(0, 1, 0))
    // With no id to leave out (another machine's list holds kinds alone), nothing is raised.
    hook('cl', 'SubagentStop', { agentId: 'a2', tasks: [{ type: 'subagent' }, { type: 'shell' }, { type: 'shell' }] })
    expect(counts('cl')).toEqual(of(0, 1, 0))
    expect(cardOn('cl')).toBe(true)
  })

  it('a new run of the program in the tab starts from none', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell')] })
    hook('cl', 'SessionStart', { source: 'compact' })
    expect(counts('cl')).toEqual(of(0, 1, 0))
    hook('cl', 'SessionStart', { source: 'startup' })
    expect(counts('cl')).toBeUndefined()
  })

  it('an end with no list (an older version) clears what an earlier one said', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell')] })
    turn('cl')
    hook('cl', 'Stop')
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(false)
  })
})

const DOT = String.fromCharCode(0xb7)
const DOWN = String.fromCharCode(0x2193)
const DOT_MARK = String.fromCharCode(0x25ef)
const MODE_ROW = `${String.fromCharCode(0x23f8)} manual mode on`
/** The ready prompt with `footer` under its box. */
const RULE = S.plain(String.fromCharCode(0x2500).repeat(100))
const readyWith = (footer: string): S.Row[] => [S.plain(`${String.fromCharCode(0x276f)} add a hello script`), S.plain(''), RULE, S.plain(String.fromCharCode(0x276f)), RULE, S.plain(footer), S.plain('')]
const POINTER = String.fromCharCode(0x276f)
const ELL = String.fromCharCode(0x2026)
/** The prompt box, `typed` at its prompt, with `under` in the rows below it. */
const boxOver = (typed: string, under: string[]): S.Row[] => [S.plain(`${POINTER} add a hello script`), S.plain(''), RULE, S.plain(typed ? `${POINTER} ${typed}` : POINTER), RULE, ...under.map((text) => S.plain(text)), S.plain('')]
// Lists that stand where the footer stands. Drawn by hand: the repository records none of Claude Code's.
const SLASH_MENU = ['  /add-dir          Add a new working directory', '  /agents           Manage agent configurations', '  /clear            Clear conversation history']
const LISTS: Array<[string, string, string[]]> = [
  ['the slash menu', '/', SLASH_MENU],
  ['the shortcuts help', '', ['  ! for bash mode       double tap esc to clear input', '  / for commands        shift + tab to auto-accept edits', '  @ for file paths      ctrl + o for verbose output']],
  ['a file list', '@src', ['  + src/main/index.ts', '  + src/renderer/App.tsx', '  + src/shared/']],
]

describe('what lowers a count that no event lowers', () => {
  const three = [task('shell', '1'), task('shell', '2'), task('shell', '3')]

  it('the screen lowers it and never raises it', () => {
    turn('cl')
    screens.cl = readyWith('  ? for shortcuts   3 shells')
    hook('cl', 'Stop', { tasks: three })
    screens.cl = readyWith('  ? for shortcuts   1 shell')
    emit('cl')
    vi.advanceTimersByTime(CHECK_EVERY_MS * 3)
    expect(counts('cl')).toEqual(of(0, 1, 0))
    screens.cl = readyWith('  ? for shortcuts   9 shells')
    emit('cl')
    vi.advanceTimersByTime(CHECK_EVERY_MS * 3)
    expect(counts('cl')).toEqual(of(0, 1, 0))
    screens.cl = readyWith('  ? for shortcuts')
    emit('cl')
    vi.advanceTimersByTime(IDLE_AFTER_MS + CHECK_EVERY_MS * 3)
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(false)
  })

  it.each([
    ['a line that says nothing', '  Press Ctrl-C again to exit'],
    ['a whole footer that counts nothing', '  ? for shortcuts'],
  ])('one look is not enough: a footer that shows %s for a moment keeps the count', (_what, line) => {
    turn('cl')
    screens.cl = readyWith('  ? for shortcuts   3 shells')
    hook('cl', 'Stop', { tasks: three })
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    screens.cl = readyWith(line)
    emit('cl')
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    screens.cl = readyWith('  ? for shortcuts   3 shells')
    emit('cl')
    vi.advanceTimersByTime(CHECK_EVERY_MS * 3)
    expect(counts('cl')).toEqual(of(0, 3, 0))
  })

  it('a screen that cannot say (a question in the prompt\'s place, no view) keeps the count', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: three })
    screens.cl = [S.plain('Do you want to proceed?'), S.plain('  1. Yes'), S.plain('  2. No')]
    emit('cl')
    vi.advanceTimersByTime(CHECK_EVERY_MS * 6)
    screens.cl = null
    emit('cl')
    vi.advanceTimersByTime(CHECK_EVERY_MS * 6)
    expect(counts('cl')).toEqual(of(0, 3, 0))
  })

  it('a menu in the footer\'s place keeps the count; once the footer is back and names none, two looks drop it', () => {
    turn('cl')
    screens.cl = readyWith(`  ${MODE_ROW} ${DOT} 1 shell`)
    hook('cl', 'Stop', { tasks: [task('shell')] })
    screens.cl = boxOver('/', SLASH_MENU)
    vi.advanceTimersByTime(60_000)
    expect(counts('cl')).toEqual(of(0, 1, 0))
    screens.cl = readyWith(`  ${MODE_ROW}`)
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(counts('cl')).toEqual(of(0, 1, 0))
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(false)
  })

  it('the program\'s own words as it exits to a shell drop it', () => {
    turn('far')
    hook('far', 'Stop', { tasks: three })
    screens.far = [S.plain('Resume this session with:'), S.plain('claude --resume 0f0f'), S.plain('$ ')]
    emit('far')
    vi.advanceTimersByTime(CHECK_EVERY_MS * 3)
    expect(counts('far')).toBeUndefined()
  })

  it('the session\'s end clears it at once', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: three })
    setSessions({ cl: { ptyExited: true } })
    expect(counts('cl')).toBeUndefined()
    // A late event of the run that ended brings nothing back.
    hook('cl', 'SubagentStop', { agentId: 'a', tasks: three })
    expect(counts('cl')).toBeUndefined()
  })

  it('a restart clears it', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: three })
    useTabLinkStore.getState().set('cl', 'restarting')
    useTabLinkStore.getState().set('cl', null)
    expect(counts('cl')).toBeUndefined()
  })

  it('a tab that is not live shows none and is not held: it shows again when the tab is', () => {
    turn('far')
    hook('far', 'Stop', { tasks: three })
    vi.advanceTimersByTime(IDLE_AFTER_MS * 2)
    useTabLinkStore.getState().set('far', 'off')
    expect(cardOn('far')).toBe(false)
    useTabLinkStore.getState().set('far', null)
    expect(counts('far')).toEqual(of(0, 3, 0))
  })

  it.each([100, 500, 900])('an agent\'s end that leaves nothing running is taken a second later, whatever the screen is looked at for in between (%ims before a look)', (before) => {
    turn('cl')
    // The shell has ended: the footer no longer counts it.
    screens.cl = readyWith(`  ${MODE_ROW}`)
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('shell', 's1')] })
    // One look has said so; the second is due `before` after the agent's end.
    vi.advanceTimersByTime(CHECK_EVERY_MS * 2 - before)
    hook('cl', 'SubagentStop', { agentId: 'a1', tasks: [task('subagent', 'a1')] })
    vi.advanceTimersByTime(AGENT_END_HOLD_MS)
    expect(counts('cl')).toBeUndefined()
    vi.advanceTimersByTime(IDLE_AFTER_MS * 2)
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(false)
  })
})

describe('the screen lowers only the kinds it speaks of', () => {
  // Claude Code 2.1.332 as recorded (tests/fixtures/b32-capture, f13): a turn that ended with an agent at work, and one
  // with a workflow. Its footer counts no agent: the task rows name them, or a line above the box does.
  const RECORDING = JSON.parse(readFileSync(resolve(__dirname, '../../fixtures/b32-capture/linux-x64/f13-claude-120.json'), 'utf8')) as Recording
  const recorded: Record<string, S.Row[]> = {}
  beforeAll(async () => {
    for (const event of RECORDING.events) if (event.ev === 'mark') recorded[event.label!] = (await screenAtMark(RECORDING, event.label!))!.rows as unknown as S.Row[]
  }, 120_000)
  const show = (rows: S.Row[]): void => { screens.cl = rows; emit('cl'); vi.advanceTimersByTime(CHECK_EVERY_MS * 4) }

  it.each(['main-turn-ended', 'workflow-main-ended'])('%s: the count of the agent holds, long after', (mark) => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task(mark === 'main-turn-ended' ? 'subagent' : 'workflow')] })
    show(recorded[mark])
    vi.advanceTimersByTime(IDLE_AFTER_MS * 3)
    expect(counts('cl')).toEqual(of(1, 0, 0))
    expect(cardOn('cl')).toBe(true)
  })

  it('every footer the repository recorded drawn whole says none of each kind', () => {
    const dir = resolve(__dirname, '../../../helper/fixtures/screens')
    const screens = readdirSync(dir).filter((file) => file.startsWith('claude-') && file.endsWith('.rows.json'))
      .flatMap((file) => (JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as { screens: Array<{ lines: S.Row[] }> }).screens.map((s) => s.lines))
    screens.push(...Object.values(recorded))
    // Rows under a prompt box: a screen taken as a resize drops the footer's row has none.
    const whole = screens.filter((lines) => claudeRunningOnScreen(lines) && readClaudeScreenWhy(lines).footerRows > 0)
    expect(whole.length).toBeGreaterThan(60)
    for (const lines of whole) {
      const read = claudeRunningOnScreen(lines)!
      expect([read.shells, read.watchers], lines.map((l) => l.text).join('\n')).toEqual([0, 0])
    }
  })

  it('two agents after the turn ended stay two until their own ends are heard', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('subagent', 'a2')] })
    show(recorded['main-turn-ended'])
    vi.advanceTimersByTime(IDLE_AFTER_MS * 3)
    expect(counts('cl')).toEqual(of(2, 0, 0))
    hook('cl', 'SubagentStop', { agentId: 'a1', tasks: [task('subagent', 'a1'), task('subagent', 'a2')] })
    expect(counts('cl')).toEqual(of(1, 0, 0))
  })

  it('a footer that counts one shell says nothing of the agents', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('subagent', 'a2'), task('shell', 's1')] })
    show(readyWith(`  ${MODE_ROW} ${DOT} 1 shell ${DOT} ${DOWN} to manage`))
    expect(counts('cl')).toEqual(of(2, 1, 0))
    expect(cardOn('cl')).toBe(true)
  })

  it('each kind is lowered by its own number', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('shell', 's1'), task('shell', 's2'), task('shell', 's3'), task('monitor', 'm1'), task('monitor', 'm2')] })
    show(readyWith(`  ${MODE_ROW} ${DOT} 1 shell, 2 monitors`))
    expect(counts('cl')).toEqual(of(1, 1, 2))
    show(readyWith(`  ${MODE_ROW} ${DOT} 1 monitor`))
    expect(counts('cl')).toEqual(of(1, 0, 1))
    show(readyWith(`  ${MODE_ROW}`))
    expect(counts('cl')).toEqual(of(1, 0, 0))
  })

  it('a count of no kind lowers nothing', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('shell', 's1'), task('shell', 's2')] })
    show(readyWith(`  ${MODE_ROW} ${DOT} 1 background task ${DOT} ${DOWN} to manage`))
    expect(counts('cl')).toEqual(of(1, 2, 0))
  })

  it('what a task row says of itself is not the footer\'s count', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('shell', 's1')] })
    const rows = readyWith(`  ${MODE_ROW}`)
    rows.push(S.plain(''), S.plain(`  ${DOT_MARK} general-purpose  review 9 shells`))
    show(rows)
    expect(counts('cl')).toEqual(of(1, 0, 0))
  })
})

describe('the footer says none of a kind only where the row that carries the count is drawn whole', () => {
  const EDITS = `${String.fromCharCode(0x23f5, 0x23f5)} accept edits on (shift+tab to cycle)`
  const said = (typed: string, under: string[]): Array<number | null | undefined> => {
    const read = claudeRunningOnScreen(boxOver(typed, under))
    return [read?.shells, read?.watchers]
  }

  it.each(LISTS)('%s stands in the footer\'s place: neither kind is said', (_list, typed, under) => {
    expect(said(typed, under)).toEqual([null, null])
  })

  it.each<[string, string[], Array<number | null>]>([
    ['within its count', [`  ${MODE_ROW} ${DOT} 1 sh${ELL}`], [null, null]],
    ['before its count', [`  ${MODE_ROW} ${DOT} ${ELL}`], [null, null]],
    ['within the mode\'s name', [`  ${String.fromCharCode(0x23f8)} manual mo${ELL}`], [null, null]],
    ['with a notice at the row\'s right', [`  ${MODE_ROW} ${DOT} 1 sh${ELL}     Update installed`], [null, null]],
    ['after the shortcuts hint', [`  ? for shortcuts   1 sh${ELL}`], [null, null]],
    ['on the row it wrapped onto', [`  ${EDITS} ${DOT}`, `  1 sh${ELL}`], [null, null]],
    ['after a count it still shows', [`  ${MODE_ROW} ${DOT} 2 shells ${DOT} 1 mon${ELL}`], [2, null]],
  ])('a footer cut %s says nothing of a kind it does not show', (_where, under, want) => {
    expect(said('', under)).toEqual(want)
  })

  it.each<[string, Array<number | null>]>([
    [`2 background tasks ${DOT} 1 monitor`, [null, 1]],
    [`1 shell ${DOT} 1 background agent`, [1, null]],
  ])('a count of another kind leaves each unnamed kind unsaid: %s', (count, want) => {
    expect(said('', [`  ${MODE_ROW} ${DOT} ${count}`])).toEqual(want)
  })

  it.each<[string, string[], number[]]>([
    ['the shortcuts hint', ['  ? for shortcuts'], [0, 0]],
    ['the mode and the hint', [`  ${EDITS} ${DOT} ? for shortcuts`], [0, 0]],
    ['manual mode', [`  ${MODE_ROW}`], [0, 0]],
    ['plan mode', [`  ${String.fromCharCode(0x23f8)} plan mode on (shift+tab to cycle)`], [0, 0]],
    ['bypass permissions', [`  ${String.fromCharCode(0x23f5, 0x23f5)} bypass permissions on (shift+tab to cycle)`], [0, 0]],
    ['don\'t ask', [`  ${String.fromCharCode(0x23f5, 0x23f5)} don't ask on (shift+tab to cycle)`], [0, 0]],
    ['a terminal without Unicode', ['  >> accept edits on (shift+tab to cycle)'], [0, 0]],
    ['vim\'s insert mode', ['  -- INSERT --'], [0, 0]],
    ['a count that leads the row', [`  1 monitor ${DOT} ${DOWN} to manage`], [0, 1]],
    ['a cut status line above the mode', [`  Opus 4.8 | demo@ma${ELL}`, `  ${MODE_ROW}`], [0, 0]],
    ['a cut notice at the right of the mode', [`  ${MODE_ROW}     Checking for updates${ELL}`], [0, 0]],
  ])('a whole footer row says none of what it does not name: %s', (_row, under, want) => {
    expect(said('', under)).toEqual(want)
  })
})

describe('a count of an earlier turn does not hold a session working for ever', () => {
  /** A turn that ended with a shell, then a prompt whose turn brings no end that lists; the screen says none runs. */
  function endedThenPrompted(): void {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell')] })
    turn('cl')
    screens.cl = readyWith('  ? for shortcuts')
  }
  const gone = (): void => {
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(false)
  }

  it.each(['Interrupt', 'StopFailure'])('%s ends the turn: the screen may lower the count again', (event) => {
    endedThenPrompted()
    hook('cl', event)
    emit('cl')
    vi.advanceTimersByTime(IDLE_AFTER_MS + CHECK_EVERY_MS * 3)
    gone()
  })

  it('a turn that is interrupted with no event ends with its silence', () => {
    endedThenPrompted()
    emit('cl')
    vi.advanceTimersByTime(IDLE_AFTER_MS + CHECK_EVERY_MS * 4)
    gone()
  })
})

describe('a program that was killed inside a shell that stays open', () => {
  const SHELL = [S.plain('Killed'), S.plain('demo@box:~/shop$ '), S.plain('')]
  /** A turn that ended with a shell, and the screen then `rows`, printed once. */
  function left(rows: S.Row[] | null): void {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell')] })
    screens.cl = rows
    emit('cl')
  }

  it('its count goes once nothing was heard for the time a lost agent has, and not before', () => {
    left(SHELL)
    vi.advanceTimersByTime(AGENT_LOST_MS - CHECK_EVERY_MS)
    expect(counts('cl')).toEqual(of(0, 1, 0))
    vi.advanceTimersByTime(CHECK_EVERY_MS * 3)
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(false)
  })

  it('a session with its prompt on the screen keeps its count however long it is silent', () => {
    left(readyWith('  ? for shortcuts   1 shell'))
    vi.advanceTimersByTime(AGENT_LOST_MS * 4)
    expect(counts('cl')).toEqual(of(0, 1, 0))
  })

  it('a screen of the assistant\'s own with no prompt keeps it while it prints', () => {
    left([S.plain('Background tasks'), S.plain('  1 shell running'), S.plain('Esc to close')])
    for (let t = 0; t < AGENT_LOST_MS * 2; t += 60_000) { emit('cl'); vi.advanceTimersByTime(60_000) }
    expect(counts('cl')).toEqual(of(0, 1, 0))
  })

  it('and while its events are heard', () => {
    left([S.plain('Background tasks'), S.plain('Esc to close')])
    for (let t = 0; t < AGENT_LOST_MS * 2; t += 60_000) { hook('cl', 'PreToolUse', { agentId: 'a1' }); vi.advanceTimersByTime(60_000) }
    expect(counts('cl')).toEqual(of(0, 1, 0))
  })

  it('a screen that cannot be read at all keeps it', () => {
    left(null)
    vi.advanceTimersByTime(AGENT_LOST_MS * 3)
    expect(counts('cl')).toEqual(of(0, 1, 0))
  })
})

describe('the agents of the turn that runs', () => {
  const starts = (...ids: string[]): void => { for (const agentId of ids) hook('cl', 'SubagentStart', { agentId }) }

  it('are counted as they are heard, and the warning reads the same number', () => {
    turn('cl')
    starts('a1', 'a2')
    expect(counts('cl')).toEqual(of(2, 0, 0))
    expect(readSign({ id: 'cl', provider: 'claude' })).toMatchObject({ background: 2 })
    hook('cl', 'SubagentStop', { agentId: 'a1' })
    expect(counts('cl')).toEqual(of(1, 0, 0))
  })

  it('over what the last end listed, the greater of the two, and no sum', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('subagent', 'a1'), task('shell', 's1')] })
    turn('cl')
    starts('b1')
    expect(counts('cl')).toEqual(of(1, 1, 0))
    starts('b2', 'b3')
    expect(counts('cl')).toEqual(of(3, 1, 0))
  })

  it('a session that ends while they run has no count at once, and its next run starts from none', () => {
    turn('cl')
    starts('a1')
    setSessions({ cl: { ptyExited: true } })
    expect(counts('cl')).toBeUndefined()
    setSessions({ cl: { createdAt: 2 } })
    turn('cl')
    expect(counts('cl')).toBeUndefined()
  })

  it('a fresh start of the program counts none of the agents heard before it', () => {
    turn('cl')
    starts('a1', 'a2')
    hook('cl', 'SessionStart', { source: 'compact' })
    expect(counts('cl')).toEqual(of(2, 0, 0))
    hook('cl', 'SessionStart', { source: 'startup' })
    turn('cl')
    expect(counts('cl')).toBeUndefined()
  })

  it('one whose end was lost is let go after the time a lost agent has', () => {
    turn('cl')
    starts('a1')
    for (let t = 0; t <= AGENT_LOST_MS; t += 30_000) { hook('cl', 'PreToolUse'); emit('cl'); vi.advanceTimersByTime(30_000) }
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(true)
  })

  it('an end kept for them (an older version lists nothing) counts them until silence ends it', () => {
    turn('cl')
    starts('a1')
    hook('cl', 'Stop')
    expect(counts('cl')).toEqual(of(1, 0, 0))
    vi.advanceTimersByTime(IDLE_AFTER_MS + CHECK_EVERY_MS * 2)
    expect(counts('cl')).toBeUndefined()
    expect(cardOn('cl')).toBe(false)
  })
})

describe('the rules of the count', () => {
  it('an end that lists replaces what was heard one by one: a new turn counts none of it', () => {
    turn('cl')
    hook('cl', 'SubagentStart', { agentId: 'a1' })
    hook('cl', 'Stop', { tasks: [] })
    turn('cl')
    expect(counts('cl')).toBeUndefined()
  })

  it('while a turn is on the screen lowers nothing', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell')] })
    turn('cl')
    screens.cl = readyWith('  ? for shortcuts')
    for (let t = 0; t < IDLE_AFTER_MS * 2; t += CHECK_EVERY_MS) { emit('cl'); vi.advanceTimersByTime(CHECK_EVERY_MS) }
    expect(counts('cl')).toEqual(of(0, 1, 0))
  })

  it.each([['1 shell', '2 shells'], ['2 shells', '1 shell']])('two looks that say less by different numbers (%s, then %s) leave the higher', (first, second) => {
    turn('cl')
    screens.cl = readyWith(`  ? for shortcuts   ${first}`)
    hook('cl', 'Stop', { tasks: [task('shell', '1'), task('shell', '2'), task('shell', '3')] })
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    screens.cl = readyWith(`  ? for shortcuts   ${second}`)
    emit('cl')
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(counts('cl')).toEqual(of(0, 2, 0))
  })

  it('a machine that is waited for hides the count at once, and it shows again when it is reached', () => {
    turn('far')
    hook('far', 'Stop', { tasks: [task('shell')] })
    useReachStore.setState({ view: { ...EMPTY_REACH_VIEW, waiting: ['far'] } })
    expect(counts('far')).toBeUndefined()
    useReachStore.setState({ view: EMPTY_REACH_VIEW })
    expect(counts('far')).toEqual(of(0, 1, 0))
  })

  it('a late end of a program that exited brings nothing to the next run', () => {
    turn('cl')
    setSessions({ cl: { ptyExited: true } })
    hook('cl', 'Stop', { tasks: [task('shell')] })
    setSessions({ cl: { createdAt: 2 } })
    expect(counts('cl')).toBeUndefined()
  })
})

describe('what is asked before a session is ended, restarted or switched', () => {
  const tab = { id: 'cl', provider: 'claude' as const }

  it('a session with a shell running is at work: it is asked, and its chip says what runs', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell')] })
    // The screen still shows the ready prompt, with a footer that counts nothing yet.
    screens.cl = readyWith('  ? for shortcuts')
    const sign = readSign(tab)
    expect(sign).toEqual({ kind: 'live', working: false, background: 1, screen: true })
    expect(atWork(sign)).toBe(true)
    expect([...stepWatch(NO_WATCH, { cl: sign }, () => true).seen]).toEqual(['cl'])
  })

  it('and with no screen to read, by the same count', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell'), task('monitor')] })
    vi.advanceTimersByTime(IDLE_AFTER_MS)
    expect(readSign(tab)).toEqual({ kind: 'live', working: false, background: 2, screen: false })
    // A read that gets no screen keeps the last sign, and takes the count as it is now.
    const prev = { kind: 'live' as const, working: false, background: 5, screen: true }
    expect(readSign(tab, { prev })).toEqual({ ...prev, background: 2 })
  })

  it('a session with nothing running is not asked', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [] })
    screens.cl = readyWith('  ? for shortcuts')
    expect(atWork(readSign(tab))).toBe(false)
  })
})

describe('a session with work running never reads as asleep', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => { act(() => { root.unmount() }); container.remove() })
  const row = (): void => {
    const session = useSessionStore.getState().sessions.find((s) => s.id === 'cl') as Session
    act(() => {
      root.render(createElement(SessionRow, {
        session, isActive: false, needsAttention: false, isRenaming: false, renameValue: '', renameRef: { current: null },
        onRenameChange: () => {}, onRenameFinish: () => {}, onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
      }))
    })
  }

  it('silent for the Watchdog with a shell running: the card says working, with no moon', () => {
    turn('cl')
    hook('cl', 'Stop', { tasks: [task('shell')] })
    vi.advanceTimersByTime(IDLE_AFTER_MS * 2)
    useSleepStore.getState().applyWatchdogSessions([{ sessionId: 'cl', silent: true, idleMs: 400_000 }])
    row()
    expect(container.querySelector('[data-testid="moon-badge"]')).toBeNull()
    expect(container.querySelector('[data-testid="working-badge"]')).not.toBeNull()
  })

  it('it is also one of the sessions at work the window names', () => {
    const reads = { moving: new Set(['cl']), running: new Set(['cl']), silentSince: { cl: 1 }, dismissedAt: {} }
    expect(sessionsAtWorkOf([{ id: 'cl' }], reads, START)).toEqual(['cl'])
  })
})
