/**
 * How a session's terminal looks, whether it draws a cursor and how its links open, for the terminal of a tab and for
 * the second one that shows its earlier lines (terminalReader.ts, #848): one function each, so the two cannot differ.
 * Nothing else of the tab's terminal is here: not the program's clipboard write, the gestures, the title or the tmux
 * wheel.
 */
import type { ILinkProvider, ITerminalOptions, Terminal } from '@xterm/xterm'
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { TerminalSettings } from '../../stores/settingsStore'
import { getTerminalTheme } from './terminalTheme'
import { terminalLiveFontOptions } from './liveTerminalFont'
import { createMarkedLinkHandler, decorateTerminalLinks, markedLinkShownText, type LinkHoverControl } from './terminalLinks'

export interface TerminalLooks {
  ts: TerminalSettings
  scrollback: number
}

export function terminalLooks({ ts, scrollback }: TerminalLooks): ITerminalOptions {
  // The same options the font wait loaded its faces from (terminalFont.ts), and the ones a committed change sets on
  // the live terminal (lane TFONT, terminal/liveTerminalFont.ts).
  const font = terminalLiveFontOptions(ts)
  return {
    theme: getTerminalTheme(ts.background),
    fontFamily: font.fontFamily,
    fontSize: font.fontSize,
    // Default 450, a variable-font instance (see TERMINAL_FONT_WEIGHT_DEFAULT).
    fontWeight: font.fontWeight as import('@xterm/xterm').FontWeight,
    fontWeightBold: font.fontWeightBold as import('@xterm/xterm').FontWeight,
    lineHeight: font.lineHeight,
    cursorBlink: ts.cursorBlink ?? true,
    cursorStyle: ts.cursorStyle || 'bar',
    // 1px is a HiDPI hairline that reads as "no caret"; 2px is a visible bar.
    cursorWidth: 2,
    // A hollow caret when unfocused, so the input point stays visible after focus shifts to the sidebar/config/input
    // bar. An agent session's terminal draws none of these (keepAgentCursorHidden).
    cursorInactiveStyle: 'outline',
    scrollback,
    allowTransparency: true,
    // Light mode only: enforce a minimum contrast ratio so Claude's dim, dark-theme-tuned greys (e.g. "Shell cwd was
    // reset") stay readable on the light terminal background. xterm darkens only text that fails the ratio; the
    // background and already-readable colours are untouched. 1 (off) in dark mode, where Claude's colours already
    // contrast well, so dark rendering is unchanged. Kept in lockstep on theme flips (TerminalView).
    minimumContrastRatio: document.documentElement.getAttribute('data-theme') === 'light' ? 4.5 : 1,
    // macOS: Option+drag selects over a program tracking the mouse, as Shift+drag does elsewhere (TerminalContextMenu
    // names the key).
    macOptionClickForcesSelection: true,
  }
}

/**
 * An agent session's terminal draws no cursor of its own. While an assistant repaints its screen the terminal's cursor
 * stands wherever the last write ended, so xterm's showed as a stray square that jumped about. The terminal's own
 * cursor-hidden state is held on there: neither renderer then draws or paints anything at the cursor, so the letter
 * under it is drawn as the program wrote it, whatever Cursor Style, blink or shape is asked for. Only the look goes:
 * the cursor's place stays the program's, for the screen's readers and for the box an input method types into. A plain
 * terminal keeps its cursor and is not touched.
 *
 * The state itself is held, because a program shows the cursor in several ways (ESC [ ? 25 h alone or in a list with
 * other modes, a soft reset) and a hide written after each could land inside a sequence cut between two writes. xterm
 * has no public option for it. The WebGL addon reads the same field the same way. A new xterm version that moves the
 * field is seen by terminal-agent-cursor.test.ts, a new addon that reads another by the picture in terminal-graphics.spec.ts.
 */
export function keepAgentCursorHidden(term: Terminal, shellOnly: boolean): void {
  if (shellOnly) return
  const state = (term as unknown as { _core?: { coreService?: object } })._core?.coreService
  if (state) Object.defineProperty(state, 'isCursorHidden', { configurable: true, enumerable: true, get: () => true, set: () => {} })
}

export interface LinkDoor {
  open: (uri: string) => void
  /** A marked link whose text shows another address, or one that is not http or https. */
  refused: () => void
  hover: LinkHoverControl
}

/**
 * Every link a terminal shows, found or marked, goes through one door.
 *
 * #21: WebLinksAddon detects http/https URLs (wrapped-line + wide-char aware) but registers them with xterm-owned hover
 * decorations, which xterm strobes at render cadence (it clears + re-asks the hovered link on every viewport
 * re-render). The addon has no decorations option and its matcher is not exported, so registerLinkProvider is wrapped
 * for the duration of loadAddon and each produced link set passed through decorateTerminalLinks: BOTH decorations off
 * (underline: the #562 selection flicker; pointerCursor: the 2026-09-02 hover flicker), activation routed to the one
 * door (the addon's default window.open is denied), and hover/leave feeding the LinkHoverControl, which owns the hand
 * cursor and the Copy link address. Restored immediately after.
 *
 * Links a program marks itself (OSC 8, as Claude Code's sign-in address is: fact F11) come to xterm's linkHandler
 * option. With none set, xterm asked its own confirm question and opened a window the app refuses. The hover feeds the
 * same record as a found link's, so "Copy link address" copies the marked link's real target.
 */
export function installTerminalLinks(term: Terminal, door: LinkDoor): void {
  term.options.linkHandler = createMarkedLinkHandler({
    open: door.open,
    refused: door.refused,
    onHover: (uri) => door.hover.hover(uri),
    onLeave: () => door.hover.leave(),
    shownText: (range) => markedLinkShownText(term.buffer.active, range, term.cols),
  })
  const originalRegister = term.registerLinkProvider.bind(term)
  ;(term as unknown as { registerLinkProvider: (p: ILinkProvider) => { dispose(): void } }).registerLinkProvider = (
    provider: ILinkProvider,
  ) => {
    const wrapped: ILinkProvider = {
      provideLinks: (y, cb) =>
        provider.provideLinks(y, (links) =>
          cb(
            decorateTerminalLinks(links, {
              open: door.open,
              onHover: (uri) => door.hover.hover(uri),
              onLeave: () => door.hover.leave(),
            }),
          ),
        ),
    }
    return originalRegister(wrapped)
  }
  term.loadAddon(new WebLinksAddon())
  ;(term as unknown as { registerLinkProvider: typeof originalRegister }).registerLinkProvider = originalRegister
}
