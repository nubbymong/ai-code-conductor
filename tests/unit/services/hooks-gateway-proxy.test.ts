import { describe, it, expect } from 'vitest'
import { FakeChildTransport } from '../../../src/main/services/service-transport'
import type { ChildTransport, FromChildMessage } from '../../../src/main/services/service-transport'
import { HooksGatewayProxy } from '../../../src/main/services/hooks-gateway-proxy'
import { IPC } from '../../../src/shared/ipc-channels'

/** Whether `needle` is reachable from `root` through plain data (objects, arrays, Maps, Sets; functions are not entered): an
 *  object by identity, a string by inclusion. It does not care what a store is called, so a store kept under any name is found. */
function reaches(root: unknown, needle: object | string, seen = new Set<unknown>()): boolean {
  if (typeof root === 'string') return typeof needle === 'string' && root.includes(needle)
  if (root === null || typeof root !== 'object') return false
  if (root === needle) return true
  if (seen.has(root)) return false
  seen.add(root)
  const kids = root instanceof Map ? [...root.keys(), ...root.values()] : root instanceof Set ? [...root] : Object.values(root)
  return kids.some((k) => reaches(k, needle, seen))
}

/** A transport that keeps no message: the fake one records every message it carries (parentMessages), which would be the test's own memory. */
function forgetfulTransport(): { transport: ChildTransport; send: (m: FromChildMessage) => void } {
  let handler: ((m: FromChildMessage) => void) | null = null
  return { transport: { post: () => {}, onMessage: (h) => { handler = h }, kill: () => {} }, send: (m) => handler?.(m) }
}

describe('the reachability check used below', () => {
  it('finds a thing held under any name, in any plain container, and not one that is not held', () => {
    const entry = { sessionId: 's', marker: 'held-marker-1' }
    expect(reaches({ whatever: new Map([['s', [entry]]]) }, entry)).toBe(true)
    expect(reaches({ x: { y: new Set([['deep', 'a held-marker-1 b']]) } }, 'held-marker-1')).toBe(true)
    expect(reaches({ x: [{ marker: 'other' }] }, entry)).toBe(false)
    expect(reaches({ x: [{ marker: 'other' }] }, 'held-marker-1')).toBe(false)
  })
})

describe('HooksGatewayProxy (core)', () => {
  it('registerSession returns a secret SYNCHRONOUSLY and posts register to the child', () => {
    const t = new FakeChildTransport(); const sent: unknown[] = []
    t.onChild((m) => sent.push(m))
    const p = new HooksGatewayProxy({ transport: t, defaultPort: 19430 })
    const secret = p.registerSession('s1')
    expect(typeof secret).toBe('string')
    expect(secret.length).toBeGreaterThan(0)
    expect(sent).toContainEqual({ type: 'register', sid: 's1', secret })
  })

  it('keeps no digested event from the child: the subscribers get it whole, the window its four fields', () => {
    const { transport, send } = forgetfulTransport()
    const emitted: Array<[string, unknown]> = []
    const p = new HooksGatewayProxy({ transport, defaultPort: 19430, emit: (c, payload) => emitted.push([c, payload]) })
    const seen: unknown[] = []; p.subscribe((e) => seen.push(e))
    p.registerSession('s1')
    const entry = { sessionId: 's1', event: 'PostToolUse', toolName: 'Glob', agentId: 'a1', summary: 'Glob', payload: { big: 'x'.repeat(5000) }, ts: 1 }
    send({ type: 'event', entry: entry as never })
    expect(seen).toEqual([entry])
    expect(emitted).toEqual([[IPC.HOOKS_EVENT, { sessionId: 's1', event: 'PostToolUse', agentId: 'a1', ts: 1 }]])
    expect(reaches(p, entry), 'the entry is not held by the proxy').toBe(false)
    expect(reaches(p, 'x'.repeat(5000)), "the entry's payload is not held by the proxy").toBe(false)
  })

  it('fans a child event out to subscribers', () => {
    const t = new FakeChildTransport()
    const p = new HooksGatewayProxy({ transport: t, defaultPort: 19430 })
    const seen: unknown[] = []; p.subscribe((e) => seen.push(e))
    t.emitToParent({ type: 'event', entry: { sessionId: 's1', event: 'Stop', summary: 'Stop', payload: {}, ts: 2 } as never })
    expect(seen).toHaveLength(1)
  })

  it('unregisterSession drops the token, tells the end sink once and posts unregister to the child', () => {
    const t = new FakeChildTransport(); const sent: unknown[] = []
    t.onChild((m) => sent.push(m))
    const p = new HooksGatewayProxy({ transport: t, defaultPort: 19430 })
    const ended: string[] = []
    p.setSessionEndedSink((sid) => ended.push(sid))
    p.registerSession('s1')
    expect(p.hasSecret('s1')).toBe(true)
    p.unregisterSession('s1')
    expect(p.hasSecret('s1')).toBe(false)
    expect(ended).toEqual(['s1'])
    expect(sent).toContainEqual({ type: 'unregister', sid: 's1' })
    // A sink that throws does not break the teardown.
    p.setSessionEndedSink(() => { throw new Error('boom') })
    expect(() => p.unregisterSession('s1')).not.toThrow()
  })

  it('a long run keeps nothing: 1,050 child events, none of them reachable from the proxy, whatever it keeps its state under', () => {
    const { transport, send } = forgetfulTransport()
    const p = new HooksGatewayProxy({ transport, defaultPort: 19430 })
    p.registerSession('s1')
    const entries = Array.from({ length: 1050 }, (_, i) => ({ sessionId: 's1', event: 'PostToolUse', summary: `kept-marker-${i}`, payload: { note: `payload-marker-${i}` }, ts: i }))
    for (const entry of entries) send({ type: 'event', entry: entry as never })
    // The first (a ring of 1,000 would have trimmed it) and the last (a ring would hold it) are not held, as objects or as text.
    for (const entry of [entries[0], entries[1049]]) {
      expect(reaches(p, entry), `${entry.summary} is held as an object`).toBe(false)
      expect(reaches(p, entry.summary), `${entry.summary} is held as text`).toBe(false)
      expect(reaches(p, entry.payload.note), `${entry.payload.note} is held as text`).toBe(false)
    }
  })

  // The supervisor (Task 9) owns the transport subscription, so the proxy must be
  // able to NOT self-subscribe and instead receive messages via handleChildMessage.
  it('with selfSubscribe:false it ignores direct transport emits but processes handleChildMessage', () => {
    const t = new FakeChildTransport()
    const p = new HooksGatewayProxy({ transport: t, defaultPort: 19430, selfSubscribe: false })
    const seen: unknown[] = []; p.subscribe((e) => seen.push(e))
    t.emitToParent({ type: 'event', entry: { sessionId: 's1', event: 'Stop', summary: 'x', payload: {}, ts: 1 } as never })
    expect(seen).toHaveLength(0) // not self-subscribed
    p.handleChildMessage({ type: 'event', entry: { sessionId: 's1', event: 'Stop', summary: 'x', payload: {}, ts: 1 } as never })
    expect(seen).toHaveLength(1)
  })
})
