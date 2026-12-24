/**
 * How the words of a tab the session helper did not take start (2.1.3-beta.44):
 * main writes them (session-helper/helper-pty.ts), and the tab knows them by
 * this on its start-note channel and draws them short (lib/tab-toast-words.ts).
 */
export const NOT_HELD_LEAD = 'Not held by the session helper'
