// What a caller of git is told when git said NOTHING (2.1.3-beta.42, lane GITS42, #826).
//
// git is started on the file thread (src/main/git-on-file-thread.ts), and when the thread refuses the run, fails
// with it out, or does not answer in time, the app does not start git itself instead: that start is what held the
// window 14.1 s and 22.5 s on beta.41. The run is rejected as THIS error, so a caller can tell "git did not
// answer, nothing is known" from "git answered, and the answer is an error" (not a repository, no upstream, an
// exit code): the first keeps what the caller had (the Local Git section its last state, a session its branch);
// the second is the answer it always was.
export class GitNotAnswered extends Error {
  /** Marks the class by name, so a copy of this module (a test's reset of its modules) is still recognised. */
  readonly gitNotAnswered = true as const
  constructor(readonly why: string) {
    super(`git did not answer (${why})`)
    this.name = 'GitNotAnswered'
  }
}

export function isGitNotAnswered(e: unknown): e is GitNotAnswered {
  return !!e && typeof e === 'object' && (e as { gitNotAnswered?: unknown }).gitNotAnswered === true
}
