import type { LocalGitState } from '../../../shared/github-types'
import { readLocalGitState } from './local-git-reader'
import type { RunGit } from './repo-detector'

// One look at a working folder's Local Git state at a time (2.1.3-beta.42, lane GITS42, #826).
//
// The Local Git section asks every 15 s, and a look is six git runs one after the other on the folder's git
// lane. The slow run is normally the fourth (status): by then the first three are answered and released, so a poll
// that came while it was out would send its own first run, which queues behind the status, and the two looks
// would interleave on the lane (measured in virtual time with a 20 s status: 73 gits instead of 60, the lane 94 %
// busy, a resume picker's list asked meanwhile left without an answer in its 5 s). So the WHOLE look is joined:
// a poll that comes while a look at the same folder is out gets that look's answer, or its failure, and sends
// no git at all. The entry is released when the look ends, either way.
//
// The key is the working folder as the renderer sent it, and nothing else: the one runner the handler uses is
// the app's own (defaultGitRun), whose environment does not change between two polls.
const inFlight = new Map<string, Promise<LocalGitState>>()

/** A caller's own copy of a state: what one does with it changes nothing for another caller. */
const copyOf = (s: LocalGitState): LocalGitState => structuredClone(s)

/**
 * readLocalGitState, one look per working folder at a time. Rejects as readLocalGitState does (a git that said
 * nothing is GitNotAnswered, to every caller that joined that look).
 */
export function lookAtLocalGit(cwd: string, run: RunGit): Promise<LocalGitState> {
  let look = inFlight.get(cwd)
  if (!look) {
    const started: Promise<LocalGitState> = readLocalGitState(cwd, run).finally(() => {
      if (inFlight.get(cwd) === started) inFlight.delete(cwd)
    })
    inFlight.set(cwd, started)
    look = started
  }
  return look.then(copyOf)
}
