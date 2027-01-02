/**
 * The one word main sends a tab on this computer, on its start-note channel
 * (ptyUsualPathNoteChannel), when it started without its opening text because the
 * command line had no room for it (main: providers/claude/local-launch.ts). A
 * word, not a sentence: the tab draws its own words (TOAST_WORDS.textRefused).
 */
export const OPENING_TEXT_NOT_SENT_NOTE = 'opening-text-not-sent'
