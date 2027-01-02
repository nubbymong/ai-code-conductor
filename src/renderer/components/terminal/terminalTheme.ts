// xterm theme is now derived from the live CSS palette so light/dark
// mode flips both the React UI and the terminal contents in lockstep.
// Hex literals are kept as the dark-mode fallback for the rare case
// where computed styles aren't available (e.g. unit tests under jsdom
// without our `:root` block applied).
import { LINK_HOVER_CLASS } from './terminalLinks'
// The default foreground and background, shared with main, which answers a
// colour query with them for some sessions (main/terminal-query-responder.ts).
import { TERMINAL_DEFAULT_COLORS } from '../../../shared/terminal-colors'

const FALLBACK_DARK = {
  background: TERMINAL_DEFAULT_COLORS.dark.background,
  foreground: TERMINAL_DEFAULT_COLORS.dark.foreground,
  surface2: '#1c2430',
  selection: '#386ca9',
  red: '#f08a8a',
  green: '#7bd88f',
  yellow: '#ecc14e',
  blue: '#5b9df0',
  magenta: '#c47b4a',
  cyan: '#3fbecb',
  white: '#a8b2c0',
  brightBlack: '#8c949d',
}

function readVar(name: string, fallback: string): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    return v || fallback
  } catch {
    return fallback
  }
}

export function getTerminalTheme(userBackgroundOverride?: string) {
  return {
    background: userBackgroundOverride || readVar('--surface-stage', FALLBACK_DARK.background),
    foreground: readVar('--terminal-foreground', FALLBACK_DARK.foreground),
    cursor: readVar('--terminal-foreground', FALLBACK_DARK.foreground),
    cursorAccent: userBackgroundOverride || readVar('--surface-stage', FALLBACK_DARK.background),
    // Its own token (2.1.3-beta.43): 3:1 against the terminal, and the text on it reads (token-contrast.test.ts).
    selectionBackground: readVar('--terminal-selection', FALLBACK_DARK.selection),
    selectionForeground: readVar('--terminal-foreground', FALLBACK_DARK.foreground),
    black: readVar('--surface-raised', FALLBACK_DARK.surface2),
    red: readVar('--status-danger', FALLBACK_DARK.red),
    green: readVar('--status-success', FALLBACK_DARK.green),
    yellow: readVar('--status-warning', FALLBACK_DARK.yellow),
    blue: readVar('--status-info', FALLBACK_DARK.blue),
    magenta: readVar('--brand', FALLBACK_DARK.magenta),
    cyan: readVar('--accent', FALLBACK_DARK.cyan),
    white: readVar('--text-secondary', FALLBACK_DARK.white),
    brightBlack: readVar('--text-muted', FALLBACK_DARK.brightBlack),
    brightRed: readVar('--status-danger', FALLBACK_DARK.red),
    brightGreen: readVar('--status-success', FALLBACK_DARK.green),
    brightYellow: readVar('--status-warning', FALLBACK_DARK.yellow),
    brightBlue: readVar('--status-info', FALLBACK_DARK.blue),
    brightMagenta: readVar('--brand', FALLBACK_DARK.magenta),
    brightCyan: readVar('--accent', FALLBACK_DARK.cyan),
    brightWhite: readVar('--text-primary', FALLBACK_DARK.foreground),
  }
}

// Backwards-compatible export for code that still imports a static THEME.
// Computed once at module load using current document state. Components
// that need to react to theme flips should call getTerminalTheme()
// each time they re-render.
export const THEME = getTerminalTheme()

// Whether a terminal draws a cursor at all is no rule of this stylesheet: an agent session's terminal holds its own
// cursor-hidden state on (terminalLooks.ts keepAgentCursorHidden). xterm puts the character under its cursor inside the
// cursor's element, so a rule that hides that element takes the letter with it.
//
// `caret-color: transparent` on the helper-textarea stays
// unconditional — that textarea is xterm's offscreen keyboard input
// capture (must remain focusable), but its blinking browser caret
// would otherwise show through.
const GLOBAL_STYLES_ID = 'claude-multi-terminal-styles'
const STYLE_TEXT = `
  .xterm,
  .xterm-screen,
  .xterm-helper-textarea {
    caret-color: transparent !important;
  }

  /* THE WINDOWS-ONLY ROGUE-RECTANGLE FIX.
     xterm repositions a real <textarea class="xterm-helper-textarea">
     to the cursor position on every cursor move (so IME composition
     works). When the terminal has focus, that textarea has focus,
     and Chromium on Windows draws a yellow rounded focus outline
     around it — which looks like a rogue caret jumping with the
     cursor as Claude's TUI repaints during animations. macOS draws
     a different (invisible-against-dark-bg) outline. Killing every
     browser-drawn chrome on this textarea makes the artifact go
     away on Windows and stays a no-op on macOS. */
  .xterm-helper-textarea,
  .xterm-helper-textarea:focus,
  .xterm-helper-textarea:focus-visible,
  .xterm-helper-textarea:active {
    outline: none !important;
    outline-color: transparent !important;
    border: 0 !important;
    background: transparent !important;
    background-color: transparent !important;
    box-shadow: none !important;
    -webkit-appearance: none !important;
    appearance: none !important;
    color: transparent !important;
  }

  /* Link hover hand cursor (2026-09-02 flicker fix). ${LINK_HOVER_CLASS} is
     the APP-OWNED class LinkHoverControl toggles on the terminal root, never
     xterm's own xterm-cursor-pointer, which xterm strobes at render cadence.
     !important beats xterm.css's own '.xterm { cursor: text }'. */
  .${LINK_HOVER_CLASS},
  .${LINK_HOVER_CLASS} .xterm-screen {
    cursor: pointer !important;
  }
`
export function injectGlobalStyles() {
  let style = document.getElementById(GLOBAL_STYLES_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = GLOBAL_STYLES_ID
    document.head.appendChild(style)
  }
  // Always refresh the textContent — under HMR / repeat module
  // imports, an early-return on element-exists would lock stale CSS
  // into place and silently block updates.
  style.textContent = STYLE_TEXT
}

// Auto-inject on import
injectGlobalStyles()
