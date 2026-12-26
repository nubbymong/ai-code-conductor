/**
 * The one word main sends a tab, on its start-note channel (ptyUsualPathNoteChannel), while its start waits for the
 * check of its assistant's program (2.1.3-beta.45: a busy computer can be slow to answer the version read). A word, not
 * a sentence: the tab draws its own words, "Waiting for" and the assistant's name, and takes them down when the start
 * answers.
 */
export const CLI_CHECK_WAITING_NOTE = 'cli-check-waiting'
