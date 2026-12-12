// S2.7, second part (the unified session, phase 3): what Claude Code keeps
// for one run, its run part. The run part is the session directory's
// RunPart.part for this provider's runs, opaque there and in pty-manager.ts;
// only this folder reads it. It is made by the launch's bind (and a
// take-over's), after its process started and before its adoption, so no
// start that waits (a refresh wait, the project gate, a preparation) holds
// one: every wait comes before the process. A launch that fails before its
// adoption lets go of it by the tab's id (the directory's dropSpawnClaims).
import type { ProviderId } from '../../../shared/providers'
import type { LifecycleCore } from '../types'

/** The id this package's run parts and tab facts are kept under. */
const OWN_ID: ProviderId = 'claude'

/** What Claude Code keeps for one run. */
interface OwnRunPart {
  /** The transcript the run is on, canonical: the latest its hooks or status
   *  line named, or its exact resume at launch. */
  transcript: string | null
  /** Its projects folder, from the folder it was launched in: only a
   *  `<uuid>.jsonl` directly in it (or in another project's folder) is taken
   *  as its transcript. */
  folder: string | null
}

const newPart = (): OwnRunPart => ({ transcript: null, folder: null })

/** The part a read or a release by the tab's id reaches (the walk's run, the
 *  current run, the spawn under way), when it is this provider's. */
export function reachedPart(sessionId: string, core: LifecycleCore): OwnRunPart | undefined {
  const found = core.partOf(sessionId)
  return found?.id === OWN_ID ? (found.part as OwnRunPart) : undefined
}

/** The spawn under way's part, made now when it has none: the launch's bind
 *  and a take-over's, once the process has started. */
export function makeRunPart(sessionId: string, core: LifecycleCore): void {
  core.spawnPartOf(sessionId, OWN_ID, newPart)
}
