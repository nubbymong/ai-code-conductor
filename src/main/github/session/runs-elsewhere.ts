import type { SavedSession } from '../../../shared/types'

// One question for the GitHub panel's doors: does this session run on another
// machine? (PARI42 pull request 1, #828 and #829.)
//
// A session's git is read where it runs, or not at all. The panel used to run git
// in the session's working folder on THIS computer, and to open the newest
// conversation of that folder here, for a session whose folder is on another
// machine: a folder of the same name gave a wrong branch, pull request and set of
// changes, and no folder gave the branch name main. Every door of
// ipc/github-handlers.ts that runs git, reads a conversation, sends a GitHub
// request for a session or registers its sync asks this first, and answers
// notRead for a session that runs elsewhere. What a later plan reads on the
// machine itself goes behind the same question.
//
// It is answered from main's OWN records and never from the window's word (the
// window only names a session):
//  1. the helper's record of the tab, true while the tab was last started through
//     the helper, also once that start failed (remote-helper isRemoteHelperTab);
//  2. else the session as saved: a session saved as one on a machine (a tab that
//     is restored and not started yet is only in the saved file).
// A session that neither knows runs here: a fresh local session is not on disk until a save,
// and it must still find its repository. A tab that was just opened on a machine is in the
// same gap for about a second (the saved file is written after a debounce, and the helper's
// record is set only once its terminal has started it), so main alone cannot answer for it
// then. The window knows the tab's type from its first draw and does not ask main about a
// tab whose own type says it runs on a machine (renderer hooks/useRunsOnAMachine.ts). That
// only holds a question back: this guard never takes the window's word, and answers each
// question that does arrive from the two records above.

/** The answer of a door for a session that runs elsewhere: nothing was read. */
export const NOT_READ = Object.freeze({ notRead: true as const })

/**
 * What a door that answers `{ ok, error }` says for a session that runs elsewhere. The
 * panel's buttons draw `error` as it comes, so it is the approved words and not a code.
 */
export const NOT_READ_REFUSED = Object.freeze({ ok: false as const, error: 'Not read' as const, notRead: true as const })

/**
 * True when main's records say the session runs on another machine: its tab was
 * started through the helper, or the session is saved as one on a machine.
 * `sessions` is the saved list a door has loaded already (a door that has not
 * loaded it asks through the handlers' own `elsewhere`).
 */
export function runsElsewhere(
  sessionId: string,
  sessions: ReadonlyArray<Pick<SavedSession, 'id' | 'sessionType'>>,
  startedOnAMachine: (sessionId: string) => boolean,
): boolean {
  if (typeof sessionId !== 'string' || sessionId === '') return false
  if (startedOnAMachine(sessionId)) return true
  return sessions.find((s) => s.id === sessionId)?.sessionType === 'ssh'
}
