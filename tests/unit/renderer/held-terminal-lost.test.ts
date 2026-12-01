/**
 * aicc_planning#473 (the owner, 1 Dec 2026: "Yes they should have resumed not
 * crashed."): a tab whose held terminal found its holder gone when it went to
 * attach again starts again on its own, through its own Restart, instead of
 * staying ended (utils/heldTerminalLost.ts):
 *
 * - a Claude Code tab resumes its own conversation, read by its own id, and
 *   passed as the start's `resume` exactly as a restored tab carries it
 *   (resumeUuid/resumeCwd on its record, TerminalView startSpawn); never
 *   another tab's;
 * - with none known, it opens the resume picker, as a restore with none does;
 * - a Codex tab restarts as its own Restart does (main resumes the
 *   conversation it keeps), with no picker and nothing read;
 * - a plain terminal starts again in its folder, and a partner terminal
 *   restarts its partner only;
 * - exactly one start, and at most one a minute per tab: a second loss
 *   within a minute leaves the tab ended, saying so;
 * - the new view shows one line, once.
 *
 * The real stores, spawn tracker and Restart; main's IPC is a stub.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const kill = vi.fn()
const getResumeTarget = vi.fn(async (_id: string): Promise<{ uuid: string; cwd: string } | null> => null)
vi.stubGlobal('window', { electronAPI: { pty: { kill, write: vi.fn() }, logsdb: { getResumeTarget } } })

const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { markSpawned, hasSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
const lost = await import('../../../src/renderer/utils/heldTerminalLost')
const { startAgainAfterLostTerminal, takeLostTerminalStartLine, LOST_TERMINAL_LINES, RESTART_GAP_MS, _resetLostTerminalsForTest } = lost

const A_UUID = '11111111-2222-4333-8444-555555555555'
const B_UUID = '66666666-7777-4888-9999-aaaaaaaaaaaa'
const targets: Record<string, { uuid: string; cwd: string }> = {
  'tab-a': { uuid: A_UUID, cwd: '/work/a' },
  'tab-b': { uuid: B_UUID, cwd: '/work/b' },
}

const tab = (id: string, over: Record<string, unknown> = {}) => ({
  id, configId: `cfg-${id}`, label: id, workingDirectory: '/work', color: '#fff', status: 'working', createdAt: 1, sessionType: 'local', provider: 'claude', ...over,
}) as never

/** Lets the start that follows the exit run. */
const settle = () => new Promise((r) => setTimeout(r, 0))

const session = (id: string) => useSessionStore.getState().getSession(id)

beforeEach(() => {
  _resetLostTerminalsForTest()
  for (const id of ['tab-a', 'tab-a-partner', 'tab-b', 'tab-c', 'tab-t']) clearSpawned(id)
  kill.mockClear()
  getResumeTarget.mockReset()
  getResumeTarget.mockImplementation(async (id: string) => targets[id] ?? null)
  useSessionStore.setState({ sessions: [tab('tab-a'), tab('tab-b')], activeSessionId: 'tab-a' })
})

describe('a Claude Code tab whose held terminal was lost', () => {
  it('starts again once, through its Restart, on its own conversation and never the other tab\'s, and its new view says so once', async () => {
    markSpawned('tab-a')
    const before = session('tab-a')
    expect(startAgainAfterLostTerminal('tab-a')).toEqual({ restarting: true })
    await settle()
    expect(getResumeTarget.mock.calls).toEqual([['tab-a']])
    // The restore's own fields, which the next spawn passes as `resume`.
    expect(session('tab-a')).toMatchObject({ resumeUuid: A_UUID, resumeCwd: '/work/a', status: 'idle' })
    expect((session('tab-a') as { createdAt: number }).createdAt).not.toBe((before as { createdAt: number }).createdAt)
    expect(session('tab-b')).not.toHaveProperty('resumeUuid')
    // Its own Restart: its process ended as a Restart's, the tracker cleared
    // so the remounted view starts it, and no picker over the resume.
    expect(kill.mock.calls).toEqual([['tab-a', 'restart']])
    expect(hasSpawned('tab-a')).toBe(false)
    expect(shouldUseResumePicker('tab-a')).toBe(false)
    expect(takeLostTerminalStartLine('tab-a')).toBe(LOST_TERMINAL_LINES.resumed)
    expect(takeLostTerminalStartLine('tab-a')).toBeUndefined()
    expect(takeLostTerminalStartLine('tab-b')).toBeUndefined()
  })

  it('with no conversation known, opens the resume picker, as a restore with none does', async () => {
    getResumeTarget.mockImplementation(async () => null)
    startAgainAfterLostTerminal('tab-a')
    await settle()
    expect(session('tab-a')).not.toHaveProperty('resumeUuid')
    expect(shouldUseResumePicker('tab-a')).toBe(true)
    expect(takeLostTerminalStartLine('tab-a')).toBe(LOST_TERMINAL_LINES.pick)
  })

  it('a partner terminal that still runs is left running', async () => {
    markSpawned('tab-a-partner')
    startAgainAfterLostTerminal('tab-a')
    await settle()
    expect(kill.mock.calls).toEqual([['tab-a', 'restart']])
    expect(hasSpawned('tab-a-partner')).toBe(true)
  })

  it('a tab closed while its conversation is read is not started', async () => {
    let answer: (v: { uuid: string; cwd: string }) => void = () => {}
    getResumeTarget.mockImplementation(() => new Promise((r) => { answer = r }))
    startAgainAfterLostTerminal('tab-a')
    await settle()
    useSessionStore.setState({ sessions: [tab('tab-b')], activeSessionId: 'tab-b' })
    answer(targets['tab-a'])
    await settle()
    expect(kill).not.toHaveBeenCalled()
    expect(session('tab-a')).toBeUndefined()
    expect(takeLostTerminalStartLine('tab-a')).toBeUndefined()
  })
})

describe('never a loop: at most one start on its own a minute per tab', () => {
  it('a second loss within a minute leaves the tab ended, saying so; after a minute it starts again', async () => {
    let now = 1_000_000
    const restartSession = vi.fn((_s: unknown, _o: unknown, _p: unknown) => true)
    const deps = { getSession: session, resumeTarget: async (id: string) => targets[id] ?? null, restartSession, restartPartner: vi.fn(() => true), now: () => now }
    expect(startAgainAfterLostTerminal('tab-a', deps)).toEqual({ restarting: true })
    await settle()
    now += RESTART_GAP_MS - 1
    expect(startAgainAfterLostTerminal('tab-a', deps)).toEqual({ restarting: false, line: LOST_TERMINAL_LINES.tooSoon })
    // Another tab has its own minute.
    expect(startAgainAfterLostTerminal('tab-b', deps)).toEqual({ restarting: true })
    await settle()
    now += 1
    expect(startAgainAfterLostTerminal('tab-a', deps)).toEqual({ restarting: true })
    await settle()
    expect(restartSession.mock.calls.map((c) => [(c[0] as { id: string }).id, c[1]])).toEqual([
      ['tab-a', { resumeUuid: A_UUID, resumeCwd: '/work/a' }],
      ['tab-b', { resumeUuid: B_UUID, resumeCwd: '/work/b' }],
      ['tab-a', { resumeUuid: A_UUID, resumeCwd: '/work/a' }],
    ])
  })

  it('a terminal with no tab left stays ended with its usual line, and starts nothing', async () => {
    const restartSession = vi.fn((_s: unknown, _o: unknown, _p: unknown) => true)
    const deps = { getSession: session, resumeTarget: async () => null, restartSession, restartPartner: vi.fn(() => true), now: () => 1 }
    expect(startAgainAfterLostTerminal('tab-gone', deps)).toEqual({ restarting: false, line: null })
    expect(startAgainAfterLostTerminal('tab-gone-partner', deps)).toEqual({ restarting: false, line: null })
    await settle()
    expect(restartSession).not.toHaveBeenCalled()
  })

  it('a Restart that is refused leaves no line for a later view', async () => {
    const deps = { getSession: session, resumeTarget: async (id: string) => targets[id] ?? null, restartSession: vi.fn(() => false), restartPartner: vi.fn(() => true), now: () => 1 }
    startAgainAfterLostTerminal('tab-a', deps)
    await settle()
    expect(takeLostTerminalStartLine('tab-a')).toBeUndefined()
  })
})

describe('a Codex tab, a plain terminal and a partner terminal', () => {
  it('a Codex tab, which main knows no target for, restarts as its own Restart does: no picker, its conversation resumed by main', async () => {
    useSessionStore.setState({ sessions: [tab('tab-c', { provider: 'codex' })], activeSessionId: 'tab-c' })
    startAgainAfterLostTerminal('tab-c')
    await settle()
    expect(getResumeTarget.mock.calls).toEqual([['tab-c']])
    expect(session('tab-c')).not.toHaveProperty('resumeUuid')
    expect(kill.mock.calls).toEqual([['tab-c', 'restart']])
    expect(shouldUseResumePicker('tab-c')).toBe(false)
    expect(takeLostTerminalStartLine('tab-c')).toBe(LOST_TERMINAL_LINES.resumed)
  })

  it('a Terminal only tab starts again in its folder: nothing read, no picker', async () => {
    useSessionStore.setState({ sessions: [tab('tab-t', { shellOnly: true })], activeSessionId: 'tab-t' })
    startAgainAfterLostTerminal('tab-t')
    await settle()
    expect(getResumeTarget).not.toHaveBeenCalled()
    expect(session('tab-t')).toMatchObject({ workingDirectory: '/work', shellOnly: true })
    expect(shouldUseResumePicker('tab-t')).toBe(false)
    expect(takeLostTerminalStartLine('tab-t')).toBe(LOST_TERMINAL_LINES.terminal)
  })

  it('a partner terminal restarts its partner only, and its own new view says so', async () => {
    markSpawned('tab-a')
    startAgainAfterLostTerminal('tab-a-partner')
    await settle()
    expect(kill.mock.calls).toEqual([['tab-a-partner', 'restart']])
    expect(hasSpawned('tab-a')).toBe(true)
    expect(getResumeTarget).not.toHaveBeenCalled()
    expect(takeLostTerminalStartLine('tab-a-partner')).toBe(LOST_TERMINAL_LINES.terminal)
    expect(takeLostTerminalStartLine('tab-a')).toBeUndefined()
  })
})
