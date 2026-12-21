/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the address this computer reaches ONE machine from.
 *
 * Learnt WITHOUT a packet: a UDP socket is connected to the machine's host and port, and the socket's own local address is read.
 * Connecting a UDP socket only asks the system which route and which address of this computer it would use; nothing is sent (no
 * `send`, no `write`, no `bind` here). So with a VPN or two network cards only the address used TOWARDS THAT MACHINE counts. For a
 * name, at most one lookup (the system's own, which may ask a name server) turns it into the address to connect to.
 *
 * What the owner of the tries does with it (reach.ts, machines.ts): the record on this computer keeps the address of the machine's
 * last success; when the machine is out as silent, refused or ping and this computer's address towards it differs, the Machines page
 * says Address changed. The address reaches the app's own window and the record on this computer: never the log, and never a machine.
 *
 * A failure of any kind is no address (null): a host that is not a host, a port that is not one, a name that does not resolve, a
 * socket that fails, a reading that is not an address. No timer of this file's own: the owner's signal cuts it.
 *
 * No default export (project convention).
 */
import * as dgram from 'dgram'
import * as dns from 'dns'
import { isIpAddressText } from '../../shared/machine-reach'
import { isValidPingHost } from '../host-ping'

/** The part of a dgram socket the reading uses. */
export interface UdpSocketLike {
  on(event: 'error', cb: (err: Error) => void): unknown
  connect(port: number, address: string, cb: () => void): void
  address(): { address: string }
  close(): void
}

export interface AddressDeps {
  /** dns.lookup for one name: its first address. */
  lookup(host: string): Promise<{ address: string; family: number }>
  createSocket(type: 'udp4' | 'udp6'): UdpSocketLike
}

const systemDeps: AddressDeps = {
  lookup: (host) => dns.promises.lookup(host),
  createSocket: (type) => dgram.createSocket(type) as unknown as UdpSocketLike,
}

/** A zone id as the system writes one: a few letters, digits and `_ . -` (an interface name or its index). */
const ZONE_RE = /^[A-Za-z0-9_.-]{1,32}$/

/** An address with its zone left out, when both parts are what an address and a zone are; null for anything else. */
function plainAddress(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const at = text.indexOf('%')
  if (at < 0) return isIpAddressText(text) ? text : null
  const zone = text.slice(at + 1)
  const bare = text.slice(0, at)
  // A zone belongs to an IPv6 address only.
  return bare.includes(':') && ZONE_RE.test(zone) && isIpAddressText(bare) ? bare : null
}

/** Resolves with what `p` resolves with, or null when the signal aborts first (the work is left to end by itself). */
function orAbort<T>(p: Promise<T>, signal?: AbortSignal): Promise<T | null> {
  if (!signal) return p
  return new Promise<T | null>((resolve) => {
    const onAbort = (): void => resolve(null)
    if (signal.aborted) { resolve(null); return }
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v) },
      () => { signal.removeEventListener('abort', onAbort); resolve(null) },
    )
  })
}

/**
 * The address of this computer towards `host`:`port`, as text, or null where it could not be read. `host` goes through the same
 * boundary as a ping's (isValidPingHost: no option, no scope, no shell character); a zone only ever comes from the system's own
 * lookup. Never sends a packet, never throws.
 */
export async function addressToward(host: unknown, port: unknown, signal?: AbortSignal, deps: Partial<AddressDeps> = {}): Promise<string | null> {
  if (!isValidPingHost(host)) return null
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null
  if (signal?.aborted) return null
  const lookup = deps.lookup ?? systemDeps.lookup
  const createSocket = deps.createSocket ?? systemDeps.createSocket
  try {
    const bare = (host as string).replace(/^\[(.*)\]$/, '$1')
    let target: string
    // (Not the type guard itself: its false branch would narrow a string to never.)
    if (plainAddress(bare) === bare) {
      target = bare
    } else {
      // A name (an IPv6 address has a colon, a name never does): one lookup, whose answer is read as strictly as a record's.
      if (bare.includes(':')) return null
      const found = await orAbort(lookup(bare), signal)
      const text = found && typeof found === 'object' ? (found as { address?: unknown }).address : undefined
      if (plainAddress(text) === null) return null
      target = text as string
    }
    if (signal?.aborted) return null
    const sock = createSocket(plainAddress(target)!.includes(':') ? 'udp6' : 'udp4')
    try {
      let onAbort: (() => void) | null = null
      const local = await new Promise<string | null>((resolve) => {
        onAbort = (): void => resolve(null)
        signal?.addEventListener('abort', onAbort, { once: true })
        sock.on('error', () => resolve(null))
        try {
          sock.connect(port, target, () => {
            try { resolve(sock.address().address) } catch { resolve(null) }
          })
        } catch {
          resolve(null)
        }
      })
      if (onAbort) signal?.removeEventListener('abort', onAbort)
      const own = plainAddress(local)
      // A socket not yet bound to an address says 0.0.0.0 or ::, which names no place.
      return own === null || own === '0.0.0.0' || own === '::' ? null : own
    } finally {
      try { sock.close() } catch { /* not running */ }
    }
  } catch {
    return null
  }
}
