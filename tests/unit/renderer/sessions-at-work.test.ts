// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane MACU42, PR 2, #787; the main session's ruling of 21 Dec 2026): a page an agent opened holds
 * Vision's browser while the session that opened it is AT WORK, meaning the app shows that session working, read from
 * the same status the session list uses, local and remote alike. That status lives in the window (the card's working
 * mark: output moving or sub-flows running, not asleep, not asking for you, and no alert or end ranked above it), so
 * the window tells main which sessions it draws working, and main keeps the browser for a page one of them holds
 * (src/main/vision-switch.ts noteVisionSessionsAtWork).
 *
 * What this holds:
 *  - the card and the list told to main read ONE rule (cardWorking in components/sidebar/cardState.ts);
 *  - which sessions the list draws working, a session on another machine (SSH, SSH Persistent, through the session
 *    helper) exactly as one on this computer;
 *  - the window sends the list when it changes, and only then, through the vision bridge.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Session } from '../../../src/renderer/stores/sessionStore'

const { cardWorking, cardStateOf } = await import('../../../src/renderer/components/sidebar/cardState')
const { sessionsAtWorkOf, setupSessionsAtWorkPush, teardownSessionsAtWorkPush } = await import('../../../src/renderer/lib/sessionsAtWork')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')

const NOW = 1_000_000
const tab = (id: string, more: Partial<Session> = {}): Session => ({ id, status: 'idle', ...more } as Session)
const reads = (moving: string[] = [], more: { silentSince?: Record<string, number>; dismissedAt?: Record<string, number> } = {}) => ({
  moving: new Set(moving),
  silentSince: more.silentSince ?? {},
  dismissedAt: more.dismissedAt ?? {},
})

describe('one rule for the card\'s working mark', () => {
  it.each([
    [{ agent: true, outputMoving: true, asleep: false, needsAttention: false }, true],
    [{ agent: true, outputMoving: false, asleep: false, needsAttention: false }, false],
    [{ agent: true, outputMoving: true, asleep: true, needsAttention: false }, false],
    [{ agent: true, outputMoving: true, asleep: false, needsAttention: true }, false],
    [{ agent: false, outputMoving: true, asleep: false, needsAttention: false }, false],
  ])('%j reads %s', (input, working) => {
    expect(cardWorking(input)).toBe(working)
  })
})

describe('the sessions the list draws working', () => {
  it('a session whose output moves is at work; one that is still is not', () => {
    expect(sessionsAtWorkOf([tab('a'), tab('b')], reads(['a']), NOW)).toEqual(['a'])
  })

  it.each([
    ['plain SSH', { sessionType: 'ssh' }],
    ['SSH Persistent (tmux)', { sessionType: 'ssh', sshTmuxPersistent: true }],
    ['through the session helper', { sessionType: 'ssh', remoteVia: 'helper' }],
  ] as const)('a session on another machine (%s) reads exactly as one on this computer', (_how, remote) => {
    const local = tab('here')
    const away = tab('away', remote as Partial<Session>)
    expect(sessionsAtWorkOf([local, away], reads(['here', 'away']), NOW)).toEqual(['here', 'away'])
    expect(sessionsAtWorkOf([local, away], reads([]), NOW)).toEqual([])
    // And each reads what its card would: the state the list ranks for it is working.
    expect(cardStateOf(away, { needsAttention: false, working: true, asleep: false })).toBe(cardStateOf(local, { needsAttention: false, working: true, asleep: false }))
  })

  it('a session asking for you (needs you) is waiting, not at work, even while its output moves', () => {
    expect(sessionsAtWorkOf([tab('a', { needsAttention: true })], reads(['a']), NOW)).toEqual([])
  })

  it('a session asleep (the Watchdog\'s silence) is not at work, even with sub-flows flagged moving', () => {
    expect(sessionsAtWorkOf([tab('a')], reads(['a'], { silentSince: { a: NOW - 200_000 } }), NOW)).toEqual([])
  })

  it.each([
    ['ended', { ptyExited: true }],
    ['in error', { status: 'error' }],
    ['disconnected', { status: 'disconnected' }],
    ['given up by the Watchdog', { watchdog: { gaveUp: true, status: 'gave-up' } }],
  ] as const)('a session %s is not at work: the list ranks that above working', (_what, more) => {
    expect(sessionsAtWorkOf([tab('a', more as unknown as Partial<Session>)], reads(['a']), NOW)).toEqual([])
  })

  it('a Terminal only tab is no agent: its output is not work', () => {
    expect(sessionsAtWorkOf([tab('a', { shellOnly: true })], reads(['a']), NOW)).toEqual([])
  })
})

describe('the window tells main when the list changes', () => {
  const sent: string[][] = []
  const sessionsAtWork = vi.fn((ids: string[]) => { sent.push([...ids]) })

  beforeEach(() => {
    sent.length = 0
    sessionsAtWork.mockClear()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { vision: { sessionsAtWork } }
    useSessionStore.setState({ sessions: [tab('a'), tab('b', { sessionType: 'ssh', remoteVia: 'helper' })] as Session[] })
    useActiveStore.setState({ activeIds: new Set<string>(), running: {} })
    useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {} })
  })

  afterEach(() => {
    teardownSessionsAtWorkPush()
  })

  it('sends the list at its start, then each time it changes, and never the same list twice', () => {
    setupSessionsAtWorkPush()
    expect(sent).toEqual([[]])
    useActiveStore.setState({ activeIds: new Set(['b']) })
    expect(sent).toEqual([[], ['b']])
    // A change of the stores that changes no session's working sends nothing.
    useSessionStore.setState({ sessions: [tab('a', { contextPercent: 12 }), tab('b', { sessionType: 'ssh', remoteVia: 'helper' })] as Session[] })
    useActiveStore.setState({ activeIds: new Set(['b']) })
    expect(sent).toHaveLength(2)
    // What a session runs counts as the card counts it.
    useActiveStore.setState({ running: { a: { agents: 0, shells: 1, watchers: 0 } } })
    expect(sent[sent.length - 1].sort()).toEqual(['a', 'b'])
    // Asking for you takes it off.
    useSessionStore.setState({ sessions: [tab('a', { needsAttention: true }), tab('b', { sessionType: 'ssh', remoteVia: 'helper' })] as Session[] })
    expect(sent[sent.length - 1]).toEqual(['b'])
    useActiveStore.setState({ activeIds: new Set<string>(), running: {} })
    expect(sent[sent.length - 1]).toEqual([])
  })

  it('a second setup is the first one (StrictMode), and a window with no bridge sends nothing and throws nothing', () => {
    setupSessionsAtWorkPush()
    setupSessionsAtWorkPush()
    useActiveStore.setState({ activeIds: new Set(['a']) })
    expect(sent).toEqual([[], ['a']])
    teardownSessionsAtWorkPush()
    ;(window as unknown as { electronAPI: unknown }).electronAPI = {}
    expect(() => setupSessionsAtWorkPush()).not.toThrow()
  })
})
