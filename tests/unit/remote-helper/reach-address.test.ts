/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): this computer's address towards one machine (src/main/remote-helper/reach-address.ts), learnt
 * WITHOUT a packet: a UDP socket connected to the machine's host and port, then its local address, which is the system's own choice
 * of route. So with a VPN or two network cards only the address used towards that machine counts. A failure is no address.
 *
 * dgram and dns are fakes in every test (the owner's rule for this lane): nothing here resolves a name or opens a socket, and the
 * fake socket fails the test if anything is ever sent on it.
 */
import { describe, it, expect } from 'vitest'
import { addressToward, type AddressDeps, type UdpSocketLike } from '../../../src/main/remote-helper/reach-address'

interface Trace {
  looked: string[]
  created: string[]
  connected: Array<{ port: number; address: string }>
  closed: number
  sent: number
}

/** A fake UDP socket whose local address is `local` once connected, which records everything done to it and fails on a send. */
function fakeNet(o: { local?: string | (() => string); lookup?: (host: string) => Promise<{ address: string; family: number }>; connectError?: boolean; connectThrows?: boolean; createThrows?: boolean; addressThrows?: boolean; hang?: boolean } = {}) {
  const t: Trace = { looked: [], created: [], connected: [], closed: 0, sent: 0 }
  const deps: AddressDeps = {
    lookup: async (host) => {
      t.looked.push(host)
      if (o.lookup) return o.lookup(host)
      return { address: '192.0.2.50', family: 4 }
    },
    createSocket: (type) => {
      if (o.createThrows) throw new Error('no socket')
      t.created.push(type)
      let onError: ((e: Error) => void) | null = null
      const sock: UdpSocketLike = {
        on: (_event, cb) => { onError = cb; return sock },
        connect: (port, address, cb) => {
          if (o.connectThrows) throw new Error('bad connect')
          t.connected.push({ port, address })
          if (o.connectError) { queueMicrotask(() => onError?.(new Error('connect ENETUNREACH'))); return }
          if (!o.hang) queueMicrotask(cb)
        },
        address: () => {
          if (o.addressThrows) throw new Error('not bound')
          return { address: typeof o.local === 'function' ? o.local() : o.local ?? '198.51.100.9' }
        },
        close: () => { t.closed += 1 },
      }
      // Anything that would put a byte on the wire fails the test.
      for (const name of ['send', 'write', 'bind']) (sock as unknown as Record<string, unknown>)[name] = () => { t.sent += 1; throw new Error(`${name} was called`) }
      return sock
    },
  }
  return { deps, t }
}

describe('addressToward: the address this computer reaches a machine from, with no packet sent', () => {
  it('a literal IPv4 host: no lookup, one UDP socket connected to it and the port, the local address read, the socket closed', async () => {
    const { deps, t } = fakeNet({ local: '198.51.100.9' })
    expect(await addressToward('192.0.2.7', 22, undefined, deps)).toBe('198.51.100.9')
    expect(t.looked).toEqual([])
    expect(t.created).toEqual(['udp4'])
    expect(t.connected).toEqual([{ port: 22, address: '192.0.2.7' }])
    expect(t.closed).toBe(1)
    expect(t.sent).toBe(0)
  })

  it('a literal IPv6 host (bare or bracketed): a udp6 socket, the zone of the local address left out', async () => {
    for (const host of ['2001:db8::7', '[2001:db8::7]']) {
      const { deps, t } = fakeNet({ local: 'fe80::1234%eth0' })
      expect(await addressToward(host, 2222, undefined, deps), host).toBe('fe80::1234')
      expect(t.created).toEqual(['udp6'])
      expect(t.connected).toEqual([{ port: 2222, address: '2001:db8::7' }])
      expect(t.looked).toEqual([])
      expect(t.closed).toBe(1)
    }
  })

  it('a name: one lookup, the socket connected to the address it gave, of the family it gave', async () => {
    const v4 = fakeNet({ local: '198.51.100.9' })
    expect(await addressToward('pi.local', 22, undefined, v4.deps)).toBe('198.51.100.9')
    expect(v4.t.looked).toEqual(['pi.local'])
    expect(v4.t.created).toEqual(['udp4'])
    expect(v4.t.connected).toEqual([{ port: 22, address: '192.0.2.50' }])
    const v6 = fakeNet({ local: '2001:db8:1::5', lookup: async () => ({ address: '2001:db8::50', family: 6 }) })
    expect(await addressToward('pi.local', 22, undefined, v6.deps)).toBe('2001:db8:1::5')
    expect(v6.t.created).toEqual(['udp6'])
    expect(v6.t.connected).toEqual([{ port: 22, address: '2001:db8::50' }])
  })

  it('a name that resolves to a scoped address (a link-local one) connects to it with its zone, which the system needs, and reads no zone back', async () => {
    const { deps, t } = fakeNet({ lookup: async () => ({ address: 'fe80::50%12', family: 6 }), local: 'fe80::1234%12' })
    expect(await addressToward('pi.local', 22, undefined, deps)).toBe('fe80::1234')
    expect(t.connected).toEqual([{ port: 22, address: 'fe80::50%12' }])
  })

  it('REFUSES a host that is not a host, before any lookup or socket: an option, a shell word, a scope, a space, an odd length', async () => {
    for (const h of ['-oProxyCommand=id', '--help', 'pi.local; id', 'pi.local|id', 'fe80::1%eth0', 'pi local', 'pi.local\n', '', 'a'.repeat(256), '$(id)', 'host/../x']) {
      const { deps, t } = fakeNet()
      expect(await addressToward(h, 22, undefined, deps), JSON.stringify(h)).toBeNull()
      expect(t.looked, JSON.stringify(h)).toEqual([])
      expect(t.created, JSON.stringify(h)).toEqual([])
    }
    for (const h of [undefined, null, 5, {}, ['pi.local']]) {
      const { deps, t } = fakeNet()
      expect(await addressToward(h as unknown as string, 22, undefined, deps)).toBeNull()
      expect(t.created).toEqual([])
    }
  })

  it('REFUSES a port that is not one: none, zero, above 65535, a fraction, a string', async () => {
    for (const port of [undefined, 0, -1, 65536, 22.5, '22', NaN, Infinity, null]) {
      const { deps, t } = fakeNet()
      expect(await addressToward('192.0.2.7', port as unknown as number, undefined, deps), String(port)).toBeNull()
      expect(t.created).toEqual([])
    }
  })

  it('a name that does not resolve, or resolves to something that is no address, is no address and opens no socket', async () => {
    for (const lookup of [
      async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) },
      async () => ({ address: 'not an address', family: 4 }),
      async () => ({ address: '', family: 4 }),
      async () => ({ address: '192.0.2.7\n', family: 4 }),
      async () => ({ address: '-oProxyCommand=id', family: 4 }),
      async () => ({ address: 'fe80::50%bad zone', family: 6 }),
      async () => ({ address: 'fe80::50%', family: 6 }),
      async () => ({ address: 'fe80::50%a%b', family: 6 }),
      async () => ({ address: '192.0.2.7%eth0', family: 4 }),
      async () => ({ address: 5 as unknown as string, family: 4 }),
      async () => null as unknown as { address: string; family: number },
    ]) {
      const { deps, t } = fakeNet({ lookup })
      expect(await addressToward('pi.local', 22, undefined, deps)).toBeNull()
      expect(t.created).toEqual([])
    }
  })

  it('a socket that fails at any step is no address, and is closed: no socket, a connect that throws, an error event, an address that throws', async () => {
    for (const o of [{ createThrows: true }, { connectThrows: true }, { connectError: true }, { addressThrows: true }] as const) {
      const { deps, t } = fakeNet(o)
      expect(await addressToward('192.0.2.7', 22, undefined, deps), JSON.stringify(o)).toBeNull()
      expect(t.closed, JSON.stringify(o)).toBe(o.createThrows ? 0 : 1)
      expect(t.sent).toBe(0)
    }
  })

  it('a local address that is no address, or is none yet (0.0.0.0, ::), is no address', async () => {
    for (const local of ['', 'not an address', '0.0.0.0', '::', '192.0.2.7\n', '[::1]']) {
      const { deps, t } = fakeNet({ local })
      expect(await addressToward('192.0.2.7', 22, undefined, deps), JSON.stringify(local)).toBeNull()
      expect(t.closed).toBe(1)
    }
  })

  it('an abort ends it at once, whichever step it waits on, and the socket is closed: it waits on no timer of its own', async () => {
    const before = fakeNet()
    const ac0 = new AbortController()
    ac0.abort()
    expect(await addressToward('192.0.2.7', 22, ac0.signal, before.deps)).toBeNull()
    expect(before.t.created).toEqual([])
    // Cut while the connect never answers.
    const hung = fakeNet({ hang: true })
    const ac1 = new AbortController()
    const p = addressToward('192.0.2.7', 22, ac1.signal, hung.deps)
    await Promise.resolve()
    ac1.abort()
    expect(await p).toBeNull()
    expect(hung.t.closed).toBe(1)
    // Cut while the lookup never answers.
    const slow = fakeNet({ lookup: () => new Promise(() => {}) })
    const ac2 = new AbortController()
    const q = addressToward('pi.local', 22, ac2.signal, slow.deps)
    await Promise.resolve()
    ac2.abort()
    expect(await q).toBeNull()
    expect(slow.t.created).toEqual([])
  })

  it('never sends: the socket is connected and asked its address, nothing more', async () => {
    const { deps, t } = fakeNet()
    await addressToward('192.0.2.7', 22, undefined, deps)
    await addressToward('pi.local', 22, undefined, deps)
    expect(t.sent).toBe(0)
  })
})
