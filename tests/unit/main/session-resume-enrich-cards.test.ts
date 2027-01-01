// 2.1.3-beta.42 (lane REACH41, PR 5, step 3): a left-running card carries the conversation its session was on.
//
// A card that reads Ended (the machine no longer keeps its session) is pressed to carry on its conversation in a new session. For
// that the card has to remember the conversation, and only main knows it (no transcript of this computer binds a tab on another
// machine). So the save door that stamps each open tab with its target (session-resume-enrich.ts, the one choke point of every
// writer) stamps each helper card the same way:
//   1. a tab of the same id that is open in this save: the target it was just stamped with;
//   2. else the tab of that id in the state saved before this one (the tab was closed to leave it running: the save that made the
//      card has no tab, and main's last state is where its conversation is);
//   3. else the card's own, if it carries one.
// The same checks as a tab's: a conversation id and a folder, else none. A card that is not a helper card is left exactly as it is,
// and a card the save finds no conversation for is written with the fields it had (old fields only: an older build reads the file as
// it always did).
//
// Mutants this must catch: a card with no target saved with one it did not have; a bad id or an empty folder carried; the card's own
// older target preferred over the tab's; a tmux card stamped; a throw out of the save door; a name test (a card of any provider reads
// by the target alone).
import { describe, it, expect } from 'vitest'
import { enrichSessionStateWithResumeTargets, type ResumeEnrichDeps } from '../../../src/main/session-resume-enrich'
import type { SessionState } from '../../../src/main/session-state'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

const A = 'a'.repeat(32)
const U1 = '11111111-2222-3333-4444-555555555555'
const U2 = '66666666-7777-8888-9999-aaaaaaaaaaaa'
const U3 = 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff'

const NO_BIND: ResumeEnrichDeps = {
  getExactResumeTarget: () => null,
  getLatestTranscriptPath: () => null,
  isExactBindSourceActive: () => true,
  recordsConversationsOf: (p: string) => p === 'claude',
  resolveResumeTargetFromTranscript: () => null,
}

const state = (sessions: unknown[], detachedRemotes?: unknown): SessionState => ({ sessions, activeSessionId: null, savedAt: 1, ...(detachedRemotes === undefined ? {} : { detachedRemotes }) }) as unknown as SessionState
const card = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ sessionId: id, host: 'h.lan', username: 'u', remotePath: '~', mux: 'helper', did: A, label: id, detachedAt: 1, ...extra })
const tab = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id, label: id, sessionType: 'ssh', ...extra })
const cardsOf = (s: SessionState): Array<Record<string, unknown>> => (s as unknown as { detachedRemotes: Array<Record<string, unknown>> }).detachedRemotes

describe('where a card gets its conversation', () => {
  it('a tab left running (in the state saved before, not in this one) gives its card its target', () => {
    const previous = state([tab('c1', { resumeUuid: U1, resumeCwd: '/work/a' })])
    const s = state([], [card('c1')])
    enrichSessionStateWithResumeTargets(s, NO_BIND, previous)
    expect(cardsOf(s)[0]).toMatchObject({ sessionId: 'c1', resumeUuid: U1, resumeCwd: '/work/a' })
  })

  it('the card goes on carrying it in later saves, when no tab is there any more', () => {
    const s = state([], [card('c1', { resumeUuid: U1, resumeCwd: '/work/a' })])
    enrichSessionStateWithResumeTargets(s, NO_BIND, state([], [card('c1', { resumeUuid: U1, resumeCwd: '/work/a' })]))
    expect(cardsOf(s)[0]).toMatchObject({ resumeUuid: U1, resumeCwd: '/work/a' })
  })

  it('the tab of the state saved before wins over the card\'s own older one', () => {
    const previous = state([tab('c1', { resumeUuid: U2, resumeCwd: '/work/b' })])
    const s = state([], [card('c1', { resumeUuid: U1, resumeCwd: '/work/a' })])
    enrichSessionStateWithResumeTargets(s, NO_BIND, previous)
    expect(cardsOf(s)[0]).toMatchObject({ resumeUuid: U2, resumeCwd: '/work/b' })
  })

  it('a tab of the same id open in this save, stamped by main, gives the target it has now', () => {
    const s = state([tab('c1', { provider: 'claude' })], [card('c1', { resumeUuid: U1, resumeCwd: '/work/a' })])
    enrichSessionStateWithResumeTargets(s, { ...NO_BIND, getRemoteResumeTarget: () => ({ uuid: U3, cwd: '/work/c' }) }, state([tab('c1', { resumeUuid: U2, resumeCwd: '/work/b' })]))
    expect(cardsOf(s)[0]).toMatchObject({ resumeUuid: U3, resumeCwd: '/work/c' })
  })

  it('reads a tab of any provider by its target alone, never by its name', () => {
    const other = PROVIDER_IDS[PROVIDER_IDS.length - 1]
    const previous = state([tab('c1', { provider: other, resumeUuid: U1, resumeCwd: '/work/a' }), tab('c2', { resumeUuid: U2, resumeCwd: '/work/b' })])
    const s = state([], [card('c1'), card('c2')])
    enrichSessionStateWithResumeTargets(s, NO_BIND, previous)
    expect(cardsOf(s).map((c) => [c.resumeUuid, c.resumeCwd])).toEqual([[U1, '/work/a'], [U2, '/work/b']])
  })

  it('a Terminal only tab has no conversation to give', () => {
    const previous = state([tab('c1', { shellOnly: true, resumeUuid: U1, resumeCwd: '/work/a' })])
    const s = state([], [card('c1')])
    enrichSessionStateWithResumeTargets(s, NO_BIND, previous)
    expect('resumeUuid' in cardsOf(s)[0]).toBe(false)
    expect('resumeCwd' in cardsOf(s)[0]).toBe(false)
  })
})

describe('the same checks as a tab\'s', () => {
  it('a conversation id and a folder, else none: what the card carried that is not is taken off', () => {
    const bad: Array<Record<string, unknown>> = [
      { resumeUuid: 'not-an-id', resumeCwd: '/w' },
      { resumeUuid: U1, resumeCwd: '' },
      { resumeUuid: U1 },
      { resumeCwd: '/w' },
      { resumeUuid: 3, resumeCwd: '/w' },
      { resumeUuid: U1, resumeCwd: { a: 1 } },
    ]
    for (const own of bad) {
      const s = state([], [card('c1', own)])
      enrichSessionStateWithResumeTargets(s, NO_BIND, null)
      expect('resumeUuid' in cardsOf(s)[0], JSON.stringify(own)).toBe(false)
      expect('resumeCwd' in cardsOf(s)[0], JSON.stringify(own)).toBe(false)
    }
  })

  it('a tab\'s target that is not a conversation id and a folder is not given to the card', () => {
    const s = state([], [card('c1')])
    enrichSessionStateWithResumeTargets(s, NO_BIND, state([tab('c1', { resumeUuid: 'nope', resumeCwd: '/w' })]))
    expect('resumeUuid' in cardsOf(s)[0]).toBe(false)
  })
})

describe('what is left as it is', () => {
  it('a card that is not a helper card (a session kept under tmux) is never stamped, with or without a tab of its id before', () => {
    const tmux = { sessionId: 'c1', host: 'h', username: 'u', remotePath: '~', mux: 'tmux', label: 'c1', detachedAt: 1 }
    const s = state([], [tmux])
    enrichSessionStateWithResumeTargets(s, NO_BIND, state([tab('c1', { resumeUuid: U1, resumeCwd: '/w' })]))
    expect(cardsOf(s)[0]).toEqual(tmux)
  })

  it('a helper card with no conversation anywhere is saved as it was (the fields an older build wrote, no more)', () => {
    const old = card('c1', { port: 22, accountEmail: 'x@y.z' })
    const s = state([], [JSON.parse(JSON.stringify(old))])
    enrichSessionStateWithResumeTargets(s, NO_BIND, state([tab('other', { resumeUuid: U1, resumeCwd: '/w' })]))
    expect(cardsOf(s)[0]).toEqual(old)
  })

  it('a state with no left-running list, a list that is not a list, and entries that are not cards: no throw, nothing changed', () => {
    const none = state([tab('t1')])
    expect(() => enrichSessionStateWithResumeTargets(none, NO_BIND, null)).not.toThrow()
    expect('detachedRemotes' in none).toBe(false)
    for (const list of ['x', 3, {}, [null, 'x', 7, [], { sessionId: 3 }]]) {
      const s = state([], list)
      expect(() => enrichSessionStateWithResumeTargets(s, NO_BIND, state([tab('c1', { resumeUuid: U1, resumeCwd: '/w' })]))).not.toThrow()
      expect((s as unknown as { detachedRemotes: unknown }).detachedRemotes).toEqual(list)
    }
  })

  it('a previous state that cannot be read gives nothing, and the card keeps its own', () => {
    const s = state([], [card('c1', { resumeUuid: U1, resumeCwd: '/w' })])
    enrichSessionStateWithResumeTargets(s, NO_BIND, { sessions: 'x' } as unknown as SessionState)
    expect(cardsOf(s)[0]).toMatchObject({ resumeUuid: U1, resumeCwd: '/w' })
  })
})
