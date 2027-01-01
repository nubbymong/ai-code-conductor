// What every registered harness does at the app's start, and what a harness
// lists as waited for before a start of it (SessionProvider.startAtBoot and
// startWaits), for the work that has no tab. What is for them all (the look
// for each CLI at start, the question of the shell profile) asks every package
// and names none; what runs or looks for one assistant (a check, a run of the
// app's own) asks that assistant's package alone. One with nothing to wait for
// lists nothing. One that throws at the app's start is said in the log and
// holds up neither the others nor the start: it writes to the app's log, which
// the files of ./core may not import.
import type { ProviderId } from '../../shared/providers'
import type { ProviderStartAtBoot, ProviderStartWait } from './types'
import { providerMembers, tryGetProvider } from './core'
import { logWarn } from '../debug-logger'

const failedAtStart = (id: ProviderId, what: string, err: unknown): void => {
  logWarn(`[start] ${what} of ${id} failed (${err instanceof Error ? err.message : String(err)}); the app goes on without it`)
}

/** The app's start, run once by main, before any window exists: every
 *  harness's own, each by itself. */
export function startHarnessesAtBoot(boot: ProviderStartAtBoot): void {
  for (const { id, call } of providerMembers(['startAtBoot'])) {
    try { call(boot) } catch (err) { failedAtStart(id, "The work at the app's start", err) }
  }
}

/** After the accounts start-up work (`accountsWork`, which does not reject),
 *  the look for each switched-on provider's CLI (`discover`). On Windows it
 *  reads PATH, so it comes after what each harness's own look at start brings
 *  (ProviderStartWait.settled, bounded), whatever the accounts work did. Null:
 *  the accounts service did not start, and nothing is looked for. */
export function discoverAfterStarts(accountsWork: Promise<unknown> | null, discover: () => unknown): void {
  if (accountsWork === null) return
  void accountsWork
    .then(() => Promise.all(providerMembers(['startWaits']).map(({ id, call }) => broughtAtStart(id, () => call({ resumeList: false })))))
    .then(() => { discover() })
}

/** Resolves once what one harness's look at the app's start brings is there.
 *  Never rejects. */
async function broughtAtStart(id: ProviderId, waits: () => readonly ProviderStartWait[]): Promise<void> {
  try {
    await Promise.all(waits().map((w) => w.settled?.()))
  } catch (err) {
    failedAtStart(id, 'The wait for the look at start', err)
  }
}

/** Every registered harness's waits, in the registry's order, each harness's in
 *  its own, for what is asked of them all. None of them names a conversation
 *  to resume. */
export function everyStartWait(): ProviderStartWait[] {
  return providerMembers(['startWaits']).flatMap(({ id, call }) => {
    try { return [...call({ resumeList: false })] } catch (err) { failedAtStart(id, 'The list of waits', err); return [] }
  })
}

/** One harness's waits, in its own order, for work that runs or looks for its
 *  program alone; none where it lists none or is not registered. */
export function startWaitsOf(id: ProviderId): readonly ProviderStartWait[] {
  return tryGetProvider(id)?.startWaits?.({ resumeList: false }) ?? []
}

/** Before `id`'s program is run outside a tab: what a launch of it may have to
 *  wait for again (ProviderStartWait.beforeAnyLaunch), one after another. */
export async function awaitWaitsBeforeLaunch(id: ProviderId): Promise<void> {
  for (const w of startWaitsOf(id)) if (w.beforeAnyLaunch) await w.wait()
}
