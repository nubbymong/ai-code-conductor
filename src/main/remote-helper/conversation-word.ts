/**
 * Whether a start on a machine says "Conversation not found" (2.1.3-beta.42, PARI42 PR 4, D4).
 *
 * A start on a machine carries on by the id of its own conversation, or by the user's pick, never by being the newest in
 * the folder (the package's resume arguments: ProviderRemoteLaunch.resumeArgs). When a start was meant to carry on and
 * has no id to carry on with, it begins a new conversation, and, as a local start does when its transcript is nowhere
 * (providers/claude/local-launch.ts), the tab says so with Pick one (shared/resume-not-found.ts). Said by one pure
 * decision, so the cases where it is not said are in one table (tests/unit/remote-helper/conversation-word.test.ts).
 * With Pick one only where the package's launch can open a list for a pick (its resume arguments for a pick are not
 * empty): a package that cannot is sent the word without the action (RESUME_NOT_FOUND_NO_LIST_NOTE), since a press
 * would restart into another new conversation and say the word again.
 *
 * Not said: for a provider that names no conversation of its tabs; for a start not meant to carry on (a new tab, a
 * new conversation on purpose); for a start whose launch carries an id, or opens the CLI's own list; for a tab whose
 * conversation just began and has no turn yet (nothing to lose); for an attach to the session its machine kept (nothing
 * was launched); for a partner terminal (the session's, not the partner's, is the tab's conversation).
 */
import { RESUME_NOT_FOUND_NO_LIST_NOTE, RESUME_NOT_FOUND_NOTE, type ResumeNotFoundNote } from '../../shared/resume-not-found'

/** What one start tells the decision. */
export interface ConversationWordInput {
  /** The provider names the conversation of its tabs (ProviderRemoteLaunch.conversationOf). */
  conversational: boolean
  /** The start was meant to carry on with a conversation (a restored tab, a Restart, a Reconnect), and is not a new conversation on purpose. */
  meantToCarryOn: boolean
  /** The launch puts something on the CLI's line to carry on: an id, or the CLI's own list (the package's resume arguments are not empty). */
  carriesOn: boolean
  /** The tab's conversation just began and has no turn yet (its provider said so: emptyConversationOf). */
  empty: boolean
  /** The start attached to the session its machine kept: nothing was launched. */
  attached: boolean
  /** The tab is a partner terminal's. */
  partner: boolean
  /** The package's launch can open the CLI's own list for a pick: its resume arguments for a pick are not empty (ProviderRemoteLaunch.resumeArgs). */
  canPick: boolean
}

/** The word this start says, or null when it says nothing: with Pick one where the package can open a list for a pick, without it where not. */
export function conversationWord(i: ConversationWordInput): ResumeNotFoundNote | null {
  if (!i.conversational || !i.meantToCarryOn || i.carriesOn || i.empty || i.attached || i.partner) return null
  return i.canPick ? RESUME_NOT_FOUND_NOTE : RESUME_NOT_FOUND_NO_LIST_NOTE
}
