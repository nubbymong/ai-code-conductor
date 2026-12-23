/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the window is told, for a machine that is out, that this computer's address towards it has
 * changed (`changed: { was, now }`), and how far the try got can now read Ping only (`how: 'ping'`). The addresses go to the app's own
 * window only (the channel remote:reach), nowhere else.
 *
 * - reach-push.ts carries `changed` of the owner's machine view into the view's machine, and a view with a different address is a
 *   different view (it is sent again); the same one is not sent twice.
 * - A machine with no `changed` has no such field (the view reads as it always did).
 * - The strict reader (the preload's one check): `changed` is two address texts and nothing else; a value that is not an address
 *   (a name, an option, a zone, a newline, an object, a long string, a missing half) makes the whole view null, as a bad `how` does.
 * - `how: 'ping'` is read; a `how` outside the closed list is not.
 */
import { describe, it, expect } from 'vitest'
import { createReachPush } from '../../../src/main/remote-helper/reach-push'
import type { ReachMachineView } from '../../../src/main/remote-helper/reach'
import { readReachView, type ReachView } from '../../../src/shared/reach-view'
import { FakeClock } from './reach-fixtures'

const machine = (over: Partial<ReachMachineView> = {}): ReachMachineView => ({
  did: 'm1', mode: 'out', how: 'silent', quick: false, nextAt: 60_000, waiting: 1, busy: false, ...over,
})

function rig(initial: ReachMachineView[]) {
  const clock = new FakeClock()
  const state = { machines: initial }
  const sent: ReachView[] = []
  const push = createReachPush({ clock, machines: () => state.machines, tabs: () => ({ waiting: [], taken: [], ended: [], notMade: [] }), send: (v) => { sent.push(v) } })
  return { state, sent, push }
}

const view = (machines: unknown[]): unknown => ({ machines, waiting: [], taken: [], ended: [], notMade: [] })
const one = (over: Record<string, unknown>): unknown => view([{ did: 'm1', state: 'unreachable', since: 1, ...over }])

describe('reach-push carries what changed', () => {
  it('a machine with an address that changed carries both addresses and its how; one without has no such field', () => {
    const r = rig([machine({ how: 'ping', changed: { was: '192.0.2.7', now: '198.51.100.9' } }), machine({ did: 'm2' })])
    r.push.changed()
    expect(r.sent).toHaveLength(1)
    expect(r.sent[0].machines[0]).toMatchObject({ did: 'm1', how: 'ping', changed: { was: '192.0.2.7', now: '198.51.100.9' } })
    expect(r.sent[0].machines[1]).toMatchObject({ did: 'm2', how: 'silent' })
    expect(r.sent[0].machines[1]).not.toHaveProperty('changed')
  })

  it('a new address is a new view and is sent; the same one is not sent again; the hint going is sent', () => {
    const r = rig([machine({ changed: { was: '192.0.2.7', now: '198.51.100.9' } })])
    r.push.changed()
    r.push.changed()
    expect(r.sent).toHaveLength(1)
    r.state.machines = [machine({ changed: { was: '192.0.2.7', now: '203.0.113.4' } })]
    r.push.changed()
    expect(r.sent).toHaveLength(2)
    expect(r.sent[1].machines[0].changed).toEqual({ was: '192.0.2.7', now: '203.0.113.4' })
    r.state.machines = [machine()]
    r.push.changed()
    expect(r.sent).toHaveLength(3)
    expect(r.sent[2].machines[0]).not.toHaveProperty('changed')
  })

  it('a try that is open keeps its hint (the machine is still out)', () => {
    const r = rig([machine({ busy: true, changed: { was: '192.0.2.7', now: '198.51.100.9' } })])
    r.push.changed()
    expect(r.sent[0].machines[0]).toMatchObject({ state: 'checking', changed: { was: '192.0.2.7', now: '198.51.100.9' } })
  })

  it('a machine that needs a Check carries no hint even if the owner handed one', () => {
    const r = rig([machine({ mode: 'needs-check', how: 'sign-in', changed: { was: '192.0.2.7', now: '198.51.100.9' } })])
    r.push.changed()
    expect(r.sent[0].machines[0]).not.toHaveProperty('changed')
  })
})

describe('the strict reader of the view', () => {
  it('reads both addresses, either family, and ping as how', () => {
    for (const [was, now] of [['192.0.2.7', '198.51.100.9'], ['2001:db8:1::7', '2001:db8:2::7'], ['192.0.2.7', '2001:db8::7']]) {
      const got = readReachView(one({ how: 'ping', changed: { was, now } }))
      expect(got?.machines[0], `${was} ${now}`).toMatchObject({ how: 'ping', changed: { was, now } })
    }
    expect(readReachView(one({ how: 'silent' }))?.machines[0]).not.toHaveProperty('changed')
  })

  it('a `changed` that is not two addresses makes the view null: nothing odd reaches the window', () => {
    const bad: unknown[] = [
      null, 5, 'x', [], {}, { was: '192.0.2.7' }, { now: '192.0.2.7' }, { was: '192.0.2.7', now: 5 }, { was: null, now: '192.0.2.7' },
      { was: '192.0.2.7', now: 'pi.lan' }, { was: '-oProxyCommand=id', now: '192.0.2.7' }, { was: '192.0.2.7', now: 'fe80::1%eth0' },
      { was: '192.0.2.7\n', now: '192.0.2.8' }, { was: '192.0.2.7', now: '<img src=x onerror=alert(1)>' }, { was: 'a'.repeat(46), now: '192.0.2.7' },
      { was: '192.0.2.7', now: '1'.repeat(300) }, { was: { toString: () => '192.0.2.7' }, now: '192.0.2.8' },
    ]
    for (const changed of bad) expect(readReachView(one({ how: 'silent', changed })), JSON.stringify(changed)).toBeNull()
  })

  it('only the closed list of hows is read', () => {
    for (const how of ['name', 'silent', 'refused', 'ping', 'lost', 'sign-in', 'host-key', 'this-pc', 'helper']) expect(readReachView(one({ how })), how).not.toBeNull()
    for (const how of ['', 'pings', 'PING', '<b>x</b>', 5, null, {}]) expect(readReachView(one({ how })), JSON.stringify(how)).toBeNull()
  })
})
