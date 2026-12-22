/**
 * 2.1.3-beta.42 (#854, ADR-069): a program in a terminal puts text on this
 * computer's clipboard by sending it to the terminal (OSC 52). It is how a copy
 * made in a program on another machine gets here. One rule for every assistant
 * and for a plain shell, on this computer or another machine. A program on
 * another machine is not trusted with this computer's clipboard, so each limit
 * here narrows the door:
 *  - a write only, never a read: a query is not answered;
 *  - the "c" selection alone;
 *  - text alone, at most PROGRAM_COPY_MAX_BYTES of it;
 *  - control characters other than tab and newline taken out;
 *  - from the tab in front of a focused window; and
 *  - only just after the user's own mouse release, right press or copy key in
 *    that tab.
 * The window decides (readProgramCopy, programCopyAllowed); main writes, and
 * checks the text's shape again (isProgramCopyText). What is copied is never
 * logged.
 */

/** The most bytes of text one write may put on the clipboard. */
export const PROGRAM_COPY_MAX_BYTES = 100_000
/** How soon after the user's own gesture a write is still taken. */
export const PROGRAM_COPY_GESTURE_MS = 2_000

/** The longest payload those bytes make in base64: a longer one is not decoded. */
const MAX_BASE64 = Math.ceil(PROGRAM_COPY_MAX_BYTES / 3) * 4
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
/** C0 controls but tab and newline, DEL, and the C1 controls. */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

export type ProgramCopy =
  /** No write: a query, an empty write or a malformed one. Nothing is done. */
  | { readonly kind: 'none' }
  /** A write the app does not take. */
  | { readonly kind: 'refused' }
  | { readonly kind: 'text'; readonly text: string }

const NONE: ProgramCopy = { kind: 'none' }
const REFUSED: ProgramCopy = { kind: 'refused' }

/** What the data of one OSC 52 (`<selection>;<base64>`) asks for. */
export function readProgramCopy(data: string): ProgramCopy {
  const at = data.indexOf(';')
  if (at < 0) return NONE
  const payload = data.slice(at + 1)
  // "?" asks to read the clipboard: never answered. An empty write would clear it.
  if (payload === '' || payload === '?') return NONE
  if (data.slice(0, at) !== 'c') return REFUSED
  if (payload.length > MAX_BASE64 || !BASE64.test(payload)) return REFUSED
  let decoded: string
  try {
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))
    if (bytes.length > PROGRAM_COPY_MAX_BYTES) return REFUSED
    // ignoreBOM: a leading byte order mark is part of what was copied.
    decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return REFUSED
  }
  const text = decoded.replace(CONTROLS, '')
  return text ? { kind: 'text', text } : REFUSED
}

/** Main's check of what the window asks it to write: text as readProgramCopy
 *  gives it, within the limit. */
export function isProgramCopyText(text: unknown): text is string {
  if (typeof text !== 'string' || text === '' || text.length > PROGRAM_COPY_MAX_BYTES) return false
  return text.replace(CONTROLS, '') === text && new TextEncoder().encode(text).length <= PROGRAM_COPY_MAX_BYTES
}

/** May a write be taken now? `sinceGestureMs` is how long ago the user's own
 *  gesture in that tab was, null where there was none. */
export function programCopyAllowed(at: { tabInFront: boolean; windowFocused: boolean; sinceGestureMs: number | null }): boolean {
  if (!at.tabInFront || !at.windowFocused || at.sinceGestureMs === null) return false
  return at.sinceGestureMs >= 0 && at.sinceGestureMs <= PROGRAM_COPY_GESTURE_MS
}

/** The keys, held with Ctrl, that every program in a terminal may copy on.
 *  Ctrl+Insert is not one: a terminal keeps it for its own copy. */
const COPY_CTRL_KEYS: readonly string[] = ['c']

/** Is this key press a copy key: Ctrl+C, or one the assistant's package
 *  declares (`own`, lowercase names held with Ctrl)? The caller asks for a key
 *  the terminal gave the program. */
export function isProgramCopyKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }, own?: readonly string[]): boolean {
  if (!e.ctrlKey || e.metaKey || e.altKey) return false
  const key = e.key.toLowerCase()
  return COPY_CTRL_KEYS.includes(key) || !!own?.includes(key)
}
