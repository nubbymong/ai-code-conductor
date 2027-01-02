// The doors the app tells a switched conversation's workflow-journal carry
// through (HDEF39 PR 2): every registered lifecycle that holds one
// (`ProviderLifecycle.switchCarry`) is told, and one that holds none is left
// alone. The app calls no carry by name. A module of its own, light, so the
// close handler and the boot file take it with no more of the launch bindings
// than the registry: the doors are loops over the registered lifecycles and
// nothing else. A door never throws (each carry's own door catches).
import { tryGetProvider } from '../providers'
import { PROVIDER_IDS } from '../../shared/providers'
import type { ProviderId } from '../../shared/providers'
import type { ProviderLifecycle } from '../providers/types'

type Carry = NonNullable<ProviderLifecycle['switchCarry']>

function everyCarry(): Array<{ id: ProviderId; carry: Carry }> {
  const out: Array<{ id: ProviderId; carry: Carry }> = []
  for (const id of PROVIDER_IDS) {
    const carry = tryGetProvider(id)?.lifecycle?.switchCarry
    if (carry) out.push({ id, carry })
  }
  return out
}

/** A launch of tab `sessionId` by harness `provider`, on `account`, resuming
 *  `resumes` (null: a launch that runs no session of a harness that carries).
 *  The launching harness's own carry is told the launch; every other
 *  harness's is told none, so a tab that was one harness's and is now
 *  another's leaves nothing armed in the first. */
export function carryLaunched(
  sessionId: string,
  launch: { provider: ProviderId; account: string; resumes: string | null | undefined } | null,
): void {
  for (const { id, carry } of everyCarry()) {
    carry.launched(sessionId, launch && launch.provider === id ? { account: launch.account, resumes: launch.resumes } : null)
  }
}
/** A transcript path tab `sessionId`'s hooks or status line reported. */
export function carryTranscriptReported(sessionId: string, transcriptPath: string): void {
  for (const { carry } of everyCarry()) carry.reported(sessionId, transcriptPath)
}
/** Tab `sessionId` closed (not a Restart). */
export function carryForgotten(sessionId: string): void {
  for (const { carry } of everyCarry()) carry.forget(sessionId)
}
