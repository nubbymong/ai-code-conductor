/**
 * Which addresses a link in a terminal may open (2.1.3-beta.42, MACU42 pull
 * request 1, #788).
 *
 * SECURITY CONTROL, the terminal's own door. A program prints the address, so
 * the text is whatever a program (or a file it printed, or the machine it ran
 * on) put there. `shell.openExternal` hands what it is given to the OS URL
 * handler, so only a clean, fully parsed http or https address is ever handed
 * on, in the one spelling the browser goes to.
 *
 * This is NOT `safeExternalHttpsHref` (safe-url.ts). That stays https only for
 * every other caller: sign-in, artifacts, GitHub, the in-app pages, and the
 * account door of a sign-in tab. Nothing here loosens it, and nothing a window
 * sends can: main asks this rule itself on a channel of its own
 * (ipc/terminal-link-handlers.ts), and the window asks it first only to say
 * why a link did not open.
 *
 * Pure, and free of Electron and of Node modules, so the window and main
 * share it.
 */

/** What main answers a window that asked for a terminal link to be opened. */
export type TerminalLinkAnswer =
  | { opened: true }
  | { opened: false; why: TerminalLinkWhy }

/** Why a terminal link was not opened. 'other-machine': the address names the
 *  computer it is read on (localhost, 127.0.0.1) and the link was printed in a
 *  session on another machine, so it is that machine's, not this computer's.
 *  'refused': anything else (not http or https, not an address, credentials
 *  before the host of an http one, a window that named no session, or the
 *  system's own refusal). */
export type TerminalLinkWhy = 'other-machine' | 'refused'

/**
 * The address a terminal link may open, or null: http and https, parsed and
 * normalised. Any other scheme (a file, javascript, data, ws, a custom one),
 * text that does not parse, and anything that is not a string open nothing.
 *
 * An http address with a user name or a password opens nothing: they would go
 * over the wire in the clear, and the text before the at sign reads as a host
 * (`http://localhost:3000@host/` goes to `host`). An https one with them opens
 * as it did before http opened at all (nothing that worked is taken away).
 *
 * The WHATWG parser drops a tab, a line feed or a carriage return anywhere in
 * the text and the C0 controls and spaces at its ends, folds the host to the
 * form the browser goes to (lower case; punycode for another script; an IPv4
 * short form, hexadecimal or whole number as dotted decimal), and refuses a
 * host with a space, an empty one and a port over 65535. What comes back is
 * that parse's own `href`, never the text it was given.
 */
export function terminalLinkHref(uri: unknown): string | null {
  if (typeof uri !== 'string') return null
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return null
  }
  if (u.protocol === 'https:') return u.href
  if (u.protocol === 'http:' && u.username === '' && u.password === '') return u.href
  return null
}

/** An IPv4 address, its four numbers, read as this computer's own. */
function ipv4IsOwn(a: number, b: number, c: number, d: number): boolean {
  // 127.0.0.0/8 is the loopback; 0.0.0.0 reaches this computer's own services
  // on Linux and macOS, and a dev server printed with it is its own too.
  return a === 127 || (a === 0 && b === 0 && c === 0 && d === 0)
}

/** The eight groups of an IPv6 host as the parser writes it (hex groups, at
 *  most one `::`, no embedded dotted address), or null. */
function groupsOf(v6: string): number[] | null {
  const halves = v6.split('::')
  if (halves.length > 2) return null
  const part = (s: string): string[] => (s === '' ? [] : s.split(':'))
  const head = part(halves[0])
  const tail = halves.length === 2 ? part(halves[1]) : []
  if (halves.length === 1 && head.length !== 8) return null
  const fill = 8 - head.length - tail.length
  if (fill < 0) return null
  const groups = [...head, ...new Array<string>(fill).fill('0'), ...tail]
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null
  return groups.map((g) => parseInt(g, 16))
}

/** An IPv6 host (without its brackets) read as this computer's own: `::1`,
 *  `::`, and an IPv4 address of the two above written inside an IPv6 one
 *  (`::ffff:127.0.0.1`, which the parser writes `::ffff:7f00:1`). */
function ipv6IsOwn(v6: string): boolean {
  const g = groupsOf(v6)
  if (!g) return false
  if (!g.slice(0, 5).every((n) => n === 0)) return false
  const bytes = [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff] as const
  if (g[5] === 0xffff) return ipv4IsOwn(...bytes)
  if (g[5] !== 0) return false
  if (g[6] === 0 && g[7] === 1) return true
  // `::` itself, and the old IPv4-compatible form (`::7f00:1`).
  return ipv4IsOwn(...bytes)
}

/**
 * Does this address name the computer it is read on? `localhost` and any name
 * under it (RFC 6761: `app.localhost`), 127.0.0.0/8, 0.0.0.0, `[::1]`, `[::]`
 * and an IPv4 address of those inside an IPv6 one, in any spelling the parser
 * folds to them (`LOCALHOST.`, `127.1`, `2130706433`, `[0:0:0:0:0:0:0:1]`).
 *
 * A link printed in a session on ANOTHER machine that names such an address is
 * that machine's, not this computer's: opening it here shows the wrong thing or
 * nothing, so it is not opened. Only the host is read: `localhost` in a path or
 * a query is none, and a name that merely starts or ends like one
 * (`localhost.example.org`, `notlocalhost`) is another computer's. A name that a
 * resolver points at the loopback (a service that answers every sub-domain with
 * 127.0.0.1) cannot be known here, and is not read as one.
 */
export function isThisMachinesOwnAddress(href: unknown): boolean {
  if (typeof href !== 'string') return false
  let host: string
  try {
    host = new URL(href).hostname.toLowerCase()
  } catch {
    return false
  }
  if (host.endsWith('.')) host = host.slice(0, -1)
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host.startsWith('[') && host.endsWith(']')) return ipv6IsOwn(host.slice(1, -1))
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  return v4 !== null && ipv4IsOwn(Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4]))
}
