/**
 * 2.1.3-beta.24 (the owner, 1 Dec 2026: "Yes they should have resumed not
 * crashed."): a tab whose held terminal could not be attached again starts
 * again on its own, through its own Restart, instead of staying ended
 * (utils/heldTerminalLost.ts). Main says so on one channel with the
 * terminal's id just before its exit; one listener decides at once, and the
 * terminal's view reads what was decided at its exit (takeLostExit):
 *
 * - a Claude Code tab resumes its own conversation, read by its own id, and
 *   passed as the start's `resume` exactly as a restored tab carries it
 *   (resumeUuid/resumeCwd on its record, TerminalView startSpawn); never
 *   another tab's;
 * - with none known, it opens the resume picker, as a restore with none does;
 * - a Codex tab restarts as its own Restart does (main resumes the
 *   conversation it keeps, if it keeps one), with no picker;
 * - a plain terminal starts again in its folder;
 * - a tab is one thing (the review): a partner terminal lost alone starts
 *   again by its own view (the session's view is not mounted again), and a
 *   session terminal lost alone by its own view too (the recheck: the
 *   partner's view, and which tab is in front, stay as they are); a
 *   session lost with its partner starts both with one Restart, in either
 *   order of the two losses, and never starts the session without its
 *   conversation;
 * - exactly one start, and at most one a minute per terminal: a second loss
 *   within a minute leaves it ended, saying so, in the terminal and as the
 *   hover of the tab's Disconnected toast;
 * - a start that worked says nothing (lane L15, second review round; the
 *   owner's rule): no note is kept for the new view.
 *
 * The real stores, spawn tracker and Restart; main's IPC is a stub.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const kill = vi.fn()
const getResumeTarget = vi.fn(async (_id: string): Promise<{ uuid: string; cwd: string } | null> => null)
vi.stubGlobal('window', { electronAPI: { pty: { kill, write: vi.fn() }, logsdb: { getResumeTarget } } })

// As the app does at its load: what a Restart opens is said by the tab's package.
;(await import('../../../src/renderer/providers')).composeRendererProviders()
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { markSpawned, hasSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
const lost = await import('../../../src/renderer/utils/heldTerminalLost')
const { heldTerminalLost, listenForLostTerminals, takeLostExit, forgetLostExit, LOST_AGAIN_NOTES, RESTART_GAP_MS, _resetLostTerminalsForTest } = lost

const A_UUID = '11111111-2222-4333-8444-555555555555'
const B_UUID = '66666666-7777-4888-9999-aaaaaaaaaaaa'
const targets: Record<string, { uuid: string; cwd: string }> = {
  'tab-a': { uuid: A_UUID, cwd: '/work/a' },
  'tab-b': { uuid: B_UUID, cwd: '/work/b' },
}

const tab = (id: string, over: Record<string, unknown> = {}) => ({
  id, configId: `cfg-${id}`, label: id, workingDirectory: '/work', color: '#fff', status: 'working', createdAt: 1, sessionType: 'local', provider: 'claude', ...over,
}) as never

/** A loss within the minute: nothing starts, and the
 *  toast's hover and the line in the terminal say the same words, the line
 *  in brackets. */
const notRestarted = (note: string) => ({ restarting: false, line: `[${note}]`, note })

/** Lets a start that waits for the tab's conversation run. */
const settle = () => new Promise((r) => setTimeout(r, 0))

const session = (id: string) => useSessionStore.getState().getSession(id)
const createdAt = (id: string) => (session(id) as { createdAt: number } | undefined)?.createdAt

/** The conversation read held until the test answers it. */
function heldTargets(): { answer: () => void } {
  const waiting: Array<() => void> = []
  getResumeTarget.mockImplementation((id: string) => new Promise((r) => { waiting.push(() => r(targets[id] ?? null)) }))
  return { answer: () => { for (const w of waiting.splice(0)) w() } }
}

beforeEach(() => {
  _resetLostTerminalsForTest()
  for (const id of ['tab-a', 'tab-a-partner', 'tab-a-partner-here', 'tab-b', 'tab-c', 'tab-t']) clearSpawned(id)
  kill.mockClear()
  getResumeTarget.mockReset()
  getResumeTarget.mockImplementation(async (id: string) => targets[id] ?? null)
  useSessionStore.setState({ sessions: [tab('tab-a'), tab('tab-b')], activeSessionId: 'tab-a' })
})

describe('one listener hears every lost terminal', () => {
  it('is set up once, whatever number of views ask, and a notice it hears decides at once', () => {
    let heard: ((id: string) => void) | undefined
    const pty = { onHeldTerminalLost: vi.fn((cb: (id: string) => void) => { heard = cb; return () => {} }) }
    listenForLostTerminals(pty)
    listenForLostTerminals(pty)
    expect(pty.onHeldTerminalLost).toHaveBeenCalledTimes(1)
    heard!('tab-a')
    expect(takeLostExit('tab-a')).toEqual({ restarting: true })
  })

  it('a preload without the channel (an older one) sets nothing up, and a later one still can', () => {
    listenForLostTerminals({} as never)
    const pty = { onHeldTerminalLost: vi.fn(() => () => {}) }
    listenForLostTerminals(pty)
    expect(pty.onHeldTerminalLost).toHaveBeenCalledTimes(1)
  })
})

describe('a Claude Code tab whose held terminal was lost', () => {
  it('starts again once, through its Restart, on its own conversation and never the other tab\'s; its exit reads as restarting, once', async () => {
    markSpawned('tab-a')
    const before = createdAt('tab-a')
    heldTerminalLost('tab-a')
    expect(takeLostExit('tab-a')).toEqual({ restarting: true })
    expect(takeLostExit('tab-a')).toBeUndefined()
    await settle()
    expect(getResumeTarget.mock.calls).toEqual([['tab-a']])
    // The restore's own fields, which the next spawn passes as `resume`.
    expect(session('tab-a')).toMatchObject({ resumeUuid: A_UUID, resumeCwd: '/work/a', status: 'idle' })
    // Its own view mounted again (no partner was lost): the tab stays as it is.
    expect(createdAt('tab-a')).toBe(before)
    expect(session('tab-a')).toMatchObject({ sessionGeneration: 1 })
    expect(session('tab-b')).not.toHaveProperty('resumeUuid')
    // Its own Restart: its process ended as a Restart's, the tracker cleared
    // by that kill so the remounted view starts it, and no picker over the resume.
    expect(kill.mock.calls).toEqual([['tab-a', 'restart']])
    expect(hasSpawned('tab-a')).toBe(false)
    expect(shouldUseResumePicker('tab-a')).toBe(false)
  })

  it('nothing clears its spawn tracker before its Restart\'s own kill, so a view mounted meanwhile adopts instead of starting a second time', async () => {
    const read = heldTargets()
    markSpawned('tab-a')
    heldTerminalLost('tab-a')
    await settle()
    expect(hasSpawned('tab-a')).toBe(true)
    expect(kill).not.toHaveBeenCalled()
    read.answer()
    await settle()
    expect(kill.mock.calls).toEqual([['tab-a', 'restart']])
    expect(hasSpawned('tab-a')).toBe(false)
  })

  it('with no conversation known, opens the resume picker, as a restore with none does', async () => {
    getResumeTarget.mockImplementation(async () => null)
    heldTerminalLost('tab-a')
    await settle()
    expect(session('tab-a')).not.toHaveProperty('resumeUuid')
    expect(shouldUseResumePicker('tab-a')).toBe(true)
  })

  it('a partner terminal that still runs is left running, and its view is not mounted again (the recheck): only the session\'s own view is, and the tab in front stays in front', async () => {
    markSpawned('tab-a-partner')
    useSessionStore.setState({ activeSessionId: 'tab-b' })
    const before = createdAt('tab-a')
    heldTerminalLost('tab-a')
    await settle()
    expect(kill.mock.calls).toEqual([['tab-a', 'restart']])
    expect(hasSpawned('tab-a-partner')).toBe(true)
    // The tab's key and the partner's (createdAt, partnerGeneration) stay; the
    // session's own key moves (tests/unit/renderer/held-terminal-lost-tab-views.test.tsx
    // renders it).
    expect(createdAt('tab-a')).toBe(before)
    expect(session('tab-a')).not.toHaveProperty('partnerGeneration')
    expect(session('tab-a')).toMatchObject({ sessionGeneration: 1, resumeUuid: A_UUID, status: 'idle' })
    expect(useSessionStore.getState().activeSessionId).toBe('tab-b')
  })

  it('a tab closed while its conversation is read is not started, and nothing is left for a later exit', async () => {
    const read = heldTargets()
    heldTerminalLost('tab-a')
    await settle()
    useSessionStore.setState({ sessions: [tab('tab-b')], activeSessionId: 'tab-b' })
    read.answer()
    await settle()
    expect(kill).not.toHaveBeenCalled()
    expect(session('tab-a')).toBeUndefined()
    expect(takeLostExit('tab-a')).toBeUndefined()
  })

  it('a decision its exit never read (a pane not shown then) is forgotten once a start of that terminal has started a process', () => {
    heldTerminalLost('tab-a')
    forgetLostExit('tab-a')
    expect(takeLostExit('tab-a')).toBeUndefined()
  })
})

describe('never a loop: at most one start on its own a minute per terminal', () => {
  const depsAt = (clock: { now: number }, restartSession = vi.fn((_s: unknown, _o: unknown, _p: unknown) => true)) => ({
    getSession: session, resumeTarget: async (id: string) => targets[id] ?? null, restartSession, restartPartner: vi.fn(() => true), clearSpawned: vi.fn(), now: () => clock.now,
  })

  it('a second loss within a minute leaves the terminal ended, saying so; after a minute it starts again', async () => {
    const clock = { now: 1_000_000 }
    const deps = depsAt(clock)
    heldTerminalLost('tab-a', deps)
    expect(takeLostExit('tab-a')).toEqual({ restarting: true })
    await settle()
    clock.now += RESTART_GAP_MS - 1
    heldTerminalLost('tab-a', deps)
    // The toast's hover says so too, in the same words as
    // the line in the terminal (a Claude Code tab: a session).
    expect(takeLostExit('tab-a')).toEqual(notRestarted(LOST_AGAIN_NOTES.session))
    // Another tab has its own minute.
    heldTerminalLost('tab-b', deps)
    expect(takeLostExit('tab-b')).toEqual({ restarting: true })
    await settle()
    clock.now += 1
    heldTerminalLost('tab-a', deps)
    expect(takeLostExit('tab-a')).toEqual({ restarting: true })
    await settle()
    expect(deps.restartSession.mock.calls.map((c) => [(c[0] as { id: string }).id, c[1]])).toEqual([
      ['tab-a', { resumeUuid: A_UUID, resumeCwd: '/work/a' }],
      ['tab-b', { resumeUuid: B_UUID, resumeCwd: '/work/b' }],
      ['tab-a', { resumeUuid: A_UUID, resumeCwd: '/work/a' }],
    ])
  })

  it('a second loss within a minute of a Terminal only tab, of a partner terminal and of a Codex tab: each says it was not restarted and points to Restart, and the line in the terminal says the same words as the toast\'s hover', async () => {
    useSessionStore.setState({ sessions: [tab('tab-a'), tab('tab-t', { shellOnly: true }), tab('tab-c', { provider: 'codex' })], activeSessionId: 'tab-t' })
    const clock = { now: 1_000_000 }
    const deps = depsAt(clock)
    for (const id of ['tab-t', 'tab-a-partner', 'tab-c']) heldTerminalLost(id, deps)
    await settle()
    for (const id of ['tab-t', 'tab-a-partner', 'tab-c']) expect(takeLostExit(id)).toEqual({ restarting: true })
    clock.now += 1_000
    for (const id of ['tab-t', 'tab-a-partner', 'tab-c']) heldTerminalLost(id, deps)
    expect(takeLostExit('tab-t')).toEqual(notRestarted(LOST_AGAIN_NOTES.terminal))
    expect(takeLostExit('tab-a-partner')).toEqual(notRestarted(LOST_AGAIN_NOTES.terminal))
    expect(takeLostExit('tab-c')).toEqual(notRestarted(LOST_AGAIN_NOTES.session))
    expect(LOST_AGAIN_NOTES.terminal).toMatch(/^The session helper lost this terminal again/)
    expect(LOST_AGAIN_NOTES.session).toMatch(/^The session helper lost this session again/)
    for (const note of Object.values(LOST_AGAIN_NOTES)) {
      expect(note).toMatch(/not restarted/)
      expect(note).toMatch(/Use Restart to start it again\.$/)
      expect(note).not.toMatch(/started it again|restarted it/)
    }
  })

  it('a terminal with no tab left: nothing is decided and nothing starts, so its view ends as it would', async () => {
    const deps = depsAt({ now: 1 })
    heldTerminalLost('tab-gone', deps)
    heldTerminalLost('tab-gone-partner', deps)
    await settle()
    expect(takeLostExit('tab-gone')).toBeUndefined()
    expect(takeLostExit('tab-gone-partner')).toBeUndefined()
    expect(deps.restartSession).not.toHaveBeenCalled()
    expect(deps.restartPartner).not.toHaveBeenCalled()
  })

  it('a Restart that is refused leaves no decision, and clears the spawn tracker kept for it', async () => {
    const deps = depsAt({ now: 1 }, vi.fn(() => false))
    heldTerminalLost('tab-a', deps)
    await settle()
    expect(takeLostExit('tab-a')).toBeUndefined()
    expect(deps.clearSpawned.mock.calls).toEqual([['tab-a']])
  })
})

describe('a Codex tab and a plain terminal', () => {
  it('a Codex tab, which main knows no target for, restarts as its own Restart does: no picker', async () => {
    useSessionStore.setState({ sessions: [tab('tab-c', { provider: 'codex' })], activeSessionId: 'tab-c' })
    heldTerminalLost('tab-c')
    await settle()
    expect(getResumeTarget.mock.calls).toEqual([['tab-c']])
    expect(session('tab-c')).not.toHaveProperty('resumeUuid')
    expect(kill.mock.calls).toEqual([['tab-c', 'restart']])
    expect(shouldUseResumePicker('tab-c')).toBe(false)
  })

  it('a Terminal only tab starts again in its folder: nothing read, no picker', async () => {
    useSessionStore.setState({ sessions: [tab('tab-t', { shellOnly: true })], activeSessionId: 'tab-t' })
    heldTerminalLost('tab-t')
    await settle()
    expect(getResumeTarget).not.toHaveBeenCalled()
    expect(session('tab-t')).toMatchObject({ workingDirectory: '/work', shellOnly: true })
    expect(shouldUseResumePicker('tab-t')).toBe(false)
  })
})

describe('a tab is one thing: its session terminal and its partner terminal (the review)', () => {
  it('a partner terminal lost on its own starts again by its own view alone: the session\'s view is not mounted again, its tracker stays, and the partner\'s own key moves', () => {
    markSpawned('tab-a')
    markSpawned('tab-a-partner')
    const before = createdAt('tab-a')
    heldTerminalLost('tab-a-partner')
    expect(takeLostExit('tab-a-partner')).toEqual({ restarting: true })
    expect(kill.mock.calls).toEqual([['tab-a-partner', 'restart']])
    expect(hasSpawned('tab-a-partner')).toBe(false)
    expect(hasSpawned('tab-a')).toBe(true)
    expect(createdAt('tab-a')).toBe(before)
    expect(session('tab-a')).toMatchObject({ partnerGeneration: 1 })
    expect(getResumeTarget).not.toHaveBeenCalled()
  })

  it('the session lost first, then its partner before the session starts: one Restart of the tab starts both, on the session\'s own conversation, and the session never starts without it', async () => {
    const read = heldTargets()
    markSpawned('tab-a')
    markSpawned('tab-a-partner')
    const before = createdAt('tab-a')
    heldTerminalLost('tab-a')
    heldTerminalLost('tab-a-partner')
    await settle()
    // Nothing started meanwhile: no partner restart of its own, no remount.
    expect(kill).not.toHaveBeenCalled()
    expect(createdAt('tab-a')).toBe(before)
    expect(session('tab-a')).not.toHaveProperty('partnerGeneration')
    expect(hasSpawned('tab-a')).toBe(true)
    read.answer()
    await settle()
    // The one Restart: the session's process and its partner's ended as a
    // Restart's, both views mounted again by one remount.
    expect(kill.mock.calls).toEqual([['tab-a', 'restart'], ['tab-a-partner', 'restart']])
    expect(createdAt('tab-a')).not.toBe(before)
    expect(session('tab-a')).toMatchObject({ resumeUuid: A_UUID, resumeCwd: '/work/a' })
    expect(session('tab-a')).not.toHaveProperty('partnerGeneration')
    expect(session('tab-a')).not.toHaveProperty('sessionGeneration')
    expect(hasSpawned('tab-a')).toBe(false)
    expect(hasSpawned('tab-a-partner')).toBe(false)
    expect(takeLostExit('tab-a')).toEqual({ restarting: true })
    expect(takeLostExit('tab-a-partner')).toEqual({ restarting: true })
  })

  it('the partner lost first, then the session: the partner starts by its own view at once, the session\'s view was not mounted again so it hears its own loss, and the session starts on its own conversation leaving the new partner running', async () => {
    markSpawned('tab-a')
    markSpawned('tab-a-partner')
    const before = createdAt('tab-a')
    heldTerminalLost('tab-a-partner')
    expect(createdAt('tab-a')).toBe(before)
    expect(session('tab-a')).toMatchObject({ partnerGeneration: 1 })
    // The partner's new view starts it.
    markSpawned('tab-a-partner')
    heldTerminalLost('tab-a')
    expect(takeLostExit('tab-a')).toEqual({ restarting: true })
    await settle()
    expect(kill.mock.calls).toEqual([['tab-a-partner', 'restart'], ['tab-a', 'restart']])
    // Only the session's own view mounted again: the new partner's view stays.
    expect(session('tab-a')).toMatchObject({ resumeUuid: A_UUID, resumeCwd: '/work/a', partnerGeneration: 1, sessionGeneration: 1 })
    expect(createdAt('tab-a')).toBe(before)
    expect(hasSpawned('tab-a-partner')).toBe(true)
  })

  it('a session Restart that is refused while its partner was lost with it: the partner starts by its own view instead', async () => {
    markSpawned('tab-a')
    markSpawned('tab-a-partner')
    const read = heldTargets()
    const restartPartner = vi.fn((_s: { id: string }) => true)
    const deps = { getSession: session, resumeTarget: (id: string) => getResumeTarget(id), restartSession: vi.fn(() => false), restartPartner, clearSpawned: vi.fn(), now: () => 1 }
    heldTerminalLost('tab-a', deps)
    heldTerminalLost('tab-a-partner', deps)
    expect(restartPartner).not.toHaveBeenCalled()
    read.answer()
    await settle()
    expect(restartPartner.mock.calls.map((c) => c[0].id)).toEqual(['tab-a'])
    expect(takeLostExit('tab-a-partner')).toEqual({ restarting: true })
  })
})

/**
 * Command buttons v1 (ADR-040): a tab on another machine has a second partner,
 * on this computer (`<id>-partner-here`). A lost terminal starts the right one
 * again: that partner by its own place, never its machine's.
 */
describe('this computer\'s partner of a tab on another machine', () => {
  const depsWith = (restartSession = vi.fn((_s: unknown, _o: unknown, _p: unknown) => true)) => {
    const restartPartner = vi.fn((_s: { id: string }, _place: unknown) => true)
    return { getSession: session, resumeTarget: (id: string) => getResumeTarget(id), restartSession, restartPartner, clearSpawned: vi.fn(), now: () => 1 }
  }

  it('lost alone: it starts again by its own place, and the session and its machine\'s partner are left alone', async () => {
    const deps = depsWith()
    heldTerminalLost('tab-a-partner-here', deps)
    await settle()
    expect(deps.restartPartner.mock.calls.map((c) => [c[0].id, c[1]])).toEqual([['tab-a', 'here']])
    expect(deps.restartSession).not.toHaveBeenCalled()
    expect(takeLostExit('tab-a-partner-here')).toEqual({ restarting: true })
  })

  it('lost while its session starts again: the session keeps its machine\'s partner running, and this one starts after it, alone', async () => {
    const read = heldTargets()
    const deps = depsWith()
    heldTerminalLost('tab-a', deps)
    heldTerminalLost('tab-a-partner-here', deps)
    expect(deps.restartPartner).not.toHaveBeenCalled()
    read.answer()
    await settle()
    expect(deps.restartSession.mock.calls.map((c) => c[2])).toEqual([{ pickConversation: false, keepPartner: true }])
    expect(deps.restartPartner.mock.calls.map((c) => [c[0].id, c[1]])).toEqual([['tab-a', 'here']])
  })

  // A session on another machine has two partners, and its start waits for no
  // conversation to be read (only a tab on this computer does), so a partner lost
  // along with it is never "pending" with it: the session starts at once, keeping
  // both partners, and each partner that is lost starts alone. This computer's
  // shell that runs is never ended for the sake of the machine's (a review of
  // the first build asked; it holds, and these pin it).
  const FAR = { sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '/srv' } }

  it('on a session on another machine, the session starts at once keeping both partners, and the machine\'s partner lost with it starts alone after it, as this computer\'s does', async () => {
    useSessionStore.setState({ sessions: [tab('tab-a', FAR), tab('tab-b')], activeSessionId: 'tab-a' })
    const read = heldTargets()
    const deps = depsWith()
    heldTerminalLost('tab-a', deps)
    heldTerminalLost('tab-a-partner', deps)
    heldTerminalLost('tab-a-partner-here', deps)
    read.answer()
    await settle()
    expect(deps.restartSession.mock.calls.map((c) => (c[2] as { keepPartner: boolean }).keepPartner)).toEqual([true])
    expect(deps.restartPartner.mock.calls.map((c) => [c[0].id, c[1]])).toEqual([['tab-a', 'session'], ['tab-a', 'here']])
  })

  it('on a session on this computer the partner lost with it is still started by the one Restart of the tab', async () => {
    const read = heldTargets()
    const deps = depsWith()
    heldTerminalLost('tab-a', deps)
    heldTerminalLost('tab-a-partner', deps)
    read.answer()
    await settle()
    expect(deps.restartSession.mock.calls.map((c) => (c[2] as { keepPartner: boolean }).keepPartner)).toEqual([false])
    expect(deps.restartPartner).not.toHaveBeenCalled()
  })

  it('the real stores: this computer\'s partner that runs is never ended nor mounted again, whichever of the others were lost; the machine\'s partner starts by its own count', async () => {
    useSessionStore.setState({ sessions: [tab('tab-a', FAR), tab('tab-b')], activeSessionId: 'tab-a' })
    const read = heldTargets()
    markSpawned('tab-a')
    markSpawned('tab-a-partner')
    markSpawned('tab-a-partner-here')
    const before = createdAt('tab-a')
    heldTerminalLost('tab-a')
    heldTerminalLost('tab-a-partner')
    read.answer()
    await settle()
    // The session's terminal and the machine's partner are ended as a Restart's; this computer's is not.
    expect(kill.mock.calls).toEqual([['tab-a', 'restart'], ['tab-a-partner', 'restart']])
    expect(hasSpawned('tab-a-partner-here')).toBe(true)
    // Its view is not mounted again: the tab's key and its own count did not move.
    expect(createdAt('tab-a')).toBe(before)
    expect(session('tab-a')).not.toHaveProperty('herePartnerGeneration')
    // The machine's partner starts by its own count; the session's view by its own.
    expect(session('tab-a')).toMatchObject({ partnerGeneration: 1, sessionGeneration: 1 })
    expect(takeLostExit('tab-a-partner')).toEqual({ restarting: true })
  })

  it('a refused session Restart while both partners were lost with it: each starts by its own view instead', async () => {
    const read = heldTargets()
    const deps = depsWith(vi.fn(() => false))
    heldTerminalLost('tab-a', deps)
    heldTerminalLost('tab-a-partner', deps)
    heldTerminalLost('tab-a-partner-here', deps)
    read.answer()
    await settle()
    expect(deps.restartPartner.mock.calls.map((c) => [c[0].id, c[1]])).toEqual([['tab-a', 'session'], ['tab-a', 'here']])
  })
})

describe('a terminal that started again says nothing (lane L15, second review round; the owner\'s rule)', () => {
  it('no sentence of a start that worked is kept for the new view: the module gives only the words of a second loss', () => {
    // The app's words for a terminal started again on its own were sentences
    // ("The session helper lost this session, so the app restarted it and
    // resumed its conversation."). A restart or resume that worked says
    // nothing: the tab's Restart reads Restarting while it runs.
    expect(lost).not.toHaveProperty('takeLostTerminalNote')
    expect(lost).not.toHaveProperty('LOST_TERMINAL_NOTES')
    expect(Object.keys(lost).filter((k) => /NOTE/.test(k))).toEqual(['LOST_AGAIN_NOTES'])
  })

  it('a second loss within the minute is what is said: one sentence each, the toast\'s hover and the terminal\'s last line', () => {
    expect(Object.keys(LOST_AGAIN_NOTES).sort()).toEqual(['session', 'terminal'])
    for (const note of Object.values(LOST_AGAIN_NOTES)) expect(note).toMatch(/^The session helper lost this (session|terminal) again within a minute, so it was not restarted[.]/)
  })
})
