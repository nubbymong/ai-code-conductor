/**
 * How a session's terminal looks and how its links open, for the terminal of a tab and for the second one that shows
 * its earlier lines (terminalReader.ts, #848): one function each, so the two cannot differ. Nothing else of the tab's
 * terminal is here: not the program's clipboard write, the gestures, the title or the tmux wheel.
 */
import type { ILinkProvider, ITerminalOptions, Terminal } from '@xterm/xterm'
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { TerminalSettings } from '../../stores/settingsStore'
import { getTerminalTheme } from './terminalTheme'
import { terminalLiveFontOptions } from './liveTerminalFont'
import { createMarkedLinkHandler, decorateTerminalLinks, markedLinkShownText, type LinkHoverControl } from './terminalLinks'

export interface TerminalLooks {
  ts: TerminalSettings
  /** A plain terminal: it keeps its caret; an agent session draws its own. */
  shellOnly: boolean
  scrollback: number
}

export function terminalLooks({ ts, shellOnly, scrollback }: TerminalLooks): ITerminalOptions {
  // The same options the font wait loaded its faces from (terminalFont.ts), and the ones a committed change sets on
  // the live terminal (lane TFONT, terminal/liveTerminalFont.ts).
  const font = terminalLiveFontOptions(ts)
  // Claude's TUI draws its own input cursor as a coloured cell at the prompt position, and leaves xterm's real cursor
  // wherever its last write landed -- usually somewhere off-screen for the user. So in agent sessions xterm's cursor is
  // hidden (painted in the background colour, plus a CSS class hides any focused-row cursor span). Shell sessions keep
  // the normal visible cursor.
  const liveTheme = getTerminalTheme(ts.background)
  const theme = shellOnly
    ? liveTheme
    : { ...liveTheme, cursor: liveTheme.background, cursorAccent: liveTheme.background }
  return {
    theme,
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
    // Shell terminals show a hollow caret when unfocused so the input point stays visible after focus shifts to the
    // sidebar/config/input bar. Claude/TUI sessions keep the caret fully hidden (they draw their own).
    cursorInactiveStyle: shellOnly ? 'outline' : 'none',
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
