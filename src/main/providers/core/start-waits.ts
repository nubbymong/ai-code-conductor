// What every registered harness lists as waited for before a start of it
// (SessionProvider.startWaits), for the work that has no tab of one of them: a
// check, a run of the app's own, the look for each CLI at start. It asks every
// package and names none; one with nothing to wait for lists nothing.
import type { ProviderStartWait } from '../types'
import { providerMembers } from './registry'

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
