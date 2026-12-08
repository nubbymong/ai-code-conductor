import type { IBufferRange, ILink, ILinkHandler } from '@xterm/xterm'
import { isContextMenuGesture } from '../../lib/pointer'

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
 * and the macOS Ctrl + click menu gesture open nothing, aicc_planning#126).
 * `hover`/`leave` record the URI under the cursor so the right-click menu can
 * offer "Copy link address" for the exact link the linkifier matched (any
 * http/https URI — copy has no scheme gate; opening is https-gated in main).
 */
export interface TerminalLinkActions {
  /** Open the URI (renderer → shell.openExternal; main re-validates https-only). */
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
    // aicc_planning#126: xterm calls activate on the mouseup of ANY button over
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
// door: `openTerminalLink`, https only, with main checking again.

/** What a terminal link opens with, once it passed the door: the system
 *  browser, or (a sign-in tab's) the account's own window. */
export type TerminalLinkOpener = (href: string) => void

/**
 * PURE: the address a terminal link may open, or null. https only: http, a
 * file, a custom scheme or anything that does not parse opens nothing (main's
 * `safeExternalHttpsHref` checks again). The parsed, normalised address.
 */
export function terminalLinkHref(uri: string): string | null {
  if (typeof uri !== 'string') return null
  let u: URL
  try { u = new URL(uri) } catch { return null }
  return u.protocol === 'https:' ? u.href : null
}

/** The one door every terminal link opens through, found or marked. True
 *  when it opened (passed the https rule). */
export function openTerminalLink(uri: string, opener: TerminalLinkOpener): boolean {
  const href = terminalLinkHref(uri)
  if (!href) return false
  opener(href)
  return true
}

/** The part of xterm's buffer a marked link's text is read from. */
export interface LinkTextBuffer {
  getLine(y: number): { isWrapped: boolean; translateToString(trimRight?: boolean, startColumn?: number, endColumn?: number): string } | undefined
}

/**
 * PURE: the text a marked link SHOWS. xterm gives a marked link one range per
 * row (F11: at 60 columns the sign-in address is two links, one per row,
 * each with the whole target), so a row's own cells can be a piece of the
 * address. Where the range meets a row edge that xterm wrapped, the run of
 * non-space characters on the other side of the edge is joined on, row by
 * row, and never past a space: the address's own end.
 */
export function markedLinkShownText(buffer: LinkTextBuffer, range: IBufferRange, cols: number): string {
  const y = range.start.y - 1
  const line = buffer.getLine(y)
  if (!line) return ''
  let shown = line.translateToString(false, Math.max(0, range.start.x - 1), Math.max(0, range.end.x))
  // Back: the range starts the row, and this row continues the one above it.
  if (range.start.x <= 1) {
    for (let row = y; buffer.getLine(row)?.isWrapped && row > 0; row--) {
      const above = buffer.getLine(row - 1)?.translateToString(false, 0, cols) ?? ''
      const tail = /\S*$/.exec(above)?.[0] ?? ''
      shown = tail + shown
      if (tail.length < above.length) break
    }
  }
  // On: the range ends the row, and the row below continues it.
  if (range.end.x >= cols) {
    for (let row = y + 1; buffer.getLine(row)?.isWrapped; row++) {
      const below = buffer.getLine(row)?.translateToString(false, 0, cols) ?? ''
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
 * The text is read as the eye reads it, before either rule: look-alike forms
 * folded (NFKC: a fullwidth or one-dot-leader full stop is a `.`, a fullwidth
 * colon or slash is one), and the characters the eye cannot see (Unicode
 * category Cf: zero-width space and joiners, soft hyphen, word joiner,
 * byte-order mark, bidi marks) taken out, else `claude.ai` plus one of them
 * would match neither rule and open. A word with a character outside ASCII
 * (another script's letter that looks like a Latin one, an ideographic full
 * stop) is read as the browser reads it: it is a host when it parses as a
 * dotted one (punycode), and that host is the one compared.
 */
export function markedLinkMisleads(shown: string, target: string): boolean {
  const text = String(shown ?? '').replace(/\p{Cf}/gu, '').normalize('NFKC').trim()
  if (!text) return false
  const targetHost = hostOf(target)
  if (!targetHost) return true
  const schemed = (text.match(SCHEMED) ?? []).map((t) => t.replace(TRAILING_MARKS, ''))
  for (const token of schemed) {
    if (hostOf(token) !== targetHost) return true
    let same = target.startsWith(token)
    if (!same) {
      try { same = new URL(token).href === new URL(target).href } catch { same = false }
    }
    if (!same) return true
  }
  const noWww = (h: string) => h.toLowerCase().replace(/^www\./, '')
  for (const raw of text.split(/\s+/)) {
    // A word with a scheme was read above.
    if (raw.includes('://')) continue
    const word = raw.replace(LEADING_MARKS, '').replace(TRAILING_MARKS, '')
    const host = bareHostOf(word)
    if (host === null) continue
    if (FILE_TYPES.has(host.slice(host.lastIndexOf('.') + 1))) continue
    if (noWww(host) !== noWww(targetHost)) return true
    const at = word.search(/[/?#]/)
    const path = at >= 0 ? word.slice(at) : ''
    if (path.length > 0 && !target.toLowerCase().includes(path.toLowerCase())) return true
  }
  return false
}

/** What the marked-link handler needs from its terminal. */
export interface MarkedLinkActions extends TerminalLinkActions {
  /** The text the link's cells show, its wrapped rows joined (markedLinkShownText). */
  shownText: (range: IBufferRange) => string
}

/**
 * The terminal's `linkHandler` (xterm's option for links a program marks
 * itself, OSC 8). The same rules as a link the app finds: only a plain left
 * click opens (aicc_planning#126), and through `open`, the one door. A link
 * whose text shows another web address is not opened (markedLinkMisleads).
 * The hover records the link's real target, so the right-click menu's
 * "Copy link address" copies that, whatever the text shows. No confirm
 * question: xterm asks one only when no handler is set.
 */
export function createMarkedLinkHandler(actions: MarkedLinkActions): ILinkHandler {
  return {
    activate: (e: MouseEvent, uri: string, range: IBufferRange) => {
      if (e.button !== 0 || isContextMenuGesture(e)) return
      if (markedLinkMisleads(actions.shownText(range), uri)) return
      actions.open(uri)
    },
    hover: (_e: MouseEvent, uri: string) => actions.onHover(uri),
    leave: () => actions.onLeave(),
    // Only http and https reach the handler (xterm drops every other scheme
    // before it); the door then opens https only.
    allowNonHttpProtocols: false,
  }
}
