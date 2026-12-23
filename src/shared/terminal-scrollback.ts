/**
 * How many lines of scrollback a session's terminal keeps in the window (xterm.js's `scrollback`, TerminalView.tsx).
 * 1,000 (#848): the window's memory grows with the lines it holds (12 bytes a cell), so the earlier ones are not kept
 * here. Main keeps the newest 8 MiB of what each terminal was sent (src/main/session-copy.ts), and a read-only reader
 * draws it when the user scrolls to the top (components/terminal/terminalReader.ts).
 */
export const TERMINAL_SCROLLBACK_LINES = 1_000

/** How many lines of scrollback the reader of the earlier lines keeps: what a tab's terminal kept before. More costs
 *  about 1 GB of memory per terminal (AGENTS.md). */
export const READ_BACK_LINES = 10_000
