// The doors the app tells a switched conversation's workflow-journal carry
// through (HDEF39 PR 2): every registered lifecycle that holds one
// (`ProviderLifecycle.switchCarry`) is told, and one that holds none is left
// alone. The app calls no carry by name. A module of its own, light, so the
// close handler and the boot file take it with no more of the launch bindings
// than the registry: the doors are loops over the registered lifecycles and
// nothing else. A door never throws (each carry's own door catches).
import { tryGetProvider } from '../providers'
import { PROVIDER_IDS } from '../../shared/providers'
import type { ProviderLifecycle } from '../providers/types'

function everyCarry(): Array<NonNullable<ProviderLifecycle['switchCarry']>> {
  const out: Array<NonNullable<ProviderLifecycle['switchCarry']>> = []
  for (const each of PROVIDER_IDS) {
    const carry = tryGetProvider(each)?.lifecycle?.switchCarry
    if (carry) out.push(carry)
  }
  return out
}

/** A launch of tab `sessionId` (null: one that runs no session of a harness that carries). */
export function carryLaunched(sessionId: string, launch: { account: string; resumes: string | null | undefined } | null): void {
  for (const carry of everyCarry()) carry.launched(sessionId, launch)
}
/** A transcript path tab `sessionId`'s hooks or status line reported. */
export function carryTranscriptReported(sessionId: string, transcriptPath: string): void {
  for (const carry of everyCarry()) carry.reported(sessionId, transcriptPath)
}
/** Tab `sessionId` closed (not a Restart). */
export function carryForgotten(sessionId: string): void {
  for (const carry of everyCarry()) carry.forget(sessionId)
}
