// WP1 provider core (main): the contract of a package that keeps its accounts' homes itself
// (ProviderPackage.accountHome): which folders are its homes, and the environment of a start in one of them. Types only.
import type { ProjectGateResult } from '../../../shared/providers'

/** A start in an account's home, as its caller says it. */
export interface AccountStartContext {
  /** Names the start in the preflight record and in a refusal: a session's id, or the name of a run the app makes. */
  readonly launchId: string
  /** The folder the program starts in, where the caller names one. */
  readonly cwd?: string | null
  /** The project-settings check's verdict for `cwd`, or null where the caller made none. Null says nothing of what
   *  the folder holds. */
  readonly projectGate?: ProjectGateResult | null
  /** A read-only run of the app's own, not a session. */
  readonly probe?: boolean
}

export interface ProviderAccountHomeOperations {
  /** Whether `home` is a folder of one of this package's accounts. Reads only. */
  readonly keeps: (home: string) => boolean
  /**
   * The environment of a start in `home`, a folder this package keeps, composed from `env`, which is left as it was.
   * It is a new object whose values are all text, at least one of them `home` as it was given; the app starts
   * nothing on any other answer. Throws the refusal, in words, when the start must not run: nothing is started then.
   */
  readonly startEnv: (env: Record<string, string>, home: string, context: AccountStartContext) => Record<string, string>
}
