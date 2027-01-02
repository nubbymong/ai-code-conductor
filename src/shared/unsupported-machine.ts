// A machine the session helper has no build for (2.1.3-beta.45, the approved drawing): a notice, never an error, and
// one button that opens a new public issue with ONLY the system and the processor. Both come from the machine's own
// answer, so each is read against a short list of known words with a length limit; anything else is "other". Nothing
// else about a machine (address, user, name, path) ever reaches the text or the address.

export interface UnsupportedSystem {
  system: string
  processor: string
}

const LENGTH_MAX = 32

const SYSTEMS: Readonly<Record<string, string>> = {
  linux: 'Linux', darwin: 'macOS', macos: 'macOS', freebsd: 'FreeBSD', openbsd: 'OpenBSD', netbsd: 'NetBSD', windows: 'Windows', sunos: 'SunOS',
}
const PROCESSORS: Readonly<Record<string, string>> = {
  x86_64: 'x86-64', 'x86-64': 'x86-64', amd64: 'x86-64', i386: '32-bit x86', i486: '32-bit x86', i586: '32-bit x86', i686: '32-bit x86', x86: '32-bit x86', '32-bit x86': '32-bit x86',
  aarch64: 'arm64', arm64: 'arm64', armv6l: '32-bit ARM', armv7l: '32-bit ARM', armv8l: '32-bit ARM', arm: '32-bit ARM', '32-bit arm': '32-bit ARM',
  riscv64: 'riscv64', ppc64: 'ppc64', ppc64le: 'ppc64le', s390x: 's390x', mips64: 'mips64', loongarch64: 'loongarch64',
}

function known(table: Readonly<Record<string, string>>, v: unknown): string {
  if (typeof v !== 'string' || v.length > LENGTH_MAX) return 'other'
  const key = v.trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : 'other'
}

export function unsupportedSystemOf(os: unknown, arch: unknown): UnsupportedSystem {
  return { system: known(SYSTEMS, os), processor: known(PROCESSORS, arch) }
}

export const UNSUPPORTED_NEEDS = 'Remote sessions need 64-bit Linux, a Mac or Windows.'
export const unsupportedLine = (u: UnsupportedSystem): string => `${UNSUPPORTED_NEEDS} This machine runs ${u.system} on ${u.processor}.`
export const ASK_ON_GITHUB = 'Ask for it on GitHub'
export const GITHUB_NOTE = 'Sends only the system and processor, after you press Submit there.'
export const GITHUB_OPENED = 'Opened in your browser. It sends only the system and processor, after you press Submit there.'

const NEW_ISSUE = 'https://github.com/nubbymong/ai-code-conductor/issues/new'

/** The new issue, built again from the known words whatever it is given. */
export function unsupportedIssueUrl(u: UnsupportedSystem): string {
  const { system, processor } = unsupportedSystemOf(u.system, u.processor)
  const query = new URLSearchParams({
    title: `Remote sessions on ${system} (${processor})`,
    body: `I would like remote sessions on a machine the session helper has no build for.\n\nSystem: ${system}\nProcessor: ${processor}\n`,
  })
  return `${NEW_ISSUE}?${query.toString()}`
}
