// What every registered harness does at the app's start, and what each lists
// as waited for before a start of it (SessionProvider.startAtBoot and
// startWaits), for the work that has no tab of one of them: a check, a run of
// the app's own, the look for each CLI at start. It asks every package and
// names none; one with nothing to wait for lists nothing.
import type { ProviderStartAtBoot, ProviderStartWait } from '../types'
import { providerMembers } from './registry'

/** The app's start, run once by main, before any window exists: every
 *  harness's own. */
export function startHarnessesAtBoot(boot: ProviderStartAtBoot): void {
  for (const { call } of providerMembers(['startAtBoot'])) call(boot)
}

/** After the accounts start-up work (`accountsWork`, which does not reject),
 *  the look for each switched-on provider's CLI (`discover`). On Windows it
 *  reads PATH, so it comes after what each harness's own look at start brings
 *  (ProviderStartWait.settled, bounded), whatever the accounts work did. Null:
 *  the accounts service did not start, and nothing is looked for. */
export function discoverAfterStarts(accountsWork: Promise<unknown> | null, discover: () => unknown): void {
  if (accountsWork === null) return
  void accountsWork
    .then(() => Promise.all(everyStartWait().map((w) => w.settled?.())))
    .then(() => { discover() })
}

/** Every registered harness's waits, in the registry's order, each harness's in
 *  its own. None of them names a conversation to resume. */
export function everyStartWait(): ProviderStartWait[] {
  return providerMembers(['startWaits']).flatMap(({ call }) => call({ resumeList: false }))
}

/** Before a program is run outside a tab: what any launch may have to wait
 *  for again (ProviderStartWait.beforeAnyLaunch), one after another. */
export async function awaitWaitsBeforeLaunch(): Promise<void> {
  for (const w of everyStartWait()) if (w.beforeAnyLaunch) await w.wait()
}
