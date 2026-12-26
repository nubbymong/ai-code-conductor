// Which run of the full-screen pages an update opens, kept out of App so it can be run and tested as behaviour. A
// computer the app was never used on has the one short setup instead (setup/due.ts).

export interface HarnessRunInput {
  /** The release notes are due, on their own. */
  whatsNewOnly: boolean
  /** This run's "Yes" to "Do you use Codex?": its sign-in page. */
  codexSetupHandOff: boolean
  /** An upgrade's machines page is due (upgradeMoveDue): it is a page of the notes' run, and its answers decide how a session starts. */
  machinesPageDue?: boolean
}

export type HarnessKind = 'handoff' | 'notes'

export interface HarnessRun {
  due: boolean
  /** Which run is due now: the Codex sign-in page alone, or the release notes. */
  kind: HarnessKind | null
  /** The run stays ahead of the restored sessions: the Codex page, and a notes run that carries the machines page. A notes run without it
   *  comes after the sessions (2.1.3-beta.42, #825). */
  ahead: boolean
  /** The Codex sign-in page alone. */
  codexSetupOnly: boolean
}

/**
 * The Codex sign-in page and the release notes are two runs, not one: the page decides how a session starts, so it stays ahead of the
 * restore, and the notes come after it (page, sessions, notes). The page's end leaves the notes armed, and the notes' run does not show the
 * page again. With an upgrade's machines page due, the notes' run stays ahead whole (its answers decide how a session starts).
 */
export function harnessRun(s: HarnessRunInput): HarnessRun {
  if (s.codexSetupHandOff) return { due: true, kind: 'handoff', ahead: true, codexSetupOnly: true }
  if (s.whatsNewOnly) return { due: true, kind: 'notes', ahead: s.machinesPageDue === true, codexSetupOnly: false }
  return { due: false, kind: null, ahead: false, codexSetupOnly: false }
}
