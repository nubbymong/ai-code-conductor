// What a running sign-in prints, as every surface reads it: the lines kept, the
// address it asks the user to open, the code to enter there (a device sign-in),
// and how that address opens. Read from the output only, never made up, and
// never logged.

import type { SignInMethod } from '../../shared/providers'

/** The newest lines kept of a sign-in's output. */
export const SIGN_IN_MAX_LINES = 200

const URL_RE = /https?:\/\/[^\s"'<>]+/g
// A device code as CLIs print it: groups of capitals and digits joined by
// hyphens ("ABCD-EFGH").
const CODE_RE = /\b[A-Z0-9]{4,}(?:-[A-Z0-9]{4,})+\b/g
const ONLY_AN_ADDRESS_RE = /^\s*(https?:\/\/[^\s"'<>]+)\s*$/
const ONLY_A_CODE_RE = /^\s*([A-Z0-9]{4,}(?:-[A-Z0-9]{4,})+)\s*$/

function lastMatch(lines: readonly string[], re: RegExp): string | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(re)
    if (m && m.length) return m[m.length - 1]
  }
  return undefined
}

/** The lines so far, then the text just printed: blank lines left out, the
 *  newest SIGN_IN_MAX_LINES kept. */
export function appendSignInOutput(lines: readonly string[], text: string): string[] {
  return [...lines, ...text.split(/\r?\n/).filter((l) => l.trim() !== '')].slice(-SIGN_IN_MAX_LINES)
}

/** Which line holds only a device code: the first after the newest address that has one below it, -1 where none does. */
function codeLineOf(lines: readonly string[]): number {
  let at = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (at >= 0 && lines[i].search(URL_RE) >= 0) return at
    if (ONLY_A_CODE_RE.test(lines[i])) at = i
  }
  return at
}

/** The address to open, http or https: the newest on a line of its own, else the last one printed. A device sign-in's
 *  stands above its code, as the two go together. */
export function signInAddress(lines: readonly string[], method: SignInMethod | null): string | undefined {
  const above = method === 'device' ? lines.slice(0, Math.max(0, codeLineOf(lines))) : []
  for (const said of [above, lines]) {
    const found = lastMatch(said, ONLY_AN_ADDRESS_RE) ?? lastMatch(said, URL_RE)
    if (found) return found
  }
  return undefined
}

/** The code to enter at that address: a device sign-in's only. A line that holds nothing else is it, the first after the
 *  newest address that has one below it: an id inside a sentence, or one printed later, is no code. Where no line holds
 *  only a code, the first one printed from the newest address on. */
export function signInCode(lines: readonly string[], method: SignInMethod | null): string | undefined {
  if (method !== 'device') return undefined
  const alone = codeLineOf(lines)
  if (alone >= 0) return lines[alone].trim()
  let from = lines.length - 1
  while (from > 0 && lines[from].search(URL_RE) < 0) from--
  // What stands inside an address is no code.
  const said = lines.map((line) => line.replace(URL_RE, ' '))
  for (const line of said.slice(Math.max(0, from))) {
    const code = line.match(CODE_RE)?.[0]
    if (code) return code
  }
  return lastMatch(said, CODE_RE)
}

/** The host an address of a sign-in goes to; '' where it is no address. */
export function signInHost(url: string): string {
  try { return new URL(url).host } catch { return '' }
}

/** Whether an address may be opened from the app: https only, and none that carries a name or a password before its host. */
export function signInAddressOpens(url: string | undefined): url is string {
  if (!url) return false
  try {
    const { protocol, username, password } = new URL(url)
    return protocol === 'https:' && !username && !password
  } catch {
    return false
  }
}

/**
 * The sign-in address a running sign-in shows opens, when pressed, through
 * main's door for the account (accountWeb.openRegistrySignInLink): a private
 * window of the default browser, else the normal browser with its one short
 * reason (`onNote`). A door that is missing or fails opens the system browser,
 * so a press is never lost. Https only.
 */
export function openSignInAddress(accountId: string | null, url: string, onNote: (note: string | null) => void): void {
  if (!signInAddressOpens(url)) return
  const api = window.electronAPI
  const toSystem = (): void => { void api?.shell?.openExternal?.(url) }
  const toDoor = api?.accountWeb?.openRegistrySignInLink
  if (!accountId || typeof toDoor !== 'function') { toSystem(); return }
  void Promise.resolve(toDoor(accountId, url)).then((r) => {
    if (r?.ok === true) { onNote(r.via === 'system' ? r.reason : null); return }
    toSystem()
  }, toSystem)
}
