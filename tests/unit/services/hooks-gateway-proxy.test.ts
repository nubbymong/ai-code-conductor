import { describe, it, expect } from 'vitest'
import { FakeChildTransport } from '../../../src/main/services/service-transport'
import { HooksGatewayProxy } from '../../../src/main/services/hooks-gateway-proxy'
import { IPC } from '../../../src/shared/ipc-channels'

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
    const t = new FakeChildTransport()
    const emitted: Array<[string, unknown]> = []
    const p = new HooksGatewayProxy({ transport: t, defaultPort: 19430, emit: (c, payload) => emitted.push([c, payload]) })
    const seen: unknown[] = []; p.subscribe((e) => seen.push(e))
    p.registerSession('s1')
    const entry = { sessionId: 's1', event: 'PostToolUse', toolName: 'Glob', agentId: 'a1', summary: 'Glob', payload: { big: 'x'.repeat(5000) }, ts: 1 }
    t.emitToParent({ type: 'event', entry: entry as never })
    expect(seen).toEqual([entry])
    expect(emitted).toEqual([[IPC.HOOKS_EVENT, { sessionId: 's1', event: 'PostToolUse', agentId: 'a1', ts: 1 }]])
    expect((p as unknown as Record<string, unknown>).buffers, 'the mirror of the child is gone').toBeUndefined()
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

  it('a long run keeps nothing: 1,050 child events, none held by the proxy', () => {
    const t = new FakeChildTransport()
    const p = new HooksGatewayProxy({ transport: t, defaultPort: 19430 })
    for (let i = 0; i < 1050; i++) {
      t.emitToParent({ type: 'event', entry: { sessionId: 's1', event: 'PostToolUse', summary: String(i), payload: {}, ts: i } as never })
    }
    // Its own state is the secrets, the subscribers and the status: no per-session event store.
    expect(Object.keys(p).filter((k) => /buffer|ring/i.test(k))).toEqual([])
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
