import type { IBufferRange, ILink, ILinkHandler } from '@xterm/xterm'
import { isContextMenuGesture } from '../../lib/pointer'
import { terminalLinkHref } from '../../../shared/terminal-link'

/**
 * #21: decorate the links produced by WebLinksAddon so they DO NOT draw a hover
 * underline, then re-route their activation and record the hovered URI.
 *
 * Why the underline must go: under the WebGL renderer the link underline is a
 * separate overlay (LinkRenderLayer). While a selection drag crosses a link
 * cell, xterm's linkifier fires hide/show-underline on every mousemove and the
 * overlay tears down + redraws each frame, fighting the selection-highlight
 * repaint on the same pixels — the high-speed flicker users reported. A link
 * with `decorations.underline:false` fires no underline event (xterm gates the
 * event on that flag), so the overlay never churns. `pointerCursor:true` keeps
 * the hand cursor so links still read as clickable.
 *
 * Why wrap rather than reimplement: WebLinksAddon exposes no option for
 * decorations, and its `computeLink` (wrapped-line + wide-char aware URL
 * matching) is not exported. So the caller wraps `registerLinkProvider` for the
 * duration of `loadAddon` and passes each produced link set through here — we
 * reuse the addon's proven matching and only augment the ILink objects.
 *
 * `activate` is replaced so a plain left click opens via the OS browser (the
 * addon's default `window.open` is denied by the main window; other buttons
 * and the macOS Ctrl + click menu gesture open nothing).
 * `hover`/`leave` record the URI under the cursor so the right-click menu can
 * offer "Copy link address" for the exact link the linkifier matched (any
 * http/https URI — copy has no scheme gate; opening is gated in main to http
 * and https).
 */
export interface TerminalLinkActions {
  /** Open the URI (renderer → main's terminal-link channel; main re-validates: http and https only). */
  open: (uri: string) => void
  /** Record the URI under the cursor (for the context menu's Copy link item). */
  onHover: (uri: string) => void
  /** Clear the recorded hovered URI. */
  onLeave: () => void
}

export function decorateTerminalLinks(
  links: ILink[] | undefined,
  actions: TerminalLinkActions,
): ILink[] | undefined {
  if (!links) return undefined
  return links.map((link) => ({
    ...link,
    // BOTH decorations off (2026-09-02 hover-flicker fix). underline:false was
    // #562's selection-drag fix; pointerCursor is now false too because xterm's
    // Linkifier clears + re-asks the hovered link on EVERY rendered-viewport
    // change that touches its rows (leave -> class off -> async re-provide ->
    // class on). A Claude session re-renders continuously (spinner, input box,
    // statusline), so the hand cursor strobed at render cadence. The pointer
    // cursor is managed by createLinkHoverControl instead, which rides the same
    // hover/leave callbacks but debounces the leave, so the churn is invisible.
    decorations: { underline: false, pointerCursor: false },
    // xterm calls activate on the mouseup of ANY button over
    // a link, so a right-click (whose job is the menu with "Copy link address")
    // also opened the browser. Only a plain left click opens: not the right or
    // middle button, and not macOS Ctrl + click, the context-menu gesture.
    activate: (e: MouseEvent, uri: string) => {
      if (e.button !== 0 || isContextMenuGesture(e)) return
      actions.open(uri)
    },
    hover: (_e: MouseEvent, uri: string) => actions.onHover(uri),
    leave: () => actions.onLeave(),
  }))
}

/**
 * The class the hover control toggles for the hand cursor. APP-OWNED, and its
 * name is load-bearing: it must NEVER contain the substring "xterm-cursor".
 * Claude sessions carry a full-nuke stylesheet
 * (`.claude-session [class*="xterm-cursor"]` -> display:none !important,
 * terminalTheme.ts) that hides Claude's redundant terminal caret — and it
 * catches xterm's own `xterm-cursor-pointer` link class too. That collision is
 * what made the pre-fix hover flicker so VISIBLE: xterm strobed its pointer
 * class on the screen element at render cadence, and each strobe display:noned
 * the whole screen. terminalTheme.ts pairs this class with the cursor rule.
 */
export const LINK_HOVER_CLASS = 'ccc-link-hover'

/**
 * Owns the link-hover UI state OUTSIDE xterm's churn (2026-09-02 flicker fix):
 * the hand cursor (LINK_HOVER_CLASS on the terminal root — deliberately NOT
 * xterm's `xterm-cursor-pointer`, see above) and the URI the context menu's
 * "Copy link address" reads. `hover` applies both instantly; `leave` only
 * after `delayMs`, so the leave->re-hover cycle xterm fires on every viewport
 * re-render (spinner/statusline frames) never reaches the screen — a real
 * departure from the link is a single leave with nothing to cancel it, and the
 * cursor reverts after the short delay. The debounced URI also closes a latent
 * race: a right-click landing inside one of those churn gaps read null and
 * silently dropped the Copy-link menu item.
 */
export interface LinkHoverControl {
  hover: (uri: string) => void
  leave: () => void
  /** The URI under the cursor, stable through xterm's re-render churn. */
  current: () => string | null
  dispose: () => void
}

/** The class xterm puts on its screen while a link with its own hand cursor
 *  is hovered. A marked link (OSC 8) always has it (xterm gives those no way
 *  to turn it off), and terminalTheme.ts hides every element of a Claude
 *  tab whose class names a cursor, the screen with that class included. */
export const XTERM_POINTER_CLASS = 'xterm-cursor-pointer'

export function createLinkHoverControl(
  getElement: () => HTMLElement | null,
  delayMs = 150,
): LinkHoverControl {
  let uri: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = () => { if (timer !== null) { clearTimeout(timer); timer = null } }
  const clear = () => {
    uri = null
    getElement()?.classList.remove(LINK_HOVER_CLASS)
  }
  return {
    hover: (u) => {
      cancel()
      uri = u
      const el = getElement()
      el?.classList.add(LINK_HOVER_CLASS)
      // xterm added its own hand cursor's class to the screen just before
      // this call (the same call, so nothing is painted between): it goes,
      // so a hovered marked link never blanks a Claude tab, and the hand
      // above is the one cursor (plan 2.1.3-beta.32, L9.1).
      if (typeof el?.querySelector === 'function') el.querySelector('.xterm-screen')?.classList.remove(XTERM_POINTER_CLASS)
    },
    leave: () => {
      cancel()
      timer = setTimeout(() => { timer = null; clear() }, delayMs)
    },
    current: () => uri,
    dispose: () => { cancel(); clear() },
  }
}

// ---- one door for every terminal link (plan 2.1.3-beta.32, D50) ----------
//
// A terminal shows links two ways. The app FINDS a plain web address in the
// text (WebLinksAddon, decorated above). A program can also MARK a link
// itself, with the OSC 8 escape (Claude Code's sign-in address is one: fact
// F11, tests/fixtures/b32-capture). xterm hands a marked link to the
// terminal's `linkHandler` option; with none set it asked its own confirm
// question and then opened a window the app's main window refuses, so a click
// on the sign-in address did nothing useful. Both kinds now open through one
// door: `openTerminalLink`, http and https only (https only before 2.1.3-beta.42:
// MACU42 pull request 1), with main checking again.

/** What a terminal link opens with, once it passed the door: the system
 *  browser, or (a sign-in tab's) the account's own window. */
export type TerminalLinkOpener = (href: string) => void

/**
 * PURE: the address a terminal link may open, or null. http and https only: a
 * file, a custom scheme or anything that does not parse opens nothing, and
 * neither does an http address with a user name or a password in it. The rule
 * is shared with main (src/shared/terminal-link.ts), which asks it again on
 * its own channel. The parsed, normalised address.
 */
export { terminalLinkHref }

/** The one door every terminal link opens through, found or marked. True
 *  when it opened (passed the rule). One that did not is said to `refused`,
 *  once, with the text it was given: a refusal is never silence. */
export function openTerminalLink(uri: string, opener: TerminalLinkOpener, refused?: (uri: string) => void): boolean {
  const href = terminalLinkHref(uri)
  if (!href) {
    refused?.(uri)
    return false
  }
  opener(href)
  return true
}

/** One cell of a buffer row, as xterm's own cell (IBufferCell) reads. */
export interface LinkTextCell {
  getChars(): string
  /** 0 for the cell after a wide character's first. */
  getWidth(): number
  /** Not 0 when the cell is drawn as nothing (the hidden attribute, SGR 8). */
  isInvisible(): number
}

/** One row of the buffer a marked link's text is read from. */
export interface LinkTextLine {
  isWrapped: boolean
  readonly length: number
  getCell(x: number): LinkTextCell | undefined
}

/** The part of xterm's buffer a marked link's text is read from. */
export interface LinkTextBuffer {
  getLine(y: number): LinkTextLine | undefined
}

/** A row's cells from column `from` up to (not including) `to`, as the eye
 *  reads them: a cell drawn as nothing (SGR 8) is a space, an empty cell is a
 *  space, the second cell of a wide character is skipped. */
function rowText(line: LinkTextLine, from: number, to: number): string {
  let out = ''
  const end = Math.min(to, line.length)
  for (let x = Math.max(0, from); x < end; x++) {
    const cell = line.getCell(x)
    if (!cell) break
    if (cell.getWidth() === 0) continue
    out += cell.isInvisible() ? ' ' : cell.getChars() || ' '
  }
  return out
}

/**
 * PURE: the text a marked link SHOWS. xterm gives a marked link one range per
 * row (F11: at 60 columns the sign-in address is two links, one per row,
 * each with the whole target), so a row's own cells can be a piece of the
 * address. Where the range meets a row edge that xterm wrapped, the run of
 * non-space characters on the other side of the edge is joined on, row by
 * row, and never past a space: the address's own end. The text is read as the
 * eye sees it: a cell drawn as nothing (the hidden attribute, SGR 8) is read
 * as a space, in the range and in the rows joined on, so characters the
 * program hides are no part of the label, and a hidden prefix or suffix
 * neither joins a word to the host beside it nor stands in for one. Best
 * effort: it reads what the buffer holds with that attribute applied, and its
 * known gaps are tracked privately (#320).
 */
export function markedLinkShownText(buffer: LinkTextBuffer, range: IBufferRange, cols: number): string {
  const y = range.start.y - 1
  const line = buffer.getLine(y)
  if (!line) return ''
  const read = (row: number): string => {
    const l = buffer.getLine(row)
    return l ? rowText(l, 0, cols) : ''
  }
  let shown = rowText(line, Math.max(0, range.start.x - 1), Math.max(0, range.end.x))
  // Back: the range starts the row, and this row continues the one above it.
  if (range.start.x <= 1) {
    for (let row = y; buffer.getLine(row)?.isWrapped && row > 0; row--) {
      const above = read(row - 1)
      const tail = /\S*$/.exec(above)?.[0] ?? ''
      shown = tail + shown
      if (tail.length < above.length) break
    }
  }
  // On: the range ends the row, and the row below continues it.
  if (range.end.x >= cols) {
    for (let row = y + 1; buffer.getLine(row)?.isWrapped; row++) {
      const below = read(row)
      const head = /^\S*/.exec(below)?.[0] ?? ''
      shown += head
      if (head.length < below.length) break
    }
  }
  return shown
}

/** A host as two addresses are compared: lower case, no trailing dot. */
function hostOf(href: string): string | null {
  try {
    return new URL(href).hostname.toLowerCase().replace(/\.$/, '') || null
  } catch {
    return null
  }
}

/** A word that reads as a bare web address: a host (two labels or more,
 *  letters last) and an optional port and path. */
const BARE_ADDRESS = /^(?:www\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9])\.?(?::\d{1,5})?(?:[/?#]\S*)?$/i
/** A token with a scheme: `https://...`, `http://...`, `ftp://...`. */
const SCHEMED = /[a-z][a-z0-9+.-]*:\/\/\S+/gi
/** Marks a sentence puts after an address, never part of it: the ASCII ones,
 *  curly quotes and guillemets, CJK brackets, the ideographic comma and full
 *  stop. */
const TRAILING_MARKS = /[)\]}>,.;:!?'"\u2019\u201D\u00BB\u203A\u300D\u300F\u3011\u3009\u300B\u3015\u3001\u3002]+$/
/** Marks a sentence puts before an address, never part of it. */
const LEADING_MARKS = /^[([{<'"\u2018\u201C\u00AB\u2039\u300C\u300E\u3010\u3008\u300A\u3014]+/
/** A character outside ASCII. */
const NON_ASCII = /[^\x00-\x7f]/
/** A host as the browser spells it (punycode for a non-ASCII one): two labels
 *  or more, letters first in the last, as BARE_ADDRESS reads a host. */
const DOTTED_HOST = /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9]$/
/**
 * Last labels that are file types and no web domain's (no such top-level
 * domain exists), so a dotted name ending in one is a file or a product name
 * (`Node.js`, `package.json`), never an address a label could pass off.
 * Only names that no top-level domain has are here: `.md`, `.sh`, `.py`,
 * `.zip` are real domains, so a name ending in one still reads as a host.
 */
const FILE_TYPES = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'json', 'txt', 'html', 'htm', 'css', 'scss', 'yml', 'yaml', 'toml'])
/** Letters and symbols the eye reads as a full stop, a slash or a colon that
 *  neither NFKC nor the browser's host mapping turns into one: Lisu letter
 *  tone mya ti, middle dot, Greek ano teleia, hyphenation point, bullet and
 *  dot operators, Syriac full stops, runic punctuation, word separator middle
 *  dot (dots); division, fraction and big solidus (slashes); ratio, modifier
 *  letter colon and triangular colon (colons). The Greek one reaches this
 *  list as the middle dot (NFKC folds it first); it stays listed so a change
 *  in that folding cannot drop it. Not in the lists, on purpose: the katakana
 *  middle dot (U+30FB), the ordinary separator of Japanese words, which would
 *  turn honest Japanese labels into hosts. */
const DOT_LOOKALIKES = /[\uA4F8\u00B7\u0387\u2027\u2219\u22C5\u0701\u0702\u16EB\u2E31]/g
const SLASH_LOOKALIKES = /[\u2215\u2044\u29F8]/g
const COLON_LOOKALIKES = /[\u2236\uA789\u02D0]/g
/** A label as a host writes a middle one (letters, digits, hyphens, none at
 *  an end) and its last (letters first, as BARE_ADDRESS reads it). */
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i
const HOST_LAST_LABEL = /^[a-z][a-z0-9-]*[a-z0-9]$/i

/** A label without the hyphens at its ends (a host has none; a hidden or
 *  stray one beside an address must not hide it). Linear: no backtracking. */
function trimHyphens(label: string): string {
  let from = 0
  let to = label.length
  while (from < to && label[from] === '-') from++
  while (to > from && label[to - 1] === '-') to--
  return label.slice(from, to)
}

/** Every dotted host a word holds, WHEREVER it sits in it: a run of the
 *  characters an address is written with (letters, digits, dots, hyphens),
 *  cut at any other character (an underscore, a tilde, an at sign, a letter
 *  outside ASCII, an object-replacement character), read as
 *  BARE_ADDRESS reads a host. Lower case. It fails closed where bareHostOf
 *  does not look: `claude.ai_` is no bare address as a whole word, and the
 *  host is in it all the same. Linear in the word (no nested backtracking). */
function hostsWithin(word: string): string[] {
  const hosts: string[] = []
  for (const run of word.match(/[a-z0-9.-]+/gi) ?? []) {
    const labels = run.split('.').map(trimHyphens)
    let first = -1
    let last = -1
    const close = (): void => {
      if (first >= 0 && last > first) hosts.push(labels.slice(first, last + 1).join('.').toLowerCase())
      first = -1
      last = -1
    }
    labels.forEach((label, i) => {
      if (!HOST_LABEL.test(label)) { close(); return }
      if (first < 0) first = i
      if (HOST_LAST_LABEL.test(label)) last = i
    })
    close()
  }
  return hosts
}

/** The host a word of a label shows, lower case, or null when it shows none.
 *  An ASCII word is a host when it reads as a bare address (BARE_ADDRESS). A
 *  word with a character outside ASCII is one when the browser's own parse of
 *  it (`https://` + the word) gives a dotted host, in the form the browser
 *  goes to (punycode), so `claude.ai` with a Cyrillic first letter
 *  (U+0441) is `xn--laude-0ye.ai`; a target's host is compared in that form
 *  too. */
function bareHostOf(word: string): string | null {
  const bare = BARE_ADDRESS.exec(word)
  if (bare) return bare[1].toLowerCase()
  if (!NON_ASCII.test(word)) return null
  const host = hostOf(`https://${word}`)
  return host !== null && DOTTED_HOST.test(host) ? host : null
}

/** The part of a word before the last at sign of its authority (the text up to
 *  the first slash, question mark, hash or backslash), or ''. The browser reads
 *  it as a user name and password and goes to the host after it; for a word
 *  with a character outside ASCII (bareHostOf's parse) that host is all that is
 *  kept, so a host written there (`a.b@` + a non-ASCII host) is read here. A
 *  bare ASCII address has no at sign in its authority. */
function userinfoOf(word: string): string {
  const authority = word.slice(0, word.search(/[/?#\\]|$/))
  const at = authority.lastIndexOf('@')
  return at > 0 ? authority.slice(0, at) : ''
}

/** A string as the eye reads the characters drawn as a full stop, a slash or a
 *  colon (the look-alikes NFKC leaves alone). */
function mapLookalikes(s: string): string {
  return s.replace(DOT_LOOKALIKES, '.').replace(SLASH_LOOKALIKES, '/').replace(COLON_LOOKALIKES, ':')
}

/**
 * PURE: does a marked link's text show one web address while its target is
 * another (A10)? Then it is not opened. Text that shows no address (a label,
 * a file name, a piece of the address on a wrapped row) misleads nobody.
 *   - Each address with a scheme in the text must be the target itself, or
 *     its start, on the target's own host (so `https://claude.ai` over
 *     `https://claude.ai.example.org` misleads).
 *   - Each word of the text that is a bare address (`claude.ai/x`, alone or
 *     in a sentence: `Sign in at claude.ai`) must name the target's host, and
 *     its path must be in the target. This fails closed: any dotted name
 *     reads as a host (`README.md` too), so such a label over another host
 *     is not opened, even where the target's path holds it. Only a name whose
 *     last part is a file type no domain has (FILE_TYPES: `Node.js`) is not
 *     taken for one.
 *   - A word that is no bare address as a whole but HOLDS a host (a run of
 *     address characters cut at any other character: `claude.ai_`,
 *     `claude.ai~`, `claude.ai@x`, `x_claude.ai`) is read the same way, each
 *     host in it against the target's. So is the part before the last at
 *     sign of a word with a character outside ASCII, which the browser's
 *     parse of the word drops as a user name (`claude.ai@` + a non-ASCII
 *     host); the rest of such a word is read as a whole, so an honest name
 *     with a non-ASCII letter (a `b`, a u-umlaut, `cher.de`) is no host in
 *     pieces.
 * The text is read as the eye reads it, before either rule: the cells the
 * terminal draws as nothing (the hidden attribute, SGR 8) are spaces
 * (markedLinkShownText); look-alike forms folded (NFKC: a fullwidth or
 * one-dot-leader full stop is a `.`, a fullwidth colon or slash is one); the
 * characters the eye cannot see (Unicode category Cf: zero-width space and
 * joiners, soft hyphen, word joiner, byte-order mark, bidi marks) taken out,
 * else `claude.ai` plus one of them would match neither rule and open; and
 * the letters and symbols drawn as a full stop, slash or colon that NFKC
 * leaves alone (DOT_LOOKALIKES and the two after it) turned into it. A word
 * with a character outside ASCII (another script's letter that looks like a
 * Latin one) is read as the browser reads it: it is a host when it parses as
 * a dotted one (punycode), and that host is the one compared. The target is
 * read the same way for an address with a scheme: its escapes decoded and its
 * look-alikes mapped, so a label that shows exactly what the target holds is
 * honest.
 *
 * Best effort. It reads the text of the link's own cells as the buffer holds
 * it, with the attribute above applied, and it fails closed where it can; it
 * is not a proof that a label shows what its target is, and its known gaps
 * are tracked privately (#320). The hover and "Copy link address" always give
 * the real target.
 */
export function markedLinkMisleads(shown: string, target: string): boolean {
  const text = mapLookalikes(String(shown ?? '').replace(/\p{Cf}/gu, '').normalize('NFKC')).trim()
  if (!text) return false
  const targetHost = hostOf(target)
  if (!targetHost) return true
  // Each address with a scheme, read here and taken out of the text for the
  // words below: what stands round such a token is a word like any other, so
  // `claude.ai_` before `https://...` is not skipped with it. One pass.
  const schemed: string[] = []
  const rest = text.includes('://') ? text.replace(SCHEMED, (t) => { schemed.push(t.replace(TRAILING_MARKS, '')); return ' ' }) : text
  // The target as the browser shows it: its escapes decoded (a label of
  // `/wiki/<kanji>` is honest over the same path percent-encoded), and read
  // as the token was, a look-alike dot, slash or colon as the one it looks like.
  let decoded = target
  try { decoded = decodeURI(target) } catch { /* not valid: the raw target only */ }
  const targetRead = mapLookalikes(decoded)
  for (const token of schemed) {
    if (hostOf(token) !== targetHost) return true
    let same = target.startsWith(token) || targetRead.startsWith(token)
    if (!same) {
      try { same = new URL(token).href === new URL(target).href } catch { same = false }
    }
    if (!same) return true
  }
  const noWww = (h: string) => h.toLowerCase().replace(/^www\./, '')
  const isFileName = (h: string) => FILE_TYPES.has(h.slice(h.lastIndexOf('.') + 1))
  const targetLower = target.toLowerCase()
  const targetDecoded = decoded.toLowerCase()
  for (const raw of rest.split(/\s+/)) {
    const word = raw.replace(LEADING_MARKS, '').replace(TRAILING_MARKS, '')
    const host = bareHostOf(word)
    if (host === null) {
      for (const inner of hostsWithin(word)) {
        if (isFileName(inner)) continue
        if (noWww(inner) !== noWww(targetHost)) return true
      }
      continue
    }
    // The browser's parse of a word with a character outside ASCII drops its
    // user name and password, so a host written there is read here.
    for (const inner of hostsWithin(userinfoOf(word))) {
      if (!isFileName(inner) && noWww(inner) !== noWww(targetHost)) return true
    }
    if (isFileName(host)) continue
    if (noWww(host) !== noWww(targetHost)) return true
    const at = word.search(/[/?#]/)
    const path = at >= 0 ? word.slice(at).toLowerCase() : ''
    if (path.length > 0 && !targetLower.includes(path) && !targetDecoded.includes(path)) return true
  }
  return false
}

/** What the marked-link handler needs from its terminal. */
export interface MarkedLinkActions extends TerminalLinkActions {
  /** The text the link's cells show, its wrapped rows joined (markedLinkShownText). */
  shownText: (range: IBufferRange) => string
  /** A plain left click this handler did not open, because the link's text
   *  shows another web address (the target is given): said, never dropped. */
  refused?: (uri: string) => void
}

/**
 * The terminal's `linkHandler` (xterm's option for links a program marks
 * itself, OSC 8). The same rules as a link the app finds: only a plain left
 * click opens, and through `open`, the one door. A link
 * whose text shows another web address is not opened (markedLinkMisleads).
 * The hover records the link's real target, so the right-click menu's
 * "Copy link address" copies that, whatever the text shows. No confirm
 * question: xterm asks one only when no handler is set.
 */
export function createMarkedLinkHandler(actions: MarkedLinkActions): ILinkHandler {
  return {
    activate: (e: MouseEvent, uri: string, range: IBufferRange) => {
      if (e.button !== 0 || isContextMenuGesture(e)) return
      if (markedLinkMisleads(actions.shownText(range), uri)) {
        actions.refused?.(uri)
        return
      }
      actions.open(uri)
    },
    hover: (_e: MouseEvent, uri: string) => actions.onHover(uri),
    leave: () => actions.onLeave(),
    // Only http and https reach the handler (xterm drops every other scheme
    // before it); the door then opens those two and no other.
    allowNonHttpProtocols: false,
  }
}
