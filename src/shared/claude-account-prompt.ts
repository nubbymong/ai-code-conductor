/**
 * Claude Code's "This session belongs to another account" prompt
 * (nubbymong/aicc_planning#533; plan section 3.3, step L5.3): what the app
 * reads of it from a tab's screen rows, so the tab can say what each answer
 * does. The app never types into the prompt and never edits Claude Code's own
 * record of the account a conversation started under.
 *
 * 2.1.3-beta.31, the beta's contract (lane L0): the shapes only. Lane L5 adds
 * the reading, tested on recorded rows.
 */

/** The prompt's answers, by what each does (as Claude Code 2.1.337 draws them). */
export type ClaudeAccountPromptAnswer =
  /** "Exit Claude Code": selected when the prompt opens. */
  | 'exit'
  /** "Change login": shown only for a claude.ai sign-in. */
  | 'change-login'
  /** "Copy to <account> and continue": shares the conversation's history,
   *  and the files Claude read, with that account. */
  | 'copy'
  /** "Continue, and don't ask again": shown in some cases only. */
  | 'continue-dont-ask'

/** The prompt as one reading of a tab's screen found it. */
export interface ClaudeAccountPromptReading {
  /** The answers it shows, top to bottom. */
  answers: ClaudeAccountPromptAnswer[]
  /** The answer selected now, or null when none reads as selected. */
  selected: ClaudeAccountPromptAnswer | null
}
