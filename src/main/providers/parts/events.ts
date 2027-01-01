// The events group of a harness: what the app knows of its running sessions
// (their status, their events, the tools a held tab gets). Each package's part
// is in providers/<id>/events.ts.
import type { HarnessClaim } from '../../../shared/providers/harness'

export interface EventsPart {
  /** The group's cells of the checklist, which the package's claim holds. */
  readonly claim: Pick<HarnessClaim['items'], 'status' | 'events' | 'agentTools'>
}
