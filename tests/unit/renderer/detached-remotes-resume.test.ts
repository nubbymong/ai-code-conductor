/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, step 3): the window's side of a card carrying its conversation.
 *
 * A left-running card of a session the machine's helper keeps may carry `resumeUuid` and `resumeCwd` (main stamps them at the save,
 * session-resume-enrich.ts): the conversation an Ended card is pressed to carry on. The window's registry keeps them, drops what is
 * not a conversation id and a folder (the card stays: only the fields go), and never gives them to a card that is not a helper card.
 * A file written before these fields (a 2.1.2 file with tmux cards, a beta.31 one) reads exactly as it did.
 *
 * Mutants this must catch: a card dropped for a malformed conversation; a bad id or an empty folder kept; the fields on a tmux card;
 * a file from before changed by the read; a card built from a tab that loses the conversation the tab has.
 */
import { describe, it, expect } from 'vitest'
import { sanitizeRestoredDetachedRemotes } from '../../../src/renderer/stores/detachedRemotesStore'
import { buildDetachedRemote } from '../../../src/renderer/utils/detachedRemotes'
import type { DetachedRemote } from '../../../src/shared/types'

const A = 'a'.repeat(32)
const U1 = '11111111-2222-3333-4444-555555555555'

const helper = (over: Record<string, unknown> = {}): DetachedRemote => ({ sessionId: 'c1', host: 'h', username: 'u', remotePath: '~', mux: 'helper', did: A, label: 'c1', detachedAt: 1, ...over }) as DetachedRemote
const tmux = (over: Record<string, unknown> = {}): DetachedRemote => ({ sessionId: 't1', host: 'h', username: 'u', remotePath: '~', mux: 'tmux', label: 't1', detachedAt: 1, ...over }) as DetachedRemote

describe('what the registry keeps of a card\'s conversation', () => {
  it('a conversation id and a folder are kept, on a helper card', () => {
    const [e] = sanitizeRestoredDetachedRemotes([helper({ resumeUuid: U1, resumeCwd: '/work/a' })])
    expect(e).toMatchObject({ sessionId: 'c1', resumeUuid: U1, resumeCwd: '/work/a' })
  })

  it('anything else is taken off the card, and the card stays', () => {
    for (const own of [{ resumeUuid: 'nope', resumeCwd: '/w' }, { resumeUuid: U1, resumeCwd: '' }, { resumeUuid: U1 }, { resumeCwd: '/w' }, { resumeUuid: 3, resumeCwd: '/w' }, { resumeUuid: U1, resumeCwd: 7 }]) {
      const out = sanitizeRestoredDetachedRemotes([helper(own)])
      expect(out, JSON.stringify(own)).toHaveLength(1)
      expect('resumeUuid' in out[0], JSON.stringify(own)).toBe(false)
      expect('resumeCwd' in out[0], JSON.stringify(own)).toBe(false)
    }
  })

  it('a card that is not a helper card never carries them, even if a file says it does', () => {
    const [e] = sanitizeRestoredDetachedRemotes([tmux({ resumeUuid: U1, resumeCwd: '/w' })])
    expect(e.sessionId).toBe('t1')
    expect('resumeUuid' in e).toBe(false)
    expect('resumeCwd' in e).toBe(false)
  })

  it('a file from before (a 2.1.2 file with tmux cards, a beta.31 one with its destination fields) reads exactly as it did', () => {
    const v212 = [tmux({ configId: 'cfg', port: 22, runtime: { type: 'host' }, accountEmail: 'x@y.z' }), tmux({ sessionId: 't2' })]
    expect(sanitizeRestoredDetachedRemotes(JSON.parse(JSON.stringify(v212)))).toEqual(v212)
    const beta31 = [helper({ configId: 'cfg' })]
    expect(sanitizeRestoredDetachedRemotes(JSON.parse(JSON.stringify(beta31)))).toEqual(beta31)
  })
})

describe('a card built from a tab', () => {
  const session = (over: Record<string, unknown> = {}) => ({
    id: 'c1', configId: 'cfg', label: 'L', customName: undefined, sessionType: 'ssh' as const,
    sshConfig: { host: 'h', username: 'u', remotePath: '~', port: 22 }, sshRemoteAccount: undefined, remoteVia: 'helper' as const, remoteDid: A, ...over,
  })

  it('carries the conversation the tab has, for a tab its machine keeps', () => {
    const e = buildDetachedRemote(session({ resumeUuid: U1, resumeCwd: '/work/a' }) as never, 5)!
    expect(e).toMatchObject({ mux: 'helper', did: A, resumeUuid: U1, resumeCwd: '/work/a' })
  })

  it('carries none when the tab has none, and none for a tab that is not kept by a machine', () => {
    const none = buildDetachedRemote(session() as never, 5)!
    expect('resumeUuid' in none).toBe(false)
    expect('resumeCwd' in none).toBe(false)
    const plain = buildDetachedRemote(session({ remoteVia: undefined, remoteDid: undefined, resumeUuid: U1, resumeCwd: '/w' }) as never, 5)!
    expect(plain.mux).toBe('tmux')
    expect('resumeUuid' in plain).toBe(false)
  })
})
