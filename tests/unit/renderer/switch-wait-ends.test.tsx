// @vitest-environment jsdom
// A switch of account that waits for a tab's work, on the app's own stores. The tab runs on another machine: its hook
// events are built as main builds them there, and its screen is the one its terminal holds. A turn the account's limit
// ends lists nothing of what runs, and the switch still goes.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import * as S from '../shared/claude-screens'
import { hookEventSignal, runningReadingOf, type HookEvent } from '../../../src/shared/hook-types'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
vi.mock('../../../src/renderer/hooks/useThroughHelper', () => ({ useThroughHelper: () => true }))

const hooks = new Set<(e: unknown) => void>()
const prints = new Map<string, (data: string) => void>()
const kill = vi.fn()
;(window as any).electronAPI = {
  session: { save: vi.fn(async () => true) },
  pty: { kill, onData: (id: string, cb: (data: string) => void) => { prints.set(id, cb); return () => prints.delete(id) } },
  hooks: { onEvent: (cb: (e: unknown) => void) => { hooks.add(cb); return () => hooks.delete(cb) } },
  machines: { remote: { endTab: vi.fn(async () => ({ ok: true })) } },
}

const { keepFields } = await import('../../../src/main/remote-helper/session-files')
const { CLAUDE_HOOK_KEEP } = await import('../../../src/main/providers/claude/remote-launch')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()
const active = await import('../../../src/renderer/stores/activeStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useReachStore } = await import('../../../src/renderer/stores/reachStore')
const { EMPTY_REACH_VIEW } = await import('../../../src/shared/reach-view')
const { readSign } = await import('../../../src/renderer/lib/sessionSign')
const sw = await import('../../../src/renderer/hooks/useSwitchAccount')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')

let screen: S.Row[] | null = null
let root: Root
let el: HTMLElement
let off: () => void
let switchTo: (id: string, to: string) => void = () => {}
function Driver() {
  switchTo = sw.useSwitchAccount(useSessionStore((s) => s.sessions.find((x) => x.id === 'far')) as never)
  return null
}

const POINTER = String.fromCharCode(0x276f)
const DOT = String.fromCharCode(0xb7)
const RULE = S.plain(String.fromCharCode(0x2500).repeat(80))
const MODE = `  ${String.fromCharCode(0x23f5, 0x23f5)} auto mode on (shift+tab to cycle)`
/** A screen at rest with its prompt box, the rows just above it and the footer under it. */
const box = (above: string[], under: string[]): S.Row[] => [S.plain(`${POINTER} go on`), S.plain(''), ...above.map(S.plain), RULE, S.plain(POINTER), RULE, ...under.map(S.plain), S.plain('')]
/** The footer counting `n` background tasks. */
const counting = (n: number): string => `${MODE} ${DOT} ${n} background tasks`
const WAIT_ROW = 'Waiting for 3 background agents to finish'
const LIMIT_MENU = ['What do you want to do?', `${POINTER} 1. Upgrade your plan`, '  2. Stop and wait for limit to reset', '', `Enter to confirm ${DOT} Esc to cancel`].map(S.plain)

/** A hook event of the tab, as main builds it for a tab on another machine. */
const hook = (event: string, extra: Record<string, unknown> = {}): void => {
  const { agentId, ...rest } = extra as { agentId?: string } & Record<string, unknown>
  const payload = keepFields({ hook_event_name: event, ...rest, ...(agentId ? { agent_id: agentId } : {}) }, CLAUDE_HOOK_KEEP) as Record<string, unknown>
  const running = runningReadingOf(event, payload, agentId)
  const entry = { sessionId: 'far', event, ...(agentId ? { agentId } : {}), payload, ts: Date.now(), ...(running ? { running } : {}) } as HookEvent
  for (const cb of hooks) cb(hookEventSignal(entry))
}
const print = (): void => { prints.get('far')?.('x') }
/** So many seconds of a turn that prints. */
const beat = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) { print(); await flush(1000) } }
const starts = (...ids: string[]): void => { for (const id of ids) hook('SubagentStart', { agentId: id, agent_type: 'general-purpose' }) }
/** A workflow's own agent starts, or ends with a list. */
const phase = (agentId: string, event = 'SubagentStart', extra: Record<string, unknown> = {}): void => hook(event, { agentId, agent_type: 'workflow-subagent', ...extra })
/** A list of background work by ids: w a workflow, s a shell, else an agent. */
const bg = (...ids: string[]) => ids.map((id) => ({ id, type: id[0] === 'w' ? 'workflow' : id[0] === 's' ? 'shell' : 'subagent' }))
const ends = (agentId: string, ...left: string[]): void => hook('SubagentStop', { agentId, agent_type: 'general-purpose', background_tasks: bg(...left) })
/** An agent ends by an error of its own, with no list. */
const fails = (...ids: string[]): void => { for (const id of ids) hook('StopFailure', { agentId: id, agent_type: 'general-purpose', error: 'rate_limit' }) }
const tool = (agentId: string, event = 'PreToolUse', name = 'Bash'): void => hook(event, { agentId, agent_type: 'general-purpose', tool_name: name })
/** A turn whose end lists all of `ids`, some time after it, and the start of the next turn. */
const listedThen = async (...ids: string[]): Promise<void> => {
  hook('UserPromptSubmit'); await beat(2); starts(...ids.filter((id) => id[0] === 'a'))
  hook('Stop', { background_tasks: bg(...ids) }); screen = box([], [counting(ids.length)]); print(); await flush(25_000)
  hook('UserPromptSubmit'); await beat(5)
}
const agentsFoot = (n: number): string => `${MODE} ${DOT} ${n} local agents`
const limitNow = async (): Promise<void> => { hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000) }
const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const useSwitchChoiceStore = sw.useSwitchChoiceStore
const account = () => useSessionStore.getState().getSession('far')?.profileId
const waiting = () => useSwitchChoiceStore.getState().waiting.far
const why = () => useSwitchChoiceStore.getState().waitingFor.far
/** How many things the card says the tab runs, and how many the switch reads (its screen read with it). */
const carded = () => active.runningTotal(active.useActiveStore.getState().running.far)
const counted = () => { const sign = readSign(useSessionStore.getState().getSession('far')!); return sign.kind === 'live' ? sign.background : 0 }

/** Three agents and two workflows, as a turn's end lists them. */
const TASKS = [...[1, 2, 3].map((n) => ({ id: `a${n}`, type: 'subagent' })), ...[1, 2].map((n) => ({ id: `w${n}`, type: 'workflow' }))]

/** A turn that lists its agents and workflows, then a turn that the account's limit ends with no list. */
async function limited(show: S.Row[] | null, error = 'rate_limit', tasks: unknown[] = TASKS): Promise<void> {
  hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: tasks }); await flush(5000)
  hook('UserPromptSubmit'); print(); await flush(2000)
  hook('StopFailure', { error }); screen = show; print(); await flush(1000)
}

/** Another account picked, told to wait, the conversation carried. */
async function pickAndWait(): Promise<void> {
  await act(async () => { switchTo('far', 'p2') }); await flush()
  expect(useSwitchChoiceStore.getState().work).not.toBeNull()
  await act(async () => { sw.answerSwitchWork('wait', true) })
  expect(waiting()).toBe('p2')
}

/** The switch went: the tab is on the picked account, nothing waits and nothing is asked. */
function switched(): void {
  expect(account()).toBe('p2')
  expect(waiting()).toBeUndefined()
  expect(why()).toBeUndefined()
  expect(useSwitchChoiceStore.getState().work).toBeNull()
  expect(useSwitchChoiceStore.getState().request).toBeNull()
  expect(kill).toHaveBeenCalledWith('far', 'restart')
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1_800_000_000_000)
  kill.mockClear()
  screen = null
  useTabLinkStore.setState({ links: {} } as never)
  useReachStore.setState({ view: EMPTY_REACH_VIEW })
  useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true, accountEmail: '' }, { id: 'p2', name: 'Two', accountEmail: '' }] } as never)
  useSessionStore.setState({
    sessions: [{ id: 'far', label: 'far', workingDirectory: '~', model: '', color: '#89b4fa', status: 'idle', createdAt: 1, provider: 'claude', sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'dev', remotePath: '~' }, profileId: 'p1' }],
    activeSessionId: 'far',
  } as never)
  off = registerScreenReader('far', () => screen as never)
  active.setupActiveListeners()
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  await act(async () => { root.render(createElement(Driver)) })
})

afterEach(async () => {
  sw.cancelSwitchWait('far')
  useSwitchChoiceStore.setState({ request: null, work: null })
  await act(async () => { root.unmount() })
  el.remove()
  off()
  active.teardownActiveListeners()
  vi.useRealTimers()
})

describe('the limit ends the turn with no list, another account is picked and told to wait', () => {
  it('the switch goes: agents and workflows on a tab on another machine count as stopped', async () => {
    await limited(box([], [counting(5)]))
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it.each<[string, S.Row[] | null]>([
    ['task rows left under the footer', box([], [MODE, `  ${String.fromCharCode(0x25ef)} general-purpose  review`])],
    ['the limit\'s own menu in place of the prompt', LIMIT_MENU],
    ['no screen to read', null],
    ['a wait for agents left over the prompt, with nothing printed since', box([WAIT_ROW], [MODE])],
  ])('the switch goes with %s', async (_name, show) => {
    await limited(show)
    await pickAndWait()
    await flush(90_000)
    switched()
  })
})

/** Another tab of this window, whose switch question is up. */
async function askOfAnother(): Promise<void> {
  await act(async () => {
    useSessionStore.setState((st) => ({ sessions: [...st.sessions, { ...st.sessions[0], id: 'another' }] }) as never)
    useSwitchChoiceStore.getState().ask({ sessionId: 'another', proceed: () => {} })
  })
}

/** A turn lists its agents and workflows, and its screen's footer counts them. */
async function listing(tasks: unknown[] = TASKS, show: S.Row[] = box([], [counting(tasks.length)])): Promise<void> {
  hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: tasks }); screen = show; print(); await flush(1000)
}

describe('what an end at the limit says of what runs', () => {
  /** `agents` sub-agents and `workflows` workflows, as a turn's end lists them. */
  const list = (agents: number, workflows: number): { id: string; type: string }[] => [
    ...Array.from({ length: agents }, (_, i) => ({ id: `a${i}`, type: 'subagent' })),
    ...Array.from({ length: workflows }, (_, i) => ({ id: `w${i}`, type: 'workflow' })),
  ]

  it('a list of 28 from another machine is counted by kind: the switch goes', async () => {
    await limited(box([], [counting(28)]), 'rate_limit', list(23, 5))
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it('a shell that is the 28th of the list is counted as a shell, and holds', async () => {
    await limited(box([], [counting(28)]), 'rate_limit', [...list(23, 4), { id: 's1', type: 'shell' }])
    await pickAndWait()
    await flush(90_000)
    expect(account()).toBe('p1')
    expect(why()).toBe(1)
    expect(active.useActiveStore.getState().running.far).toMatchObject({ agents: 0, shells: 1 })
  })

  it('an agent heard after the limit goes on: the switch still waits after an hour', async () => {
    await limited(box([], [counting(5)]))
    const beat = setInterval(() => hook('PreToolUse', { agentId: 'a1', agent_type: 'general-purpose', tool_name: 'Read' }), 40_000)
    await pickAndWait()
    await flush(3_600_000)
    clearInterval(beat)
    expect(account()).toBe('p1')
    expect(why()).toBe(5)
  })

  it('one heard again after the others were counted as stopped is counted again, with what the screen lists', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    expect(counted()).toBe(0)
    hook('PreToolUse', { agentId: 'a1', agent_type: 'general-purpose', tool_name: 'Read' })
    expect(counted()).toBe(5)
    print(); await flush(12_000); print(); await flush(12_000)
    expect(carded()).toBe(5)
  })

  it('one heard again that then ends: after another silent minute they are counted as stopped again, and the switch goes', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('PreToolUse', { agentId: 'a1', agent_type: 'general-purpose', tool_name: 'Read' }); print(); await flush(12_000)
    hook('SubagentStop', { agentId: 'a1', agent_type: 'general-purpose' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it('agents started in the limited turn itself, with no list before, are counted as stopped too', async () => {
    hook('UserPromptSubmit'); print(); await flush(1000)
    for (const id of ['a1', 'a2', 'a3']) hook('SubagentStart', { agentId: id, agent_type: 'general-purpose' })
    print(); await flush(2000)
    hook('StopFailure', { error: 'rate_limit' }); screen = box([], [counting(3)]); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  /** What starts the next turn, and what its end at the limit finds on the screen (as many as were listed, or `shows`). */
  const PROMPT = (): void => { hook('UserPromptSubmit') }
  it.each<[string, () => void, number | undefined]>([
    ['a new prompt', PROMPT, undefined],
    ['a tool with no prompt before it', () => { hook('PreToolUse', { tool_name: 'Read' }) }, undefined],
    ['no word of a new turn', () => {}, undefined],
    ['a new prompt, once the screen let go of two', PROMPT, 3],
    ['the late end of one of them', () => { hook('SubagentStop', { agentId: 'a2', agent_type: 'general-purpose', background_tasks: TASKS }) }, 4],
  ])('a second end at the limit leaves them stopped, after %s', async (_, next, shows) => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    if (shows) { screen = box([], [counting(shows)]); print(); await flush(15_000) }
    next(); print(); await flush(2000)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await act(async () => { switchTo('far', 'p2') }); await flush()
    if (useSwitchChoiceStore.getState().work) await act(async () => { sw.answerSwitchWork('wait', true) })
    else await act(async () => { sw.answerSwitchChoice('carry') })
    await flush(90_000)
    switched()
  })

  it('a turn that goes on after the limit counts by the list it ends with', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('UserPromptSubmit'); print(); await flush(2000)
    hook('Stop', { background_tasks: TASKS.slice(0, 2) }); screen = box([], [counting(2)]); print(); await flush(12_000)
    expect([counted(), carded()]).toEqual([2, 2])
  })

  it('a shell beside them, and one started since, stay counted over a second end at the limit', async () => {
    await limited(box([], [counting(6)]), 'rate_limit', [...TASKS, { id: 's1', type: 'shell' }])
    await flush(75_000)
    hook('UserPromptSubmit'); screen = box([], [counting(7)]); print(); await flush(12_000); print(); await flush(1000)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    expect([account(), why(), carded()]).toEqual(['p1', 2, 2])
  })

  it.each([
    ['the ones before gone from the screen', 0, 2],
    ['the ones before still on it', 5, 7],
  ])('agents started in the second turn, and they alone, hold the switch for their minute, %s', async (_, before, all) => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    screen = box([], [before ? counting(before) : MODE]); print(); await flush(15_000)
    hook('UserPromptSubmit'); print(); await flush(1000)
    for (const id of ['b1', 'b2']) hook('SubagentStart', { agentId: id, agent_type: 'general-purpose' })
    // Their start says nothing of the ones before.
    expect(active.useActiveStore.getState().running.far?.agents ?? 0).toBeLessThanOrEqual(2)
    screen = box([], [counting(all)]); print(); await flush(1000)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(40_000)
    expect([account(), why()]).toEqual(['p1', 2])
    await flush(50_000)
    switched()
  })

  it.each<[string, string]>([
    ['named by the screen', `${MODE} ${DOT} 5 local agents`],
    ['of no kind there', counting(5)],
  ])('a turn after the limit counts none of the stopped, %s, nor does a second end at it, at once', async (_, footer) => {
    await limited(box([], [footer]), 'rate_limit', [1, 2, 3, 4, 5].map((n) => ({ id: `a${n}`, type: 'subagent' })))
    await flush(75_000)
    hook('UserPromptSubmit'); await beat(13)
    expect([counted(), carded()]).toEqual([0, 0])
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    expect([counted(), carded()]).toEqual([0, 0])
    await act(async () => { switchTo('far', 'p2') }); await flush()
    expect(useSwitchChoiceStore.getState().work).toBeNull()
    await act(async () => { sw.answerSwitchChoice('carry') }); await flush(1000)
    expect(account()).toBe('p2')
  })

  it.each<[string, () => S.Row[]]>([
    ['the limit\'s menu', () => LIMIT_MENU],
    ['the prompt', () => box([], [counting(6)])],
  ])('shells the screen alone counts hold over a second end at the limit, with %s on the screen', async (_, show) => {
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: TASKS }); screen = box([], [counting(5)]); print(); await flush(12_000)
    hook('UserPromptSubmit'); screen = box([], [counting(7)]); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    expect([account(), why()]).toEqual(['p1', 2])
    // One ends, and the main agent it wakes runs into the limit again.
    screen = box([], [counting(6)]); print(); await flush(3000)
    hook('StopFailure', { error: 'rate_limit' }); screen = show(); print(); await flush(3_600_000)
    expect(account()).toBe('p1')
    expect(kill).not.toHaveBeenCalled()
  })

  it.each<[string, unknown[], string[]]>([
    ['two agents of that turn', [], ['b1', 'b2']],
    ['the three of the last list and one more', [1, 2, 3].map((n) => ({ id: `a${n}`, type: 'subagent' })), ['b1']],
  ])('a shell started beside agents the screen has named holds: %s', async (_, tasks, ids) => {
    const agents = tasks.length + ids.length
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: tasks }); await flush(12_000)
    hook('UserPromptSubmit'); print(); await flush(1000); starts(...ids); screen = box([], [`${MODE} ${DOT} ${agents} local agents`]); await beat(15)
    screen = box([], [counting(agents + 1)]); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(3_600_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('a shell started beside a workflow the last list named holds, while that workflow goes on starting agents', async () => {
    hook('UserPromptSubmit'); hook('SubagentStart', { agentId: 'x1', agent_type: 'workflow-subagent' }); print()
    hook('Stop', { background_tasks: [{ id: 'w1', type: 'workflow' }] }); screen = box([], [counting(1)]); print(); await flush(12_000)
    hook('UserPromptSubmit'); screen = box([], [counting(2)]); await beat(15)
    hook('SubagentStart', { agentId: 'x2', agent_type: 'workflow-subagent' }); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(3_600_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('two shells started once the screen has let go of the stopped ones hold at the next limit', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    screen = box([], [MODE]); print(); await flush(60_000)
    hook('UserPromptSubmit'); print(); await flush(1000); starts('b1'); screen = box([], [counting(3)]); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(3_600_000)
    expect([account(), why()]).toEqual(['p1', 2])
  })

  it('where shells ended and an agent and a workflow took their place, those two count as stopped', async () => {
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: [1, 2, 3].map((n) => ({ id: `s${n}`, type: 'shell' })) }); screen = box([], [`${MODE} ${DOT} 3 shells`]); print(); await flush(12_000)
    hook('UserPromptSubmit'); print(); await flush(1000); starts('b1'); hook('SubagentStart', { agentId: 'x1', agent_type: 'workflow-subagent' })
    screen = box([], [counting(2)]); await beat(40)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it('a shell that ends lets the switch go, though the screen goes on naming the agents that stopped', async () => {
    await limited(box([], [counting(3)]), 'rate_limit', [{ id: 'a1', type: 'subagent' }, { id: 'a2', type: 'subagent' }, { id: 's1', type: 'shell' }])
    await pickAndWait()
    await flush(90_000)
    expect([account(), why()]).toEqual(['p1', 1])
    screen = box([], [`${MODE} ${DOT} 2 local agents`]); print(); await flush(40_000)
    switched()
  })

  it('one of the stopped heard going on is counted once with the others, where the screen names them', async () => {
    await limited(box([], [`${MODE} ${DOT} 5 local agents`]), 'rate_limit', [1, 2, 3, 4, 5].map((n) => ({ id: `a${n}`, type: 'subagent' })))
    await flush(75_000)
    hook('UserPromptSubmit'); await beat(12)
    hook('PreToolUse', { agentId: 'a1', agent_type: 'general-purpose', tool_name: 'Read' })
    for (let i = 0; i < 30; i++) { await beat(1); expect(carded()).toBe(5) }
  })

  it('two shells hold while the screen lets go of agents that stopped, one by one', async () => {
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: TASKS }); screen = box([], [counting(5)]); print(); await flush(12_000)
    hook('UserPromptSubmit'); screen = box([], [counting(7)]); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    for (const n of [6, 5, 4, 3]) { screen = box([], [counting(n)]); print(); await flush(60_000); expect([account(), why()]).toEqual(['p1', 2]) }
  })

  it.each([1, 3])('shells started with new agents just as the screen lets go of the stopped ones hold at the next limit: %i', async (shells) => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    screen = box([], [MODE]); hook('UserPromptSubmit'); await beat(3)
    starts('b1', 'b2'); screen = box([], [counting(2 + shells)]); await beat(25)
    expect(carded()).toBe(2 + shells)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(3_600_000)
    expect([account(), why()]).toEqual(['p1', shells])
  })

  // Each: what runs in the turn(s) before the limit, all of it agents and workflows, so nothing holds the switch.
  it.each<[string, () => Promise<void>]>([
    ['two stopped at the limit before, listed on; two agents of the next turn, one of them ended', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); starts('a1'); screen = box([], [counting(2)]); await beat(30); await limitNow(); await flush(75_000)
      hook('UserPromptSubmit'); await beat(3); starts('b1', 'b2'); screen = box([], [counting(4)]); await beat(30)
      ends('b1', 'b2'); screen = box([], [counting(3)]); await beat(40)
      expect(carded()).toBe(1)
    }],
    ['a workflow stopped at the limit before, listed on; a new workflow in the next turn', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); screen = box([], [counting(1)]); await beat(30); await limitNow(); await flush(75_000)
      hook('UserPromptSubmit'); await beat(3); phase('y1'); screen = box([], [counting(2)]); await beat(30)
      expect(carded()).toBe(1)
    }],
    ['a workflow that ended by the last list, an agent of that list, and a new workflow', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); starts('a1'); screen = box([], [counting(2)]); await beat(20)
      hook('Stop', { background_tasks: bg('a1') }); screen = box([], [agentsFoot(1)]); print(); await flush(30_000)
      hook('UserPromptSubmit'); await beat(3); phase('y1'); screen = box([], [counting(2)]); await beat(30)
    }],
    ['a workflow that ended in the turn, by an agent\'s end, and a new workflow', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); starts('a1', 'a2'); screen = box([], [counting(3)]); await beat(20)
      ends('a1', 'a2'); screen = box([], [agentsFoot(1)]); await beat(25); phase('y1'); screen = box([], [counting(2)]); await beat(30)
    }],
    ['two workflows of one turn, which the ends of their agents list', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); phase('y1'); screen = box([], [counting(2)]); await beat(25)
      phase('x1', 'SubagentStop', { background_tasks: bg('w1', 'w2') }); await beat(5); phase('x3'); await beat(20)
    }],
    ['two workflows of one turn, which the screen names', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); screen = box([], [`${MODE} ${DOT} 1 workflow`]); await beat(15)
      phase('y1'); screen = box([], [`${MODE} ${DOT} 2 workflows`]); await beat(25)
    }],
    ['a workflow and an agent that started after it, then more of the workflow\'s agents', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); starts('a1'); screen = box([], [counting(2)]); await beat(20)
      ends('a1', 'w1'); screen = box([], [counting(1)]); await beat(25); starts('a2'); phase('x2'); screen = box([], [counting(2)]); await beat(25)
    }],
    ['workflows an agent\'s end lists before the screen does, one after the other', async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); starts('a1'); screen = box([], [counting(1)]); await beat(25)
      ends('a1', 'w1', 'w2', 'w3'); screen = box([], [counting(2)]); await beat(12); screen = box([], [counting(3)]); await beat(25)
    }],
  ])('agents and workflows alone let the switch go: %s', async (_, before) => {
    await before()
    await limitNow()
    await pickAndWait()
    await flush(100_000)
    switched()
  })

  // Each leaves shells running among them: the switch waits for as many.
  it.each<[string, number, () => Promise<void>]>([
    ['a workflow whose agents are of a named kind, and a shell an agent\'s end lists', 1, async () => {
      hook('UserPromptSubmit'); await beat(2); hook('SubagentStart', { agentId: 'x1', agent_type: 'Explore' }); screen = box([], [counting(1)]); await beat(25); screen = box([], [counting(2)]); await beat(25)
      hook('SubagentStop', { agentId: 'x1', agent_type: 'Explore', background_tasks: bg('w1', 's1') }); hook('SubagentStart', { agentId: 'x2', agent_type: 'Explore' }); await beat(30)
    }],
    ['a shell an agent\'s end lists, and a workflow that ended in the turn', 1, async () => {
      hook('UserPromptSubmit'); await beat(2); phase('x1'); await beat(12); starts('b1'); screen = box([], [counting(2)]); await beat(15); screen = box([], [counting(3)]); await beat(30)
      phase('x1', 'SubagentStop', { background_tasks: bg('w1', 'b1', 's1') }); await beat(2); screen = box([], [counting(2)]); await beat(40)
    }],
    ['two agents that ended by an error of their own', 2, async () => {
      hook('UserPromptSubmit'); await beat(2); starts('b1', 'b2', 'b3'); screen = box([], [agentsFoot(3)]); await beat(15); screen = box([], [counting(5)]); await beat(30)
      for (const agentId of ['b1', 'b2']) hook('StopFailure', { agentId, agent_type: 'general-purpose', error: 'rate_limit' })
      screen = box([], [counting(3)]); await beat(40)
    }],
    ['a workflow the last list named, first heard of in the turn', 1, async () => {
      hook('UserPromptSubmit'); await beat(2); hook('Stop', { background_tasks: bg('w1') }); screen = box([], [counting(1)]); print(); await flush(20_000)
      hook('UserPromptSubmit'); await beat(3); phase('x1'); screen = box([], [counting(2)]); await beat(30)
    }],
    ['shells the screen names, beside one agent of two', 2, async () => {
      hook('UserPromptSubmit'); await beat(2); starts('b1', 'b2'); screen = box([], [counting(4)]); await beat(20)
      screen = box([], [`${MODE} ${DOT} 2 shells ${DOT} 1 background task`]); await beat(40)
    }],
  ])('shells among them hold it: %s', async (_, held, before) => {
    await before()
    await limitNow()
    await pickAndWait()
    await flush(3_600_000)
    expect([account(), why()]).toEqual(['p1', held])
    expect(kill).not.toHaveBeenCalled()
  })

  it('where the screen names the shells, only what is left of its count is taken for agents that stopped', async () => {
    hook('UserPromptSubmit'); await beat(2); starts('b1', 'b2'); screen = box([], [counting(4)]); await beat(20)
    screen = box([], [`${MODE} ${DOT} 2 shells ${DOT} 1 background task`]); await beat(40)
    screen = LIMIT_MENU; await limitNow(); await flush(75_000)
    expect(active.stoppedAtLimit('far')).toBe(1)
  })

  it('a shell that is known holds with only the limit\'s menu to read, though more are taken for agents than ran', async () => {
    hook('UserPromptSubmit'); await beat(2); hook('SubagentStart', { agentId: 'x1', agent_type: 'Explore' }); screen = box([], [counting(2)]); await beat(25)
    hook('SubagentStop', { agentId: 'x1', agent_type: 'Explore', background_tasks: bg('w1', 's1') }); hook('SubagentStart', { agentId: 'x2', agent_type: 'Explore' }); await beat(30)
    screen = LIMIT_MENU; await limitNow()
    await pickAndWait()
    await flush(3_600_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('a list cut short at an agent\'s end does not lower how many are known', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'subagent' }))
    hook('UserPromptSubmit'); await beat(2); hook('Stop', { background_tasks: many(100) }); await flush(5000)
    hook('UserPromptSubmit'); starts(...Array.from({ length: 40 }, (_, i) => `b${i}`)); screen = box([], [counting(140)]); await beat(20)
    ends('b0', ...many(135).map((t) => t.id)); screen = box([], [counting(139)]); await beat(25)
    await limitNow()
    await pickAndWait()
    await flush(100_000)
    switched()
  })

  it('a higher count shows at once, though agents are known that the screen does not count', async () => {
    hook('UserPromptSubmit'); await beat(2); starts('b1'); await beat(2)
    screen = box([], [`${MODE} ${DOT} 3 shells`]); await beat(10)
    expect(carded()).toBe(3)
  })

  it('a new agent the screen does not list yet brings none of the stopped back', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('UserPromptSubmit'); starts('b1'); await beat(12)
    screen = box([], [counting(6)]); await beat(12)
    expect(carded()).toBe(1)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it('a new agent\'s end lists the others that run, not the stopped, and those are still stopped at the next limit', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('UserPromptSubmit'); print(); await flush(1000); starts('b1', 'b2'); screen = box([], [counting(7)]); await beat(15)
    hook('SubagentStop', { agentId: 'b1', agent_type: 'general-purpose', background_tasks: [{ id: 'b1', type: 'subagent' }, { id: 'b2', type: 'subagent' }] })
    screen = box([], [counting(6)]); await beat(25)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it('at a third limit the shells started since the second are the ones that hold', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('UserPromptSubmit'); print(); await flush(1000); starts('b1', 'b2'); screen = box([], [counting(7)]); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); screen = LIMIT_MENU; print(); await flush(75_000)
    expect(active.stoppedAtLimit('far')).toBe(7)
    screen = box([], [counting(9)]); hook('UserPromptSubmit'); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    expect([counted(), carded()]).toEqual([2, 2])
  })

  it.each<[string, () => void]>([
    ['an agent that ended', () => { starts('b1'); hook('SubagentStop', { agentId: 'b1', agent_type: 'general-purpose' }) }],
    ['the agents of a list before a turn that ended', () => { hook('Stop', { background_tasks: TASKS }); hook('UserPromptSubmit'); hook('Stop'); hook('UserPromptSubmit') }],
  ])('where a version sends no list, %s is not one of the agents that stop', async (_, before) => {
    hook('UserPromptSubmit'); print(); await flush(1000)
    before(); screen = box([], [counting(2)]); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(75_000)
    expect([counted(), carded()]).toEqual([2, 2])
  })

  it('agents heard of at the limit with no screen to read, and one heard again, hold the switch', async () => {
    hook('UserPromptSubmit'); print(); await flush(1000); starts('b1', 'b2')
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(75_000)
    expect(carded()).toBe(0)
    hook('PreToolUse', { agentId: 'b1', agent_type: 'general-purpose', tool_name: 'Read' }); await flush(1000)
    expect(carded()).toBe(2)
  })

  it.each([3, 8, 15, 40])('an agent whose end was heard %i seconds before the limit, with a list, leaves nothing that may be a shell', async (gap) => {
    hook('UserPromptSubmit'); await beat(2); phase('x1'); starts('a1', 'a2', 'a3'); screen = box([], [counting(4)]); await beat(30)
    ends('a1', 'w1', 'a2', 'a3'); await beat(2); screen = box([], [counting(3)]); await beat(gap)
    await limitNow(); await pickAndWait(); await flush(100_000)
    switched()
  })

  it.each([3, 8, 15, 40])('two agents that failed %i seconds before the limit leave nothing that may be a shell', async (gap) => {
    hook('UserPromptSubmit'); await beat(2); phase('x1'); starts('a1', 'a2', 'a3'); screen = box([], [counting(4)]); await beat(30)
    fails('a1'); await beat(1); fails('a2'); await beat(1); screen = box([], [counting(2)]); await beat(gap)
    await limitNow(); await pickAndWait(); await flush(100_000)
    switched()
  })

  it.each([1, 2])('agents of the turn that fail beside a listed workflow and agent are taken off once: %i', async (n) => {
    await listedThen('w1', 'a1'); starts('f1'); if (n > 1) starts('f2'); await beat(30)
    fails('f1'); if (n > 1) { await beat(1); fails('f2') } await beat(5)
    await limitNow(); await pickAndWait(); await flush(100_000)
    switched()
  })

  it.each<[string, number, () => Promise<void>]>([
    ['one of three agents, 5 seconds before', 1, async () => { await listedThen('a1', 'a2', 'a3', 's1'); fails('a1'); await beat(2); screen = box([], [counting(3)]); await beat(5) }],
    ['one of three agents, 40 seconds before', 1, async () => { await listedThen('a1', 'a2', 'a3', 's1'); fails('a1'); await beat(2); screen = box([], [counting(3)]); await beat(40) }],
    ['one of two agents, and a second shell starts', 2, async () => {
      await listedThen('a1', 'a2', 's1'); fails('a1'); await beat(2); screen = box([], [counting(2)]); await beat(30); screen = box([], [counting(3)]); await beat(30)
    }],
  ])('a shell holds where an agent the last list named has failed since: %s', async (_, shells, run) => {
    await run()
    await limitNow(); await pickAndWait(); await flush(100_000)
    expect([account(), why()]).toEqual(['p1', shells])
    await flush(3_600_000)
    expect([account(), why()]).toEqual(['p1', shells])
  })

  it('a shell that took the place of an agent that ended holds, once the screen lets go of the rest', async () => {
    hook('UserPromptSubmit'); starts('a1'); await beat(8); starts('a2'); phase('x3'); await beat(3); screen = box([], [counting(3)]); await beat(5)
    ends('a1', 'a2', 'w3'); await beat(2); screen = box([], [counting(2)]); await beat(12); screen = box([], [counting(3)]); await beat(30)
    await limitNow(); await pickAndWait(); await flush(50_000)
    screen = box([], [counting(2)]); print(); await flush(100_000)
    expect([account(), why()]).toEqual(['p1', 1])
    screen = box([], [counting(1)]); print(); await flush(100_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('an agent\'s end that lists a shell and a monitor moves them out of the tasks of no kind, and adds none', async () => {
    hook('UserPromptSubmit'); await beat(2); starts('a1', 'a2'); screen = box([], [counting(4)]); await beat(25)
    expect(active.useActiveStore.getState().running.far).toMatchObject({ tasks: 4 })
    hook('SubagentStop', { agentId: 'a1', agent_type: 'general-purpose', background_tasks: [...bg('a2', 's1'), { id: 'm1', type: 'monitor' }] }); await flush(100)
    expect(active.useActiveStore.getState().running.far).toMatchObject({ agents: 0, shells: 1, watchers: 1, tasks: 2 })
  })

  it('a question whose row of keys wrapped onto two rows says the program is there', async () => {
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: bg('s1', 's2') })
    screen = [...LIMIT_MENU.slice(0, -1), S.plain(`Enter to confirm ${DOT} Esc to`), S.plain('cancel')]; print(); await flush(12 * 60_000)
    expect(carded()).toBe(2)
  })

  it.each<[string, () => void]>([
    ['by an error of its own', () => fails('a1')],
    ['with a list', () => ends('a1', 'a2', 'a3', 'w1', 'w2')],
  ])('an agent that ends after the main agent at the limit, still in the footer, holds nothing: %s', async (_, end) => {
    await limited(box([], [counting(5)])); await flush(5000); end(); print(); await flush(12_000); print(); await flush(1000)
    await pickAndWait(); await flush(100_000)
    switched()
  })

  it('an agent in one long command after the limit holds the switch until a minute after the command', async () => {
    await limited(box([], [counting(5)]))
    tool('a1', 'PreToolUse', 'Read'); tool('a1', 'PostToolUse', 'Read'); tool('a1')
    await pickAndWait(); await beat(300)
    expect([account(), why()]).toEqual(['p1', 5])
    tool('a1', 'PostToolUse'); await beat(50)
    expect([account(), why()]).toEqual(['p1', 5])
    await beat(30)
    switched()
  })

  it('a short call that ends beside the long one lets nothing go', async () => {
    await limited(box([], [counting(5)]))
    tool('a1'); tool('a1', 'PreToolUse', 'Read'); tool('a1', 'PostToolUse', 'Read')
    await pickAndWait(); await beat(200)
    expect([account(), why()]).toEqual(['p1', 5])
    tool('a1', 'PostToolUseFailure'); await beat(80)
    switched()
  })

  it.each<[string, () => void]>([
    ['its end', () => ends('a1', 'a2', 'a3', 'w1', 'w2')],
    ['an error of its own', () => fails('a1')],
    ['a call that was refused', () => tool('a1', 'PermissionDenied')],
  ])('the minute begins with what ends the command: %s', async (_, end) => {
    await limited(box([], [counting(5)])); tool('a1')
    await pickAndWait(); await beat(120)
    expect(account()).toBe('p1')
    end(); await beat(80)
    switched()
  })

  it('a command whose end is never heard holds the switch for eleven minutes, no longer', async () => {
    await limited(box([], [counting(5)])); tool('a1')
    await pickAndWait(); await beat(640)
    expect(account()).toBe('p1')
    await beat(40)
    switched()
  })

  it('agents only heard of, one of them in a long command, stop counting a minute after it with nothing printed', async () => {
    hook('UserPromptSubmit'); print(); await flush(1000); starts('b1', 'b2')
    hook('StopFailure', { error: 'rate_limit' }); print(); tool('b1'); await flush(200_000)
    expect(carded()).toBe(2)
    tool('b1', 'PostToolUse'); await flush(50_000)
    expect(carded()).toBe(2)
    await flush(25_000)
    expect(carded()).toBe(0)
  })

  it('a run that ended takes its open command with it', async () => {
    await limited(box([], [counting(5)])); tool('a1')
    hook('SessionStart', { source: 'startup' }); await flush(2000)
    await limited(box([], [counting(5)]))
    await pickAndWait(); await flush(90_000)
    switched()
  })

  it('a restart of the tab takes its open command with it', async () => {
    await limited(box([], [counting(5)])); tool('a1')
    await act(async () => { useTabLinkStore.setState({ links: { far: 'restarting' } } as never) }); await flush(2000)
    await act(async () => { useTabLinkStore.setState({ links: {} } as never) }); await flush(12_000)
    await limited(box([], [counting(5)]))
    await pickAndWait(); await flush(90_000)
    switched()
  })

  it('an agent inside a command over a turn\'s end with a list still holds the switch at the next turn\'s limit', async () => {
    await listedThen('a1', 'a2'); tool('a1'); await beat(2)
    hook('Stop', { background_tasks: bg('a1', 'a2') }); await beat(3); hook('UserPromptSubmit'); await beat(3)
    await limitNow(); await pickAndWait(); await beat(200)
    expect([account(), why()]).toEqual(['p1', 2])
    tool('a1', 'PostToolUse'); await beat(80)
    switched()
  })

  it('where a version sends no list, one agent\'s end takes off one', async () => {
    hook('UserPromptSubmit'); print(); starts('b1', 'b2'); await beat(3)
    hook('SubagentStop', { agentId: 'b1', agent_type: 'general-purpose' }); screen = box([], [counting(1)]); await beat(15)
    await limitNow(); await pickAndWait(); await flush(100_000)
    switched()
  })

  // Many agents and workflows, all at work: some of the agents reach the limit first, and say so.
  describe.each([6, 23])('%i of 23 agents that a list named fail just before the main agent', (n) => {
    const crowd = [...Array.from({ length: 23 }, (_, i) => `a${i + 1}`), 'w1', 'w2', 'w3', 'w4', 'w5']
    it.each<[string, number, boolean]>([
      ['the footer lets go of them, then the limit\'s menu covers it', 1, true],
      ['the footer lets go of them, then the limit\'s menu covers it', 5, true],
      ['the footer goes on listing them', 5, false],
      ['the footer goes on listing them', 20, false],
      ['the footer goes on listing them', 45, false],
    ])('%s, %i s before', async (_, gap, menu) => {
      await listedThen(...crowd)
      fails(...crowd.slice(0, n)); if (menu) screen = box([], [counting(28 - n)]); await beat(gap)
      if (menu) screen = LIMIT_MENU
      await limitNow(); await pickAndWait(); await flush(100_000)
      switched()
    })
  })

  it.each([5, 25])('an agent of the turn itself that fails %i seconds before the limit is no reason to take a shell of it for one', async (gap) => {
    await listedThen('w1', 'a1'); starts('f1'); screen = box([], [counting(3)]); await beat(30)
    fails('f1'); await beat(gap)
    await limitNow(); await pickAndWait(); await flush(200_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('a shell of the turn holds where the footer lets go of a failed agent only after the limit', async () => {
    await listedThen('a1', 'a2', 'a3'); screen = box([], [counting(4)]); await beat(30)
    fails('a1'); await beat(2); await limitNow(); await flush(8000)
    screen = box([], [counting(3)]); print(); await pickAndWait(); await flush(200_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('a prompt sent into a turn with no footer to read forgets none of the agents only heard of', async () => {
    hook('UserPromptSubmit'); print(); await flush(1000); starts('b1', 'b2', 'b3')
    ends('b3', 'b1', 'b2', 's1'); await flush(1000); hook('UserPromptSubmit'); await flush(1000)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(75_000)
    expect(carded()).toBe(1)
    tool('b1', 'PreToolUse', 'Read'); await flush(1000)
    expect(carded()).toBe(3)
  })

  it.each([true, false])('a shell started after a turn that was called off over agents holds the switch (the interrupt told: %s)', async (said) => {
    await listedThen('w1', 'a1'); starts('f1', 'f2'); await beat(30)
    if (said) hook('Interrupt')
    await beat(3); await flush(15_000)
    hook('UserPromptSubmit'); await beat(5); screen = box([], [counting(3)]); await beat(40)
    await limitNow(); await pickAndWait(); await flush(200_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('agents a prompt comes in beside, before the footer counts them, stop with the rest', async () => {
    await listedThen('w1', 'a1', 'a2'); await beat(25)
    starts('b1', 'b2', 'b3'); await flush(300); ends('a1', 'w1', 'a2', 'b1', 'b2', 'b3'); await flush(300)
    hook('UserPromptSubmit'); await beat(3); screen = box([], [counting(5)]); await beat(30)
    await limitNow(); await pickAndWait(); await flush(100_000)
    switched()
  })

  it('so do twenty started one a second, a prompt after the tenth', async () => {
    await listedThen('a1', 'a2', 'a3', 'w1', 'w2'); await beat(25)
    for (let i = 1; i <= 20; i++) {
      starts(`b${i}`); screen = box([], [counting(5 + i)]); print(); await flush(1000)
      if (i === 10) hook('UserPromptSubmit')
    }
    await beat(30); await limitNow(); await pickAndWait(); await flush(100_000)
    switched()
  })

  it.each([3, 8, 15])('a shell of the turn holds where another agent took a failed one\'s place %i seconds later', async (gap) => {
    await listedThen('a1', 'a2'); screen = box([], [counting(3)]); await beat(40)
    fails('a1'); screen = box([], [counting(2)]); await beat(gap)
    starts('a4'); screen = box([], [counting(3)]); await beat(30)
    await limitNow(); await pickAndWait(); await flush(200_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it.each([3, 8])('a shell that took a failed agent\'s place %i seconds later holds over a minute on', async (gap) => {
    await listedThen('w1', 'a1', 'a2'); fails('a1'); screen = box([], [counting(2)]); await beat(gap)
    screen = box([], [counting(3)]); await beat(120)
    await limitNow(); await pickAndWait(); await flush(200_000)
    expect([account(), why()]).toEqual(['p1', 1])
  })

  it('a program that is gone takes them with it', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    expect(active.stoppedAtLimit('far')).toBe(5)
    screen = [S.plain('dev@box:~$ ')]; await flush(12 * 60_000)
    expect(active.stoppedAtLimit('far')).toBe(0)
  })

  it.each([['PS C:\\work> '], ['C:\\work>'], ['dev@box:~$ ']])('a program killed with a question up is gone, where only a shell\'s prompt says it: %s', async (prompt) => {
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: bg('s1', 's2') }); screen = LIMIT_MENU; print(); await flush(12 * 60_000)
    expect(carded()).toBe(2)
    screen = [...LIMIT_MENU, S.plain(prompt)]; print(); await flush(12 * 60_000)
    expect(carded()).toBe(0)
  })

  it('a run that ended takes what had stopped with it', async () => {
    await limited(LIMIT_MENU)
    await flush(75_000)
    hook('UserPromptSubmit'); await flush(500)
    expect(active.stoppedAtLimit('far')).toBe(5)
    act(() => { useSessionStore.getState().updateSession('far', { ptyExited: true }) })
    expect(active.stoppedAtLimit('far')).toBe(0)
  })

  it('the agents of a run that ended are none of the next run\'s', async () => {
    await limited(null, 'rate_limit', [{ id: 'a1', type: 'subagent' }])
    hook('SubagentStop', { agentId: 'a1', agent_type: 'general-purpose', background_tasks: [] }); await flush(12_000)
    hook('UserPromptSubmit'); await flush(500)
    act(() => { useSessionStore.getState().updateSession('far', { ptyExited: true }) })
    act(() => { useSessionStore.getState().updateSession('far', { ptyExited: false }) })
    hook('SessionStart', { source: 'resume' }); hook('UserPromptSubmit'); screen = box([], [counting(1)]); await beat(15)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(75_000)
    expect([counted(), carded()]).toEqual([1, 1])
  })

  it('the list a turn ends with is done with the ones before: at the next limit what it named counts for a minute', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('UserPromptSubmit'); print(); await flush(2000)
    hook('Stop', { background_tasks: TASKS.slice(0, 2) }); screen = box([], [counting(2)]); print(); await flush(12_000)
    hook('UserPromptSubmit'); print(); await flush(2000)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    expect([counted(), carded()]).toEqual([2, 2])
    await flush(75_000)
    expect([counted(), carded()]).toEqual([0, 0])
    expect(active.stoppedAtLimit('far')).toBe(2)
  })

  it('an agent both heard and in the screen\'s own total is taken for stopped once', async () => {
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: TASKS.slice(0, 2) }); screen = box([], [counting(2)]); print(); await flush(12_000)
    hook('UserPromptSubmit'); print(); await flush(1000)
    for (const id of ['b1', 'b2']) hook('SubagentStart', { agentId: id, agent_type: 'general-purpose' })
    print(); await flush(12_000); print(); await flush(1000)
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(75_000)
    expect(active.stoppedAtLimit('far')).toBe(2)
  })

  it('one of them heard in the second turn is counted again, and holds the switch for its minute', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('UserPromptSubmit'); print(); await flush(12_000); print(); await flush(1000)
    tool('a1', 'PreToolUse', 'Read'); tool('a1', 'PostToolUse', 'Read'); print(); await flush(1000)
    expect([counted(), carded()]).toEqual([5, 5])
    hook('StopFailure', { error: 'rate_limit' }); print(); await flush(1000)
    await pickAndWait()
    await flush(40_000)
    expect([account(), why()]).toEqual(['p1', 5])
    await flush(50_000)
    switched()
  })

  it.each(['clear', 'compact', 'resume'])('a session start by %s says nothing of the account: they stay stopped', async (source) => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('SessionStart', { source }); print(); await flush(12_000)
    expect([counted(), carded()]).toEqual([0, 0])
  })

  it('a conversation cleared inside the minute does not keep a switch waiting', async () => {
    await limited(box([], [counting(5)]))
    await flush(10_000)
    hook('SessionStart', { source: 'clear' }); print(); await flush(1000)
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it.each<[string, S.Row[]]>([
    ['a screen that lists nothing', box([], [MODE])],
    ['a screen that cannot say', box([], [MODE, `  ${String.fromCharCode(0x25ef)} general-purpose  review`])],
  ])('the turn after the limit does not bring them back with %s', async (_, show) => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    screen = show; print(); await flush(15_000)
    hook('UserPromptSubmit')
    for (let s = 0; s < 14; s++) { print(); await flush(1000); expect(carded(), `second ${s}`).toBe(0) }
    hook('StopFailure', { error: 'server_error' }); print()
    for (let s = 0; s < 14; s++) { await flush(1000); expect(carded(), `second ${s} after its end`).toBe(0) }
  })

  it('where the screen lets go of some of them inside the minute, the rest are still agents that stopped', async () => {
    await limited(box([], [counting(5)]))
    await flush(10_000)
    screen = box([], [counting(3)]); print(); await flush(30_000)
    expect(active.useActiveStore.getState().running.far).toMatchObject({ agents: 3 })
    await pickAndWait()
    await flush(90_000)
    switched()
  })

  it('the end of one of the stopped, arriving late, brings none of them back', async () => {
    await limited(box([], [counting(5)]))
    await flush(75_000)
    hook('SubagentStop', { agentId: 'a2', agent_type: 'general-purpose', background_tasks: TASKS }); print(); await flush(15_000)
    expect([counted(), carded()]).toEqual([0, 0])
  })

  it('a shell listed beside the agents stays, until the screen says it ended', async () => {
    await limited(box([], [counting(6)]), 'rate_limit', [...TASKS, { id: 's1', type: 'shell' }])
    await pickAndWait()
    await flush(90_000)
    expect(account()).toBe('p1')
    expect(why()).toBe(1)
    // The footer lets go of some of the stopped ones and still names no kind: the shell stays.
    screen = box([], [counting(3)]); print()
    await flush(60_000)
    expect(account()).toBe('p1')
    expect(why()).toBe(1)
    // The footer lets go of the stopped ones: the shell is what it counts.
    screen = box([], [`${MODE} ${DOT} 1 shell`]); print()
    await flush(60_000)
    expect(account()).toBe('p1')
    expect(why()).toBe(1)
    screen = box([], [MODE]); print()
    await flush(60_000)
    switched()
  })

  it('a shell listed beside the agents stays with no screen to read', async () => {
    await limited(null, 'rate_limit', [...TASKS, { id: 's1', type: 'shell' }])
    await pickAndWait()
    await flush(90_000)
    expect(account()).toBe('p1')
    expect(why()).toBe(1)
  })

  it('a shell the screen names stays counted once it has let go of the stopped ones', async () => {
    await limited(box([], [`${MODE} ${DOT} 1 shell`]))
    await flush(75_000)
    expect(counted()).toBe(1)
    print(); await flush(12_000)
    expect(carded()).toBe(1)
  })

  it('what the screen counts past what was listed is kept when it is first read after they stopped', async () => {
    await limited(null)
    await flush(75_000)
    screen = box([], [counting(7)])
    expect(counted()).toBe(2)
    print(); await flush(12_000)
    expect(carded()).toBe(2)
  })

  it('what the screen counts past what was listed stays: it may be a shell', async () => {
    await limited(box([], [counting(7)]))
    await pickAndWait()
    await flush(90_000)
    expect(account()).toBe('p1')
    expect(why()).toBe(2)
    expect(carded()).toBe(2)
  })

  it('agents the screen goes on naming are not counted again', async () => {
    await limited(box(['Waiting for 5 background agents to finish'], [`${MODE} ${DOT} 3 background agents`]))
    await flush(75_000)
    print()
    // Every moment of the next read, not its end alone: the check would count a returned agent as stopped again.
    let most = 0
    for (let i = 0; i < 30; i++) { await flush(500); most = Math.max(most, carded()) }
    expect(most).toBe(0)
  })

  it.each(['server_error', 'unknown', undefined])('an end that says %s drops nothing: the switch waits for the five', async (error) => {
    hook('UserPromptSubmit'); print(); hook('Stop', { background_tasks: TASKS }); await flush(5000)
    hook('UserPromptSubmit'); print(); await flush(2000)
    hook('StopFailure', error === undefined ? {} : { error }); screen = box([], [counting(5)]); print(); await flush(1000)
    expect(active.endedAtLimit('far')).toBe(false)
    await pickAndWait()
    await flush(120_000)
    expect(account()).toBe('p1')
    expect(why()).toBe(5)
  })

  it('an agent\'s own end at the limit says nothing of the main agent\'s', async () => {
    await listing()
    hook('UserPromptSubmit'); print()
    hook('StopFailure', { agentId: 'a1', agent_type: 'general-purpose', error: 'rate_limit' })
    expect(active.endedAtLimit('far')).toBe(false)
    await flush(120_000)
    expect(carded()).toBe(5)
  })

  it.each<[string, () => void]>([
    ['a new prompt', () => hook('UserPromptSubmit')],
    ['a tool of the main agent', () => hook('PreToolUse', { tool_name: 'Read' })],
    ['a turn that ends', () => hook('Stop', { background_tasks: [] })],
    ['a program started afresh', () => hook('SessionStart', { source: 'startup' })],
    ['a restart of the tab', () => useTabLinkStore.setState({ links: { far: 'restarting' } } as never)],
  ])('%s ends the mark of the limit', async (_name, then) => {
    await limited(box([], [counting(5)]))
    expect(active.endedAtLimit('far')).toBe(true)
    await act(async () => { then() })
    expect(active.endedAtLimit('far')).toBe(false)
    expect(active.stoppedAtLimit('far')).toBe(0)
  })
})

describe('a row that only says it waits for agents, at the limit', () => {
  it('says a turn runs while the tab prints', async () => {
    await limited(box([WAIT_ROW], [MODE]))
    const beat = setInterval(print, 5000)
    await pickAndWait()
    await flush(120_000)
    clearInterval(beat)
    expect(account()).toBe('p1')
    expect(why()).toBe('turn')
  })

  it.each([
    ['the status row of a turn', 'Thinking (esc to interrupt)'],
    ['a retry', 'API error (attempt 2/10)'],
  ])('beside it %s still says so on a silent tab', async (_name, row) => {
    await limited(box([row, WAIT_ROW], [MODE]))
    await pickAndWait()
    await flush(120_000)
    expect(account()).toBe('p1')
    expect(why()).toBe('turn')
  })
})

describe('what a waiting switch says it waits for', () => {
  it('the tasks by number, as they change', async () => {
    await listing()
    await pickAndWait()
    expect(why()).toBe(5)
    hook('Stop', { background_tasks: TASKS.slice(0, 2) }); screen = box([], [counting(2)]); print()
    await flush(6000)
    expect(why()).toBe(2)
  })

  it('a turn, then an open question', async () => {
    hook('UserPromptSubmit'); print(); screen = S.BUSY; print(); await flush(1000)
    await pickAndWait()
    expect(why()).toBe('turn')
    useSessionStore.getState().updateSession('far', { openQuestion: true })
    await flush(3000)
    expect(why()).toBe('question')
    useSessionStore.getState().updateSession('far', { openQuestion: false })
    hook('Stop', { background_tasks: [] }); screen = box([], [MODE]); print()
    await flush(12_000)
    switched()
  })

  it.each<[string, () => void, () => void]>([
    ['a link that is off', () => useTabLinkStore.setState({ links: { far: 'off' } } as never), () => useTabLinkStore.setState({ links: {} } as never)],
    ['a connection that ended', () => useSessionStore.getState().updateSession('far', { ptyExited: true }), () => useSessionStore.getState().updateSession('far', { ptyExited: false })],
    ['a machine that is not reached', () => useReachStore.setState({ view: { ...EMPTY_REACH_VIEW, waiting: ['far'] } }), () => useReachStore.setState({ view: EMPTY_REACH_VIEW })],
  ])('no connection with %s, and the switch waits until it is back', async (_name, lose, back) => {
    await listing()
    await pickAndWait()
    await act(async () => { lose() })
    hook('Stop', { background_tasks: [] }); screen = box([], [MODE])
    await flush(20_000)
    expect(account()).toBe('p1')
    expect(why()).toBe('link')
    await act(async () => { back() })
    print()
    await flush(20_000)
    switched()
  })

  it('a switch whose conversation was answered goes while another tab\'s question is up', async () => {
    await listing()
    await pickAndWait()
    await askOfAnother()
    hook('Stop', { background_tasks: [] }); screen = box([], [MODE]); print()
    await flush(20_000)
    expect(account()).toBe('p2')
    expect(useSwitchChoiceStore.getState().request?.sessionId).toBe('another')
  })

  it('one that would still ask waits for that question, and says it is another session\'s switch', async () => {
    await listing()
    await askOfAnother()
    await act(async () => { switchTo('far', 'p2') }); await flush()
    expect(useSwitchChoiceStore.getState().work).toBeNull()
    hook('Stop', { background_tasks: [] }); screen = box([], [MODE]); print()
    await flush(20_000)
    expect(account()).toBe('p1')
    expect(why()).toBe('switch')
    expect(useSwitchChoiceStore.getState().request?.sessionId).toBe('another')
    await act(async () => { useSwitchChoiceStore.getState().clear() })
    await flush(3000)
    expect(useSwitchChoiceStore.getState().request?.sessionId).toBe('far')
    await act(async () => { sw.answerSwitchChoice('carry') }); await flush()
    switched()
  })
})

describe('Switch now of a switch that waits', () => {
  it('runs it once, with the answer already given, and nothing is asked', async () => {
    await listing()
    await pickAndWait()
    await act(async () => { sw.goWaitingSwitch('far') }); await flush()
    switched()
    expect(kill).toHaveBeenCalledTimes(1)
    await act(async () => { sw.goWaitingSwitch('far') })
    hook('Stop', { background_tasks: [] }); screen = box([], [MODE]); print()
    await flush(30_000)
    expect(kill).toHaveBeenCalledTimes(1)
    expect(useSwitchChoiceStore.getState().request).toBeNull()
  })

  it('does nothing where no switch waits', async () => {
    await listing()
    await act(async () => { sw.goWaitingSwitch('far') }); await flush()
    expect(kill).not.toHaveBeenCalled()
    expect(account()).toBe('p1')
  })

  it('does nothing once the tab is closed', async () => {
    await listing()
    await pickAndWait()
    await act(async () => { useSessionStore.getState().removeSession('far') })
    await act(async () => { sw.goWaitingSwitch('far') }); await flush()
    expect(kill).not.toHaveBeenCalled()
    expect(waiting()).toBeUndefined()
  })

  it('runs the newest pick of the tab, never the one it took the place of', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true, accountEmail: '' }, { id: 'p2', name: 'Two', accountEmail: '' }, { id: 'p3', name: 'Three', accountEmail: '' }] } as never)
    await listing()
    await pickAndWait()
    await act(async () => { switchTo('far', 'p3') }); await flush()
    await act(async () => { sw.answerSwitchWork('wait', true) })
    await act(async () => { sw.goWaitingSwitch('far') }); await flush()
    expect(account()).toBe('p3')
    await flush(30_000)
    expect(account()).toBe('p3')
    expect(kill).toHaveBeenCalledTimes(1)
  })
})

describe('the question a switch asks after the account ran out', () => {
  const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  const chosen = () => ['wait', 'now'].filter((w) => byTest(`switch-when-${w}`)?.getAttribute('aria-checked') === 'true')
  const keysOn = () => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid')
  const press = async (id: string) => { vi.setSystemTime(Date.now() + 500); await act(async () => { byTest(id)!.click() }); await flush() }
  const ranOut = () => useSwitchChoiceStore.getState().work?.ranOut
  /** What the question says of the work. */
  const line = () => byTest('switch-ask-work-line')?.textContent

  /** The tab's switch and the window's list, as the app mounts them, and another account picked. */
  async function ask(): Promise<void> {
    await act(async () => { root.render([createElement(Driver, { key: 'd' }), createElement(SwitchAccountTabHost, { key: 'h', sessionId: 'far', shown: true }), createElement(SwitchMenuHost, { key: 'l', notice: null })]) })
    await act(async () => { switchTo('far', 'p2') }); await flush()
    expect(byTest('switch-ask')).not.toBeNull()
  }
  afterEach(() => { useSwitchMenuStore.getState().close() })

  it('comes with Switch now chosen, and Carry conversation goes at once', async () => {
    await limited(box([], [counting(5)]))
    await ask()
    expect(ranOut()).toBe(true)
    expect(line()).toBe('Limit reached')
    expect(chosen()).toEqual(['now'])
    expect(keysOn()).toBe('switch-ask-carry')
    // The tick of a choice has the colour of its words, red or not.
    for (const w of ['wait', 'now']) {
      const tick = byTest(`switch-when-${w}`)!.querySelector<SVGElement>('svg')!
      expect([tick.getAttribute('stroke'), tick.style.color], w).toEqual(['currentColor', ''])
    }
    await press('switch-ask-carry')
    switched()
  })

  it('a press on Wait for it is kept', async () => {
    await limited(box([], [counting(5)]))
    await ask()
    await press('switch-when-wait')
    await flush(10_000)
    expect(chosen()).toEqual(['wait'])
    await press('switch-ask-carry')
    expect(waiting()).toBe('p2')
    expect(account()).toBe('p1')
  })

  it('has its keys on Switch now where it asks about the work alone', async () => {
    useSessionStore.setState((st) => ({ sessions: st.sessions.map((x) => ({ ...x, sessionType: 'local', sshConfig: undefined })) }) as never)
    await limited(box([], [counting(5)]))
    await ask()
    expect(byTest('switch-when')).toBeNull()
    expect(keysOn()).toBe('switch-ask-now')
  })

  /** What the card says the question runs. */
  const chip = () => byTest('switch-ask-work-tasks')?.textContent
  const WITH_A_SHELL = [...TASKS, { id: 's1', type: 'shell' }]

  it('reads what runs again while it stands: once the agents are counted as stopped it says one, with Wait for it', async () => {
    await limited(box([], [counting(6)]), 'rate_limit', WITH_A_SHELL)
    await ask()
    expect([chip(), line(), chosen()]).toEqual(['6 background tasks', 'Limit reached', ['now']])
    await flush(90_000)
    expect([chip(), line(), chosen()]).toEqual(['1 background task', 'Work is still running', ['wait']])
    await press('switch-ask-carry')
    expect(waiting()).toBe('p2')
    expect(account()).toBe('p1')
    expect(kill).not.toHaveBeenCalled()
  })

  it('keeps a press on Switch now over that', async () => {
    await limited(box([], [counting(6)]), 'rate_limit', WITH_A_SHELL)
    await ask()
    await press('switch-when-now')
    await flush(90_000)
    expect([chip(), chosen()]).toEqual(['1 background task', ['now']])
  })

  it('where it asks about the work alone, its keys go to Wait for it with it', async () => {
    useSessionStore.setState((st) => ({ sessions: st.sessions.map((x) => ({ ...x, sessionType: 'local', sshConfig: undefined })) }) as never)
    await limited(box([], [counting(6)]), 'rate_limit', WITH_A_SHELL)
    await ask()
    expect(keysOn()).toBe('switch-ask-now')
    await flush(90_000)
    expect([chip(), keysOn()]).toEqual(['1 background task', 'switch-ask-wait'])
  })

  it('says what a new question would: an open question left alone, then a turn that runs', async () => {
    const asks = (open: boolean) => { useSessionStore.getState().updateSession('far', { openQuestion: open }) }
    await limited(box([], [counting(5)]))
    asks(true)
    await ask()
    expect([chip(), line()]).toEqual(['5 background tasks', 'Limit reached'])
    await flush(90_000)
    expect(chip()).toBeUndefined()
    expect(line()).toBe('A question is open')
    asks(false); hook('UserPromptSubmit'); screen = S.BUSY; print(); await flush(4000)
    expect(line()).toBe('Work is still running')
  })

  it('with only a question open and no limit, says a turn runs once it is answered', async () => {
    hook('UserPromptSubmit'); print(); await flush(1000); screen = box([], [MODE]); print(); await flush(1000)
    useSessionStore.getState().updateSession('far', { openQuestion: true })
    await ask()
    expect(line()).toBe('A question is open')
    useSessionStore.getState().updateSession('far', { openQuestion: false }); screen = S.BUSY; print(); await flush(4000)
    expect(line()).toBe('Work is still running')
  })

  it('with only a question open, goes on saying so while its machine is not reached', async () => {
    hook('UserPromptSubmit'); print(); await flush(1000); screen = box([], [MODE]); hook('Stop', { background_tasks: [] }); print(); await flush(75_000)
    useSessionStore.getState().updateSession('far', { openQuestion: true })
    await ask()
    useTabLinkStore.setState({ links: { far: 'attaching' } } as never); await flush(3000)
    useSessionStore.getState().updateSession('far', { openQuestion: false }); await flush(6000)
    expect(line()).toBe('A question is open')
  })

  it('offers Wait for it where only a shell is left', async () => {
    await limited(box([], [counting(1)]), 'rate_limit', [{ id: 's1', type: 'shell' }])
    await ask()
    expect(ranOut()).toBeUndefined()
    expect(line()).toBe('Work is still running')
    expect(chosen()).toEqual(['wait'])
  })

  it('offers Wait for it after an end that is not the account running out', async () => {
    await limited(box([], [counting(5)]), 'server_error')
    await ask()
    expect(ranOut()).toBeUndefined()
    expect(line()).toBe('Work is still running')
    expect(chosen()).toEqual(['wait'])
  })

  it('offers Wait for it again once a new turn starts while it stands', async () => {
    await limited(box([], [counting(5)]))
    await ask()
    expect(chosen()).toEqual(['now'])
    expect(line()).toBe('Limit reached')
    hook('UserPromptSubmit'); print(); await flush(4000)
    expect(ranOut()).toBeUndefined()
    expect(line()).toBe('Work is still running')
    expect(chosen()).toEqual(['wait'])
  })
})
