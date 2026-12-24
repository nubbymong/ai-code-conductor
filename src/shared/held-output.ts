/**
 * 2.1.3-beta.43 (held output): how long main holds back the output of a terminal the window says nobody sees, and how
 * much of it at most (main/session-output.ts). The window reads the first figure too, wherever it promises to see
 * something on a hidden tab within a time.
 */
export const HELD_OUTPUT_MS = 250
/** Characters held before they are sent whatever the time. */
export const HELD_OUTPUT_MAX_CHARS = 64 * 1024
