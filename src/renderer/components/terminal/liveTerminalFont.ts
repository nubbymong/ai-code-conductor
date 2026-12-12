/**
 * The terminal font a committed settings change sets on a terminal that is
 * already open (2.1.3-beta.37 lane TFONT).
 *
 * The Terminal section of Settings saves the family, Font Size and Line
 * Height into `settings.terminal` (the weight lives there too). TerminalView
 * built xterm from them once, so a change reached only a terminal opened
 * after it. Now the view renders again when one of them changes (it selects
 * terminalFontKey, a string, so another setting renders nothing), sets the
 * options that differ on its live terminal (setTerminalFontOptions) and fits
 * once.
 *
 * One source with the terminal's start: TerminalView builds a new terminal
 * from terminalLiveFontOptions too, so an open terminal and a new one draw
 * the same font for the same settings.
 *
 * xterm does the rest on the option set itself: its character measure runs
 * again (family and size), its renderer clears and redraws at the new cell
 * (every font option and the line height), and the WebGL renderer takes the
 * glyph atlas for the new font from its cache, keyed on the family, size,
 * weights and line height (@xterm/addon-webgl 0.19 WebglRenderer
 * _handleOptionsChanged and CharAtlasCache acquireTextureAtlas). Nothing here
 * clears the atlas: a clearTextureAtlas would empty the texture every other
 * terminal on the old font still draws from.
 */
import { terminalFontOptions, type TerminalFontOptions } from './terminalFont'

/** The terminal's line height when none is set. Mirrors
 *  DEFAULT_TERMINAL_SETTINGS.lineHeight (stores/settingsStore.ts), as
 *  TERMINAL_FONT_SIZE_DEFAULT mirrors the font size; live-terminal-font.test.ts
 *  pins it. */
export const TERMINAL_LINE_HEIGHT_DEFAULT = 1.2

/**
 * How long a committed change waits for the next one before it is applied,
 * the resize observer's 80 ms.
 * - A slider that commits on release sends one commit, applied once: one fit
 *   and one size to main per terminal.
 * - Commits closer together than this (keys held on a slider, a quick drag
 *   that commits each step) are applied once, at the last value.
 * - Commits further apart each get their own fit and their own size to main (a
 *   PTY resize is a console reflow). So a slow drag of a slider that commits
 *   on every step sends one per step: that guarantee, one size per drag, is
 *   the slider's (it commits on release), not this wait's.
 */
export const FONT_APPLY_SETTLE_MS = 80

interface TerminalLiveFontSettings {
  fontFamily?: string
  fontSize?: number
  fontWeight?: number | string
  lineHeight?: number
}

/** The font options xterm is given, with the line height. */
export interface TerminalLiveFontOptions extends TerminalFontOptions {
  lineHeight: number
}

/** The options, in the order they are compared and set. */
const FONT_OPTION_KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'fontWeightBold', 'lineHeight'] as const

/** The font options xterm is given for the terminal settings, at a terminal's
 *  start and on a committed change. Absent settings give the defaults. */
export function terminalLiveFontOptions(ts: TerminalLiveFontSettings | undefined): TerminalLiveFontOptions {
  const settings = ts ?? {}
  return { ...terminalFontOptions(settings), lineHeight: settings.lineHeight || TERMINAL_LINE_HEIGHT_DEFAULT }
}

/** The font options as one string: equal strings, equal options. A store
 *  selector that returns it renders a view again only when one of them
 *  changes, so a change of any other setting does nothing to a terminal. */
export function terminalFontKey(ts: TerminalLiveFontSettings | undefined): string {
  const o = terminalLiveFontOptions(ts)
  return JSON.stringify(FONT_OPTION_KEYS.map((k) => o[k]))
}

/**
 * Sets on `options` (a live xterm terminal's) each font option that differs
 * from `next`, and only those: each set makes xterm measure and redraw again.
 * Returns whether any was set. A value xterm refuses (a line height under 1
 * from a damaged settings file) is left as the terminal has it; the others are
 * still set.
 */
export function setTerminalFontOptions(options: Record<string, unknown>, next: TerminalLiveFontOptions): boolean {
  let changed = false
  for (const key of FONT_OPTION_KEYS) {
    if (options[key] === next[key]) continue
    try {
      options[key] = next[key]
      changed = true
    } catch {
      /* refused by xterm: the terminal keeps the value it has */
    }
  }
  return changed
}
